// The effects of the ring, brought over from the lamp's own firmware (hardware/lamp/firmware/esp32-s3, light.cpp): same numbers, same looks.
#include <math.h>
#include <string.h>
#include "light.h"

uint32_t (*fx_random)(void);
static float motion, dir = 1, roll, tod;
static const struct rgb RADAR = {40, 200, 255}, NOTHING_RED = {255, 16, 0};
static const struct rgb CLOCK_HOUR = {255, 177, 92}, CLOCK_MINUTE = {170, 60, 255}, CLOCK_SECOND = {255, 100, 0};
static const struct rgb AURORA_GREEN = {0, 255, 70}, AURORA_TEAL = {0, 180, 170}, AURORA_VIOLET = {110, 30, 255};
static const struct rgb STAR = {170, 190, 255}, SKY = {0, 0, 4};
static const struct rgb UPDATE_FILL = {40, 120, 255}, UPDATE_REST = {0, 0, 8};
static float sparkle[LED_COUNT], heat[LED_COUNT];
static float phase = 0, act = 0, lids = 1;
static double lastT = 0, lastMove = 0;
static float star[LED_COUNT], starDir[LED_COUNT];              // stars: brightness, +1 rising / -1 fading / 0 off
static float shootPos = -1, shootStart = 0;                    // stars: shooting star (LEDs from its start)
static double shootNext = 0;                                   // stars: when the next one comes (esp_timer seconds)
// The time is a double. A float of the uptime in seconds has no room for a 33 ms frame after a few days (the step
// between frames became uneven after 3 days and the comet moved in jumps after a week), so every "t x speed" product
// is reduced to its period in double once a frame (step()) and the per-LED code only sees these small floats.
static float phBreathe = 0, phRainbow = 0, phComet = 0, phChase = 0, phScanner = 0, phClock = 0, phSearch = 0, phNothing = 0,
             phAurora[4] = {0, 0, 0, 0}, phUpdate = 0;
static float moodHue = 0;
static const struct rgb partsR[1] = {{255, 210, 0}};     // was for the fruit search
static const float REACTIVE_IDLE_S = 4, REACTIVE_IDLE_BRI = 0.6f;
static const float DEG = 3.14159265f / 180.0f;

static inline float clampf(float v, float lo, float hi) { return v < lo ? lo : v > hi ? hi : v; }
static inline struct rgb mix(struct rgb a, struct rgb b, float k) { return (struct rgb){a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k}; }
static inline struct rgb scale(struct rgb c, float k) { return (struct rgb){c.r * k, c.g * k, c.b * k}; }
static inline struct rgb add(struct rgb a, struct rgb b) { return (struct rgb){a.r + b.r, a.g + b.g, a.b + b.b}; }
static inline float wrapDist(float a, float b, int n) { float d = fmodf(fabsf(a - b), n); return fminf(d, n - d); }
static inline float frand() { return (float)fx_random() / 4294967296.0f; }
static float hand(int i, float pos, int n, float hw) { return fmaxf(0.0f, 1 - wrapDist(i, pos, n) / hw); }
static struct rgb hsv(float h, float s, float v) {
    h -= floorf(h);
    int i = (int)(h * 6);
    float f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s), r, g, b;
    switch (i % 6) {
        case 0: r = v; g = t; b = p; break;
        case 1: r = q; g = v; b = p; break;
        case 2: r = p; g = v; b = t; break;
        case 3: r = p; g = q; b = v; break;
        case 4: r = t; g = p; b = v; break;
        default: r = v; g = p; b = q; break;
    }
    return (struct rgb){r * 255, g * 255, b * 255};
}
// Channel gains for a white point of `kelvin`, relative to the strip's own white (6500): the black-body colour
// (Tanner Helland's fit) divided by the colour at 6500, scaled so no gain exceeds 1.
static struct rgb blackBody(float kelvin) {
    float t = kelvin / 100, r, g, b;
    if (t <= 66) { r = 255; g = 99.4708f * logf(t) - 161.1196f; b = t <= 19 ? 0 : 138.5177f * logf(t - 10) - 305.0448f; }
    else { r = 329.6987f * powf(t - 60, -0.1332f); g = 288.1222f * powf(t - 60, -0.0755f); b = 255; }
    return (struct rgb){clampf(r, 0, 255), clampf(g, 0, 255), clampf(b, 0, 255)};
}
static struct rgb whiteBalance(uint16_t kelvin) {
    struct rgb w = blackBody(kelvin), n = blackBody(6500);
    struct rgb g = {w.r / n.r, w.g / n.g, w.b / n.b};
    float m = fmaxf(g.r, fmaxf(g.g, g.b));
    return (struct rgb){g.r / m, g.g / m, g.b / m};
}
static struct rgb sparklePx(const struct light *p, int i, int n) {
    if (frand() < 0.012f * p->spd / n) sparkle[i] = 1;
    sparkle[i] *= 0.9f;
    return mix(scale(p->c2, 0.12f), p->c1, sparkle[i]);
}

