# Phase 10D: a portable C runtime — implementation plan

**Goal:** `marey export --format c` writes a scene as a C99 header, and a C99
runtime in `runtime/c/` plays it, producing the same per-frame object state
as the reference runtime, bit for bit, checked by the export's `frames` hash
on every tracked scene.

**Architecture:** The export emits the IR as `static const` data with exact
hexadecimal doubles; objects with physics are written as per-frame tracks
sampled by the reference runtime. The C core ports the timeline semantics
(`detMath.ts`, `easing.ts`, `timeline.ts`, the timeline parts of
`sceneRuntime.ts`, the initial layout in `builder.ts`) operation for
operation, allocates nothing, and reports snapshots and a draw list. A
separate unit formats numbers as ECMAScript does and computes the `frames`
hash. A reference rasteriser and PNG writer make a desktop player.

**Tech stack:** C99 (gcc 14 locally at `C:\msys64\ucrt64\bin\gcc.exe`; gcc on
the Ubuntu CI runner), TypeScript, vitest, Playwright Chromium (export page).

**Spec:** `docs/specs/2026-12-03-marey-phase-10d-portable-c-runtime-design.md`.

## Global Constraints

- `AGENTS.md` binds every commit:
  - Stage paths explicitly and read `git diff --staged`. No `git add -A`, `git add .` or `git add -f`.
  - Conventional Commit subjects. No `Co-Authored-By`.
  - Committed text never names AI tools or describes the assistant workflow.
- All four checks pass before every commit:
  - `npm test`
  - `npx vitest run --config eval/vitest.config.ts`
  - `npm run build`
  - `npm run build:cli && node bin/marey.mjs check $(git ls-files '*.marey')`

  `npm run build` clears the CLI build; run `build:cli` after it.
- Working directory and repository state:
  - Run from `C:\Users\gomez\repos\PROGRAMMING_LANGUAGE\marey` with a capital `C:`.
  - `core.autocrlf` is on: judge changes with `git diff --stat -- <path>`.
  - Branch `phase-10d`. Do not push.
- Never touch the unrelated servers on ports 4317 and 5179. A dev or preview server uses `--port 5199 --strictPort` and is killed afterwards.
- No existing frame hash moves (closed table in `src/compiler/renderer/sceneFrameHashes.test.ts`).
- Names, exactly:
  - format `c` in `marey export --format c`
  - directory `runtime/c/`
  - npm script `check:c`
  - environment variables `MAREY_CC` (compiler to use) and `MAREY_REQUIRE_CC` (when `1`, a missing compiler fails instead of skipping)
- C flags, exactly: `-std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off`.
- The core allocates nothing, prints nothing, includes only `<stddef.h>`, `<stdint.h>`, `<float.h>`, `<string.h>`, `<math.h>`, and calls only `sqrt`, `fmod`, `floor`, `trunc`, `fabs` from libm. It must `#error` when `FLT_EVAL_METHOD != 0`.
- Every C function that ports TypeScript names the TypeScript function in a comment. The TypeScript is the specification: where they disagree, the C is wrong.
- Every new rule gets a delete-and-run check: delete the line, run its test, see red, restore, and put the red output in the report.
- `package.json`'s version changes only in Task 8.

## Review Focus

1. A colour animation whose channel interpolation lands exactly on .5. JavaScript's `Math.round` rounds that up, toward positive infinity; C's `round` rounds away from zero. The hash must match.
2. A rotation that returns to exactly `-0` after a `yoyo`. `JSON.stringify(-0)` is `"0"`, and the C formatter must write the same.
3. A physics scene played from its header at a frame rate other than the one it was exported with. The runtime returns its error code; it does not play wrong frames.
4. A group with physics whose children have their own animations. The group is replayed and the children are evaluated, in the group's local frame.
5. A scene exported with `--motion reduced` (`cut` and `hold` easings), and one exported with `--set`. Both hashes match the export's.

---

### Task 1: The C toolchain harness, ECMAScript number formatting and the `frames` hash

**Files:**
- `tools/c-check/cc.mjs`: finds the compiler (`MAREY_CC`, else `cc`, else `gcc`), compiles with the exact flags, runs, and honours `MAREY_REQUIRE_CC`.
- `runtime/c/marey_hash.h` and `runtime/c/marey_hash.c`.
- Tests, run by `npm test`. Extend `vitest.config.ts`'s `include` if the tests live outside `src/`.

