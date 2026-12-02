# Phase 10C: derived artifacts — implementation plan

**Goal:** One Marey source yields locale variants (values from outside, text
that shrinks to fit), a reduced-motion variant, and a generated text
description, through the compiler, the CLI, the library and the player.

**Architecture:** A `CompileOptions` object (`values`, `motion`) threads
through `compileSource`. Values replace top-level `let` initializers in the
parser's environment. `maxWidth` is resolved in the IR builder from font
metrics derived from the shipped JetBrains Mono file. Reduced motion is an
IR-to-IR pass that swaps decorative motion easings for two internal easings,
`cut` and `hold`, keeping every timing. `describe` reads the compiled IR.

**Tech stack:** TypeScript, vitest, the existing HarfBuzz shaper in
`src/compiler/export/textOutline.ts` (tests only), Playwright Chromium (export
and browser harness).

**Spec:** `docs/specs/2026-11-27-marey-phase-10c-derived-artifacts-design.md`.

## Global Constraints

- `AGENTS.md` binds every commit: explicit staging and `git diff --staged`;
  no `git add -A`, `git add .` or `git add -f`; Conventional Commit subjects;
  no `Co-Authored-By`; committed text never names AI tools or describes the
  assistant workflow.
- All four checks pass before every commit: `npm test`;
  `npx vitest run --config eval/vitest.config.ts`; `npm run build`;
  `npm run build:cli && node bin/marey.mjs check $(git ls-files '*.marey')`
  (`npm run build` clears the CLI build; run `build:cli` after it).
- Run from `C:\Users\gomez\repos\PROGRAMMING_LANGUAGE\marey` with a capital
  `C:`. `core.autocrlf` is on: judge changes with `git diff --stat -- <path>`.
- Branch `phase-10c`. Do not push.
- Browser checks: `npx vite --port 5199 --strictPort`; kill it afterwards and
  confirm the port is free.
- With no options, no existing frame hash moves (closed table in
  `src/compiler/renderer/sceneFrameHashes.test.ts`).
- Names, exactly: `CompileOptions`, `values`, `motion: "full" | "reduced"`;
  CLI flags `--set NAME=VALUE`, `--values FILE`, `--motion full|reduced`;
  command `marey describe`; `describe(source, options?)`; property
  `maxWidth` on `text`; property `motion: essential | decorative` on
  `animate` (default `decorative`); internal easings `cut`, `hold`; codes
  `VALUE_UNKNOWN`, `VALUE_NOT_SETTABLE`, `VALUE_KIND`, `VALUE_FILE`,
  `TYPE_TEXT_UNMEASURABLE`; player attribute `motion="auto|full|reduced"`
  (default `auto`).
- `cut`: y(0) = 0, y(t) = 1 for t > 0. `hold`: y(t) = 0. Not writable in
  source.
- Every new rule gets a delete-and-run check: delete the line implementing
  it, run its test, see red, restore; put the red output in the report.
- `package.json` version does not change.

## Review Focus

1. `--set accent=#ff8800` where `let accent = orange` and `let ring = accent`:
   the ring follows; `ring` itself is reported `VALUE_NOT_SETTABLE` if set.
2. A `handoff: true` decorative position animation under `--motion reduced`:
   the body starts at rest at `to`, at the same tick as in full motion.
3. A decorative `scale` animation with `from` and `delay` inside a sequence
   under reduced motion: holds `from` through the delay, shows `to` from its
   first tick, and the next step starts at the same tick as in full motion.
4. `maxWidth` on a text whose content contains a ligature probe (`->`) and a
   character JetBrains Mono lacks: the probe measures exactly; the missing
   character is `TYPE_TEXT_UNMEASURABLE`.
5. `<marey-player motion="auto">` while the media query flips mid-playback:
   the scene remounts in the other mode at the same playhead time and the
   play/pause state is kept.

---

### Task 1: `CompileOptions` and values from outside

**Files:** `src/compiler/compileSource.ts`, the parser's top-level `let`
binding (`src/compiler/parser/parseBinding.ts` and its caller), a new
`src/compiler/values.test.ts`, `src/package/index.ts`, `src/cli/check.ts`,
`src/cli/exportArgs.ts`, a new `src/cli/valueArgs.ts` (+ test).

