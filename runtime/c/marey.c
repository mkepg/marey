/*
 * marey.c: plays a scene's timeline. A port, operation for operation, of
 *
 *   - src/compiler/renderer/sceneRuntime.ts, the parts that move an object
 *     without a physics body: the runners, the tick phase, the completion
 *     snap, the sequence runners and the exact-tick paint;
 *   - src/compiler/renderer/timeline.ts (AnimTime);
 *   - src/compiler/renderer/color.ts (lerpColor);
 *   - the initial layout in src/compiler/renderer/builder.ts (buildNode);
 *   - for the draw list only, src/compiler/renderer/transform.ts's
 *     composition as PixiJS applies it.
 *
 * The TypeScript is the specification. Each function names the one it
 * ports, and each expression is written in the TypeScript's order, so every
 * +, -, * and / rounds where the TypeScript's does. Tick counts are doubles,
 * as they are in the TypeScript.
 *
 * What is left out, and why it changes no evaluated object:
 *
 *   - Everything that talks to the physics world (pinBody, unpinBody,
 *     pushAnimToWorld, cullEscapedBodies, the physics runners, world.step,
 *     the handoff release, syncWorldToContainers). An object the world moves
 *     is written as a track and replayed (marey.h), and an object that is
 *     evaluated here has no body, so each of those calls returns at once for
 *     it in the TypeScript (`if (!container.__body) return`, or it is never
 *     bound).
 *   - paint(alpha) and the parts of paintAt that only it reaches. The frame
 *     sampler paints with paintExactTick, where every runner's paint
 *     progress is animProgress(time, 0), the very value paintAt compares it
 *     with, so no runner is ever "still moving", nothing is painted after
 *     the bodies, and no runner is left `paintedShort` for the next
 *     advanceOneTick to restore.
 *
 * It includes only <stddef.h>, <stdint.h>, <string.h> and, through
 * marey_math.h, <float.h>. It calls no libm function itself (its sine and
 * cosine are marey_math's), allocates nothing and prints nothing.
 */
#include "marey.h"

#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "marey_math.h"

/* sceneIR.ts TICK_HZ, as the double the TypeScript multiplies by. */
static const double TICK_HZ = 120;

/* Math.PI. */
static const double PI = 0x1.921fb54442d18p+1; /* 3.141592653589793 */

/* SequenceRunner.state, and "this object has no sequence". */
enum { SEQ_NONE = 0, SEQ_WAITING = 1, SEQ_RUNNING = 2, SEQ_DONE = 3 };

/* ------------------------------------------------------------------------ */
/* sceneIR.ts and sceneRuntime.ts helpers                                   */

/* sceneIR.ts secondsToTicks: Math.max(1, Math.round(seconds * TICK_HZ)). */
static double seconds_to_ticks(double seconds) {
  const double r = marey_js_round(seconds * TICK_HZ);
  /* Math.max(1, r): r when r > 1, and NaN stays NaN. */
  return r < 1 ? 1 : r;
}

/* sceneRuntime.ts lerp. */
static double lerp(double a, double b, double t) { return a + (b - a) * t; }

/*
 * PixiJS's Container `alpha` and `rotation` setters assign only when the new
 * value differs (`value === this.localAlpha`, `this._rotation !== value`),
 * so writing -0 over 0, or 0 over -0, keeps the old zero.
 */
static void set_alpha(marey_node *n, double value) {
  if (value != n->alpha) n->alpha = value;
}

static void set_rotation(marey_node *n, double value) {
  if (n->rotation != value) n->rotation = value;
}

/* ------------------------------------------------------------------------ */
/* color.ts                                                                 */

/*
 * One channel of lerpColor: Math.max(0, Math.min(255, Math.round(ca + (cb -
 * ca) * e))), as the integer `<<` reads it.
 */
static int32_t color_channel(int32_t a, int32_t b, int shift, double e) {
  const int32_t ca = (a >> shift) & 0xff;
  const int32_t cb = (b >> shift) & 0xff;
  double v = marey_js_round((double)ca + (double)(cb - ca) * e);
  /* Math.min(255, v), then Math.max(0, v); NaN passes through both. */
  v = v > 255 ? 255 : v;
  v = v < 0 ? 0 : v;
  /* ToInt32, which takes NaN to 0; every other v is an integer in [0, 255]. */
  return v == v ? (int32_t)v : 0;
}

