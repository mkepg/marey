# The Marey Language

A reference for Marey, a declarative scene format that compiles to a PixiJS
scene graph. This document describes **behaviour**: what each construct does,
in what units, and what happens at its edges.

It is not a tutorial. To learn the language, take the course at
<https://marey.pages.dev/learn/>, which teaches it one idea at a time with
runnable examples; the [README](../README.md) gives the short orientation. This
document is the formal reference.

Every example below is compiled by the test suite, so nothing here can silently
stop being true. So is every example in the README — both documents are listed
in `src/compiler/languageDocs.test.ts`.

```marey
scene {
  size: (800, 600)
  background: #0a0e1a

  circle dot {
    position: (400, 300)
    radius: 40
    color: cyan
  }
}
```

## Scene model

A file holds any number of `let` and `template` declarations, followed by
exactly one `scene` block. A second top-level keyword after the scene block
closes is a parse error ("Only one scene block is allowed per file"). `let`
and `template` may not appear after the scene block starts scoping — `let`
may still appear inside the scene body itself, but `template` may not.

`scene` requires a `size: (width, height)` property. `background` takes a
colour and is optional. `fit` is optional and takes one of four unquoted
keywords; passing it as a quoted string is a compile error.

`size` declares the scene's *logical* dimensions. `fit` decides how those
logical dimensions are mapped onto the preview area, which may be any size:

- `contain` — scale to fit entirely inside the preview, preserving aspect
  ratio, and centre. The whole scene is visible; there may be letterboxing.
  **This is the default when `fit` is omitted.**
- `cover` — scale to fill the preview, preserving aspect ratio, and centre.
  Nothing is letterboxed; the scene may be cropped.
- `fill` — scale each axis independently so the scene exactly fills the
  preview. Aspect ratio is not preserved, so the scene may be distorted.
- `none` — no scaling. The scene is drawn at its logical size and anchored at
  the preview's top-left corner, not centred.

`fit` affects presentation only. It does not change any coordinate you
write, and physics is simulated in logical units regardless of it.

`duration` is optional and takes a positive number of seconds. It declares
the scene's length: the preview stops there, and an exporter samples up to
it. A scene that omits it is **indefinite** — the preview plays on until the
scene comes to rest, and export needs an explicit bound. Once an indefinite
scene has come to rest, pressing play advances it a frame and pauses it again
at once, because nothing in it moves.

Unlike `physics`, `scene` does **not** accept `duration: indefinitely`
(`TYPE_SCENE_DURATION_INDEFINITE`). An indefinite scene is written by leaving
the property out, so there is exactly one spelling for each state rather than
two for one of them.

```marey
scene {
  size: (800, 600)
  duration: 4

  circle dot {
    position: (400, 300)
    radius: 40
    color: cyan
  }
}
```

Coordinates are in pixels. X increases rightward and **y increases
downward**, with the origin at the top-left of the scene. Physics gravity's
default value, `(0, 980)`, is consistent with this: a positive y-velocity
falls toward the bottom of the scene.

**Every object's pivot is its `origin`, which defaults to the centre of its
bounding box.** There is no `anchor` property. `position` places the pivot,
not a corner — a `rectangle` with `position: (100, 100)` and `size: (60, 40)`
is centred on `(100, 100)` by default, not top-left-aligned to it. `rotation`
and `scale` act about that same point. For `polygon` and `line`, the
bounding-box centre is not the same as the centroid when the shape is
asymmetric — the triangle below pivots at `(0, -7.5)`, not at its centroid
`(0, 0)`. **A `group`'s pivot is the local origin it is positioned at, not the
centre of its children** — children placed asymmetrically around that origin
still rotate about the origin, not about the visual centre of the group's
content.

A child object's `position` is relative to its parent `group`'s local space,
not to the scene origin — moving or rotating the group moves and rotates its
children with it.

`layer` controls drawing order among siblings. Objects with a higher `layer` draw in
front of (on top of) objects with a lower `layer`. It defaults to `0` and may be
negative. Siblings with equal `layer` draw in source order.

`rotation` is written in **degrees** in source; the renderer converts to
radians internally (multiplying by `Math.PI / 180`) when applying it to the
scene graph. It defaults to `0`.

`alpha` runs from `0.0` to `1.0` inclusive. A value outside that range is a
compile error. It defaults to `1.0` — fully opaque. A `group`'s `alpha`
multiplies with its children's, through every enclosing group: a shape at
`alpha: 0.5` inside a group at `alpha: 0.5` is drawn at `0.25`.

`scale` defaults to `(1, 1)` — unscaled — on every object, including `group`.

**A negative `scale` component is a compile error everywhere**
(`TYPE_INVALID_SCALE`) — on a declared `scale` and on an `animate` block's
`to` alike. Mirroring an object by scaling it past zero is not a supported
effect: a physics object's collider is sized from the absolute value, so it
would silently disagree with the drawing.

**A zero component is legal**, except on an object that takes part in physics.
`scale: (1, 0)` is an object with no height yet, and animating from it to
`(1, 1)` is how a reveal that grows from nothing is written — there is no need
to spell it `0.001`.

The exception is `TYPE_ZERO_SCALE_PHYSICS`, and it covers exactly the objects
whose scale reaches the simulation:

- an object that declares `physics` itself, directly or in any step of a
  `sequence` or `parallel` it owns;
- an object inside a `group` that declares `physics`, because its geometry is
  baked into that group's welded body;
- a `group` with a `physics` descendant, because the group's scale composes
  into that body's transform.

Two of those three are divisions. A group's scale composes into the transform
that is **inverted** to carry a body's simulated position back into local
space, and a welded polygon part's geometry is divided by its own area, which
a zero scale makes zero; either produces `Infinity` or `NaN` rather than a flat
object. The third — an object's own body — is not a division: the collider is
clamped to a floor instead, so it comes out degenerate but bounded. It is
banned anyway, because a collider that silently disagrees with its drawing is
not something to write by accident, and because one rule an author can hold in
their head beats three rules that are exactly minimal.

Everywhere else there is nothing to divide by and nothing to clamp, and a zero
scale is just a scale of zero. Both rules apply to an `animate` block's `to`
when `property: scale`, not only to a declared `scale`, because both reach the
same runtime state.

`origin` is a fraction of the object's own bounding box: `(0, 0)` is its
top-left corner, `(1, 1)` its bottom-right, and the default `(0.5, 0.5)` its
centre. It is **one** point, not two — the point `position` places is the same
point `scale` and `rotation` act around, because in the scene graph they are
one pivot.

`origin: (0.5, 1)` is bottom-centre. A rectangle whose `position` sits on a
baseline and whose `origin` is `(0.5, 1)` stands *on* that baseline, so
scaling it in y grows it upward out of the baseline instead of outward from
its middle. That is the whole of what a baseline-anchored bar needs: no second
animation moving `position` in step with `scale`, and no hand-computed centre
coordinate.

Values outside `0..1` are permitted and place the origin outside the bounding
box, which gives rotation about an external point. That is a restriction not
written rather than a feature added — no arithmetic divides by the origin, so
a large value is unusual rather than dangerous.

Because it is a fraction of the bounding box, `origin` is **inert on an axis
whose bounding box has no extent** — the y axis of a perfectly horizontal
`line`, or the x axis of an empty `text` — so the pivot stays on that axis's
single coordinate whatever fraction is written, even though a horizontal line
is drawn `thickness` px tall and so has a visible extent there.

**`origin` is not available on a `group`**; writing it there is a compile
error (`TYPE_ORIGIN_ON_GROUP`). A group's pivot is its own local `(0, 0)` and
is never derived from where its children sit, so a group already has an
author-controlled origin — a group that should grow from its bottom edge is
written by placing its children above `(0, 0)`. Giving a group an `origin`
would mean deriving a bounding box from its children, which is the thing that
rule exists to refuse.

```marey
scene {
  size: (800, 600)
  background: #0a0e1a

  line rule {
    position: (400, 500)
    points: [(-320, 0), (320, 0)]
    thickness: 2
    color: white
  }

  rectangle bar {
    position: (400, 500)
    size: (60, 210)
    color: cyan
    origin: (0.5, 1)
  }
}
```

The bar's `position` and the rule's are the same point, and the bar stands on
it rather than straddling it.

Colours are written as a hex code after `#` — 3 digits (`#f00`) or 6 digits
(`#ff0000`) — or as one of nine named-colour keywords: `red`, `green`,
`blue`, `white`, `black`, `yellow`, `cyan`, `magenta`, `orange`. Named colours
lex as their own token type, so they cannot be reused as identifiers (`let
cyan = ...` is a parse error). `color` defaults to `#ffffff` (white) on every
shape that accepts it.

`//` begins a line comment, running to the end of the line.

Properties inside any block — `scene`, a shape, `group`, `animate`, or
`physics` — may be written one per line or comma-separated on a single line.
The two styles are interchangeable everywhere and may be mixed within the
same block.

