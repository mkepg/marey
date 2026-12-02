# Phase 10D: a portable C runtime

Roadmap §13, "Other runtimes". The fourth and last of 10A–10D (design of the
set: `2026-11-27-marey-phase-10a-from-spring-and-determinism-design.md` §0).
Past the finish line.

## 0. Decisions already taken

- 10D is a second, non-browser runtime (10A §0). The owner delegated every
  decision below; each is marked **(call)** where a reasonable implementation
  could have chosen otherwise.
- 10A built `src/compiler/detMath.ts` from operations IEEE-754 specifies
  exactly, so that "10D's C runtime" can match the browser bit for bit, and it
  fixed that the C port compiles with `-ffp-contract=off` (no fused
  multiply-add, which JavaScript never does).
- `package.json` moves to `0.8.0` once, at the end of 10D, and the owner
  publishes.

## 1. Intent

Every Marey scene plays through one implementation: the TypeScript runtime in
`src/compiler/renderer/`, in a browser or in Node. The 2026-09-09 gap research
(`docs/research/2026-09-09-marey-adjacent-gaps.md`, the microcontroller
section) observed that the language's small set of primitives maps almost one
to one onto what an embedded toolkit draws, and listed what a non-web target
would need: a backend that never touches a browser, a resource budget model,
a device-side player, and possibly fixed-point evaluation.

10D builds the first three as a C99 library and states what the fourth would
cost. Its measurable claim is stronger than "it plays": **a second
implementation of Marey's timeline semantics, in another language, produces
the same per-frame object state as the reference runtime, bit for bit, on
every tracked scene.** The export's `frames` hash
(`src/compiler/export/frameHash.ts`, FNV-1a over the JSON of the sampled
snapshots) is the comparison: the C runtime computes the same hash over its
own state, and the two hashes must be equal.

### 1.1 Approaches considered

| Approach | What it costs | Chosen |
|---|---|---|
| Bake every object's per-frame transform into a table; C plays the table | Exact by construction, so it proves nothing about the semantics; size grows with objects × frames, which is the budget an MCU does not have | Only for physics bodies |
| Port the timeline semantics to C; bake physics bodies | The timeline (easings, `from`, `delay`, `loop`, `yoyo`, sequences, colour) is reimplemented and checked; physics is replayed | **Yes (call)** |
| Also port Matter.js | Matter.js 0.20 calls `Math.sin`/`Math.cos`, which engines approximate differently, so no port can match it bit for bit; it is also the largest dependency in the project | No |
| Compile the TypeScript runtime to WebAssembly | Not a second implementation, and no smaller for a device | No |
| Fixed-point (Q16.16) evaluation | Would run on FPU-less parts, but cannot match the double-precision reference, which is the claim | No; §8 |

## 2. The C export

`marey export <file> --format c --out <name>.h` writes one self-contained C99
header holding the scene as `static const` data. **(call)** A header, not a
binary format: it needs no loader or parser on the device, it lives in flash,
and the C compiler checks it.

- **Numbers are written exactly**, as C99 hexadecimal floating literals
  (`0x1.8p+1`), so the C side starts from the identical doubles the reference
  runtime uses.
- **What it holds**: the scene's size, background, fit and duration; the
  object tree in IR order with every property the runtime reads; animations,
  sequences and parallel steps; object ids (the hash includes them); text
  content and size (the host draws text; §3.3).
- **Physics bodies are baked.** An object the physics world moves or culls —
  one with a physics block on itself or in any sequence step, at any depth —
  is written as a per-frame track of its snapshot fields at the export's fps
  and length, and its timeline data is not written **(call)**. Such an object
  is replayed whole, including any steps before its physics and any
  `handoff` animation, so the runtime never hands a running timeline over to
  a track mid-scene **(call)**: the alternative would port `from`'s
  first-step write and a sequence's wait on physics for a minority of
  objects, and blur which objects the C side evaluated. A scene
  without physics carries no tracks and plays at any frame rate that divides
  120 and for any length; a scene with physics plays only at the frame rate
  and length it was exported with, and the runtime refuses anything else with
  an error code.
