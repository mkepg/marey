/*
 * marey_png.c: the PNG writer (see marey_png.h).
 *
 * The file is laid out as the PNG specification (ISO/IEC 15948) gives it:
 *
 *   signature  89 50 4E 47 0D 0A 1A 0A
 *   IHDR       width, height, bit depth 8, colour type 6 (RGBA),
 *              compression 0, filter 0, interlace 0
 *   IDAT       zlib header 78 01 (deflate, 32 KiB window, no dictionary,
 *              (0x78 * 256 + 0x01) % 31 == 0), then stored blocks, then the
 *              Adler-32 of the uncompressed data, big-endian
 *   IEND
 *
 * The uncompressed data is each row's filter byte (0, "None") followed by
 * its pixels. A stored block is one byte holding BFINAL in bit 0 and
 * BTYPE 00 in bits 1-2 (the rest of the byte is padding, since a stored
 * block's length starts on a byte boundary), then LEN and its one's
 * complement NLEN, both little-endian, then LEN bytes; LEN is at most 65535.
 * The data is streamed: no buffer the size of the image is allocated.
 *
 * The CRC table is filled on first use, unguarded, so the first PNG must
 * not be written from two threads at once.
 */
#include "marey_png.h"


#define STORED_MAX 65535u

static uint32_t crc_table[256];
static int crc_table_ready = 0;

static void make_crc_table(void) {
  uint32_t n, k;
  for (n = 0; n < 256; n++) {
    uint32_t c = n;
    for (k = 0; k < 8; k++) c = (c & 1u) ? 0xedb88320u ^ (c >> 1) : c >> 1;
    crc_table[n] = c;
  }
  crc_table_ready = 1;
}

uint32_t marey_crc32(uint32_t crc, const uint8_t *data, size_t len) {
  size_t i;
  uint32_t c = crc ^ 0xffffffffu;
  if (!crc_table_ready) make_crc_table();
  for (i = 0; i < len; i++) c = crc_table[(c ^ data[i]) & 0xffu] ^ (c >> 8);
  return c ^ 0xffffffffu;
}

uint32_t marey_adler32(uint32_t adler, const uint8_t *data, size_t len) {
  uint32_t a = adler & 0xffffu, b = adler >> 16;
  while (len > 0) {
    /* 5552 is the most bytes before b can overflow 32 bits (zlib's NMAX). */
    size_t n = len < 5552 ? len : 5552, i;
    for (i = 0; i < n; i++) {
      a += data[i];
      b += a;
    }
    a %= 65521u;
    b %= 65521u;
    data += n;
    len -= n;
  }
  return (b << 16) | a;
}

/* The uncompressed length, the number of stored blocks and the IDAT length. */
typedef struct png_layout {
  uint64_t raw;
  uint64_t blocks;
  uint64_t idat;
  uint64_t file;
} png_layout;

static int layout_of(uint32_t width, uint32_t height, png_layout *l) {
  if (width == 0 || height == 0) return 0;
  /* At most (2^32 - 1) * (1 + 4 * (2^32 - 1)), which overflows 64 bits; refuse long before. */
  if (width > 0x3fffffffu) return 0;
  l->raw = (uint64_t)height * (1u + 4u * (uint64_t)width);
  if (l->raw > 0x7fffffffu) return 0;
  l->blocks = (l->raw + STORED_MAX - 1) / STORED_MAX;
  l->idat = 2 + 5 * l->blocks + l->raw + 4;
  if (l->idat > 0x7fffffffu) return 0;
  /* signature, IHDR (12 + 13), IDAT (12 + data), IEND (12) */
  l->file = 8 + 25 + 12 + l->idat + 12;
  if (l->file > (uint64_t)(size_t)-1) return 0;
  return 1;
}

size_t marey_png_size(uint32_t width, uint32_t height) {
  png_layout l;
  return layout_of(width, height, &l) ? (size_t)l.file : 0;
}

/* A chunk being written: its CRC so far, and whether every write succeeded. */
typedef struct png_out {
  FILE *f;
  uint32_t crc;
  int ok;
} png_out;

static void put(png_out *o, const uint8_t *p, size_t n) {
  o->crc = marey_crc32(o->crc, p, n);
  if (fwrite(p, 1, n, o->f) != n) o->ok = 0;
}

