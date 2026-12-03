/*
 * Test driver for marey_earcut: reads polygons from standard input, one per
 * line as "<n> x0 y0 x1 y1 ...", each number a C99 hexadecimal floating
 * constant (so the doubles are exact), and prints each one's triangles as
 * point indices on one line, "-" for none, or "x" when marey_earcut refuses
 * the polygon (returns -1).
 */
#include <stdio.h>
#include <stdlib.h>

#include "marey_earcut.h"

int main(void) {
  unsigned long n;
  while (scanf("%lu", &n) == 1) {
    double *xy = (double *)malloc(2 * n * sizeof(double) + 1);
    uint32_t *tri = (uint32_t *)malloc(3 * n * sizeof(uint32_t) + 1);
    unsigned long i;
    long count, t;
    if (xy == NULL || tri == NULL) return 2;
    for (i = 0; i < 2 * n; i++) {
      if (scanf("%la", &xy[i]) != 1) return 1;
    }
    count = marey_earcut(xy, (uint32_t)n, tri);
    if (count < 0) {
      puts("x"); /* refused */
      free(xy);
      free(tri);
      continue;
    }
    if (count == 0) fputs("-", stdout);
    for (t = 0; t < 3 * count; t++) printf("%s%lu", t > 0 ? " " : "", (unsigned long)tri[t]);
    putchar('\n');
    free(xy);
    free(tri);
  }
  return 0;
}