/* color.ts lerpColor. */
static int32_t lerp_color(int32_t a, int32_t b, double e) {
  return (color_channel(a, b, 16, e) << 16) | (color_channel(a, b, 8, e) << 8) | color_channel(a, b, 0, e);
}

/* ------------------------------------------------------------------------ */
/* timeline.ts                                                              */

/* timeline.ts advanceAnimTime. */
static int advance_anim_time(marey_runner *t) {
  t->prev_elapsed = t->elapsed;
  t->wrapped = 0;

  if (t->completed) return 0;

  if (t->delay > 0) {
    t->delay -= 1;
    return 0;
  }

  t->elapsed += t->direction;

  if (t->elapsed >= t->duration) {
    if (t->yoyo) {
      t->elapsed = t->duration;
      t->direction = -1;
    } else if (t->loop) {
      t->elapsed = 0;
      t->wrapped = 1;
    } else {
      t->elapsed = t->duration;
      t->completed = 1;
      return 1;
    }
  } else if (t->elapsed <= 0 && t->direction == -1) {
    if (t->loop) {
      t->elapsed = 0;
      t->direction = 1;
    } else {
      t->elapsed = 0;
      t->completed = 1;
      return 1;
    }
  }

  return 0;
}

/* timeline.ts animProgress. */
static double anim_progress(const marey_runner *t, double alpha) {
  double sub, p;
  if (t->duration <= 0) return 1;
  if (t->delay > 0) return 0;

  sub = t->completed ? 0 : alpha * t->direction;
  p = (t->elapsed + sub) / t->duration;

  if (p < 0) return 0;
  if (p > 1) return 1;
  return p;
}

/* ------------------------------------------------------------------------ */
/* sceneRuntime.ts: values and applyAnim                                    */

typedef struct runner_value {
  double x;
  double y;
  int32_t color;
} runner_value;

/* sceneRuntime.ts runnerValue: an authored `to` or `from` as a runner holds it. */
static runner_value value_of(uint8_t property, const marey_value *v) {
  runner_value out;
  out.x = 0;
  out.y = 0;
  out.color = 0;
  if ((property == MAREY_PROP_POSITION || property == MAREY_PROP_SCALE) && v->kind == MAREY_VALUE_NUMBER) {
    out.x = v->x;
    out.y = v->x;
    return out;
  }
  if (property == MAREY_PROP_COLOR) {
    /* colorToInt, done by the exporter. */
    out.color = v->color;
    return out;
  }
  if (property == MAREY_PROP_ROTATION) {
    out.x = v->x * (PI / 180);
    return out;
  }
  out.x = v->x;
  out.y = v->y;
  return out;
}

/* sceneRuntime.ts getCurrentVal. */
static runner_value current_value(const marey_node *n, uint8_t property) {
  runner_value out;
  out.x = 0;
  out.y = 0;
  out.color = 0;
  switch (property) {
    case MAREY_PROP_POSITION:
      out.x = n->x;
      out.y = n->y;
      break;
    case MAREY_PROP_SCALE:
      out.x = n->scale_x;
      out.y = n->scale_y;
      break;
    case MAREY_PROP_ROTATION:
      out.x = n->rotation;
      break;
    case MAREY_PROP_ALPHA:
      out.x = n->alpha;
      break;
    case MAREY_PROP_COLOR:
      /* `currentColor ?? 0`: a group has none. */
      out.color = n->color == MAREY_COLOR_NONE ? 0 : n->color;
      break;
    default:
      break;
  }
  return out;
}

static const marey_animation *animation_of(const marey_player *pl, uint32_t slot) {
  return &pl->scene->animations[slot];
}

