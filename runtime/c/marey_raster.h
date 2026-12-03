/*
 * marey_raster: a reference rasteriser for the draw list (Phase 10D spec §3.3).
 *
 * A desktop unit, not part of the core: it allocates its buffers with
 * malloc and uses libm's sin, cos and sqrt freely, since nothing it computes
 * feeds the `frames` hash. It implements the draw-list callback
 * (marey_draw_fn) into an RGBA image, so that a frame the runtime plays can
 * be written as a PNG without a browser.
 *
 * It draws what `marey export --format png` draws, as PixiJS 8 draws it
 * (src/compiler/renderer/builder.ts, src/compiler/export/frameRaster.ts):
 *
 *   - circle, rectangle and polygon are filled; line is stroked open, with
 *     PixiJS's default stroke style (alignment 0.5, butt caps, miter joins,
 *     miter limit 10). Circles and strokes are tessellated as PixiJS
 *     tessellates them (buildCircle.mjs, buildLine.mjs), and a polygon is
 *     filled with the triangles earcut gives (marey_earcut.h);
 *   - each object's colour at its composed alpha, quantised to 8 bits as
 *     PixiJS packs a vertex colour, blended source-over with premultiplied
 *     alpha (ONE, ONE_MINUS_SRC_ALPHA) into an 8-bit target;
 *   - with four samples per pixel at the standard 4x MSAA positions, as the
 *     export's render texture is multisampled (antialias: true, 4 samples),
 *     with vertices snapped to 1/16 of a pixel and the samples averaged when
 *     the frame is resolved (marey_raster.c says how each was measured). The
 *     resolve rule reproduces SwiftShader's resolve, the export's rasteriser;
 *     it was chosen by measurement, with no source read, and may differ in
 *     the last bit from a frame exported on a hardware GPU;
 *   - over the scene's background.
 *
 * Text is not drawn: it needs a font engine, and the draw list hands a host
 * that has one the content, size and transform. Each text item is counted in
 * `text_skipped`.
 *
 * The export draws a frame at the scene's own size, where `fit` changes
 * nothing. At any other output size the scene is laid out by its `fit`, as
 * the live player lays it out (src/compiler/renderer/mountScene.ts): the
 * scene's rectangle is filled with its background and clips what is drawn,
 * and the rest of the output is the letterbox colour.
 *
 * Usage, per frame:
 *
 *   marey_raster r;
 *   if (!marey_raster_init(&r, scene, 0, 0, 0x000000)) ...   (0, 0: the scene's size)
 *   marey_raster_clear(&r);
 *   marey_draw(&player, marey_raster_draw, &r);
 *   marey_raster_resolve(&r);                  (r.pixels now holds the frame)
 *   marey_raster_free(&r);
 */
#ifndef MAREY_RASTER_H
#define MAREY_RASTER_H

#include <stddef.h>
#include <stdint.h>

#include "marey.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Samples per pixel. */
#define MAREY_RASTER_SAMPLES 4

/* One edge crossing of a sample row: where, and which way the edge runs. */
typedef struct marey_raster_crossing {
  double x;
  int winding;
} marey_raster_crossing;

typedef struct marey_raster {
  uint32_t width;  /* output pixels */
  uint32_t height;
  /* The resolved frame: width * height pixels, RGBA, straight alpha, rows top to bottom. */
  uint8_t *pixels;
  /* Per sample, premultiplied RGBA: (y * width + x) * MAREY_RASTER_SAMPLES + s. */
  uint8_t *samples;
  /* Per sample, how many of the current object's triangles cover it. */
  uint8_t *cover;

  /* Scene to output, from the scene's fit: x' = x * scale_x + offset_x. */
  double scale_x, scale_y, offset_x, offset_y;
  /* The scene's rectangle in output pixels: the bounds mask. */
  double clip_x0, clip_y0, clip_x1, clip_y1;
  double scene_width, scene_height;
  int32_t background; /* 0xRRGGBB */
  int32_t letterbox;  /* 0xRRGGBB, outside the scene's rectangle */

  /* Scratch: vertices, a polygon's triangles and one sample row's crossings. */
  double *verts;
  size_t verts_cap;
  uint32_t *triangles;
  size_t triangles_cap;
  marey_raster_crossing *crossings;
  size_t crossings_cap;

  /* Pixels the current object's coverage touched, inclusive; empty when x0 > x1. */
  int64_t touch_x0, touch_y0, touch_x1, touch_y1;

  uint32_t text_skipped; /* text items given to marey_raster_draw since the last clear */
  /*
   * Set when something could not be drawn: a buffer could not be grown, a
   * size would not fit in a size_t, or a circle is too large to tessellate.
   * The frame is then incomplete. It stays set until marey_raster_init clears
   * it (marey_raster_free does not), and `failure` says why, in English, for
   * the first such case.
   */
  int failed;
  const char *failure;
} marey_raster;

/*
 * Prepares a rasteriser for `scene` at width x height output pixels, or at
 * the scene's own size (rounded to whole pixels) when both are 0, where every
 * fit draws the scene unscaled. `letterbox` (0xRRGGBB) colours the output
 * outside the scene's rectangle. Returns 1, or 0 when a size is 0 or memory
 * runs out.
 */
int marey_raster_init(marey_raster *r, const marey_scene *scene, uint32_t width, uint32_t height, int32_t letterbox);

/* Starts a frame: the letterbox, then the scene's background over its rectangle. */
void marey_raster_clear(marey_raster *r);

/* The draw-list callback: draws one item. `raster` is the marey_raster. */
void marey_raster_draw(void *raster, const marey_draw_item *item);

/* Averages each pixel's samples into `pixels`. */
void marey_raster_resolve(marey_raster *r);

void marey_raster_free(marey_raster *r);

#ifdef __cplusplus
}
#endif

#endif /* MAREY_RASTER_H */