// Once a frame: the state the idle effects carry from frame to frame (speed 40 = 1x)
static void step(const struct light *p, double t, float dt) {
    const int n = LED_COUNT;
    float sp = p->spd / 40.0f;
    const double TAU = 6.283185307179586, ts = t * p->spd / 40;
    phBreathe = (float)fmod(t * p->spd * 0.08, TAU);
    phRainbow = (float)fmod(t * p->spd * 0.004, 1.0);
    phComet = (float)fmod(t * p->spd * 0.3, n);
    phChase = (float)fmod(t * p->spd * 0.15, p->w * 2.0);
    phScanner = (float)fmod(t * p->spd * 0.04, TAU);
    phClock = (float)fmod(t, 60.0);
    phSearch = (float)fmod(t * p->spd * 0.5, n);
    phNothing = (float)fmod(t * 1.5, TAU);
    phAurora[0] = (float)fmod(ts * 0.21, TAU); phAurora[1] = (float)fmod(ts * 0.13, TAU);
    phAurora[2] = (float)fmod(ts * 0.07, TAU); phAurora[3] = (float)fmod(ts * 0.37, TAU);
    phUpdate = (float)fmod(t * 8, TAU);
    switch (p->mode) {
        case L_STARS: {
            if (frand() < dt * 1.5f * sp) { int i = fx_random() % n; if (starDir[i] == 0) starDir[i] = 1; }   // a new star about every 0.7 s
            for (int i = 0; i < n; i++) {
                if (starDir[i] > 0) { star[i] += dt * 1.2f * sp; if (star[i] >= 1) { star[i] = 1; starDir[i] = -1; } }
                else if (starDir[i] < 0) { star[i] -= dt * 0.45f * sp; if (star[i] <= 0) { star[i] = 0; starDir[i] = 0; } }
            }
            if (shootNext == 0) shootNext = t + 8 + frand() * 20;
            if (shootPos < 0 && t > shootNext) { shootPos = 0; shootStart = fx_random() % n; }
            if (shootPos >= 0) { shootPos += dt * 60 * sp; if (shootPos > n + 8) { shootPos = -1; shootNext = t + 15 + frand() * 30; } }
            break;
        }
        case L_MOOD: moodHue = fmodf(moodHue + dt * 0.004f * sp, 1); break;
        default: break;
    }
}