**Interfaces:**
- Produces `size_t marey_fmt_double(double x, char out[32])`, which writes ECMAScript `Number::toString(x)`.
- Produces an FNV-1a accumulator over text and the JSON layout of one frame. That layout is `{"index":…,"tick":…,"objects":[{"id":…,"x":…,"y":…,"rotation":…,"scaleX":…,"scaleY":…,"alpha":…,"visible":…,"color":…}]}`, wrapped in the array brackets and commas of `JSON.stringify(frames)`.

- [ ] **Step 1: failing tests.**
  - `formats every double as JavaScript does`: at least 10^6 doubles, including integers to 2^53, subnormals, both sides of 1e21 and 1e-7, `-0`, and one ulp either side of each. The test compares with `String(x)`.
  - `hashes frames as hashFrames does`: synthetic frames that include `color: null`, `visible: false` and negative values, compared against `src/compiler/export/frameHash.ts`.
  - `a missing compiler skips, and fails under MAREY_REQUIRE_CC=1`.
- [ ] **Step 2: implement.** Choose an algorithm that gives the shortest round-trip digits on every conforming libc, not just one.
- [ ] **Step 3: delete-and-run** the exponent thresholds and `-0`.
- [ ] **Step 4: four checks; commit** `feat(runtime-c): format numbers and hash frames as the reference does`.

### Task 2: `detMath` and the easings in C

**Files:**
- `runtime/c/marey_math.h` and `runtime/c/marey_math.c`, ports of `src/compiler/detMath.ts` and `src/compiler/renderer/easing.ts`.
- `marey_js_round`, which implements JavaScript's `Math.round`.
- Tests.

- [ ] **Step 1: failing tests.** Each compares bit for bit against the TypeScript function the test imports:
  - `sinDegrees` and `cosDegrees`, over a dense sweep of degrees;
  - `exp`, over the range the spring uses;
  - every easing, at 10^5 values of t, including the spring at bounces 0, 0.25 and 0.9;
  - `cut` and `hold`;
  - `marey_js_round` at ties, negative ties and large magnitudes (Review Focus 1).
- [ ] **Step 2: implement.** Undefined-symbol check: `nm` on `marey_math.o` lists only allowed libm symbols. Add this as a test.
- [ ] **Step 3: delete-and-run** for the spring, `cut` and the tie rule.
- [ ] **Step 4: four checks; commit** `feat(runtime-c): port the deterministic maths and the easings`.

### Task 3: `marey export --format c`

**Files:**
- `runtime/c/marey.h`: the scene data types, and only those; Task 4 adds the player API.
- A new `src/compiler/export/cHeader.ts` (+ test): a pure function `(ir, plan, frames?) → string`.
- The export page pipeline for format `c`.
- `src/cli/exportArgs.ts` (`FORMATS`) and `exportDriver.ts`, writing `.h`.
- `src/exportPage/protocol.ts`.

**Interfaces:**
- Produces the header layout `marey.h` declares.
- Each header defines one scene object whose identifier is derived from the output file name.
- The header also defines a constant sizing the player state.
- The CLI prints the object, animation, step and baked-frame counts, and the `frames` hash, as other formats print theirs.

- [ ] **Step 1: failing tests.**
  - `numbers are written as exact hex floats`: a round trip through `strtod` in C.
  - `an object with physics anywhere is written as a track and no timeline` (spec §2).
  - `a scene without physics has no tracks`.
  - `options shape the header`: `--set` and `--motion reduced`.
  - `the emitted header compiles warning-free` with the exact flags.
  - CLI tests for `--format c`.
- [ ] **Step 2: implement.**
- [ ] **Step 3: delete-and-run** for the bake rule.
- [ ] **Step 4: four checks plus `check:export`.** Add one `c` row per canonical scene to the matrix. Commit `feat(export): write a scene as a C header`.

### Task 4: The runtime core

**Files:**
- `runtime/c/marey.h`: the player API.
- `runtime/c/marey.c`: the port.
- `runtime/c/marey_play.c`: a command-line program built with one scene header. It prints the `frames` hash for a given fps and frame count, and Task 6 adds PNG output.
- Tests.

**Interfaces:**
- `marey_init(player, scene, storage, fps, frame_count)`, which returns an error code. A physics scene with a mismatched fps or length is refused (Review Focus 3).
- `marey_step` (one tick).
- `marey_snapshot` (object *i*, in reference order).
- `marey_draw(player, callback, ctx)`: the draw list in paint order, with composed world transforms, geometry, colour and composed alpha.