/* sceneRuntime.ts applyAnim: writes display properties only. */
static void apply_anim(marey_player *pl, uint32_t slot, double p) {
  const marey_runner *ra = &pl->runners[slot];
  const marey_animation *anim = animation_of(pl, slot);
  marey_node *n = &pl->nodes[ra->object];
  const double e = marey_evaluate_easing(p, (marey_easing)anim->easing,
                                         marey_release_end_of(anim->handoff, anim->yoyo, anim->loop), anim->bounce,
                                         ra->omega);

  if (anim->property == MAREY_PROP_ALPHA) {
    /* alphaAt: clamped to [0, 1] for a spring only. */
    double a = lerp(ra->start_x, ra->target_x, e);
    if (anim->easing == MAREY_EASE_SPRING) a = a < 0 ? 0 : a > 1 ? 1 : a;
    set_alpha(n, a);
  } else if (anim->property == MAREY_PROP_ROTATION) {
    set_rotation(n, lerp(ra->start_x, ra->target_x, e));
  } else if (anim->property == MAREY_PROP_POSITION) {
    n->x = lerp(ra->start_x, ra->target_x, e);
    n->y = lerp(ra->start_y, ra->target_y, e);
  } else if (anim->property == MAREY_PROP_SCALE) {
    /* scaleAt: each component clamped to >= 0 for a spring only. */
    double x = lerp(ra->start_x, ra->target_x, e);
    double y = lerp(ra->start_y, ra->target_y, e);
    if (anim->easing == MAREY_EASE_SPRING) {
      x = x < 0 ? 0 : x;
      y = y < 0 ? 0 : y;
    }
    n->scale_x = x;
    n->scale_y = y;
  } else if (anim->property == MAREY_PROP_COLOR) {
    /*
     * The TypeScript throws when a colour runner meets a container built
     * untinted; the validator keeps colour animation off groups, so a group
     * never gets here. If one did, it keeps its colourless snapshot.
     */
    if (pl->scene->objects[ra->object].kind != MAREY_KIND_GROUP) {
      n->color = lerp_color(ra->start_color, ra->target_color, e);
    }
  }
}

/* ------------------------------------------------------------------------ */
/* sceneRuntime.ts: spawning                                                */

/*
 * sceneRuntime.ts newRunner, into the slot of animation `slot`. Each
 * animation spawns at most once (a top-level animation at construction, a
 * step's animations when the step starts), so a slot per animation is
 * enough and a spawned runner's slot is never reused; a sequence can still
 * read a spliced runner's `completed`, as it reads the TypeScript's
 * RunningAnim through basePeers and activeStepRunners.
 */
static void new_runner(marey_player *pl, uint32_t object, uint32_t slot) {
  const marey_animation *anim = animation_of(pl, slot);
  marey_runner *ra = &pl->runners[slot];
  const runner_value s =
      anim->from.kind == MAREY_VALUE_NONE ? current_value(&pl->nodes[object], anim->property) : value_of(anim->property, &anim->from);
  const runner_value t = value_of(anim->property, &anim->to);

  memset(ra, 0, sizeof *ra);
  ra->start_x = s.x;
  ra->start_y = s.y;
  ra->start_color = s.color;
  ra->target_x = t.x;
  ra->target_y = t.y;
  ra->target_color = t.color;
  ra->object = object;
  ra->elapsed = 0;
  ra->duration = seconds_to_ticks(anim->duration);
  ra->direction = 1;
  ra->completed = 0;
  ra->loop = anim->loop;
  ra->yoyo = anim->yoyo;
  /* secondsToTicks(0) is 1, so a delay of 0 is short-circuited to 0 ticks. */
  ra->delay = anim->delay <= 0 ? 0 : seconds_to_ticks(anim->delay);
  ra->prev_elapsed = 0;
  /*
   * easing.ts springOmega, once per runner rather than per evaluation: the
   * TypeScript memoises it per bounce, and the core keeps no mutable static
   * state. apply_anim reads it every tick and at the completion snap.
   */
  ra->omega = anim->easing == MAREY_EASE_SPRING ? marey_spring_omega(anim->bounce) : 0;
  ra->wrapped = 0;
  ra->has_ticked = 0;
  ra->completed_this_tick = 0;
}

/*
 * sceneRuntime.ts writeFrom: a runner's `from`, written at progress 0, delayed
 * or not. The world push is physics-only.
 */
