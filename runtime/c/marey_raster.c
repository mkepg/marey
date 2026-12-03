/*
 * marey_raster.c: the reference rasteriser (see marey_raster.h).
 *
 * Coverage
 * --------
 * The export's frames come from a 4x multisampled WebGL render texture
 * (frameRaster.ts asks extract.canvas for `antialias: true`, and PixiJS's
 * GlRenderTargetAdaptor allocates such a target with 4 samples). So this
 * rasteriser keeps four samples per pixel, at the standard 4x positions
 * (D3D 10.1 and Vulkan's standard sample locations), blends every object into
 * each sample it covers, and averages the four when the frame is resolved.
 * That is what a multisampled target does, which keeps edges close to the
 * export's even though they are not expected to match exactly (spec §5.3).
 *
 * A sample is covered by a polygon under the non-zero rule, tested at the
 * sample's own position with half-open spans: a sample exactly on a left or
 * top edge is inside, one on a right or bottom edge is not. Every crossing is
 * computed from the edge's upper end to its lower end, whichever way the
 * polygon runs, so two triangles that share an edge compute the same
 * crossing and cover each sample along it exactly once, as a GPU's fill
 * convention does.
 *
 * What is drawn as one polygon and what as triangles follows PixiJS, since
 * WebGL blends a sample once for each triangle that covers it. A circle (a
 * fan from its centre) and a rectangle (two triangles) are convex and their
 * triangles do not overlap, so each is drawn as one polygon. A polygon is
 * drawn as the triangles earcut gives (marey_earcut.c): for a simple outline
 * they tile its inside, but where the outline crosses itself they can leave
 * parts of it out, cover parts outside it, or overlap. A stroke is a strip
 * of triangles that can overlap at a join. Both are drawn triangle by
 * triangle, and a sample is blended once for each triangle that covers it.
 *
 * Colour
 * ------
 * BatchableGraphics.color packs a vertex's alpha into 8 bits as
 * `alpha * 255 << 24`, which truncates, and the batch shader premultiplies:
 * vColor = (rgb * a, a), each channel read back as byte / 255. The blend is
 * PixiJS's "normal" mode on premultiplied alpha, ONE and
 * ONE_MINUS_SRC_ALPHA, into an 8-bit target, rounding to the nearest byte.
 *
 * Sub-pixel precision
 * -------------------
 * Before coverage is tested, every vertex in output space is rounded to the
 * nearest 1/16 of a pixel, as a GPU rasteriser fixes vertex positions to a
 * sub-pixel grid. The export's Chromium is forced onto SwiftShader, and 1/16
 * (4 fractional bits, the minimum OpenGL ES allows) is the grid that matched
 * its frames best of those measured below. It decides
 * which samples an edge passing within 1/32 of a pixel of a sample covers:
 * a thin stroke whose edge lands on y = 7.1 snaps to 7.125, exactly on the
 * sample there.
 *
 * Resolve
 * -------
 * A pixel is the average of its four samples taken in pairs, each average
 * rounding up: ((s0 + s1 + 1) / 2 + (s2 + s3 + 1) / 2 + 1) / 2. This rule
 * reproduces SwiftShader's resolve, the export's rasteriser; it was chosen by
 * the measurement below, with no source read, and may differ in the last bit
 * from a frame exported on a hardware GPU.
 *
 * Measured
 * --------
 * These three choices were each measured against the export over the
 * gallery's ten drawable scenes at frames 0, 30, 60 and 90 (20,736,000
 * pixels), as the share of pixels exactly equal to the export's:
 *
 *   as built (1/16 grid, pairwise resolve, standard positions)   99.998%
 *   no vertex snapping                                           99.768%
 *   a 1/256 grid                                                 99.769%
 *   a 1/8 grid                                                   99.607%
 *   one rounded average of all four samples, (sum + 2) / 4        98.773%
 *   the standard positions mirrored vertically                   98.814%
 *
 * None of them moves a frame of the pixel check across its threshold (every
 * variant passes it): they decide the last bits of edge pixels. The check's
 * metric is not involved in choosing them; the exact-match share is.
 */
#include "marey_raster.h"

#include "marey_earcut.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