## Shapes

`circle` requires `position` and `radius`. `radius` must be greater than 0.

`rectangle` requires `position` and `size: (width, height)`. Both `width` and
`height` must be greater than 0.

`polygon` requires `points`, written as `[(x, y), ...]` with each point
relative to `position`. It must have at least 3 points.

`line` requires `position`, `points` (at least 2, relative to `position`),
and `thickness`, which must be greater than 0.

Each coordinate inside a point list follows the same rules as any other
numeric value: it may be a number literal, a `let`-bound name, or any
expression combining them that evaluates to a number. See "Expressions"
for the operators available, and the worked example under "Reuse" for a
`polygon` whose points are computed this way.

`text` requires `position` and `content`, a quoted string of at most 500
characters. `fontSize` is optional and defaults to `16`. A scene may contain
at most 500 `text` objects in total.

`maxWidth` is an optional width in pixels, greater than 0, that the text may
not exceed. The compiler measures the content at `fontSize`, and if it is
wider than `maxWidth` it draws the text at the largest size that fits:
`fontSize * maxWidth / measured width`. A text that already fits is drawn as
written, so `maxWidth` only ever shrinks text and never enlarges it. The
shrunk size is what the preview, every export and the player draw, and what
`origin` anchors, so a shrunk text sits where any other text of that width
would. `maxWidth` itself is not carried into the compiled scene.

Width is measured from the font every `text` is drawn in, JetBrains Mono:
the sum of each character's advance width, after the same folding of tab,
newline, form feed and carriage return into spaces that drawing applies. A
character the font has no glyph for cannot be measured, so a `text` with
`maxWidth` and such a character is `[TYPE_TEXT_UNMEASURABLE]`, naming the
characters. Without `maxWidth` nothing is measured and any character is
accepted as before. Wrapping, ellipsis and per-language styling are not
provided: shrinking is the one way a longer wording is kept inside its box.

```marey
let title = "Fresh bread each day"

scene {
  size: (800, 200)
  background: #2b1b14

  text headline {
    position: (400, 100)
    content: title
    fontSize: 48
    maxWidth: 620
    color: orange
  }
}
```

At 48 pixels JetBrains Mono's characters are each 28.8 pixels wide, so this
20-character title measures 576 and is drawn at 48. A title of 26 characters
would measure 748.8 and be drawn at `48 * 620 / 748.8`, about 39.7.

`group` has no required properties. **Only `group` may contain other visual
objects** — nesting a shape inside a `circle`, `rectangle`, `polygon`,
`line`, or `text` is a compile error.

```marey
scene {
  size: (800, 600)
  background: #0a0e1a

  circle c      { position: (100, 100), radius: 30, color: cyan }
  rectangle r   { position: (250, 100), size: (60, 40), color: magenta }
  polygon p     { position: (400, 100), points: [(0, -30), (26, 15), (-26, 15)], color: orange }
  line l        { position: (550, 100), points: [(-40, 0), (40, 0)], thickness: 2, color: white }
  text t        { position: (700, 100), content: "hello", fontSize: 14, color: white }
  group g {
    position: (400, 300)
    circle inner { position: (0, 0), radius: 12, color: red }
  }
}
```

## Animation

`animate` is a child block of a shape or `group`. It requires `property`,
`to`, and `duration`. `from`, `delay`, `easing`, `bounce`, `loop`, `yoyo`, `motion`,
and `handoff` are optional. `handoff` applies to an `animate` with a `physics`
sibling that can receive its exit velocity — directly on the same object, inside one
`parallel`, or as a later `sequence` step — and is covered under Sequencing.

`duration` is a number of seconds and must be strictly greater than 0.
`delay` is also a number of seconds, defaults to `0`, and must be `0` or
greater; it is covered below.

Only five properties can be animated: `position`, `rotation`, `scale`,
`alpha`, and `color`. Naming any other property is a compile error listing
those five.

`to` must match the animated property. `position` requires a point.
`rotation` and `alpha` require a number. `scale` accepts either a number
(applied to both axes) or a point. `color` requires a colour.

`easing` is one of five unquoted keywords: `linear`, `easeIn`, `easeOut`,
`easeInOut`, or `spring`. Omitting `easing` defaults to `easeInOut`. The first
four are covered here; `spring` has its own section below.

**Without `from`, an animation starts from the value the object holds when the
animation starts.** Declaring a property (e.g. `position: (-60, 300)`) and then
animating that same property is not a conflict: the declared value is read as
the animation's starting point, and `to` is where it ends up. `from` names the
starting point in the animation itself, and is covered next.

An object may have more than one `animate` block. All of an object's
`animate` blocks are collected and started together when the scene is built,
so they run concurrently from scene start — a second `animate` block does not
wait for the first to finish. To run animations one after another, use a
`sequence` block, covered in a later section.

```marey
scene {
  size: (800, 600)

  rectangle card {
    position: (-60, 300)
    size: (120, 80)
    color: red
    animate {
      property: position
      to: (400, 300)
      duration: 1.0
      easing: easeOut
    }
  }
}
```

### from

`from` is an optional start value, of the same kind as `to`: a number, a point
or a colour, matching the property being animated. Without it an animation
starts from whatever the object holds when the animation begins, and a reveal
has to be written by declaring the object in its hidden state. With it, the
object is declared in its resting state and the animation says where it comes
from:

```marey
scene {
  size: (800, 600)

  circle dot {
    position: (400, 300)
    radius: 40
    color: cyan
    animate { property: alpha, from: 0, to: 1, duration: 0.8 }
  }
}
```

Every check on `to` applies to `from`, under the same codes. A `from` of the
wrong kind for the property is a type mismatch, a negative `scale` component
is `TYPE_INVALID_SCALE`, a zero `scale` component on an object that takes part
in physics is `TYPE_ZERO_SCALE_PHYSICS`, and a colour on a property that cannot
take one is rejected as it is for `to`. A `from` is also checked when `to` is
missing, so both errors report together.

**`from` is written to the object the moment the animation is scheduled, and
held through its `delay`.** A top-level `animate` is scheduled at tick 0. One
inside a `sequence` is scheduled when its step begins. The reason is the
staggered reveal. If the object showed its resting value for the length of the
`delay` and only then jumped to `from`, every fade-in would flash. With `from`
held, an object with `from: 0` and `delay: 2` is invisible from the first
frame. CSS's `animation-fill-mode: backwards` is the same rule.

**A later sequence step's `from` has no effect before the step begins.** An
object never shows a later step's start value at tick 0. The first step is the
exception: nothing comes before it, so its `from` is written at tick 0, and a
sequence that opens with `from: 0` on `alpha` is hidden from the very first
frame. That includes every `from` in a `parallel` first step, and a first step
with a `delay` holds `from` from tick 0 through the delay. The first step's
motion still starts one tick in (see Sequencing); only the first frame shows
`from` earlier. If the object also has a top-level `animate` or `physics`
block, the sequence waits for it, so its first step is scheduled like any
later step and its `from` waits too.

With `from`, `loop` restarts at `from` and `yoyo` returns to `from`. On
`position`, `from` holds the object at `from` through the delay, under the same
hold a position animation already keeps on a physics object's body, so a body
never simulates from a position it was never drawn at. Two animations of one
property follow the same rules as without `from`; it adds no new conflict.

```marey
scene {
  size: (800, 600)

  generate i in 0 to 4 {
    circle dot {
      position: (160 + i * 120, 300)
      radius: 30
      color: orange
      animate { property: alpha, from: 0, to: 1, duration: 0.5, delay: i * 0.2 }
    }
  }
}
```

### spring

`easing: spring` is an easing that overshoots `to`, swings back and settles on
it. `bounce` sets how far it overshoots: `0` settles with no overshoot, and
`0.9` swings the most. `bounce` defaults to `0.25` and must be between `0` and
`0.9` inclusive.

```marey
scene {
  size: (800, 600)

  circle pop {
    position: (400, 300)
    radius: 80
    color: magenta
    animate { property: scale, from: 0.4, to: 1, duration: 0.8, easing: spring, bounce: 0.35 }
  }
}
```

A spring is a curve over the animation's `duration`, not a simulation, so it
ends exactly at `duration`, on exactly `to`. The curve is a damped oscillation
whose swing has died down to a ten-thousandth of the move by the end of the
duration, and the last frame lands on `to` itself, so `duration` is when the
spring has settled. That is what keeps `sequence` timing and every export
exact. Being a curve, a spring plays the same on every output: the same value
for the same tick, in the preview, in PNG and video export, and in a fitted
Lottie, where it becomes more keyframes.