static void write_from(marey_player *pl, uint32_t slot) { apply_anim(pl, slot, 0); }

/* sceneRuntime.ts spawnAnim. The pin and thaw calls are physics-only. */
static void spawn_anim(marey_player *pl, uint32_t object, uint32_t slot) {
  new_runner(pl, object, slot);
  pl->running[pl->running_count++] = slot;
  if (animation_of(pl, slot)->from.kind != MAREY_VALUE_NONE) write_from(pl, slot);
}

/*
 * sceneRuntime.ts writeFirstStepFrom: a sequence's first step's `from`
 * values, shown at tick 0. The TypeScript registers the step's runners for
 * the duration of the writes only so that the physics push sees them; with
 * no body, registering changes nothing, so they are not registered here.
 * The step's own spawn later re-initialises the same slots.
 */
static void write_first_step_from(marey_player *pl, uint32_t object) {
  const marey_object *o = &pl->scene->objects[object];
  const marey_step *step;
  uint32_t k, any = 0;
  if (o->step_count == 0) return;
  step = &pl->scene->steps[o->step_first];
  for (k = 0; k < step->count; k++) {
    if (animation_of(pl, step->first + k)->from.kind != MAREY_VALUE_NONE) any = 1;
  }
  if (!any) return;

  for (k = 0; k < step->count; k++) {
    const uint32_t slot = step->first + k;
    new_runner(pl, object, slot);
    if (animation_of(pl, slot)->from.kind != MAREY_VALUE_NONE) write_from(pl, slot);
  }
}

/* sceneRuntime.ts startSequenceStep, for a step of animations only (a physics step makes a track). */
static void start_sequence_step(marey_player *pl, uint32_t object) {
  const marey_object *o = &pl->scene->objects[object];
  const marey_step *step = &pl->scene->steps[o->step_first + pl->nodes[object].step_index];
  uint32_t k;
  for (k = 0; k < step->count; k++) spawn_anim(pl, object, step->first + k);
}

/* Whether every runner in slots [first, first + count) has completed. */
static int all_completed(const marey_player *pl, uint32_t first, uint32_t count) {
  uint32_t k;
  for (k = 0; k < count; k++) {
    if (!pl->runners[first + k].completed) return 0;
  }
  return 1;
}

/* ------------------------------------------------------------------------ */
/* Tracks                                                                   */

/* A replayed object's state from its track's row for `frame`. */
static void load_track_frame(marey_player *pl, uint32_t object, uint32_t frame) {
  const marey_scene *sc = pl->scene;
  const marey_track_frame *f = &sc->track_frames[(size_t)sc->objects[object].track * sc->frame_count + frame];
  marey_node *n = &pl->nodes[object];
  n->x = f->x;
  n->y = f->y;
  n->rotation = f->rotation;
  n->scale_x = f->scale_x;
  n->scale_y = f->scale_y;
  n->alpha = f->alpha;
  n->visible = f->visible;
  n->color = f->color;
}

static void load_tracks(marey_player *pl, uint32_t frame) {
  uint32_t i;
  for (i = 0; i < pl->scene->object_count; i++) {
    if (pl->scene->objects[i].track >= 0) load_track_frame(pl, i, frame);
  }
}

/* ------------------------------------------------------------------------ */
/* The player                                                               */

size_t marey_storage_size(const marey_scene *scene) {
  const size_t per_animation = sizeof(marey_runner) + sizeof(uint32_t);
  const size_t per_object = sizeof(marey_node);
  /* MAREY_STORAGE_SIZE without its wrap: 0 when the sum does not fit. */
  if (scene->animation_count > SIZE_MAX / per_animation || scene->object_count > SIZE_MAX / per_object ||
      (size_t)scene->animation_count * per_animation > SIZE_MAX - (size_t)scene->object_count * per_object) {
    return 0;
  }
  return MAREY_STORAGE_SIZE(scene->object_count, scene->animation_count);
}

/* The alignment a marey_storage_cell needs, in C99, where there is no _Alignof. */
typedef struct storage_alignment_probe {
  char c;
  marey_storage_cell cell;
} storage_alignment_probe;
#define STORAGE_ALIGNMENT offsetof(storage_alignment_probe, cell)