static struct rgb pixel(const struct light *p, int i, int n) {
    switch (p->mode) {
        case L_OFF: return (struct rgb){0, 0, 0};
        case L_SOLID: return p->c1;
        case L_BREATHE: return scale(p->c1, 0.15f + 0.85f * (0.5f - 0.5f * cosf(phBreathe)));
        case L_RAINBOW: return hsv((float)i / n + phRainbow, 1, 1);
        case L_COMET: {
            float head = phComet, d = fmodf(head - i + n, n), a = fmaxf(0.0f, 1 - d / (p->w * 2));
            return scale(p->c1, a * a);
        }
        case L_CHASE: { float k = fmodf(i + phChase, p->w * 2.0f); return k < p->w ? p->c1 : scale(p->c2, 0.25f); }
        case L_SCANNER: {
            float c = n / 2.0f + (n / 2.0f - 1) * sinf(phScanner);
            return scale(p->c1, powf(fmaxf(0.0f, 1 - wrapDist(i, c, n) / p->w), 1.5f));
        }
        case L_SPARKLE: return sparklePx(p, i, n);
        case L_FIRE: {
            heat[i] = fmaxf(0.0f, heat[i] - frand() * 0.06f * p->spd / 40);
            if (frand() < 0.08f) heat[i] = fminf(1.0f, heat[i] + frand() * 0.8f);
            float h = (heat[i] + heat[(i + 1) % n] + heat[(i + n - 1) % n]) / 3;
            return h < 0.5f ? mix((struct rgb){20, 0, 0}, (struct rgb){255, 60, 0}, h * 2) : mix((struct rgb){255, 60, 0}, (struct rgb){255, 220, 120}, (h - 0.5f) * 2);
        }
        // follow: the sector stays where it is in the room: the head roll is taken out of the aim.
        case L_FOLLOW: {
            float a = fmodf(fmodf(p->aim - LED_ROLL_SIGN * roll, 360) + 360, 360);
            return scale(p->c1, powf(fmaxf(0.0f, 1 - wrapDist(i, a * n / 360, n) / p->w), 1.5f));
        }
        // reactive: a dim glow of the main colour that brightens with movement, plus a comet that runs round the ring
        // with the movement and stops with it; after REACTIVE_IDLE_S at rest it fades into the sparkle pattern.
        case L_REACTIVE: {
            struct rgb sp = scale(sparklePx(p, i, n), REACTIVE_IDLE_BRI);
            bool c2black = p->c2.r + p->c2.g + p->c2.b < 1;
            struct rgb glow = scale(p->c1, 0.06f + 0.24f * motion);
            float d = wrapDist(i, phase, n);
            float comet = motion * fmaxf(0.0f, 1 - d / (p->w * 1.5f));
            return mix(sp, mix(glow, c2black ? p->c1 : p->c2, comet * comet), act);
        }
        // clock: hour hand amber and wide, minute hand violet, second hand orange, 12 faint hour marks. Without time
        // one dim orange dot sweeps once a minute.
        case L_CLOCK: {
            if (tod < 0) return scale(CLOCK_SECOND, 0.5f * hand(i, phClock * n / 60, n, 1.0f));
            float mark = fmodf(roundf(i * 12.0f / n), 12) * n / 12.0f;
            struct rgb c = scale(CLOCK_HOUR, 0.04f * hand(i, mark, n, 0.7f));
            c = add(c, scale(CLOCK_HOUR, powf(hand(i, fmodf(tod / 3600, 12) * n / 12, n, 2.2f), 1.5f)));
            c = add(c, scale(CLOCK_MINUTE, 0.85f * powf(hand(i, fmodf(tod / 60, 60) * n / 60, n, 1.4f), 1.5f)));
            c = add(c, scale(CLOCK_SECOND, hand(i, fmodf(tod, 60) * n / 60, n, 1.0f)));
            return c;
        }
        // eye: lids top and bottom; the light comes in at the corners (9 and 3 o'clock) and reaches 12 and 6 last.
        case L_EYE: {
            float a = ((float)i / n * 360 + LED_ROLL_SIGN * roll) * DEG;
            float lid = clampf((lids * 1.1f - fabsf(cosf(a))) / 0.12f, 0, 1);
            return scale(p->c1, 0.03f + 0.97f * lid);
        }
        // search: a radar sweep, one bright head with a tail a third of the ring long running round, over a faint glow
        case L_SEARCH: {
            float head = phSearch, d = fmodf(head - i + n, n), tail = n / 3.0f;
            float a = fmaxf(0.0f, 1 - d / tail);
            return scale(RADAR, 0.04f + 0.96f * a * a);
        }
        // nothing found: a slow dim red breath
        case L_NOTHING: return scale(NOTHING_RED, 0.05f + 0.20f * (0.5f - 0.5f * cosf(phNothing)));
        // parts: equal sectors in the colours set with setParts(), the first one starting at 12 o'clock
        case L_PARTS: {
            return partsR[0];
        }
        // aurora: three slow waves of different lengths make bright and dark curtains that drift and never repeat;
        // the colour runs green -> teal -> violet along a fourth, slower wave. All waves fit the ring a whole number of times.
        case L_AURORA: {
            float x = (float)i / n * 6.2832f;
            float a = sinf(x + phAurora[0]), b = sinf(x * 2 - phAurora[1] + 1.3f), c = 0.5f + 0.5f * sinf(x + phAurora[2] + 2.0f);
            float v = clampf(0.55f + 0.5f * a * b + 0.2f * sinf(x * 3 + phAurora[3]), 0, 1);
            struct rgb col = c < 0.5f ? mix(AURORA_GREEN, AURORA_TEAL, c * 2) : mix(AURORA_TEAL, AURORA_VIOLET, (c - 0.5f) * 2);
            return scale(col, 0.03f + 0.97f * v * v);
        }
        // stars: each star rises in about a second and fades in two; a shooting star runs one lap with a tail
        case L_STARS: {
            struct rgb c = add(SKY, scale(STAR, star[i] * star[i]));
            if (shootPos >= 0) {
                float d = shootPos - (float)(((int)(i - shootStart) % n + n) % n);
                if (d >= 0 && d < 8) c = add(c, scale(STAR, (1 - d / 8) * (1 - d / 8)));
            }
            return c;
        }
        // update: a blue bar from 12 o'clock clockwise as far as the upload got, its last LED pulsing; the rest near-black
        case L_UPDATE: {
            float fill = clampf(p->progress, 0, 1) * n;
            if (i + 1 <= fill) return UPDATE_FILL;
            if (i < fill) return mix(UPDATE_REST, UPDATE_FILL, (fill - i) * (0.6f + 0.4f * sinf(phUpdate)));
            return UPDATE_REST;
        }
        // mood: the sparkle effect in a colour that drifts round the hue circle (about 4 min a lap at speed 40)
        case L_MOOD: {
            struct rgb c1 = hsv(moodHue, 1, 1);
            if (frand() < 0.012f * p->spd / n) sparkle[i] = 1;
            sparkle[i] *= 0.9f;
            return mix(scale(c1, 0.10f), c1, sparkle[i]);
        }
        default: return (struct rgb){0, 0, 0};
    }
}