**A spring is clamped where the language forbids values.** Its value passes
`to`, and at `bounce: 0.9` it reaches about 1.7 times the move. For `scale`
that could be below zero, and for `alpha` outside `0` to `1`, and the compiler
only sees the endpoints you wrote. So the renderer clamps a spring's value: each
`scale` component to `0` or more, and `alpha` to `0` to `1`. The clamp applies
to `spring` only. `animate` does not range-check an `alpha` endpoint, so
`to: 1.5` compiles, and clamping every easing would change what such a scene
draws. The cost is that overshoot toward a target at or near zero is cut off,
which suits properties the language already keeps from going below zero.

Three rules keep a spring out of places it cannot work:

- `bounce` with any other easing is `TYPE_BOUNCE_WITHOUT_SPRING`. The message
  names the easing actually in effect, `easeInOut` included when you wrote none.
  `bounce` here is not the `bounce` of `physics`, which sets how much energy a
  collision keeps; the two sit in different blocks.
- `handoff: true` with `easing: spring` is `TYPE_HANDOFF_SPRING`. A spring
  settles at rest, so it has no momentum to hand to physics. Use `easeOut`,
  which still moves as it ends.
- `easing: spring` on `property: scale` of an object that takes part in physics
  is `TYPE_SPRING_SCALE_PHYSICS`, under the same test as
  `TYPE_ZERO_SCALE_PHYSICS`. A spring can overshoot its target, which would
  resize the body's collider past the scale you wrote, and toward a small
  target it can reach zero, the hazard that rule exists for. Use `easeOut` for
  scale there.

With `yoyo`, the return leg plays the same curve on reversed progress, as every
easing does. A spring's oscillation then sits at the far end of the return leg.

**`spring` is a reserved word.** It is lexed as an easing keyword, like
`linear` and `easeInOut`, so it cannot name an object, a `let` binding or a
template parameter.

### Animating colour

`property: color` takes a colour for `to`: a hex code, a named colour, or a
`let` binding that holds one. The shape's red, green and blue channels each
blend in sRGB at the eased progress, and every frame lands on whole 8-bit
channel values. `delay`, `loop`, `yoyo`, `easing`, `sequence` and `parallel`
apply exactly as they do to any other property. A `group` has no colour of
its own, so animating one is a compile error (`TYPE_ANIM_COLOR_TARGET`), as
is animating a `use` instance, which expands to a group. `handoff` stays
position-only.

```marey
scene {
  size: (400, 300)

  circle pulse {
    position: (200, 150)
    radius: 50
    color: red
    animate {
      property: color
      to: #00ff80
      duration: 1.5
      loop: true
      yoyo: true
    }
  }
}
```

### loop and yoyo

`loop: true` restarts the animation from the beginning every time it
completes, forever. `yoyo: true` reverses direction at the end instead of
restarting, playing back to the starting value and then finishing there —
combined with `loop: true`, that reversal repeats every time the animation
completes, producing a continuous there-and-back motion.

**`duration` is the length of one direction, not of a full cycle.** With
`yoyo: true`, one complete there-and-back cycle takes `2 × duration`. An
object that should breathe once every two seconds needs `duration: 1.0`, not
`duration: 2.0`.

```text
duration: 1.0 at 120 ticks/second, with yoyo and loop

tick     0 ......... 120 ......... 240 ......... 360
progress 0 --------→ 1  ---------→ 0  ---------→ 1
         |  out      |   back      |   out
         └── duration ┘
         └──────── one full cycle ─────────┘
```

**`yoyo: true` without `loop: true` is a there-and-back that runs once.** It
plays out to `to`, plays back, and finishes on the tick it arrives at its
starting value — exactly `2 × duration` after it began. The value it finishes
on is the value it started from, not `to`.

Finishing is what makes it a complete animation rather than a permanent one.
On that tick the object stops being animated: the renderer's idle check can
pass, so the ticker stops once nothing else is moving, and if the same object
also has a `physics` block, the hold that a position animation keeps on the
object's body is released — the body falls under gravity and takes collisions
from then on, from the position it started at.

Pairing the two gives the continuous form — a shape that breathes for as long
as the scene runs:

```marey
scene {
  size: (800, 600)

  circle pulse {
    position: (400, 300)
    radius: 40
    color: cyan
    animate {
      property: scale
      to: (1.4, 1.4)
      duration: 1.0
      easing: easeInOut
      loop: true
      yoyo: true
    }
  }
}
```

Inside a `sequence` or `parallel` block, `loop: true` and `yoyo: true` are
both compile errors (`TYPE_SEQ_LOOP`, `TYPE_SEQ_YOYO`). `loop: true` never
finishes at all, so it would stall the timeline. `yoyo: true` does finish, but
it would occupy the timeline for twice the `duration` written beside it, so a
reader could not see when the following step starts. Write the return leg as
its own step instead:

```marey
scene {
  size: (800, 600)

  rectangle nudge {
    position: (100, 300)
    size: (40, 40)
    color: magenta
    sequence {
      animate { property: position, to: (400, 300), duration: 1.0 }
      animate { property: position, to: (100, 300), duration: 1.0 }
    }
  }
}
```

### delay

`delay` holds an animation at its starting value for a number of seconds
before it begins. The object does not jump and does not creep: while the delay
is outstanding the animation's progress is exactly `0`, not a small positive
fraction of the frame the delay expires on.

**The delay is spent once, before the first iteration, and is never re-armed.**
A `loop: true` animation with `duration: 1.0` and `delay: 0.3` starts 0.3 s
late and then repeats every 1.0 s: its period stays `duration`. That is what
makes a fixed-period phase offset expressible — give every generated object the
same `duration` and a `delay` that varies with its ordinal, and they run as one
travelling wave whose period never changes. Varying `duration` instead changes
each object's *period*, so the objects drift apart rather than holding a phase
relationship.

`yoyo` is unaffected: the delay precedes the whole loop, not each half, so a
yoyo cycle still takes `2 × duration`. `handoff` is unaffected in kind — the
delay shifts *when* the animation completes, and so shifts when its momentum
is handed to physics.

Inside a `sequence`, a step's `delay` counts as part of that step's elapsed
time, so the sequence's total runtime includes it and the following step
starts that much later.

An object that also has `physics` keeps the animation's hold on its body for
the whole delay. A delayed position animation does not drop the object into
gravity for the length of the delay and then snatch it back to the animation's
starting value.

Delay, `origin` and a zero `scale` are the three pieces of a staggered reveal.
Every bar below shares one `duration`, so they share one period; only `delay`
differs, so what varies is phase. Each bar stands on the baseline because its
`origin` is bottom-centre, and starts at zero height because its declared
`scale` is `(1, 0)`:

```marey
let values = [3, 7, 2, 9, 5]
let unit   = 34
let step   = 800 / (length(values) + 1)

scene {
  size: (800, 600)
  background: #0a0e1a

  generate v, i in values {
    rectangle bar {
      position: (step * (i + 1), 500)
      size: (step - 30, v * unit)
      color: cyan
      origin: (0.5, 1)
      scale: (1, 0)
      animate {
        property: scale
        to: (1, 1)
        duration: 0.55
        delay: i * 0.14
        easing: easeOut
      }
    }
  }
}
```

### motion and the reduced-motion variant

`motion` marks what an animation is for: `essential` or `decorative`, written
as bare words, with `decorative` the default. An essential animation carries
something the scene needs to say, such as a bar filling to show a value; a
decorative one only adds movement. `motion` changes nothing in the scene as
written. It matters when a scene is compiled as its reduced-motion variant,
which `marey check`, `marey export` and `marey describe` take as `--motion
reduced` and the library as `motion: "reduced"`.

**The reduced variant keeps every timing and removes the travel.** Every
animation keeps its start, its end and its `duration`, so a `sequence` takes
the same time, a `parallel` waits for the same child, and a `handoff`
happens on the same tick. What changes is the path a decorative animation of
`position`, `rotation` or `scale` takes between its two values:

| The decorative animation | In the reduced variant |
|---|---|
| Neither `loop` nor `yoyo` | It holds its start value, which is its `from` when one is written, until it begins (so through any `delay`). It then shows its `to` from its first tick on, and holds it to the end of its `duration`. It is one cut, not movement. |
| `loop: true` or `yoyo: true` | It holds its start value for as long as it runs. Nothing moves. |

Everything else is unchanged:

- An `alpha` or `color` animation is not reduced, because a fade or a colour
  change is what reduced-motion guidance offers in place of movement.
- An `essential` animation is not reduced, whatever its property.
- `physics` is not reduced. A simulation's motion is usually its content, and
  freezing it would change what collides with what.

A `handoff` needs no rule of its own. It passes the speed an animation had in
its last ticks to the physics body, and a cut or a held animation is not moving
in its last ticks, so the body starts at rest. An animation only one tick long
is already a cut, so it hands off the same speed in both variants.

`cut` and `hold` are the names of the two curves the variant uses inside the
compiler. They are not easings a scene can write: `easing: cut` is the same
unknown-easing error as any other unknown name. An unknown `motion` word is
an error naming both, and `motion` in any block but `animate` is an unknown
property.