/* The standard 4x sample positions within a pixel, top-left origin. */
static const double SAMPLE_X[MAREY_RASTER_SAMPLES] = {0.375, 0.875, 0.125, 0.625};
static const double SAMPLE_Y[MAREY_RASTER_SAMPLES] = {0.125, 0.375, 0.625, 0.875};

static const double PI = 3.14159265358979323846;

/* Sub-pixel positions per pixel a vertex can take; see "Sub-pixel precision" above. */
static const double SUBPIXELS = 16;

/* Marks the frame failed, keeping the first reason. */
static void fail(marey_raster *r, const char *reason) {
  if (!r->failed) r->failure = reason;
  r->failed = 1;
}

/*
 * Whether `items` elements of `per` * `elem_size` bytes each fit in a size_t;
 * when they do not, the frame is marked failed. Every buffer this rasteriser
 * grows is sized through it, so no size computation can wrap.
 */
static int fits(marey_raster *r, size_t items, size_t per, size_t elem_size) {
  if (per != 0 && items > SIZE_MAX / elem_size / per) {
    fail(r, "a shape needs a buffer larger than a size_t can count");
    return 0;
  }
  return 1;
}

/* Grows r->verts to hold `points` points, two doubles each. */
static int grow_verts(marey_raster *r, size_t points) {
  size_t doubles;
  double *v;
  if (!fits(r, points, 2, sizeof(double))) return 0;
  doubles = 2 * points;
  if (doubles <= r->verts_cap) return 1;
  v = (double *)realloc(r->verts, doubles * sizeof(double));
  if (v == NULL) {
    fail(r, "out of memory");
    return 0;
  }
  r->verts = v;
  r->verts_cap = doubles;
  return 1;
}

/* Grows r->triangles to hold `triangles` triangles, three indices each. */
static int grow_triangles(marey_raster *r, size_t triangles) {
  size_t n;
  uint32_t *t;
  if (!fits(r, triangles, 3, sizeof(uint32_t))) return 0;
  n = 3 * triangles;
  if (n <= r->triangles_cap) return 1;
  t = (uint32_t *)realloc(r->triangles, n * sizeof(uint32_t));
  if (t == NULL) {
    fail(r, "out of memory");
    return 0;
  }
  r->triangles = t;
  r->triangles_cap = n;
  return 1;
}

static int grow_crossings(marey_raster *r, size_t n) {
  marey_raster_crossing *c;
  if (!fits(r, n, 1, sizeof(marey_raster_crossing))) return 0;
  if (n <= r->crossings_cap) return 1;
  c = (marey_raster_crossing *)realloc(r->crossings, n * sizeof(marey_raster_crossing));
  if (c == NULL) {
    fail(r, "out of memory");
    return 0;
  }
  r->crossings = c;
  r->crossings_cap = n;
  return 1;
}

