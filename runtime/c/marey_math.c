/*
 * marey_math.c: a port of src/compiler/detMath.ts and
 * src/compiler/renderer/easing.ts, operation for operation.
 *
 * The TypeScript is the specification. Every expression below is written in
 * the order the TypeScript writes it, so that each +, -, * and / rounds at
 * the same point; C's left-to-right associativity of these operators is the
 * same as JavaScript's. JavaScript's `%` is C's fmod, `Math.floor`,
 * `Math.abs` and `Math.sqrt` are floor, fabs and sqrt, and all four are exact
 * or correctly rounded. Nothing else from <math.h> is used.
 *
 * Constants are written as hexadecimal floating literals, so the double is
 * the one the TypeScript's comments give by bit pattern, not a decimal the
 * compiler converts; each comment holds the TypeScript's decimal.
 */
#include "marey_math.h"

#include <math.h>
#include <stdint.h>
#include <string.h>

/* ------------------------------------------------------------------------ */
/* detMath.ts                                                               */

/* pi/180 in three parts (detMath.ts DEG_TO_RAD and its split). */
static const double DEG_TO_RAD = 0x1.1df46a2529d39p-6;       /* 0.017453292519943295 */
static const double DEG_TO_RAD_HI = 0x1.1df46a0000000p-6;    /* 0.01745329238474369 */
static const double DEG_TO_RAD_LO = 0x1.294e9c8000000p-33;   /* 1.3519960498364902e-10 */
static const double DEG_TO_RAD_TAIL = 0x1.5c1d8becdd291p-62; /* 2.9486522708701687e-19 */

/* Veltkamp's splitting constant, 2^27 + 1. */
static const double SPLIT = 134217729.0;

/* sin kernel coefficients (fdlibm k_sin.c). */
static const double S1 = -0x1.5555555555549p-3; /* -1.66666666666666324348e-1 */
static const double S2 = 0x1.111111110f8a6p-7;  /*  8.33333333332248946124e-3 */
static const double S3 = -0x1.a01a019c161d5p-13; /* -1.98412698298579493134e-4 */
static const double S4 = 0x1.71de357b1fe7dp-19;  /*  2.75573137070700676789e-6 */
static const double S5 = -0x1.ae5e68a2b9cebp-26; /* -2.50507602534068634195e-8 */
static const double S6 = 0x1.5d93a5acfd57cp-33;  /*  1.58969099521155010221e-10 */

/* cos kernel coefficients (fdlibm k_cos.c). */
static const double C1 = 0x1.555555555554cp-5;   /*  4.16666666666666019037e-2 */
static const double C2 = -0x1.6c16c16c15177p-10; /* -1.38888888888741095749e-3 */
static const double C3 = 0x1.a01a019cb1590p-16;  /*  2.48015872894767294178e-5 */
static const double C4 = -0x1.27e4f809c52adp-22; /* -2.75573143513906633035e-7 */
static const double C5 = 0x1.1ee9ebdb4b1c4p-29;  /*  2.08757232129817482790e-9 */
static const double C6 = -0x1.8fae9be8838d4p-37; /* -1.13596475577881948265e-11 */