static void be32(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)(v >> 24);
  p[1] = (uint8_t)(v >> 16);
  p[2] = (uint8_t)(v >> 8);
  p[3] = (uint8_t)v;
}

/* Starts a chunk: its length (outside the CRC), then its type (inside). */
static void chunk_begin(png_out *o, const char *type, uint32_t length) {
  uint8_t len[4];
  be32(len, length);
  if (fwrite(len, 1, 4, o->f) != 4) o->ok = 0;
  o->crc = 0;
  put(o, (const uint8_t *)type, 4);
}

static void chunk_end(png_out *o) {
  uint8_t crc[4];
  be32(crc, o->crc);
  if (fwrite(crc, 1, 4, o->f) != 4) o->ok = 0;
}

/* The zlib stream inside IDAT: stored blocks opened as the data arrives. */
typedef struct stored_stream {
  png_out *o;
  uint64_t left;       /* uncompressed bytes not yet written */
  uint32_t block_left; /* bytes left in the open block */
  uint32_t adler;
} stored_stream;

static void stream_put(stored_stream *z, const uint8_t *p, size_t n) {
  while (n > 0) {
    size_t take;
    if (z->block_left == 0) {
      const uint32_t len = z->left < STORED_MAX ? (uint32_t)z->left : STORED_MAX;
      uint8_t head[5];
      head[0] = (uint8_t)(z->left == len ? 1 : 0); /* BFINAL on the last block; BTYPE 00 */
      head[1] = (uint8_t)(len & 0xffu);
      head[2] = (uint8_t)(len >> 8);
      head[3] = (uint8_t)(~len & 0xffu);
      head[4] = (uint8_t)((~len >> 8) & 0xffu);
      put(z->o, head, 5);
      z->block_left = len;
    }
    take = n < z->block_left ? n : z->block_left;
    put(z->o, p, take);
    z->adler = marey_adler32(z->adler, p, take);
    z->block_left -= (uint32_t)take;
    z->left -= take;
    p += take;
    n -= take;
  }
}

int marey_png_write(FILE *f, const uint8_t *rgba, uint32_t width, uint32_t height) {
  static const uint8_t signature[8] = {0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a};
  static const uint8_t zlib_header[2] = {0x78, 0x01};
  static const uint8_t filter_none = 0;
  png_layout l;
  png_out o;
  stored_stream z;
  uint8_t ihdr[13], adler[4];
  uint32_t y;

  if (f == NULL || rgba == NULL || !layout_of(width, height, &l)) return 0;
  o.f = f;
  o.crc = 0;
  o.ok = fwrite(signature, 1, 8, f) == 8;

  be32(ihdr, width);
  be32(ihdr + 4, height);
  ihdr[8] = 8;  /* bit depth */
  ihdr[9] = 6;  /* colour type: RGBA */
  ihdr[10] = 0; /* compression: deflate */
  ihdr[11] = 0; /* filter method 0 */
  ihdr[12] = 0; /* no interlace */
  chunk_begin(&o, "IHDR", 13);
  put(&o, ihdr, 13);
  chunk_end(&o);

  chunk_begin(&o, "IDAT", (uint32_t)l.idat);
  put(&o, zlib_header, 2);
  z.o = &o;
  z.left = l.raw;
  z.block_left = 0;
  z.adler = 1;
  for (y = 0; y < height; y++) {
    stream_put(&z, &filter_none, 1);
    stream_put(&z, rgba + (size_t)y * width * 4u, (size_t)width * 4u);
  }
  be32(adler, z.adler);
  put(&o, adler, 4);
  chunk_end(&o);

  chunk_begin(&o, "IEND", 0);
  chunk_end(&o);
  return o.ok;
}

int marey_png_write_file(const char *path, const uint8_t *rgba, uint32_t width, uint32_t height) {
  FILE *f;
  int ok;
  if (path == NULL || marey_png_size(width, height) == 0) return 0;
  f = fopen(path, "wb");
  if (f == NULL) return 0;
  ok = marey_png_write(f, rgba, width, height);
  if (fclose(f) != 0) ok = 0;
  return ok;
}