```marey
scene {
  size: (800, 400)
  background: #0a0e1a
  duration: 3

  circle drifter {
    position: (100, 120)
    radius: 24
    color: cyan
    animate { property: position, to: (700, 120), duration: 2 }
  }

  rectangle meter {
    position: (100, 300)
    size: (600, 20)
    origin: (0, 0.5)
    scale: (0, 1)
    color: orange
    animate { property: scale, to: (1, 1), duration: 2, motion: essential }
  }
}
```

Here the `drifter` is decorative, so in the reduced variant it sits at
`(100, 120)` and moves to `(700, 120)` on the first tick after it starts,
while the `meter` is essential and still fills over two seconds.

## Sequencing

`sequence` is a child block of a shape or `group`, like `animate`. Its steps
run strictly in order — each step starts only when the previous one finishes.
`sequence` must be placed inside a renderable object: never at the scene
root, and never inside another `sequence`. An object may hold at most one
`sequence` block; a second one on the same object is a compile error
(`TYPE_ONE_STORY`). Each step of a `sequence` must be `animate`, `physics`,
or `parallel` — any other block is a compile error.

On an object with no `animate` or `physics` block outside its `sequence`, the
sequence's first step starts one tick (1/120 s) after the scene starts, where a
lone `animate` starts with the scene, so a sequence whose steps add up exactly
to the scene's `duration` finishes one tick after the scene ends; a timeline
meant to finish with the scene must end at least one tick before it.

`parallel` must be placed directly inside a `sequence` — it cannot sit at the
scene root, directly inside a shape, or nested inside another `parallel`. A
`parallel` block holds `animate` and `physics` children only, and at most one
`physics` block: every `physics` block in a `parallel` would drive the same
body, and only the last one's settings would apply, so a second one is a
compile error (`TYPE_PARALLEL_ONE_PHYSICS`), reported on each block after the
first. Physics blocks in separate sequence steps are fine. All of a
`parallel`'s children start together, and the sequence advances past that
step only once every child has finished.

Both `sequence` and `parallel` must contain at least one child of a kind they
accept; an empty block, or one holding only disallowed children, is a compile
error.

A `physics` step inside a `sequence` must declare a numeric `duration`.
Omitting `duration` there is a compile error (`TYPE_SEQ_PHYSICS_DUR`), and
`duration: indefinitely` is also a compile error there (`TYPE_SEQ_PHYSICS_INDEFINITELY`),
because a simulation that never ends would prevent the timeline from ever
advancing past it. `loop: true` and `yoyo: true` are likewise compile errors
on any `animate` step inside a `sequence` or `parallel` (`TYPE_SEQ_LOOP`,
`TYPE_SEQ_YOYO`; see above) — a looping step never finishes at all, and a
yoyo step would run for twice its written `duration`, hiding when the next
step begins.

The reverse rule applies to an object's own top-level `physics` block: if it
sets `duration: indefinitely`, that object may not also have a `sequence`
block, because the sequence could never activate after a simulation that
never finishes. This is a compile error (`TYPE_INDEFINITELY_WITH_SEQ`).

```marey
scene {
  size: (800, 600)

  rectangle stepper {
    position: (130, 200)
    size: (34, 34)
    color: magenta
    sequence {
      animate {
        property: rotation
        to: 180
        duration: 0.9
        easing: easeInOut
      }
      parallel {
        animate { property: position, to: (350, 200), duration: 1.2, easing: easeInOut }
        animate { property: scale,    to: (1.6, 1.6), duration: 1.2, easing: easeOut }
      }
      physics {
        gravity: (0, 700)
        bounce: 0.45
        collideBounds: true
        duration: 4
      }
    }
  }
}
```

### handoff

`handoff: true` is a property of `animate` on `property: position`. Setting
it carries the animation's exit velocity into the physics simulation, so an
object that slides and then falls keeps its momentum and arcs, instead of
stopping dead and dropping straight down.

The body leaves at the velocity the animation had over its final tick: the
distance it moved in that tick, times the tick rate. The first tick of free
motion then covers the same distance as the last animated one, so the object
neither stalls nor lurches at the seam. The speed comes from the curve itself,
so it follows whatever easing you choose.

An easing that would arrive at rest would hand off no momentum, so with
`handoff: true` it is reshaped to arrive at half the average speed instead.
The average speed is the displacement from the starting value to `to`,
divided by `duration`. Only the arriving end changes: an `easeOut` still
starts fast and an `easeInOut` still starts from rest. Without `handoff` every
easing keeps its usual curve. `easing: spring` has no such reshaping and is
rejected with `handoff: true` (`TYPE_HANDOFF_SPRING`).

| Animation | Release speed, as a multiple of the average speed |
|---|---|
| `linear` | 1 |
| `easeIn` | 2 |
| `easeOut` | 0.5 |
| `easeInOut` | 0.5 |
| `linear`, yoyo | 1 |
| `easeIn`, yoyo | 0.5 |
| `easeOut`, yoyo | 2 |
| `easeInOut`, yoyo | 0.5 |

**With `yoyo: true` the exit direction reverses, and the curve is released
from its start.** A non-looping yoyo finishes at the end of its return leg,
travelling from `to` back toward its starting value, so it hands off along
that direction. Because the return leg runs the curve backward, the body
leaves at the start of the curve: a yoyo `easeIn` releases at half the average
speed and a yoyo `easeOut` at twice it, as the yoyo rows of the table show.
Its runtime is `2 × duration`, and that is the figure the duration rule below
compares against.

Seven rules govern `handoff: true`, each a compile error when broken:

- It is only valid on `property: position`; on any other property it is a
  compile error (`TYPE_HANDOFF_PROP`).
- It cannot coexist with `easing: spring`, which settles at rest and so has no
  momentum to hand over (`TYPE_HANDOFF_SPRING`).
- It cannot coexist with `loop: true` on the same `animate` block, since a
  looping animation never ends and so never hands off (`TYPE_HANDOFF_LOOP`).
- It requires a sibling `physics` block on the same object
  (`TYPE_HANDOFF_PHYSICS`).
- The object may not start more than one `physics` block, nor more than one
  `property: position` animation, concurrently with the handoff. The runtime
  pins the body once per concurrent runner, reason-counted, so with two of
  either kind it is not clear which one determines when the body freezes or
  releases it last — rejected as `TYPE_HANDOFF_SCHEDULE_AMBIGUOUS` rather than
  guessed at.
- That sibling `physics` block may not also declare `velocity` — the
  animation's exit velocity would overwrite it (`TYPE_HANDOFF_AMBIGUITY`).
- When that `physics` block runs alongside the animation rather than after it
  in a `sequence`, and gives a numeric `duration`, that duration must be
  strictly greater than the animation's runtime — otherwise the simulation is
  already over by the time the momentum arrives (`TYPE_HANDOFF_DURATION`).
  The runtime compared against is `2 × duration` for a `yoyo` animation.

```marey
scene {
  size: (800, 600)

  circle launcher {
    position: (130, 400)
    radius: 11
    color: yellow
    animate {
      property: position
      to: (350, 220)
      duration: 1.1
      easing: easeOut
      handoff: true
    }
    physics {
      gravity: (0, 900)
      airDrag: 0.006
      bounce: 0.55
      collideBounds: true
      duration: indefinitely
    }
  }
}
```

## Physics

**Every object that declares a `physics` block shares one simulated world with
every other such object, and they collide with each other.** They stack,
tumble, and settle against one another, not just against the scene edges.

**An object gets a collision body if, and only if, it declares a `physics`
block — either directly, or in any step of its `sequence`.** An object with
only `animate` blocks is not a collider: nothing rests on it, and things pass
through it.

The one thing that is solid without declaring `physics` is an object inside a
`group` that declares it. Such an object gets no body of its own; it becomes
part of the group's, and is therefore solid. See "Physics and groups" below.

**A collision body is created when the scene starts, not when the object's
physics step begins.** For an object whose `sequence` opens with `animate`
and reaches `physics` later, the body already exists during that opening
`animate` step, pinned — driven by the animation rather than by physics
forces, and unaffected by impacts. So an object sliding into place shoves
anything already in its path before its own physics step ever starts.

### The world

Every `physics` block runs in one world, and a `world` block written directly
inside `scene` sets what that world looks like. It may appear at most once, and
both of its properties are optional.

**`gravity: (x, y)` is the default gravity for every physics block.** A block's
gravity is its own `gravity` if it writes one, else the world's `gravity` if
there is one, else `(0, 980)`. The rule applies to physics blocks in
`sequence` and `parallel` steps as well, so one `world` line replaces a
`gravity` copied into every block, and a block that does write its own still
wins.

**`bounds: [edge, …]` lists the scene edges that carry a wall.** The edges are
`left`, `right`, `top` and `bottom`, in any order, each at most once. Leaving
`bounds` out puts a wall on all four. `bounds: []` is legal and means no walls
at all.