- **Options apply.** `--set`, `--values` and `--motion` (Phase 10C) shape the
  header like every other format, because they shape the IR.
- **Indefinite scenes** follow the existing export rule for `--duration`.
- **Resource figures.** The export prints the header's object, animation,
  step and baked-frame counts. The C side reports `sizeof` of the scene data
  and of the player state for the ABI it is built on; the record reports both
  for every scene (§6.5).
- The export goes through the same path as the other formats, and the
  verification in §5 uses that path, not a second emitter.

## 3. The runtime (`runtime/c/`)

### 3.1 Constraints

- **C99.** Compiles with no warnings under `gcc -std=c99 -pedantic -Wall
  -Wextra -Werror -ffp-contract=off`, and under clang with the same flags when
  clang is present.
- **IEEE-754 double, evaluated as written.** `-ffp-contract=off` is required,
  and the library refuses to compile (`#error`) when `FLT_EVAL_METHOD` is not
  0, because x87 extended precision would round differently.
- **The core allocates nothing and prints nothing.** The caller provides the
  player's state storage, sized by a constant the header defines. The core
  includes only `<stddef.h>`, `<stdint.h>`, `<float.h>`, `<string.h>` and
  `<math.h>`, and from `<math.h>` uses only `sqrt`, `fmod`, `floor`, `trunc`
  and `fabs` **(call)**. Each is exact or correctly rounded in any library
  that follows IEEE-754 and C99 Annex F (`sqrt` is correctly rounded; the
  other four return an exactly representable result), so none brings an
  approximation in. `detMath.ts`'s `%` is `fmod`. A check over the built
  object's undefined symbols enforces the list.
- **A port, operation for operation.** Each C function names the TypeScript
  function it ports (`easing.ts`, `detMath.ts`, `timeline.ts`, the timeline
  parts of `sceneRuntime.ts`, the initial layout in `builder.ts`). Where
  floating-point order of operations decides the result, the C follows the
  TypeScript literally, including JavaScript's `Math.round` (ties toward
  positive infinity), integer colour rounding and the snap to the exact end
  value at an animation's completion. The TypeScript is the specification.

### 3.2 What it does

- Advance one tick at 120 Hz, as `SceneRuntime.advanceOneTick()` does, with
  every animation behaviour the language has: the five easings and the two
  internal ones (`cut`, `hold`), `bounce`, `from` held through `delay`,
  `loop`, `yoyo`, `sequence`, `parallel` and colour animation. Objects with
  physics, `handoff` included, are replayed from their tracks (§2).
- Report each object's snapshot (id, x, y, rotation, scaleX, scaleY, alpha,
  visible, colour) in the reference's order (`snapshotFor`, depth-first in
  scene-graph order).
- Emit a **draw list** in paint order: per drawn object, its kind, composed
  world transform, geometry, colour and composed alpha, through a callback
  the host implements. A device draws with its own toolkit; the desktop uses
  §3.3.
- Compute the `frames` hash over its own snapshots, in a separate translation
  unit that the device build can leave out. This needs ECMAScript's
  `Number::toString` exactly (shortest round-trip digits, its exponent
  thresholds at 1e21 and 1e-7, `-0` written as `0`), and `JSON.stringify`'s
  layout of the snapshot objects.

### 3.3 The desktop player

A reference rasteriser implements the draw-list callback into an RGBA buffer
with anti-aliased coverage, and a PNG writer (stored deflate blocks, no
dependencies) writes frames. A small command-line program, built with one
scene header, writes PNG frames and prints the `frames` hash. **(call)** It
does not draw text: text rasterisation needs a font engine, and the draw list
already hands the host the content, size and transform.

## 4. Packaging and CI

- `runtime/c/` ships in the npm package (`files`), so a user of
  `--format c` has the runtime that reads it. `check:pack`'s pin moves with
  the stated reason.
- `npm run check:c` runs §5.1 and §5.2 and is added to CI (Ubuntu, gcc).
  Unit-level C tests run inside `npm test` when a C compiler is found
  (`MAREY_CC`, else `cc`, else `gcc`); CI sets a variable that makes a
  missing compiler a failure rather than a skip.

