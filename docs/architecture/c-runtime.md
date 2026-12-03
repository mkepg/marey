# The C runtime

`runtime/c/` is a second implementation of Marey's timeline, in C99, and
`marey export --format c` (`src/compiler/export/cHeader.ts`) writes the scene
it plays. Its claim is that it produces the same per-frame object state as the
reference runtime in `src/compiler/renderer/`, bit for bit, on every tracked
scene, and the export's `frames` hash is how that is checked. Design:
`docs/specs/2026-12-03-marey-phase-10d-portable-c-runtime-design.md`; plan:
`docs/plans/2026-12-03-phase-10d-portable-c-runtime.md`. The user's view is
the site guide, `site/content/guides/c-runtime.md`.

## A port, not a bake, except physics

Writing every object's per-frame state into a table would match by
construction and prove nothing about the semantics; it would also grow with
objects times frames, the one budget a small device does not have. So the
timeline is ported: easings (the spring included), `from` held through
`delay`, `loop`, `yoyo`, sequences, `parallel` steps and colour are evaluated
in C, from the IR's own numbers.

Physics is the exception. Matter.js calls `Math.sin` and `Math.cos`, which
engines approximate differently, so no port of it could match the reference
bit for bit, and it is the project's largest dependency. An object the
physics world moves (a `physics` block on itself or in any of its sequence
steps, the rule `physicsSync.ts`'s `hasPhysicsAnywhere` applies; a test holds
the two to each other) is written as a **track**: its snapshot at every frame
of the export, sampled by the reference runtime in the same Chromium that
computes the export's hash. It is replayed whole, including any steps before
its physics and any `handoff`, so the runtime never hands a running timeline
over to a track mid-scene. Its descendants are not tracks: a body moves only
its own container, so they are evaluated in its local frame.

Consequences, all deliberate:

- A scene without tracks plays at any rate that divides 120 and for any
  length, from one header. A scene with tracks plays only at the rate and
  frame count it was exported with; `marey_init` returns `MAREY_ERR_PLAN`
  for anything else rather than play wrong frames.
- Tracks exist only at frame ticks. Between two frame ticks a replayed object
  holds its last row. Only frame-tick snapshots are compared.
- The header grows with tracks times frames: the Hourglass is 8.4 MB at
  30 fps for 12 s, the Lighthouse (no physics) 212 kB.
- `marey_play` prints `evaluated` and `replayed` per scene, and `check:c`
  reports both, so a match that is a copy is never read as a computation.

## The TypeScript is the specification

Every C function names the TypeScript function it ports (`easing.ts`,
`detMath.ts`, `timeline.ts`, `color.ts`, the timeline parts of
`sceneRuntime.ts`, the initial layout in `builder.ts`), and every expression is
written in the TypeScript's order, so each `+`, `-`, `*` and `/` rounds where
the TypeScript's does. Where they disagree, the C is wrong. The places where a
literal reading matters most:

- **`Math.round`.** JavaScript rounds a tie toward positive infinity; C's
  `round` rounds it away from zero. `marey_js_round` reproduces JavaScript's,
  and colour interpolation uses it, so a channel landing on exactly .5 rounds
  the same way.
- **`-0`.** A `yoyo` can return a rotation to `-0`. `JSON.stringify(-0)` is
  `"0"`, and `marey_fmt_double` writes the same, so the hash agrees.
- **Completion.** An animation snaps to its exact end value on the tick it
  completes, as `sceneRuntime.ts` does; the C does too, rather than trusting
  the easing to land there.
- **Tick counts are doubles,** as they are in the TypeScript, not integers.
- **What is left out** is listed at the top of `marey.c` with the reason it
  changes no evaluated object: everything that talks to the physics world
  (an evaluated object has no body, so each of those calls returns at once
  for it), and `paint(alpha)`, which the frame sampler never reaches.

## The core and the desktop

| Unit | Role | Ships to a device |
|---|---|---|
| `marey.h`, `marey.c` | The scene data types, and the player: `marey_init`, `marey_tick`, `marey_snapshot`, `marey_draw` | yes |
| `marey_math.h`, `marey_math.c` | `detMath.ts` and `easing.ts`: `marey_sin_deg`, `marey_cos_deg`, `marey_det_exp`, the easings, `marey_js_round` | yes |
| `marey_hash.h`, `marey_hash.c` | ECMAScript `Number::toString` and `hashFrames` | no: verification |
| `marey_raster.h`, `marey_raster.c` | The reference rasteriser: the draw list into RGBA, 4x MSAA as the export's render texture | no |
| `marey_earcut.h`, `marey_earcut.c` | A port of earcut 3.0.2, so polygons are filled with PixiJS's triangles | no |
| `marey_png.h`, `marey_png.c` | A dependency-free PNG writer (stored deflate) | no |
| `marey_play.c`, `marey_play_scene.c` | The command-line player: prints the hash, writes PNG frames | no |

The **core** is `marey.c` and `marey_math.c`. It allocates nothing: the caller
gives `marey_init` the storage, sized at compile time by
`MAREY_STORAGE_CELLS(<NAME>_OBJECT_COUNT, <NAME>_ANIMATION_COUNT)` or at run
time by `marey_storage_size`. It prints nothing. It includes only
`<stddef.h>`, `<stdint.h>`, `<float.h>`, `<string.h>` and `<math.h>`, and from
libm calls only `sqrt` (correctly rounded under IEEE-754) and `fmod`, `floor`
and `fabs` (whose results are exactly representable), so no libm
approximation can enter. Its sine and cosine are `detMath`'s, built from
operations IEEE-754 specifies exactly. `tools/c-check/cc.mjs`'s
`CORE_ALLOWED_SYMBOLS` is the list `nm` checks the built objects against:
those four and `trunc` (exact too, and admitted though no code calls it),
four `<string.h>` functions a compiler may also emit on its own, and named
toolchain routines (the stack protector, the Windows stack probe), each with
its reason. Anything else fails `check:c`.

