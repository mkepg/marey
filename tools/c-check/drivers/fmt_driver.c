/*
 * Test driver for marey_fmt_double: reads little-endian binary64 values from
 * the file argv[1] and writes one formatted value per line ("\n") to argv[2].
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "marey_hash.h"

int main(int argc, char **argv) {
  FILE *in;
  FILE *out;
  unsigned char b[8];
  char text[32];
  if (argc != 3) {
    fprintf(stderr, "usage: fmt_driver <doubles.bin> <out.txt>\n");
    return 2;
  }
  in = fopen(argv[1], "rb");
  out = fopen(argv[2], "wb");
  if (!in || !out) {
    fprintf(stderr, "cannot open files\n");
    return 2;
  }
  while (fread(b, 1, 8, in) == 8) {
    uint64_t bits = 0;
    double x;
    size_t n;
    int i;
    for (i = 7; i >= 0; i--) bits = (bits << 8) | b[i];
    memcpy(&x, &bits, sizeof x);
    n = marey_fmt_double(x, text);
    if (n != strlen(text)) {
      fprintf(stderr, "length %lu does not match the text written\n", (unsigned long)n);
      return 1;
    }
    text[n] = '\n';
    fwrite(text, 1, n + 1, out);
  }
  if (fclose(out) != 0) return 2;
  fclose(in);
  return 0;
}