**The edge words are special only inside `bounds`.** Everywhere else they are
ordinary names, so `let top = 40` is legal and does not change what a `bounds`
list means.

An object's own `collideBounds: false` still means what it did: that object
ignores whatever walls exist. Collision between objects is not affected by
`bounds` in either direction.

**An object that leaves through an open edge is not lost at once.** It keeps
falling, and gravity can bring it back. Once it is 800 pixels beyond the scene
it is removed from the simulation and its visual is hidden, so a scene with
open edges still comes to rest.

```marey
scene {
  size: (800, 600)
  background: #0a0e1a

  world {
    gravity: (0, 600)
    bounds: [left, right, bottom]
  }

  circle ball {
    position: (400, 500)
    radius: 14
    color: cyan
    physics {
      velocity: (0, -900)
      bounce: 0.5
      duration: indefinitely
    }
  }
}
```

The ball above rises past the open top at 900 px/s, slows under the world's
gravity of 600, and lands back on the floor.

### Properties

`gravity: (x, y)` is an acceleration in **pixels per second squared**,
resolved per physics block: its own `gravity`, else the `world` block's
`gravity`, else `(0, 980)` (see "The world"). Positive `y` accelerates
downward, matching the scene's y-down coordinate system.

`velocity: (x, y)` is an initial speed in **pixels per second**, applied at
the moment the object's simulation starts — scene start for a top-level
`physics` block, or the moment a `sequence` reaches that `physics` step. It
defaults to `(0, 0)`.

`bounce` sets how much of a collision's energy is preserved, from `0.0` to
`1.0` inclusive; a value outside that range is a compile error. `0.0` means
no bounce — the object stops dead on impact. `1.0` preserves the collision's
energy. It defaults to `0.65`.

**When two objects with different `bounce` collide, the higher value governs
the collision.** Matter combines restitution with `max`, not an average — a
bouncy object makes every collision it takes part in bouncy, and a low
`bounce` on its partner cannot damp it.

**`airDrag` is inverted: `0.0` is a vacuum and `1.0` is maximum resistance.**
It ranges from `0.0` to `1.0` inclusive, defaulting to `0.0`. Useful values
are small — `0.006` to `0.02` covers most scenes, and the Monaco `physics`
snippet suggests `0.006` as its placeholder. Confetti at `0.02` drifts
down more like paper than stone.

`collideBounds` governs collision with the scene's edge walls only, and
defaults to `true`. Which edges carry a wall is set by `bounds` in the `world`
block (all four by default), so `collideBounds: true` against an edge that
`bounds` leaves out collides with nothing. It has no bearing on collision
between objects — that is always on and cannot be turned off. An object with
`collideBounds: false` that drifts far enough past a scene edge is not stopped
by anything; once it travels 800 pixels beyond the scene's bounds, it is
removed from the simulation entirely and its visual is hidden. The same
removal applies to any object that leaves through an open edge.

**`lockPosition: true` makes the body static for the whole scene.** Other
bodies collide with it; nothing physical moves it. It needs no `duration` and
cannot be given one, and besides `lockPosition` itself the only property the
block may carry is `bounce`: the others (`velocity`, `gravity`, `airDrag`,
`spin`, `lockRotation`, `collideBounds`, `duration`) describe motion a locked
body does not have, so writing one is a compile error rather than a silent
no-op (`TYPE_LOCK_IGNORED`). It defaults to `false`; writing `false`
explicitly is the same as leaving it out.

**An `animate` block still moves a locked object, and its body follows.** The
lock stops physics from moving the body, not you. A position animation that
loops therefore makes a moving paddle that shoves whatever sits in its path,
and the body is static again once the animation ends.

`lockPosition` belongs on an object's own top-level `physics` block, which
includes a physics `group`'s: a locked group is a fixed compound. It is a
compile error inside a `sequence` or `parallel` step (`TYPE_LOCK_IN_SEQUENCE`),
because a locked step never ends and the steps after it could never start; and
on an object that also has a `sequence` (`TYPE_LOCK_WITH_SEQUENCE`), for the
same reason. `handoff: true` toward a locked body is rejected too
(`TYPE_LOCK_HANDOFF`): physics never moves it, so there is nothing to carry the
momentum into.

```marey
scene {
  size: (800, 600)
  background: #0a0e1a

  rectangle ledge {
    position: (300, 400)
    size: (240, 16)
    rotation: -12
    color: white
    physics { lockPosition: true }
  }

  rectangle paddle {
    position: (560, 520)
    size: (120, 16)
    color: orange
    physics { lockPosition: true, bounce: 0.3 }
    animate {
      property: position
      to: (700, 520)
      duration: 1.5
      easing: easeInOut
      loop: true
      yoyo: true
    }
  }

  circle ball {
    position: (320, 100)
    radius: 14
    color: cyan
    physics { bounce: 0.4, duration: indefinitely }
  }
}
```

**`lockRotation: true` stops contacts from rotating the body.** The body still
moves under gravity and collisions, but every impact goes into its linear
motion only, so a crate that is struck off-centre slides instead of tumbling.
It is not a hold on the angle: an `animate` block on `rotation` still turns the
object. It defaults to `false` and is allowed wherever `physics` is.

**`spin` is an initial angular velocity in degrees per second.** Like
`velocity`, it is applied at the moment the object's simulation starts — scene
start for a top-level `physics` block, or the moment a `sequence` reaches that
`physics` step. Positive spin is clockwise on screen, the same direction as a
positive `rotation`. It defaults to `0`, and `airDrag` damps it as it damps
`velocity`. A spun body that lands and settles falls asleep like any other, so the
scene still comes to rest. `spin` together with `lockRotation: true` in one
block is a compile error (`TYPE_SPIN_LOCKED`), since the lock would discard it. `handoff` carries linear momentum only: it
never sets or replaces `spin`.

```marey
scene {
  size: (800, 600)
  background: #0a0e1a

  rectangle tile {
    position: (300, -40)
    size: (50, 50)
    color: magenta
    physics { spin: 180, bounce: 0.3, duration: indefinitely }
  }

  rectangle crate {
    position: (480, -40)
    size: (50, 50)
    color: yellow
    physics { lockRotation: true, bounce: 0.3, duration: indefinitely }
  }
}
```

Both bodies are the same shape. The tile starts turning at 180 degrees per
second; the crate does not turn at all, however it is struck.

The collision shape a body gets depends on the object's kind: `circle` gets a
circle at its declared radius; `rectangle` gets a rectangle at its declared
size; `text` gets a rectangle sized to the rendered text's bounding box.
**`polygon` gets the convex hull of its points, not its exact outline** — a
concave polygon collides as its hull, even though it is drawn with its true,
concave shape.

**`line` cannot have `physics`, directly, in a `sequence` step, or as part of
a physics `group`.** A `line` has zero thickness as geometry — its drawn
`thickness` is a stroke width, not a collidable body — so it produces no
collision shape to give it. Declaring `physics` on a `line` (including
inside its own `sequence`, or a `parallel` step within one), or placing a
`line` inside a `group` that declares `physics`, is a compile error
(`TYPE_LINE_PHYSICS`).

**A `group` with a `physics` block is welded into a single body made of one
shape per object inside it**, each at its own offset and angle within the
group. A multi-part logo therefore tumbles as one rigid object rather than
colliding as a single rectangle around everything. Because the parts are
separate, a concave arrangement collides concavely: a ball dropped into the
notch of an L-shaped group falls into the notch rather than resting on top of
it.

**The group's own origin is the point the body is placed at** — the same point
`position` sets and the same point `rotation` turns about. That holds even
when the group's contents sit entirely to one side of it, so a group whose
children are all offset still rotates about its declared origin rather than
about the middle of its contents.

**A shape's body is placed at its bounding-box centre, not at its `origin`.**
Matter simulates a body about its centre of mass, so an object whose `origin`
moves the pivot away from the centre has that difference reconciled at the
seam: the body is created at the centre, and whatever the simulation reports
is carried back to the origin point before the object is drawn. A bar declared
on a baseline with `origin: (0.5, 1)` therefore collides as the bar you can
see, not as a box straddling the baseline.

**Bodies that start overlapping — for instance, two objects placed at the
same `position` — are separated within a single tick.** The engine pushes
them apart along the contact axis as soon as the simulation starts; the
correction is a direct position change, not an added velocity, so it does
not launch either object. Once separated, both proceed under gravity and
collision as normal.

### Physics and groups

`physics` may be declared on a `group`, or on an object inside a group, but
not both — and not inside a group that moves.

- A `physics` block on an object whose enclosing `group` also declares
  `physics` is a compile error (`TYPE_PHYSICS_IN_PHYSICS_GROUP`). The group's
  children are already welded into its body; they cannot also simulate
  separately.
