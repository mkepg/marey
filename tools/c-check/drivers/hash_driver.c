/*
 * Test driver for the frames hash. argv[1] is a little-endian binary file:
 *
 *   u32 cases
 *   per case:   u32 frames
 *   per frame:  f64 index, f64 tick, u32 objects
 *   per object: u32 id_len, id bytes (UTF-8), f64 x, y, rotation, scaleX,
 *               scaleY, alpha, u32 visible, i32 color (-1 for null)
 *
 * Writes each case's hash, as 8 hex digits and "\n", to argv[2].
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "marey_hash.h"

static FILE *in;

static void fail(const char *what) {
  fprintf(stderr, "hash_driver: %s\n", what);
  exit(2);
}

static uint32_t read_u32(void) {
  unsigned char b[4];
  if (fread(b, 1, 4, in) != 4) fail("truncated input");
  return (uint32_t)b[0] | ((uint32_t)b[1] << 8) | ((uint32_t)b[2] << 16) | ((uint32_t)b[3] << 24);
}

static double read_f64(void) {
  unsigned char b[8];
  uint64_t bits = 0;
  double x;
  int i;
  if (fread(b, 1, 8, in) != 8) fail("truncated input");
  for (i = 7; i >= 0; i--) bits = (bits << 8) | b[i];
  memcpy(&x, &bits, sizeof x);
  return x;
}

int main(int argc, char **argv) {
  FILE *out;
  uint32_t cases, c;
  static char id[65536];
  if (argc != 3) fail("usage: hash_driver <frames.bin> <out.txt>");
  in = fopen(argv[1], "rb");
  out = fopen(argv[2], "wb");
  if (!in || !out) fail("cannot open files");
  cases = read_u32();
  for (c = 0; c < cases; c++) {
    marey_frames_hash fh;
    uint32_t frames, f;
    char hex[9];
    marey_frames_hash_begin(&fh);
    frames = read_u32();
    for (f = 0; f < frames; f++) {
      double index = read_f64();
      double tick = read_f64();
      uint32_t objects = read_u32(), o;
      marey_frames_hash_begin_frame(&fh, index, tick);
      for (o = 0; o < objects; o++) {
        marey_object_state s;
        uint32_t len = read_u32();
        uint32_t color;
        if (len >= sizeof id) fail("id too long");
        if (fread(id, 1, len, in) != len) fail("truncated id");
        id[len] = 0;
        s.id = id;
        s.x = read_f64();
        s.y = read_f64();
        s.rotation = read_f64();
        s.scale_x = read_f64();
        s.scale_y = read_f64();
        s.alpha = read_f64();
        s.visible = read_u32() != 0;
        color = read_u32();
        s.color = color == 0xffffffffu ? MAREY_COLOR_NONE : (long)color;
        marey_frames_hash_object(&fh, &s);
      }
      marey_frames_hash_end_frame(&fh);
    }
    marey_hash_hex(marey_frames_hash_end(&fh), hex);
    fprintf(out, "%s\n", hex);
  }
  if (fclose(out) != 0) return 2;
  fclose(in);
  return 0;
}