int marey_raster_init(marey_raster *r, const marey_scene *scene, uint32_t width, uint32_t height, int32_t letterbox) {
  size_t pixels;
  memset(r, 0, sizeof *r);
  if (scene == NULL || (width == 0) != (height == 0)) return 0;
  r->scene_width = scene->width;
  r->scene_height = scene->height;
  r->background = scene->background;
  r->letterbox = letterbox;

  if (width == 0) {
    /* The export's own size: the renderer's canvas is the scene's size, rounded, and fit is bypassed. */
    const double w = floor(scene->width + 0.5), h = floor(scene->height + 0.5);
    if (!(w >= 1 && h >= 1 && w <= 65535 && h <= 65535)) return 0;
    width = (uint32_t)w;
    height = (uint32_t)h;
    r->scale_x = r->scale_y = 1;
    r->offset_x = r->offset_y = 0;
  } else {
    /* mountScene.ts updateLayout: the scene laid out in a host of this size. */
    const double sw = width, sh = height, lw = scene->width, lh = scene->height;
    if (width > 65535 || height > 65535 || !(lw > 0 && lh > 0)) return 0;
    switch (scene->fit) {
      case MAREY_FIT_CONTAIN:
      case MAREY_FIT_COVER: {
        const double ax = sw / lw, ay = sh / lh;
        const double s = scene->fit == MAREY_FIT_CONTAIN ? (ax < ay ? ax : ay) : (ax > ay ? ax : ay);
        r->scale_x = r->scale_y = s;
        r->offset_x = (sw - lw * s) / 2;
        r->offset_y = (sh - lh * s) / 2;
        break;
      }
      case MAREY_FIT_FILL:
        r->scale_x = sw / lw;
        r->scale_y = sh / lh;
        r->offset_x = r->offset_y = 0;
        break;
      default:
        r->scale_x = r->scale_y = 1;
        r->offset_x = r->offset_y = 0;
        break;
    }
  }
  r->width = width;
  r->height = height;
  r->clip_x0 = r->offset_x;
  r->clip_y0 = r->offset_y;
  r->clip_x1 = r->offset_x + scene->width * r->scale_x;
  r->clip_y1 = r->offset_y + scene->height * r->scale_y;

  /* At most 65535 * 65535 pixels, which fits a 32-bit size_t; their 16 bytes of samples each may not. */
  pixels = (size_t)width * height;
  if (pixels > SIZE_MAX / (MAREY_RASTER_SAMPLES * 4)) return 0;
  r->pixels = (uint8_t *)malloc(pixels * 4);
  r->samples = (uint8_t *)malloc(pixels * MAREY_RASTER_SAMPLES * 4);
  r->cover = (uint8_t *)calloc(pixels * MAREY_RASTER_SAMPLES, 1);
  if (r->pixels == NULL || r->samples == NULL || r->cover == NULL || !grow_verts(r, 32) || !grow_crossings(r, 64)) {
    marey_raster_free(r);
    return 0;
  }
  r->touch_x0 = r->touch_y0 = 1;
  r->touch_x1 = r->touch_y1 = 0;
  return 1;
}

void marey_raster_free(marey_raster *r) {
  free(r->pixels);
  free(r->samples);
  free(r->cover);
  free(r->verts);
  free(r->crossings);
  free(r->triangles);
  r->pixels = r->samples = r->cover = NULL;
  r->verts = NULL;
  r->crossings = NULL;
  r->triangles = NULL;
  r->verts_cap = r->crossings_cap = r->triangles_cap = 0;
}

/* ------------------------------------------------------------------------ */
/* Coverage                                                                 */

static int by_x(const void *a, const void *b) {
  const double xa = ((const marey_raster_crossing *)a)->x, xb = ((const marey_raster_crossing *)b)->x;
  return xa < xb ? -1 : xa > xb ? 1 : 0;
}

/* Marks samples px + SAMPLE_X[s] in [xa, xb) of row py, inside the clip, as covered once more. */
static void cover_span(marey_raster *r, int64_t py, int s, double xa, double xb) {
  const double sx = SAMPLE_X[s];
  double lo = ceil(xa - sx), hi = ceil(xb - sx) - 1;
  const double clip_lo = ceil(r->clip_x0 - sx), clip_hi = ceil(r->clip_x1 - sx) - 1;
  int64_t x0, x1, x;
  if (lo < clip_lo) lo = clip_lo;
  if (hi > clip_hi) hi = clip_hi;
  if (lo < 0) lo = 0;
  if (hi > (double)r->width - 1) hi = (double)r->width - 1;
  if (!(lo <= hi)) return;
  x0 = (int64_t)lo;
  x1 = (int64_t)hi;
  for (x = x0; x <= x1; x++) {
    uint8_t *c = &r->cover[((size_t)py * r->width + (size_t)x) * MAREY_RASTER_SAMPLES + (size_t)s];
    if (*c < 255) (*c)++;
  }
  if (r->touch_x0 > r->touch_x1) {
    r->touch_x0 = x0;
    r->touch_x1 = x1;
    r->touch_y0 = r->touch_y1 = py;
  } else {
    if (x0 < r->touch_x0) r->touch_x0 = x0;
    if (x1 > r->touch_x1) r->touch_x1 = x1;
    if (py < r->touch_y0) r->touch_y0 = py;
    if (py > r->touch_y1) r->touch_y1 = py;
  }
}

/*
 * Covers, once, every sample inside the polygon `p` (n points, output
 * space) under the non-zero rule, after rounding its points in place to the
 * sub-pixel grid. A polygon with a non-finite coordinate covers nothing, as
 * WebGL draws nothing for a triangle it cannot place.
 */
