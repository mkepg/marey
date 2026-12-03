/*
 * marey_png: a dependency-free PNG writer for the desktop player.
 *
 * A desktop unit, not part of the core: it uses <stdio.h>. It writes an 8-bit
 * RGBA image (colour type 6, no interlace) as a PNG of three chunks, IHDR,
 * one IDAT and IEND. The IDAT holds a zlib stream (RFC 1950) of deflate
 * "stored" blocks (RFC 1951 section 3.2.4): the image is written
 * uncompressed, each row behind filter byte 0, so no compressor is needed
 * and the output is exact by construction. Each chunk carries the CRC-32
 * PNG specifies, and the zlib stream its Adler-32.
 */
#ifndef MAREY_PNG_H
#define MAREY_PNG_H

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#ifdef __cplusplus
extern "C" {
#endif

/* CRC-32 as PNG uses it (ISO 3309, reflected 0xEDB88320), continued from `crc`; start with 0. */
uint32_t marey_crc32(uint32_t crc, const uint8_t *data, size_t len);

/* Adler-32 (RFC 1950), continued from `adler`; start with 1. */
uint32_t marey_adler32(uint32_t adler, const uint8_t *data, size_t len);

/*
 * The size in bytes of the PNG marey_png_write writes for a width x height
 * image, or 0 when either is 0 or the image is too large for one IDAT chunk
 * (a chunk's length is at most 2^31 - 1).
 */
size_t marey_png_size(uint32_t width, uint32_t height);

/*
 * Writes `rgba` (width * height pixels, 4 bytes each, rows top to bottom,
 * straight alpha) to `out` as a PNG. Returns 1, or 0 when the size is
 * refused (see marey_png_size) or a write fails.
 */
int marey_png_write(FILE *out, const uint8_t *rgba, uint32_t width, uint32_t height);

/* marey_png_write to a file at `path`, which it creates or truncates. Returns 1, or 0. */
int marey_png_write_file(const char *path, const uint8_t *rgba, uint32_t width, uint32_t height);

#ifdef __cplusplus
}
#endif

#endif /* MAREY_PNG_H */
