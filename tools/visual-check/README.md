# Visual check

Runs the Marey playground in a real browser and captures what it renders. Use it
when verifying a renderer or physics change, checking that a scene settles where
it should, that the ticker stops, or that a scene replays identically across a
page reload: anything the headless Vitest suite structurally cannot see.

The renderer's unit tests are deliberately headless — `clock.ts`, `timeline.ts`,
`physicsWorld.ts` and `physicsSync.ts` import nothing from `pixi.js` so they run
in Node. That is what makes them fast, and it is also what they cannot do: none
of them can see a canvas.

This harness covers the gap. It drives the real app in Chromium, captures PNGs
you can look at, and measures three things the suite cannot.

**It has already earned its keep.** Its first run found a determinism bug that
all 94 headless tests then in the suite missed, fixed in `1ce8307`. The story,
and what now guards it, is in [`docs/determinism.md`](../../docs/determinism.md).

## Running it

The dev server must already be running:

```bash
npx vite --port 5199 --strictPort   # leave this running
```

**Use `--strictPort`.** Without it vite walks forward to 5200, 5201… when the
port is taken and prints the one it bound, while `check.mjs` still defaults to
`http://localhost:5199`. A stale server from an earlier run then absorbs every
capture and the check reports a confident pass without exercising your code at
all. This has happened twice. If you must use another port, pass
`--url http://localhost:<port>` to every `check.mjs` call.

Then:

```bash
node tools/visual-check/check.mjs \
  --scene tools/visual-check/scenes/pile.marey \
  --at 300,1500,4000 --settle 9000 --out .visual-check/pile
```

| Flag | Meaning |
|---|---|
| `--scene <path>` | A `.marey` file, or `default` for the app's built-in default scene (Dusk over layered hills, `src/examples/dusk-hills.marey`). For renderer checks use `scenes/test-card.marey`, the motion test card that was the default until Phase 5B |
| `--at a,b,c` | Milliseconds after load to capture, comma-separated |
| `--settle <ms>` | How long to wait before the at-rest capture (default 9000) |
| `--url <origin>` | Dev server origin (default `http://localhost:5199`) |
| `--headed` | Show the browser window — use if headless WebGL misbehaves |
| `--out <dir>` | Where PNGs and `report.json` go |

Scenes are injected through the app's `#code=<lz-string>` share-link hash, which
is far more robust than driving Monaco.

**Look at the PNGs.** The numbers below are a safety net; the images are the
point. Read them with the Read tool — a blank frame means WebGL failed to
initialise, not that the renderer is broken.

## What it measures

- **`rendered` / `compiled`** — scraped from the app's own output panel, so it
  reports the compile result in the app's own words rather than guessing at pixels.
- **`frozen at rest`** — two captures two seconds apart are byte-identical, i.e.
  nothing is still moving.
- **`cpu at rest`** — CPU seconds consumed over a 2s wall window, read from the
  DevTools protocol's `TaskDuration`. Near zero means `ticker.stop()` genuinely
  fired. This is the honest version of "watch the CPU graph": PixiJS's ticker runs
  off `requestAnimationFrame`, but so does Monaco, so counting rAF calls cannot
  tell them apart.
- **`deterministic`** — the same scene is loaded twice from cold and the at-rest
  frames compared byte-for-byte. **This is the check that cannot be done headlessly**,
  and the one worth caring about most, because baked-keyframe export depends on it.

## Two traps, both of which caught me

**Do not read canvas pixels in-page.** `drawImage`-ing the WebGL canvas onto a 2D
canvas returns a blank frame, because PixiJS does not set `preserveDrawingBuffer`.
Playwright's `.screenshot()` composites properly and is what this script uses.
An in-page pixel read will confidently report a working scene as blank.

A screenshot is a crop of the composited page, though, so it also records what
the page does around the canvas. The preview grows the scene in when it
appears (`src/lib/entrance.ts`), and a capture inside those 400 ms catches the
scene part-scaled and part-transparent. `check.mjs` passes
`animations: "disabled"`, which finishes page animations before each capture
and leaves the PixiJS ticker alone. Do the same in any new check that
screenshots the preview.

**`deterministic: true` is weaker than it looks for a scene that settles.** A
pile converging on a stable resting configuration reaches the same fixed point
even if the trajectory diverged, so at-rest equality can hide real
non-determinism. To test a *trajectory*, use a scene that freezes mid-motion —
`physics { duration: 0.5 }` on a falling object — so the capture lands on a
transient state. `scenes/freeze.marey` (a pile) and `scenes/freeze-midair.marey`
(one box) both do this. A scene of this kind is how the `1ce8307` bug
surfaced, after four settling scenes had passed; it reproduces with the
single box.

A scene with `loop: true` animations never comes to rest at all, so
`deterministic` and `frozen at rest` are meaningless for it — including for
`--scene default` and `scenes/test-card.marey`. Use them to confirm the scene
renders and the handoff arcs, not for determinism.

## Scenes

`scenes/` holds the standing checks. Each isolates one property:

| Scene | Property |
|---|---|
| `pile.marey` | Five boxes stack without interpenetrating — the headline Phase 1 feature |
| `idle.marey` | A ball settles and the ticker stops |
| `ghost.marey` | A ball falls **through** a ledge that has no `physics` block (decision D13) |
| `tumble.marey` | A polygon rotates on impact, and its drawn shape stays on its collision shape (D15) |
| `freeze.marey` | `duration` expiry freezes a settling pile mid-motion, reproducibly |
| `freeze-midair.marey` | Minimal repro of the `1ce8307` bug: one box, no contacts, frozen in free fall. The tightest determinism check here — nothing else can absorb a divergence. |
| `logo.marey` | A three-bar group welds into one compound body and tumbles rigidly, settling on its own arms (Phase 2, D16). If the bars ever separate, the welding has stopped happening. |
| `logo-freeze.marey` | The same idea frozen mid-tumble in free air — determinism on a transient state rather than at rest. |
| `fit-contain.marey` | `fit: contain` — letterboxed, aspect preserved, all four corner markers visible (Phase 3A, `sceneFit → fit` rename). |
| `fit-cover.marey` | `fit: cover` — no letterbox, aspect preserved, corner markers cropped off the short axis. |
| `fit-fill.marey` | `fit: fill` — no letterbox, aspect **not** preserved; the disc renders as an ellipse. |
| `fit-none.marey` | `fit: none` — unscaled, anchored top-left, smallest disc of the four. |
| `bars-reveal.marey` | Phase 3C's headline idiom: `delay` staggers seven bars, `origin: (0.5, 1)` stands each on the baseline, `scale: (1, 0)` starts them at nothing. Every bar must **stand on** the grey rule, not straddle it — a bar centred on it means the origin pivot has stopped reaching the renderer, which still compiles and still type-checks. |
| `ring-pulse.marey` | A fixed-period phase offset: one shared `duration`, `delay` varying by ordinal. Dot sizes must vary smoothly around the ring. Loops, so `frozen at rest` and `deterministic` do not apply. |
| `wave-row.marey` | Roadmap exit criterion 3, in the form where a still frame shows it: fifteen beads, one constant `duration`, `delay` spanning one full cycle, so exactly one wavelength fits the row and travels along it. Loops. |
| `timeline-sweep.marey` | The control from the same set — a generated diagram plus one moving playhead, the one of the three that needed no Phase 3C workaround, so it is unchanged in substance. Loops. |
| `origin-physics.marey` | `origin` through the physics seam, both halves. LEFT: a bottom-origin pillar falls and must land **standing on** the ledge — its body is placed at its bbox centre, not at its origin point. RIGHT: a bottom-origin bar grows upward under a scale animation and must carry the rider ball up on its top edge — Matter scales a body about its own centre, so the centre has to be moved to match. Settles, so `frozen at rest` and `deterministic` both apply. |
| `test-card.marey` | The motion test card: the app's default scene until Phase 5B, moved here unchanged when the smiling face replaced it. Six zones exercise every timeline path (easing race, handoff, sequence with a parallel step, loops, stagger, shared-world physics), and its header comment says what correct looks like. `testCard.test.ts` fails if a zone is deleted. Loops, so `frozen at rest` and `deterministic` do not apply. |
| `hello-face.marey` | The smiling face with confetti: the app's default scene from Phase 5B until 6B, kept unchanged under a provenance header. `text-check.mjs` and `lottie-click-check.mjs` were measured on it, and their checks read its `hello!` text. |
| `linear-motion.marey` | `video-check.mjs`'s primary criterion-3 fixture (Phase 5B fix wave). A box and a dot move at constant velocity from frame 0 and stay on screen, so at 24–60 fps every decoded frame has one clearly nearest reference frame (not at 120 fps; see "Exporting video"). A dropped, duplicated or reordered frame is a nearest-neighbour failure from the very first frame. |
| `spring-from.marey` | Phase 10A's `from` and `easing: spring`, at `bounce` 0, 0.25 and 0.9 across scale, position and alpha, with a sequence whose first step has a `from`. No text and no simulated bodies, so `sceneFrameHashes.test.ts` hashes it and its Node and Chromium frame hashes can be compared (`eval/RESULTS-PHASE-10A.md`, section 4.2). At frame 0 the purple dot on the right is invisible, held at its first step's `from`. |

