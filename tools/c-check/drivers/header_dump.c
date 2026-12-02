/*
 * Test driver for a scene header: prints every value the header holds, by
 * walking the scene the way a reader of marey.h would, so the test can
 * compare each one with the IR it came from.
 *
 * Not built on its own. A generated translation unit includes the scene
 * header, defines SCENE as the scene's identifier, then includes this file.
 *
 * Doubles are printed as their 64-bit patterns in hex (d:), integers in
 * decimal (i:), strings as their bytes in hex (s:, or s:null). An object's
 * points, animations, steps and track frames are printed under it, reached
 * through its indices, so the output does not depend on how the header
 * orders its arrays, only on what each object points at.
 */
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static void d(double x) {
  uint64_t b;
  int i;
  memcpy(&b, &x, sizeof b);
  printf(" d:");
  for (i = 60; i >= 0; i -= 4) putchar("0123456789abcdef"[(b >> i) & 0xf]);
}

static void n(long v) { printf(" i:%ld", v); }

static void s(const char *text) {
  if (text == NULL) {
    printf(" s:null");
    return;
  }
  printf(" s:");
  for (; *text != '\0'; text++) printf("%02x", (unsigned)(unsigned char)*text);
}

static void value(const marey_value *v) {
  n(v->kind);
  d(v->x);
  d(v->y);
  n(v->color);
}

static void animation(const marey_animation *a) {
  n(a->property);
  n(a->easing);
  n(a->loop);
  n(a->yoyo);
  n(a->handoff);
  value(&a->to);
  value(&a->from);
  d(a->duration);
  d(a->delay);
  d(a->bounce);
}

int main(void) {
  const marey_scene *sc = &SCENE;
  uint32_t i;
  uint32_t j;
  uint32_t k;
  printf("scene");
  s(sc->name);
  d(sc->width);
  d(sc->height);
  n(sc->background);
  n(sc->fit);
  n(sc->has_duration);
  d(sc->duration);
  n((long)sc->fps);
  n((long)sc->frame_count);
  printf("\n");
  printf("counts");
  n((long)sc->object_count);
  n((long)sc->animation_count);
  n((long)sc->step_count);
  n((long)sc->point_count);
  n((long)sc->track_count);
  printf("\n");
  for (i = 0; i < sc->object_count; i++) {
    const marey_object *o = &sc->objects[i];
    printf("object %lu", (unsigned long)i);
    s(o->id);
    n(o->kind);
    n(o->parent);
    n((long)o->end);
    d(o->x);
    d(o->y);
    d(o->rotation);
    d(o->scale_x);
    d(o->scale_y);
    d(o->alpha);
    d(o->origin_x);
    d(o->origin_y);
    n(o->color);
    d(o->layer);
    d(o->radius);
    d(o->width);
    d(o->height);
    d(o->thickness);
    s(o->content);
    d(o->font_size);
    n(o->has_sequence);
    n(o->track);
    printf("\n");
    for (j = 0; j < o->point_count; j++) {
      printf("point");
      d(sc->points[o->point_first + j].x);
      d(sc->points[o->point_first + j].y);
      printf("\n");
    }
    for (j = 0; j < o->animation_count; j++) {
      printf("animation");
      animation(&sc->animations[o->animation_first + j]);
      printf("\n");
    }
    for (j = 0; j < o->step_count; j++) {
      const marey_step *st = &sc->steps[o->step_first + j];
      printf("step");
      n(st->parallel);
      printf("\n");
      for (k = 0; k < st->count; k++) {
        printf("step-animation");
        animation(&sc->animations[st->first + k]);
        printf("\n");
      }
    }
    if (o->track >= 0) {
      for (j = 0; j < sc->frame_count; j++) {
        const marey_track_frame *f = &sc->track_frames[(uint32_t)o->track * sc->frame_count + j];
        printf("frame");
        d(f->x);
        d(f->y);
        d(f->rotation);
        d(f->scale_x);
        d(f->scale_y);
        d(f->alpha);
        n(f->visible);
        n(f->color);
        printf("\n");
      }
    }
  }
  return 0;
}
