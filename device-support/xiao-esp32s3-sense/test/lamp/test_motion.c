// The lamp's motion on a PC with simple simulated motors: test/lamp/run.sh
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../../main/lamp_motion.h"
static int checks, bad;
#define OK(c, ...) do { checks++; if (!(c)) { bad++; printf("line %d: ", __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)

static struct sim { float at, goal, v; int top; bool on, dead, limp; } s[LM_JOINTS];
static struct lamp_motion m;
static uint64_t now;
static int cues, kept, given;
static float slow = 1;                                   // a loaded arm: slower than the speed it was given
static float lowest, jump;                               // the lowest rim height seen, and the largest distance between a motor and its goal when torque came on

static bool rd(void *a, int j, struct lm_reading *r)
{
    if (s[j].dead) return false;
    *r = (struct lm_reading){.online = true, .ok = true, .ticks = (int16_t)lroundf(s[j].at), .speed = (int16_t)s[j].v, .volt10 = 120, .temp = 30, .load = 10};
    return true;
}
static bool tq(void *a, int j, bool on)
{
    if (s[j].dead) return false;
    if (on && !s[j].on) jump = fmaxf(jump, fabsf(s[j].goal - s[j].at));
    s[j].on = on;
    return true;
}
static bool here(void *a, int j, int16_t t) { if (s[j].dead) return false; s[j].goal = t; jump = fmaxf(jump, fabsf(s[j].goal - s[j].at)); s[j].on = true; return true; }
static void mv(void *a, const uint8_t *w, int n, uint8_t acc, const uint16_t *t, const uint16_t *v)
{
    for (int i = 0; i < n; i++) { if (s[w[i]].dead) continue; s[w[i]].goal = t[i]; s[w[i]].top = v[i]; s[w[i]].on = true; }      // a goal switches a real motor on
}
static void cue(const struct lm_cue *c) { cues++; }
static void light(bool save) { if (save) kept++; else given++; }

static void run(int ms)
{
    for (int e = ms / 20; e > 0; e--) {
        now += 20;
        float q[LM_JOINTS];
        for (int j = 0; j < LM_JOINTS; j++) {
            float d = s[j].goal - s[j].at, step = (float)s[j].top * 0.02f * slow;
            s[j].v = 0;
            if (s[j].on && fabsf(d) > 0.4f) { s[j].at += fabsf(d) < step ? d : copysignf(step, d); s[j].v = copysignf(step * 50, d); }
            if (!s[j].on && s[j].limp) s[j].at += 5;
            struct lm_reading r;
            if (rd(NULL, j, &r)) m.now[j] = r; else m.now[j].ok = false;
            q[j] = lm_deg(j, (int)lroundf(s[j].at));
        }
        lowest = fminf(lowest, lm_floor_mm(q));
        lm_tick(&m, now);
    }
}
static void start(const float q[LM_JOINTS], bool found, bool want)
{
    memset(s, 0, sizeof s);
    lm_init(&m);
    m.bus = (struct lm_bus){NULL, rd, tq, here, mv};
    m.cue = cue; m.light = light;
    lowest = 1e9f; jump = 0; cues = kept = given = 0;
    for (int j = 0; j < LM_JOINTS; j++) { s[j].at = s[j].goal = lm_ticks(j, q[j]); s[j].on = found; rd(NULL, j, &m.now[j]); }
    lm_start(&m, found, want);
}
static bool at(const float *q) { for (int j = 0; j < LM_JOINTS; j++) if (!isnan(q[j]) && fabsf(lm_deg(j, (int)lroundf(s[j].at)) - q[j]) > 0.3f) return false; return true; }
static bool any_on(void) { for (int j = 0; j < LM_JOINTS; j++) if (s[j].on) return true; return false; }
static void one(int j, float v, float *q, bool *has) { memset(has, 0, LM_JOINTS); has[j] = true; q[j] = v; }

