/*
 * marey_play: plays a scene header and prints its `frames` hash.
 *
 * A desktop program, not part of the core. It is built with
 * marey_play_scene.c, which binds the scene header chosen at compile time
 * (see that file), and with marey.c, marey_math.c, marey_hash.c,
 * marey_raster.c, marey_earcut.c and marey_png.c.
 *
 *   marey_play [--fps N] [--frames N] [--json]
 *              [--png DIR [--png-frames I,J,...] [--size WxH]]
 *
 * It samples the scene as the export's frame sampler does (frameSampler.ts
 * sampleFrames): frame 0 at tick 0, then MAREY_TICK_HZ / fps ticks per
 * frame, and prints, per scene,
 *
 *   <name>  frames <hash>  objects <n>  evaluated <n>  replayed <n>
 *
 * where <hash> is hashFrames (src/compiler/export/frameHash.ts) of the
 * sampled snapshots. Without --fps and --frames it uses the plan the header
 * was exported with; a scene without physics can be played at any fps that
 * divides 120 and for any number of frames. With --json it prints
 * JSON.stringify(frames) instead, for finding where two runs part.
 *
 * With --png it also draws frames with the reference rasteriser
 * (marey_raster.h) and writes each as DIR/<name>-<index>.png, the index in
 * four or more digits: every sampled frame, or only the frame indices
 * --png-frames lists. A frame is drawn at the scene's own size, as
 * `marey export --format png` draws it, or at --size WxH, laid out by the
 * scene's fit with a black letterbox. Text is not drawn.
 *
 * Exit status: 0, 1 for a usage error, 2 when the player refuses the scene
 * or a frame cannot be drawn or written (the reason is written to standard
 * error).
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "marey.h"
#include "marey_hash.h"
#include "marey_png.h"
#include "marey_raster.h"

extern const marey_scene *const marey_play_scenes[];
extern const uint32_t marey_play_scene_count;

static int parse_count(const char *text, uint32_t *out) {
  char *end = NULL;
  unsigned long v = strtoul(text, &end, 10);
  if (end == text || *end != '\0' || v > 0xfffffffful) return 0;
  *out = (uint32_t)v;
  return 1;
}

/* "WxH", both counts above 0. */
static int parse_size(const char *text, uint32_t *w, uint32_t *h) {
  char *end = NULL;
  unsigned long a, b;
  a = strtoul(text, &end, 10);
  if (end == text || *end != 'x' || a == 0 || a > 65535) return 0;
  text = end + 1;
  b = strtoul(text, &end, 10);
  if (end == text || *end != '\0' || b == 0 || b > 65535) return 0;
  *w = (uint32_t)a;
  *h = (uint32_t)b;
  return 1;
}

/* A comma-separated list of frame indices. */
static int valid_list(const char *list) {
  for (;;) {
    char *end = NULL;
    strtoul(list, &end, 10);
    if (end == list || (*end != ',' && *end != '\0') || *list == '-' || *list == '+' || *list == ' ') return 0;
    if (*end == '\0') return 1;
    list = end + 1;
  }
}

/* Whether `index` is in the list (already checked by valid_list). */
static int in_list(const char *list, uint32_t index) {
  for (;;) {
    char *end = NULL;
    if (strtoul(list, &end, 10) == index) return 1;
    if (*end == '\0') return 0;
    list = end + 1;
  }
}

/* Where and what to draw; `dir` NULL when no frame is drawn. */
typedef struct png_options {
  const char *dir;
  const char *frames; /* NULL: every frame */
  uint32_t width;     /* 0: the scene's own size */
  uint32_t height;
} png_options;