const char *marey_status_text(marey_status status) {
  switch (status) {
    case MAREY_OK:
      return "ok";
    case MAREY_ERR_ARGUMENT:
      return "no player or no scene";
    case MAREY_ERR_STORAGE:
      return "the storage is missing or smaller than marey_storage_size, or the scene is too large to size";
    case MAREY_ERR_FPS:
      return "the frame rate must be a positive divisor of 120";
    case MAREY_ERR_FRAME_COUNT:
      return "the frame count must be at least 1";
    case MAREY_ERR_PLAN:
      return "a scene with physics plays only at the frame rate and frame count it was exported with";
    case MAREY_ERR_ALIGNMENT:
      return "the storage is not aligned for a marey_storage_cell";
    default:
      return "unknown status";
  }
}

/*
 * builder.ts buildNode's initial layout (applyAnchorAndPivot, bindColor, the
 * Container defaults), then the SceneRuntime constructor's collectData.
 */
marey_status marey_init(marey_player *player, const marey_scene *scene, void *storage, size_t storage_size,
                        uint32_t fps, uint32_t frame_count) {
  unsigned char *bytes = (unsigned char *)storage;
  uint32_t i, k;

  if (player == NULL || scene == NULL) return MAREY_ERR_ARGUMENT;
  if (storage == NULL || storage_size < marey_storage_size(scene)) return MAREY_ERR_STORAGE;
  if (marey_storage_size(scene) == 0 && (scene->object_count > 0 || scene->animation_count > 0)) return MAREY_ERR_STORAGE;
  if ((uintptr_t)storage % STORAGE_ALIGNMENT != 0) return MAREY_ERR_ALIGNMENT;
  if (fps == 0 || MAREY_TICK_HZ % fps != 0) return MAREY_ERR_FPS;
  if (frame_count == 0) return MAREY_ERR_FRAME_COUNT;
  if (scene->track_count > 0 && (fps != scene->fps || frame_count != scene->frame_count)) return MAREY_ERR_PLAN;

  memset(player, 0, sizeof *player);
  player->scene = scene;
  player->runners = (marey_runner *)(void *)bytes;
  bytes += (size_t)scene->animation_count * sizeof(marey_runner);
  player->nodes = (marey_node *)(void *)bytes;
  bytes += (size_t)scene->object_count * sizeof(marey_node);
  player->running = (uint32_t *)(void *)bytes;
  player->running_count = 0;
  player->fps = fps;
  player->ticks_per_frame = MAREY_TICK_HZ / fps;
  player->frame_count = frame_count;
  player->tick = 0;
  memset(storage, 0, marey_storage_size(scene));

  /* buildNode, for every object before any runner exists. */
  for (i = 0; i < scene->object_count; i++) {
    const marey_object *o = &scene->objects[i];
    marey_node *n = &player->nodes[i];
    n->x = o->x;
    n->y = o->y;
    n->scale_x = o->scale_x;
    n->scale_y = o->scale_y;
    /* A new Container's rotation is 0 and its alpha 1; then the setters. */
    n->rotation = 0;
    n->alpha = 1;
    set_rotation(n, o->rotation * (PI / 180));
    set_alpha(n, o->alpha);
    n->color = o->color;
    n->visible = 1;
    n->sequence = SEQ_NONE;
    n->step_index = 0;
    if (o->track >= 0) {
      player->replayed++;
    } else {
      player->evaluated++;
    }
  }
  load_tracks(player, 0);

  /* collectData, depth first in scene-graph order, which is `objects` order. */
  for (i = 0; i < scene->object_count; i++) {
    const marey_object *o = &scene->objects[i];
    if (o->track >= 0) continue;
    for (k = 0; k < o->animation_count; k++) spawn_anim(player, i, o->animation_first + k);
    if (o->has_sequence) {
      player->nodes[i].sequence = SEQ_WAITING;
      player->nodes[i].step_index = 0;
      /* basePeers: the object's own animations (an evaluated object has no physics). */
      if (o->animation_count == 0) write_first_step_from(player, i);
    }
  }
  return MAREY_OK;
}

