# Phase 10D results: a portable C runtime

Measured on 2026-12-03 and 2026-12-04 on branch `phase-10d`. Every number
below was produced by the command beside it, re-run for this document; none
is quoted from an earlier record. Four commits were added while gathering
it (listed below): two add tests and measurement scripts, one fixes a
compile error in `runtime/c/marey_earcut.c` that only a 64-bit `long`
shows, and one gives a slow test the time the other C tests have. Where
each command ran:

- on `9aa5e08`, the last of them: sections 1, 2, 6.1 and 6.5, and the second
  Linux run (section 4);
- on `887bc2e`, the fix, whose tree differs from `9aa5e08` only in that test's
  timeout: section 3's passing run, section 5's figures and section 6.4.
  Their output is identical, row for row, to the same commands' runs on
  `7fa5a53`, before the fix;
- on `7fa5a53`, before the fix: the first Linux run, which found the defect
  (section 4); the two runs of section 3 that break the rasteriser; the
  resources script's red runs (section 5); `check:export` (section 6.3) and
  the site check (section 6.6). The fix changes no file the last two read
  (neither builds `runtime/c/`), and on Windows, where `long` is 32 bits, the
  fixed line compiles to the same test as before;
- on `7f7e4a0`, with the two scripts of `7fa5a53` beside it uncommitted: the
  first revert check (section 6.1);
- the four checks, before each commit, on that commit's tree (section 6.2).

Raw output is in `.visual-check/10d/t8/`, the runs on `887bc2e` and
`9aa5e08` in its `final/` and `final2/` folders, and the runs after the
spring fix (below) in `final3/` (git-ignored; re-run the commands to
regenerate it). The runs on `887bc2e` (sections 3 and 6.4, and section 5's
earlier figures) were made with the laptop on battery, which throttled it
(section 6.2 measures by how much). Every other run was on mains power:
those on `9aa5e08`, on `7fa5a53` and on `7f7e4a0`, the four checks run
before each commit (section 6.2), and the runs after the spring fix. The
times below are those of the run quoted.