/* Draws the player's current frame and writes it; returns 1, or 0 after saying why. */
static int write_frame(const marey_player *player, marey_raster *raster, const png_options *png, uint32_t index) {
  const marey_scene *scene = player->scene;
  size_t len = strlen(png->dir) + strlen(scene->name) + 32;
  char *path = (char *)malloc(len);
  int ok;
  if (path == NULL) {
    fprintf(stderr, "%s: out of memory\n", scene->name);
    return 0;
  }
  sprintf(path, "%s/%s-%04lu.png", png->dir, scene->name, (unsigned long)index);
  marey_raster_clear(raster);
  marey_draw(player, marey_raster_draw, raster);
  marey_raster_resolve(raster);
  if (raster->failed) {
    fprintf(stderr, "%s: frame %lu: cannot be drawn: %s\n", scene->name, (unsigned long)index, raster->failure);
    free(path);
    return 0;
  }
  ok = marey_png_write_file(path, raster->pixels, raster->width, raster->height);
  if (!ok) fprintf(stderr, "%s: cannot write %s\n", scene->name, path);
  free(path);
  return ok;
}

static void print_json_number(double x) {
  char buf[32];
  /* JSON.stringify writes a non-finite number as null. */
  if (x != x || x - x != 0) {
    fputs("null", stdout);
    return;
  }
  marey_fmt_double(x, buf);
  fputs(buf, stdout);
}

/* JSON.stringify of a well-formed UTF-8 string. */
static void print_json_string(const char *s) {
  putchar('"');
  for (; *s != '\0'; s++) {
    const unsigned char c = (unsigned char)*s;
    switch (c) {
      case '"': fputs("\\\"", stdout); break;
      case '\\': fputs("\\\\", stdout); break;
      case '\b': fputs("\\b", stdout); break;
      case '\f': fputs("\\f", stdout); break;
      case '\n': fputs("\\n", stdout); break;
      case '\r': fputs("\\r", stdout); break;
      case '\t': fputs("\\t", stdout); break;
      default:
        if (c < 0x20) {
          printf("\\u%04x", (unsigned)c);
        } else {
          putchar((int)c);
        }
    }
  }
  putchar('"');
}

static void print_json_object(const marey_object_snapshot *s) {
  fputs("{\"id\":", stdout);
  print_json_string(s->id);
  fputs(",\"x\":", stdout);
  print_json_number(s->x);
  fputs(",\"y\":", stdout);
  print_json_number(s->y);
  fputs(",\"rotation\":", stdout);
  print_json_number(s->rotation);
  fputs(",\"scaleX\":", stdout);
  print_json_number(s->scale_x);
  fputs(",\"scaleY\":", stdout);
  print_json_number(s->scale_y);
  fputs(",\"alpha\":", stdout);
  print_json_number(s->alpha);
  fputs(s->visible ? ",\"visible\":true" : ",\"visible\":false", stdout);
  if (s->color == MAREY_COLOR_NONE) {
    fputs(",\"color\":null}", stdout);
  } else {
    printf(",\"color\":%ld}", (long)s->color);
  }
}

