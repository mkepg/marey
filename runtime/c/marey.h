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
 */
#ifndef MAREY_H
#define MAREY_H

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

#ifdef __cplusplus
}
#endif

#endif /* MAREY_H */
