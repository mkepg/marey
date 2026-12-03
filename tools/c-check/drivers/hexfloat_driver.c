/*
 * Test driver for the C header's numbers. Built with a generated
 * "hexfloat_values.h" that defines, for VALUE_COUNT doubles:
 *
 *   values[i]    the hex floating constant `hexFloat` wrote, compiled;
 *   texts[i]     the same constant as a string, for strtod;
 *   expected[i]  the double's bit pattern, from JavaScript.
 *
 * Prints "<literal mismatches> <strtod mismatches>", then one line per
 * mismatch (at most 20), and exits 0.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "hexfloat_values.h"

static uint64_t bits_of(double x) {
  uint64_t b;
  memcpy(&b, &x, sizeof b);
  return b;
}

static void print_bits(uint64_t b) {
  int i;
  for (i = 60; i >= 0; i -= 4) putchar("0123456789abcdef"[(b >> i) & 0xf]);
}

int main(void) {
  unsigned long literal = 0;
  unsigned long parsed = 0;
  unsigned long shown = 0;
  unsigned long i;
  for (i = 0; i < VALUE_COUNT; i++) {
    char *end = NULL;
    double viaStrtod = strtod(texts[i], &end);
    int literalOk = bits_of(values[i]) == (uint64_t)expected[i];
    int strtodOk = bits_of(viaStrtod) == (uint64_t)expected[i] && end != NULL && *end == '\0';
    if (!literalOk) literal++;
    if (!strtodOk) parsed++;
    if ((!literalOk || !strtodOk) && shown < 20) {
      shown++;
      printf("#%lu %s literal ", i, texts[i]);
      print_bits(bits_of(values[i]));
      printf(" strtod ");
      print_bits(bits_of(viaStrtod));
      printf("\n");
    }
  }
  printf("%lu %lu\n", literal, parsed);
  return 0;
}