/* detMath.ts sinKernel: sin(x + y) for x in [0, pi/4] radians. */
static double sin_kernel(double x, double y) {
  const double z = x * x;
  const double v = z * x;
  const double r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

/* detMath.ts cosKernel: cos(x + y) for x in [0, pi/4] radians. */
static double cos_kernel(double x, double y) {
  const double z = x * x;
  const double r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  const double hz = 0.5 * z;
  const double w = 1 - hz;
  return w + ((1 - w - hz) + (z * r - x * y));
}

/* detMath.ts firstOctant: sin (or cos) of d degrees for d in [0, 45]. */
static double first_octant(double d, int sine) {
  const double c = SPLIT * d;
  const double dh = c - (c - d);
  const double dl = d - dh;
  const double p = d * DEG_TO_RAD;
  const double e =
      dh * DEG_TO_RAD_HI - p + dh * DEG_TO_RAD_LO + dl * DEG_TO_RAD_HI + dl * DEG_TO_RAD_LO + d * DEG_TO_RAD_TAIL;
  const double hi = p + e;
  const double lo = e - (hi - p);
  return sine ? sin_kernel(hi, lo) : cos_kernel(hi, lo);
}

/* detMath.ts sinFirstQuadrant: sin(a degrees) for a in [0, 90]. */
static double sin_first_quadrant(double a) {
  return a <= 45 ? first_octant(a, 1) : first_octant(90 - a, 0);
}

/* detMath.ts cosFirstQuadrant: cos(a degrees) for a in [0, 90]. */
static double cos_first_quadrant(double a) {
  return a <= 45 ? first_octant(a, 0) : first_octant(90 - a, 1);
}

/* detMath.ts sinDeg. */
double marey_sin_deg(double deg) {
  double a = fmod(fabs(deg), 360);
  int negative = deg < 0;
  double v;
  if (a >= 180) {
    a -= 180;
    negative = !negative;
  }
  if (a > 90) a = 180 - a;
  v = sin_first_quadrant(a);
  if (v == 0) return 0;
  return negative ? -v : v;
}

/* detMath.ts cosDeg. */
double marey_cos_deg(double deg) {
  double a = fmod(fabs(deg), 360);
  int negative = 0;
  double v;
  if (a > 180) a = 360 - a;
  if (a > 90) {
    a = 180 - a;
    negative = 1;
  }
  v = cos_first_quadrant(a);
  return negative ? -v : v;
}

/* ln 2 in two parts (Cody-Waite), and 1/ln 2 (detMath.ts). */
static const double LN2_HI = 0x1.62e42fee00000p-1;  /* 6.93147180369123816490e-1 */
static const double LN2_LO = 0x1.a39ef35793c76p-33; /* 1.90821492927058770002e-10 */
static const double INV_LN2 = 0x1.71547652b82fep+0; /* 1.44269504088896338700 */

/* exp's rational-form coefficients (fdlibm e_exp.c). */
static const double P1 = 0x1.555555555553ep-3;   /*  1.66666666666666019037e-1 */
static const double P2 = -0x1.6c16c16bebd93p-9;  /* -2.77777777770155933842e-3 */
static const double P3 = 0x1.1566aaf25de2cp-14;  /*  6.61375632143793436117e-5 */
static const double P4 = -0x1.bbd41c5d26bf1p-20; /* -1.65339022054652515390e-6 */
static const double P5 = 0x1.6376972bea4d0p-25;  /*  4.13813679705723846039e-8 */

/* detMath.ts EXP_MAX and EXP_MIN. */
static const double EXP_MAX = 709;
static const double EXP_MIN = -708;

/*
 * detMath.ts powerOfTwo: 2^k for integer k in [-1022, 1023], built from its
 * exponent bits. detExp's range keeps k in [-1021, 1023].
 */
static double power_of_two(double k) {
  const uint64_t bits = (uint64_t)((int32_t)k + 1023) << 52;
  double out;
  memcpy(&out, &bits, sizeof out);
  return out;
}

/* detMath.ts detExp. */
double marey_det_exp(double x) {
  double k, hi, lo, r, t, c, y;
  /* NaN is returned as it came; JavaScript's NaN has no payload to match. */
  if (x != x) return x;
  if (x > EXP_MAX) return HUGE_VAL;
  if (x < EXP_MIN) return 0;
  k = floor(x * INV_LN2 + 0.5);
  hi = x - k * LN2_HI;
  lo = k * LN2_LO;
  r = hi - lo;
  t = r * r;
  c = r - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  y = 1 - (lo - (r * c) / (2 - c) - hi);
  return y * power_of_two(k);
}

/* ------------------------------------------------------------------------ */
/* JavaScript's Math.round (ECMA-262, Math.round)                           */

/*
 * The integer nearest x, a tie going toward positive infinity, as
 * `Math.round` defines it. It is not floor(x + 0.5): that sum rounds for
 * 0.49999999999999994 (giving 1) and for odd integers at and above 2^52.
 *
 * x - floor(x) is exact for every finite x outside (-0.5, 0) (the fraction
 * of a double is representable at its own ulp, and is 0 from 2^52 up, where
 * every double is an integer), so there comparing it with 0.5 decides the tie
 * exactly and adds no rounding of its own. For x in (-0.5, 0) it is 1 + x,
 * which can round (at -1e-20 it gives 1). The exact value lies in (0.5, 1),
 * and rounding to nearest cannot carry it below 0.5, which is representable,
 * so the comparison still holds, f becomes 0 and the result is -0: what
 * `Math.round` gives for every x there. NaN and the infinities fail the
 * comparison (inf - inf is NaN) and come back unchanged. A result of zero
 * from a negative x is -0, as `Math.round` requires for x in [-0.5, -0]; -0
 * itself is kept, since floor(-0) is -0 and its fraction is 0.
 */
double marey_js_round(double x) {
  double f;
  f = floor(x);
  if (x - f >= 0.5) f += 1;
  if (f == 0 && x < 0) return -0.0;
  return f;
}

/* ------------------------------------------------------------------------ */
/* easing.ts                                                                */

/* easing.ts OMEGA_LO, OMEGA_HI and OMEGA_STEPS: springOmega's bracket. */
static const double OMEGA_LO = 1;
static const double OMEGA_HI = 200;
#define OMEGA_STEPS 60

/*
 * easing.ts springOmega. The bisection takes exactly OMEGA_STEPS steps with
 * no exit that depends on the data, so it reaches the TypeScript's double.
 * The TypeScript memoises per bounce. The core keeps no mutable static
 * state, so it keeps the result per runner instead: marey.c's new_runner
 * calls this once and passes it to every evaluation of that spring. The
 * function is pure, so a kept result is the double a fresh call returns.
 */
double marey_spring_omega(double bounce) {
  const double zeta = 1 - bounce;
  const int critical = zeta == 1;
  const double envelope_scale = critical ? 1 : sqrt(1 - zeta * zeta);
  double lo = OMEGA_LO;
  double hi = OMEGA_HI;
  int i;
  for (i = 0; i < OMEGA_STEPS; i++) {
    const double mid = 0.5 * (lo + hi);
    const double residual = critical ? marey_det_exp(-mid) * (1 + mid) : marey_det_exp(-zeta * mid) / envelope_scale;
    if (residual > MAREY_SPRING_EPSILON) lo = mid;
    else hi = mid;
  }
  return hi;
}

/*
 * easing.ts springCurve: the damped oscillator for t in (0, 1). Critically
 * damped exactly when zeta is 1, never within a tolerance. `w` is
 * springOmega(bounce), which the TypeScript reads from its memo and the
 * caller here passes in.
 */
static double spring_curve(double t, double bounce, double w) {
  const double zeta = 1 - bounce;
  double wd, deg;
  if (zeta == 1) {
    const double wt = w * t;
    return 1 - marey_det_exp(-wt) * (1 + wt);
  }
  wd = w * sqrt(1 - zeta * zeta);
  deg = wd * t * MAREY_RAD_TO_DEG;
  return 1 - marey_det_exp(-zeta * w * t) * (marey_cos_deg(deg) + ((zeta * w) / wd) * marey_sin_deg(deg));
}

/* easing.ts releaseEndOf. */
marey_release_end marey_release_end_of(int handoff, int yoyo, int loop) {
  /* A loop never completes, so it never hands off (TYPE_HANDOFF_LOOP). */
  if (!handoff || loop) return MAREY_RELEASE_NONE;
  return yoyo ? MAREY_RELEASE_START : MAREY_RELEASE_END;
}

/* easing.ts evaluateEasing, its tests in the same order. */
double marey_evaluate_easing(double t, marey_easing easing, marey_release_end release, double bounce, double omega) {
  /* Before the clamp to 1 below: `hold` stays at its start even at t = 1. */
  if (easing == MAREY_EASE_HOLD) return 0;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (easing == MAREY_EASE_CUT) return 1;

  /* Before the release-end swaps, which do not apply to a spring. */
  if (easing == MAREY_EASE_SPRING) return spring_curve(t, bounce, omega);

  if (release == MAREY_RELEASE_END) {
    /* Slopes 2 -> 0.5 and 0 -> 0.5. */
    if (easing == MAREY_EASE_OUT) return t * (2 + t * (-1.5 + 0.5 * t));
    if (easing == MAREY_EASE_IN_OUT) return t * t * (2.5 - 1.5 * t);
  } else if (release == MAREY_RELEASE_START) {
    /* Slopes 0.5 -> 2 and 0.5 -> 0. */
    if (easing == MAREY_EASE_IN) return t * (0.5 + 0.5 * t * t);
    if (easing == MAREY_EASE_IN_OUT) return t * (0.5 + t * (2 - 1.5 * t));
  }

  switch (easing) {
    case MAREY_EASE_IN:
      return t * t;
    case MAREY_EASE_OUT:
      return t * (2 - t);
    case MAREY_EASE_IN_OUT:
      return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    case MAREY_EASE_LINEAR:
    default:
      return t;
  }
}