static void cover_polygon(marey_raster *r, double *p, size_t n) {
  double ymin, ymax, row0, row1;
  int64_t py, y0, y1;
  size_t i;
  if (n < 3) return;
  for (i = 0; i < n; i++) {
    const double x = p[2 * i], y = p[2 * i + 1];
    if (!(x - x == 0) || !(y - y == 0)) return;
    /* Vertices snap to the rasteriser's sub-pixel grid; see "Sub-pixel precision" above. */
    p[2 * i] = floor(x * SUBPIXELS + 0.5) / SUBPIXELS;
    p[2 * i + 1] = floor(y * SUBPIXELS + 0.5) / SUBPIXELS;
  }
  ymin = ymax = p[1];
  for (i = 0; i < n; i++) {
    const double y = p[2 * i + 1];
    if (y < ymin) ymin = y;
    if (y > ymax) ymax = y;
  }
  if (!grow_crossings(r, n)) return;
  /* Rows whose samples (py + 0.125 .. py + 0.875) can fall in [ymin, ymax]. */
  row0 = floor(ymin);
  row1 = floor(ymax);
  if (row0 < 0) row0 = 0;
  if (row1 > (double)r->height - 1) row1 = (double)r->height - 1;
  if (!(row0 <= row1)) return;
  y0 = (int64_t)row0;
  y1 = (int64_t)row1;

  for (py = y0; py <= y1; py++) {
    int s;
    for (s = 0; s < MAREY_RASTER_SAMPLES; s++) {
      const double y = (double)py + SAMPLE_Y[s];
      size_t count = 0, j;
      int winding = 0;
      double start = 0;
      if (y < r->clip_y0 || y >= r->clip_y1) continue;
      for (i = 0; i < n; i++) {
        const double *a = &p[2 * i], *b = &p[2 * ((i + 1) % n)];
        const double *lo, *hi;
        int w;
        if (a[1] == b[1]) continue;
        if (a[1] < b[1]) {
          lo = a;
          hi = b;
          w = 1;
        } else {
          lo = b;
          hi = a;
          w = -1;
        }
        if (y < lo[1] || y >= hi[1]) continue;
        r->crossings[count].x = lo[0] + (y - lo[1]) * (hi[0] - lo[0]) / (hi[1] - lo[1]);
        r->crossings[count].winding = w;
        count++;
      }
      if (count < 2) continue;
      if (count == 2) {
        if (r->crossings[0].x > r->crossings[1].x) {
          const marey_raster_crossing t = r->crossings[0];
          r->crossings[0] = r->crossings[1];
          r->crossings[1] = t;
        }
      } else {
        qsort(r->crossings, count, sizeof(marey_raster_crossing), by_x);
      }
      for (j = 0; j < count; j++) {
        const int before = winding;
        winding += r->crossings[j].winding;
        if (before == 0 && winding != 0) {
          start = r->crossings[j].x;
        } else if (before != 0 && winding == 0) {
          cover_span(r, py, s, start, r->crossings[j].x);
        }
      }
    }
  }
}

static uint8_t to_byte(double v) {
  const double b = floor(v * 255 + 0.5);
  return (uint8_t)(b < 0 ? 0 : b > 255 ? 255 : b);
}

/*
 * Blends `rgb` at `alpha` into every covered sample, once per cover, and
 * clears the cover. The alpha byte is BatchableGraphics.color's truncation of
 * alpha * 255, with the group alpha clamped to [0, 1] as
 * updateRenderGroupTransforms.mjs clamps it.
 */
