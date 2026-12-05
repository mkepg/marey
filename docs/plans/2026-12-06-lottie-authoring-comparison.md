# Lottie authoring comparison implementation plan

**Goal:** Measure whether model authors produce better Lottie files by
writing Marey and exporting than by writing Lottie JSON directly, with one
pixel-level judge for both, and record the verdict under a rule fixed before
the round.

**Architecture:** A browser stage (`render.mjs`) plays every file in
lottie-web's canvas renderer and writes colour-matte features at fixed times
to a committed report. A headless stage (`predicates.ts`, run by the eval
suite) applies per-brief clauses to those features. The judge is validated on
correct and deliberately wrong references, Marey and hand-written raw Lottie
alike, before eight isolated authors (four per arm) write sixteen briefs
each.

**Tech stack:** Node ESM, Playwright Chromium, lottie-web 5.13 (existing dev
dependency), vitest (`eval/vitest.config.ts`), the `marey` CLI.

**Spec:** `docs/specs/2026-12-06-marey-lottie-authoring-comparison-design.md`.
Every brief text, clause, tolerance and the decision rule are in its §4 to §6
and are not repeated here.

## Global Constraints

- Repository rules in `AGENTS.md` bind every commit: explicit staging and
  `git diff --staged`; no `git add -A`, `git add .` or `git add -f`;
  Conventional Commit subjects; no `Co-Authored-By`; committed text never
  names AI tools or describes the assistant workflow.
- All four checks pass before every commit: `npm test`;
  `npx vitest run --config eval/vitest.config.ts`; `npm run build`;
  `npm run build:cli && node bin/marey.mjs check $(git ls-files '*.marey')`.
- Run from `C:\Users\gomez\repos\PROGRAMMING_LANGUAGE\marey` with a capital
  `C:`. `core.autocrlf` is on: judge changes with `git diff --stat -- <path>`.
- Branch `lottie-authoring`. Do not push.
- `src/` is untouched. Nothing under `eval/lottie-authoring/` imports from
  `src/`: the judge must not know how Marey encodes Lottie.
- The judge reads pixels only. No clause may read a Lottie document's layer
  names, property layout or keyframes; `length` and `valid` are the only
  clauses that read the document, and they read `fr`, `ip` and `op` only.
- Background `#101820`, scene 800 × 600, coverage residual 24, component
  minimum area 20 px, default tolerances 3 px and 3°.
- Generated files stay out of git: Marey-arm exports and any PNG go under
  `eval/render/lottie-authoring/` (already ignored by `eval/render/`).
  `eval/report-lottie-authoring/` (one JSON per file plus `index.json`) is
  committed, as the earlier eval reports are.
- Marey exports need a built CLI and export page: `npm run build:cli` and
  `npm run build:export-page` before `render.mjs` exports anything.

## Review Focus

1. A file whose `op − ip` is shorter than the brief: the judge must report a
   failed `length` and still render every sample (by the looping map in spec
   §5.1) rather than throw (Task 2 test).
2. A file with no background layer: the transparent canvas must be
   composited over `#101820`, so only `background` fails (Task 1 test).
3. A text layer whose font lottie-web cannot find, or a file that loads but
   draws nothing: `valid` must stay a load-and-error check, and the clauses
   must fail rather than the run crash (Task 2 test with an empty-layers file).
4. An orientation near ±90° (C12 at 1.0 s, C4 every 1.5 s): comparison must
   be modulo 180°, so 89.5° and −89.5° agree (Task 3 test).
5. A JSON file that is valid Lottie for lottie-web but uses a feature the
   judge's features cannot see, such as a matte: features are pixel-derived,
   so this needs no code, but the G2 or G4 raw reference must use a different
   construction (a stroke, a rounded `rc`) from the one most authors will
   choose, to show the judge does not depend on it (Task 4).

---

### Task 1: Pixel features

**Files:**
- Create: `eval/lottie-authoring/features.mjs`
- Create: `eval/lottie-authoring/types.ts`
- Test: `eval/lottieAuthoringFeatures.test.ts`

**Interfaces:**
- Produces, in `features.mjs` (plain ESM with JSDoc, no imports, so the same
  file runs in the page and in Node):
  - `compositeOver(rgba: Uint8ClampedArray, bg: [number, number, number]): Uint8ClampedArray`
    returns an RGBA buffer with every alpha 255.
  - `extractFeatures(rgba, width, height, spec): FrameFeatures`, where
    `rgba` is already composited.
