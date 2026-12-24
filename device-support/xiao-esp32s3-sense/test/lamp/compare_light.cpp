// Every pixel of every effect: the lamp's own light.cpp against light_fx.c, with the same random numbers. compare_light.sh
#include <cstdint>
#include <cstdio>
#include <cstdlib>
static uint32_t ra = 7, rb = 7;
static uint32_t rnd(uint32_t &s) { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; }
#include "light.cpp"
uint32_t esp_random() { return rnd(ra); }
int64_t esp_timer_get_time() { return 0; }
#undef LED_PIN
#undef LED_COUNT
#undef LED_START_DEG
#undef LED_DIR
#undef LED_MAX_BRI
#undef LED_ROLL_SIGN
extern "C" {
#include "../../main/light.h"
}
static uint32_t mine() { return rnd(rb); }
int main()
{
    fx_random = mine;
    int frames = 0, wrong = 0, worst = 0; long lit = 0;
    double t = 1000;
    for (int turn = 0; turn < 3; turn++) for (int mode = 0; mode < theirs::NMODES; mode++) {
        theirs::Params p; struct light q;
        p.mode = (theirs::Mode)mode; q.mode = (enum light_mode)mode;
        p.c1 = {(float)(turn * 90 + 20), 177, 92}; q.c1 = {(float)(turn * 90 + 20), 177, 92};
        p.c2 = {0, (float)turn * 100, 50}; q.c2 = {0, (float)turn * 100, 50};
        p.bri = q.bri = 100 + turn * 77; p.spd = q.spd = 10 + turn * 40; p.w = q.w = 3 + turn * 6; p.ct = q.ct = 2700 + turn * 1900;
        p.aim = q.aim = 90 + turn * 100; p.eye = q.eye = turn / 2.0f; p.progress = q.progress = 0.37f * turn;
        for (int f = 0; f < 1500; f++, frames++) {                           // 50 s each
            float mo = f % 600 < 200 ? 0.8f : 0, di = f % 900 < 450 ? 20 : -20, ro = (float)(f % 120 - 60);
            theirs::set(p); theirs::P.progress = p.progress;
            theirs::setMotion(mo, di, ro); fx_motion(mo, di, ro);
            t += 0.0333;
            theirs::render(t);
            uint8_t out[LED_COUNT * 3];
            fx_frame(&q, t, theirs::P.tod, out);
            bool bad = false;
            for (int i = 0; i < LED_COUNT * 3; i++) { int d = abs(out[i] - theirs::frame[i]); lit += out[i]; if (d > worst) worst = d; if (d > 1) bad = true; }
            wrong += bad;
        }
        if (strcmp(theirs::modeName((theirs::Mode)mode), light_mode_name(mode))) { printf("name %d\n", mode); wrong++; }
    }
    printf("%d frames of %d effects, %d wrong, largest difference %d of 255, light seen %ld\n", frames, (int)theirs::NMODES, wrong, worst, lit);
    return wrong != 0;
}
