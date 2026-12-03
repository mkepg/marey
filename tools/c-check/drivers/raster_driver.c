/*
 * Test driver for the reference rasteriser: draws one named case with
 * marey_raster_draw, as marey_draw would call it, and writes the frame as a
 * PNG with marey_png.
 *
 *   raster_driver <case> <out.png>
 *
 * It prints "<width> <height> text_skipped <n>", or, when the rasteriser
 * refuses the frame, writes "failed: <reason>" to standard error and exits 4.
 * Each case is described in raster.test.ts, which reads the PNG back.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "marey.h"
#include "marey_png.h"
#include "marey_raster.h"

static marey_scene scene_of(double w, double h, int32_t background, uint8_t fit) {
  marey_scene s;
  memset(&s, 0, sizeof s);
  s.name = "raster_case";
  s.width = w;
  s.height = h;
  s.background = background;
  s.fit = fit;
  return s;
}

static marey_object object_of(uint8_t kind) {
  marey_object o;
  memset(&o, 0, sizeof o);
  o.id = "o";
  o.kind = kind;
  o.parent = -1;
  o.track = -1;
  return o;
}

/* An item at a translation, with its own object and points. */
static void draw(marey_raster *r, const marey_object *o, const marey_point *points, double tx, double ty, double alpha,
                 int32_t color) {
  marey_draw_item it;
  it.index = 0;
  it.object = o;
  it.points = points;
  it.a = 1;
  it.b = 0;
  it.c = 0;
  it.d = 1;
  it.tx = tx;
  it.ty = ty;
  it.alpha = alpha;
  it.color = color;
  marey_raster_draw(r, &it);
}