`lottie-fit-check.mjs` judges a fitted-keyframe export against the per-frame export it replaced, in a real player and without a dev server. It checks that lottie-web's evaluated transform of every layer is within the fit tolerances of the per-frame file's (plus 1e-4 px on position, which covers lottie-web storing the per-frame file's combined position in a `Float32Array`), and that the fitted file's maximum pixel delta against the PNG export does not exceed the worst over the per-frame file and its copies shifted by ±0.001, ±0.002 and ±0.004 px, plus 2 (the rasterizers turn sub-pixel position into a step function, so a tighter bound cannot be met by any encoding that is not bit-identical), and that the fitted file's share of differing pixels does not exceed the highest share among those files by more than 0.5 percentage points. The transform read is each property's evaluated value `pv`, in the file's units, not the drawn value `v`: lottie-web updates `v` only when it changes by more than 1e-5 of its internal units (radians and ratios, so 5.7e-4 degrees of rotation and 1e-3 points of scale), so `v` can hold an earlier frame's value whatever the file says. Inputs: `--per-frame <doc.json>` (the base-commit export `cd14c3d`, built in a worktree), `--fitted <doc.json>`, `--png-dir <lottie-check --compare-png output>`, `--frames`, `--renderer lottie-web|dotlottie-web`. Exits 1 on a failure, and 2 when the inputs cannot be compared (a player canvas whose size differs from the PNG export's); a NaN difference or mismatched layer names fail the geometry check. Writes `fit-check.json`. See `eval/RESULTS-LOTTIE-FITTED.md` section 3.

Add a scene rather than editing one when checking something new — these are
regression checks, and their expected images are their value.

## Exporting PNGs

`export-check.mjs` drives the browser's real export path — `renderer.extract`,
not a naive canvas read — and writes the frames it produces to disk. It exists
for the same reason `check.mjs` does: the headless suite cannot see a canvas,
and export has its own failure mode the suite structurally cannot catch
either. See `tools/visual-check/export-check.mjs`'s own header
comment for the full design rationale; this section covers what to run and
what it checks.

**Why there is a `window.__mareyExportPng` seam at all.** No product UI ships
an export button this phase — that is Phase 6 (`marey export`) — so there is
nothing in the app for a browser harness to click. `src/main.tsx` installs
`window.__mareyExportPng` (defined in `src/lib/devExportSeam.ts`) behind
`if (import.meta.env.DEV)`, using a *dynamic* `import()` inside that `if`
rather than a top-level import called conditionally — that is the shape that
lets Vite constant-fold the branch away and drop the whole module from a
production build, rather than merely leaving the global unset. Confirmed by
building and grepping `dist/` for `__mareyExportPng`: absent. The seam
compiles the given source, plans the export, builds a scene tree, samples it,
and encodes PNGs — the same pipeline `marey export` will eventually drive from
the CLI — and returns base64 PNG frames plus `hashFrames(frames)` (the
simulation-state hash, not a pixel hash). A narrow named seam beats both
driving a button that does not exist and re-implementing the pipeline in page
script, where a harness-only copy could silently diverge from the one the app
actually runs.

**The blank-frame trap this all exists to avoid.** Reading the live PixiJS
canvas in-page returns a blank frame — the same `preserveDrawingBuffer` issue
noted above — and a sequence of identical blank PNGs hashes perfectly
consistently, so every numeric check in `report.json` would pass against
ninety blank images. `renderer.extract.canvas(root)` (`pngSequence.ts`)
sidesteps it: it renders into a render texture the caller owns and reads back
from that, so the live drawing buffer's contents never matter. That makes
`report.json` alone untrustworthy for this specific failure — **looking at the
PNGs is not optional.**

```bash
node tools/visual-check/export-check.mjs \
  --scene tools/visual-check/scenes/logo.marey \
  --fps 30 --duration 3 --out .visual-check/export/logo
```

| Flag | Meaning |
|---|---|
| `--scene <path>` | A `.marey` file. Required — there is no `default` fallback. The app's default scene is the file `src/examples/dusk-hills.marey`. |
| `--fps <n>` | Export frame rate (default 30). Must divide 120 (`TICK_HZ`) exactly — 24, 30, 60 are supported; `planExport` rejects anything else. |
| `--duration <s>` | Export bound in seconds, overriding the scene's own `duration:`. Omit to use the scene's declared duration. |
| `--out <dir>` | Where frames and `report.json` go. |
| `--url <origin>` | Dev server origin (default `http://localhost:5199`). Same `--strictPort` trap as `check.mjs` applies — see above. |
| `--headed` | Show the browser window. |

It loads the app, injects the scene through the same `#code=` share-link hash
`check.mjs` uses, waits for `window.__mareyExportPng` to exist, and calls it
with the raw source text (the seam does not read the editor's own state, so
hash injection here is for load-path parity with `check.mjs`, not a functional
requirement). It then does this **twice, each from a freshly loaded page** —
not a reload of the same page — and compares the two runs: the per-frame PNG
bytes (sha256 each) and the returned `hashFrames` value. Divergence in either
means the export is not reproducible across a real page load, which baked-frame
export depends on. Both runs share **one** launched Chromium process
(`chromium.launch()` runs once); what resets between them is the page — a
fresh `browser.newPage()` and navigation each time, not a fresh browser. That
is the granularity this check actually exercises, and it is what "cold" means
everywhere below: page-cold, not process-cold.

Output: `<out>/frame_%04d.png` for the first run (the set to look at),
`<out>/runB/frame_%04d.png` for the second (kept only for the comparison), and
`<out>/report.json` with both runs' metadata, hashes, console/page errors, and
the two match verdicts. Exit code is non-zero if either run failed, produced
zero frames, or the runs disagree — never on how the PNGs look, which is a
judgement call for whoever reads them.

**Look at the PNGs — `report.json` cannot substitute for this.** Open
`frame_0000.png`, a frame from the middle of the export, and the last frame
with the Read tool. A blank image (solid background colour, no shapes) is
exactly the failure this script cannot see numerically: identical blank frames
still hash consistently and still pass `pngFramesMatch` and
`snapshotHashMatch`.

**The canonical Gate B scene.** `eval/scenes-3b/compound-logo.marey` is the
corpus's one scene that genuinely animates in, hands off to physics, and
settles — the other three canonical scenes are static by declaration. Run it
the same way as any other scene, from outside this harness's own `scenes/`
directory:

```bash
node tools/visual-check/export-check.mjs \
  --scene eval/scenes-3b/compound-logo.marey \
  --fps 30 --out .visual-check/export/compound-logo
```

`eval/RESULTS-GATE-B.md` is the worked example: it runs this scene and
`eval/scenes-3b/radial-dots.marey` through this exact script and pairs each
Chromium hash against the headless suite's own printed hash, which is how it
found that `hashFrames` agrees between Node and Chromium for one scene and not
the other — a real, measured gap in trigonometric rounding between engines,
not a bug in this script or the sampler. Read that document before assuming
`export-check.mjs`'s cold-reload match proves cross-machine determinism; it
proves cross-*reload* determinism, which is a different and narrower claim.

## Exporting Lottie

`lottie-check.mjs` exports a scene to Lottie, plays it back in a REAL
lottie-web (or, with `--renderer dotlottie-web`, dotlottie-web) player inside
Chromium, and reads back actual pixel values — both a full PNG per requested
frame (for a human to look at with the Read tool) and precise `getImageData`
samples at named coordinates, which is exact-byte evidence a screenshot's own
re-encoding is not. It exists for the same headless-blind-spot reason
`check.mjs` and `export-check.mjs` do, sharpened for this phase: a Lottie
document can parse and play in a real third-party player while encoding the
wrong thing, and nothing in the Vitest suite — which never opens a player —
can see that. See `src/compiler/export/lottieEncode.ts` and
`docs/specs/2026-09-11-marey-phase-5a-baked-lottie-design.md`.

It calls `window.__mareyExportLottie` (installed dev-only by
`src/lib/devLottieSeam.ts`, wired in `main.tsx` behind `import.meta.env.DEV`)
rather than driving any UI — same reasoning as `export-check.mjs`'s
`window.__mareyExportPng`: no export button ships this phase, and a narrow
named seam beats re-implementing compile → plan → build → sample → encode in
page script, where a harness-only copy could silently diverge from the
pipeline the app actually runs.

**The export and the render happen in two separate `node` processes (Phase
5C Task 3, ruling T3-R1).** `task-2-verify.md` found that lottie-web's own
stroke join/cap geometry renders wrong only when a page that ran the export
seam's pixi WebGL `Application` and `--disable-accelerated-2d-canvas` are
both present. The fix this script actually needed was measured, not
guessed: a second `page`, and even a second `chromium.launch()` in its own
`BrowserContext`, still reproduced the broken join as long as the export and
the render happened inside the SAME Node.js process; only spawning the
render half as a genuinely separate OS process
(`lottie-render-worker.mjs`, `lottie-check.mjs`'s sibling, invoked with
`node`'s own `child_process.spawnSync`) reproduced the correct geometry
every time. `lottie-check.mjs` still keeps `--disable-accelerated-2d-canvas`
(5A pinned it for a real, separate determinism reason — see that flag's own
comment in the script) and still runs `--compare-png`'s PNG export
(`window.__mareyExportPng`) on the export side, since that call only reads
back bytes the export process's own page produced. See
`lottie-check.mjs`'s and `lottie-render-worker.mjs`'s own header comments
for the full measurement trail.

```bash
node tools/visual-check/lottie-check.mjs \
  --scene tools/visual-check/scenes/lottie-layer-order.marey \
  --fps 30 --frames 0 \
  --at 100,100 --at 30,100 \
  --out .visual-check/lottie/layer-order
```

| Flag | Meaning |
|---|---|
| `--scene <path>` | A `.marey` file. Required — no `default` fallback |
| `--fps <n>` | export frame rate (default 30) |
| `--duration <s>` | export bound in seconds, overriding the scene's own `duration:` |
| `--frames <list>` | comma-separated frame values to sample, INTEGER OR FRACTIONAL (lottie-web's subframe rendering is on by default in 5.13.0). Default `0` |
| `--at <x,y>` | a pixel coordinate to sample at every requested frame via `getImageData`. Repeatable |
| `--set <field=json>` / `--unset <field>` | patch the exported document's top-level fields before handing it to the player. Repeatable |
| `--strip-easing` | delete `i`/`o` from every keyframe in every layer, everywhere in the document |
| `--compare-png` | also export via `window.__mareyExportPng` at the same fps/duration and pixel-diff each whole-number requested frame against Marey's own PNG render of the identical frame. Reports the measured maximum per-channel delta and the share of pixels that are not byte-identical, and writes a red-on-black diff-visualization PNG per compared frame — see the script's own header comment for the full methodology |
| `--renderer <name>` | `lottie-web` (default) or `dotlottie-web` — design §10's second-renderer evaluation. Both converge on the same internal shim, so every other flag works unchanged either way |
| `--out <dir>` | where `doc.json`, `frame_<label>.png` and `report.json` go |
| `--url <origin>` | dev server origin (default `http://localhost:5199`). Same `--strictPort` trap as `check.mjs` applies |
| `--lottie-path` / `--dotlottie-path` / `--dotlottie-wasm-path` | override the bundled build each renderer loads from `node_modules`, if you need a different version |
| `--headed` | show the browser window |

Output: `<out>/doc.json` (the document actually handed to the player, i.e.
post-`--set`/`--unset`/`--strip-easing`), `<out>/frame_<label>.png` per
requested frame, and `<out>/report.json` with the export metadata, every
sampled pixel, and page/console/player errors. Under `--compare-png`, also
`<out>/frame_<label>_pngexport.png` (Marey's own PNG render of the same
frame) and `<out>/frame_<label>_diff.png` (black where the two renders
agree, red where any channel differs). Exit code is non-zero on a hard
failure (export threw, the player failed to construct or load, or a
page/console error was recorded) — never on what a sampled pixel or a pixel
comparison says, which is this script's whole reason to exist and is a
judgement call for whoever reads the report.

**Look at the PNGs, including the diff visualization under `--compare-png`.**
`report.json`'s `maxDelta`/`share` numbers cannot tell you WHERE mismatches
are; only the diff image distinguishes "antialiasing at shape edges" (a thin
red outline, expected) from "a real defect" (a filled red region inside a
flat colour, not expected) — see `eval/RESULTS-PHASE-5A.md` for a worked
example of reading exactly this.

### Lottie export fixtures

`scenes/lottie-*.marey` each isolate one of design §11's six claims the
Lottie spec alone could not settle, resolved by measurement in Phase 5A
Task 4 (see the 2026-09-12 correction appended to that document's §11):

| Scene | Property |
|---|---|
| `lottie-layer-order.marey` | Two overlapping opaque rectangles. Confirms array-earlier layers draw ABOVE later ones (§11.1) |
| `lottie-opacity-flatten.marey` | A `group` at alpha 0.5 containing a child at alpha 0.5. Confirms Lottie does NOT propagate opacity through parenting — the composed/flattened value (~25%) is what renders, not a double-applied ~12.5% (§11.2). Task 5 re-tested this specifically against a second renderer, `dotlottie-web`, with the same result — see `eval/RESULTS-PHASE-5A.md` |
| `lottie-version-field.marey` | Confirms lottie-web reads `v` (a string like `"5.5.2"`), not the community-spec `ver` integer (§11.4) |
| `lottie-outpoint.marey` | A rectangle sliding across four frames. Confirms `op` is EXCLUSIVE — frame `op` itself renders nothing (§11.5) |
| `lottie-easing-halfframe.marey` | A two-keyframe position track. Confirms the fitted encoding of a linear run, a single `x` segment on separated `x`/`y` position with `(1/3,1/3)`/`(2/3,2/3)` handles, still interpolates linearly at fractional frames rather than approximately (§11.6) |

Add a scene rather than editing one when checking something new — same rule
as the PixiJS-preview `scenes/` fixtures above: these are regression checks,
and their expected pixel values are their value.

### Lottie layout probe

| Script | What it checks |
|---|---|
| `lottie-layout-probe.mjs` | The document layouts the fitted-keyframe encoder relies on, measured in `lottie-web` and `dotlottie-web`: split position, per-component easing, overshoot handles, a bare final keyframe. It writes each layout as a hand-made document next to a one-keyframe-per-frame reference of the same motion, renders both with `lottie-render-worker.mjs` and compares them pixel by pixel. It needs no Vite server. |

```bash
node tools/visual-check/lottie-layout-probe.mjs --out .visual-check/lottie-probe
```

A row passes at a maximum channel delta of 2 or less. The report also gives
the delta against a reference keyed every half frame, which separates a layout
error at frame 15.5 from the chord of the per-frame line. The half-frame
verdict decides, and the exit code follows it: 0 when every non-diagnostic row
passes against that reference, 1 otherwise. The
`scenes/lottie-ease-*.marey` files are the six easing fixtures the per-frame
baseline in `eval/RESULTS-LOTTIE-FITTED.md` was measured on.

## Exporting video

`video-check.mjs` exports a scene to WebM or MP4, decodes the container back
with a real decoder, and proves the decoded frame sequence matches the
sampler's own reference output — no frame dropped, duplicated, reordered, or
silently re-encoded at a rate nobody asked for. It exists for the same
headless-blind-spot reason `check.mjs`, `export-check.mjs` and
`lottie-check.mjs` do, sharpened for the failure mode video adds over a PNG
sequence or a Lottie document: **a video can play back looking mostly right
while silently dropping, duplicating or reordering frames, and nothing that
trusts "the file plays" can see that.** "The file plays" is not evidence —
only decoding it back and comparing against the sampler's own frames is.

**The decode happens inside the page, not in Node, and that is the point, not
an implementation detail.** mediabunny's self-contained ESM bundle
(`node_modules/mediabunny/dist/bundles/mediabunny.mjs` — zero `import`
statements, every symbol the script needs exported under its own bare name)
is injected into the page as an inline `<script type="module">`, the same
technique `lottie-check.mjs` already uses for dotlottie-web's bundle. That
means decoding goes through the same `VideoDecoder` a real viewer's browser
would use — the actual claim criterion 3 needs — rather than a Node-side
decode, which would only prove mediabunny's own demuxer agrees with itself.

Like `export-check.mjs` and `lottie-check.mjs`, it calls
`window.__mareyExportVideo` (installed dev-only by `src/lib/devVideoSeam.ts`,
wired in `main.tsx` behind `import.meta.env.DEV`) rather than clicking the
shipped export button. Since the Phase 5B fix wave that seam is **not** a copy
of the export pipeline: it calls the shipped `runVideoExport`
(`src/compiler/export/videoPipeline.ts`), the same function a click reaches
through `src/hooks/useExport.ts`, with observers that capture each canvas the
encoder is handed, the sampler's hash and the resolved encoder config. So a
run of this script measures the product's orchestration. What still differs
from a click is the entry point (a `window` global versus the button's
dynamic `import()` of the lazy `videoPipeline` chunk) and the `--duration`
override below. See `eval/RESULTS-PHASE-5B.md`, "Which code path was
actually measured".

Each `reference_%04d.png` is the canvas the encoder was handed for that
sampled frame, placed by the frame's position in the sampler's own output,
not by the order the pipeline delivered it. That is what makes a pipeline that
reorders or drops frames fail this script instead of comparing a wrong file
against equally wrong references.

**A limitation of the shipped button this script's own `--duration` flag can
mask if you are not watching for it.** `--duration` overrides a scene's own
`duration:` field, so this script can export any scene, bounded or not. The
shipped button has no such override — `useExport.ts` never passes
`durationSeconds` to `runVideoExport` — so a real click always falls through
to the scene's own top-level `duration:` field, and **no scene lacking one can
be exported from the UI at all**. The shipped default scene declares
a `duration:` so a first click exports, and `src/examples/duskHills.test.ts`
fails if that stops being true. A first-party fixture in this very directory, `scenes/freeze-midair.marey`,
declares no top-level `duration:` (only one inside its own `physics` block, a
different field), so it cannot be exported by clicking, only by this script's
`--duration` override. Recorded, not fixed, as a product decision outside an
unattended execution's authority (ruling R39, widening R27).

```bash
node tools/visual-check/video-check.mjs \
  --scene tools/visual-check/scenes/linear-motion.marey \
  --container mp4 --fps 30 \
  --out .visual-check/video/linear-mp4
```

| Flag | Meaning |
|---|---|
| `--scene <path>` | A `.marey` file. Required — no `default` fallback |
| `--container <name>` | `mp4` or `webm`. Required |
| `--fps <n>` | Export frame rate (default 30) |
| `--duration <s>` | Export bound in seconds, overriding the scene's own `duration:` |
| `--frames <list>` | Comma-separated decoded frame indices to write as PNG. Every decoded frame is still analysed numerically regardless of this flag — it only controls what gets written to disk for a human to look at. Default: an evenly-spaced spread of five indices |
| `--mediabunny-path <p>` | Override the mediabunny ESM bundle path |
| `--out <dir>` | Where `scene.<ext>`, `decoded_%04d.png`, `reference_%04d.png` and `report.json` go |
| `--url <origin>` | Dev server origin (default `http://localhost:5199`). Same `--strictPort` trap as `check.mjs` |
| `--headed` | Show the browser window |

**The nearest-neighbour identity check, and its tie caveat.** For each decoded
frame *k*, the script computes a distance to reference frames *k−2..k+2* and
requires the minimum to be uniquely achieved by *k* itself (`strict`). When two
or more candidates tie for the minimum — which happens whenever the scene has
settled and consecutive reference frames are pixel-identical — the match is
`tie`. A tie that **includes** *k* is reported and counted, never a failure. A
tie that **excludes** *k* (two other references are nearer than *k*) fails the
run: the whole-branch review found one in a `freeze-midair` WebM run that
exited 0 before this rule (ruling R46). This is a
positional check rather than pixel equality, because both codecs are lossy: a
dropped, duplicated or reordered frame makes a decoded frame resemble a
*neighbour* more than itself, which survives lossy compression, while exact
pixel equality would not, regardless of correctness. **A run whose frames are
mostly tied has not proved the check — it has proved the fixture was wrong.**
`eval/scenes-3b/compound-logo.marey` settles well before its own 8s clip ends
and is the wrong fixture for this reason. The primary fixture is
`scenes/linear-motion.marey`: two objects at constant velocity from frame 0,
on screen throughout, so at 24–60 fps every frame has one clearly nearest
reference. At 120 fps the per-frame motion (~1.7 px) is below what the
step-4 distance resolves, and MP4 reports false mismatches, so use it at
60 fps or below.
`freeze-midair.marey` (free fall from rest) was the primary fixture before the
fix wave; its first three frames barely move on the step-4 grid, so they have
no discriminating power.

Every invocation performs two independent cold page loads of the same scene
and compares them against each other — raw container bytes, the reference-frame
PNGs each run fed to its own encoder, and the sampler's own simulation-state
hash — which is how `eval/RESULTS-PHASE-5B.md`'s criterion 2 measured WebM
byte-identical and MP4 not, with the MP4 divergence traced to the encoder side
rather than the renderer (the two runs' reference frames are bit-identical).
For MP4 the script reports the raw comparison and one with mediabunny's six
wall-clock timestamp fields masked, and **neither gates the exit code**
(ruling R47): MP4 bytes differed between correct runs even masked in every
800×600 run measured (two 1080p-sized runs matched once masked), so a byte
gate would fail most MP4 runs and hide a real failure behind the same exit 1.

Exit code is non-zero if: either cold run failed; decode failed; the decoded
frame count, dimensions or timestamp schedule disagree with what was
requested; **the reported coded size is not exactly 2x the scene's own
declared size** (Phase 5C, spec §2.1 — added alongside `VIDEO_SCALE`; a
pipeline that regressed to extracting at scale 1 would still pass every
other gate here, because none of them look at absolute size against the
scene, only at internal consistency between the decoded video and its own
references); any frame's nearest-neighbour match is STRICT and wrong, or is a
tie that excludes the frame itself; a sampled frame was never handed to the
encoder; the two cold runs' snapshot hashes or reference-frame PNGs disagree;
or, **for WebM only**, the two cold runs' raw container bytes disagree. Never
on MP4 container bytes (reported, raw and masked), on how the PNGs look, or on
how many frames tied with a set that includes themselves. `--mask-mp4-times`
no longer exists; the masked MP4 comparison is always reported.

`report.json` also records `runA/runB.encoderConfigs`: the WebCodecs
`VideoEncoderConfig` mediabunny resolved, via its `onEncoderConfig` callback
(spec §5). It is a record, not a check.

**Look at the PNGs.** Same rule as every other harness on this page: read
`decoded_0000.png`, a mid-export frame, and the last frame with the Read tool.
See `eval/RESULTS-PHASE-5B.md` for a worked example specific to this script,
including one frame where a faint lossy-codec compression artefact trailing a
fast-moving edge was read and correctly not flagged as a defect.

## Measuring video quality

`video-check.mjs` proves a video's frames are the right ones, in the right
order, at the right size. It says nothing about how much the codec's own
lossy compression damaged each pixel. `quality-check.mjs` answers that
question: it is the runnable home (spec §2.5) for the throwaway probes in
`docs/research/2026-09-24-export-quality-probes/` (`matrix.ts`/
`matrix-run.mjs`) that measured findings
`docs/research/2026-09-24-export-quality-findings-and-options.md` §1.2's
numbers by hand-rebuilding the render-and-encode loop with raw `pixi.js` and
raw WebCodecs. This script ports the same scoring method onto
`window.__mareyExportVideo` (`src/lib/devVideoSeam.ts`), so it measures the
SHIPPED pipeline (`runVideoExport`) rather than a probe that could silently
drift from it (ruling R45).

It exports a scene **once** per requested container (not twice, like
`video-check.mjs` — quality is not a reproducibility question), decodes the
result back inside the page with a real `VideoDecoder` (mediabunny's ESM
bundle injected the same way `video-check.mjs` injects it), and scores each
decoded frame directly against the reference PNG at the SAME index — the
exact canvas `runVideoExport`'s `onFrame` observer captured before the
encoder consumed it. Two numbers per container, both defined exactly as
`matrix.ts`'s `score` function defines them, so they are directly comparable
to findings §1.2's table:

- **PSNR over RGB** — `10 * log10(65025 / mse)`, averaged per frame then
  reported both per frame and overall.
- **Specks** — pixels whose worst-channel delta against the reference
  exceeds 64, per frame and total.

```bash
node tools/visual-check/quality-check.mjs \
  --scene tools/visual-check/scenes/... \
  --containers mp4,webm --fps 30 \
  --out .visual-check/quality/default
```

| Flag | Meaning |
|---|---|
| `--scene <path>` | A `.marey` file. Required — no `default` fallback |
| `--containers <list>` | Comma-separated `mp4`/`webm` (default `mp4,webm`) |
| `--fps <n>` | Export frame rate (default 30) |
| `--duration <s>` | Export bound in seconds, overriding the scene's own `duration:` |
| `--out <dir>` | Where `report.json` goes |
| `--scorer <gpu\|software>` | The scoring browser's 2D canvas (default `gpu`, the configuration spec §9.1's criterion names). `software` adds `--disable-accelerated-2d-canvas`. It changes only the decode-and-score step, not the file: about 0.6 dB lower and about 10× the specks (`eval/RESULTS-PHASE-5C.md`, the 2×2) |
| `--mediabunny-path <p>` | Override the mediabunny ESM bundle path |
| `--url <origin>` | Dev server origin (default `http://localhost:5199`). Same `--strictPort` trap as `check.mjs` applies |
| `--headed` | Show the browser window |

Exit code is non-zero only if the export or the decode itself failed for a
requested container — **never on how good or bad the measured PSNR or speck
count is**, which is a judgement call for whoever reads the report, the same
"reported, not gated" shape as `video-check.mjs`'s MP4 byte comparison.
"The file plays" is not evidence: `report.json` records the exact command
line that produced it (`commandLine`), alongside per-container `width`/
`height` (coded) and `sceneWidth`/`sceneHeight`, so a number in this report
is always paired with the invocation that produced it.

## The x264 gate

`x264-gate.mjs` measures x264, run through the ffmpeg on PATH, against the
button's WebCodecs H.264 on the same lossless 2x frames (spec Phase 6 §5).
It exports the scene once through `window.__mareyExportVideo`, pipes the
reference PNGs the pipeline handed its encoder into libx264 for each
configuration in the script's matrix, scores every file with the same scorer,
and applies the gate to the results. It reports the verdict and exits 0
whatever it is; it exits 1 only if the measurement could not be completed.
The recorded verdict and numbers are in `eval/RESULTS-PHASE-6.md`.

```bash
node tools/visual-check/x264-gate.mjs   --scene <path> --fps 30 --out .visual-check/phase6/gate
```

It needs `ffmpeg` with libx264 on PATH and the dev server on 5199
(`npx vite --port 5199 --strictPort`, same trap as above), and takes about
15 minutes. `--mediabunny-path`, `--url` and `--headed` behave as in
`quality-check.mjs`.

`lib/scoreVideo.mjs` is the decode-and-score step, shared by
`quality-check.mjs` and the gate so both measure with one scorer. It injects
mediabunny into the page and exports `scoreInPage`, which decodes a file with
a real `VideoDecoder` and scores frame k against reference PNG k.

## Exporting APNG

`apng-check.mjs` exports a scene to APNG, decodes it back with a real
`ImageDecoder`, and proves every decoded frame matches the lossless canvas
it was muxed from — not "close enough," but **0 differing bytes**. It
exists for the same headless-blind-spot reason every other script on this
page does, sharpened by APNG's own losslessness: unlike a lossy video
codec, there is no acceptable tolerance to argue about, so a real mismatch
of even one byte is a real bug.

It calls `window.__mareyExportApng` (installed dev-only by
`src/lib/devApngSeam.ts`, wired in `main.tsx` behind `import.meta.env.DEV`)
rather than clicking the top bar's **apng** button — same reasoning as
`video-check.mjs`'s `window.__mareyExportVideo`: that seam calls the
shipped `runApngExport` (`src/compiler/export/apngPipeline.ts`, the same
function the button calls) with an observer that captures each canvas's
raw pixels (`getImageData`) immediately before the pipeline reads them into
PNG bytes, so this script measures the product's orchestration rather than
a hand-kept copy of it.

**The decode-back step runs INSIDE the page, with a real `ImageDecoder`.**
Confirmed working in Playwright's Chromium before this script was written
(a throwaway probe built a 3-frame APNG with `encodeApng` itself and
decoded it back: `frameCount: 3`, correct dimensions, correct per-frame
`duration`) — the brief's Node-side `zlib`-inflate fallback is therefore
**not implemented**, because there was nothing to fall back from.

**One measured memory limit shapes this script's whole design: the
reference capture cannot scale to a long export.** `devApngSeam.ts` holds
one raw, uncompressed RGBA base64 string per sampled frame — the lossless
data byte-for-byte comparison needs — and that is a real cost: ~2.56MB of
base64 per 800×600 frame. At 90–180 frames (3–6s) that is 230–460MB, fine;
at 900 frames (a `--duration 30` export) it is over 2GB, and the page's
execution context was measured being destroyed mid-export under that load
("most likely because of a navigation" — consistent with Chromium
OOM-killing the renderer). Two consequences, both load-bearing:

- This script never ships that array across the Node/browser (CDP)
  boundary twice. `runExport` stashes the seam's full result, including
  `referenceRgba`, on a page-side global (`window.__apngCheckLastResult`);
  `decodeAndCompare` reads it back in the SAME page realm rather than
  receiving it as a second `page.evaluate` argument. An earlier version did
  send it twice and reproduced the crash above at 90 frames already —
  fixed by never re-serializing it, not by any duration limit.
- For a **file-size** measurement on a long export (spec §5.3's "one scene
  of at least 30s"), pass **`--size-only`** (fix round 1, finding 2) instead
  of running the full pixel-identity mode at that duration. It passes
  `withReferenceCapture: false` to `window.__mareyExportApng`
  (`devApngSeam.ts`), so the seam never allocates the raw-RGBA array at all
  — the same memory-bound reasoning as `useExport.ts`'s video path
  (`ExportVideoOptions.withReferenceFrames`), applied to APNG. Skips
  decode-and-compare and `missingReferenceFrames` (there is no reference to
  check either against); still runs both cold pages and checks byte/hash
  reproducibility (spec §5.3's own determinism ask) and the independent
  `fcTL` parse, both cheap regardless of frame count. Measured this way:
  `linear-motion.marey --duration 30` (900 frames, 800×600, 30fps) is
  **11,504,757 bytes**, byte-identical (sha256) across two cold runs, 0
  `fcTL` problems.

  An earlier version of this evidence came from an uncommitted scratch
  probe calling `runApngExport` directly with no seam at all, which measured
  **11,492,040 bytes** for the identical scene/fps/duration — a ~0.1%
  difference from the number above. Both numbers are real measurements of
  real runs, but they came from different code paths (the scratch probe
  skipped `devApngSeam.ts` entirely), and no same-code two-process A/B was
  run to isolate whether the gap is a process boundary or the differing
  code path. So the gap itself is **unexplained, non-gating; determinism
  is proven within one process only** — `--size-only`'s own two-cold-run
  comparison above *is* a same-code, same-process A/B, and that one is
  byte-identical. Use `--size-only`'s number going forward; it is the one
  a rerun of the command below reproduces.

```bash
node tools/visual-check/apng-check.mjs \
  --scene tools/visual-check/scenes/linear-motion.marey \
  --fps 30 --out .visual-check/apng/linear-motion

# a >=30s file-size measurement (spec §5.3), without the memory-heavy
# reference capture:
node tools/visual-check/apng-check.mjs \
  --scene tools/visual-check/scenes/linear-motion.marey \
  --fps 30 --duration 30 --size-only --out .visual-check/apng/linear-motion-30s
```

| Flag | Meaning |
|---|---|
| `--scene <path>` | A `.marey` file. Required — no `default` fallback |
| `--fps <n>` | Export frame rate (default 30) |
| `--duration <s>` | Export bound in seconds, overriding the scene's own `duration:`. Without `--size-only`, keep this well under 900 frames' worth — see the memory limit above |
| `--size-only` | Measure a file SIZE only, not pixel identity — see above. Skips decode-and-compare and `missingReferenceFrames`; still checks byte/hash reproducibility and `fcTL` |
| `--frames <list>` | Comma-separated decoded frame indices to write as PNG. Every decoded frame is still analysed numerically regardless of this flag. Default: an evenly-spaced spread of five indices. Ignored under `--size-only` |
| `--out <dir>` | Where `scene.png`, `decoded_%04d.png` and `report.json` go |
| `--url <origin>` | Dev server origin (default `http://localhost:5199`). Same `--strictPort` trap as `check.mjs` |
| `--headed` | Show the browser window |

**`referenceRgba[k]` is keyed by the sampled frame's own frozen
`frame.index`, never by array position** (Task 4 ruling T4-R2, carried
into `devApngSeam.ts`). That is what makes a reordered mux loop show up as
exactly the swapped frames mismatching, rather than the harness comparing a
wrong file against equally-wrong references — measured directly: swapping
two frames inside `runApngExport`'s mux loop made only those two frames'
`differingBytes` non-zero, everything else in the file still matched.

**`fcTL` delays are parsed independently, in Node**, by a small
from-scratch chunk walker (not a re-import of `apngEncode.ts`'s own parser)
— the same "an independent check can't agree with a bug by construction"
reasoning `apngEncode.test.ts`'s `fakePng` fixture follows. Every `fcTL`
must show `delay_num=1`, `delay_den=<the requested fps>`, `dispose_op=0`,
`blend_op=0`, `x_offset=y_offset=0`.

**One measured Chromium quirk affects the duration check only, not the
gating fcTL check.** `ImageDecoder`'s reported `VideoFrame.duration`
quantizes an APNG frame's delay to the nearest whole millisecond — at
30fps, the ideal `33333.33µs` decodes as exactly `33000µs` on every frame,
a uniform `-333.33µs` difference, not per-frame jitter. This script
compares against that millisecond-rounded value, not the un-quantized
ideal, so the check stays tight (≤1µs) without permanently flagging every
correct frame — the un-quantized `fcTL` bytes themselves are checked
exactly, separately, by the Node-side parse above.

Exit code is non-zero if: either cold run failed; the seam reported a
sampled frame it never rasterized (`missingReferenceFrames`); decode
failed, or decoded frame count does not match the seam's own reported
frame count; ANY decoded frame differs from its reference by so much as
one byte; any decoded frame's quantization-adjusted `duration` is off by
more than 1µs; any parsed `fcTL` is wrong; the two cold runs' APNG bytes
(sha256) disagree; or either run recorded a page error. Never on how the
PNGs look, and never on a byte-for-byte comparison of the two cold runs'
raw reference captures against each other (deliberately not computed —
see the memory-limit note above). **Under `--size-only`**, only the
`fcTL`/byte-hash/page-error checks apply — there is no reference and no
decode step to gate on.

**Look at the PNGs.** `scene.png` is a real, valid APNG — open it in a
modern browser and it animates natively, no JavaScript required. Also read
`decoded_0000.png`, a mid-export frame, and the last decoded frame with the
Read tool before trusting a run's numbers.

## Checking colour animation

`color-check.mjs` measures a colour animation in the browser's real PNG export
and compares it with a colour it computes itself. It calls
`window.__mareyExportPng` on `scenes/color-sequence.marey`, decodes the chosen
frames in the page (an `ImageBitmap` drawn to an `OffscreenCanvas`, then
`getImageData`) and reads the pixel at the centre of each non-text shape: the
swatch at (200, 300), the pulse at (450, 300) and the line's midpoint at
(650, 300). The expected colour comes from the script's own copy of the easing
curves and the per-channel formula (`round(c0 + (c1 - c0) * e)`), evaluated at
tick `frame x 4`, with the sequence's step boundary and the loop and yoyo
phase modelled in the script. It imports nothing from the renderer. A
sequence's first step starts at tick 1, so its boundary is tick 121 and not 120.

```bash
node tools/visual-check/color-check.mjs \
  --scene tools/visual-check/scenes/color-sequence.marey \
  --out .visual-check/phase7/color/png
```

| Flag | Meaning |
|---|---|
| `--scene <path>` | A `.marey` file. Required. The expected-colour model is written for `scenes/color-sequence.marey` and is not general |
| `--frames <list>` | Export frames to sample (default `0,15,30,45,59`) |
| `--fps <n>` | Export frame rate (default 30) |
| `--out <dir>` | Where `frame_%04d.png` and `report.json` go |
| `--url <origin>` | Dev server origin (default `http://localhost:5199`). Same `--strictPort` trap as `check.mjs` |
| `--headed` | Show the browser window |

`report.json` holds one `{ frame, tick, shape, expected, actual, delta }` row
per frame and shape. **Exit code is non-zero if the export failed, a page error
was recorded, or any channel of any row differs by more than 1.** Text is not
sampled, because a glyph has no reliable centre pixel; check it with
`lottie-check.mjs --compare-png`. The other outputs use their own scripts on the same
fixture: `lottie-check.mjs` with `--at 200,300 --at 450,300 --at 650,300`,
`apng-check.mjs`, and `quality-check.mjs`. Look at the saved PNGs, and at the
Lottie diff images: mismatches belong on edges, never inside a flat colour.
The recorded run is in `eval/RESULTS-PHASE-7.md`.

## Checking playback

`transport-check.mjs` measures the playground's transport (Phase 7) through the
dev-only `window.__mareyPlayback` seam. Every requirement compares the live
tree's `snapshotHash()` with `referenceHash(tick)`, the hash of a fresh runtime
replayed from tick 0 the way the exporters sample; "the file plays" is not a
result. For each of the five `src/examples/*.marey`, chosen through the
Examples menu, it seeks to 0, 37, 120 and the end, plays for 1.5 s and pauses,
and plays to the end and presses the toggle. On `scenes/color-sequence.marey`
it edits the editor's text (blue to green while paused at tick 90, again while
playing, a shorter `duration`, five edits 100 ms apart) and checks that the
playhead survives each recompile and that the scene on screen is the last
edit's. It then switches examples and expects the new scene at tick 0, and
saves screenshots of the transport in both themes.

```bash
npx vite --port 5199 --strictPort
node tools/visual-check/transport-check.mjs --out .visual-check/phase7/transport
```

| Flag | Meaning |
|---|---|
| `--out <dir>` | Where `report.json` and the screenshots go (default `.visual-check/phase7/transport`) |
| `--url <origin>` | Dev server origin (default `http://localhost:5199`). The seam is dev-only, so a production build cannot be checked |
| `--headed` | Show the browser window |

`report.json` holds every requirement's result, the time of each backward seek
per example, and each seek's resolution (`state().tick` at the moment its
promise resolved: a seek promise resolves after the seek is performed, not
when it is recorded). Exit code is non-zero if any requirement failed or the
page logged an error. Monaco's own `Canceled` rejection from `Delayer.cancel`,
raised whenever the editor's text is replaced, is counted separately and not
treated as an error. Two traps: the seam throws while a scene is being
replaced, so a script must treat that as "not yet", and a seek promise never
resolves if the scene is replaced mid-seek, so do not await one across an
edit. Look at the two screenshots. The recorded run is in
`eval/RESULTS-PHASE-7.md`.

## Checking the player

`player-check.mjs` measures the embeddable `<marey-player>` (Phase 9A, spec
§6 criteria 2 to 6, the host-font case found after it, and Phase 10C's motion
mode and description) against the built `dist/player/`. It reads frames through
the element's test hook, `el[Symbol.for("marey.player.debug")].liveFramesHash(ticks)`,
which seeks the live playback and hashes the tree on screen the way
`sampleFrames` does. That makes the result comparable with the `frames` hash
`marey export` prints, and every requirement is such a comparison:

1. **Agreement** (`player/agreement.html`): for a physics scene, a staggered
   reveal and a text scene, `liveFramesHash` over the ticks
   `marey export --fps 30` samples (0, 4, 8, ...) equals the `frames` hash of
   `marey export --format lottie --fps 30`. A control with every tick shifted
   by one must hash differently, and the text scene must fetch the player's
   own font with a 200.
2. **Context budget** (`player/many.html`): 24 autoplay players, 400 px tall,
   over a magenta page. At load no player more than two screens down holds a
   canvas, and no `render-*.mjs` request precedes the first player coming near
   view. Player 0 is paused on tick 200, the page is scrolled to the bottom
   and back in 400 px steps, and player 0 must come back on a new canvas with
   the same `liveFramesHash([200])`. At the bottom every player in view has a
   canvas, its pixels in the screenshot are the scene's background and not
   magenta, and no `webglcontextlost` fired on a player in view. No sample
   may find a canvas far from view, and every canvas the page released must
   have fired `webglcontextlost`: the player leaves the context loss to
   PixiJS's own destroy, and the run must log no `WebGL:` console warning.
3. **Reduced motion**: with `prefers-reduced-motion: reduce` emulated, an
   `autoplay` bounded scene is paused on `currentTime === duration`.
4. **Errors** (`player/errors.html`): a type error, a 404 `src`, a text scene
   whose font request the script aborts, and no source each fire `error` with
   their code. The type error's box must show the `line:col [CODE]` that
   `marey check` reports for the same text.
5. **`currentTime`**: a set on a playing embed reads back at once and keeps it
   playing; `currentTime = 0` then `pause()` gives the CLI's frame-0 hash (a
   one-frame export, `--duration 0.25 --fps 4`). Following `<video>` (spec
   §3.3), the getter must still read 0 straight after that `pause()`, and on
   a paused embed a set followed by `play()` must play from the new time.
6. **Font host** (`player/font-host.html`): a page that declares its own
   `JetBrains Mono` `@font-face`, not yet used when the player mounts, as a
   docs site styling its code does. The face's file is a different font on
   purpose. The text scene must mount with no error, its `liveFramesHash`
   must equal the export's `frames` hash, and the page's own `JetBrains Mono`
   text must measure as wide as the page's file does under a family nothing
   else uses: the player's face must not take over the page's. Before the
   player registered its face under a family of its own, both failed: the
   scene was refused with `PLAYER_FONT_UNAVAILABLE`, and the page's text drew
   in the player's file.
7. **Motion mode** (`player/motion.html`, Phase 10C spec §4.3):
   `motion="full"` draws the frames `marey export` prints and
   `motion="reduced"` those of `--motion reduced`. The emulated
   `prefers-reduced-motion` then flips mid-playback. Two of the page's own
   listeners, one created before every player's and one after, read the
   playhead in the task of the change, and the page reads it again when the
   player names the new canvas, before its first frame: all three must be the
   same tick, playing. The flip must fetch nothing and fire no second `ready`.
   A flip back while paused must stand on the same tick, its frame hash going
   from the reduced variant's to the full variant's. The `motion` attribute is
   then changed with a seek pending, three times in one task, and with a load
   in flight; an unknown value, a player out of view, the count of preference
   listeners across a removal and a return, and the autoplay gate follow.
8. **Accessibility tree** (the same page, spec §5.2): the node Chromium
   exposes for each canvas, over the DevTools protocol, must be an image named
   by the first two sentences `marey describe` prints and described by all of
   them. An author's `aria-label` must win and stay as written, a flip must
   give the new canvas the reduced variant's description, and a source that
   does not compile must leave neither a description nor an image.

```bash
node tools/visual-check/player-check.mjs --out .visual-check/phase9a/player
```

| Flag | Meaning |
|---|---|
| `--out <dir>` | Where `report.json` and the screenshots go (default `.visual-check/phase9a/player`) |
| `--only <list>` | A comma-separated subset of `agreement`, `currentTime`, `reducedMotion`, `errors`, `fontHost`, `motion`, `accessibility`, `many` |
| `--headed` | Show the browser window |

It needs no dev server. It runs `npm run build:player` (and
`build:export-page` and `build:cli` for the references), then serves the
repository root from its own `node:http` server on a free port, prints the
port, and closes it before exiting. `npm run build` empties `dist/`, so
a run after an app build rebuilds the player first anyway.

`report.json` holds every check, the reference export lines, the many-player
page's request order, the canvases held at each scroll step, every
`webglcontextlost` event with whether its player was in view, and console
warnings counted apart from errors. Exit code is non-zero if any check failed,
a page raised an error, or the console logged an error other than the 404 and
the aborted font request the script causes on purpose. Look at the two
screenshots: `agreement.png` shows each scene on its last sampled frame, and
`many-bottom.png` the last two players drawing over the magenta page.

Two traps. A player only mounts near the viewport, and the hook rejects with
`not mounted` until it has, including for a while after `ready`: the script
retries it for up to 30 s, so scroll a player into view before asking. And
`ready` and `error` do not bubble and fire once per load, so the pages attach
their listeners in a classic script before the module defines the element.

## Checking the documentation site

`site-check.mjs` measures the documentation site (Phase 9C spec §6.4,
`docs/architecture/site.md`) against a production build, not the dev server:

```bash
npm run build
npx vite preview --port 5199 --strictPort    # leave this running
node tools/visual-check/site-check.mjs --out .visual-check/site
```

It reads the page list from the build's `sitemap.xml`, adds `/404.html`, and
refuses to run against a server that is not serving a production build. Each
requirement is a named check:

| Check | What it requires |
|---|---|
| `pages` | Every page loads with a 200 and no console error, page error, failed request or error status. The page is scrolled top to bottom with every solution opened and every Run pressed, and every player slot (a sample, card, stage, hero or lesson embed) must fire `ready`; slots the pool kept waiting are then scrolled to one by one. Any `error` event fails. No more than 12 pooled players may be connected at once. |
| `editor` | On `/learn/animate/`, an edit that compiles gives the player a new `src` and reaches `ready`; an unknown property is listed as `line 2, col …` and dims the player; Reset restores the text and plays it again. |
| `search` | `/` opens search, Escape closes it, Ctrl+K reopens it empty, a query lists grouped results with the first selected, the arrow keys move the selection, and Enter opens the first result. |
| `mobile` | No page scrolls sideways at 390 px, and no lesson or guide at 360 px. |
| `budget` | The JavaScript a page loads before any player mounts, gzipped, is under 90 kB. Each player's own IntersectionObserver (its 200 px margin) is given one that never reports, so no player asks for its renderer, while the pool still makes players that compile and fire `ready`. Holding the renderer chunk's request instead does not work: Vite's preload helper fetches its dependency chunks beside it. |
| `text` | A lesson sample with `text` reaches `ready`, and the scene font comes from `/assets/fonts/JetBrainsMono-Regular.ttf` with a 200 (spec C21). |
| `pool` | `/gallery/` at 1280x900 and at 1280x2400, scrolled top to bottom in 300 px steps. With the page still, every card on screen must get a player within 4 s, except those over the 12-player limit when more than 12 cards are on screen at once. Then jumped up and down. Never more than 12 players in the page (spec C20). |
| `controls` | On a gallery scene, a lesson sample and lesson 14's embed: a playing player's bar fades with the pointer away and nothing focused, and after a mouse click on its play button; it shows on hover, while paused, while a control has the keyboard focus (Enter on the play button, focus on the seek bar), and on a touch screen (`docs/architecture/site.md`). Each step waits up to 5 s for the opacity it expects, and a step that expects the bar to stay up then samples it for 700 ms, several times the fade, and fails on any sample below 1. |
| `nojs` | With JavaScript off, `/learn/`, a lesson and `/gallery/` render with their heading and navigation, and no search button. |
| `shots` | A screenshot of every gallery scene and every lesson showcase at its poster time, with the control bar removed. |

| Flag | Meaning |
|---|---|
| `--out <dir>` | Where `report.json` and the screenshots go (default `.visual-check/site`) |
| `--url <origin>` | The preview's origin (default `http://localhost:5199`) |
| `--only <list>` | A comma-separated subset of the checks above |
| `--pages <list>` | Limit `pages` and `mobile` to these paths. In Git Bash, set `MSYS_NO_PATHCONV=1`, or the paths are rewritten to Windows paths |
| `--gpu` | Launch Chromium without forcing SwiftShader, to see what a GPU-backed context logs (use with `--headed` on a machine with a GPU) |
| `--headed` | Show the browser window |

`report.json` holds every check's measurements: per page, the slots by kind,
how many reached `ready`, the most players connected, every problem and every
console warning; the JavaScript per page by file; the 390 and 360 px widths;
the gallery's connected-player samples; and each screenshot's requested and
shown time. Exit code is non-zero if any requirement failed.

Look at every `gallery-*.png` and `showcase-*.png`: the check proves each
scene reached `ready` and was seeked to its poster time, not that the frame
is the one its brief describes. A screenshot is taken after an exact seek
through `currentTime`, preceded by one throwaway seek, because the first
capture after `ready` can come before the canvas has painted. `check.mjs`'s
`--at` captures are timed from page load rather than seeked, so they land a
little early and the first can be blank; use this check, or a seek of your
own, for frames that must be exact.

Headless Chromium under SwiftShader has logged `GPU stall due to ReadPixels`
performance warnings on pages with several players (none in the runs recorded
in `eval/RESULTS-PHASE-9C.md`). They are warnings, not errors, and are counted
in `report.json` apart from errors.

## Forcing a device-limit refusal

`videoContract.ts`'s `deviceLimitDiagnostic` refuses a coded size larger than
the device's `MAX_TEXTURE_SIZE`/`MAX_RENDERBUFFER_SIZE` (spec §2.3). It is
unit-tested directly as a pure function, but `videoPipeline.ts`'s one-line
integration of it — reading the export `Application`'s own GL limits and
throwing if it refuses — is exercised by nothing headless, and no real
device this project runs on has limits small enough for any shipped scene to
trigger it naturally (Phase 5C Task 1 fix round 1, mutation (c): deleting
that one `if` line left `npx vitest run` green at 946/946).

`device-limit-check.mjs` closes that gap without touching production code:
Playwright's `page.addInitScript` patches
`WebGL2RenderingContext.prototype.getParameter` to force
`MAX_TEXTURE_SIZE`/`MAX_RENDERBUFFER_SIZE` to a small value *before any of
the app's own scripts run*, then calls `window.__mareyExportVideo` (purely
as a convenient entry point into the shipped `runVideoExport`, same
reasoning as every other dev-seam-based script here) and checks that it
throws `VIDEO_EXCEEDS_DEVICE_LIMITS`. The patch lives entirely in the
harness's init script — no dev-only global, no production hook, and nothing
in `src/` changes; the shipped pipeline's own `gl.getParameter` calls are
what get exercised, against a browser API this script has temporarily lied
to. Every other WebGL parameter name passes through to the real
implementation, so PixiJS's own context setup is unaffected.

```bash
node tools/visual-check/device-limit-check.mjs \
  --scene tools/visual-check/scenes/linear-motion.marey \
  --limit 100
```

| Flag | Meaning |
|---|---|
| `--scene <path>` | A `.marey` file. Required — no `default` fallback. Its coded size (2x the scene's own declared size) must exceed `--limit` in at least one dimension, or there is nothing for the refusal to fire on |
| `--container <name>` | `mp4` or `webm` (default `mp4`) — the refusal fires before either container's own codec-level check |
| `--fps <n>` | Export frame rate (default 30) |
| `--duration <s>` | Export bound in seconds, overriding the scene's own `duration:` |
| `--limit <n>` | The forced `MAX_TEXTURE_SIZE`/`MAX_RENDERBUFFER_SIZE`, in pixels (default 100) |
| `--url <origin>` | Dev server origin (default `http://localhost:5199`). Same `--strictPort` trap as `check.mjs` |
| `--headed` | Show the browser window |

Exit code is non-zero unless the export throws exactly
`VIDEO_EXCEEDS_DEVICE_LIMITS` — a scene whose coded size fits under `--limit`
(the control case) or any other refusal both count as failures, so a
weakened or deleted device-limit check cannot pass silently.

## Checking the playground layout

`playground-check.mjs` measures the redesigned playground's layout (Phase 6B,
spec §9.7). It loads the app at 1440 x 900 and 390 x 844 in both themes at a
device pixel ratio of 2 (the screenshots are 2880 x 1800 and 780 x 1688 pixels,
as spec §11 reviews them), waits for the status to read "compiled", saves a
screenshot, and asserts that no two
top-bar controls intersect or leave the viewport, that the plate frame's aspect
ratio equals the scene's 800/600 within 1 px, that the caption reads `800 × 600`
and `12 s`, and that each menu (Examples and Export on desktop, Examples and
More on a phone) opens with Enter, moves with ArrowDown and closes with Escape
with focus back on its button. The log sits under its status strip: folded on a
phone, open on desktop, where the check folds it and asserts that the 36 px
strip remains and the editor grows. At 320 x 640 it repeats the top-bar
assertions.
At 760 x 900, the narrowest desktop layout (the phone breakpoint is 759), it
runs them in the normal state and again while New shows its "Clear editor?"
confirmation.

```bash
node tools/visual-check/playground-check.mjs [--url http://localhost:5199] [--headed]
```

It writes `.visual-check/6b/{desktop,phone}-{light,dark}.png` and
`.visual-check/6b/report.json` (every assertion's result, plus every console
error), and exits 1 if anything failed. Look at the four screenshots (layout is measured in CSS pixels, so the ratio of 2 changes only how sharp they are): the
assertions measure geometry, not whether the layout looks right.

Wait for focus to move into a menu before pressing the next key. Opening a menu
shows it first and focuses its first item in an effect, so a script that presses
ArrowDown and Escape straight after Enter can land them on the button and fail
about half the time.

## Environment

Needs `playwright` (a devDependency) and its Chromium download:

```bash
npx playwright install chromium
```

`lottie-check.mjs` additionally needs `lottie-web` (devDependency, its UMD
build loaded from `node_modules` with no network access) and, only under
`--renderer dotlottie-web`, `@lottiefiles/dotlottie-web` (also a
devDependency). dotlottie-web's bundle defaults to fetching its WASM binary
from a jsdelivr/unpkg CDN; `lottie-check.mjs` routes that request to the
local copy in `node_modules` instead (`page.route`), so `--renderer
dotlottie-web` does not depend on outbound network access either, even
though Playwright's Chromium here happens to have it.

`video-check.mjs` and `quality-check.mjs` additionally need `mediabunny`, loaded the same way —
its self-contained ESM bundle
(`node_modules/mediabunny/dist/bundles/mediabunny.mjs`) is injected into the
page inline, with no network access. Unlike every other package named on this
page, `mediabunny` is **not** a devDependency: Phase 5B's Task 5 made it a
production dependency (`package.json`, `dependencies`, pinned exactly at `1.58.0` like `matter-js`, ruling R50), because the
shipped export button imports it too, so it ships inside the built app bundle
a real visitor downloads. It is licensed **MPL-2.0**; source is at
<https://github.com/Vanilagy/mediabunny>.

Headless Chromium has no GPU, so the launch args force SwiftShader. Without them
PixiJS cannot get a WebGL context and every capture is blank. WebGPU is
unavailable headless; PixiJS falls back to WebGL, which is fine.

If captures come back blank, check whether the browser has WebGL at all before
suspecting the renderer:

```bash
node tools/visual-check/smoke.mjs
# expect: {"ok":true,"renderer":"ANGLE (... SwiftShader ...)"}
```

Output goes to `.visual-check/`, which is gitignored.