/* sceneRuntime.ts tickAnim, without its physics side effects. */
static int tick_anim(marey_player *pl, uint32_t slot) {
  marey_runner *ra = &pl->runners[slot];
  int just_completed;
  ra->has_ticked = 1;
  just_completed = advance_anim_time(ra);
  /* The completion snap: the exact final value, in the tick phase. */
  if (just_completed) apply_anim(pl, slot, anim_progress(ra, 0));
  return just_completed;
}

/* sceneRuntime.ts advanceOneTick, then paintExactTick. */
void marey_tick(marey_player *pl) {
  const marey_scene *sc = pl->scene;
  uint32_t i, kept;

  /* advanceOneTick: advance every runner. */
  for (i = 0; i < pl->running_count; i++) {
    const uint32_t slot = pl->running[i];
    pl->runners[slot].completed_this_tick = (uint8_t)tick_anim(pl, slot);
  }

  /* advanceOneTick: the sequence runners, in collectData order. */
  for (i = 0; i < sc->object_count; i++) {
    const marey_object *o = &sc->objects[i];
    marey_node *n = &pl->nodes[i];
    if (n->sequence == SEQ_NONE || n->sequence == SEQ_DONE) continue;

    if (n->sequence == SEQ_WAITING) {
      if (all_completed(pl, o->animation_first, o->animation_count)) {
        n->sequence = SEQ_RUNNING;
        /* The TypeScript would read steps[0] of an empty sequence; none compiles. */
        if (o->step_count == 0) {
          n->sequence = SEQ_DONE;
        } else {
          start_sequence_step(pl, i);
        }
      }
    } else {
      const marey_step *step = &sc->steps[o->step_first + n->step_index];
      if (all_completed(pl, step->first, step->count)) {
        n->step_index++;
        if (n->step_index >= o->step_count) {
          n->sequence = SEQ_DONE;
        } else {
          start_sequence_step(pl, i);
        }
      }
    }
  }

  /* paintExactTick: paint every runner at its tick-exact progress, in spawn order. */
  for (i = 0; i < pl->running_count; i++) {
    const uint32_t slot = pl->running[i];
    apply_anim(pl, slot, anim_progress(&pl->runners[slot], 0));
  }

  /* paintAt's splice: drop completed runners, keeping the others' order. */
  kept = 0;
  for (i = 0; i < pl->running_count; i++) {
    const uint32_t slot = pl->running[i];
    if (!pl->runners[slot].completed) pl->running[kept++] = slot;
  }
  pl->running_count = kept;

  /* Replayed objects: their track's row at each frame tick, held in between. */
  pl->tick++;
  if (sc->track_count > 0 && pl->tick % pl->ticks_per_frame == 0) {
    const uint32_t frame = pl->tick / pl->ticks_per_frame;
    if (frame < pl->frame_count) load_tracks(pl, frame);
  }
}

/* frameSampler.ts snapshotFor, for one object. */
int marey_snapshot(const marey_player *pl, uint32_t index, marey_object_snapshot *out) {
  const marey_node *n;
  if (index >= pl->scene->object_count) return 0;
  n = &pl->nodes[index];
  out->id = pl->scene->objects[index].id;
  out->x = n->x;
  out->y = n->y;
  out->rotation = n->rotation;
  out->scale_x = n->scale_x;
  out->scale_y = n->scale_y;
  out->alpha = n->alpha;
  out->visible = n->visible;
  out->color = n->color;
  out->replayed = pl->scene->objects[index].track >= 0;
  return 1;
}

/* ------------------------------------------------------------------------ */
/* The draw list                                                            */

/*
 * One object's matrix composed onto its parent's, as PixiJS's
 * updateLocalTransform and its world composition do: rotate and scale about
 * the pivot, translate to the position, then the parent's matrix.
 * transform.ts's Math.cos and Math.sin of radians are not in the core's
 * allowlist, so the angle goes to the detMath kernels in degrees through
 * MAREY_RAD_TO_DEG; the result is within a few ulps of the browser's, which
 * is all a drawing needs (it is not hashed). The pivot
 * of every kind but text is builder.ts's applyAnchorAndPivot: the bounding
 * box's minimum plus origin times its size. A text's is (0, 0) here; see
 * marey_draw_item.
 */