int main(int argc, char **argv) {
  marey_scene scene;
  marey_raster r;
  uint32_t out_w = 0, out_h = 0;
  const char *name;

  if (argc != 3) return 1;
  name = argv[1];

  if (strcmp(name, "fit") == 0) {
    scene = scene_of(100, 50, 0x808080, MAREY_FIT_CONTAIN);
    out_w = 200;
    out_h = 200;
  } else if (strcmp(name, "circle") == 0 || strcmp(name, "miter") == 0 || strcmp(name, "corners") == 0) {
    scene = scene_of(64, 64, 0x000000, MAREY_FIT_CONTAIN);
  } else if (strncmp(name, "alpha", 5) == 0) {
    scene = scene_of(8, 8, 0x0000ff, MAREY_FIT_CONTAIN);
  } else {
    scene = scene_of(64, 48, 0x000000, MAREY_FIT_CONTAIN);
  }
  if (!marey_raster_init(&r, &scene, out_w, out_h, 0x000000)) return 2;
  marey_raster_clear(&r);

  if (strcmp(name, "rect") == 0) {
    /* A white rectangle from (10, 20.5) to (40, 31). */
    marey_object o = object_of(MAREY_KIND_RECTANGLE);
    o.width = 30;
    o.height = 10.5;
    draw(&r, &o, NULL, 10, 20.5, 1, 0xffffff);
  } else if (strcmp(name, "circle") == 0) {
    /* A white disc of radius 20 centred on (32, 32): its local centre is (20, 20). */
    marey_object o = object_of(MAREY_KIND_CIRCLE);
    o.radius = 20;
    draw(&r, &o, NULL, 12, 12, 1, 0xffffff);
  } else if (strcmp(name, "miter") == 0) {
    /* A right-angled stroke 8 wide: (8, 40) to (40, 40) to (40, 8). */
    static const marey_point pts[3] = {{8, 40}, {40, 40}, {40, 8}};
    marey_object o = object_of(MAREY_KIND_LINE);
    o.point_count = 3;
    o.thickness = 8;
    draw(&r, &o, pts, 0, 0, 1, 0xffffff);
  } else if (strcmp(name, "corners") == 0) {
    /*
     * Two strokes 2 wide, each turning back on itself at its middle point:
     * at 14 degrees (miter ratio 1 / sin(7 deg) = 8.206, under the limit of
     * 10: mitered) and at 9 degrees (12.745, over it: bevelled). Both
     * corners point right, at (40, 16) and (40, 46); 30 * tan(7 deg) is
     * 3.683537 and 30 * tan(4.5 deg) is 2.361051.
     */
    static const marey_point sharp14[3] = {{10, 16 - 3.683537}, {40, 16}, {10, 16 + 3.683537}};
    static const marey_point sharp9[3] = {{10, 46 - 2.361051}, {40, 46}, {10, 46 + 2.361051}};
    marey_object o = object_of(MAREY_KIND_LINE);
    o.point_count = 3;
    o.thickness = 2;
    draw(&r, &o, sharp14, 0, 0, 1, 0xffffff);
    draw(&r, &o, sharp9, 0, 0, 1, 0xffffff);
  } else if (strcmp(name, "alpha-half") == 0) {
    /* Red at alpha 0.5 over the blue background. */
    marey_object o = object_of(MAREY_KIND_RECTANGLE);
    o.width = 8;
    o.height = 8;
    draw(&r, &o, NULL, 0, 0, 0.5, 0xff0000);
  } else if (strcmp(name, "alpha-twice") == 0) {
    /* Red at 0.5, twice, over the blue background. */
    marey_object o = object_of(MAREY_KIND_RECTANGLE);
    o.width = 8;
    o.height = 8;
    draw(&r, &o, NULL, 0, 0, 0.5, 0xff0000);
    draw(&r, &o, NULL, 0, 0, 0.5, 0xff0000);
  } else if (strcmp(name, "alpha-near-one") == 0) {
    /* Red at alpha 0.999, whose 8-bit alpha truncates to 254, over the blue background. */
    marey_object o = object_of(MAREY_KIND_RECTANGLE);
    o.width = 8;
    o.height = 8;
    draw(&r, &o, NULL, 0, 0, 0.999, 0xff0000);
  } else if (strcmp(name, "fit") == 0) {
    /* A red 10 x 10 square at the scene's origin, the scene contained in 200 x 200. */
    marey_object o = object_of(MAREY_KIND_RECTANGLE);
    o.width = 10;
    o.height = 10;
    draw(&r, &o, NULL, 0, 0, 1, 0xff0000);
    /* Drawn across the scene's bottom edge, y = 50: clipped by its bounds. */
    draw(&r, &o, NULL, 40, 45, 1, 0xff0000);
  } else if (strcmp(name, "snap") == 0) {
    /* A horizontal stroke 1.8 wide along y = 8, from x = 2 to x = 14: its edges are at y = 7.1 and 8.9. */
    static const marey_point pts[2] = {{2, 8}, {14, 8}};
    marey_object o = object_of(MAREY_KIND_LINE);
    o.point_count = 2;
    o.thickness = 1.8;
    draw(&r, &o, pts, 0, 0, 1, 0xffffff);
  } else if (strcmp(name, "huge-circle") == 0 || strcmp(name, "1e300-circle") == 0) {
    /*
     * A radius too large to tessellate: 7.85e33 makes ceil(2.3 * sqrt(2r))
     * = 2^58 + 64 quarter-turn segments, whose 8 doubles each wrap a 64-bit
     * size_t to 4096 bytes, and 1e300 makes a count no size_t can hold.
     */
    marey_object o = object_of(MAREY_KIND_CIRCLE);
    o.radius = strcmp(name, "huge-circle") == 0 ? 7852244776612221500000000000000000.0 : 1e300;
    draw(&r, &o, NULL, 0, 0, 1, 0xffffff);
  } else if (strcmp(name, "split-polygon") == 0) {
    /*
     * A self-crossing outline that earcut triangulates only by splitting it
     * (its last pass), scaled by 8. Built with a pool of n nodes, earcut runs
     * out of nodes at the split; the normal pool draws it.
     */
    static const marey_point pts[9] = {{16, 24}, {32, 8}, {0, 16}, {0, 8}, {16, 0}, {0, 40}, {32, 16}, {0, 8}, {0, 0}};
    marey_object o = object_of(MAREY_KIND_POLYGON);
    o.point_count = 9;
    draw(&r, &o, pts, 8, 4, 1, 0xffffff);
  } else if (strcmp(name, "text") == 0) {
    marey_object o = object_of(MAREY_KIND_TEXT);
    o.content = "hello";
    o.font_size = 20;
    draw(&r, &o, NULL, 10, 10, 1, 0xffffff);
  } else {
    fprintf(stderr, "unknown case %s\n", name);
    return 1;
  }

  marey_raster_resolve(&r);
  if (r.failed) {
    /* Refused: says why, writes no image. */
    fprintf(stderr, "failed: %s\n", r.failure != NULL ? r.failure : "(no reason)");
    marey_raster_free(&r);
    return 4;
  }
  if (!marey_png_write_file(argv[2], r.pixels, r.width, r.height)) return 3;
  printf("%lu %lu text_skipped %lu\n", (unsigned long)r.width, (unsigned long)r.height, (unsigned long)r.text_skipped);
  marey_raster_free(&r);
  return 0;
}