int main(void)
{
    const float desk[] = {0, 110, -40, -30, 0}, odd[] = {20, 100, -55, 20, 10}, low[] = {0, 35, -80, 0, 0};
    float q[LM_JOINTS]; bool has[LM_JOINTS]; char why[160];
    for (int j = 0; j < LM_JOINTS; j++) for (float d = lm_joint[j].lo; d <= lm_joint[j].hi; d++) OK(fabsf(lm_deg(j, lm_ticks(j, d)) - d) < 0.06f, "angle %d %f", j, d);
    OK(lm_ticks(0, 0.6f) == 2041 && lm_ticks(1, 110) == 2276 && lm_ticks(2, -40) == 1593, "ticks as on the lamp");
    OK(fabsf(lm_floor_mm(desk) - (108 + 130 * sinf(110 * .0174533f) + 130 * sinf(70 * .0174533f) + 80.3f * sinf(40 * .0174533f) - 89 * cosf(40 * .0174533f) - 55)) < 0.01f, "height");

    start(odd, false, false); run(500);                  // a start moves nothing
    OK(!any_on() && at(odd) && !m.torque, "start");
    start(odd, false, true); run(500);                   // torque comes back where the arm is
    OK(m.torque && any_on() && at(odd) && jump <= 1, "restored, jump %f", jump);
    start(odd, true, true); run(500);
    OK(m.torque && at(odd), "found on");

    for (int i = 0; i < lm_actions(); i++) {             // every action, from "desk" and from an odd pose
        for (int from = 0; from < 2; from++) {
            start(from ? odd : desk, true, true);
            bool gesture = i >= 10;
            OK(lm_play(&m, lm_action_name(i)), "play");
            OK(strcmp(lm_playing(&m), lm_action_name(i)) == 0, "name");
            int t = 0;
            while (*lm_playing(&m) && t < 30000) { run(20); t += 20; }
            run(1500);
            OK(t < 30000 && !m.floor_blocked, "%s ends (%d ms)", lm_action_name(i), t);
            if (gesture) OK(at(desk) && lm_safe(&m) && given == 1, "%s ends in desk, light given back %d", lm_action_name(i), given);
            else if (from == 0) OK(at(lm_action_pose(i)), "%s stays", lm_action_name(i));
            OK(lm_action_safe(i) == (i < 7) && (i >= 7 || lm_safe(&m)), "safe %s", lm_action_name(i));
            OK(lowest >= LM_FLOOR_MM, "%s: rim at %.0f mm", lm_action_name(i), lowest);
            OK((i >= 7) == (cues > 0), "%s: light", lm_action_name(i));
        }
    }
    OK(!lm_play(&m, "dance") && lm_play(&m, "") && lm_play(&m, NULL), "names");

    start(desk, true, true);                             // torque off: at once in a safe pose, else through "desk"
    lm_torque(&m, false); run(40);
    OK(!any_on() && at(desk), "off in a safe pose");
    start(odd, true, true);
    lm_torque(&m, false); run(40);
    OK(any_on() && !strcmp(lm_playing(&m), "desk"), "goes to desk first");
    run(5000);
    OK(!any_on() && !m.torque && at(desk), "then off");
    slow = 0.5f; start(odd, true, true);
    lm_torque(&m, false); run(8000);
    OK(!any_on() && at(desk), "a slow arm is let go only at desk");
    slow = 0.05f; start(odd, true, true);
    lm_torque(&m, false); run(8000);
    OK(!any_on(), "a stuck arm is let go in the end");
    slow = 1; start(odd, true, true);
    lm_torque(&m, false); run(500); lm_torque(&m, true); run(6000);
    OK(m.torque && any_on(), "on again on the way");
    start(odd, true, true);
    lm_torque(&m, false); run(500); one(LM_YAW, 30, q, has); lm_pose(&m, q, has); run(6000);
    OK(m.torque && fabsf(lm_deg(0, (int)s[0].at) - 30) < 0.3f, "a pose cancels it");

    start(desk, true, true);                             // limits and the desk
    one(LM_YAW, 500, q, has); OK(lm_pose(&m, q, has) && m.target[0] == 90, "clamped");
    one(LM_YAW, NAN, q, has); OK(lm_pose(&m, q, has) && m.target[0] == 90, "not a number");
    one(LM_YAW, INFINITY, q, has); OK(lm_pose(&m, q, has) && m.target[0] == 90, "endless");
    memset(has, 1, sizeof has); OK(!lm_pose(&m, low, has) && m.floor_blocked && fabsf(m.target[1] - 110) < 0.1f, "refused, %f mm", lm_floor_mm(low));
    srand(1);
    for (int i = 0; i < 20000; i++) {                    // no accepted target is ever below the limit
        for (int j = 0; j < LM_JOINTS; j++) { q[j] = (float)(rand() % 400 - 200); has[j] = rand() & 1; }
        lm_pose(&m, q, has);
        OK(lm_floor_mm(m.target) >= LM_FLOOR_MM, "floor");
        for (int j = 0; j < LM_JOINTS; j++) OK(m.target[j] >= lm_joint[j].lo && m.target[j] <= lm_joint[j].hi, "limits");
    }

    start(desk, false, false);                           // torque off: nothing moves, and the pose is dropped when it comes on
    one(LM_YAW, 60, q, has); lm_pose(&m, q, has); lm_play(&m, "spin"); run(3000);
    OK(!any_on() && at(desk), "no power, no move");
    lm_play(&m, ""); lm_torque(&m, true); run(500);
    OK(at(desk) && jump <= 1, "takes over where it is");

    start(desk, false, false);                           // one motor does not answer when torque comes on
    s[1].dead = true; lm_torque(&m, true); run(200);
    s[1].at += 100;                                      // somebody bends the arm
    one(LM_YAW, 20, q, has); lm_pose(&m, q, has); run(300);
    OK(!s[1].on, "a silent motor is not moved");
    s[1].dead = false; float was = s[1].at; run(300);
    OK(s[1].on && fabsf(s[1].at - was) <= 1 && jump <= 1, "and is taken over where it is, jump %f", jump);

    start(desk, true, true);                             // hold test
    OK(lm_hold_test(&m, 2, 1000, why, sizeof why), "%s", why);
    run(100); OK(!any_on() && m.hold.result == LM_RUNNING, "motors off");
    OK(!lm_hold_test(&m, 2, 1000, why, sizeof why) && *why, "one at a time");
    run(1200); OK(any_on() && m.hold.result == LM_HELD && at(desk), "held");
    s[1].limp = true;
    OK(lm_hold_test(&m, 9, 5000, why, sizeof why) && m.hold.max_deg == 4, "%s", why);
    run(3000); OK(any_on() && m.hold.result == LM_MOVED && m.hold.joint == 1 && fabsf(m.hold.drift[1]) < 6, "caught at %f", m.hold.drift[1]);
    start(desk, true, true); lm_hold_test(&m, 2, 5000, why, sizeof why); run(200); lm_torque(&m, false); run(6000);
    OK(!any_on() && m.hold.result == LM_CANCELLED, "cancelled, stays off");
    start(desk, true, true); m.now[1].load = -80; OK(!lm_hold_test(&m, 2, 1000, why, sizeof why) && strstr(why, "80"), "load");
    lm_play(&m, "wake"); m.now[1].load = 0; OK(!lm_hold_test(&m, 2, 1000, why, sizeof why), "gesture");
    printf("%d checks, %d wrong\n", checks, bad);
    return bad != 0;
}