static void compose(const marey_player *pl, uint32_t index, const double parent[6], double out[6]) {
  const marey_object *o = &pl->scene->objects[index];
  const marey_node *n = &pl->nodes[index];
  const double deg = n->rotation * MAREY_RAD_TO_DEG;
  const double cs = marey_cos_deg(deg);
  const double sn = marey_sin_deg(deg);
  double px = 0, py = 0;
  double la, lb, lc, ld, ltx, lty;

  switch (o->kind) {
    case MAREY_KIND_CIRCLE:
      px = o->origin_x * (o->radius * 2);
      py = o->origin_y * (o->radius * 2);
      break;
    case MAREY_KIND_RECTANGLE:
      px = o->origin_x * o->width;
      py = o->origin_y * o->height;
      break;
    case MAREY_KIND_POLYGON:
    case MAREY_KIND_LINE: {
      /* builder.ts's bounding-box scan; no points gives a zero box. */
      double min_x = 0, max_x = 0, min_y = 0, max_y = 0;
      uint32_t k;
      for (k = 0; k < o->point_count; k++) {
        const marey_point *p = &pl->scene->points[o->point_first + k];
        if (k == 0 || p->x < min_x) min_x = p->x;
        if (k == 0 || p->x > max_x) max_x = p->x;
        if (k == 0 || p->y < min_y) min_y = p->y;
        if (k == 0 || p->y > max_y) max_y = p->y;
      }
      px = min_x + o->origin_x * (max_x - min_x);
      py = min_y + o->origin_y * (max_y - min_y);
      break;
    }
    default:
      /* A group's pivot is its own origin (D16); a text's needs the host's measurement. */
      break;
  }

  la = cs * n->scale_x;
  lb = sn * n->scale_x;
  lc = -sn * n->scale_y;
  ld = cs * n->scale_y;
  ltx = n->x - (px * la + py * lc);
  lty = n->y - (px * lb + py * ld);

  out[0] = la * parent[0] + lb * parent[2];
  out[1] = la * parent[1] + lb * parent[3];
  out[2] = lc * parent[0] + ld * parent[2];
  out[3] = lc * parent[1] + ld * parent[3];
  out[4] = ltx * parent[0] + lty * parent[2] + parent[4];
  out[5] = ltx * parent[1] + lty * parent[3] + parent[5];
}

/* Draws object `index` and everything inside it, depth first. */
static void draw_subtree(const marey_player *pl, uint32_t index, const double parent[6], double parent_alpha,
                         marey_draw_fn draw, void *ctx) {
  const marey_scene *sc = pl->scene;
  const marey_object *o = &sc->objects[index];
  const marey_node *n = &pl->nodes[index];
  double m[6];
  double alpha;
  uint32_t child;

  /* `visible: false` hides the container and everything in it. */
  if (!n->visible) return;
  compose(pl, index, parent, m);
  alpha = parent_alpha * n->alpha;

  if (o->kind != MAREY_KIND_GROUP) {
    marey_draw_item item;
    item.index = index;
    item.object = o;
    item.points = (o->kind == MAREY_KIND_POLYGON || o->kind == MAREY_KIND_LINE) && o->point_count > 0
                      ? &sc->points[o->point_first]
                      : NULL;
    item.a = m[0];
    item.b = m[1];
    item.c = m[2];
    item.d = m[3];
    item.tx = m[4];
    item.ty = m[5];
    item.alpha = alpha;
    item.color = n->color;
    draw(ctx, &item);
  }

  for (child = index + 1; child < o->end; child = sc->objects[child].end) {
    draw_subtree(pl, child, m, alpha, draw, ctx);
  }
}

void marey_draw(const marey_player *pl, marey_draw_fn draw, void *ctx) {
  static const double identity[6] = {1, 0, 0, 1, 0, 0};
  const marey_scene *sc = pl->scene;
  uint32_t i;
  /* Top-level objects in order; each draws its own subtree. */
  for (i = 0; i < sc->object_count; i = sc->objects[i].end) draw_subtree(pl, i, identity, 1, draw, ctx);
}