void fx_motion(float m, float d, float r)
{
    motion += (m - motion) * (m > motion ? 0.25f : 0.05f);                   // quick to light up, slow to fade
    if (fabsf(d) > 5) dir = d > 0 ? 1 : -1;
    roll += (r - roll) * 0.25f;
}

void fx_frame(const struct light *p, double t, float now, uint8_t out[LED_COUNT * 3])
{
    static struct rgb wb = {1, 1, 1};
    static uint16_t wbCt;
    const int n = LED_COUNT;
    tod = now;
    float dt = lastT > 0 ? (float)fmin(t - lastT, 0.1) : 0;
    lastT = t;
    if (p->ct != wbCt) { wb = whiteBalance(p->ct); wbCt = p->ct; }
    step(p, t, dt);
    phase = fmodf(phase + dt * p->spd * 0.6f * motion * dir + n, n);
    lids += clampf(p->eye - lids, -dt * p->spd / 40, dt * p->spd / 40);
    if (motion > 0.05f) { lastMove = t; act += (1 - act) * fminf(1, dt * 10); }
    else if (t - lastMove > REACTIVE_IDLE_S) act += (0 - act) * fminf(1, dt * 1.2f);
    float k = (float)(p->bri < LED_MAX_BRI ? p->bri : LED_MAX_BRI) / 255;
    for (int i = 0; i < n; i++) {
        struct rgb c = pixel(p, i, n);
        out[i * 3] = (uint8_t)clampf(c.r * k * wb.r, 0, 255);
        out[i * 3 + 1] = (uint8_t)clampf(c.g * k * wb.g, 0, 255);
        out[i * 3 + 2] = (uint8_t)clampf(c.b * k * wb.b, 0, 255);
    }
}

static const char *const names[L_MODES] = {"off", "solid", "breathe", "rainbow", "comet", "chase", "scanner", "sparkle", "fire", "follow", "reactive",
                                           "clock", "eye", "search", "nothing", "parts", "aurora", "stars", "mood", "update"};
const char *light_mode_name(int mode) { return mode >= 0 && mode < L_MODES ? names[mode] : "?"; }
int light_mode_of(const char *name)
{
    for (int i = 0; name && i < L_MODES; i++) if (strcmp(names[i], name) == 0) return i;
    return -1;
}