- A `physics` block on an object inside a group that has an `animate` or
  `sequence` block is a compile error (`TYPE_PHYSICS_IN_ANIMATED_GROUP`). The
  object's position in the scene would depend on where its moving parent
  happens to be, which cannot be resolved to a fixed simulation coordinate.

Inside a **static** group — one with no `animate`, `sequence` or `physics` of
its own — `physics` on a child works normally, and the child's position is
interpreted relative to the group as everywhere else. This includes the group
that a `use` expansion wraps around a template, so a template may carry a
`physics` block:

```marey
template Ball(tone) {
  circle b {
    position: (0, 0)
    radius: 12
    color: tone
    physics {
      gravity: (0, 900)
      bounce: 0.5
      collideBounds: true
      duration: indefinitely
    }
  }
}

scene {
  size: (800, 600)
  background: #0a0e1a

  generate i in 0 to 4 {
    use Ball(cyan) ball { position: (160 + i * 120, 80) }
  }
}
```

**An `animate` block on an object inside a physics group moves only the
drawing, not the collision shape.** The welded body is built once from where
the group's contents sit at the start, so an element that pulses or spins
inside a tumbling logo keeps its original part in the body. This is intended —
it allows a logo to tumble as one rigid object while something inside it
animates — but it means a large animation inside a physics group will drift
visibly away from what the object actually collides with.

```marey
scene {
  size: (800, 600)
  background: #0a0e1a

  group logo {
    position: (400, 120)
    rotation: 15

    rectangle stem  { position: (0, 0),    size: (24, 120), color: cyan }
    rectangle armTop{ position: (34, -40), size: (48, 24),  color: magenta }
    rectangle armMid{ position: (28, 10),  size: (36, 24),  color: magenta }

    physics {
      gravity: (0, 900)
      bounce: 0.35
      collideBounds: true
      duration: indefinitely
    }
  }
}
```

### When duration expires

`duration` is a number of seconds, or the keyword `indefinitely`.

**When a numeric `duration` expires, the object freezes exactly where it is
and stays collidable.** It does not reset to a starting position, drift, or
disappear. Freezing happens wherever the object is at that instant, including
mid-air or mid-collision. A frozen object becomes scenery: later objects can
land on it, stack on it, and bounce off it, exactly as they would off any
other static body.

**Frozen and asleep look identical and behave oppositely.** An object at rest
under a numeric `duration` that has expired is frozen: immovable, and
unaffected by anything that collides with it afterward. An object at rest
under `duration: indefinitely` is merely asleep — dormant to save work, but it
still collides, and a collision wakes it and sets it moving again. Nothing in
a single rendered frame distinguishes the two.

Freezing is reversible. If the same object later starts a new `animate` or
`physics` step — for instance, the next step of its `sequence` — the freeze
lifts and the object rejoins the simulation.

### Animation and physics together

While an `animate` block drives `position`, physics does not move the
object — but the object remains solid, so it can still knock other things
over as it moves along the animated path.

While an `animate` block drives `rotation`, physics does not spin the
object, though the object still moves under gravity and collisions; only its
angle is held to the animation.

`animate scale` resizes the object's collision shape to match its visual size
as the animation progresses. With a non-centre `origin` it also **moves** the
collision shape: PixiJS scales an object about its pivot while Matter scales a
body about the body's own centre, so as a bottom-anchored bar grows upward its
body's centre is moved up to match. Without that the drawing and the collider
would drift apart during exactly the grow-from-a-baseline idiom `origin`
exists for.

When an animation finishes, the object returns to full physics control on
whichever property the animation was driving.

```marey
scene {
  size: (800, 600)
  background: #0a0e1a

  generate i in 0 to 3 {
    rectangle box {
      position: (400, 100 + i * 60)
      size: (60, 60)
      color: cyan
      physics {
        gravity: (0, 900)
        bounce: 0.2
        collideBounds: true
        duration: indefinitely
      }
    }
  }
}
```

```marey
scene {
  size: (800, 600)

  circle faller {
    position: (400, 100)
    radius: 20
    color: orange
    physics {
      gravity: (0, 900)
      collideBounds: true
      duration: 2
    }
  }
}
```

## Reuse

`let`, `generate`, `template` and `use` are the language's metaprogramming
layer. All four are resolved by the parser, before type checking runs — by
the time an error is reported, `let` names have been substituted and
`generate`/`use` have been expanded into plain objects.

### `let`

`let name = value` binds `name` to a single value in the current scope. The
right-hand side accepts any value kind the parser produces: number, color,
string, point, list, boolean, easing, or `fit`.

A binding is immutable: redefining the same name in the same scope is a
compile error ("already defined in this immediate scope"). Shadowing an
outer binding from an inner scope is allowed — `generate` bodies, object and
group bodies, and template expansions each open a new scope. A name is
visible only in the scope that defined it and scopes nested inside it; a
name defined inside a `generate` block does not exist outside it.

`let` may appear before the `scene` block, inside the `scene` body, and
inside any object, group, `generate`, `animate`, `physics`, or template
body. It may not appear directly inside a `sequence` block, which accepts
only `animate`, `physics`, and `parallel`.

Names follow the same rule as object names: they must start with a letter
and contain only letters, digits, and underscores.

**A named colour cannot be a `let` name.** `red`, `green`, `blue`, `white`,
`black`, `yellow`, `cyan`, `magenta`, and `orange` lex as their own token
type, not as identifiers, so `let cyan = #00ffff` is a parse error before it
ever reaches scope checking — the parser is looking for a variable name and
finds a colour literal instead.

### Expressions

Every value position takes an *expression*, not only a literal — the one
exception is `animate`'s `property`, which names a property rather than
computing a value. An operand may be a number or other literal, a `let`-bound
name, or another expression.

**Expressions are evaluated once, while the file is parsed, down to a single
value.** By the time the type checker runs there are no operators left, only
the value each expression produced. A `let`-bound data list consumed by
`generate` or by indexing is erased at parse time; the only lists that reach
the rendered scene are the point lists `polygon` and `line` declare.

**Numbers.** `+`, `-`, `*`, `/`, and `%` take two numbers; unary `-` negates
one. Parentheses group and may nest. Division by zero and modulo by zero are
both compile errors, not `Infinity` or `NaN`. There is no exponent operator.
A name bound to a non-number value used as an arithmetic operand is a compile
error naming the kind it actually holds.

**Lists.** `[a, b, c]` is a list, its elements may be any values, and lists
may nest — `[[1, 2], [3, 4]]`. `A to B` is a range: the list of whole numbers
from `A` to `B` with both ends included, so `0 to 4` is `[0, 1, 2, 3, 4]`.
Range bounds must be whole numbers, and a descending range such as `5 to 1`
is the empty list rather than an error — iterating it emits nothing, which is
the honest reading of "inclusive from 5 to 1". `length(l)` is a list's
element count. `l[i]` is its element at the 0-based index `i`, and indexing
chains: `grid[r][c]`. The index must be a whole number from `0` to
`length(l) - 1`; **there is no negative indexing and no wrap-around**, and an
out-of-range index is a compile error stating both the index and the length.

**There is one list kind.** The point list a `polygon` or `line` takes is an
ordinary list whose elements happen to be points, so `tri[0]` and
`length(tri)` work on it. "Every element must be a point" is not a rule about
lists; it is a requirement `points` declares, reported against the offending
element.

**Comparison and booleans.** `==` and `!=` compare two values of the same
kind; `<`, `>`, `<=`, and `>=` take two numbers. `and`, `or`, and `not` take
booleans. **There is no truthiness** — `1 and true` is a compile error, not a
shorthand. Comparing two *different* kinds is also a compile error rather
than `false`, so a mismatch is something you read at compile time instead of
something that renders wrong. Equality is defined over numbers, strings,
booleans, and colours only; points and lists cannot be compared. A named
colour compares as the hex it stands for, so `red == #ff0000` is true.

Neither the comparisons nor `to` chain. `a < b < c` and `a to b to c` are
compile errors naming the chain, rather than silently regrouping into
something that then fails for a different reason.

**The conditional.** `if C then A else B` is a value, not a statement. `C`
must be a boolean, and **`A` and `B` must be the same kind** — both branches
are evaluated and kind-checked whichever one the condition selects, so a
value's kind never depends on data. It is the loosest construct in the
grammar, so `if c then 1 else 2 + 3` reads as `if c then 1 else (2 + 3)`.
`else if` chains, each `else` belonging to the nearest unclosed `if`.

**Trigonometry.** `sin(d)` and `cos(d)` take a number of **degrees** — the
same unit as `rotation`, the only other angle in the language — and return a
number. They are exact at multiples of 90: `sin(180)` is `0`, not the
`1.2e-16` a plain conversion to radians would give, so a radial layout does
not carry float noise a fraction of a pixel wide. There is no π constant; see
"Where expressions stop" below for why.

`sin`, `cos`, and `length` are operators that happen to be spelled like
calls. There is no call syntax over names you choose.

