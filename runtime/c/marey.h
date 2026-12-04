/*
 * marey: a Marey scene as static C data.
 *
 * `marey export <file> --format c --out <name>.h` writes one header that
 * includes this file and defines, as `static const` data, one `marey_scene`
 * named after the output file (`<name>`), the arrays it points into, and
 * macros counting them (`<NAME>_OBJECT_COUNT` and so on, with the name in
 * upper case so that two scene headers can share a program).
 *
 * The data is the Scene IR (src/compiler/sceneIR.ts), flattened into arrays,
 * with every number written as an exact hexadecimal floating constant, so the
 * C side starts from the very doubles the reference runtime uses. Each field
 * below names the IR field it comes from.
 *
 * Objects the physics world moves are not written as a timeline. An object
 * whose own props or own sequence steps carry `physics` (at any nesting
 * level) is written as a track: its snapshot in every frame of the export,
 * sampled by the reference runtime. Its descendants are written as ordinary
 * objects and evaluated in its local frame.
 *
 * The second half of this file is the player that plays such a scene
 * (marey.c); see "The player" below.
 */
#ifndef MAREY_H
#define MAREY_H

#include <stddef.h>
#include <stdint.h>

#include "marey_math.h"

#ifdef __cplusplus
extern "C" {
#endif

/* `marey_object.color` of a group, which has no colour (ObjectSnapshot.color null). */
#ifndef MAREY_COLOR_NONE
#define MAREY_COLOR_NONE (-1L)
#endif

/* IRObjectProps.kind. */
typedef enum marey_kind {
  MAREY_KIND_CIRCLE = 0,
  MAREY_KIND_RECTANGLE = 1,
  MAREY_KIND_POLYGON = 2,
  MAREY_KIND_LINE = 3,
  MAREY_KIND_TEXT = 4,
  MAREY_KIND_GROUP = 5
} marey_kind;

/* IRSceneNode.fit. */
typedef enum marey_fit {
  MAREY_FIT_CONTAIN = 0,
  MAREY_FIT_COVER = 1,
  MAREY_FIT_FILL = 2,
  MAREY_FIT_NONE = 3
} marey_fit;

/* IRAnimation.property. */
typedef enum marey_property {
  MAREY_PROP_POSITION = 0,
  MAREY_PROP_SCALE = 1,
  MAREY_PROP_ROTATION = 2,
  MAREY_PROP_ALPHA = 3,
  MAREY_PROP_COLOR = 4
} marey_property;

/* Which form an animation's `to` or `from` was written in. */
typedef enum marey_value_kind {
  MAREY_VALUE_NONE = 0,   /* `from: null`: start from the object's current value */
  MAREY_VALUE_NUMBER = 1, /* a number; for position and scale, both axes */
  MAREY_VALUE_POINT = 2,  /* an IRPoint */
  MAREY_VALUE_COLOR = 3   /* an IRColor */
} marey_value_kind;

/* IRPoint. */
typedef struct marey_point {
  double x;
  double y;
} marey_point;

/*
 * IRAnimation.to or IRAnimation.from, exactly as the IR holds it. The runtime
 * converts it as `runnerValue` (sceneRuntime.ts) does: a number broadcast to
 * both axes for position and scale, degrees to radians for rotation.
 */
typedef struct marey_value {
  uint8_t kind;  /* a marey_value_kind */
  double x;      /* NUMBER: the number. POINT: x. Otherwise 0. */
  double y;      /* POINT: y. Otherwise 0. */
  int32_t color; /* COLOR: 0xRRGGBB, colorToInt (color.ts) of "#rrggbb". Otherwise 0. */
} marey_value;

/* IRAnimation. `motion` is not written: only reduceMotion reads it, and the IR is already reduced. */
typedef struct marey_animation {
  uint8_t property; /* a marey_property: IRAnimation.property */
  uint8_t easing;   /* a marey_easing (marey_math.h): IRAnimation.easing */
  uint8_t loop;     /* IRAnimation.loop, 0 or 1 */
  uint8_t yoyo;     /* IRAnimation.yoyo, 0 or 1 */
  uint8_t handoff;  /* IRAnimation.handoff, 0 or 1 */
  marey_value to;   /* IRAnimation.to */
  marey_value from; /* IRAnimation.from; kind MAREY_VALUE_NONE when it is null */
  double duration;  /* IRAnimation.duration, seconds */
  double delay;     /* IRAnimation.delay, seconds */
  double bounce;    /* IRAnimation.bounce */
} marey_animation;

/*
 * One IRSequenceStep of an evaluated object. It never holds physics: an
 * object with a physics step is written as a track instead.
 */
typedef struct marey_step {
  uint8_t parallel; /* 1 for an IRParallelStep, 0 for a single IRAnimation */
  uint32_t first;   /* index in marey_scene.animations of the step's first animation */
  uint32_t count;   /* 1 for a single animation; a parallel step's IRParallelStep.steps.length */
} marey_step;

/*
 * One IRObjectNode. `objects` lists every object depth first in IR order
 * (each node, then its children in IRObjectNode.children order), which is
 * paint order and the order `snapshotFor` (frameSampler.ts) reports.
 */
typedef struct marey_object {
  const char *id;  /* IRObjectNode.id, NUL-terminated UTF-8 */
  uint8_t kind;    /* a marey_kind: IRObjectProps.kind */
  int32_t parent;  /* index of the enclosing group in `objects`, or -1 at the scene's top level */
  uint32_t end;    /* one past the index of this object's last descendant; index + 1 when it has none */

  /* The initial layout, as builder.ts's buildNode reads it. */
  double x;        /* IRVisualBase.position.x; a group's IRGroupProps.transform.position.x */
  double y;        /* IRVisualBase.position.y; a group's transform.position.y */
  double rotation; /* degrees: IRVisualBase.rotation; a group's transform.rotation */
  double scale_x;  /* IRVisualBase.scale.x; a group's transform.scale.x */
  double scale_y;  /* IRVisualBase.scale.y; a group's transform.scale.y */
  double alpha;    /* IRVisualBase.alpha; IRGroupProps.alpha */
  double origin_x; /* IRVisualBase.origin.x; 0 for a group, whose pivot is its own origin (D16) */
  double origin_y; /* IRVisualBase.origin.y; 0 for a group */
  int32_t color;   /* colorToInt(IRVisualBase.color); MAREY_COLOR_NONE for a group */
  double layer;    /* IRVisualBase.layer / IRGroupProps.layer; `objects` is already in layer order */

  /* Geometry, by kind; zero where it does not apply. */
  double radius;        /* circle: IRCircleProps.radius */
  double width;         /* rectangle: IRRectangleProps.width */
  double height;        /* rectangle: IRRectangleProps.height */
  uint32_t point_first; /* polygon, line: index in marey_scene.points of IR `points[0]` */
  uint32_t point_count; /* polygon, line: IR `points.length` */
  double thickness;     /* line: IRLineProps.thickness */
  const char *content;  /* text: IRTextProps.content, NUL-terminated UTF-8; NULL otherwise */
  double font_size;     /* text: IRTextProps.fontSize. The host measures and draws text itself. */

  /* The timeline. Empty (all zero) for an object written as a track. */
  uint32_t animation_first; /* index in marey_scene.animations of IR `animations[0]` */
  uint32_t animation_count; /* IR `animations.length` */
  uint8_t has_sequence;     /* 1 when IR `sequences` has an entry (the validator allows one) */
  uint32_t step_first;      /* index in marey_scene.steps of `sequences[0].steps[0]` */
  uint32_t step_count;      /* `sequences[0].steps.length` */

  /* -1 when the object is evaluated; otherwise the index of its track. */
  int32_t track;
} marey_object;

/*
 * One object's ObjectSnapshot (frameSampler.ts) in one frame, as the
 * reference runtime sampled it. Unlike marey_object.rotation, `rotation` is
 * in radians, as the snapshot holds it.
 */
typedef struct marey_track_frame {
  double x;
  double y;
  double rotation;
  double scale_x;
  double scale_y;
  double alpha;
  uint8_t visible;
  int32_t color; /* 0xRRGGBB, or MAREY_COLOR_NONE for a group */
} marey_track_frame;

/* IRSceneNode, and the export's SamplerPlan. */
typedef struct marey_scene {
  const char *name;     /* the identifier the header was written under */
  double width;         /* IRSceneNode.width */
  double height;        /* IRSceneNode.height */
  int32_t background;   /* colorToInt(IRSceneNode.background) */
  uint8_t fit;          /* a marey_fit: IRSceneNode.fit */
  uint8_t has_duration; /* 0 when IRSceneNode.duration is null (an indefinite scene) */
  double duration;      /* IRSceneNode.duration, seconds; 0 when it is null */

  /*
   * The export's plan (SamplerPlan): its frame rate and frame count. Tracks
   * hold one frame per planned frame, so a scene with tracks plays only at
   * this rate and length; one without plays at any rate that divides 120.
   */
  uint32_t fps;
  uint32_t frame_count;

  uint32_t object_count;
  const marey_object *objects;
  uint32_t animation_count;
  const marey_animation *animations;
  uint32_t step_count;
  const marey_step *steps;
  uint32_t point_count;
  const marey_point *points;
  uint32_t track_count;
  /* Track t's frame f is track_frames[t * frame_count + f]. */
  const marey_track_frame *track_frames;
} marey_scene;

/* ------------------------------------------------------------------------ */
/* The player                                                               */
/*
 * marey.c plays a scene's timeline: a port of the timeline parts of
 * src/compiler/renderer/sceneRuntime.ts, of timeline.ts and color.ts, and of
 * the initial layout in builder.ts. It reproduces, bit for bit, the object
 * state the reference runtime's frame sampler (frameSampler.ts
 * sampleFrames) reads after each `advanceOneTick(); paintExactTick();`.
 *
 * The core allocates nothing and prints nothing. The caller provides the
 * player (a marey_player, which may live on the stack) and the storage the
 * player keeps its state in, sized by MAREY_STORAGE_SIZE from the counts the
 * scene header defines:
 *
 *   static marey_storage_cell storage[
 *       MAREY_STORAGE_CELLS(LOGO_OBJECT_COUNT, LOGO_ANIMATION_COUNT)];
 *   marey_player player;
 *   if (marey_init(&player, &logo, storage, sizeof storage, 30, 120) != MAREY_OK) ...
 *   for each frame after the first:
 *     for (t = 0; t < player.ticks_per_frame; t++) marey_tick(&player);
 *     for (i = 0; i < logo.object_count; i++) marey_snapshot(&player, i, &s);
 *
 * An object written as a track (one the physics world moves) is not
 * evaluated: it replays its track. Tracks hold one row per planned frame, so
 * they exist only at frame ticks (multiples of ticks_per_frame). Between two
 * frame ticks, and after the last planned frame, a replayed object holds the
 * row of the last frame tick reached. Snapshots that are compared with the
 * reference are taken at frame ticks only, where the track is exact.
 */

/* The fixed simulation rate (sceneIR.ts TICK_HZ). */
#define MAREY_TICK_HZ 120

/* What marey_init returns. */
typedef enum marey_status {
  MAREY_OK = 0,
  MAREY_ERR_ARGUMENT = 1,    /* a null player or scene */
  MAREY_ERR_STORAGE = 2,     /* null storage, less than marey_storage_size(scene) bytes, or a scene too large to size */
  MAREY_ERR_FPS = 3,         /* fps is 0 or does not divide MAREY_TICK_HZ */
  MAREY_ERR_FRAME_COUNT = 4, /* frame_count is 0 */
  MAREY_ERR_PLAN = 5,        /* the scene has tracks, and fps or frame_count is not its export's plan */
  MAREY_ERR_ALIGNMENT = 6    /* storage not aligned for a marey_storage_cell */
} marey_status;

/*
 * One running animation: sceneRuntime.ts RunningAnim, with its AnimTime
 * (timeline.ts) inline. Tick counts are doubles, as the TypeScript's numbers
 * are. Private to marey.c; declared here only so that MAREY_STORAGE_SIZE can
 * be a constant expression.
 */
typedef struct marey_runner {
  double start_x;      /* startVal: a number in start_x, a point in start_x and start_y */
  double start_y;
  double target_x;     /* targetVal, likewise */
  double target_y;
  double elapsed;      /* AnimTime.elapsedTicks */
  double duration;     /* AnimTime.durationTicks */
  double direction;    /* AnimTime.direction */
  double delay;        /* AnimTime.delayTicks */
  double prev_elapsed; /* AnimTime.prevElapsedTicks */
  double omega;        /* a spring's springOmega(bounce) (easing.ts), computed once; 0 for other curves */
  int32_t start_color; /* startVal of a colour runner, 0xRRGGBB */
  int32_t target_color;
  uint32_t object;     /* RunningAnim.container: an index in marey_scene.objects */
  uint8_t completed;   /* AnimTime.completed */
  uint8_t loop;        /* AnimTime.loop */
  uint8_t yoyo;        /* AnimTime.yoyo */
  uint8_t wrapped;     /* AnimTime.wrappedThisTick */
  uint8_t has_ticked;  /* RunningAnim.hasTicked */
  uint8_t completed_this_tick; /* RunningAnim.completedThisTick */
} marey_runner;

/*
 * One object's live state: what snapshotFor (frameSampler.ts) reads off its
 * container, and its SequenceRunner (sceneRuntime.ts). Private to marey.c.
 */
typedef struct marey_node {
  double x;            /* __mareyLayout.currentPos.x */
  double y;            /* __mareyLayout.currentPos.y */
  double rotation;     /* Container.rotation, radians */
  double scale_x;      /* __mareyLayout.currentScale.x */
  double scale_y;      /* __mareyLayout.currentScale.y */
  double alpha;        /* Container.alpha */
  int32_t color;       /* __mareyLayout.currentColor, or MAREY_COLOR_NONE for a group */
  uint32_t step_index; /* SequenceRunner.stepIndex */
  uint8_t visible;     /* Container.visible */
  uint8_t sequence;    /* SequenceRunner.state: none, WAITING, RUNNING or DONE */
} marey_node;

/*
 * The bytes of storage a player needs for a scene of `object_count` objects
 * and `animation_count` animations: the header's <NAME>_OBJECT_COUNT and
 * <NAME>_ANIMATION_COUNT. A runner slot per animation (each animation runs at
 * most once), a node per object, and the running list. As a constant
 * expression it wraps where size_t cannot hold the sum (a 32-bit size_t and
 * tens of millions of objects); marey_storage_size does not, and marey_init
 * refuses such a scene.
 */
#define MAREY_STORAGE_SIZE(object_count, animation_count)                 \
  ((size_t)(animation_count) * (sizeof(marey_runner) + sizeof(uint32_t)) + \
   (size_t)(object_count) * sizeof(marey_node))

/*
 * Storage must be aligned for a marey_storage_cell: a double, a uint64_t and
 * a pointer. An array of marey_storage_cell is, and marey_init refuses any
 * other address with MAREY_ERR_ALIGNMENT. MAREY_STORAGE_CELLS is how many
 * cells hold MAREY_STORAGE_SIZE bytes (at least one, so the array is never
 * empty).
 */
typedef union marey_storage_cell {
  double d;
  uint64_t u;
  void *p;
} marey_storage_cell;

#define MAREY_STORAGE_CELLS(object_count, animation_count) \
  (MAREY_STORAGE_SIZE(object_count, animation_count) / sizeof(marey_storage_cell) + 1)

/* A player. Every field is read-only to the caller. */
typedef struct marey_player {
  const marey_scene *scene;
  marey_runner *runners; /* one slot per animation of the scene, by index */
  marey_node *nodes;     /* one per object of the scene, by index */
  uint32_t *running;     /* SceneRuntime.runningAnims: runner slots in spawn order */
  uint32_t running_count;
  uint32_t fps;
  uint32_t ticks_per_frame; /* MAREY_TICK_HZ / fps */
  uint32_t frame_count;
  uint32_t tick;      /* ticks advanced since marey_init */
  uint32_t evaluated; /* objects whose timeline this player evaluates */
  uint32_t replayed;  /* objects replayed from tracks */
} marey_player;

/* One object's state: ObjectSnapshot (frameSampler.ts), field for field. */
typedef struct marey_object_snapshot {
  const char *id;  /* IRObjectNode.id */
  double x;        /* parent-local, as layout.currentPos holds it */
  double y;
  double rotation; /* radians */
  double scale_x;
  double scale_y;
  double alpha;    /* the object's own, not composed with its ancestors' */
  uint8_t visible;
  int32_t color;   /* 0xRRGGBB, or MAREY_COLOR_NONE for a group */
  uint8_t replayed; /* 1 when the object replays a track */
} marey_object_snapshot;

/*
 * One drawn object in the draw list, in paint order (marey_draw).
 *
 * The matrix maps the object's local geometry to scene space, as PixiJS
 * composes it: a point (x, y) of the geometry is drawn at
 * (a*x + c*y + tx, b*x + d*y + ty). It is the parents' matrices times the
 * object's own (position, rotation, scale and pivot). Rotations go through
 * marey_sin_deg and marey_cos_deg rather than libm, so the matrix is close
 * to, not bit-identical with, the browser's; it is not part of the hash.
 *
 * The local geometry, by object->kind:
 *   circle:    centre (radius, radius), radius object->radius;
 *   rectangle: (0, 0) to (width, height);
 *   polygon:   points[0 .. point_count), closed and filled;
 *   line:      points[0 .. point_count), open, stroked object->thickness wide;
 *   text:      object->content at object->font_size, in a box (0, 0) to
 *              (w, h) that the host measures with its own font. The pivot of
 *              a text is origin * (w, h), and the header does not carry the
 *              browser's measurement, so for a text this matrix places the
 *              box's (0, 0) at the pivot: the host draws the box with its
 *              top-left at (-origin_x * w, -origin_y * h) in local space.
 *              Every other kind's pivot is in the matrix already.
 * Groups draw nothing and are not listed; their matrices and alpha reach
 * their children. An object that is not visible, or a group that is not, is
 * not listed, nor is anything inside it.
 */
typedef struct marey_draw_item {
  uint32_t index;              /* in marey_scene.objects */
  const marey_object *object;  /* kind, geometry, text content and size */
  const marey_point *points;   /* polygon and line: object->point_count points; else NULL */
  double a, b, c, d, tx, ty;   /* local geometry to scene space */
  double alpha;                /* the product of this object's alpha and every ancestor's */
  int32_t color;               /* the current 0xRRGGBB */
} marey_draw_item;

typedef void (*marey_draw_fn)(void *ctx, const marey_draw_item *item);

/*
 * The bytes of storage marey_init needs for `scene`: MAREY_STORAGE_SIZE of its
 * counts, or 0 when that does not fit in a size_t (only possible where size_t
 * is 32 bits, with tens of millions of objects), which marey_init refuses.
 */
size_t marey_storage_size(const marey_scene *scene);

/*
 * Builds the scene at tick 0 (builder.ts buildNode, then the SceneRuntime
 * constructor) in `storage`, which must hold storage_size bytes, at least
 * marey_storage_size(scene), aligned for a marey_storage_cell, and must outlive the
 * player. `fps` must divide MAREY_TICK_HZ. A scene with tracks plays only
 * at its export's plan, so fps and frame_count must equal scene->fps and
 * scene->frame_count. A scene without tracks plays at any such fps for as
 * long as the caller steps it; frame_count is recorded for the caller and
 * must not be 0. Returns MAREY_OK, or the reason it refused, leaving the
 * player unusable.
 */
marey_status marey_init(marey_player *player, const marey_scene *scene, void *storage, size_t storage_size,
                        uint32_t fps, uint32_t frame_count);

/* A short English description of a status, for a host that prints. */
const char *marey_status_text(marey_status status);

/* Advances one tick: SceneRuntime.advanceOneTick() then paintExactTick(). */
void marey_tick(marey_player *player);

/*
 * Writes object `index`'s state, in reference order (marey_scene.objects
 * order, which is snapshotFor's), and returns 1; returns 0 when index is out
 * of range.
 */
int marey_snapshot(const marey_player *player, uint32_t index, marey_object_snapshot *out);

/* Calls `draw` once per drawn object, in paint order (see marey_draw_item). */
void marey_draw(const marey_player *player, marey_draw_fn draw, void *ctx);

#ifdef __cplusplus
}
#endif

#endif /* MAREY_H */