**Interfaces:**
- Produces `export interface CompileOptions { values?: Readonly<Record<string, string>>; motion?: "full" | "reduced" }` exported from `src/compiler/compileSource.ts`; `compileSource(source: string, options?: CompileOptions): CompileOutcome`; `compile(source, options?)` in the package.
- Produces `parseValueArgs(argv): { values: Record<string,string>; rest: string[] } | { error: string }` in `src/cli/valueArgs.ts`, reading `--set` and `--values` (later wins per name), producing `VALUE_FILE` errors.

- [ ] **Step 1: failing tests** in `values.test.ts`:
  - `a string let is replaced and its uses follow` (`let title = "Hi"` → `"Salut"`, the text's IR content is `"Salut"`).
  - `a colour let accepts hex and named colours`.
  - `a derived let follows the let it comes from` (Review Focus 1).
  - `an if over a set string picks the branch` (`let lang = "en"`, `color: if lang == "fr" then blue else red`).
  - `VALUE_UNKNOWN lists the settable names`; `VALUE_NOT_SETTABLE` for a number `let` and for a derived `let`, positioned at the `let`; `VALUE_KIND` for `"nope"` into a colour `let`.
  - `no options compiles exactly as before` (same IR as `compileSource(source)` today for every `src/examples` scene).
- [ ] **Step 2: implement.** Parser receives the values map; at a top-level `let` whose initializer is a single string / hex colour / named colour token, the override value is used in place of the token. Unused names after parsing → `VALUE_UNKNOWN`.
- [ ] **Step 3: CLI.** `marey check` and `marey export` accept `--set` and `--values`; tests for `VALUE_FILE` (missing file, non-object, non-string value) and precedence.
- [ ] **Step 4: delete-and-run** each of the four codes.
- [ ] **Step 5: four checks; commit** `feat(compiler): set string and colour lets from outside the source`.

### Task 2: Text metrics and `maxWidth`

**Files:** new `src/compiler/textMetrics.ts` (+ `textMetrics.test.ts`),
`src/compiler/languageContract.ts`, `validator.ts`, `typeChecker/builder.ts`.

**Interfaces:**
- Produces `measureText(content: string, fontSize: number): { width: number } | { missing: string[] }` in `textMetrics.ts`; `UNITS_PER_EM`; the advance table.

- [ ] **Step 1: derive the table.** Read `public/fonts/JetBrainsMono-Regular.ttf` (`cmap` format 4/12, `hmtx`, `head.unitsPerEm`) with a small parser written for this; emit the table as TypeScript. The test re-reads the `.ttf` and asserts the committed table equals it. The parser lives in the test or a `tools/` script, never in the compiler bundle.
- [ ] **Step 2: the shaping test** (spec §3.2): every `text` content in tracked scenes plus `->`, `==`, `!=`, `===`, `www`, `fi`, `AV`, `To`, shaped with `createTextOutliner` from `textOutline.ts`; total advance equals the `hmtx` sum exactly. If any input differs, stop and report (spec: the build stops).
- [ ] **Step 3: failing tests**: `maxWidth leaves fitting text unchanged`; `maxWidth shrinks to the predicted size` (exact formula); `TYPE_TEXT_UNMEASURABLE names the missing characters`; `maxWidth must be greater than 0` (existing range diagnostic); `maxWidth follows a set string` (Task 1's `values`).
- [ ] **Step 4: implement** in the IR builder; the IR's `fontSize` is the effective size.
- [ ] **Step 5: delete-and-run** for `TYPE_TEXT_UNMEASURABLE` and the shrink.
- [ ] **Step 6: four checks; commit** `feat(compiler): shrink text to a maxWidth measured from the font`.

### Task 3: `motion`, the internal easings and `reduceMotion`

**Files:** `languageContract.ts`, `sceneIR.ts` (`IRAnimation.motion`,
`IREasing` + `cut` | `hold`), `typeChecker/builder.ts`, `renderer/easing.ts`,
new `src/compiler/derive/reduceMotion.ts` (+ test), `compileSource.ts`,
CLI `--motion`.

**Interfaces:**
- Produces `reduceMotion(ir: IRSceneNode): IRSceneNode` (pure; returns a new tree); `compileSource` applies it when `options.motion === "reduced"`.

- [ ] **Step 1: failing tests**: easing values for `cut` and `hold`; `reduceMotion` table rows (spec §4.2) one test each; `alpha and color are unchanged`; `essential is unchanged`; Review Focus 2 and 3 as runtime tests sampling ticks (no intermediate value; end ticks equal; hand-off velocity zero); `easing: cut in source is the unknown-easing diagnostic`; `motion: sometimes` is the enum diagnostic.
- [ ] **Step 2: implement.** The IR snapshot gains `"motion": "decorative"` per animation; update it and confirm no frame hash moves.
- [ ] **Step 3: delete-and-run** for each table row.
- [ ] **Step 4: four checks; commit** `feat(compiler): derive a reduced-motion variant that keeps every timing`.

### Task 4: Options through every export

**Files:** `src/cli/exportDriver.ts` and whatever it hands to the headless
page; `tools/cli-check/` export matrix.

- [ ] **Step 1:** `marey export` passes `CompileOptions` (values and motion)
  to its compile and to the page, so PNG, APNG, WebM, MP4 and Lottie of a
  variant all come from the variant's IR.
- [ ] **Step 2:** add matrix rows to `npm run check:export`: one values
  variant and one reduced variant, each exported to every format. If the
  fitted Lottie encoder cannot represent a `cut` within its tolerance, report
  it with the measured error rather than loosening the tolerance.
- [ ] **Step 3:** four checks plus `check:export`; commit
  `feat(cli): export values and reduced-motion variants in every format`.

### Task 5: `describe`

**Files:** new `src/compiler/derive/describe.ts` (+ tests and golden files
under `src/compiler/derive/__golden__/`), `src/package/index.ts`, new
`src/cli/describe.ts`, `src/cli/main.ts`.

**Interfaces:** `describe(source: string, options?: CompileOptions): { text: string } | { errors: CompilerError[] }`; `describeIR(ir): string` used by the player.

- [ ] **Step 1: failing tests** for each spec §5.1 rule (scene sentence, object sentence, a generated run, each verb, loops, reduced wording, physics sentences, named-colour mapping), and golden files for every `site/gallery/` scene.
- [ ] **Step 2: implement; `marey describe`** with `--values`, `--set`, `--motion`.
- [ ] **Step 3: four checks; commit** `feat(compiler): describe a scene in words`.

### Task 6: The player

**Files:** `src/player/element.ts`, `controller.ts`, tests; the browser
harness in `tools/visual-check/` or the player check.

- [ ] **Step 1:** `motion` in `observedAttributes`; `auto` follows
  `matchMedia("(prefers-reduced-motion: reduce)")` including changes;
  remount and seek per spec §4.3 (Review Focus 5).
- [ ] **Step 2:** `role="img"`, `aria-label` (two sentences), hidden full
  description with `aria-describedby`; an author's `aria-label` is kept.
- [ ] **Step 3:** browser check: read the accessibility tree; flip
  emulated `prefers-reduced-motion` and confirm the remount and playhead.
- [ ] **Step 4:** four checks plus `check:pack` (move the pin only with a
  stated reason); commit `feat(player): follow reduced motion and describe the scene`.

### Task 7: Documentation, editor and the locale scene

**Files:** `docs/LANGUAGE.md`, `site/content/` (a guide for variants, the
`text` and `animate` lessons where they list properties), the errors guide,
editor hovers derived from the contract, `site/gallery/` (one locale scene,
its `.md`, `*.fr.json`, `*.de.json`), `site/site.json`, README CLI usage,
`docs/architecture/` status lines with the `MERGE_SHA` placeholder.

- [ ] One step per file group; the site check and the four checks; commit
  `docs(10c): document values, maxWidth, motion and describe`.

### Task 8: Exit evidence

**Files:** `eval/RESULTS-PHASE-10C.md`.

- [ ] Each item of spec §7, with its command, its output, and a reference it
  is measured against. Commit `docs(10c): record the exit evidence`.