The TypeScript memoises a spring's natural frequency (`springOmega`, a
60-step bisection) per `bounce`. The core keeps no mutable static state, so
it is reentrant and has nowhere to hold a memo; it computes the value once,
when the spring's runner starts, into `marey_runner.omega` in the player's
storage, not on every evaluation.

The desktop units allocate, print and use libm freely, because nothing they
compute feeds the hash. The draw list's matrices go through `marey_sin_deg`
and `marey_cos_deg`, so they are close to, not bit-identical with, PixiJS's;
they are not part of the hash.

Text is evaluated like any object and handed to the host through the draw
list with its content and font size. Nothing in `runtime/c/` draws it: that
needs a font engine. A text's pivot is `origin` times its measured size, which
the header does not carry, so for a text the draw matrix places the box's
top-left at the pivot and the host offsets it by `-origin * (w, h)` in its own
measurement (`marey.h`, `marey_draw_item`).

## Flags, and why double

The flags are fixed: `-std=c99 -pedantic -Wall -Wextra -Werror
-ffp-contract=off`, `C_FLAGS` in `cc.mjs`, and nothing is added to them.
`-ffp-contract=off` forbids fusing a multiply and an add, which rounds once
where JavaScript rounds twice. `marey_math.h` refuses to compile (`#error`)
when `FLT_EVAL_METHOD` is not 0, as on x87, which evaluates in extended
precision, and when `double` is not binary64.

Fixed-point (Q16.16) was considered and rejected: it would run fast on parts
without a double-precision FPU, but it cannot produce the reference's doubles,
and matching them is the claim. A device without a double FPU runs the same
code through the compiler's software floating point, more slowly. No such
build, and no microcontroller, has been measured.

## Where the header layout comes from

The layout was left to the builder (spec §9). `marey.h` declares it, and it is
the Scene IR (`sceneIR.ts`) flattened into arrays: objects depth first in IR
order, which is both paint order and the order `snapshotFor` reports;
animations, sequence steps and points in pools the objects index into; and the
track frames. Each field's comment names the IR field it comes from.
`cHeader.ts` writes the scene, its objects and its animations with designated
initialisers, so renaming or reordering one of their fields in `marey.h`
without the emitter fails to compile rather than shifting values; the small
fixed records (points, sequence steps, track frames) are positional, and their
order is pinned by the tests that play emitted headers. Every double is written as a C99 hexadecimal constant
(`hexFloat`), every string as a literal of its UTF-8 bytes with octal escapes
outside printable ASCII.

Each header defines one `marey_scene` named after the output file
(`cIdentifier`: `out/bar-chart.h` gives `bar_chart`; a name that is a C
keyword, starts with something other than a letter, or starts with `marey`
gets a `scene_` prefix), and `<NAME>_*_COUNT` macros, in upper case so that two
headers can share a program. `marey_play_scene.c` gives the header its own
translation unit, so a scene called `main` or `printf` does not clash with
the player.

A binary scene format with a loader was rejected (spec §2): a header needs no
parser on the device, lives in flash as `static const` data, and the C
compiler checks it.

## The gates

| Gate | Where | What it shows |
|---|---|---|
| `tools/c-check/*.test.ts` | `npm test` | Number formatting against `String(x)` over at least 10^6 doubles; `hashFrames`; `detMath` and every easing against the TypeScript, bit for bit; the header's shape; the player on synthetic scenes, including colour channels that land on `.5`, a rotation ending on `-0`, the refusal of a physics scene at another plan, a group with physics whose children animate, `--motion reduced` and `--set`; the rasteriser, earcut and PNG writer; the core's include and symbol guards. Skipped without a compiler, failed instead under `MAREY_REQUIRE_CC=1`, which CI sets. |
| `npm run check:c` | CI | Every tracked scene exported with `--format c` at 30 fps for 4 s, built and run: the C hash must equal the hash the same export printed, and, for every timeline-only scene in the closed table (`sceneFrameHashes.test.ts`), the table's value. Timeline-only scenes are also played at 24 and 60 fps and at their own length. Physics scenes against the table are reported, not gated, because the table was computed in Node. No tolerance, exclusion or skip list. Then the core's undefined symbols against the allowlist. |
| `npm run check:pack` | CI | The installed package's `runtime/c/` builds with the exact flags, and its hash for an exported header equals the export's. |
| `npm run check:c-pixels` | by hand | The reference rasteriser against `--format png` at seconds 0, 1, 2 and 3 of every non-text scene, with the metric fixed before any comparison: at least 99% of pixels within 16/255 on every channel. Not in CI: it exports 120 PNG frames per scene. |

The compiler comes from `MAREY_CC`, else `cc`, else `gcc`. Locally that is
MSYS2's gcc 14 (`C:\msys64\ucrt64\bin\gcc.exe`); CI runs Ubuntu's gcc.

## What it does not do

It does not simulate physics, draw text, run fixed-point, load a binary scene,
replay a physics scene at another rate or length, or write Lottie or video. It
has not run on microcontroller hardware. The site guide states the same list
for users.

## Packaging

`runtime/c/` is in `package.json`'s `files`, so the package ships the runtime
that reads `--format c`'s output: the 14 sources and `NOTICE`, which carries
earcut's ISC licence (also quoted at the top of `marey_earcut.c`). Tests stay in
`tools/c-check/` and do not ship. `check:pack`'s pinned file count moved from
135 to 150 with it.