Design: `docs/specs/2026-12-03-marey-phase-10d-portable-c-runtime-design.md`
(exit evidence in section 6). Plan:
`docs/plans/2026-12-03-phase-10d-portable-c-runtime.md`. Phase base:
`c5bc9bf` (the spec and plan's commit). Design notes:
`docs/architecture/c-runtime.md`.

Scope of every number:

- **Windows.** Windows 11 Home 10.0.26200 on an Intel Core i5-12500H. Node
  22.13.1 (V8 12.4.254.21-node.22). Playwright 1.62.1's Chromium
  151.0.7922.34, headless; `marey export` launches it with SwiftShader
  (`EXPORT_LAUNCH_ARGS`), so every browser frame and every baked track below
  comes from software WebGL. C compiler: MSYS2's gcc 14.2.0
  (`gcc.exe (Rev2, Built by MSYS2 project) 14.2.0`, target
  `x86_64-w64-mingw32`), with GNU nm 2.43.1 from the same toolchain. Flags,
  always: `-std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off`.
- **Linux.** In Docker on the same machine: the image
  `mcr.microsoft.com/playwright:v1.62.1-noble` (Ubuntu 24.04.4 LTS, x86-64,
  Node v24.18.1, Playwright's pinned Chromium), with `gcc binutils clang git`
  installed from Ubuntu's archive: gcc 13.3.0 (`gcc (Ubuntu
  13.3.0-6ubuntu2~24.04.1) 13.3.0`, target `x86_64-linux-gnu`), Ubuntu clang
  18.1.3 (target `x86_64-pc-linux-gnu`) and GNU nm 2.42. Each run is a fresh
  `git clone` of the repository at one commit, then `npm ci`,
  `npm run build:export-page` and `npm run build:cli`. CI uses Node 22 and
  `ubuntu-latest`'s own gcc; this container is a rehearsal of that job, not
  the job.
- **clang** is not installed on the Windows machine. It was installed in the
  Linux container and run there only (section 4).

The site check ran against `npx vite preview --port 5199 --strictPort`,
serving `npm run build`'s `dist/`. The server was stopped afterwards, and
`netstat` showed no listener on 5199. `marey export`, `check:c`,
`check:c-pixels`, `check:export` and `check:pack` start their own browsers
and use no dev server.

Four commits were added while gathering this evidence:

- `2f40f4c` `test(runtime-c): pin the C refusals no test exercised`. The
  first run of the revert check (section 6.1) disabled each refusal the
  phase added and found six that no test caught: the header's refusal of
  frames that lack a tracked object's snapshot, its refusal of an animated
  property it has no code for, `marey_init`'s `MAREY_ERR_ARGUMENT` and its
  null-storage `MAREY_ERR_STORAGE`, `marey_play`'s refusal of `--png-frames`
  or `--size` without `--png`, and the rasteriser's 65535 limit on a drawing
  size. Each now has a test, and each test fails when its refusal is
  disabled (section 6.1). A seventh, a physics step reaching an evaluated
  object, cannot be reached, and why is stated there.
- `7fa5a53` `test(c-check): measure the C runtime's resources and revert its refusals`.
  Section 5 asks for `sizeof` figures that nothing printed, the revert checks
  had no committed script, and the unit sweeps did not print their sizes.
  `tools/c-check/resources.mjs` measures the resource figures,
  `tools/c-check/revert-check.mjs` runs every revert of section 6.1, and the
  sweeps in `tools/c-check/*.test.ts` now print how many values each
  compared. `resources.mjs`'s own checks were run red (section 5).
- `887bc2e` `fix(runtime-c): build marey_earcut.c warning-free where long is 64 bits`.
  Rehearsing CI's build in an Ubuntu 24.04 container on `7fa5a53`, gcc 13.3
  refused to compile `marey_earcut.c`: `(unsigned long)n > (unsigned
  long)LONG_MAX` is always false for a `uint32_t` when `long` is 64 bits,
  and `-Wtype-limits`, part of `-Wextra`, is an error under `-Werror`
  (section 4). MinGW's `long` is 32 bits, so the Windows build never warned.
  On the CI runner the suite's C tests, `check:pack`'s C build and `check:c`
  would all have failed. The test is now compiled only where `long` is 32
  bits, where it reads the same.
- `9aa5e08` `test(c-check): give the nm lookup test the C tests' timeout`.
  With the machine throttled on battery, `cc.test.ts`'s "finds the nm
  beside a compiler named by its path" took 6.8 to 13 s against vitest's
  default 5 s and failed `check:c`'s unit step on `887bc2e`. It copies or
  links the Node executable twice and runs each copy; it now has the 60 s
  the other C tests have. No assertion changed.

No tolerance, gate or pre-registered number was moved.

**After the record: a spring's natural frequency is computed once per
runner.** The C core called `marey_spring_omega` (60 bisection steps, each a
`marey_det_exp`) on every evaluation of a spring: every tick and at the
completion snap. `easing.ts` memoises `springOmega` per `bounce`; the core
keeps no mutable static state, so `new_runner` now computes it once into a
new `marey_runner.omega`, and `marey_evaluate_easing` takes it as an
argument. The arithmetic is the same, operation for operation, so no double
changes: `check:c` re-ran on that tree, with the unit sweeps (the spring at
bounces 0, 0.25 and 0.9 among them), and passed 192 of 192, 130 of 130 and
367 of 367, with every row of `check-c.json` (each scene's C hash at every
plan) equal to section 1's run (`final3/check-c.txt`). `marey.o` now also
references `marey_spring_omega`. The runner grew from 96 to 104 bytes, so
section 5's storage figures were measured again on that tree; nothing else
in this record moved.

## 1. Bit-identical state (spec section 5.1)

Command (after `npm run build:package`), on `9aa5e08`:

```
MAREY_REQUIRE_CC=1 npm run check:c
```

`tools/c-check/c-corpus.mjs` first runs the unit checks (section 2), then
exports every tracked `.marey` file with `--format c` at 30 fps for 4 s (the
closed table's plan in `sceneFrameHashes.test.ts`) through the same export
path `marey export` uses, builds each header with `runtime/c/` and the flags
above, runs it, and compares the `frames` hash the C program prints. Every
timeline-only scene is also exported at 24 fps for 4 s, at 60 fps for 4 s
and at 30 fps for its own length, all its headers are built into one
program, and the program is run at each plan: every header must print that
plan's exported hash, so each header is checked at its own plan and played,
from the same data, at the others. Output (`final2/check-c.txt`; rows in
`final2/check-c.json`):

```
compiler: cc (cc (Rev2, Built by MSYS2 project) 14.2.0)  flags: -std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off
marey_math.o undefined symbols: floor, fmod, sqrt
marey.o undefined symbols: marey_cos_deg, marey_evaluate_easing, marey_js_round, marey_release_end_of, marey_sin_deg, memset
unit checks (vitest run tools/c-check, MAREY_REQUIRE_CC=1): exit 0
  Test Files  8 passed (8)
  Tests  67 passed (67)
scenes: 192 tracked .marey files; closed table: 192 entries
...
gated, export hash: 192 of 192 scenes match (160 timeline-only, 32 physics)
gated, closed table: 130 of 130 timeline-only hashed scenes match
reported, closed table: 25 of 27 physics hashed scenes match (not gated)
  differs: site/gallery/hourglass.marey  table fea19796  export 3c018f62  C 3c018f62
  differs: src/examples/ledges.marey  table a7c966fc  export 81a808f5  C 81a808f5
extra plans: 367 of 367 match (24 and 60 fps, own length; 113 scenes have no own length)
objects: 7482 evaluated, 484 replayed from tracks
error samples (do not compile, out of scope): none
check:c: all passed  (127.2 s)
```

The references, and which comparisons gate:

- **Every scene, gated:** the `frames` hash printed by the same export. It is
  the reference runtime's hash, sampled in the same Chromium that baked any
  tracks the header holds. 192 of 192.
- **Every timeline-only scene with a hash in the closed table, gated:** the
  table's value, computed in Node. 130 of 130. The other 30 timeline-only
  scenes have text, and the table records only `"text"` for them; they are
  gated against their export hash alone.
- **Every physics scene with a hash in the closed table, reported:** 25 of 27
  equal the table. `hourglass` and `ledges` do not; for both, the C hash
  equals the export's. The table was computed in Node and the export runs in
  Chromium, and Matter.js calls `Math.sin` and `Math.cos`, which the two
  engines may round differently (`frameHash.ts`). Five physics scenes have
  text and no table hash.
- **Extra plans, gated:** 367 of 367: 160 scenes at 24 and 60 fps, and 47 at
  their own length. 113 timeline-only scenes declare no duration and have no
  own length. Counting every header of a program played at every plan it was
  exported at, 1801 header-and-plan hashes were compared, all equal.

**Which objects were computed and which were replayed.** The C runtime
evaluates the timeline of every object that has no `physics` block on itself
or in its sequence's steps, and replays every other object from a track the
export baked: that object's snapshot in each frame, sampled by the reference
runtime (spec section 2). A replayed object's match is a copy, not a
computation. Across the corpus, 7482 objects were evaluated and 484
replayed. All 160 timeline-only scenes are evaluated in full. Of the 32
physics scenes, **15 evaluate nothing at all**: every object in them is
replayed, so their match shows only that the tracks were written and read
back intact. The other 17 evaluate 1069 objects between them, the
descendants and neighbours of their bodies. The physics scenes, with the
objects each replays (`replayedIds` in `final/resources.json`, from the
header's own `track` field):

| Scene | Evaluated | Replayed | Objects replayed from tracks |
|---|---|---|---|
| `eval/scenes-3b/compound-logo.marey` | 3 | 1 | `scene.mark` |
| `eval/scenes-r2/collide-stack.marey` | 0 | 4 | `scene.boxA`, `scene.boxB`, `scene.boxC`, `scene.boxD` |
| `eval/scenes-r2/drop-ball.marey` | 1 | 1 | `scene.ball` |
| `eval/scenes-r2/fade-then-drop.marey` | 0 | 1 | `scene.fader` |
| `eval/scenes-r2/freeze-mid.marey` | 0 | 3 | `scene.dropA`, `scene.dropB`, `scene.dropC` |
| `eval/scenes-r2/three-act.marey` | 0 | 1 | `scene.square` |
| `eval/scenes-r2/throw-arc.marey` | 0 | 1 | `scene.ball` |
| `eval/scenes/collide-stack.marey` | 1 | 4 | `scene.boxA`, `scene.boxB`, `scene.boxC`, `scene.boxD` |
| `eval/scenes/drop-ball.marey` | 1 | 1 | `scene.ball` |
| `eval/scenes/fade-then-drop.marey` | 1 | 1 | `scene.fader` |
| `eval/scenes/freeze-mid.marey` | 0 | 3 | `scene.dropA`, `scene.dropB`, `scene.dropC` |
| `eval/scenes/three-act.marey` | 0 | 1 | `scene.actor` |
| `eval/scenes/throw-arc.marey` | 1 | 1 | `scene.ball` |
| `site/gallery/domino-run.marey` | 219 | 22 | `scene.desk`, `scene.ruler`, `scene.stair_0`, `scene.stair_1`, `scene.stair_2`, `scene.stair_3`, ... `scene.marble`, `scene.ball` (22) |
| `site/gallery/hourglass.marey` | 272 | 228 | `scene.wall_0_0_0`, `scene.wall_1_0_0`, `scene.wall_2_0_0`, `scene.wall_3_0_0`, `scene.wall_4_0_0`, `scene.wall_5_0_0`, ... `scene.grain_1_13`, `scene.grain_0_14` (228) |
| `site/gallery/plinko.marey` | 256 | 77 | `scene.peg_0_0`, `scene.peg_0_1`, `scene.peg_1_1`, `scene.peg_0_2`, `scene.peg_1_2`, `scene.peg_2_2`, ... `scene.disc_14`, `scene.disc_15` (77) |
| `site/gallery/toy-box.marey` | 242 | 25 | `scene.floor`, `scene.b0.ball`, `scene.k0.brick`, `scene.k1.brick`, `scene.m.cube`, `scene.s0.ball`, ... `scene.s2.ball`, `scene.k5.brick` (25) |
| `src/examples/ledges.marey` | 6 | 31 | `scene.ledge_0`, `scene.ledge_1`, `scene.ledge_2`, `scene.paddle`, `scene.tile_0`, `scene.tile_1`, ... `scene.crate_1`, `scene.crate_2` (31) |
| `src/examples/physics-pile.marey` | 0 | 28 | `scene.wall_0`, `scene.wall_1`, `scene.ball_0`, `scene.ball_1`, `scene.ball_2`, `scene.ball_3`, ... `scene.plank_1`, `scene.plank_2` (28) |
| `tools/visual-check/scenes/freeze-midair.marey` | 0 | 1 | `scene.box` |
| `tools/visual-check/scenes/freeze.marey` | 0 | 5 | `scene.box_0`, `scene.box_1`, `scene.box_2`, `scene.box_3`, `scene.box_4` |
| `tools/visual-check/scenes/ghost.marey` | 1 | 1 | `scene.ball` |
| `tools/visual-check/scenes/hello-face.marey` | 23 | 24 | `scene.bit_0`, `scene.bit_1`, `scene.bit_2`, `scene.bit_3`, `scene.bit_4`, `scene.bit_5`, ... `scene.bit_22`, `scene.bit_23` (24) |
| `tools/visual-check/scenes/idle.marey` | 0 | 1 | `scene.ball` |
| `tools/visual-check/scenes/logo-freeze.marey` | 2 | 1 | `scene.logo` |
| `tools/visual-check/scenes/logo.marey` | 3 | 2 | `scene.ledge`, `scene.logo` |
| `tools/visual-check/scenes/lottie-ease-handoff-yoyo.marey` | 0 | 1 | `scene.box` |
| `tools/visual-check/scenes/lottie-ease-handoff.marey` | 0 | 1 | `scene.box` |
| `tools/visual-check/scenes/origin-physics.marey` | 1 | 4 | `scene.ledge`, `scene.pillar`, `scene.bar`, `scene.rider` |
| `tools/visual-check/scenes/pile.marey` | 0 | 5 | `scene.box_0`, `scene.box_1`, `scene.box_2`, `scene.box_3`, `scene.box_4` |
| `tools/visual-check/scenes/test-card.marey` | 36 | 2 | `scene.launcher`, `scene.stepper` |
| `tools/visual-check/scenes/tumble.marey` | 0 | 2 | `scene.wedge`, `scene.slab` |

The whole table, one row per tracked scene, in path order. "Table" is the
closed table's value (`text` where it records only that the scene has text);
"Export" and "C" are the `frames` hashes at 30 fps for 4 s; the last three
columns are the C hash at each extra plan, with its frame count, each equal
to the hash the export printed for that plan (a difference would read
`DIFFERS` and fail the run). Physics scenes play only at their export's
plan, so they have no extra plans.

| Scene | Kind | Table | Export | C | Table gate | Evaluated | Replayed | 24 fps, 4 s | 60 fps, 4 s | 30 fps, own length |
|---|---|---|---|---|---|---|---|---|---|---|
| `docs/media/bars-reveal.marey` | timeline | 43daf7ed | 43daf7ed | 43daf7ed | gated, equal | 7 | 0 | 352fe536 (96 f) | 1b49973a (240 f) | 91eca4ae (60 f) |
| `docs/research/2026-09-24-export-quality-probes/edge-band/text-stem.marey` | timeline | text | 20e3e6af | 20e3e6af | none (text) | 1 | 0 | 6fa94225 (96 f) | 7bd071eb (240 f) | fbcdb5e1 (30 f) |
| `eval/layout/reference/L1-centred.marey` | timeline | fb362fcf | fb362fcf | fb362fcf | gated, equal | 6 | 0 | 42607dfb (96 f) | 3592c8f3 (240 f) | indefinite |
| `eval/layout/reference/L1-centreline.marey` | timeline | 82fe38e3 | 82fe38e3 | 82fe38e3 | gated, equal | 6 | 0 | f739d48f (96 f) | f7598edf (240 f) | indefinite |
| `eval/layout/reference/L1-gaps.marey` | timeline | 66e53c33 | 66e53c33 | 66e53c33 | gated, equal | 6 | 0 | a6e097eb (96 f) | 169d6fc7 (240 f) | indefinite |
| `eval/layout/reference/L1-ok.marey` | timeline | 5a65c6df | 5a65c6df | 5a65c6df | gated, equal | 6 | 0 | c99fd937 (96 f) | 23f2f7c3 (240 f) | indefinite |
| `eval/layout/reference/L2-bottom.marey` | timeline | 1d4882b7 | 1d4882b7 | 1d4882b7 | gated, equal | 4 | 0 | 4e7575ff (96 f) | c937baef (240 f) | indefinite |
| `eval/layout/reference/L2-centred.marey` | timeline | 81b93a7f | 81b93a7f | 81b93a7f | gated, equal | 4 | 0 | 4ec91407 (96 f) | 33a1a9ff (240 f) | indefinite |
| `eval/layout/reference/L2-gaps.marey` | timeline | 4426b06f | 4426b06f | 4426b06f | gated, equal | 4 | 0 | 4699284f (96 f) | fd711e27 (240 f) | indefinite |
| `eval/layout/reference/L2-ok.marey` | timeline | 1b6e6eb3 | 1b6e6eb3 | 1b6e6eb3 | gated, equal | 4 | 0 | e3162fbb (96 f) | fe36497b (240 f) | indefinite |
| `eval/layout/reference/L3-centreline.marey` | timeline | 48bb2be3 | 48bb2be3 | 48bb2be3 | gated, equal | 5 | 0 | ef403c57 (96 f) | 2c589c6b (240 f) | indefinite |
| `eval/layout/reference/L3-equal-gaps.marey` | timeline | 31465b1b | 31465b1b | 31465b1b | gated, equal | 5 | 0 | 95122287 (96 f) | 893f1c73 (240 f) | indefinite |
| `eval/layout/reference/L3-left-edge.marey` | timeline | 175a3fab | 175a3fab | 175a3fab | gated, equal | 5 | 0 | 3ad6e49f (96 f) | 4d4cb6e3 (240 f) | indefinite |
| `eval/layout/reference/L3-ok.marey` | timeline | 2efaa797 | 2efaa797 | 2efaa797 | gated, equal | 5 | 0 | e1b39107 (96 f) | 12bdd727 (240 f) | indefinite |
| `eval/layout/reference/L3-right-edge.marey` | timeline | 6f8f07eb | 6f8f07eb | 6f8f07eb | gated, equal | 5 | 0 | 5eba506f (96 f) | b8423493 (240 f) | indefinite |
| `eval/layout/reference/L4-centred.marey` | timeline | b2548003 | b2548003 | b2548003 | gated, equal | 3 | 0 | 78844db9 (96 f) | 5a73648b (240 f) | indefinite |
| `eval/layout/reference/L4-gaps.marey` | timeline | 1ef50333 | 1ef50333 | 1ef50333 | gated, equal | 3 | 0 | 7c571e5d (96 f) | f902984b (240 f) | indefinite |
| `eval/layout/reference/L4-left.marey` | timeline | 2c4fb2e3 | 2c4fb2e3 | 2c4fb2e3 | gated, equal | 3 | 0 | f481bdb1 (96 f) | db0a3283 (240 f) | indefinite |
| `eval/layout/reference/L4-ok.marey` | timeline | 4dffc183 | 4dffc183 | 4dffc183 | gated, equal | 3 | 0 | b2d763f1 (96 f) | 2a41f10f (240 f) | indefinite |
| `eval/layout/reference/L5-centred.marey` | timeline | 25085a37 | 25085a37 | 25085a37 | gated, equal | 15 | 0 | e5af19db (96 f) | add2a56b (240 f) | indefinite |
| `eval/layout/reference/L5-centreline.marey` | timeline | 15674b27 | 15674b27 | 15674b27 | gated, equal | 15 | 0 | 586082d3 (96 f) | 1d67e8bb (240 f) | indefinite |
| `eval/layout/reference/L5-ok.marey` | timeline | 38178583 | 38178583 | 38178583 | gated, equal | 15 | 0 | 335ee0cb (96 f) | f4e34e27 (240 f) | indefinite |
| `eval/layout/reference/L5-spacing.marey` | timeline | e4da0577 | e4da0577 | e4da0577 | gated, equal | 15 | 0 | 9f834783 (96 f) | ccbe8beb (240 f) | indefinite |
| `eval/layout/reference/L6-centred.marey` | timeline | 8677f0db | 8677f0db | 8677f0db | gated, equal | 12 | 0 | 5bc9493b (96 f) | d7d15bcf (240 f) | indefinite |
| `eval/layout/reference/L6-hgap.marey` | timeline | c92d0cb3 | c92d0cb3 | c92d0cb3 | gated, equal | 12 | 0 | 239da2af (96 f) | 4347815f (240 f) | indefinite |
| `eval/layout/reference/L6-lattice.marey` | timeline | 2e1bf533 | 2e1bf533 | 2e1bf533 | gated, equal | 12 | 0 | 63c6054f (96 f) | b99303cb (240 f) | indefinite |
| `eval/layout/reference/L6-ok.marey` | timeline | f76ef13b | f76ef13b | f76ef13b | gated, equal | 12 | 0 | a8955e47 (96 f) | b8514c47 (240 f) | indefinite |
| `eval/layout/reference/L6-vgap.marey` | timeline | 7310db47 | 7310db47 | 7310db47 | gated, equal | 12 | 0 | 28e3cbff (96 f) | c546e813 (240 f) | indefinite |
| `eval/layout/reference/L7-centred.marey` | timeline | 447cda7b | 447cda7b | 447cda7b | gated, equal | 15 | 0 | d6e6eec9 (96 f) | 08ca52f3 (240 f) | indefinite |
| `eval/layout/reference/L7-columns.marey` | timeline | d8f90b2b | d8f90b2b | d8f90b2b | gated, equal | 12 | 0 | 0482f8af (96 f) | 79d691c3 (240 f) | indefinite |
| `eval/layout/reference/L7-hgap.marey` | timeline | 3fe4dadb | 3fe4dadb | 3fe4dadb | gated, equal | 15 | 0 | b336ff3d (96 f) | 9002d8fb (240 f) | indefinite |
| `eval/layout/reference/L7-ok.marey` | timeline | 09491e1b | 09491e1b | 09491e1b | gated, equal | 15 | 0 | 4d954f6d (96 f) | a6c2be27 (240 f) | indefinite |
| `eval/layout/reference/L7-vgap.marey` | timeline | a445145b | a445145b | a445145b | gated, equal | 15 | 0 | f6725c95 (96 f) | f043e3db (240 f) | indefinite |
| `eval/layout/reference/L8-direction.marey` | timeline | b6fb8f6b | b6fb8f6b | b6fb8f6b | gated, equal | 12 | 0 | 8eef4573 (96 f) | 39dacc67 (240 f) | indefinite |
| `eval/layout/reference/L8-distance.marey` | timeline | 789f7707 | 789f7707 | 789f7707 | gated, equal | 12 | 0 | da2a1df3 (96 f) | 9c54278b (240 f) | indefinite |
| `eval/layout/reference/L8-ok.marey` | timeline | e85d3ac7 | e85d3ac7 | e85d3ac7 | gated, equal | 12 | 0 | 8987b50b (96 f) | 44386ec7 (240 f) | indefinite |
| `eval/layout/reference/L8-start.marey` | timeline | 4bf37f5f | 4bf37f5f | 4bf37f5f | gated, equal | 12 | 0 | d84a8583 (96 f) | 3fd5ea9f (240 f) | indefinite |
| `eval/layout/reference/L8-step.marey` | timeline | 40213adb | 40213adb | 40213adb | gated, equal | 12 | 0 | 866074a9 (96 f) | 914b1277 (240 f) | indefinite |
| `eval/layout/reference/L9-distance.marey` | timeline | cf1ac7cf | cf1ac7cf | cf1ac7cf | gated, equal | 60 | 0 | f849fa8b (96 f) | 229796b3 (240 f) | indefinite |
| `eval/layout/reference/L9-fifth.marey` | timeline | 478c65a7 | 478c65a7 | 478c65a7 | gated, equal | 60 | 0 | fe0f8397 (96 f) | f4eb2dcb (240 f) | indefinite |
| `eval/layout/reference/L9-ok.marey` | timeline | 478c65a7 | 478c65a7 | 478c65a7 | gated, equal | 60 | 0 | fe0f8397 (96 f) | f4eb2dcb (240 f) | indefinite |
| `eval/layout/reference/L9-orient.marey` | timeline | 443eed2b | 443eed2b | 443eed2b | gated, equal | 60 | 0 | 6daa5e39 (96 f) | f3a142f3 (240 f) | indefinite |
| `eval/layout/reference/L9-step.marey` | timeline | 9ec8ebc7 | 9ec8ebc7 | 9ec8ebc7 | gated, equal | 60 | 0 | e44f27ab (96 f) | c85cee1b (240 f) | indefinite |
| `eval/scenes-3b/bar-chart.marey` | timeline | text | 274a42cf | 274a42cf | none (text) | 9 | 0 | 50b3b40b (96 f) | 926a8b13 (240 f) | e4e988e3 (30 f) |
| `eval/scenes-3b/compound-logo.marey` | physics | 39dfd698 | 39dfd698 | 39dfd698 | reported, equal | 3 | 1 | n/a | n/a | n/a |
| `eval/scenes-3b/radial-dots.marey` | timeline | 16109237 | 16109237 | 16109237 | gated, equal | 13 | 0 | d4668637 (96 f) | dfa124ff (240 f) | 7f57845f (30 f) |
| `eval/scenes-3b/timeline-ticks.marey` | timeline | text | 839bcf97 | 839bcf97 | none (text) | 13 | 0 | 83b2d749 (96 f) | 28d1dc5b (240 f) | 4a809c5d (30 f) |
| `eval/scenes-layout/A-badge-row.marey` | timeline | 02066cdf | 02066cdf | 02066cdf | gated, equal | 15 | 0 | 5a7b0847 (96 f) | e329b757 (240 f) | indefinite |
| `eval/scenes-layout/A-card-grid.marey` | timeline | 7e34a693 | 7e34a693 | 7e34a693 | gated, equal | 12 | 0 | c762ee23 (96 f) | 9ffb194f (240 f) | indefinite |
| `eval/scenes-layout/A-clock-ticks.marey` | timeline | 478c65a7 | 478c65a7 | 478c65a7 | gated, equal | 60 | 0 | fe0f8397 (96 f) | f4eb2dcb (240 f) | indefinite |
| `eval/scenes-layout/A-left-stack.marey` | timeline | 1760251f | 1760251f | 1760251f | gated, equal | 3 | 0 | 73397ba3 (96 f) | b75ccdc3 (240 f) | indefinite |
| `eval/scenes-layout/A-mixed-row.marey` | timeline | 6777b3d3 | 6777b3d3 | 6777b3d3 | gated, equal | 4 | 0 | 81a01d1b (96 f) | 78f03c8f (240 f) | indefinite |
| `eval/scenes-layout/A-ring-12.marey` | timeline | fd708b93 | fd708b93 | fd708b93 | gated, equal | 12 | 0 | 93cbfccf (96 f) | ea562527 (240 f) | indefinite |
| `eval/scenes-layout/A-spread-dots.marey` | timeline | a9c94f77 | a9c94f77 | a9c94f77 | gated, equal | 5 | 0 | a7eebbc7 (96 f) | dd4dd2eb (240 f) | indefinite |
| `eval/scenes-layout/A-stack-columns.marey` | timeline | d14282db | d14282db | d14282db | gated, equal | 15 | 0 | ea830c8d (96 f) | 1aad9f77 (240 f) | indefinite |
| `eval/scenes-layout/A-toolbar-row.marey` | timeline | b48a3e87 | b48a3e87 | b48a3e87 | gated, equal | 6 | 0 | 9b008207 (96 f) | cf146bf3 (240 f) | indefinite |
| `eval/scenes-layout/B-badge-row.marey` | timeline | 38178583 | 38178583 | 38178583 | gated, equal | 15 | 0 | 335ee0cb (96 f) | f4e34e27 (240 f) | indefinite |
| `eval/scenes-layout/B-card-grid.marey` | timeline | 9b24ead3 | 9b24ead3 | 9b24ead3 | gated, equal | 12 | 0 | bd3dfbc7 (96 f) | bd1b504f (240 f) | indefinite |
| `eval/scenes-layout/B-clock-ticks.marey` | timeline | 80ef0d73 | 80ef0d73 | 80ef0d73 | gated, equal | 60 | 0 | 1869b4e3 (96 f) | bbba7feb (240 f) | indefinite |
| `eval/scenes-layout/B-left-stack.marey` | timeline | 35b97d93 | 35b97d93 | 35b97d93 | gated, equal | 3 | 0 | 80ec922b (96 f) | 88194883 (240 f) | indefinite |
| `eval/scenes-layout/B-mixed-row.marey` | timeline | 6777b3d3 | 6777b3d3 | 6777b3d3 | gated, equal | 4 | 0 | 81a01d1b (96 f) | 78f03c8f (240 f) | indefinite |
| `eval/scenes-layout/B-ring-12.marey` | timeline | 7f863c67 | 7f863c67 | 7f863c67 | gated, equal | 12 | 0 | d378e67b (96 f) | c00323ef (240 f) | indefinite |
| `eval/scenes-layout/B-spread-dots.marey` | timeline | a9c94f77 | a9c94f77 | a9c94f77 | gated, equal | 5 | 0 | a7eebbc7 (96 f) | dd4dd2eb (240 f) | indefinite |
| `eval/scenes-layout/B-stack-columns.marey` | timeline | c53fde83 | c53fde83 | c53fde83 | gated, equal | 15 | 0 | f2ceb27b (96 f) | 60d48b27 (240 f) | indefinite |
| `eval/scenes-layout/B-toolbar-row.marey` | timeline | b48a3e87 | b48a3e87 | b48a3e87 | gated, equal | 6 | 0 | 9b008207 (96 f) | cf146bf3 (240 f) | indefinite |
| `eval/scenes-layout/C-badge-row.marey` | timeline | 38178583 | 38178583 | 38178583 | gated, equal | 15 | 0 | 335ee0cb (96 f) | f4e34e27 (240 f) | indefinite |
| `eval/scenes-layout/C-card-grid.marey` | timeline | 697e48cf | 697e48cf | 697e48cf | gated, equal | 12 | 0 | 9c683dcf (96 f) | 06e6de1f (240 f) | indefinite |
| `eval/scenes-layout/C-clock-ticks.marey` | timeline | 478c65a7 | 478c65a7 | 478c65a7 | gated, equal | 60 | 0 | fe0f8397 (96 f) | f4eb2dcb (240 f) | indefinite |
| `eval/scenes-layout/C-left-stack.marey` | timeline | 70af22a7 | 70af22a7 | 70af22a7 | gated, equal | 3 | 0 | 7b9482d3 (96 f) | 6e09a6cb (240 f) | indefinite |
| `eval/scenes-layout/C-mixed-row.marey` | timeline | 6777b3d3 | 6777b3d3 | 6777b3d3 | gated, equal | 4 | 0 | 81a01d1b (96 f) | 78f03c8f (240 f) | indefinite |
| `eval/scenes-layout/C-ring-12.marey` | timeline | 6345e37f | 6345e37f | 6345e37f | gated, equal | 12 | 0 | 228460a3 (96 f) | 4e810cdf (240 f) | indefinite |
| `eval/scenes-layout/C-spread-dots.marey` | timeline | a9c94f77 | a9c94f77 | a9c94f77 | gated, equal | 5 | 0 | a7eebbc7 (96 f) | dd4dd2eb (240 f) | indefinite |
| `eval/scenes-layout/C-stack-columns.marey` | timeline | fe74666b | fe74666b | fe74666b | gated, equal | 12 | 0 | b83b9e2b (96 f) | fa3088d7 (240 f) | indefinite |
| `eval/scenes-layout/C-toolbar-row.marey` | timeline | b48a3e87 | b48a3e87 | b48a3e87 | gated, equal | 6 | 0 | 9b008207 (96 f) | cf146bf3 (240 f) | indefinite |
| `eval/scenes-layout/D-badge-row.marey` | timeline | 38178583 | 38178583 | 38178583 | gated, equal | 15 | 0 | 335ee0cb (96 f) | f4e34e27 (240 f) | indefinite |
| `eval/scenes-layout/D-card-grid.marey` | timeline | a7ad1b47 | a7ad1b47 | a7ad1b47 | gated, equal | 12 | 0 | c456bb0f (96 f) | 273871f7 (240 f) | indefinite |
| `eval/scenes-layout/D-clock-ticks.marey` | timeline | 478c65a7 | 478c65a7 | 478c65a7 | gated, equal | 60 | 0 | fe0f8397 (96 f) | f4eb2dcb (240 f) | indefinite |
| `eval/scenes-layout/D-left-stack.marey` | timeline | 35b97d93 | 35b97d93 | 35b97d93 | gated, equal | 3 | 0 | 80ec922b (96 f) | 88194883 (240 f) | indefinite |
| `eval/scenes-layout/D-mixed-row.marey` | timeline | 7a0a91a3 | 7a0a91a3 | 7a0a91a3 | gated, equal | 4 | 0 | e95bd737 (96 f) | d44642e3 (240 f) | indefinite |
| `eval/scenes-layout/D-ring-12.marey` | timeline | 6345e37f | 6345e37f | 6345e37f | gated, equal | 12 | 0 | 228460a3 (96 f) | 4e810cdf (240 f) | indefinite |
| `eval/scenes-layout/D-spread-dots.marey` | timeline | a9c94f77 | a9c94f77 | a9c94f77 | gated, equal | 5 | 0 | a7eebbc7 (96 f) | dd4dd2eb (240 f) | indefinite |
| `eval/scenes-layout/D-stack-columns.marey` | timeline | c53fde83 | c53fde83 | c53fde83 | gated, equal | 15 | 0 | f2ceb27b (96 f) | 60d48b27 (240 f) | indefinite |
| `eval/scenes-layout/D-toolbar-row.marey` | timeline | b48a3e87 | b48a3e87 | b48a3e87 | gated, equal | 6 | 0 | 9b008207 (96 f) | cf146bf3 (240 f) | indefinite |
| `eval/scenes-r2/arc-row.marey` | timeline | efb158e3 | efb158e3 | efb158e3 | gated, equal | 20 | 0 | 5683fd37 (96 f) | d8c1aabf (240 f) | indefinite |
| `eval/scenes-r2/bar-chart.marey` | timeline | 26e2c16b | 26e2c16b | 26e2c16b | gated, equal | 8 | 0 | 2fc52255 (96 f) | d7ffbf8b (240 f) | indefinite |
| `eval/scenes-r2/collide-stack.marey` | physics | 9333816c | 9333816c | 9333816c | reported, equal | 0 | 4 | n/a | n/a | n/a |
| `eval/scenes-r2/cross-fade.marey` | timeline | 9da3d089 | 9da3d089 | 9da3d089 | gated, equal | 2 | 0 | 38813ac9 (96 f) | cefaaab8 (240 f) | indefinite |
| `eval/scenes-r2/drop-ball.marey` | physics | 59c21a99 | 59c21a99 | 59c21a99 | reported, equal | 1 | 1 | n/a | n/a | n/a |
| `eval/scenes-r2/fade-then-drop.marey` | physics | e35a3882 | e35a3882 | e35a3882 | reported, equal | 0 | 1 | n/a | n/a | n/a |
| `eval/scenes-r2/fade-title.marey` | timeline | text | 1226bb36 | 1226bb36 | none (text) | 1 | 0 | 8c5ea2d9 (96 f) | 0b03dc97 (240 f) | indefinite |
| `eval/scenes-r2/freeze-mid.marey` | physics | 50d91413 | 50d91413 | 50d91413 | reported, equal | 0 | 3 | n/a | n/a | n/a |
| `eval/scenes-r2/grid-16.marey` | timeline | 31aacdaf | 31aacdaf | 31aacdaf | gated, equal | 16 | 0 | cde4bd8f (96 f) | 26745f67 (240 f) | indefinite |
| `eval/scenes-r2/param-easing.marey` | timeline | ade13aeb | ade13aeb | ade13aeb | gated, equal | 8 | 0 | 7b342bb0 (96 f) | d3a168a7 (240 f) | indefinite |
| `eval/scenes-r2/pulse-dot.marey` | timeline | 496d226f | 496d226f | 496d226f | gated, equal | 1 | 0 | 812d2d29 (96 f) | 3eaad1ef (240 f) | indefinite |
| `eval/scenes-r2/radial-dots.marey` | timeline | ede3658f | ede3658f | ede3658f | gated, equal | 12 | 0 | 1a4ef9eb (96 f) | c6ba9a8f (240 f) | indefinite |
| `eval/scenes-r2/repeated-badge.marey` | timeline | 3ca13e27 | 3ca13e27 | 3ca13e27 | gated, equal | 15 | 0 | 0660a3ef (96 f) | f79c3ccb (240 f) | indefinite |
| `eval/scenes-r2/scale-ramp.marey` | timeline | 497be997 | 497be997 | 497be997 | gated, equal | 9 | 0 | b885451b (96 f) | f8762e2f (240 f) | indefinite |
| `eval/scenes-r2/slide-card.marey` | timeline | 19227344 | 19227344 | 19227344 | gated, equal | 1 | 0 | fe323500 (96 f) | e7de86f6 (240 f) | indefinite |
| `eval/scenes-r2/spin-triangle.marey` | timeline | 4688688c | 4688688c | 4688688c | gated, equal | 2 | 0 | f8564ec2 (96 f) | 6436be36 (240 f) | indefinite |
| `eval/scenes-r2/stagger-bars.marey` | timeline | 5fc1433a | 5fc1433a | 5fc1433a | gated, equal | 10 | 0 | fd6cb237 (96 f) | bd285ef9 (240 f) | indefinite |
| `eval/scenes-r2/three-act.marey` | physics | 9403aca0 | 9403aca0 | 9403aca0 | reported, equal | 0 | 1 | n/a | n/a | n/a |
| `eval/scenes-r2/throw-arc.marey` | physics | a23fe813 | a23fe813 | a23fe813 | reported, equal | 0 | 1 | n/a | n/a | n/a |
| `eval/scenes-r2/timeline-ticks.marey` | timeline | ec55ded3 | ec55ded3 | ec55ded3 | gated, equal | 15 | 0 | 7a96d55d (96 f) | a61c8fdb (240 f) | indefinite |
| `eval/scenes/arc-row.marey` | timeline | text | 90aa1653 | 90aa1653 | none (text) | 21 | 0 | 13e04c4d (96 f) | 73ab0227 (240 f) | indefinite |
| `eval/scenes/bar-chart.marey` | timeline | text | 6c6907a3 | 6c6907a3 | none (text) | 9 | 0 | 9982f0fd (96 f) | 7517e0ff (240 f) | indefinite |
| `eval/scenes/collide-stack.marey` | physics | 5149a23e | 5149a23e | 5149a23e | reported, equal | 1 | 4 | n/a | n/a | n/a |
| `eval/scenes/cross-fade.marey` | timeline | 01745c81 | 01745c81 | 01745c81 | gated, equal | 2 | 0 | 99209115 (96 f) | 023677ae (240 f) | indefinite |
| `eval/scenes/drop-ball.marey` | physics | c7228d4a | c7228d4a | c7228d4a | reported, equal | 1 | 1 | n/a | n/a | n/a |
| `eval/scenes/fade-then-drop.marey` | physics | 190b948a | 190b948a | 190b948a | reported, equal | 1 | 1 | n/a | n/a | n/a |
| `eval/scenes/fade-title.marey` | timeline | text | 1226bb36 | 1226bb36 | none (text) | 1 | 0 | 8c5ea2d9 (96 f) | 0b03dc97 (240 f) | indefinite |
| `eval/scenes/freeze-mid.marey` | physics | dcad5e8b | dcad5e8b | dcad5e8b | reported, equal | 0 | 3 | n/a | n/a | n/a |
| `eval/scenes/grid-16.marey` | timeline | 3484e16f | 3484e16f | 3484e16f | gated, equal | 16 | 0 | a184cd57 (96 f) | b81e4c67 (240 f) | indefinite |
| `eval/scenes/param-easing.marey` | timeline | text | 6c486d8a | 6c486d8a | none (text) | 16 | 0 | ecb66814 (96 f) | aaaa6bfd (240 f) | indefinite |
| `eval/scenes/pulse-dot.marey` | timeline | 83af4d37 | 83af4d37 | 83af4d37 | gated, equal | 1 | 0 | 4690846d (96 f) | d8d0dc1b (240 f) | indefinite |
| `eval/scenes/radial-dots.marey` | timeline | 30b0eacb | 30b0eacb | 30b0eacb | gated, equal | 13 | 0 | b231fa6b (96 f) | d029709f (240 f) | indefinite |
| `eval/scenes/repeated-badge.marey` | timeline | 3dd2df8f | 3dd2df8f | 3dd2df8f | gated, equal | 15 | 0 | 278be1d1 (96 f) | 70ea428f (240 f) | indefinite |
| `eval/scenes/scale-ramp.marey` | timeline | text | 43f8d4e3 | 43f8d4e3 | none (text) | 10 | 0 | 4a4d934f (96 f) | efe8fe2b (240 f) | indefinite |
| `eval/scenes/slide-card.marey` | timeline | 19227344 | 19227344 | 19227344 | gated, equal | 1 | 0 | fe323500 (96 f) | e7de86f6 (240 f) | indefinite |
| `eval/scenes/spin-triangle.marey` | timeline | 013d9036 | 013d9036 | 013d9036 | gated, equal | 1 | 0 | 98e7551e (96 f) | 54e8f6d4 (240 f) | indefinite |
| `eval/scenes/stagger-bars.marey` | timeline | 0a974a0c | 0a974a0c | 0a974a0c | gated, equal | 10 | 0 | edf82b7d (96 f) | 946865ae (240 f) | indefinite |
| `eval/scenes/three-act.marey` | physics | 7b06fec7 | 7b06fec7 | 7b06fec7 | reported, equal | 0 | 1 | n/a | n/a | n/a |
| `eval/scenes/throw-arc.marey` | physics | 38c19e07 | 38c19e07 | 38c19e07 | reported, equal | 1 | 1 | n/a | n/a | n/a |
| `eval/scenes/timeline-ticks.marey` | timeline | text | 1ea8bc6b | 1ea8bc6b | none (text) | 16 | 0 | 6086ff53 (96 f) | 3fd146db (240 f) | indefinite |
| `examples/starter/hello.marey` | timeline | 6166ea56 | 6166ea56 | 6166ea56 | gated, equal | 2 | 0 | ddfc27c2 (96 f) | 08cb239f (240 f) | 4f102241 (60 f) |
| `site/gallery/aurora.marey` | timeline | fc3c6e30 | fc3c6e30 | fc3c6e30 | gated, equal | 259 | 0 | 1fdc6a44 (96 f) | 6bd4e08c (240 f) | c9770024 (360 f) |
| `site/gallery/bakery-sign.marey` | timeline | text | c3fd47be | c3fd47be | none (text) | 27 | 0 | 31dbcbe6 (96 f) | a4a8608c (240 f) | 3fa98726 (240 f) |
| `site/gallery/day-to-night.marey` | timeline | e593bfb3 | e593bfb3 | e593bfb3 | gated, equal | 86 | 0 | d62f0573 (96 f) | 327c062c (240 f) | 4a30101b (360 f) |
| `site/gallery/domino-run.marey` | physics | b77f71d6 | b77f71d6 | b77f71d6 | reported, equal | 219 | 22 | n/a | n/a | n/a |
| `site/gallery/easing-race.marey` | timeline | text | 44514e95 | 44514e95 | none (text) | 157 | 0 | aeb5cf68 (96 f) | 1fef37a3 (240 f) | 44514e95 (120 f) |
| `site/gallery/fireworks.marey` | timeline | eca6dc52 | eca6dc52 | eca6dc52 | gated, equal | 1396 | 0 | 71e40658 (96 f) | 78859531 (240 f) | c0016239 (360 f) |
| `site/gallery/forest.marey` | timeline | d679d5fc | d679d5fc | d679d5fc | gated, equal | 527 | 0 | 5f34fc2f (96 f) | b50d23e8 (240 f) | 3e20d262 (360 f) |
| `site/gallery/hourglass.marey` | physics | fea19796 | 3c018f62 | 3c018f62 | reported, **differs** | 272 | 228 | n/a | n/a | n/a |
| `site/gallery/lighthouse.marey` | timeline | db91b0cf | db91b0cf | db91b0cf | gated, equal | 302 | 0 | 40172927 (96 f) | 25306701 (240 f) | 679a454e (360 f) |
| `site/gallery/metronome.marey` | timeline | ce519e9f | ce519e9f | ce519e9f | gated, equal | 89 | 0 | fa6dd68d (96 f) | 667801c5 (240 f) | d2ca4786 (180 f) |
| `site/gallery/orrery.marey` | timeline | text | d7ba83bc | d7ba83bc | none (text) | 177 | 0 | 794405ff (96 f) | c9ec651a (240 f) | 6b13481a (360 f) |
| `site/gallery/plinko.marey` | physics | text | a6b9ba7d | a6b9ba7d | none (text) | 256 | 77 | n/a | n/a | n/a |
| `site/gallery/postcard.marey` | timeline | text | 7188343f | 7188343f | none (text) | 88 | 0 | 41c6a2b6 (96 f) | 53f62c0f (240 f) | 9b40e013 (240 f) |
| `site/gallery/ripple.marey` | timeline | d0184acb | d0184acb | d0184acb | gated, equal | 1358 | 0 | 159f298e (96 f) | 75d5363a (240 f) | 13696d94 (300 f) |
| `site/gallery/set-sail.marey` | timeline | text | 20e01d93 | 20e01d93 | none (text) | 60 | 0 | e0eb19df (96 f) | 9552bc90 (240 f) | 8916c9f0 (240 f) |
| `site/gallery/spring-cards.marey` | timeline | text | b77f36c1 | b77f36c1 | none (text) | 12 | 0 | cdec291f (96 f) | b8870793 (240 f) | 636d8b6c (90 f) |
| `site/gallery/sunrise.marey` | timeline | 1d86398c | 1d86398c | 1d86398c | gated, equal | 99 | 0 | 304cded0 (96 f) | f61c671d (240 f) | eba0c7a6 (180 f) |
| `site/gallery/title-card.marey` | timeline | text | b5d8b786 | b5d8b786 | none (text) | 36 | 0 | 074b27f6 (96 f) | 17238d90 (240 f) | 0ac48a3e (210 f) |
| `site/gallery/toy-box.marey` | physics | text | f59d75c1 | f59d75c1 | none (text) | 242 | 25 | n/a | n/a | n/a |
| `src/examples/bar-chart-reveal.marey` | timeline | text | 2a5eecac | 2a5eecac | none (text) | 23 | 0 | 3eb1ccdb (96 f) | b13d0806 (240 f) | af368f92 (150 f) |
| `src/examples/dusk-hills.marey` | timeline | 64a175b5 | 64a175b5 | 64a175b5 | gated, equal | 88 | 0 | fa2a16ef (96 f) | 076b7f08 (240 f) | f8a3a5e2 (360 f) |
| `src/examples/ledges.marey` | physics | a7c966fc | 81a808f5 | 81a808f5 | reported, **differs** | 6 | 31 | n/a | n/a | n/a |
| `src/examples/logo-reveal.marey` | timeline | text | 440295d8 | 440295d8 | none (text) | 10 | 0 | a848e29e (96 f) | 13db78bd (240 f) | a02581b4 (150 f) |
| `src/examples/physics-pile.marey` | physics | a9e555f8 | a9e555f8 | a9e555f8 | reported, equal | 0 | 28 | n/a | n/a | n/a |
| `tools/cli-check/scenes/reduced-variant.marey` | timeline | 8846cdc4 | 8846cdc4 | 8846cdc4 | gated, equal | 1 | 0 | 5e45f9c8 (96 f) | cfdbb9f6 (240 f) | 2b7c6c18 (30 f) |
| `tools/cli-check/scenes/values-variant.marey` | timeline | 64dfee30 | 64dfee30 | 64dfee30 | gated, equal | 2 | 0 | 5ca6164d (96 f) | 72a3ea62 (240 f) | 69d34960 (30 f) |
| `tools/share-image/share-image.marey` | timeline | text | dd68d823 | dd68d823 | none (text) | 58 | 0 | 1ae36e57 (96 f) | f7845b1b (240 f) | 24bb4a93 (30 f) |
| `tools/visual-check/scenes/bars-reveal.marey` | timeline | text | d8a8cb7d | d8a8cb7d | none (text) | 9 | 0 | 0da1b274 (96 f) | 3fcd6ea6 (240 f) | indefinite |
| `tools/visual-check/scenes/color-sequence.marey` | timeline | text | bfe77e8b | bfe77e8b | none (text) | 4 | 0 | d989d3cb (96 f) | 00a7f7c4 (240 f) | 8405ff92 (60 f) |
| `tools/visual-check/scenes/fit-contain.marey` | timeline | 7251531b | 7251531b | 7251531b | gated, equal | 5 | 0 | ccab7e89 (96 f) | b7548c6f (240 f) | indefinite |
| `tools/visual-check/scenes/fit-cover.marey` | timeline | 7251531b | 7251531b | 7251531b | gated, equal | 5 | 0 | ccab7e89 (96 f) | b7548c6f (240 f) | indefinite |
| `tools/visual-check/scenes/fit-fill.marey` | timeline | 7251531b | 7251531b | 7251531b | gated, equal | 5 | 0 | ccab7e89 (96 f) | b7548c6f (240 f) | indefinite |
| `tools/visual-check/scenes/fit-none.marey` | timeline | 7251531b | 7251531b | 7251531b | gated, equal | 5 | 0 | ccab7e89 (96 f) | b7548c6f (240 f) | indefinite |
| `tools/visual-check/scenes/freeze-midair.marey` | physics | cebbb6db | cebbb6db | cebbb6db | reported, equal | 0 | 1 | n/a | n/a | n/a |
| `tools/visual-check/scenes/freeze.marey` | physics | 79a41153 | 79a41153 | 79a41153 | reported, equal | 0 | 5 | n/a | n/a | n/a |
| `tools/visual-check/scenes/ghost.marey` | physics | b7fbd35a | b7fbd35a | b7fbd35a | reported, equal | 1 | 1 | n/a | n/a | n/a |
| `tools/visual-check/scenes/hello-face.marey` | physics | text | 7a8a63a1 | 7a8a63a1 | none (text) | 23 | 24 | n/a | n/a | n/a |
| `tools/visual-check/scenes/idle.marey` | physics | 89812134 | 89812134 | 89812134 | reported, equal | 0 | 1 | n/a | n/a | n/a |
| `tools/visual-check/scenes/linear-motion.marey` | timeline | 03ed227f | 03ed227f | 03ed227f | gated, equal | 2 | 0 | 5eb0b3d1 (96 f) | af4410ae (240 f) | 449a6646 (90 f) |
| `tools/visual-check/scenes/logo-freeze.marey` | physics | 6470848b | 6470848b | 6470848b | reported, equal | 2 | 1 | n/a | n/a | n/a |
| `tools/visual-check/scenes/logo.marey` | physics | d6d24f1e | d6d24f1e | d6d24f1e | reported, equal | 3 | 2 | n/a | n/a | n/a |
| `tools/visual-check/scenes/lottie-ease-handoff-yoyo.marey` | physics | cb330345 | cb330345 | cb330345 | reported, equal | 0 | 1 | n/a | n/a | n/a |
| `tools/visual-check/scenes/lottie-ease-handoff.marey` | physics | 9e1427cf | 9e1427cf | 9e1427cf | reported, equal | 0 | 1 | n/a | n/a | n/a |
| `tools/visual-check/scenes/lottie-ease-in.marey` | timeline | 19c03279 | 19c03279 | 19c03279 | gated, equal | 1 | 0 | ab5f9dad (96 f) | 3f3a261e (240 f) | 884e2cd4 (90 f) |
| `tools/visual-check/scenes/lottie-ease-inout.marey` | timeline | 378aa964 | 378aa964 | 378aa964 | gated, equal | 1 | 0 | 531b9649 (96 f) | 83441843 (240 f) | e47888dd (90 f) |
| `tools/visual-check/scenes/lottie-ease-linear.marey` | timeline | 1105d04e | 1105d04e | 1105d04e | gated, equal | 1 | 0 | 004a76b6 (96 f) | 94db09f7 (240 f) | 4590ff8b (90 f) |
| `tools/visual-check/scenes/lottie-ease-out.marey` | timeline | a2bdf655 | a2bdf655 | a2bdf655 | gated, equal | 1 | 0 | 41309d25 (96 f) | 85e0a42a (240 f) | 406b5ea8 (90 f) |
| `tools/visual-check/scenes/lottie-easing-halfframe.marey` | timeline | 6842c45c | 6842c45c | 6842c45c | gated, equal | 1 | 0 | 78a8d03a (96 f) | a6abc7bc (240 f) | 607775f5 (2 f) |
| `tools/visual-check/scenes/lottie-layer-order.marey` | timeline | 486ce2fb | 486ce2fb | 486ce2fb | gated, equal | 2 | 0 | 44877cd3 (96 f) | 50d6c9eb (240 f) | d22dfea8 (1 f) |
| `tools/visual-check/scenes/lottie-line-caps.marey` | timeline | 7a1c0af7 | 7a1c0af7 | 7a1c0af7 | gated, equal | 2 | 0 | 395c2299 (96 f) | 93444667 (240 f) | 15029265 (1 f) |
| `tools/visual-check/scenes/lottie-line-miter.marey` | timeline | 53c47bff | 53c47bff | 53c47bff | gated, equal | 2 | 0 | 32d96d2d (96 f) | 54b3e417 (240 f) | 2375ac74 (1 f) |
| `tools/visual-check/scenes/lottie-line-scale.marey` | timeline | a840db9f | a840db9f | a840db9f | gated, equal | 2 | 0 | 1bf371c1 (96 f) | 07f88013 (240 f) | f67224b6 (1 f) |
| `tools/visual-check/scenes/lottie-opacity-flatten.marey` | timeline | 0e715d13 | 0e715d13 | 0e715d13 | gated, equal | 2 | 0 | f161836b (96 f) | 9317c9eb (240 f) | 52d89f69 (1 f) |
| `tools/visual-check/scenes/lottie-outpoint.marey` | timeline | 44e44158 | 44e44158 | 44e44158 | gated, equal | 1 | 0 | 02ff1906 (96 f) | 6fcb9399 (240 f) | c65f829b (4 f) |
| `tools/visual-check/scenes/lottie-text-ascii.marey` | timeline | text | 7d246eb7 | 7d246eb7 | none (text) | 1 | 0 | 74f0ea9c (96 f) | cb0e8c04 (240 f) | 77c2920f (30 f) |
| `tools/visual-check/scenes/lottie-text-ligature.marey` | timeline | text | 891b1041 | 891b1041 | none (text) | 1 | 0 | 4b293992 (96 f) | fb0037c9 (240 f) | fbc8c09b (30 f) |
| `tools/visual-check/scenes/lottie-text-mark.marey` | timeline | text | 35c9b639 | 35c9b639 | none (text) | 1 | 0 | d9834963 (96 f) | e30083d0 (240 f) | 7a5ef371 (30 f) |
| `tools/visual-check/scenes/lottie-text-multiline.marey` | timeline | text | 5c1c03a4 | 5c1c03a4 | none (text) | 1 | 0 | 9c9af383 (96 f) | 27bc515c (240 f) | 15510d66 (30 f) |
| `tools/visual-check/scenes/lottie-text-scaled.marey` | timeline | text | 4a88a05b | 4a88a05b | none (text) | 2 | 0 | cbdfdc8a (96 f) | 9778d116 (240 f) | 474fa94f (60 f) |
| `tools/visual-check/scenes/lottie-version-field.marey` | timeline | 28d446a7 | 28d446a7 | 28d446a7 | gated, equal | 1 | 0 | 5d5b6af5 (96 f) | 9c7b96c3 (240 f) | dd4ad07b (1 f) |
| `tools/visual-check/scenes/origin-physics.marey` | physics | text | 6e372c4a | 6e372c4a | none (text) | 1 | 4 | n/a | n/a | n/a |
| `tools/visual-check/scenes/pile.marey` | physics | 1d3fae36 | 1d3fae36 | 1d3fae36 | reported, equal | 0 | 5 | n/a | n/a | n/a |
| `tools/visual-check/scenes/ring-pulse.marey` | timeline | text | 3cc9ee05 | 3cc9ee05 | none (text) | 14 | 0 | 2e3b0b49 (96 f) | 379317cf (240 f) | indefinite |
| `tools/visual-check/scenes/spring-from.marey` | timeline | 59bc2edc | 59bc2edc | 59bc2edc | gated, equal | 4 | 0 | 1cf57981 (96 f) | 06fa7668 (240 f) | 2b17a3eb (90 f) |
| `tools/visual-check/scenes/test-card.marey` | physics | text | 48032a60 | 48032a60 | none (text) | 36 | 2 | n/a | n/a | n/a |
| `tools/visual-check/scenes/timeline-sweep.marey` | timeline | text | fd36c5cf | fd36c5cf | none (text) | 14 | 0 | 25d66615 (96 f) | e39f4cf2 (240 f) | indefinite |
| `tools/visual-check/scenes/tumble.marey` | physics | fe842e1e | fe842e1e | fe842e1e | reported, equal | 0 | 2 | n/a | n/a | n/a |
| `tools/visual-check/scenes/wave-row.marey` | timeline | text | 27bb3c14 | 27bb3c14 | none (text) | 17 | 0 | 6e3fa815 (96 f) | 8a773036 (240 f) | indefinite |

## 2. The unit sweeps (spec section 5.2)

Command, on `9aa5e08`:

```
MAREY_REQUIRE_CC=1 npx vitest run tools/c-check --reporter=verbose
```

Output (`final2/sweeps.txt`): `Test Files  8 passed (8)`,
`Tests  67 passed (67)`. Each sweep compares the C function with the
TypeScript it ports, bit for bit (any NaN matches any NaN), and prints its
size:

```
[c-check] formatted 1103422 doubles in C in 5132 ms
[c-check] sweep sin: 631634 values, 0 differ bit for bit
[c-check] sweep cos: 631634 values, 0 differ bit for bit
[c-check] sweep exp: 440436 values, 0 differ bit for bit
[c-check] sweep round: 230538 values, 0 differ bit for bit
[c-check] sweep omega: 915 values, 0 differ bit for bit
[c-check] sweep easing: 2100000 rows of (t, bounce, easing, release end)
[c-check] sweep easing: 360000 rows of (t, bounce, easing, release end)
[c-check] sweep hex floats: 50001 doubles written as literals and read back
[c-check] sweep earcut: 1058 polygons of the tracked scenes
[c-check] sweep hashFrames: 6 frame lists
```

| Sweep | Reference | Size | Differ |
|---|---|---|---|
| Number formatting (`marey_fmt_double`) | `String(x)` | 1,103,422 doubles, including integers to 2^53, subnormals, both sides of 1e21 and 1e-7, `-0`, and values one ulp either side of each (`hash.test.ts`, `formattingCorpus`) | 0 |
| `marey_sin_deg`, `marey_cos_deg` | `detMath.ts` `sinDeg`, `cosDeg` | 631,634 degrees each | 0 |
| `marey_det_exp` | `detMath.ts` `detExp` | 440,436 values over the spring's range and its edges | 0 |
| `marey_js_round` | `Math.round` | 230,538 values, ties and negative ties included, and 12 tie cases stated outright | 0 |
| `springOmega` | `easing.ts` | 915 bounces: 0 to 0.9 by 0.001, and the edges | 0 |
| The five easings and the internal `cut` and `hold`, and an out-of-range code | `evaluateEasing` | 2,100,000 rows: 7 codes, 3 release ends, 10^5 values of t | 0 |
| `spring` | `evaluateEasing` | 360,000 rows: 10^5 values of t at bounces 0, 0.25 and 0.9, and 5,000 at each other bounce and release end | 0 |
| `hexFloat` | the C compiler and `strtod` | 50,001 doubles written as C literals, compiled, and read back | 0 |
| `hashFrames` | `frameHash.ts` | 6 frame lists: empty, a group's null colour, a culled object, negative values and `-0`, ids that need JSON escapes, non-finite values and the formatting thresholds, and many frames of varied values | 0 |
| earcut | `earcut` as PixiJS exports it | 1,058 polygons of the tracked scenes, 10 special outlines, 20,000 random outlines of 3 to 14 points, 400 of 81 to 200 points | 0 |

Each size is printed by the test that compares it; a "0" is that test
passing, since each asserts that no value differs. The sweeps run in
`npm test` and again inside `check:c`.

## 3. Pixels (spec section 5.3)

Command, on `887bc2e`:

```
MAREY_REQUIRE_CC=1 npm run check:c-pixels
```

`tools/c-check/pixel-check.mjs` exports every non-text scene with
`--format png` at 30 fps for 4 s, draws frames 0, 30, 60 and 90 (seconds 0
to 3) with the C runtime's reference rasteriser (`marey_play --png`), and
compares each with the browser's frame. The metric was fixed in the spec
before any comparison: a frame passes when at least 99% of its pixels are
within 16/255 of the browser's on every channel. Beside it, not gated, the
check reports an "ink" figure: of the browser frame's pixels that differ from
the background, the share within the same tolerance. Output
(`final/pixel-check-run.txt`; per frame in `final/pixel-check.json`, which
is identical, frame for frame, to the run on `7fa5a53`):

```
frames: 628 of 628 pass (157 scenes x 4 frames; 27 of the scenes replay physics tracks)
lowest: 100.00% within tolerance (site/gallery/ripple.marey, frame 90); largest channel difference anywhere: 60
reported, not gated: of the browser frames' 32786130 non-background pixels, 100.00% are within tolerance; lowest frame 99.95% (eval/scenes-r2/fade-then-drop.marey, frame 60); 5 frames are background only
left out: 35 scenes with text (not drawn), 0 error samples (do not compile)
check:c-pixels: all passed  (929.4 s)
```

From `final/pixel-check.json`: 110 of the 278,947,200 compared pixels are
outside 16/255. The lowest frame is `ripple` frame 90, at 99.9977% (12 pixels
outside). 602 frames have every pixel within tolerance, and in 585 the
largest difference on any channel is 0. Ink agreement over the corpus is
99.99967% (32,786,022 of 32,786,130); its lowest frame is `fade-then-drop`
(`eval/scenes-r2/`) frame 60, at 99.950% (one pixel of 2,009). 27 of the
157 scenes replay physics tracks, so for them the pixels check the drawing
of replayed positions, not a simulation.

**The metric is weak on sparse scenes, and this record does not rest on it
alone.** It counts every pixel of the frame, so a frame whose objects cover
little of it passes whatever is drawn there. Measured by breaking the
rasteriser, on `7fa5a53` (`pixel-red.txt`; each file restored, `git diff
--stat` empty after each):

- **Nothing drawn at all** (`marey_raster_draw` made to return at once),
  every scene: `frames: 117 of 628 pass`. For 27 of the 157 scenes all four
  frames pass with an empty frame, among them `radial-dots`, `drop-ball`,
  `throw-arc`, the layout `ring-12` scenes and `tumble`. The ink figure
  falls to 19.61% (`reported, not gated: of the browser frames' 32786130
  non-background pixels, 19.61% are within tolerance`), and the run fails
  only because 130 scenes are dense enough for the metric to see it.
- **The pivot deleted** from the draw matrix (`marey.c` `compose`, both
  `ltx` and `lty` with `0 *` before the pivot term), `--only scenes-3b`: the
  two non-text scenes fail, but narrowly: `compound-logo` at 98.18% and
  `radial-dots` at 98.86%, against 99%. The ink agreement is 18.52%. A
  scene a little sparser would have passed with every object drawn in the
  wrong place.

So the metric shows that dense scenes are drawn right, and the last column
of the table below says, per scene, how many of its four frames the metric
would pass even if nothing were drawn. For those the ink figure is the
evidence: every frame with any ink agrees on at least 99.95% of it. The
metric was not changed; it was fixed before the comparison, and the spec
forbids moving it.

**Two of the rasteriser's rules were fitted to SwiftShader by measurement,
not derived from a source.** Vertices are rounded to 1/16 of a pixel before
coverage is tested, and the four samples of a pixel are resolved pairwise,
rounding up (`marey_raster.c` states both at their definitions). Neither was
found in a specification or in PixiJS; each was chosen because it matched
the export's software renderer more often than the alternatives
(`marey_raster.c` lists the exact-match share of each variant it tried). The
other rules follow PixiJS 8.16.0's code, which `marey_raster.c` cites rule
by rule. A hardware-GPU Chromium was not measured and could rasterise edges
differently.

Per scene and frame: the share of pixels within 16/255, then the ink
agreement ("none" for a frame that is background only); the largest channel
difference over the four frames; and how many of the four frames pass the
metric when the rasteriser draws nothing (from the run above).

| Scene | Kind | Frame 0 | Frame 30 | Frame 60 | Frame 90 | Largest difference | Frames passing with nothing drawn |
|---|---|---|---|---|---|---|---|
| `docs/media/bars-reveal.marey` | timeline | 100.000%, ink none | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 1 of 4 |
| `eval/layout/reference/L1-centred.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L1-centreline.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L1-gaps.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L1-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L2-bottom.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L2-centred.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L2-gaps.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L2-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L3-centreline.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L3-equal-gaps.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L3-left-edge.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L3-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L3-right-edge.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L4-centred.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L4-gaps.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L4-left.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L4-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L5-centred.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L5-centreline.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L5-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L5-spacing.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L6-centred.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L6-hgap.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L6-lattice.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L6-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L6-vgap.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L7-centred.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L7-columns.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L7-hgap.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L7-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L7-vgap.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L8-direction.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/layout/reference/L8-distance.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/layout/reference/L8-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/layout/reference/L8-start.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/layout/reference/L8-step.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/layout/reference/L9-distance.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L9-fifth.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L9-ok.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L9-orient.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/layout/reference/L9-step.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-3b/compound-logo.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 99.999%, ink 99.97% | 56 | 0 of 4 |
| `eval/scenes-3b/radial-dots.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-layout/A-badge-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/A-card-grid.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/A-clock-ticks.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/A-left-stack.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/A-mixed-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/A-ring-12.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-layout/A-spread-dots.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/A-stack-columns.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/A-toolbar-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/B-badge-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/B-card-grid.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/B-clock-ticks.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/B-left-stack.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/B-mixed-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/B-ring-12.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-layout/B-spread-dots.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/B-stack-columns.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/B-toolbar-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/C-badge-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/C-card-grid.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/C-clock-ticks.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/C-left-stack.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/C-mixed-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/C-ring-12.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-layout/C-spread-dots.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/C-stack-columns.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/C-toolbar-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/D-badge-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/D-card-grid.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/D-clock-ticks.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/D-left-stack.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/D-mixed-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/D-ring-12.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-layout/D-spread-dots.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/D-stack-columns.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-layout/D-toolbar-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/arc-row.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/bar-chart.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/collide-stack.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/cross-fade.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/drop-ball.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 99.98% | 60 | 4 of 4 |
| `eval/scenes-r2/fade-then-drop.marey` | physics | 100.000%, ink none | 100.000%, ink 100.00% | 100.000%, ink 99.95% | 100.000%, ink 100.00% | 60 | 4 of 4 |
| `eval/scenes-r2/freeze-mid.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-r2/grid-16.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/param-easing.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-r2/pulse-dot.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/radial-dots.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-r2/repeated-badge.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/scale-ramp.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/slide-card.marey` | timeline | 100.000%, ink none | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 1 of 4 |
| `eval/scenes-r2/spin-triangle.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-r2/stagger-bars.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes-r2/three-act.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-r2/throw-arc.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes-r2/timeline-ticks.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes/collide-stack.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes/cross-fade.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes/drop-ball.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 99.98% | 55 | 4 of 4 |
| `eval/scenes/fade-then-drop.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes/freeze-mid.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes/grid-16.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes/pulse-dot.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes/radial-dots.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `eval/scenes/repeated-badge.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes/slide-card.marey` | timeline | 100.000%, ink none | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 1 of 4 |
| `eval/scenes/spin-triangle.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 2 of 4 |
| `eval/scenes/stagger-bars.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `eval/scenes/three-act.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 2 of 4 |
| `eval/scenes/throw-arc.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `examples/starter/hello.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `site/gallery/aurora.marey` | timeline | 99.999%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 19 | 0 of 4 |
| `site/gallery/day-to-night.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `site/gallery/domino-run.marey` | physics | 99.998%, ink 100.00% | 99.998%, ink 100.00% | 99.998%, ink 100.00% | 99.998%, ink 100.00% | 48 | 0 of 4 |
| `site/gallery/fireworks.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 24 | 0 of 4 |
| `site/gallery/forest.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 99.999%, ink 100.00% | 22 | 0 of 4 |
| `site/gallery/hourglass.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `site/gallery/lighthouse.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 8 | 0 of 4 |
| `site/gallery/metronome.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 1 | 0 of 4 |
| `site/gallery/ripple.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 99.998%, ink 100.00% | 19 | 0 of 4 |
| `site/gallery/sunrise.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 2 | 0 of 4 |
| `src/examples/dusk-hills.marey` | timeline | 99.999%, ink 100.00% | 99.999%, ink 100.00% | 99.999%, ink 100.00% | 99.999%, ink 100.00% | 32 | 0 of 4 |
| `src/examples/ledges.marey` | physics | 100.000%, ink 100.00% | 99.999%, ink 99.99% | 100.000%, ink 100.00% | 99.999%, ink 99.99% | 55 | 0 of 4 |
| `src/examples/physics-pile.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 99.99% | 99.999%, ink 99.98% | 57 | 0 of 4 |
| `tools/cli-check/scenes/reduced-variant.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/cli-check/scenes/values-variant.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/fit-contain.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/fit-cover.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/fit-fill.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/fit-none.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/freeze-midair.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `tools/visual-check/scenes/freeze.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 99.99% | 100.000%, ink 99.99% | 100.000%, ink 99.99% | 57 | 0 of 4 |
| `tools/visual-check/scenes/ghost.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/idle.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `tools/visual-check/scenes/linear-motion.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/logo-freeze.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/logo.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 15 | 0 of 4 |
| `tools/visual-check/scenes/lottie-ease-handoff-yoyo.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink none | 0 | 1 of 4 |
| `tools/visual-check/scenes/lottie-ease-handoff.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 1 of 4 |
| `tools/visual-check/scenes/lottie-ease-in.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-ease-inout.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-ease-linear.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-ease-out.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-easing-halfframe.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-layer-order.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-line-caps.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-line-miter.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-line-scale.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |
| `tools/visual-check/scenes/lottie-opacity-flatten.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-outpoint.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/lottie-version-field.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/pile.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/spring-from.marey` | timeline | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 0 of 4 |
| `tools/visual-check/scenes/tumble.marey` | physics | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 100.000%, ink 100.00% | 0 | 4 of 4 |

## 4. Compilers and machines

**Windows, gcc 14.2.0.** Every C build in sections 1 to 3, 5 and 6 used
the flags above, `-Werror` included, so a single warning would have failed
it: the seven runtime units, `marey_play_scene.c`, the test drivers, and
each of the 559 headers `check:c` exported (192 at 30 fps, 160 each at 24
and 60 fps, 47 at their own length). Each unit compiled alone
(`units-gcc.txt`):

```
gcc: gcc.exe (Rev2, Built by MSYS2 project) 14.2.0
runtime/c/marey.c: exit 0 bytes of diagnostics 0
runtime/c/marey_math.c: exit 0 bytes of diagnostics 0
runtime/c/marey_hash.c: exit 0 bytes of diagnostics 0
runtime/c/marey_play.c: exit 0 bytes of diagnostics 0
runtime/c/marey_raster.c: exit 0 bytes of diagnostics 0
runtime/c/marey_earcut.c: exit 0 bytes of diagnostics 0
runtime/c/marey_png.c: exit 0 bytes of diagnostics 0
marey_play_scene.c without a scene: exit 1
runtime/c/marey_play_scene.c:20:2: error: #error "Define MAREY_SCENE_HEADER as the scene header to play, quoted: -DMAREY_SCENE_HEADER='\"logo.h\"'"
...
```

The last is `marey_play_scene.c` refusing, as designed, to build without a
scene.

**Linux, gcc 13.3.0 and clang 18.1.3, in a container.** The script
(`linux-run.sh`, kept with the raw output) compiles each runtime unit alone
with both compilers and the flags above, then runs `check:c` with gcc, then
with `MAREY_CC=clang`, then `resources.mjs`, all under
`MAREY_REQUIRE_CC=1`.

The first run, on `7fa5a53` (`linux/run.txt`), found a defect. gcc refused
one unit:

```
...
== gcc runtime/c/marey_earcut.c: exit 1 diagnostics 320 bytes
runtime/c/marey_earcut.c: In function ‘marey_earcut’:
runtime/c/marey_earcut.c:380:24: error: comparison is always false due to limited range of data type [-Werror=type-limits]
  380 |   if ((unsigned long)n > (unsigned long)LONG_MAX) return -1;
      |                        ^
cc1: all warnings being treated as errors
...
```

so `check:c` with gcc stopped before any scene. clang compiled every unit
and its `check:c` passed. `long` is 64 bits on Linux and 32 bits on
Windows, which is why the Windows build never saw the warning. CI builds
with Ubuntu's gcc, so its test, pack and C steps would all have failed.
`887bc2e` fixes it (the commits above).

The second run, on `9aa5e08` (`linux2/run.txt`):

```
...
== gcc runtime/c/marey.c: exit 0 diagnostics 0 bytes
... (each of the seven units: exit 0, 0 bytes, with gcc and with clang)
...
== check:c with gcc
...
marey_math.o undefined symbols: __stack_chk_fail, floor, fmod, sqrt
marey.o undefined symbols: __stack_chk_fail, marey_cos_deg, marey_evaluate_easing, marey_js_round, marey_release_end_of, marey_sin_deg, memset
unit checks (vitest run tools/c-check, MAREY_REQUIRE_CC=1): exit 0
  Test Files  8 passed (8)
  Tests  67 passed (67)
...
gated, export hash: 192 of 192 scenes match (160 timeline-only, 32 physics)
gated, closed table: 130 of 130 timeline-only hashed scenes match
reported, closed table: 25 of 27 physics hashed scenes match (not gated)
...
extra plans: 367 of 367 match (24 and 60 fps, own length; 113 scenes have no own length)
objects: 7482 evaluated, 484 replayed from tracks
...
check:c: all passed  (72.7 s)
...
== check:c with clang
...
marey_math.o undefined symbols: floor, fmod, sqrt
marey.o undefined symbols: marey_cos_deg, marey_evaluate_easing, marey_js_round, marey_release_end_of, marey_sin_deg, memset
unit checks (vitest run tools/c-check, MAREY_REQUIRE_CC=1): exit 0
  Test Files  8 passed (8)
  Tests  66 passed | 1 skipped (67)
...
gated, export hash: 192 of 192 scenes match (160 timeline-only, 32 physics)
gated, closed table: 130 of 130 timeline-only hashed scenes match
reported, closed table: 25 of 27 physics hashed scenes match (not gated)
...
extra plans: 367 of 367 match (24 and 60 fps, own length; 113 scenes have no own length)
objects: 7482 evaluated, 484 replayed from tracks
...
check:c: all passed  (73.1 s)
...
```

The one test clang skips is the x87 guard's, which needs gcc's
`-mfpmath=387` to provoke (`math.test.ts`: "needs gcc on an x86 host").
gcc and clang give the same C hash on every scene and every plan
(`linux-gcc-check-c.json` and `linux-clang-check-c.json`, compared row by
row). Against the Windows run of section 1, every hash at every plan is the
same except one physics scene's (below, "What this does not show").

**CI.** The CI job cannot have run yet: the branch has not been pushed, and
the project's flow merges into `main` and then pushes. The job is
`.github/workflows/ci.yml`'s `check` job on `ubuntu-latest`, with Node 22.
Its steps that touch the C runtime:

```
- name: Test suite
  run: npm test
  env:
    MAREY_REQUIRE_CC: "1"
...
- name: Package builds, packs and installs
  run: npm run check:pack
  env:
    MAREY_REQUIRE_CC: "1"
- name: marey export, every canonical scene and format, twice
  run: npm run build:export-page && npm run build:cli && npm run check:export
- name: The C runtime matches the reference hash on every scene
  run: npm run check:c
  env:
    MAREY_REQUIRE_CC: "1"
```

It uses the runner's own gcc and `nm`, and `MAREY_REQUIRE_CC=1` makes a
missing compiler fail each step instead of skipping it.

The first run on `main` after the merge, CI run
[47178537941](https://github.com/mkepg/marey/actions/runs/47178537941) on
`ac8dceb`, passed every step, including the Test suite (the C unit checks with
`MAREY_REQUIRE_CC=1`), the package build and the C corpus. Its `check:c`
summary:

```
gated, export hash: 192 of 192 scenes match (160 timeline-only, 32 physics)
gated, closed table: 130 of 130 timeline-only hashed scenes match
reported, closed table: 25 of 27 physics hashed scenes match (not gated)
extra plans: 367 of 367 match (24 and 60 fps, own length; 113 scenes have no own length)
objects: 7482 evaluated, 484 replayed from tracks
check:c: all passed  (145.8 s)
```

## 5. Resource figures

Command (after `npm run build:export-page && npm run build:cli`), on the
tree that keeps a spring's natural frequency in its runner (above):

```
node tools/c-check/resources.mjs
```

It exports every tracked scene with `--format c` at 30 fps for 4 s, the plan
of section 1, and builds each header with a small program that prints, from
the C side, the header's counts, the bytes of its constant data and the
storage a player needs, on the ABI of the compiler that builds it. The run
fails when the C side's counts differ from those the export printed, or
`MAREY_STORAGE_SIZE` from `marey_storage_size`. A median of the 192 scenes
is the mean of the middle two. Output (`final3/resources-run.txt`; rows in
`final3/resources.json`). Against the runs on `887bc2e` and `7fa5a53`, which
were identical, every scene's counts, header bytes and data bytes are the
same, and its storage is 8 bytes more per animation:

```
compiler: cc (cc (Rev2, Built by MSYS2 project) 14.2.0)  target: x86_64-w64-mingw32  flags: -std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off
sizeof: pointer 8, marey_scene 128, marey_object 184, marey_animation 96, marey_step 12, marey_point 16, marey_track_frame 56, marey_runner 104, marey_node 64, marey_player 64
scenes: 192, exported at 30 fps for 4 s
...
header bytes: median 6806, largest 2977526 (site/gallery/hourglass.marey)
data bytes: median 2521, largest 1654809 (site/gallery/hourglass.marey)
storage bytes: median 576, largest 656020 (site/gallery/fireworks.marey)
resources: all 192 measured  (46.0 s)
```

What each figure is:

- **Header** is the size of the `.h` file the export wrote, in bytes of
  source text.
- **Scene data** is what the header compiles to: `sizeof(marey_scene)`, each
  array as its count times `sizeof` of its element (the size of the array the
  header declares), and the bytes of every string it points to (the scene's
  name, each object's id and each text's content, with their NULs). On a
  device this is what goes in flash. The compiler may merge equal strings and
  pad the arrays, so the linked size can differ by a little.
- **Player storage** is `MAREY_STORAGE_SIZE(<NAME>_OBJECT_COUNT,
  <NAME>_ANIMATION_COUNT)`: the RAM `marey_init` needs, `animations * (104 +
  4) + objects * 64` bytes on this ABI. It equals `marey_storage_size(&scene)`
  for every scene. A `marey_player` (64 bytes) comes on top, and the caller's
  `MAREY_STORAGE_CELLS` array rounds the storage up to whole 8-byte cells.
- **Track frames** are tracks times the plan's 120 frames; each is a
  56-byte `marey_track_frame`. They grow with the export's length: the
  hourglass's 228 tracks are 1,532,160 of its 1,654,809 bytes of data here,
  at 4 s.

The figures are this ABI's (x86-64, 8-byte pointers). On Linux with gcc
13.3 (`x86_64-linux-gnu`, also 8-byte pointers), measured on `9aa5e08`
with the 96-byte runner, every `sizeof` and every scene's counts, data bytes
and storage were the same; only toy-box's header size differed, because its
tracks hold a different simulation (section 4). Measured again there on
`4e1541a`, with the 104-byte runner, the rows are the same again (section 7).

The resources script's own checks, each run red on `7fa5a53`
(`resources-red.txt`):

```
=== (a) --only no-such-scene
scenes: 0 matching 'no-such-scene', exported at 30 fps for 4 s
FAIL  no scene to measure
resources: 1 failed  (1.0 s)
exit 1
=== (b) marey_storage_size returns 8 bytes more (runtime/c/marey.c)
FAIL  site/gallery/sunrise.marey  ...  storage 9436 B
      MAREY_STORAGE_SIZE is 9436, marey_storage_size 9444
resources: 1 failed  (1.7 s)
exit 1
restored: []
=== (c) the header's step-count macro one more than its steps (src/compiler/export/cHeader.ts), export page and CLI rebuilt
FAIL  site/gallery/sunrise.marey  ...  steps 1 ...
      steps: the header holds 1, the export printed 0
resources: 1 failed  (1.6 s)
exit 1
restored: []
```

After (c) the export page and CLI were rebuilt from the restored file, and
the same command passed.

**The core's undefined symbols.** `check:c` builds `marey.o` and
`marey_math.o` from the core's two units and lists what each references
with `nm -u` (section 1's output):

```
marey_math.o undefined symbols: floor, fmod, sqrt
marey.o undefined symbols: marey_cos_deg, marey_evaluate_easing, marey_js_round, marey_release_end_of, marey_sin_deg, marey_spring_omega, memset
```

That is the run after the spring fix (`final3/check-c.txt`); section 1's,
before it, lacks `marey_spring_omega`. `marey_math.o` takes three functions
from libm, all exact or correctly rounded under IEEE-754; the allowlist
admits five (`sqrt`, `fmod`, `floor`, `trunc`, `fabs`), and `trunc` and
`fabs` are not referenced by this build.
`marey.o` takes `memset`, which the compiler emits for a zeroed initialiser,
and six functions `marey_math.o` defines. Neither references `malloc`,
`printf` or any other libc function, and neither references `sin`, `cos` or
`exp`. Ubuntu's gcc also inserts `__stack_chk_fail`, its stack protector
(section 4), which the allowlist admits by name as a toolchain symbol;
clang on the same system does not.

Per scene: the header's counts, the header's size, the scene data and the
player storage, at 30 fps for 4 s on this ABI.

| Scene | Objects | Animations | Steps | Points | Tracks | Track frames | Header (B) | Scene data (B) | Player storage (B) |
|---|---|---|---|---|---|---|---|---|---|
| `docs/media/bars-reveal.marey` | 7 | 7 | 0 | 0 | 0 | 0 | 6765 | 2177 | 1204 |
| `docs/research/2026-09-24-export-quality-probes/edge-band/text-stem.marey` | 1 | 0 | 0 | 0 | 0 | 0 | 1598 | 330 | 64 |
| `eval/layout/reference/L1-centred.marey` | 6 | 0 | 0 | 0 | 0 | 0 | 3972 | 1321 | 384 |
| `eval/layout/reference/L1-centreline.marey` | 6 | 0 | 0 | 0 | 0 | 0 | 3971 | 1321 | 384 |
| `eval/layout/reference/L1-gaps.marey` | 6 | 0 | 0 | 0 | 0 | 0 | 3971 | 1321 | 384 |
| `eval/layout/reference/L1-ok.marey` | 6 | 0 | 0 | 0 | 0 | 0 | 3971 | 1321 | 384 |
| `eval/layout/reference/L2-bottom.marey` | 4 | 0 | 0 | 0 | 0 | 0 | 3027 | 925 | 256 |
| `eval/layout/reference/L2-centred.marey` | 4 | 0 | 0 | 0 | 0 | 0 | 3027 | 925 | 256 |
| `eval/layout/reference/L2-gaps.marey` | 4 | 0 | 0 | 0 | 0 | 0 | 3028 | 925 | 256 |
| `eval/layout/reference/L2-ok.marey` | 4 | 0 | 0 | 0 | 0 | 0 | 3027 | 925 | 256 |
| `eval/layout/reference/L3-centreline.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3372 | 1113 | 320 |
| `eval/layout/reference/L3-equal-gaps.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3372 | 1113 | 320 |
| `eval/layout/reference/L3-left-edge.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3371 | 1113 | 320 |
| `eval/layout/reference/L3-ok.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3372 | 1113 | 320 |
| `eval/layout/reference/L3-right-edge.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3372 | 1113 | 320 |
| `eval/layout/reference/L4-centred.marey` | 3 | 0 | 0 | 0 | 0 | 0 | 2557 | 727 | 192 |
| `eval/layout/reference/L4-gaps.marey` | 3 | 0 | 0 | 0 | 0 | 0 | 2556 | 727 | 192 |
| `eval/layout/reference/L4-left.marey` | 3 | 0 | 0 | 0 | 0 | 0 | 2556 | 727 | 192 |
| `eval/layout/reference/L4-ok.marey` | 3 | 0 | 0 | 0 | 0 | 0 | 2556 | 727 | 192 |
| `eval/layout/reference/L5-centred.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7880 | 3148 | 960 |
| `eval/layout/reference/L5-centreline.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7878 | 3148 | 960 |
| `eval/layout/reference/L5-ok.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7878 | 3148 | 960 |
| `eval/layout/reference/L5-spacing.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7878 | 3148 | 960 |
| `eval/layout/reference/L6-centred.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6782 | 2499 | 768 |
| `eval/layout/reference/L6-hgap.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6766 | 2499 | 768 |
| `eval/layout/reference/L6-lattice.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6763 | 2499 | 768 |
| `eval/layout/reference/L6-ok.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6762 | 2499 | 768 |
| `eval/layout/reference/L6-vgap.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6762 | 2499 | 768 |
| `eval/layout/reference/L7-centred.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 8229 | 3202 | 960 |
| `eval/layout/reference/L7-columns.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6788 | 2499 | 768 |
| `eval/layout/reference/L7-hgap.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 8228 | 3202 | 960 |
| `eval/layout/reference/L7-ok.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 8228 | 3202 | 960 |
| `eval/layout/reference/L7-vgap.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 8228 | 3202 | 960 |
| `eval/layout/reference/L8-direction.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6583 | 2487 | 768 |
| `eval/layout/reference/L8-distance.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6583 | 2487 | 768 |
| `eval/layout/reference/L8-ok.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6583 | 2487 | 768 |
| `eval/layout/reference/L8-start.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6583 | 2487 | 768 |
| `eval/layout/reference/L8-step.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6605 | 2487 | 768 |
| `eval/layout/reference/L9-distance.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30583 | 12003 | 3840 |
| `eval/layout/reference/L9-fifth.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30583 | 12003 | 3840 |
| `eval/layout/reference/L9-ok.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30583 | 12003 | 3840 |
| `eval/layout/reference/L9-orient.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30581 | 12003 | 3840 |
| `eval/layout/reference/L9-step.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30583 | 12003 | 3840 |
| `eval/scenes-3b/bar-chart.marey` | 9 | 0 | 0 | 2 | 0 | 0 | 5513 | 1946 | 576 |
| `eval/scenes-3b/compound-logo.marey` | 4 | 0 | 0 | 0 | 1 | 120 | 15096 | 7652 | 256 |
| `eval/scenes-3b/radial-dots.marey` | 13 | 0 | 0 | 0 | 0 | 0 | 7036 | 2684 | 832 |
| `eval/scenes-3b/timeline-ticks.marey` | 13 | 0 | 0 | 24 | 0 | 0 | 8137 | 3091 | 832 |
| `eval/scenes-layout/A-badge-row.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7878 | 3148 | 960 |
| `eval/scenes-layout/A-card-grid.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6806 | 2521 | 768 |
| `eval/scenes-layout/A-clock-ticks.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30583 | 12003 | 3840 |
| `eval/scenes-layout/A-left-stack.marey` | 3 | 0 | 0 | 0 | 0 | 0 | 2542 | 721 | 192 |
| `eval/scenes-layout/A-mixed-row.marey` | 4 | 0 | 0 | 0 | 0 | 0 | 3024 | 925 | 256 |
| `eval/scenes-layout/A-ring-12.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6607 | 2499 | 768 |
| `eval/scenes-layout/A-spread-dots.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3372 | 1113 | 320 |
| `eval/scenes-layout/A-stack-columns.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 8228 | 3202 | 960 |
| `eval/scenes-layout/A-toolbar-row.marey` | 6 | 0 | 0 | 0 | 0 | 0 | 3959 | 1315 | 384 |
| `eval/scenes-layout/B-badge-row.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7878 | 3148 | 960 |
| `eval/scenes-layout/B-card-grid.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6806 | 2521 | 768 |
| `eval/scenes-layout/B-clock-ticks.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30583 | 12003 | 3840 |
| `eval/scenes-layout/B-left-stack.marey` | 3 | 0 | 0 | 0 | 0 | 0 | 2544 | 721 | 192 |
| `eval/scenes-layout/B-mixed-row.marey` | 4 | 0 | 0 | 0 | 0 | 0 | 3024 | 925 | 256 |
| `eval/scenes-layout/B-ring-12.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6607 | 2499 | 768 |
| `eval/scenes-layout/B-spread-dots.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3372 | 1113 | 320 |
| `eval/scenes-layout/B-stack-columns.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 8090 | 3133 | 960 |
| `eval/scenes-layout/B-toolbar-row.marey` | 6 | 0 | 0 | 0 | 0 | 0 | 3959 | 1315 | 384 |
| `eval/scenes-layout/C-badge-row.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7878 | 3148 | 960 |
| `eval/scenes-layout/C-card-grid.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6806 | 2521 | 768 |
| `eval/scenes-layout/C-clock-ticks.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30583 | 12003 | 3840 |
| `eval/scenes-layout/C-left-stack.marey` | 3 | 0 | 0 | 0 | 0 | 0 | 2543 | 721 | 192 |
| `eval/scenes-layout/C-mixed-row.marey` | 4 | 0 | 0 | 0 | 0 | 0 | 3024 | 925 | 256 |
| `eval/scenes-layout/C-ring-12.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6583 | 2487 | 768 |
| `eval/scenes-layout/C-spread-dots.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3372 | 1113 | 320 |
| `eval/scenes-layout/C-stack-columns.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6831 | 2521 | 768 |
| `eval/scenes-layout/C-toolbar-row.marey` | 6 | 0 | 0 | 0 | 0 | 0 | 3959 | 1315 | 384 |
| `eval/scenes-layout/D-badge-row.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7878 | 3148 | 960 |
| `eval/scenes-layout/D-card-grid.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6806 | 2521 | 768 |
| `eval/scenes-layout/D-clock-ticks.marey` | 60 | 0 | 0 | 0 | 0 | 0 | 30583 | 12003 | 3840 |
| `eval/scenes-layout/D-left-stack.marey` | 3 | 0 | 0 | 0 | 0 | 0 | 2544 | 721 | 192 |
| `eval/scenes-layout/D-mixed-row.marey` | 4 | 0 | 0 | 0 | 0 | 0 | 3027 | 925 | 256 |
| `eval/scenes-layout/D-ring-12.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6583 | 2487 | 768 |
| `eval/scenes-layout/D-spread-dots.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3372 | 1113 | 320 |
| `eval/scenes-layout/D-stack-columns.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 8090 | 3133 | 960 |
| `eval/scenes-layout/D-toolbar-row.marey` | 6 | 0 | 0 | 0 | 0 | 0 | 3959 | 1315 | 384 |
| `eval/scenes-r2/arc-row.marey` | 20 | 0 | 0 | 0 | 0 | 0 | 10522 | 4043 | 1280 |
| `eval/scenes-r2/bar-chart.marey` | 8 | 0 | 0 | 2 | 0 | 0 | 5008 | 1725 | 512 |
| `eval/scenes-r2/collide-stack.marey` | 4 | 0 | 0 | 0 | 4 | 480 | 41732 | 27793 | 256 |
| `eval/scenes-r2/cross-fade.marey` | 2 | 2 | 0 | 0 | 0 | 0 | 2775 | 722 | 344 |
| `eval/scenes-r2/drop-ball.marey` | 2 | 0 | 0 | 2 | 1 | 120 | 13570 | 7276 | 128 |
| `eval/scenes-r2/fade-then-drop.marey` | 1 | 0 | 0 | 0 | 1 | 120 | 13225 | 7049 | 64 |
| `eval/scenes-r2/fade-title.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 1995 | 431 | 172 |
| `eval/scenes-r2/freeze-mid.marey` | 3 | 0 | 0 | 0 | 3 | 360 | 32312 | 20881 | 192 |
| `eval/scenes-r2/grid-16.marey` | 16 | 0 | 0 | 0 | 0 | 0 | 8659 | 3285 | 1024 |
| `eval/scenes-r2/param-easing.marey` | 8 | 4 | 0 | 0 | 0 | 0 | 5866 | 2093 | 944 |
| `eval/scenes-r2/pulse-dot.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 1995 | 423 | 172 |
| `eval/scenes-r2/radial-dots.marey` | 12 | 0 | 0 | 0 | 0 | 0 | 6473 | 2475 | 768 |
| `eval/scenes-r2/repeated-badge.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7894 | 3148 | 960 |
| `eval/scenes-r2/scale-ramp.marey` | 9 | 0 | 0 | 0 | 0 | 0 | 5151 | 1897 | 576 |
| `eval/scenes-r2/slide-card.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 1997 | 424 | 172 |
| `eval/scenes-r2/spin-triangle.marey` | 2 | 1 | 0 | 3 | 0 | 0 | 2584 | 682 | 236 |
| `eval/scenes-r2/stagger-bars.marey` | 10 | 10 | 0 | 0 | 0 | 0 | 9137 | 3053 | 1720 |
| `eval/scenes-r2/three-act.marey` | 1 | 0 | 0 | 0 | 1 | 120 | 15542 | 7050 | 64 |
| `eval/scenes-r2/throw-arc.marey` | 1 | 0 | 0 | 0 | 1 | 120 | 13786 | 7048 | 64 |
| `eval/scenes-r2/timeline-ticks.marey` | 15 | 0 | 0 | 30 | 0 | 0 | 9300 | 3582 | 960 |
| `eval/scenes/arc-row.marey` | 21 | 0 | 0 | 0 | 0 | 0 | 11149 | 4247 | 1344 |
| `eval/scenes/bar-chart.marey` | 9 | 0 | 0 | 2 | 0 | 0 | 5499 | 1939 | 576 |
| `eval/scenes/collide-stack.marey` | 5 | 0 | 0 | 2 | 4 | 480 | 43452 | 28021 | 320 |
| `eval/scenes/cross-fade.marey` | 2 | 2 | 0 | 0 | 0 | 0 | 2775 | 722 | 344 |
| `eval/scenes/drop-ball.marey` | 2 | 0 | 0 | 2 | 1 | 120 | 14452 | 7276 | 128 |
| `eval/scenes/fade-then-drop.marey` | 2 | 0 | 0 | 2 | 1 | 120 | 12200 | 7277 | 128 |
| `eval/scenes/fade-title.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 1993 | 431 | 172 |
| `eval/scenes/freeze-mid.marey` | 3 | 0 | 0 | 0 | 3 | 360 | 34400 | 20881 | 192 |
| `eval/scenes/grid-16.marey` | 16 | 0 | 0 | 0 | 0 | 0 | 8711 | 3317 | 1024 |
| `eval/scenes/param-easing.marey` | 16 | 4 | 0 | 8 | 0 | 0 | 10118 | 3885 | 1456 |
| `eval/scenes/pulse-dot.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 1971 | 423 | 172 |
| `eval/scenes/radial-dots.marey` | 13 | 0 | 0 | 0 | 0 | 0 | 6922 | 2672 | 832 |
| `eval/scenes/repeated-badge.marey` | 15 | 0 | 0 | 0 | 0 | 0 | 7816 | 3118 | 960 |
| `eval/scenes/scale-ramp.marey` | 10 | 0 | 0 | 0 | 0 | 0 | 5632 | 2104 | 640 |
| `eval/scenes/slide-card.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 1997 | 424 | 172 |
| `eval/scenes/spin-triangle.marey` | 1 | 1 | 0 | 3 | 0 | 0 | 2154 | 476 | 172 |
| `eval/scenes/stagger-bars.marey` | 10 | 10 | 0 | 0 | 0 | 0 | 9167 | 3053 | 1720 |
| `eval/scenes/three-act.marey` | 1 | 0 | 0 | 0 | 1 | 120 | 15719 | 7049 | 64 |
| `eval/scenes/throw-arc.marey` | 2 | 0 | 0 | 2 | 1 | 120 | 14410 | 7276 | 128 |
| `eval/scenes/timeline-ticks.marey` | 16 | 0 | 0 | 30 | 0 | 0 | 9782 | 3793 | 1024 |
| `examples/starter/hello.marey` | 2 | 2 | 0 | 0 | 0 | 0 | 2760 | 713 | 344 |
| `site/gallery/aurora.marey` | 259 | 189 | 2 | 1064 | 0 | 0 | 230749 | 88993 | 36988 |
| `site/gallery/bakery-sign.marey` | 27 | 9 | 0 | 19 | 0 | 0 | 17418 | 6746 | 2700 |
| `site/gallery/day-to-night.marey` | 86 | 152 | 132 | 200 | 0 | 0 | 96944 | 36682 | 21920 |
| `site/gallery/domino-run.marey` | 241 | 41 | 16 | 137 | 22 | 2640 | 351922 | 202784 | 19852 |
| `site/gallery/easing-race.marey` | 157 | 49 | 0 | 96 | 0 | 0 | 92562 | 37280 | 15340 |
| `site/gallery/fireworks.marey` | 1396 | 5247 | 2497 | 1960 | 0 | 0 | 2474977 | 853294 | 656020 |
| `site/gallery/forest.marey` | 527 | 202 | 120 | 684 | 0 | 0 | 345984 | 142355 | 55544 |
| `site/gallery/hourglass.marey` | 500 | 70 | 63 | 750 | 228 | 27360 | 2977526 | 1654809 | 39560 |
| `site/gallery/lighthouse.marey` | 302 | 77 | 40 | 1457 | 0 | 0 | 211672 | 92385 | 27644 |
| `site/gallery/metronome.marey` | 89 | 20 | 0 | 78 | 0 | 0 | 51372 | 20843 | 7856 |
| `site/gallery/orrery.marey` | 177 | 15 | 0 | 75 | 0 | 0 | 93296 | 39017 | 12948 |
| `site/gallery/plinko.marey` | 333 | 62 | 0 | 26 | 77 | 9240 | 865686 | 590332 | 28008 |
| `site/gallery/postcard.marey` | 88 | 11 | 0 | 206 | 0 | 0 | 54076 | 22071 | 6820 |
| `site/gallery/ripple.marey` | 1358 | 4047 | 2029 | 0 | 0 | 0 | 1982536 | 688465 | 523988 |
| `site/gallery/set-sail.marey` | 60 | 7 | 0 | 103 | 0 | 0 | 34786 | 14256 | 4596 |
| `site/gallery/spring-cards.marey` | 12 | 18 | 0 | 0 | 0 | 0 | 12831 | 4304 | 2712 |
| `site/gallery/sunrise.marey` | 99 | 31 | 0 | 0 | 0 | 0 | 56411 | 22608 | 9684 |
| `site/gallery/title-card.marey` | 36 | 42 | 31 | 38 | 0 | 0 | 33074 | 12418 | 6840 |
| `site/gallery/toy-box.marey` | 267 | 13 | 5 | 184 | 25 | 3000 | 433555 | 225756 | 18492 |
| `src/examples/bar-chart-reveal.marey` | 23 | 14 | 0 | 2 | 0 | 0 | 16614 | 6101 | 2984 |
| `src/examples/dusk-hills.marey` | 88 | 46 | 0 | 255 | 0 | 0 | 64736 | 26888 | 10600 |
| `src/examples/ledges.marey` | 37 | 0 | 0 | 0 | 31 | 3720 | 395576 | 215801 | 2368 |
| `src/examples/logo-reveal.marey` | 10 | 11 | 5 | 15 | 0 | 0 | 9787 | 3475 | 1828 |
| `src/examples/physics-pile.marey` | 28 | 0 | 0 | 21 | 28 | 3360 | 324284 | 194163 | 1792 |
| `tools/cli-check/scenes/reduced-variant.marey` | 1 | 2 | 0 | 0 | 0 | 0 | 2290 | 520 | 280 |
| `tools/cli-check/scenes/values-variant.marey` | 2 | 1 | 0 | 0 | 0 | 0 | 2431 | 617 | 236 |
| `tools/share-image/share-image.marey` | 58 | 0 | 0 | 95 | 0 | 0 | 32733 | 13713 | 3712 |
| `tools/visual-check/scenes/bars-reveal.marey` | 9 | 7 | 0 | 2 | 0 | 0 | 7858 | 2620 | 1332 |
| `tools/visual-check/scenes/color-sequence.marey` | 4 | 5 | 2 | 2 | 0 | 0 | 4810 | 1462 | 796 |
| `tools/visual-check/scenes/fit-contain.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3474 | 1124 | 320 |
| `tools/visual-check/scenes/fit-cover.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3472 | 1124 | 320 |
| `tools/visual-check/scenes/fit-fill.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3471 | 1124 | 320 |
| `tools/visual-check/scenes/fit-none.marey` | 5 | 0 | 0 | 0 | 0 | 0 | 3471 | 1124 | 320 |
| `tools/visual-check/scenes/freeze-midair.marey` | 1 | 0 | 0 | 0 | 1 | 120 | 10388 | 7047 | 64 |
| `tools/visual-check/scenes/freeze.marey` | 5 | 0 | 0 | 0 | 5 | 600 | 64541 | 34713 | 320 |
| `tools/visual-check/scenes/ghost.marey` | 2 | 0 | 0 | 0 | 1 | 120 | 14386 | 7244 | 128 |
| `tools/visual-check/scenes/hello-face.marey` | 47 | 25 | 13 | 61 | 24 | 2880 | 344417 | 174372 | 5708 |
| `tools/visual-check/scenes/idle.marey` | 1 | 0 | 0 | 0 | 1 | 120 | 11557 | 7048 | 64 |
| `tools/visual-check/scenes/linear-motion.marey` | 2 | 2 | 0 | 0 | 0 | 0 | 2753 | 715 | 344 |
| `tools/visual-check/scenes/logo-freeze.marey` | 3 | 0 | 0 | 0 | 1 | 120 | 13670 | 7450 | 192 |
| `tools/visual-check/scenes/logo.marey` | 5 | 0 | 0 | 0 | 2 | 240 | 27475 | 14568 | 320 |
| `tools/visual-check/scenes/lottie-ease-handoff-yoyo.marey` | 1 | 0 | 0 | 0 | 1 | 120 | 11654 | 7047 | 64 |
| `tools/visual-check/scenes/lottie-ease-handoff.marey` | 1 | 0 | 0 | 0 | 1 | 120 | 11666 | 7047 | 64 |
| `tools/visual-check/scenes/lottie-ease-in.marey` | 1 | 2 | 0 | 0 | 0 | 0 | 2288 | 519 | 280 |
| `tools/visual-check/scenes/lottie-ease-inout.marey` | 1 | 2 | 0 | 0 | 0 | 0 | 2296 | 519 | 280 |
| `tools/visual-check/scenes/lottie-ease-linear.marey` | 1 | 2 | 0 | 0 | 0 | 0 | 2296 | 519 | 280 |
| `tools/visual-check/scenes/lottie-ease-out.marey` | 1 | 2 | 0 | 0 | 0 | 0 | 2290 | 519 | 280 |
| `tools/visual-check/scenes/lottie-easing-halfframe.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 2026 | 425 | 172 |
| `tools/visual-check/scenes/lottie-layer-order.marey` | 2 | 0 | 0 | 0 | 0 | 0 | 2083 | 524 | 128 |
| `tools/visual-check/scenes/lottie-line-caps.marey` | 2 | 0 | 0 | 6 | 0 | 0 | 2344 | 624 | 128 |
| `tools/visual-check/scenes/lottie-line-miter.marey` | 2 | 0 | 0 | 6 | 0 | 0 | 2452 | 624 | 128 |
| `tools/visual-check/scenes/lottie-line-scale.marey` | 2 | 0 | 0 | 4 | 0 | 0 | 2322 | 588 | 128 |
| `tools/visual-check/scenes/lottie-opacity-flatten.marey` | 2 | 0 | 0 | 0 | 0 | 0 | 2023 | 523 | 128 |
| `tools/visual-check/scenes/lottie-outpoint.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 2026 | 425 | 172 |
| `tools/visual-check/scenes/lottie-text-ascii.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 2004 | 434 | 172 |
| `tools/visual-check/scenes/lottie-text-ligature.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 2003 | 434 | 172 |
| `tools/visual-check/scenes/lottie-text-mark.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 2032 | 438 | 172 |
| `tools/visual-check/scenes/lottie-text-multiline.marey` | 1 | 1 | 0 | 0 | 0 | 0 | 2010 | 439 | 172 |
| `tools/visual-check/scenes/lottie-text-scaled.marey` | 2 | 3 | 2 | 0 | 0 | 0 | 3205 | 848 | 452 |
| `tools/visual-check/scenes/lottie-version-field.marey` | 1 | 0 | 0 | 0 | 0 | 0 | 1589 | 325 | 64 |
| `tools/visual-check/scenes/origin-physics.marey` | 5 | 0 | 0 | 0 | 4 | 480 | 56947 | 28009 | 320 |
| `tools/visual-check/scenes/pile.marey` | 5 | 0 | 0 | 0 | 5 | 600 | 64984 | 34713 | 320 |
| `tools/visual-check/scenes/ring-pulse.marey` | 14 | 12 | 0 | 0 | 0 | 0 | 11825 | 4043 | 2192 |
| `tools/visual-check/scenes/spring-from.marey` | 4 | 8 | 2 | 3 | 0 | 0 | 5939 | 1758 | 1120 |
| `tools/visual-check/scenes/test-card.marey` | 38 | 17 | 0 | 7 | 2 | 240 | 51136 | 22950 | 4268 |
| `tools/visual-check/scenes/timeline-sweep.marey` | 14 | 1 | 0 | 26 | 0 | 0 | 9090 | 3418 | 1004 |
| `tools/visual-check/scenes/tumble.marey` | 2 | 0 | 0 | 3 | 2 | 240 | 26389 | 14012 | 128 |
| `tools/visual-check/scenes/wave-row.marey` | 17 | 15 | 0 | 2 | 0 | 0 | 14318 | 4965 | 2708 |

## 6. The checks

### 6.1 Every new refusal fails its tests when disabled

Command, on `9aa5e08`:

```
node tools/c-check/revert-check.mjs
```

For each refusal Phase 10D added, the script disables it in place (`false
&&` or `0 &&` in front of its condition, so the file still compiles under
`-Werror` and no parameter becomes unused), runs the tests that cover it,
prints what went red, and restores the file byte for byte (`git diff --stat`
empty after each). The export group runs `cHeader.test.ts`,
`exportPage/main.test.ts`, `exportDriver.test.ts`, `exportArgs.test.ts` and
`tools/c-check/cheader.test.ts` (84 tests); the runtime group runs
`vitest run tools/c-check` (67 tests), with `MAREY_REQUIRE_CC=1`. Output
(`final2/revert-check.txt`):

```
=== export: unbroken, exit 0; Tests 84 passed (84)
...
=== export: after every restore, exit 0; Tests 84 passed (84)
=== runtime: unbroken, exit 0; Tests 67 passed (67)
...
=== runtime: after every restore, exit 0; Tests 67 passed (67)

revert-check: 27 of 27 mutations went red; 1 guarded nothing reachable and stayed green
```

| Refusal | Disabled in | Red |
|---|---|---|
| A number C cannot hold (NaN, an infinity) | `cHeader.ts` `hexFloat` | `× refuses NaN and the infinities`: `expected [Function] to throw an error` |
| A lone high surrogate | `cHeader.ts` `utf8` | `× refuses a string C cannot hold: past 4095 bytes, with a lone surrogate, or with U+0000`: `expected [Function] to throw an error` |
| A lone low surrogate | `cHeader.ts` `utf8` | the same test, the same message |
| U+0000 in a string | `cHeader.ts` `utf8` | the same test, the same message |
| A string longer than 4095 bytes | `cHeader.ts` `renderCHeader` | the same test, the same message |
| An identifier that is not C | `cHeader.ts` `renderCHeader` | `× refuses an identifier that is not one`: `expected [Function] to throw an error` |
| A physics scene without sampled frames | `cHeader.ts` `layoutCScene` | `× refuses a scene with physics when it is given no frames, or frames of another plan`: `expected [Function] to throw error including '[export] The scene has physics, so it…' but got 'Cannot read properties of undefined (…'` |
| Sampled frames that are not the plan's count | `cHeader.ts` `layoutCScene` | the same test: `expected [Function] to throw an error` |
| A frame without a tracked object's snapshot | `cHeader.ts` `layoutCScene` | `× refuses frames that lack a snapshot of an object it writes as a track` (added in `2f40f4c`): `expected [Function] to throw error including '[export] Frame 3 has no snapshot of \…' but got 'Cannot read properties of undefined (…'` |
| An animated property C has no code for | `cHeader.ts` `propertyCode` | `× refuses an animated property it has no code for` (added in `2f40f4c`): `expected [Function] to throw an error` |
| The export page: a C request without an identifier | `exportPage/main.ts` | `× refuses a request that names no identifier`: `expected { ok: false, …(1) } to deeply equal { ok: false, …(1) }` |
| The CLI driver: a C export without an identifier | `cli/exportDriver.ts` | 2 failed: `× refuses --format c without an identifier, before launching a browser` (`… but got 'Error: launched'`), `× refuses what exportScene refuses, before opening a page` (`promise resolved … instead of rejecting`) |
| `MAREY_ERR_ARGUMENT` (a null player or scene) | `marey.c` `marey_init` | `× refuses a null player, a null scene and null storage, each with its own status` (added in `2f40f4c`): `expected 3221225477 to be +0`, the test program crashing (0xC0000005) on the null it was no longer refused |
| `MAREY_ERR_STORAGE`, null storage | `marey.c` `marey_init` | the same test: `expected 3221225477 to be +0` |
| `MAREY_ERR_STORAGE`, too little storage | `marey.c` `marey_init` | `× gives each drawn object's world transform, composed alpha and colour, in paint order`: `expected 4 to be +0` (its driver asks for one byte too few first, and exits 4 when that is not refused) |
| `MAREY_ERR_FPS` (a rate that does not divide 120) | `marey.c` `marey_init` | `× refuses a frame rate that does not divide 120, and a zero frame count`: `7: expected +0 to be 2` |
| `MAREY_ERR_FRAME_COUNT` (zero frames) | `marey.c` `marey_init` | the same test: `expected +0 to be 2` |
| `MAREY_ERR_PLAN` (a physics scene at another plan) | `marey.c` `marey_init` | `× refuses to play a physics scene at another frame rate or length`: `--fps 60: expected +0 to be 2` |
| A circle too large to draw | `marey_raster.c` `circle_points` | 4 failed, e.g. `× refuses a circle too large to tessellate: 1e300-circle`: `stderr : expected +0 to be 4` (drawn silently as nothing); at 7.85e33 the buffer check behind it caught it with another reason: `expected 'failed: a shape needs a buffer larger…' to be 'failed: a circle\'s radius is too lar…'` |
| A polygon earcut could not triangulate | `marey_raster.c` | `× refuses a polygon earcut runs out of nodes for, rather than writing past its pool`: `split-polygon: stderr : expected +0 to be 4` |
| earcut's node pool bound | `marey_earcut.c` `create_node` | 2 failed: `expected 3221226356 to be +0` and `split-polygon: stderr : expected 3221226356 to be 4` (0xC0000374, heap corruption) |
| A drawing size past 65535 | `marey_raster.c` `marey_raster_init` | `× refuses a drawing size past 65535 on either axis, and keeps 65535` (added in `2f40f4c`): `expected '1 1 1' to be '0 0 1'` |
| `marey_play`: a `--size` past 65535 | `marey_play.c` `parse_size` | `× marey_play refuses --png-frames or --size without --png, and a size past 65535` (added in `2f40f4c`): `expected 2 to be 1` |
| `marey_play`: `--png-frames` or `--size` without `--png` | `marey_play.c` `main` | the same test: `--png-frames 0: expected +0 to be 1` |
| `#error` when `FLT_EVAL_METHOD` is not 0 | `marey_math.h` | `× refuses to compile where doubles are evaluated in x87 extended precision`: `marey_math.c: expected [Function build] to throw an error` |
| The core's symbol allowlist (`cos` called in `marey_math.c`) | `marey_math.c` | `× references no external symbol outside the core's allowlist`: `expected [ 'cos' ] to deeply equal []` |
| The core's include allowlist (`<stdio.h>` in `marey.c`) | `marey.c` | `× includes only the core's allowed headers`: `marey.c: expected [ 'stdio.h' ] to deeply equal []` |

**The first run went red on fewer.** Run on `7f7e4a0`, before `2f40f4c`
(`revert-check-1.txt`), the same mutations left these green: the frame
without a snapshot, the unknown property, `MAREY_ERR_ARGUMENT`, null
storage, the 65535 drawing size, and `marey_play`'s `--png` options (the
`--size` parse limit was added to the script after that run). Each was a
refusal with no test; `2f40f4c` adds one for each. In that first run, the
export group's unbroken baseline once failed 1 test of 82 before any file
was mutated; the failing test's name was not captured, the script stopped
as it should, and every later run of the same 82 (then 84) tests passed.
The failure is unexplained.

**Not revert-checked, and why:**

- **A physics step reaching an evaluated object** (`cHeader.ts`, "has a
  physics step but was not written as a track"). The guard runs only for an
  object with `track < 0`, and `hasPhysicsAnywhere` gives every object a
  track whose own block, or any step or `parallel` sub-step of any of its
  sequences, has physics, with the same `!("property" in sub)` test, while
  the guarded loop reads only `sequences[0]`. No layout reaches the guard.
  The script disables it and confirms the tests stay green (`green, as
  expected: unreachable`), and does not count it as a red.
- **`#error` when `double` is not binary64** (`marey_math.h`,
  `marey_hash.c`). Every compiler measured has binary64 doubles, so no
  build can trip it.
- **`fits`, the line-length bound and `marey_raster_init`'s pixel-count
  bound** in `marey_raster.c`. On a 64-bit `size_t` nothing reaches them
  before the circle limit, the 32-bit point counts or the 65535 size limit
  does; with the circle limit disabled, `fits` is what catches the
  7.85e33 circle above. No 32-bit target was built.
- **`marey_png.c`'s size refusals.** The only caller is the rasteriser's
  output, already bounded by 65535.
- **`marey_earcut.c`'s three guards:** the test of the point count against
  `LONG_MAX`, the test of the pool's size against
  `SIZE_MAX / sizeof(ec_node)`, and the refusal when `malloc` returns NULL.
  The first is compiled only where `long` is 32 bits and fires only for a
  polygon of more than 2^31 - 1 points; the second fires only where `size_t`
  is 32 bits; the third only when the machine is out of memory. Each is
  reachable only on a 32-bit target or out of memory: no 32-bit target was
  built, and no test exhausts memory.
- **`marey_play_scene.c`'s `#error` lines** fire when the scene is not named
  (section 4). Without them the build still fails, on the include; they
  change the message, not the outcome.

### 6.2 The four `AGENTS.md` checks

On the tree of each commit before it was made, on mains power: `2f40f4c`'s
(`four-checks-A.txt`), `7fa5a53`'s (`four-checks-B.txt`), `887bc2e`'s
(`four-checks-C.txt`) and `9aa5e08`'s (`four-checks-E.txt`), each with the
same result. On `9aa5e08`'s tree:

```
$ npm test
 Test Files  140 passed (140)
      Tests  2546 passed (2546)

$ npx vitest run --config eval/vitest.config.ts
 Test Files  3 passed (3)
      Tests  24 passed (24)

$ npm run build
✓ built in 4.92s        exit 0

$ npm run build:cli && node bin/marey.mjs check $(git ls-files '*.marey')
check exit 0; 192 lines, 192 ending ": ok"
```

The suite holds 2546 tests: the 2541 at `7f7e4a0` and the five added in
`2f40f4c`. A C compiler is on the machine, so the suite's C tests ran rather
than skipped. `npm test` took 26.6 to 29.1 s in these runs.

**The same checks failed on battery, by timing alone.** Between `887bc2e`
and `9aa5e08` the laptop ran on battery, and `npm test` was run five times
on `887bc2e`'s tree plus the uncommitted `cc.test.ts` timeout
(`four-checks-D.txt`, `-D2`, `-D3`, `npm-test-w4.txt`, `npm-test-w2.txt`).
Each failed 15 to 27 tests, every one on a timeout (`Test timed out in
5000ms`, `30000ms` or `60000ms`, and one `Hook timed out`) except one
budget assertion in `lottieFitted.test.ts` (`expected 2146.28 to be less
than 2000`, a time in milliseconds), and in different files from run to run.
The suite took 178.6 to 259 s against 26.6 to 29.1 s on mains power, with
the processor's performance counter at 65 to 74% of nominal. One unrelated
process kept about one of the machine's 16 threads busy throughout, on
battery and on mains power alike. Limiting vitest to 4 and
then 2 workers did not help (250 s and 255 s). Back on mains power, the
same tree passed in 27.7 s with no change. No timeout other than the nm
lookup's (`9aa5e08`, which failed inside `check:c` too) was changed.

### 6.3 `npm run check:export`

On `7fa5a53` (`check-export.txt`):

```
matrix: all passed  (148.5 s)
```

36 cases (bar-chart, radial-dots, compound-logo, timeline-ticks,
values-variant and reduced-variant, each in png, apng, webm, mp4, lottie and
c) and the font-refusal case. The `c` rows:

```
ok    bar-chart c                     1.1 s  30 frames  800x600  sha256 cd7b2b8dec960209  frames e4e988e3  objects 9 animations 0 steps 0 tracks 0 baked 0
ok    radial-dots c                   1.0 s  30 frames  800x600  sha256 7d88c7cd691e756b  frames 7f57845f  objects 13 animations 0 steps 0 tracks 0 baked 0
ok    compound-logo c                 1.0 s  240 frames  800x600  sha256 08de439422000ef6  frames efc1a9f7  objects 4 animations 0 steps 0 tracks 1 baked 240
ok    timeline-ticks c                1.0 s  30 frames  800x600  sha256 57d75bc3761ffacf  frames 4a809c5d  objects 13 animations 0 steps 0 tracks 0 baked 0
ok    values-variant c                1.6 s  30 frames  200x150  sha256 de847abc11ecdbf2  frames 9da7b9b2 (default 69d34960)
ok    reduced-variant c               1.6 s  30 frames  200x150  sha256 bbe7e86e1e9eb470  frames 5fc02538 (default 2b7c6c18)
```

### 6.4 `npm run check:pack`

On `887bc2e` (`final/check-pack.txt`), with `MAREY_REQUIRE_CC=1`:

```
ok    npm pack --json                               1.6 s  150 files, 987161 B packed, 3251492 B unpacked
ok    npx marey --version                           1.4 s  0.7.0
ok    npx marey export <copy of sunrise.marey> --format c, run in C    4.2 s  8 installed sources built with cc; frames eba0c7a6, as exported
ok    tarball file count                            0.0 s  150 files
check:pack: all passed
```

150 is the pin. Every other row (build, install, `check`, a Lottie export
from the installed package, the library import, both consumer typechecks, no
PixiJS in the library bundle or the player's static closure, the player's
inline draw in Chromium) is `ok`. On `7fa5a53` the same rows passed, with
3,251,252 bytes unpacked: the fix adds 240 bytes to `marey_earcut.c`. The
C row exports a header with the installed CLI, builds it with the installed
`runtime/c/` sources and the flags above, and requires the printed hash to
equal the export's.

### 6.5 `npm run check:c`

Section 1, on `9aa5e08`. On `887bc2e` the corpus matched in full (192 of 192,
130 of 130, 367 of 367, the same rows as section 1) but the run failed its
unit step on the nm lookup test's timeout, which `9aa5e08` fixes; on
`7fa5a53`, on mains power, it passed in 108.8 s.

### 6.6 `site-check.mjs`

Against `npm run build`'s `dist/` on `7fa5a53`, served by `npx vite preview
--port 5199 --strictPort` (the check refuses a development server), stopped
afterwards (`site-check.txt`):

```
node tools/visual-check/site-check.mjs --out .visual-check/10d/t8/site
renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)
...
pages /guides/c-runtime/: 0/0 ready, pooled max 0, 0 problem(s), 3.4 s
...
pages /404.html: 0/0 ready, pooled max 0, 0 problem(s), 0.6 s
budget: largest /learn/ship-it/ 50.9 kB gzipped
pool: 1280x900: at most 12 players connected; at most 9 cards on screen, 0 without a player once still
pool: 1280x2400: at most 12 players connected; at most 18 cards on screen, 6 without a player once still
shots: 38 screenshots
site-check: all passed
```

All 55 pages report `0 problem(s)`, the new guide "Run a scene in C"
(`/guides/c-runtime/`) among them, in 691 s. Afterwards `netstat` showed no
listener on 5199, only connections in `TIME_WAIT`.

## 7. After 0.8.0: three limits closed

Three items this record listed under "What this does not show" were closed
on 2026-12-05, after 0.8.0 was published. The runtime change is `4e1541a`;
every measurement below ran on that commit. Raw output is in
`.visual-check/10d/followup/` (git-ignored).

**Storage alignment and size are checked.** `marey_init` now refuses storage
that is not aligned for a `marey_storage_cell` with a new status,
`MAREY_ERR_ALIGNMENT` (6). The alignment is the offset of a
`marey_storage_cell` after a `char` in a struct, since C99 has no
`_Alignof`. `marey_storage_size` returns 0 when the storage size does not fit
in a `size_t`, and `marey_init` refuses such a scene with `MAREY_ERR_STORAGE`;
`MAREY_STORAGE_SIZE`, a constant expression, still wraps there, and its
comment says so. A runtime test passes the storage one byte in and one whole
cell in (`× refuses storage that is not aligned for a marey_storage_cell, with
its own status` expects `6 0` and the status text). Disabling the alignment
guard turns it red (`node tools/c-check/revert-check.mjs runtime
MAREY_ERR_ALIGNMENT`):

```
MAREY_ERR_ALIGNMENT (storage one byte off)  (runtime/c/marey.c)  exit 1
  Tests 1 failed | 67 passed (68)
  AssertionError: expected '0 0 ok' to be '6 0 the storage is not aligned for a …'
revert-check: 1 of 1 mutations went red
```

The size guard cannot be reached where `size_t` is 64 bits, since two
`uint32_t` counts of at most 108 bytes each cannot wrap it, so the revert
check records it as unreachable and it stays green there. A 32-bit build
reaches it. In the Linux container, `gcc -m32 -msse2 -mfpmath=sse` built a
probe (`linux/probe32.c`, `linux/probe.txt`) that asks for one node more than
a 32-bit `size_t` can count the bytes of:

```
sizeof(size_t) 4  sizeof(void *) 4  sizeof(marey_node) 60  sizeof(marey_runner) 100
object_count 71582789  bytes needed 4294967340
MAREY_STORAGE_SIZE 44  marey_storage_size 0
too large: marey_init 2
empty, one byte in: marey_init 6
empty, aligned: marey_init 0
```

With the size guard disabled, the same probe is accepted on 44 bytes of
storage and crashes:

```
MAREY_STORAGE_SIZE 44  marey_storage_size 0
/out/probe-run.sh: line 20:   969 Segmentation fault      (core dumped) /tmp/probe32m
exit 139
```

The same container's `gcc -m32` without `-msse2 -mfpmath=sse` stops at the
`FLT_EVAL_METHOD` `#error`, as on x87 it should. CI builds no 32-bit target,
so the size guard is tested only by this probe.

**clang on Windows.** clang 23.1.6 from MSYS2's CLANG64 environment
(`clang version 23.1.6`, target `x86_64-w64-windows-gnu`) compiled each of
the seven runtime units alone with no diagnostics under the flags above
(`windows-clang-units.txt`). With `MAREY_CC` set to it and
`MAREY_REQUIRE_CC=1`, the C unit tests passed 67 of 68 with one skipped, the
x87 guard's, which needs gcc; `check:c` passed
(`windows-clang-check-c-run.txt`):

```
compiler: C:/msys64/clang64/bin/clang.exe (clang version 23.1.6 (https://github.com/msys2/MINGW-packages 500b3bebc80e1de9e7e9c35c113016e2f70fda39))  flags: -std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off
marey_math.o undefined symbols: floor, fmod, sqrt
marey.o undefined symbols: marey_cos_deg, marey_evaluate_easing, marey_js_round, marey_release_end_of, marey_sin_deg, marey_spring_omega, memset
gated, export hash: 192 of 192 scenes match (160 timeline-only, 32 physics)
gated, closed table: 130 of 130 timeline-only hashed scenes match
reported, closed table: 25 of 27 physics hashed scenes match (not gated)
extra plans: 367 of 367 match (24 and 60 fps, own length; 113 scenes have no own length)
objects: 7482 evaluated, 484 replayed from tracks
check:c: all passed  (115.0 s)
```

Its C hashes equal the Windows gcc run's (`final3/check-c.json`) on all 672
rows, every scene at every plan. The build command the C runtime guide gives,
with a Lighthouse header written as `math.h`, was run with both Windows
compilers (`windows-iquote.txt`): with `-iquote .` gcc 14.2.0 and clang
23.1.6 each built `marey_play` and printed `frames 679a454e`, the export's
hash; with `-I .` each refused to build, because the scene header took the
place of `<math.h>` (`implicit declaration of function 'fmod'` from gcc,
`call to undeclared library function 'fmod'` from clang).

**Linux figures with the 104-byte runner.** The container of section 4, on
`4e1541a` (`linux/run.txt`): every runtime unit compiled alone with gcc
13.3.0 and with clang 18.1.3, with no diagnostics; `check:c` passed with
each, with the same counts as the Windows runs above, and the two compilers'
C hashes are equal on all 672 rows. Against Windows they differ on one row,
toy-box at 30 fps, the platform difference of section 4. `resources.mjs`
with gcc printed the same `sizeof` line as section 5, `marey_runner 104`
included, and the same medians and largest figures; row by row, every
scene's counts, data bytes and storage equal section 5's, and only toy-box's
header size differs. The Windows clang run's resource rows equal section 5's
on all 192 scenes.

## What this does not show

- **No microcontroller.** Nothing ran on embedded hardware, and no build for
  an embedded target was made. The resource figures of section 5 are what a
  device would need for the data and the player's state on a 64-bit ABI;
  a 32-bit target's pointers would make `marey_object`, `marey_scene` and the
  player smaller, and that was not measured. Code size, stack depth and the
  time a tick takes were not measured on any target. The largest scene's
  player storage is 656,020 bytes (fireworks) and its header compiles to
  1,654,809 bytes of data (hourglass at 4 s), more than many small parts
  have; the median scene needs 576 bytes of storage and 2,521 of data.
- **Double precision only.** The bit-for-bit claim rests on IEEE-754 binary64
  arithmetic, evaluated as written (`FLT_EVAL_METHOD` 0,
  `-ffp-contract=off`). There is no fixed-point path. A part without a
  double-precision FPU would run the same code through software floating
  point; no such build was made or timed.
- **Physics is replayed, not simulated.** 484 objects in 32 scenes play back
  tracks the browser baked, and in 15 of those scenes every object does
  (section 1). Their match shows the tracks were written and read back
  exactly, not that C can move a body. A physics scene plays only at the
  rate and length it was exported with.
- **Text is not drawn.** The reference rasteriser skips text, so the 35
  scenes with text were left out of the pixel check; their state is still
  compared by hash (section 1). A text's pivot under a non-default `origin`
  is `origin` times the text's measured size, which the header does not
  carry: the host must measure the text with its own font and offset it
  (`marey.h`, `marey_draw_item`). Nothing here checks a host doing that.
- **The compilers and machines measured.** gcc 14.2.0 and, after 0.8.0,
  clang 23.1.6 on Windows x86-64 (section 7), and gcc 13.3.0 and clang 18.1.3
  on Ubuntu 24.04 x86-64 in a container on the same machine. clang on macOS,
  MSVC, and any non-x86 target (ARM, RISC-V, big-endian) were not run; the
  only 32-bit build is section 7's probe of the storage guards. `marey_hash.c` reads a double's bits with `memcpy` into a `uint64_t`,
  which assumes the two share a byte order; no target where they differ was
  built.
- **Physics export hashes are specific to the platform's Chromium.**
  `site/gallery/toy-box.marey` exports `frames f59d75c1` on Windows and
  `b0eab715` in the Linux container, from the same commit and the same
  pinned Chromium build. Each still matches its own C run, which is the
  gate; a reader should not expect a physics scene's hash to be the same on
  another operating system.
- **The pixel metric is weak on sparse scenes** (section 3): with nothing
  drawn, 117 of the 628 frames pass it, and every frame of 27 scenes. The
  ink figure, which is reported and not gated, is what shows those scenes
  are drawn right. The 1/16-pixel vertex snap and the pairwise round-up
  resolve were fitted to SwiftShader by measurement; a GPU-backed browser
  was not compared. `--size`, which lays a scene out at another size by its
  `fit`, has no browser reference; only a hand-computed unit test covers it.
- **`hourglass` and `ledges` differ from the Node closed table.** Both are
  physics scenes, reported and not gated (section 1). The C hash equals the
  Chromium export's for both; the difference is between the two engines'
  simulations, and its cause inside Matter.js was not traced here.
- **The hash cannot see the sign of zero.** `JSON.stringify(-0)` is `"0"`,
  so the `frames` hash, in TypeScript and in C, writes `-0` and `0` the
  same. A C value of `0` where the reference holds `-0` (or the reverse)
  would pass every hash in this record. The runtime test of a rotation
  ending on `-0` checks that the fixture reaches `-0`, and the formatter's
  sweep checks that `-0` is written as `0`; no test compares the sign of a
  zero in the C snapshots themselves.
- **0.8.0's `marey_init` does not check alignment or size overflow.** A
  caller who passes 0.8.0 a misaligned pointer is not refused, and on a part
  that faults on misaligned access the player would crash. Since `4e1541a`
  it refuses both (section 7); the size guard is reached only by a 32-bit
  build, which CI does not run. `MAREY_STORAGE_SIZE`, a constant expression,
  still wraps where `size_t` cannot hold it.
- **`check:c-pixels` is not in CI.** It exports 120 PNG frames for each of
  157 scenes and took 289 s here on mains power and 929 s on battery; it
  runs by hand. CI runs `check:c`, which covers state by hash and not
  pixels.
- **Version.** `package.json` is 0.7.0 in every run above (`npx marey
  --version` prints `0.7.0`); it moves to 0.8.0 in the commit after this
  record. 0.8.0 was published on npm on 2026-12-04 (the registry lists 150
  files, `shasum` `f220cf28b8bff8f5597903c9e2a365276f6e23d5`, the same as the
  packed tarball), and the embed and workflow pins in the docs then moved to
  0.8.0.
