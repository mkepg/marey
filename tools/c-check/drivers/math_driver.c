/*
 * Test driver for marey_math. Usage: math_driver <mode> <in.bin> <out.bin>.
 *
 * Reads little-endian binary64 rows from <in.bin> and writes one
 * little-endian binary64 result per row to <out.bin>:
 *
 *   sin, cos, exp, round, omega   one double per row: the argument
 *   easing                        four: t, bounce, easing code, release code
 *   release                       three: handoff, yoyo, loop (0 or 1); the
 *                                 result is the marey_release_end value
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "marey_math.h"

static double read_double(const unsigned char *b) {
  uint64_t bits = 0;
  double x;
  int i;
  for (i = 7; i >= 0; i--) bits = (bits << 8) | b[i];
  memcpy(&x, &bits, sizeof x);
  return x;
}

static void write_double(FILE *out, double x) {
  unsigned char b[8];
  uint64_t bits;
  int i;
  memcpy(&bits, &x, sizeof bits);
  for (i = 0; i < 8; i++) b[i] = (unsigned char)(bits >> (8 * i));
  fwrite(b, 1, 8, out);
}

int main(int argc, char **argv) {
  FILE *in;
  FILE *out;
  const char *mode;
  int width;
  unsigned char b[32];
  if (argc != 4) {
    fprintf(stderr, "usage: math_driver <mode> <in.bin> <out.bin>\n");
    return 2;
  }
  mode = argv[1];
  if (strcmp(mode, "easing") == 0) {
    width = 4;
  } else if (strcmp(mode, "release") == 0) {
    width = 3;
  } else if (strcmp(mode, "sin") == 0 || strcmp(mode, "cos") == 0 || strcmp(mode, "exp") == 0 ||
             strcmp(mode, "round") == 0 || strcmp(mode, "omega") == 0) {
    width = 1;
  } else {
    fprintf(stderr, "math_driver: unknown mode %s\n", mode);
    return 2;
  }
  in = fopen(argv[2], "rb");
  out = fopen(argv[3], "wb");
  if (!in || !out) {
    fprintf(stderr, "math_driver: cannot open files\n");
    return 2;
  }
  while (fread(b, 1, (size_t)(8 * width), in) == (size_t)(8 * width)) {
    double x = read_double(b);
    double r;
    if (width == 4) {
      double bounce = read_double(b + 8);
      int easing = (int)read_double(b + 16);
      int release = (int)read_double(b + 24);
      /* The omega the core's runner keeps: marey_spring_omega(bounce) for a spring. */
      double omega = easing == MAREY_EASE_SPRING ? marey_spring_omega(bounce) : 0;
      r = marey_evaluate_easing(x, (marey_easing)easing, (marey_release_end)release, bounce, omega);
    } else if (width == 3) {
      r = (double)marey_release_end_of(x != 0, read_double(b + 8) != 0, read_double(b + 16) != 0);
    } else if (mode[0] == 's') {
      r = marey_sin_deg(x);
    } else if (mode[0] == 'c') {
      r = marey_cos_deg(x);
    } else if (mode[0] == 'e') {
      r = marey_det_exp(x);
    } else if (mode[0] == 'r') {
      r = marey_js_round(x);
    } else {
      r = marey_spring_omega(x);
    }
    write_double(out, r);
  }
  if (fclose(out) != 0) return 2;
  fclose(in);
  return 0;
}