static void blend_cover(marey_raster *r, int32_t rgb, double alpha) {
  const double clamped = alpha > 0 ? (alpha < 1 ? alpha : 1) : 0;
  const double a = (double)(unsigned)(clamped * 255) / 255;
  const double inv = 1 - a;
  const double sr = (double)((rgb >> 16) & 0xff) / 255 * a;
  const double sg = (double)((rgb >> 8) & 0xff) / 255 * a;
  const double sb = (double)(rgb & 0xff) / 255 * a;
  int64_t x, y;
  if (r->touch_x0 > r->touch_x1) return;
  for (y = r->touch_y0; y <= r->touch_y1; y++) {
    for (x = r->touch_x0; x <= r->touch_x1; x++) {
      const size_t base = ((size_t)y * r->width + (size_t)x) * MAREY_RASTER_SAMPLES;
      int s;
      for (s = 0; s < MAREY_RASTER_SAMPLES; s++) {
        uint8_t *px = &r->samples[(base + (size_t)s) * 4];
        unsigned times = r->cover[base + (size_t)s], t;
        r->cover[base + (size_t)s] = 0;
        for (t = 0; t < times; t++) {
          px[0] = to_byte(sr + (double)px[0] / 255 * inv);
          px[1] = to_byte(sg + (double)px[1] / 255 * inv);
          px[2] = to_byte(sb + (double)px[2] / 255 * inv);
          px[3] = to_byte(a + (double)px[3] / 255 * inv);
        }
      }
    }
  }
  r->touch_x0 = r->touch_y0 = 1;
  r->touch_x1 = r->touch_y1 = 0;
}

/* ------------------------------------------------------------------------ */
/* Frames                                                                   */

void marey_raster_clear(marey_raster *r) {
  const size_t n = (size_t)r->width * r->height * MAREY_RASTER_SAMPLES;
  double rect[8];
  size_t i;
  for (i = 0; i < n; i++) {
    r->samples[i * 4] = (uint8_t)((r->letterbox >> 16) & 0xff);
    r->samples[i * 4 + 1] = (uint8_t)((r->letterbox >> 8) & 0xff);
    r->samples[i * 4 + 2] = (uint8_t)(r->letterbox & 0xff);
    r->samples[i * 4 + 3] = 255;
  }
  /* mountScene.ts's background rectangle, under the same bounds mask as the objects. */
  rect[0] = r->clip_x0;
  rect[1] = r->clip_y0;
  rect[2] = r->clip_x1;
  rect[3] = r->clip_y0;
  rect[4] = r->clip_x1;
  rect[5] = r->clip_y1;
  rect[6] = r->clip_x0;
  rect[7] = r->clip_y1;
  cover_polygon(r, rect, 4);
  blend_cover(r, r->background, 1);
  r->text_skipped = 0;
}

void marey_raster_resolve(marey_raster *r) {
  const size_t n = (size_t)r->width * r->height;
  size_t i;
  for (i = 0; i < n; i++) {
    const uint8_t *s = &r->samples[i * MAREY_RASTER_SAMPLES * 4];
    uint8_t *out = &r->pixels[i * 4];
    unsigned c[4];
    int ch;
    /* Pairwise averages that round up; see "Resolve" at the top of this file. */
    for (ch = 0; ch < 4; ch++) {
      c[ch] = (((unsigned)s[ch] + s[4 + ch] + 1) / 2 + ((unsigned)s[8 + ch] + s[12 + ch] + 1) / 2 + 1) / 2;
    }
    /* Straight alpha, as a canvas's image data holds it; the scene's frames are opaque. */
    if (c[3] == 0) {
      c[0] = c[1] = c[2] = 0;
    } else if (c[3] < 255) {
      for (ch = 0; ch < 3; ch++) {
        const unsigned v = (c[ch] * 255 + c[3] / 2) / c[3];
        c[ch] = v > 255 ? 255 : v;
      }
    }
    for (ch = 0; ch < 4; ch++) out[ch] = (uint8_t)c[ch];
  }
}

/* ------------------------------------------------------------------------ */
/* Geometry                                                                 */

/* Maps the first `count` local points in r->verts to output space, in place. */
static void to_output(marey_raster *r, const marey_draw_item *it, size_t count) {
  size_t i;
  for (i = 0; i < count; i++) {
    const double x = r->verts[2 * i], y = r->verts[2 * i + 1];
    const double sx = it->a * x + it->c * y + it->tx;
    const double sy = it->b * x + it->d * y + it->ty;
    r->verts[2 * i] = sx * r->scale_x + r->offset_x;
    r->verts[2 * i + 1] = sy * r->scale_y + r->offset_y;
  }
}

/*
 * The most points per quarter-turn a circle is drawn with, 2^24: a radius of
 * about 2.7e13 px. PixiJS would need 2^26 points (a gigabyte of vertices) to
 * draw a circle this size, and a larger one is refused rather than converted:
 * the quarter-turn count is computed in double, and converting a double past
 * SIZE_MAX to size_t is undefined behaviour in C.
 */