- Produces, in `types.ts`:
  - `type RGB = [number, number, number]`
  - `interface Box { minX: number; minY: number; maxX: number; maxY: number }`
    with `maxX`/`maxY` exclusive, so width is `maxX − minX`.
  - `interface Component { area: number; cx: number; cy: number; box: Box; orientation: number }`
  - `interface FeatureSpec { background: RGB; colours: Record<string, RGB>; regions?: { name: string; colour: string; box: Box }[]; points?: { name: string; at: [number, number] }[] }`
  - `interface FrameFeatures { colours: Record<string, { ink: number; box: Box | null; components: Component[] }>; regions: Record<string, number>; points: Record<string, RGB>; nonBgBox: Box | null }`

- [ ] **Step 1: Write failing tests** on synthetic 100 × 100 buffers built in
  the test file:
  - `a solid 20×10 red rect at (30,40) on bg gives one component, area 200, centroid (40, 45), box {30,40,50,50}, orientation 0`
  - `the same rect rotated 90° gives orientation 90 (or −90 within 1e-6 modulo 180)`
  - `a rect drawn at 45% opacity over bg gives region α 0.45 ± 0.01 and no component` (below the α ≥ 0.5 component threshold)
  - `a pixel of another colour that projects onto red is rejected by the residual` (bg `#101820`, red `#E63946`, pixel `#101880`: α 0)
  - `two touching-diagonal squares are two 4-connected components`
  - `a component of area 19 is dropped, 20 is kept`
  - `compositeOver on a fully transparent buffer gives bg everywhere`
  - `nonBgBox is null on a bg-only buffer and bounds a 1-pixel speck otherwise`
  - `points returns the composited RGB at integer coordinates`
- [ ] **Step 2: Run** `npx vitest run --config eval/vitest.config.ts eval/lottieAuthoringFeatures.test.ts`.
  Expected: FAIL, module not found.
- [ ] **Step 3: Implement** per spec §5.2. Orientation: `0.5 · atan2(2μ11, μ20 − μ02)`
  in degrees, normalised to (−90, 90]; with y down this is clockwise positive.
  Components by iterative flood fill (no recursion: 800 × 600 masks).
- [ ] **Step 4: Run.** Expected: PASS. Then delete the residual check, run,
  see the rejection test fail, restore (engineering-lessons §2c).
- [ ] **Step 5: Four checks, commit.**
  `test(eval): add pixel features for judging Lottie renders`

### Task 2: The browser stage

**Files:**
- Create: `eval/lottie-authoring/render.mjs`
- Create: `eval/lottie-authoring/briefs.mjs` — per brief id: `file`,
  `length`, `times: number[]`, `spec: FeatureSpec` (colours, regions and
  points the spec §5.3 clauses read). Plain data.
- Test: `eval/lottieAuthoringRender.test.ts` (skipped unless
  `LOTTIE_RENDER=1`, since it launches Chromium)

**Interfaces:**
- Consumes: `compositeOver`, `extractFeatures` (Task 1).
- Produces:
  - CLI: `node eval/lottie-authoring/render.mjs [--only <glob>]` renders every
    file in `eval/lottie-authoring/reference/` and, when it exists,
    `eval/scenes-lottie-authoring/`, and writes
    `eval/report-lottie-authoring/<file>.json` per file plus `index.json`.
  - File naming that ties a file to a brief: `<anything>-<brief file>.<ext>`
    or `<brief id>-<label>.<ext>` in `reference/`; `.marey` files are first
    exported with `node bin/marey.mjs export <f> --format lottie --fps 30
    --duration <brief length> --out eval/render/lottie-authoring/<name>.json`.
  - Report shape: per file a `FileReport`; `index.json` is `{ command: string, generated: string, files: string[] }`.
    `FileReport = { brief: string, source: "marey" | "json", valid: boolean, error: string | null, fr: number | null, ip: number | null, op: number | null, bytes: number, frames: Record<string, FrameFeatures> }`
    keyed by the sample time printed with `toFixed(3)`. A Marey file that
    fails `check` or `export` is `valid: false` with the CLI's output as
    `error`.
  - `validate(path): { valid: boolean, error: string | null }` exported for
    the blind round's feedback (Task 5), running exactly the §5.1 validity
    check and nothing else.