/* Plays one scene and prints its line; returns the exit status. */
static int play(const marey_scene *scene, int have_fps, uint32_t fps, int have_frames, uint32_t frames, int json,
                const png_options *png) {
  marey_player player;
  marey_frames_hash fh;
  marey_status status;
  marey_raster raster;
  void *storage;
  uint32_t index, t, i;
  char hex[9];

  if (!have_fps) fps = scene->fps;
  if (!have_frames) frames = scene->frame_count;

  storage = malloc(marey_storage_size(scene) + 1);
  if (storage == NULL) {
    fprintf(stderr, "%s: out of memory\n", scene->name);
    return 2;
  }
  status = marey_init(&player, scene, storage, marey_storage_size(scene) + 1, fps, frames);
  if (status != MAREY_OK) {
    fprintf(stderr, "%s: refused (%d): %s\n", scene->name, (int)status, marey_status_text(status));
    free(storage);
    return 2;
  }
  if (png->dir != NULL && !marey_raster_init(&raster, scene, png->width, png->height, 0x000000)) {
    fprintf(stderr, "%s: cannot draw at this size (or out of memory)\n", scene->name);
    free(storage);
    return 2;
  }

  marey_frames_hash_begin(&fh);
  if (json) putchar('[');
  for (index = 0; index < frames; index++) {
    if (index > 0) {
      for (t = 0; t < player.ticks_per_frame; t++) marey_tick(&player);
    }
    marey_frames_hash_begin_frame(&fh, (double)index, (double)index * player.ticks_per_frame);
    if (json) printf("%s{\"index\":%lu,\"tick\":%lu,\"objects\":[", index > 0 ? "," : "", (unsigned long)index,
                     (unsigned long)index * player.ticks_per_frame);
    for (i = 0; i < scene->object_count; i++) {
      marey_object_snapshot s;
      marey_object_state o;
      marey_snapshot(&player, i, &s);
      o.id = s.id;
      o.x = s.x;
      o.y = s.y;
      o.rotation = s.rotation;
      o.scale_x = s.scale_x;
      o.scale_y = s.scale_y;
      o.alpha = s.alpha;
      o.visible = s.visible;
      o.color = s.color == MAREY_COLOR_NONE ? MAREY_COLOR_NONE : (long)s.color;
      marey_frames_hash_object(&fh, &o);
      if (json) {
        if (i > 0) putchar(',');
        print_json_object(&s);
      }
    }
    marey_frames_hash_end_frame(&fh);
    if (json) fputs("]}", stdout);
    if (png->dir != NULL && (png->frames == NULL || in_list(png->frames, index)) &&
        !write_frame(&player, &raster, png, index)) {
      marey_raster_free(&raster);
      free(storage);
      return 2;
    }
  }
  if (png->dir != NULL) marey_raster_free(&raster);
  marey_hash_hex(marey_frames_hash_end(&fh), hex);
  if (json) {
    fputs("]\n", stdout);
  } else {
    printf("%s  frames %s  objects %lu  evaluated %lu  replayed %lu\n", scene->name, hex,
           (unsigned long)scene->object_count, (unsigned long)player.evaluated, (unsigned long)player.replayed);
  }
  free(storage);
  return 0;
}

int main(int argc, char **argv) {
  uint32_t fps = 0, frames = 0, s;
  int have_fps = 0, have_frames = 0, json = 0, i, status = 0;
  png_options png;
  png.dir = NULL;
  png.frames = NULL;
  png.width = png.height = 0;

  for (i = 1; i < argc; i++) {
    if (strcmp(argv[i], "--fps") == 0 && i + 1 < argc && parse_count(argv[i + 1], &fps)) {
      have_fps = 1;
      i++;
    } else if (strcmp(argv[i], "--frames") == 0 && i + 1 < argc && parse_count(argv[i + 1], &frames)) {
      have_frames = 1;
      i++;
    } else if (strcmp(argv[i], "--json") == 0) {
      json = 1;
    } else if (strcmp(argv[i], "--png") == 0 && i + 1 < argc && argv[i + 1][0] != '\0') {
      png.dir = argv[++i];
    } else if (strcmp(argv[i], "--png-frames") == 0 && i + 1 < argc && valid_list(argv[i + 1])) {
      png.frames = argv[++i];
    } else if (strcmp(argv[i], "--size") == 0 && i + 1 < argc && parse_size(argv[i + 1], &png.width, &png.height)) {
      i++;
    } else {
      fprintf(stderr,
              "usage: marey_play [--fps N] [--frames N] [--json] [--png DIR [--png-frames I,J,...] [--size WxH]]\n");
      return 1;
    }
  }
  if (png.dir == NULL && (png.frames != NULL || png.width != 0)) {
    fprintf(stderr, "marey_play: --png-frames and --size need --png DIR\n");
    return 1;
  }

  for (s = 0; s < marey_play_scene_count; s++) {
    const int r = play(marey_play_scenes[s], have_fps, fps, have_frames, frames, json, &png);
    if (r != 0) status = r;
  }
  fflush(stdout);
  return status;
}