Precedence, loosest to tightest:

1. `if … then … else …`
2. `or`
3. `and`
4. `not`
5. `==` `!=` `<` `>` `<=` `>=` — non-associative
6. `to` — non-associative
7. `+` `-`
8. `*` `/` `%`
9. unary `-`
10. `[…]` indexing
11. a number, a list literal, a name, `(…)`, `sin(…)`, `cos(…)`, `length(…)`

`to` sitting between the comparisons and `+`/`-` is what makes
`0 to count - 1` read as `0 to (count - 1)`, the form every range over a
computed length takes. `not` sitting looser than the comparisons is what
makes `not a == b` read as `not (a == b)`, the only useful reading, while
`not a and b` still reads as `(not a) and b`.

**The right-hand side of a `let` is a full value expression, not only a
literal.** It may use any of the above, and it may reference an earlier `let`
in scope:

```marey
let radii = [12, 18, 12, 24]
let count = length(radii)
let ring  = 180

scene {
  size: (800, 600)
  background: #0a0e1a

  generate i in 0 to count - 1 {
    let angle = i * 360 / count
    let major = i % 2 == 0
    circle dot {
      position: (400 + ring * cos(angle), 300 + ring * sin(angle))
      radius: radii[i]
      color: if major then orange else cyan
    }
  }
}
```

### `generate`

`generate value [, index] in list { ... }` repeats its body once for every
literal element in `list`. A range such as `0 to 4` is a list of integers,
inclusive of both ends, so `generate i in 0 to 4` runs five times for `i` =
0, 1, 2, 3, 4. The optional `index` is the element's 0-based ordinal. Lists
may contain up to 10,000 elements; a file-wide counter shared by every object,
`use` expansion, and `generate` iteration is capped at 15,000; see "Limits
the compiler enforces" below for the exact mechanics.

The iterable's cardinality must be determined by literal source structure,
without evaluating an `if`. This restriction follows conditional provenance
through aliases, indexing, `length`, arithmetic, unary and function folds, and
range construction, so each of those routes is rejected when it can change how
many objects `generate` emits. A conditional may still choose element values
inside a fixed literal list: `generate v in [if flag then 1 else 2, 3]` always
emits two objects, so its shape remains literal.

Every object created inside the loop has its declared name suffixed with
the 0-based ordinal: a `rectangle tick` inside `generate k in 0 to 9` produces
`tick_0` through `tick_9`. **The suffix is the element's position in the list,
never the element's value** — `generate v in [4, 9]` produces `bar_0` and
`bar_1`, not `bar_4` and `bar_9`. `generate` blocks may nest. Each level of
nesting appends its own suffix, innermost first: a `dot` in an inner loop
nested inside an outer one is named `dot_<inner ordinal>_<outer ordinal>`.

`generate` is allowed at the top level of the scene, inside a `group`, and
inside a `template` body. It is not allowed inside a shape (`circle`,
`rectangle`, `polygon`, `line`, `text`) — those cannot contain child objects
or blocks of any kind. Nor is it allowed in a `use` instance's own `{ }`
block, which takes properties for the expansion's wrapper group and nothing
else.

### A data-driven example

A chart is one literal list, one loop, and a conditional. The data decides
every bar's height and colour; the source decides that there are exactly as
many bars as there are numbers written down.

```marey
let values   = [3, 7, 2, 9, 5, 8, 4]
let scale    = 30
let baseline = 500
let step     = 700 / length(values)
let peak     = 8

scene {
  size: (800, 600)
  background: #0a0e1a

  generate v, i in values {
    rectangle bar {
      position: (70 + i * step, baseline - (v * scale) / 2)
      size: (step - 30, v * scale)
      color: if v >= peak then orange else cyan
    }
  }
}
```

`v` is the element and `i` is its ordinal, so `v` sets each bar's height while
`i` places it. The bars are named `bar_0` through `bar_6`. Adding an eighth
bar means adding one number to `values`: the loop, the spacing (`step` is
computed from `length(values)`), and the highlight rule all follow from the
list.

### `template` and `use`

`template Name(params) { ... }` declares a parametric macro. Templates are
declared only before the `scene` block; the keyword is rejected anywhere
else, including inside the scene body.

`use Name(args) instanceName { ... }` expands the template's body with each
parameter bound to the corresponding argument, positionally, by name. An
argument may be **any** value kind the parser produces, including a keyword
— an easing curve can be passed as a template argument, as in
`use Racer(easeInOut) rowInOut { ... }` for a `template Racer(curve)` that
writes `easing: curve`. The number of
arguments must match the number of declared parameters exactly.

The instance name must be unique among its siblings and follows the same
naming rule as a binding. The expansion is wrapped as a `group` object named after
the instance; the `{ ... }` block after the instance name sets group-level
properties on that wrapper — `position`, `rotation`, `scale`, `alpha`, `layer` —
exactly as it would on any other `group`.

Recursive templates are rejected: expanding a template that is already being
expanded, either directly or through a cycle of other templates, is a
compile error.

```marey
let ink      = #e2e8f0
let gap      = 120
let beat     = 1.5
let apex     = -30
let halfBase = gap / 5

template Badge(tone) {
  circle disc {
    position: (0, 0)
    radius: 18
    color: tone
  }
  rectangle pip {
    position: (0, -18)
    size: (10, 10)
    color: ink
  }
}

scene {
  size: (800, 600)
  background: #0a0e1a

  generate i in 0 to 4 {
    use Badge(cyan) badge { position: (100 + i * gap, 200) }
  }

  polygon marker {
    position: (400, 480)
    points: [(0, apex), (halfBase, -apex / 2), (-halfBase, -apex / 2)]
    color: white
  }

  circle mover {
    position: (100, 400)
    radius: 14
    color: magenta
    animate {
      property: position
      to: (700, 400)
      duration: beat
      easing: easeInOut
    }
  }
}
```

`marker`'s `points` show a point list built entirely from `let` names and
arithmetic (`halfBase` is itself `gap / 5`) — the same rule as any other
numeric value, stated under "Shapes" above.

### Where expressions stop

The expression layer described above covers lists and ranges, indexing and
`length`, arithmetic including `%`, the six comparisons, `and`/`or`/`not`, a
conditional value expression, and degree-based `sin`/`cos`. What it does
*not* cover is a design position, not a gap waiting to be filled, and one
rule draws the boundary:

**Data determines *values*. The source's literal structure determines
*shape*.**

Reading the source alone, without evaluating a single predicate, tells you
how many objects a program emits and what they are named. Data freely decides
a bar's height, a tick's thickness, or a dot's colour; no predicate ever
decides whether an object exists. A list's *length* deciding an object count
is not an exception — the list is written down in the source, and
`generate v, i in values` emits exactly one object per element, named `bar_0`
through `bar_6`, a map you can read without running anything.

What follows from that rule:

**A conditional is a value, never a guard.** `thickness: if major then 3
else 2` is the whole of what `if` does. There is no `if c { circle x { } }`
construct, no filter clause on `generate`, and no `while`, `break`, or
`continue`. For the same reason `generate` refuses to iterate a list whose
*length* came from an `if` (`PARSE_GENERATE_CONDITIONAL_COLLECTION`), while a
conditional choosing element *values* inside a fixed literal list is fine.

**There is no user-definable abstraction.** `sin`, `cos`, and `length` are
operators that happen to be spelled like calls. There is no call syntax over
names you choose, no first-class function value, and no way to define an
operator — writing `f(2)` for a `let`-bound `f` is a parse error, not a call.
`template` and `use` remain the only abstraction, and remain macro expansion
with cycle detection.

**Nothing mutates.** A binding cannot be redefined in its own scope, there is
no assignment statement, and a list element cannot be assigned to. There are
no maps and no I/O. Because every expression is folded to a literal at parse
time there is nothing to short-circuit either: `false and (1 / 0 > 1)` is
still a division-by-zero error, exactly as it would be outside the `and`.

**There is no π constant.** `sin` and `cos` take degrees, matching
`rotation` — the only other angle in the language — and a π constant beside
degree-based trig is a trap: `sin(pi)` would be `0.0548`, not `0`. Writing
`pi` is an undefined-variable error. One angle unit throughout is a stronger
guarantee that angle units are explicit than a constant that contradicts
them.

**Strings compare and nothing else.** `"a" + "b"` is a compile error;
equality is the only string operation.

**Colours do no arithmetic.** A colour is not a number, so it cannot be an
arithmetic operand: `red + blue` is a compile error naming the kind it found,
under the same rule that rejects any other non-number operand.

There is also no `sqrt`, `atan2`, `pow`, `abs`, `min`, `max`, `floor`, or
`round`. None is needed by the scenes this layer was built for, and adding
operators nothing demands is how a small language stops being small.

### Values from outside