- [ ] **Step 1: failing tests.** Each compiles a header made by Task 3's emitter in Node, for scenes without physics, and requires the C hash to equal the TypeScript hash computed in the test the way `sceneFrameHashes.test.ts` does. Cover:
  - every animated property;
  - `from` with `delay`;
  - `loop`, and `yoyo` ending on `-0` (Review Focus 2);
  - `sequence` and `parallel`;
  - colour (Review Focus 1);
  - a nested group;
  - `--motion reduced`;
  - a `--set` variant.
- [ ] **Step 2: implement.**
- [ ] **Step 3: delete-and-run** for completion snapping, `from` through `delay`, and colour rounding.
- [ ] **Step 4: four checks; commit** `feat(runtime-c): play a scene's timeline in C`.

### Task 5: `check:c`, the corpus verification

**Files:**
- `tools/c-check/c-corpus.mjs`.
- `npm run check:c`.
- `.github/workflows/ci.yml`: a step after `check:export`, with `MAREY_REQUIRE_CC=1`.

- [ ] **Step 1:** implement spec §5.1 exactly:
  - Every tracked `.marey` that compiles is exported with `--format c` at 30 fps for 4 s, compiled and run.
  - Gated: the C hash against the hash the same export run printed, for every scene.
  - Gated: the C hash against the closed table, for timeline-only hashed scenes.
  - Reported, not gated: physics scenes against the table.
  - Timeline-only scenes are also run at 24 and 60 fps and at their own length.
  - Each scene prints its evaluated and replayed object counts.
  - Print the core's undefined symbols and fail on any outside the allowlist.
- [ ] **Step 2:** run it. **Every mismatch is a port defect:** find it in the C, fix it, and add a unit test that reproduces it in Task 4's suite. Never add a tolerance or an exclusion.
- [ ] **Step 3:** four checks plus `check:c`; commit `test(runtime-c): check every scene against the reference hash` (plus `fix(runtime-c): …` commits for defects found).

### Task 6: The reference rasteriser, PNG writer and pixel check

**Files:**
- `runtime/c/marey_raster.{h,c}`: draw-list callbacks into RGBA, anti-aliased, covering circle, rectangle, polygon and line, with the scene's `fit` and background. Text is not drawn.
- `runtime/c/marey_png.{h,c}`: stored deflate, CRC and Adler-32.
- PNG output in `marey_play.c`.
- `tools/c-check/pixel-check.mjs`.

- [ ] **Step 1:** a PNG written by the C program decodes in Node to the identical RGBA buffer.
- [ ] **Step 2:** the spec §5.3 check, with the metric exactly as pre-registered: at least 99% of pixels within 16/255 on every channel. It runs on every non-text scene at seconds 0, 1, 2 and 3, against `marey export --format png` of the same frame. Report per scene and frame. Fix rasteriser bugs; never change the metric.
- [ ] **Step 3:** four checks; commit `feat(runtime-c): draw frames to PNG without a browser`.

### Task 7: Packaging and documentation

**Files:**
- `package.json` `files` (adds `runtime/c/`), and `tools/cli-check/pack-check.mjs` (the pin moves with the stated reason).
- A new `docs/architecture/c-runtime.md`, linked from `docs/architecture/README.md`'s reading order.
- A new site guide `site/content/guides/c-runtime.md`, added to `site/site.json`.
- `site/content/guides/export.md`.
- README CLI usage.
- `docs/architecture/` status lines, with the `MERGE_SHA` placeholder.
- Version notes read "`marey-lang` 0.8.0 or later".

- [ ] Every command shown is run, and its output is real. Run the site check, the four checks and `check:pack`. Commit `docs(10d): document the C runtime and its export`.

### Task 8: Exit evidence and 0.8.0

**Files:** `eval/RESULTS-PHASE-10D.md`, then `package.json`.

- [ ] **Step 1:** each item of spec §6, with its command, its output and the reference it is measured against. Commit `docs(10d): record the exit evidence`.
- [ ] **Step 2:** move `package.json` (and `package-lock.json`) to `0.8.0`. The embed and workflow pins stay at 0.7.0 until the owner publishes. Run the four checks and `check:pack`. Commit `chore(release): 0.8.0`.
