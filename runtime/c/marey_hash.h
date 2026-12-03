/*
 * marey_hash: ECMAScript number formatting and the export's `frames` hash.
 *
 * This unit is for the desktop player and for verification. A device build
 * that only plays a scene can leave it out. It reproduces two things from the
 * reference TypeScript runtime exactly:
 *
 *   - `Number::toString(x)`, ECMA-262's number-to-string conversion, which
 *     `String(x)` and `JSON.stringify` both use;
 *   - `hashFrames` (src/compiler/export/frameHash.ts): FNV-1a, 32-bit, over
 *     `JSON.stringify(frames)`, one UTF-16 code unit at a time.
 */
#ifndef MAREY_HASH_H
#define MAREY_HASH_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/*
 * Writes ECMAScript `Number::toString(x)` into `out`, NUL-terminated, and
 * returns its length (at most 25). `-0` is written "0"; NaN and the
 * infinities are written "NaN", "Infinity" and "-Infinity".
 */
size_t marey_fmt_double(double x, char out[32]);

/* FNV-1a, 32-bit, as `hashFrames` computes it. */
#define MAREY_FNV_OFFSET 0x811c9dc5u
#define MAREY_FNV_PRIME 0x01000193u

/*
 * Feeds UTF-8 text into the hash as the UTF-16 code units JavaScript would
 * iterate: one unit per code point below U+10000, a surrogate pair above it.
 * The text must be well-formed UTF-8.
 */
void marey_fnv_text(uint32_t *h, const char *utf8, size_t len);

/* Feeds `JSON.stringify(s)` for a well-formed UTF-8 string `s`. */
void marey_fnv_json_string(uint32_t *h, const char *utf8, size_t len);

/* Feeds `JSON.stringify(x)`: `Number::toString(x)`, or "null" when x is not finite. */
void marey_fnv_json_number(uint32_t *h, double x);

/* `MAREY_COLOR_NONE` in `color` stands for a group's `color: null`. */
#define MAREY_COLOR_NONE (-1L)

/*
 * One object's state in one frame: the fields of `ObjectSnapshot`
 * (src/compiler/renderer/frameSampler.ts), in its key order.
 */
typedef struct marey_object_state {
  const char *id; /* NUL-terminated UTF-8 */
  double x;
  double y;
  double rotation;
  double scale_x;
  double scale_y;
  double alpha;
  int visible;
  long color; /* 0xRRGGBB, or MAREY_COLOR_NONE */
} marey_object_state;

/*
 * Accumulates the hash of `JSON.stringify(frames)` one frame and one object
 * at a time, so a caller needs no storage for the whole sequence:
 *
 *   marey_frames_hash fh;
 *   marey_frames_hash_begin(&fh);
 *   for each frame:
 *     marey_frames_hash_begin_frame(&fh, index, tick);
 *     for each object: marey_frames_hash_object(&fh, &state);
 *     marey_frames_hash_end_frame(&fh);
 *   h = marey_frames_hash_end(&fh);
 */
typedef struct marey_frames_hash {
  uint32_t h;
  unsigned long frames;  /* frames begun so far */
  unsigned long objects; /* objects in the current frame */
} marey_frames_hash;

void marey_frames_hash_begin(marey_frames_hash *fh);
void marey_frames_hash_begin_frame(marey_frames_hash *fh, double index, double tick);
void marey_frames_hash_object(marey_frames_hash *fh, const marey_object_state *o);
void marey_frames_hash_end_frame(marey_frames_hash *fh);
uint32_t marey_frames_hash_end(marey_frames_hash *fh);

/* Writes `h` as `hashFrames` returns it: 8 lowercase hex digits and a NUL. */
void marey_hash_hex(uint32_t h, char out[9]);

#ifdef __cplusplus
}
#endif

#endif /* MAREY_HASH_H */