- [ ] **Step 1: Write `briefs.mjs`** from spec §4 and §5.3. Sample times:
  C10 and C11 every 0.05 s from 0 to 4.95; C4 every 0.25 s from 0 to 5.75;
  every other brief, the union of the times its clauses name.
- [ ] **Step 2: Write failing tests** (gated by `LOTTIE_RENDER=1`):
  - `a hand-made 1-layer Lottie with a red 100×100 rect at (400,300) renders one red component centred there`
  - `a file with op − ip shorter than the brief still renders every sample` (Review Focus 1)
  - `a file with no background composites to #101820 at the corners` (Review Focus 2)
  - `a file with layers: [] is valid and has no components` (Review Focus 3)
  - `malformed JSON is invalid with the parse error text`
  - `a .marey scene that fails check is invalid with the check output`
- [ ] **Step 3: Run with `LOTTIE_RENDER=1`.** Expected: FAIL.
- [ ] **Step 4: Implement.** One Chromium launch per run with the flags in
  `tools/visual-check/lottie-render-worker.mjs`; page `about:blank`;
  lottie-web loaded from `node_modules/lottie-web/build/player/lottie.min.js`;
  `features.mjs` loaded into the page from its own source (a module import of
  the file's text), never a copy. Frame index per spec §5.1. Exports run in
  a child process before Chromium launches, never in the same Node process
  as the render (the worker header's defect).
- [ ] **Step 5: Run with `LOTTIE_RENDER=1`.** Expected: PASS. Plain
  `npx vitest run --config eval/vitest.config.ts` stays green and skips it.
- [ ] **Step 6: Four checks, commit.**
  `test(eval): render Lottie files in lottie-web and record pixel features`

### Task 3: Clauses and the Marey references

**Files:**
- Create: `eval/lottie-authoring/predicates.ts`
- Create: `eval/lottie-authoring/reference/C<n>-ok.marey` for C1 to C12,
  and wrong references `C<n>-<clause>.marey`, at least one per core brief
- Create: `eval/lottieAuthoring.test.ts`
- Create: `eval/BRIEFS-LOTTIE-AUTHORING.md` — spec §4's tables verbatim,
  §6's protocol, and the two author prompts of Task 5 verbatim

**Interfaces:**
- Consumes: the report (Task 2), `types.ts` (Task 1).
- Produces:
  - `type BriefId = "C1" | … | "C12" | "G1" | … | "G4"`
  - `interface ClauseResult { clause: string; pass: boolean; detail: string }`
  - `judge(brief: BriefId, file: FileReport): { pass: boolean; background: boolean; results: ClauseResult[] }`
    — `pass` excludes `background`, per spec §5.3.
  - `angleDiff(a: number, b: number): number` — distance modulo 180°, in
    [0, 90].

- [ ] **Step 1: Write the Marey references** and run `render.mjs` on them.
  Each wrong reference is wrong in one named way from spec §5.4.
- [ ] **Step 2: Write failing tests:**
  - `angleDiff(89.5, -89.5) is 1` and `angleDiff(0, 179) is 1` (Review Focus 4)
  - `every -ok reference passes every clause` (read from the report)
  - `every wrong reference fails its named clause` (the clause name is the
    file's suffix)
  - `the report covers every reference file on disk` (a stale report fails)
- [ ] **Step 3: Implement `predicates.ts`** per spec §5.3, every clause a pure
  function of `FileReport`. `detail` states the measured value against the
  expected one.
- [ ] **Step 4: Run.** Expected: PASS. Then, for one C2, one C10 and one C11
  clause, make the clause return `true`, run, see the matching wrong
  reference's test go red, restore. Paste the red lines into the task report.
- [ ] **Step 5: Four checks, commit.**
  `test(eval): add the Lottie authoring clauses and Marey references`

### Task 4: Raw Lottie references and the gap briefs

**Files:**
- Create: `eval/lottie-authoring/reference/<id>-ok.json` for G1 to G4 and
  for C1, C3, C4, C5, C12; wrong `<id>-<clause>.json` for each G brief
- Modify: `eval/report-lottie-authoring/` (regenerated)

**Interfaces:**
- Consumes: `judge` (Task 3); file naming (Task 2).

- [ ] **Step 1: Write the raw references by hand,** in Lottie's usual idioms:
  shape layers whose groups carry their own `tr`, `el` and `rc` items, a
  `gf` gradient for G1, an `rc` with `r: 40` for G2, a `tm` trim path for G3,
  a stroke `st` for G4, a text layer with a system font for C1. They must not
  copy the Marey encoder's layout (one null per group, separated position).
  Generating a reference with a throwaway script is allowed; commit only the
  JSON.
- [ ] **Step 2: Regenerate the report; run the suite.** The existing tests
  now cover these files. Expected: PASS for every `-ok`, each wrong file
  failing its clause.
- [ ] **Step 3: Four checks, commit.**
  `test(eval): add raw Lottie references for the authoring judge`

### Task 5: The blind round

Run by hand, not delegated as code. Nothing under `eval/lottie-authoring/`
changes during this task.

**Arm M prompt (verbatim, `<AUTHOR>` A to D):**

> You are writing scenes in Marey, a small language for 2D motion graphics
> that exports to Lottie. You have no prior knowledge of it. You may read
> only: `src/examples/dusk-hills.marey`,
> `src/components/Editor/MonacoEditor/language.ts`,
> `src/components/Editor/MonacoEditor/constants.ts`, `docs/LANGUAGE.md`, and
> the files under `site/content/learn/`. Do not read anything else in the
> repository, do not run any command, and do not use the web.
>
> Write one scene per brief below, all sixteen, before checking anything.
> Save each as `eval/scenes-lottie-authoring/<AUTHOR>-<file>.round1.marey`.
> Each will be exported to Lottie at 30 fps for the length the brief states.
> If a brief asks for something you believe Marey cannot express, write the
> closest scene you can and say so in your report.
>
> Then write a report to `<REPORT_PATH>`: one line per place you were unsure
> how to express something or whether a number was right, naming the brief.
>
> <the sixteen briefs, the conventions paragraph from spec §4>

**Arm L prompt (verbatim, `<AUTHOR>` E to H):**

> You are writing Lottie animation files (the Bodymovin JSON format) by
> hand. Do not read any file in this repository, do not run any command, and
> do not use the web; work from what you know about the format.
>
> Write one Lottie JSON file per brief below, all sixteen, before checking
> anything. Save each as
> `eval/scenes-lottie-authoring/<AUTHOR>-<file>.round1.json`. Each will be
> played in lottie-web.
>
> Then write a report to `<REPORT_PATH>`: one line per place you were unsure
> how to express something or whether a number was right, naming the brief.
>
> <the sixteen briefs, the conventions paragraph from spec §4>

`<REPORT_PATH>` is `eval/scenes-lottie-authoring/<AUTHOR>-report.txt`.

- [ ] **Step 1:** dispatch the eight authors, isolated, one model, one tier.
- [ ] **Step 2: Validity rounds.** For every round-1 file run the arm's
  validator (spec §6). An invalid file goes back to its author with the
  validator's exact output, up to three more rounds. The first valid version
  is saved as `<AUTHOR>-<file>.marey` or `.json`, unchanged; a file still
  invalid after round 4 is saved under the final name as its last version
  and judged invalid. Record each file's round in
  `eval/scenes-lottie-authoring/rounds.json`.
- [ ] **Step 3:** commit the corpus with the round files and reports.
  `test(eval): add the blind Lottie authoring corpus`

### Task 6: Results

**Files:**
- Modify: `eval/lottieAuthoring.test.ts` — when the corpus exists, judge
  every final file and write per-arm totals, the rule's verdict, Fisher's
  exact p (two-sided, on core passes) and the gap decisions into the report
  under `results`. This test reports; it does not fail on an author's
  failure.
- Create: `eval/RESULTS-LOTTIE-AUTHORING.md`
- Modify: `docs/architecture/README.md` and
  `docs/architecture/roadmap-and-process.md` (one status line each, the
  same words), per engineering-lessons §5b.

- [ ] **Step 1:** regenerate the report over references and corpus; add the
  corpus judging.
- [ ] **Step 2:** write the results file: headline and verdict under the
  pre-registered rule; per-scene table (brief × author, pass or the failing
  clauses); per-arm first-round validity, rounds, bytes; per-clause failure
  counts; gap decisions; the authors' uncertainty lines grouped by brief;
  protocol deviations; spec §7's limits.
- [ ] **Step 3:** four checks, commit.
  `docs(eval): record the Lottie authoring comparison`