## 5. Verification

### 5.1 Bit-identical state (the claim)

For every tracked `.marey` that compiles, export `--format c` at 30 fps for
4 s (the closed table's plan in `sceneFrameHashes.test.ts`), compile it with
the runtime, run it, and compare the `frames` hash with the references:

- **Gated, every scene:** the `frames` hash the same `marey export` run
  prints. It comes from the reference runtime sampling in the same headless
  Chromium that baked any tracks, so a baked track and its reference come
  from one simulation **(call)**.
- **Gated, every timeline-only scene with a hash in the closed table:** the
  table's value, which was computed in Node. 10A measured these to agree
  across the two engines.
- **Reported, not gated, every physics scene with a hash in the closed
  table:** the table's value. Matter.js calls `Math.sin`/`Math.cos`, which
  engines approximate differently (`frameHash.ts`), so a physics scene can
  differ between Node and Chromium with nothing wrong in the port.

**Every gated comparison must match. A mismatch is a defect in the port,
found and fixed; there is no tolerance.** Timeline-only scenes are also
compared at 24 and 60 fps and at their own length, against the hash the
export prints for the same plan. The record states, per
scene, how many objects were evaluated and how many replayed from tracks, so
no reader mistakes a baked match for a ported one.

### 5.2 Unit level

- Number formatting against JavaScript over at least 10^6 doubles, including
  integers to 2^53, subnormals, the 1e21 and 1e-7 boundaries, `-0`, and
  values one ulp either side of each.
- `detMath` (`sinDegrees`, `cosDegrees`, `exp`) and every easing, including
  `spring` at bounces 0, 0.25 and 0.9, against the TypeScript over dense
  sweeps, bit for bit.

### 5.3 Pixels (pre-registered)

The reference rasteriser's frames against `marey export --format png` at the
same frame, for every non-text scene, at seconds 0, 1, 2 and 3. **The metric
is fixed here, before any comparison:** a frame passes when at least 99% of
its pixels are within 16/255 of the PNG on every channel. Edges differ by
design (the browser renders through WebGL with its own anti-aliasing), so
this checks shape, placement, colour and layering, not edge pixels. A failing
scene is reported with its numbers. If the cause is a rasteriser bug, the bug
is fixed; the metric does not move.

## 6. Exit evidence (`eval/RESULTS-PHASE-10D.md`)

1. The §5.1 table: every scene, its reference hash, the C hash, and its
   evaluated and replayed object counts; the extra frame rates and lengths.
2. The §5.2 sweeps, with counts.
3. The §5.3 results per scene and frame.
4. The compiler matrix: gcc version and flags, clang if present, warning-free
   builds, and the CI job's run.
5. Resource figures per scene, and the core's undefined-symbol list.
6. Every new diagnostic's revert check; the four `AGENTS.md` checks;
   `check:export`; `check:pack`; `check:c`; the site check.
7. What this does not show: no microcontroller run (no hardware); double
   precision only; physics replayed, not simulated; text not drawn by the
   reference rasteriser; the compilers and machines measured.

## 7. Documentation

`docs/architecture/` gains the runtime's design notes beside `renderer.md`;
the site gains a guide for running a scene in C; the export guide and README
list `--format c`; status lines use the `MERGE_SHA` placeholder. Version notes
read "`marey-lang` 0.8.0 or later". The last task moves `package.json` to
`0.8.0`; the embed and workflow pins stay at 0.7.0 until the owner publishes.

## 8. Non-goals

Fixed-point evaluation (it cannot match the reference; a device without a
double-precision FPU runs the double path in software, slower); simulating
physics in C; drawing text; a run on real microcontroller hardware; a binary
scene format and loader; replaying a physics scene at another frame rate or
length; Lottie or video from C.

## 9. Left to the builder

The API's names and the header's data layout; how the runtime stores state;
the rasteriser's technique; how the verification batches its compiles; the
diagnostic wording for scenes or options the C export refuses.