#define MAX_CIRCLE_SEGMENTS 16777216.0

/*
 * A circle's outline, as buildCircle.mjs (pixi.js 8.16.0) builds a circle of
 * radius `radius` at (radius, radius): 4n points, n = ceil(2.3 * sqrt(2r)),
 * one every quarter-turn / n. Returns the number of points, 0 for none, and
 * marks the frame failed for a radius too large to draw.
 */
static size_t circle_points(marey_raster *r, double radius) {
  const double c = radius;
  double segments;
  size_t n, i, q;
  if (!(radius > 0)) return 0;
  segments = ceil(2.3 * sqrt(radius + radius));
  if (!(segments <= MAX_CIRCLE_SEGMENTS)) {
    fail(r, "a circle's radius is too large to draw");
    return 0;
  }
  n = (size_t)segments;
  if (!grow_verts(r, 4 * n)) return 0;
  for (i = 0; i < n; i++) {
    const double a = PI / 2 * ((double)i / (double)n);
    const double cs = i == 0 ? 1 : cos(a), sn = i == 0 ? 0 : sin(a);
    for (q = 0; q < 4; q++) {
      double x, y;
      switch (q) {
        case 0: x = c + cs * radius; y = c + sn * radius; break;
        case 1: x = c - sn * radius; y = c + cs * radius; break;
        case 2: x = c - cs * radius; y = c - sn * radius; break;
        default: x = c + sn * radius; y = c - cs * radius; break;
      }
      r->verts[2 * (q * n + i)] = x;
      r->verts[2 * (q * n + i) + 1] = y;
    }
  }
  return 4 * n;
}

/* Appends a point to the stroke under construction. */
#define PUSH(px_, py_)               \
  do {                               \
    v[2 * count] = (px_);            \
    v[2 * count + 1] = (py_);        \
    count++;                         \
  } while (0)

/*
 * A stroke's triangle strip, as buildLine.mjs (pixi.js 8.16.0) builds it for
 * builder.ts's `poly(points, false).stroke({ width })`: an open path,
 * GraphicsContext.defaultStrokeStyle's alignment 0.5 (so both weights are
 * 1), butt caps, miter joins and miter limit 10. The `round` and `square`
 * branches of that function are for styles builder.ts never sets and are
 * left out. Writes the strip's points to r->verts and returns how many there
 * are; consecutive triples are its triangles.
 */