A scene's source can be given new values for some of its `let`s without being
edited. This is how one source makes several variants, such as a title in
several languages: the source stays the one place that says what the scene is,
and the values come from outside it. The compiler takes them as an option of
the same name, `values`, an object of names to strings. `marey check`,
`marey export` and `marey describe` build it from two flags, each repeatable
and combined with the other:

- `--set NAME=VALUE` gives one value. The name is everything before the first
  `=`, so a value may itself contain `=`.
- `--values FILE.json` reads a file holding one JSON object whose every value
  is a string.

The flags are applied in the order written, and a later one replaces an
earlier one for the same name, whichever flag it is. A colour is written as a
hex colour (`"#ff8800"`) or one of the nine colour names (`"orange"`).

**What can be set.** A top-level `let`, one declared before `scene`, whose
initializer is a single string, a single hex colour or a single named colour.
That follows the rule in "Where expressions stop". A string or a colour can
only be compared for equality, so no value of either kind can change how many
objects a scene has or what they are named. A number could (`generate i in 0
to n`), so numbers, booleans, points and lists cannot be set.

**What happens to the value.** It replaces the `let`'s initializer before
anything evaluates it, so every later use sees the new value: a `let` derived
from it (`let b = a`), a conditional that compares it (`if a == "fr" then ...`)
and an object property all follow. A derived `let` cannot itself be set. A
template parameter, or a `let` inside the scene, that has the same name as the
top-level one shadows it in its own scope, as it always does. Without values,
the declared ones are used, so a scene with settable `let`s compiles and
previews as written. A string value is held to the same limits as a string
written in the source, 500 characters for `content`.

```marey
let title  = "Fresh bread each day"
let accent = orange
let note   = title  // follows `title`, but cannot be set itself

scene {
  size: (960, 540)
  background: #2b1b14

  text headline {
    position: (480, 270)
    content: note
    fontSize: 48
    maxWidth: 620
    color: accent
  }
}
```

Compiled with `title` set to `"Jeden Morgen frisches Brot"` and `accent` set to
`"#ff8800"`, this scene's headline reads the German title in that colour,
shrunk to fit its `maxWidth`. Misusing a value is a compile error in its own
phase, `VALUE`:

| Code | When |
|---|---|
| `VALUE_UNKNOWN` | No top-level `let` has that name. The message lists the names that can be set. It has no source position. |
| `VALUE_NOT_SETTABLE` | The `let` exists but is not a single string or colour: a number, boolean, point or list, or a value derived from another `let`. It is reported at the `let`. |
| `VALUE_KIND` | A colour `let` was given something that is neither a hex colour nor a named one. A string `let` accepts any value, so it never gets this. It is reported at the `let`. |
| `VALUE_FILE` | `marey` could not use a `--values` file: it cannot be read, is not JSON, or is not one object of strings. It comes from the command line, before anything compiles. |

The playground and the embeddable player do not take values: they compile a
scene as written.

## The text description

`marey describe FILE` prints a plain-English description of the compiled
scene, and the package's `describe(source, options)` returns the same text
(`{ text }`) or the compile errors (`{ errors }`). It takes the same values
and motion options as a compile. The description is generated from the
compiled scene and says what the source states, never what a scene means. It
is the text the player offers a screen reader.

It has these parts, in this order:

1. A sentence for the scene: its size, background colour and length, or that
   it plays until it comes to rest.
2. A sentence for each top-level object, in source order: its kind, name and
   colour, and a `text`'s content in quotes. A colour equal to one of the nine
   named colours is given by name and any other as hex. A `text` inside a
   group has a sentence of its own, named by its path (`card.title`), after
   the sentence of the top-level object that holds it, so every text's words
   are said once.
3. A sentence for each animation, in the order the animations start, with
   one verb for each property: moves, turns, scales, fades or changes
   colour; the start, the duration and whether it loops. In the reduced
   variant a cut animation reads as what is seen ("appears at (180, 44) at
   0 s") and a held one as not moving.
4. A sentence for each physics block: falls under gravity, is fixed in
   place, or is set moving.

Objects that `generate` made are described as a run. Two or more siblings of
one kind whose names are one stem and indices (`bar_0`, `dot_3_7`) are
described in one sentence, and so are their animations and physics blocks, so
a scene of a thousand generated objects is not a thousand lines. A run of
texts still says every member's words, in index order, or once when they are
all the same. What the members share is stated once; times and durations
that differ are a range, and positions, colours and scales that differ are
`their own`. A member whose animation differs in kind is described apart
from the rest.

## Limits the compiler enforces

A short list of hard walls. Crossing any of these is a compile error, not a
runtime warning or a silent clamp.

- `duration` (on `animate` or `physics`) must be strictly greater than 0;
  `delay` must be 0 or greater; `radius`, `thickness`, `fontSize`, and a
  `text`'s `maxWidth` must be greater than 0; `size`'s width and height must each be greater than 0;
  `alpha`, `airDrag`, and a `physics` block's `bounce` must fall between `0.0`
  and `1.0` inclusive, while an `animate` block's `bounce` must fall between
  `0.0` and `0.9`; no `scale` component may be negative; and `polygon`
  requires at least 3 points, `line` at least 2, with no shape's point list
  exceeding 10,000 points. Each of these is declared once, per property, as
  a `constraint` on that property's entry in `languageContract.ts`, and
  enforced by one generic function, `validateLocalConstraint`
  (`typeChecker/validator.ts:203-334`), rather than by a separate hand-written
  check for each property.
- **The one rule that cannot be a per-property constraint** is the zero-`scale`
  ban, `[TYPE_ZERO_SCALE_PHYSICS]`, because whether a zero component is legal
  depends on where the object sits in the scene tree rather than on the value
  alone — see the three clauses under "Scene model" above. It is checked
  against the object's ancestors and descendants, on a declared `scale` and on
  an `animate` block's `to` alike.
- `text` content is capped at 500 characters (the same generic constraint
  mechanism, `[TYPE_TEXT_TOO_LONG]`, `typeChecker/validator.ts:275`), and a
  scene may contain at most 500 `text` objects in total
  (`typeChecker/validator.ts:338`, `363-372`).
- A scene's physics cost is capped at 500 bodies and 2,000 collision parts
  (`MAX_PHYSICS_BODIES`, `MAX_PHYSICS_PARTS` in
  `typeChecker/physicsCost.ts:3-4`). A "body" is any object or group that
  declares `physics`, directly or through a `sequence`; a "part" is each
  collision primitive that body is built from — one for a single shape, one
  per welded child for a compound `group`. Crossing either ceiling is
  `[TYPE_PHYSICS_BODY_LIMIT]` or `[TYPE_PHYSICS_PART_LIMIT]`
  (`typeChecker/validator.ts:786-805`).
- Type checking stops reporting once 50 errors have accumulated
  (`typeChecker/validator.ts:347`). Parsing enforces the same 50-error ceiling
  but aborts outright on reaching it rather than continuing
  (`parser/state.ts:112-114`), so a badly malformed file can report fewer than
  50 errors in total.
- A literal list or range cannot exceed 10,000 elements (`MAX_LIST_LENGTH`,
  `parser/parseExpr.ts:71`), so a `generate` iteration has the same ceiling.
- A file-wide counter shared by every parsed object, every `use` expansion,
  and every `generate` iteration is capped at 15,000
  (`parser/parseObject.ts:148-150`, `parser/parseUse.ts:13-14`,
  `parser/parseGenerate.ts:114-116`). Exceeding it aborts compilation — even a
  file with few real objects can hit the ceiling if it has enough loop
  iterations, since each iteration consumes one unit of the budget before its
  body is parsed.
- Nesting inside a single value is bounded three ways at once
  (`MAX_EXPR_DEPTH`, `MAX_STRUCTURAL_DEPTH`, `MAX_TOTAL_DEPTH` in
  `parser/parseExpr.ts:43-45`, all checked by `checkNesting` at
  `parser/parseExpr.ts:209-219`): one expression's own operator and
  parenthesis nesting is limited to 50 levels, points and lists may nest 50
  deep inside one another, and the stack depth of the two combined is capped
  at 400. A point *coordinate* restarts the expression budget while charging
  the structural one; a list entry and a parenthesised sub-expression do not.
- Division by zero and modulo by zero are compile errors, not `Infinity` or
  `NaN` (`parser/parseExpr.ts:472-482`).

## Not covered here

This document deliberately has no exhaustive per-property type table. The
table is generated directly from the compiler's single property contract,
`LANGUAGE_CONTRACT` in `src/compiler/languageContract.ts` — the type checker,
the Monaco hovers, and the completions all read their property kinds, required
lists, defaults, and constraints from it, so it cannot drift out of sync with
the source the way hand-written prose can. It is published at
<https://marey.pages.dev/reference/properties/>.

For the design rationale behind these decisions, see
`docs/specs/`. The authoritative future sequence is
`docs/specs/2026-09-09-marey-engineering-roadmap-design.md`.
