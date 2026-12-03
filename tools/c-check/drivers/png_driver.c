/*
 * Test driver for the PNG writer: fills a width x height RGBA image with the
 * bytes of a 32-bit linear congruential generator from `seed` (Numerical
 * Recipes' constants, each byte the top 8 bits of the next state), writes it
 * with marey_png_write_file, and prints marey_png_size.
 *
 *   png_driver <width> <height> <seed> <out.png>
 *
 * png.test.ts generates the same bytes and decodes the file.
 */
#include <stdio.h>
#include <stdlib.h>

#include "marey_png.h"

int main(int argc, char **argv) {
  unsigned long w, h, i;
  uint32_t state;
  uint8_t *rgba;
  if (argc != 5) return 1;
  w = strtoul(argv[1], NULL, 10);
  h = strtoul(argv[2], NULL, 10);
  state = (uint32_t)strtoul(argv[3], NULL, 10);
  rgba = (uint8_t *)malloc(w * h * 4 + 1);
  if (rgba == NULL) return 2;
  for (i = 0; i < w * h * 4; i++) {
    state = state * 1664525u + 1013904223u;
    rgba[i] = (uint8_t)(state >> 24);
  }
  if (!marey_png_write_file(argv[4], rgba, (uint32_t)w, (uint32_t)h)) return 3;
  printf("%lu\n", (unsigned long)marey_png_size((uint32_t)w, (uint32_t)h));
  free(rgba);
  return 0;
}