static size_t line_strip(marey_raster *r, const marey_point *pts, size_t length, double stroke_width) {
  const double width = stroke_width / 2;
  const double width_squared = width * width;
  const double miter_limit_squared = 10.0 * 10.0;
  const double inner_weight = 1, outer_weight = 1; /* (1 - 0.5) * 2 and 0.5 * 2 */
  double x0, y0, x1, y1, x2, y2, perp_x, perp_y, perp1_x, perp1_y, dist;
  size_t count = 0, i;
  double *v;
  if (length < 2) return 0;
  /* At most 6 points per interior point (a join) and 2 at each end; length is at most 2^32 - 1. */
  if (length > (SIZE_MAX - 8) / 6) {
    fail(r, "a line has more points than a size_t can count");
    return 0;
  }
  if (!grow_verts(r, 6 * length + 8)) return 0;
  v = r->verts;

  x0 = pts[0].x;
  y0 = pts[0].y;
  x1 = pts[1].x;
  y1 = pts[1].y;
  perp_x = -(y0 - y1);
  perp_y = x0 - x1;
  dist = sqrt(perp_x * perp_x + perp_y * perp_y);
  perp_x /= dist;
  perp_y /= dist;
  perp_x *= width;
  perp_y *= width;
  PUSH(x0 - perp_x * inner_weight, y0 - perp_y * inner_weight);
  PUSH(x0 + perp_x * outer_weight, y0 + perp_y * outer_weight);

  for (i = 1; i < length - 1; ++i) {
    double dx0, dy0, dx1, dy1, dot, cross, c1, c2, px, py, p_dist, imx, imy, omx, omy;
    double smaller_inside_segment_sq, inside_weight, smaller_inside_diagonal_sq;
    int clockwise;
    x0 = pts[i - 1].x;
    y0 = pts[i - 1].y;
    x1 = pts[i].x;
    y1 = pts[i].y;
    x2 = pts[i + 1].x;
    y2 = pts[i + 1].y;
    perp_x = -(y0 - y1);
    perp_y = x0 - x1;
    dist = sqrt(perp_x * perp_x + perp_y * perp_y);
    perp_x /= dist;
    perp_y /= dist;
    perp_x *= width;
    perp_y *= width;
    perp1_x = -(y1 - y2);
    perp1_y = x1 - x2;
    dist = sqrt(perp1_x * perp1_x + perp1_y * perp1_y);
    perp1_x /= dist;
    perp1_y /= dist;
    perp1_x *= width;
    perp1_y *= width;
    dx0 = x1 - x0;
    dy0 = y0 - y1;
    dx1 = x1 - x2;
    dy1 = y2 - y1;
    dot = dx0 * dx1 + dy0 * dy1;
    cross = dy0 * dx1 - dy1 * dx0;
    clockwise = cross < 0;
    if (fabs(cross) < 1e-3 * fabs(dot)) {
      /* Collinear: no join, except a doubled-back segment, which gets a bevel-like pair. */
      PUSH(x1 - perp_x * inner_weight, y1 - perp_y * inner_weight);
      PUSH(x1 + perp_x * outer_weight, y1 + perp_y * outer_weight);
      if (dot >= 0) {
        PUSH(x1 - perp1_x * outer_weight, y1 - perp1_y * outer_weight);
        PUSH(x1 + perp1_x * inner_weight, y1 + perp1_y * inner_weight);
      }
      continue;
    }
    c1 = (-perp_x + x0) * (-perp_y + y1) - (-perp_x + x1) * (-perp_y + y0);
    c2 = (-perp1_x + x2) * (-perp1_y + y1) - (-perp1_x + x1) * (-perp1_y + y2);
    px = (dx0 * c2 - dx1 * c1) / cross;
    py = (dy1 * c1 - dy0 * c2) / cross;
    p_dist = (px - x1) * (px - x1) + (py - y1) * (py - y1);
    imx = x1 + (px - x1) * inner_weight;
    imy = y1 + (py - y1) * inner_weight;
    omx = x1 - (px - x1) * outer_weight;
    omy = y1 - (py - y1) * outer_weight;
    smaller_inside_segment_sq = dx0 * dx0 + dy0 * dy0;
    if (dx1 * dx1 + dy1 * dy1 < smaller_inside_segment_sq) smaller_inside_segment_sq = dx1 * dx1 + dy1 * dy1;
    inside_weight = clockwise ? inner_weight : outer_weight;
    smaller_inside_diagonal_sq = smaller_inside_segment_sq + inside_weight * inside_weight * width_squared;
    if (p_dist <= smaller_inside_diagonal_sq) {
      if (p_dist / width_squared > miter_limit_squared) {
        /* Past the miter limit: a bevel. */
        if (clockwise) {
          PUSH(imx, imy);
          PUSH(x1 + perp_x * outer_weight, y1 + perp_y * outer_weight);
          PUSH(imx, imy);
          PUSH(x1 + perp1_x * outer_weight, y1 + perp1_y * outer_weight);
        } else {
          PUSH(x1 - perp_x * inner_weight, y1 - perp_y * inner_weight);
          PUSH(omx, omy);
          PUSH(x1 - perp1_x * inner_weight, y1 - perp1_y * inner_weight);
          PUSH(omx, omy);
        }
      } else {
        /* The miter. */
        PUSH(imx, imy);
        PUSH(omx, omy);
      }
    } else {
      /* The inside corner reaches past a segment: no shared inner point. */
      PUSH(x1 - perp_x * inner_weight, y1 - perp_y * inner_weight);
      PUSH(x1 + perp_x * outer_weight, y1 + perp_y * outer_weight);
      if (p_dist / width_squared <= miter_limit_squared) {
        if (clockwise) {
          PUSH(omx, omy);
          PUSH(omx, omy);
        } else {
          PUSH(imx, imy);
          PUSH(imx, imy);
        }
      }
      PUSH(x1 - perp1_x * inner_weight, y1 - perp1_y * inner_weight);
      PUSH(x1 + perp1_x * outer_weight, y1 + perp1_y * outer_weight);
    }
  }

  x0 = pts[length - 2].x;
  y0 = pts[length - 2].y;
  x1 = pts[length - 1].x;
  y1 = pts[length - 1].y;
  perp_x = -(y0 - y1);
  perp_y = x0 - x1;
  dist = sqrt(perp_x * perp_x + perp_y * perp_y);
  perp_x /= dist;
  perp_y /= dist;
  perp_x *= width;
  perp_y *= width;
  PUSH(x1 - perp_x * inner_weight, y1 - perp_y * inner_weight);
  PUSH(x1 + perp_x * outer_weight, y1 + perp_y * outer_weight);
  return count;
}

