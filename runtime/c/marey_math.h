/*
 * marey_math: the deterministic maths and the easing curves.
 *
 * A port of src/compiler/detMath.ts (sine and cosine in degrees, and the
 * exponential, built only from operations IEEE-754 specifies exactly) and of
 * src/compiler/renderer/easing.ts (the easing curves, the spring included),
 * plus JavaScript's `Math.round`. Each function returns the same double as
 * the TypeScript function it names, bit for bit.
 *
 * That holds only when every double expression is evaluated in double
 * precision, in the order written, with no fused multiply-add: compile with
 * -ffp-contract=off and without -ffast-math. This header refuses to compile
 * where FLT_EVAL_METHOD is not 0 (x87 extended precision, for instance),
 * since that would round differently.
 */
#ifndef MAREY_MATH_H
#define MAREY_MATH_H

#include <float.h>

#if !defined(FLT_EVAL_METHOD) || FLT_EVAL_METHOD != 0
#error "Marey's runtime needs FLT_EVAL_METHOD == 0: doubles evaluated as doubles (on x86, SSE2 rather than x87)"
#endif

#if FLT_RADIX != 2 || DBL_MANT_DIG != 53 || DBL_MAX_EXP != 1024 || DBL_MIN_EXP != -1021
#error "Marey's runtime needs double to be IEEE-754 binary64"
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* Degrees per radian, the double nearest 180/pi (detMath.ts RAD_TO_DEG). */
#define MAREY_RAD_TO_DEG 0x1.ca5dc1a63c1f8p+5 /* 57.29577951308232 */

/* The spring's settle tolerance (easing.ts SPRING_EPSILON). */
#define MAREY_SPRING_EPSILON 1e-4

/*
 * The easings. The first five are the language's `easing` values
 * (languageContract.ts EASING_VALUES); `cut` and `hold` are the
 * reduced-motion variant's internal curves. Any other value is evaluated as
 * `linear`, as evaluateEasing's `default` case does.
 */
typedef enum marey_easing {
  MAREY_EASE_LINEAR = 0,
  MAREY_EASE_IN = 1,
  MAREY_EASE_OUT = 2,
  MAREY_EASE_IN_OUT = 3,
  MAREY_EASE_SPRING = 4,
  MAREY_EASE_CUT = 5,
  MAREY_EASE_HOLD = 6
} marey_easing;

/* easing.ts ReleaseEnd: null, "start" and "end". */
typedef enum marey_release_end {
  MAREY_RELEASE_NONE = 0,
  MAREY_RELEASE_START = 1,
  MAREY_RELEASE_END = 2
} marey_release_end;

/* detMath.ts sinDeg: sin of an angle in degrees, exact at every multiple of 90. */
double marey_sin_deg(double deg);

/* detMath.ts cosDeg: cos of an angle in degrees, exact at every multiple of 90. */
double marey_cos_deg(double deg);

/* detMath.ts detExp: e^x; Infinity above 709, 0 below -708, NaN for NaN. */
double marey_det_exp(double x);

/*
 * JavaScript's Math.round: the integer nearest x, a tie going toward
 * positive infinity (2.5 to 3, -2.5 to -2), and -0 for x in [-0.5, -0].
 * NaN, the infinities and every |x| >= 2^52 are returned unchanged. C's
 * round() differs at negative ties and is not used.
 */
double marey_js_round(double x);

/*
 * easing.ts springOmega: the spring's natural frequency for `bounce`. The
 * TypeScript memoises it per bounce; this computes it on every call (60
 * bisection steps), so a caller computes it once per spring and passes it
 * to marey_evaluate_easing.
 */
double marey_spring_omega(double bounce);

/* easing.ts releaseEndOf, from an animation's handoff, yoyo and loop flags. */
marey_release_end marey_release_end_of(int handoff, int yoyo, int loop);

/*
 * easing.ts evaluateEasing: eased progress for linear progress t. `bounce`
 * shapes only the spring; the IR always carries it, so there is no default.
 * `omega` is marey_spring_omega(bounce) for a spring, the value the
 * TypeScript's springOmega memoises; every other curve ignores it.
 */
double marey_evaluate_easing(double t, marey_easing easing, marey_release_end release, double bounce, double omega);

#ifdef __cplusplus
}
#endif

#endif /* MAREY_MATH_H */