#undef PUSH

/* Covers one triangle given in local space, mapped to output space. */
static void cover_triangle(marey_raster *r, const marey_draw_item *it, const double *p0, const double *p1,
                           const double *p2) {
  const double *p[3];
  double tri[6];
  int k;
  p[0] = p0;
  p[1] = p1;
  p[2] = p2;
  for (k = 0; k < 3; k++) {
    const double x = p[k][0], y = p[k][1];
    tri[2 * k] = (it->a * x + it->c * y + it->tx) * r->scale_x + r->offset_x;
    tri[2 * k + 1] = (it->b * x + it->d * y + it->ty) * r->scale_y + r->offset_y;
  }
  cover_polygon(r, tri, 3);
}

void marey_raster_draw(void *raster, const marey_draw_item *it) {
  marey_raster *r = (marey_raster *)raster;
  const marey_object *o = it->object;
  size_t count = 0, i;

  switch (o->kind) {
    case MAREY_KIND_CIRCLE:
      count = circle_points(r, o->radius);
      break;
    case MAREY_KIND_RECTANGLE:
      /* builder.ts: rect(0, 0, width, height). */
      if (!grow_verts(r, 4)) return;
      r->verts[0] = 0;
      r->verts[1] = 0;
      r->verts[2] = o->width;
      r->verts[3] = 0;
      r->verts[4] = o->width;
      r->verts[5] = o->height;
      r->verts[6] = 0;
      r->verts[7] = o->height;
      count = 4;
      break;
    case MAREY_KIND_POLYGON: {
      /*
       * builder.ts: poly(points, true).fill(...), which PixiJS draws as the
       * triangles earcut gives for the local points (triangulateWithHoles.mjs).
       */
      long t, triangles;
      if (it->points == NULL || o->point_count < 3) return;
      /* earcut makes at most point_count - 2 triangles. */
      if (!grow_verts(r, o->point_count) || !grow_triangles(r, o->point_count)) return;
      for (i = 0; i < o->point_count; i++) {
        r->verts[2 * i] = it->points[i].x;
        r->verts[2 * i + 1] = it->points[i].y;
      }
      triangles = marey_earcut(r->verts, o->point_count, r->triangles);
      if (triangles < 0) {
        fail(r, "a polygon could not be triangulated (out of memory, or earcut ran out of nodes)");
        return;
      }
      for (t = 0; t < triangles; t++) {
        const uint32_t *k = &r->triangles[3 * t];
        cover_triangle(r, it, &r->verts[2 * k[0]], &r->verts[2 * k[1]], &r->verts[2 * k[2]]);
      }
      blend_cover(r, it->color, it->alpha);
      return;
    }
    case MAREY_KIND_LINE:
      /* builder.ts: poly(points, false).stroke({ width: thickness }). */
      if (it->points == NULL) return;
      count = line_strip(r, it->points, o->point_count, o->thickness);
      /* buildLine.mjs drops a triangle of near-zero area, measured before the transform. */
      for (i = 0; i + 2 < count; i++) {
        const double *v = &r->verts[2 * i];
        if (fabs(v[0] * (v[3] - v[5]) + v[2] * (v[5] - v[1]) + v[4] * (v[1] - v[3])) < 1e-4 * 1e-4) continue;
        cover_triangle(r, it, v, v + 2, v + 4);
      }
      blend_cover(r, it->color, it->alpha);
      return;
    case MAREY_KIND_TEXT:
      r->text_skipped++;
      return;
    default:
      return;
  }
  if (count < 3) return;
  to_output(r, it, count);
  cover_polygon(r, r->verts, count);
  blend_cover(r, it->color, it->alpha);
}
