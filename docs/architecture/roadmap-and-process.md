# Roadmap and process detail

`docs/specs/2026-09-09-marey-engineering-roadmap-design.md` is the
authoritative roadmap from Phase 3C onward. It changed the project's purpose:
Marey now optimises for a **complete, provable engineering artifact with a
declarable finish line**, not for adoption. The door to users is left open —
package, license, CLI, README stay in — but acquisition work (a GitHub Action,
documentation integrations, a gallery, adoption metrics) moved past the finish
line. Read its §1 for the evidence that forced the change; two research
documents in `docs/research/` own the underlying measurements.

`2026-09-01-marey-product-roadmap-design.md` remains the historical record of
Phases 3A and 3B and of why export was pulled ahead of physics breadth. It is
superseded from Phase 4 onward — that is the 2026-09-09 document's own §16.
**Its §6 (the Phase 4 section itself) complicates that**, opening with "Unchanged
from the previous roadmap §9, and still authoritative as written there." Both
cannot be true as general statements about the same document. They agree on
every actual Phase 4 requirement — §6.1–6.4 restate the old §9 verbatim in
substance — so nothing in Phase 4's execution ever turned on which one governs.
Where the distinction would matter, the specific statement governs the general
one: §6 speaks to Phase 4 by name, §16 speaks to document authority overall, so
treat the old roadmap's §9 as authoritative for what Phase 4 requires and §16
as authoritative for everything else about the old document's standing. The earlier
`2026-08-26-physics-shared-world-design.md` remains authoritative for the
motion-graphics direction, decisions D1–D18, and completed Phases 0–2; its
Sections 8–12 are historical and superseded. **Treat all three documents'
settled decisions as deliberate**. If you believe one is wrong, say so
explicitly rather than quietly deviating.

## Phase history

- **Phase 0 — deterministic clock: done**, merged at `717de75`.
- **Phase 1 — shared Matter.js world: done** on `phase-1-shared-world`.
  Objects genuinely collide, tumble, settle and sleep. Adds decisions D13–D15
  and corrects §6.2's unit conversions, which were written against Matter 0.19.
- **Phase 2 — compound groups: done** on `phase-2-compound-groups`. A `group`
  with `physics` welds its children into one Matter compound body, so a
  multi-part logo tumbles as one object. Adds decisions D16–D18 and fixes two
  live defects §7 did not anticipate: a group's collision box was positioned at
  its origin while sized from its children's extent (measured 100px adrift), and
  any `physics` block inside any group simulated at local coordinates read as
  scene coordinates — so a `template` carrying physics placed every instance at
  `(0, 0)`. It also found and fixed three defects in the tick/paint seam that
  had nothing to do with groups; **read its execution notes before Phase 3**,
  particularly the note on why invariant 3's old wording caught none of them.
- **Phase 3A — language foundations, cuts, and renames: done** on
  `phase-3a-language-foundations`, merged at `aa4ba0f`. Unified the four
  hand-synced property lists into one contract, `LANGUAGE_CONTRACT` in
  `languageContract.ts`; removed its ghost reservations (`anchor`, `width`,
  `height`); landed `let`,
  `handoff`, `fit`, and `layer` with no compatibility aliases — the old
  spellings are now a named parse error, not silently accepted; retained the
  deliberate language cuts under an executable regression matrix; and fixed
  the deterministic-AST, validator (physics cost ceilings, physical-line
  rejection, handoff duration), yoyo-completion, and evaluation-harness
  (R1/R2 report-clobbering) defects. Migrated every first-party `.marey`
  fixture, corpus, and this guidance to the final vocabulary. Browser-checked
  across seven Chromium scenes and production-built.
- **Phase 3B — generative expressiveness: done** on
  `phase-3b-generative-expressiveness`. Gave the language an expression layer:
  list literals (nestable), an inclusive `A to B` range, indexing and
  `length`, `%`, the six comparisons, `and`/`or`/`not`, `if C then A else B`
  in **value position only**, and `sin`/`cos` in **degrees**. `generate NAME
  from A to B` is removed in favour of `generate NAME [, INDEX] in LIST`, with
  generated names suffixed by the 0-based ordinal rather than the loop value.
  `pointList` folded into one `list` value kind with a `listOf` constraint, so
  indexing and `length` work on a point list without specifying every list
  operation twice. Every expression still folds to a literal during parsing, so
  `sceneIR.ts` is untouched by the whole phase. It also fixed the pre-existing
  physics silent-drop defect Phase 3A deferred (`TYPE_ONE_PHYSICS`), made the
  design's "data decides values, source structure decides shape" line
  executable in `languageCuts.test.ts`, and added `eval/scenes-3b/` — a
  demonstration corpus rewriting the three hand-unrolled acceptance scenes,
  measured in `eval/RESULTS-3B.md`. Both authorability corpora keep their
  evidence: the only edit in either is the mechanical `from` → `in` header
  rename, and both report JSONs are byte-unchanged. Browser-checked in
  Chromium and production-built. Fast-forwarded onto `main` with no merge
  commit — the phase's final commit is `1645cef`, and three findings from the
  whole-branch review landed after it at `e1dcdd8`. **Read its execution notes
  before Phase 4**: the plan's notes record the frame-selection and
  determinism evidence that Product Gate B builds on.
- **Phase 3C — motion primitives: done and merged.** Fast-forwarded onto
  `main` with no merge commit. The phase's last feature commit is `106683e`;
  its reference, regression fixtures and evidence landed at `0dbfa46`, and the
  independent whole-branch review AGENT-LESSONS §8 requires found **no
  behavioural defect** — its findings were corrections to comments, citations
  and numbers, and landed after the phase at `de0c4c0` and `160964d`. The
  three gaps were found by construction on 2026-09-09 — a staggered reveal cost
  a no-op `sequence` wrapper per object, a baseline-anchored bar needed a
  hand-computed centre coordinate, and `scale: (1, 0)` was rejected outright —
  and all three are closed. `animate` gained `delay`, in seconds, **spent once
  before the first iteration and never re-armed**, so a looping animation's
  period stays `duration` and varying `delay` across generated objects varies
  phase rather than period. Shapes gained `origin`, an `IRPoint` in normalised
  bounding-box units defaulting to `(0.5, 0.5)`, which becomes the container
  pivot — so `position` places the origin rather than the geometric centre, and
  `(0.5, 1)` is a bar that grows from a baseline. `origin` is deliberately
  **not** available on a `group` (`TYPE_ORIGIN_ON_GROUP`): D16 makes a group's
  pivot its own local origin, never derived from its children. The scale rule
  split in two: a negative component is still `TYPE_INVALID_SCALE` everywhere,
  now with wording that names negativity rather than claiming zero is illegal,
  while **a zero component is rejected only for objects that participate in
  physics**, as the new `TYPE_ZERO_SCALE_PHYSICS` — so `scale: (1, 0)` is now
  legal and the `0.001` workaround is gone. Both rules were extended to
  `animate`'s `to`, which previously was validated by kind alone; that is a
  narrowing, and it carries a regression test. The phase also reconciled
  `origin` through the physics seam at five sites: a body is placed at its
  bounding-box centre rather than its pivot, and a bottom-origin object's
  centre is tracked through a scale animation. Design in
  `2026-09-09-marey-phase-3c-motion-primitives-design.md`; **read the plan's
  execution notes before Phase 4.** Current-phase status is stated once, in
  `docs/architecture/README.md` — update that line and this bullet together.
- **Phase 4 — composition and export foundation: done and merged.**
  Fast-forwarded onto `main` with no merge commit; the phase's last commit is
  `2e72ef7`. The independent whole-branch review AGENT-LESSONS §8 requires
  found three Important defects and twenty Minor findings, a single fix wave
  addressed all of them, and the scoped re-review of that wave passed with no
  finding left open. The three Important defects are worth knowing because
  nine task reviews missed all of them: `FrameSnapshot` silently dropped
  `visible`, which the renderer writes inside `advanceOneTick()`, so a culled
  object would have vanished from every exported frame while the hash stayed
  byte-identical; `SamplerPlan` was structurally typed, so "holding a plan is
  proof the request was validated" was a convention until it was branded; and
  the cross-machine hash claim this phase measured false survived in its own
  spec, now carrying a dated correction rather than a silent rewrite.
  **Read the plan's execution notes before Phase 5A.**
  Adds a
  finite scene-level `duration` (validated; orthogonal to any per-object
  `animate`/`physics` duration, which it does not replace); one deterministic
  frame sampler, `frameSampler.ts`'s `sampleFrames`, a headless sibling of
  `LiveDriver` that drives `SceneRuntime.advanceOneTick()` and
  `paintExactTick()` from an output-frame index rather than a wall clock; a
  PNG sequence exporter (`pngSequence.ts`'s `applySnapshot`, reached through
  `renderer.extract.canvas`, which sidesteps the `preserveDrawingBuffer` trap
  §6.3 warned about rather than enabling that flag); a compiler surface
  (`compileSource.ts`) decoupled from the Web Worker, so the CLI and the
  export path share one pipeline with the editor; and `marey check`,
  including `--export-ready`. The dev-only `window.__mareyExportPng` seam
  (`src/lib/devExportSeam.ts`) lets a browser harness drive the same export
  path a future `marey export` CLI will, constant-folded out of production
  builds (confirmed by building and grepping `dist/`). Exit is Gate B (roadmap
  §6.4): full evidence in `eval/RESULTS-GATE-B.md`, one section per
  criterion with the reproducing command and a performed-and-restored revert.
  **Two claims were falsified by measurement, not argument, and both matter
  beyond this phase.** (1) The frame sampler's per-tick painting was
  originally justified by an argument that `spawnAnim` *must* see
  paint-written state; the plan's own prescribed experiment disproved it —
  `tickAnim` already snaps a completing runner's value in the tick phase
  regardless of paint cadence — so per-tick painting is kept as the
  conservative choice, not a proven necessity, and a `sequence`-bearing scene
  remains untested for cadence sensitivity. (2) `hashFrames`'s docstring
  claimed that hashing simulation state rather than pixels "carries the
  determinism claim across machines as well as across runs"; measured false —
  `compound-logo.marey`'s hash matches bit-for-bit between headless Node and
  Chromium, `radial-dots.marey`'s does not, traced to `Math.sin` returning a
  different last bit at 240° between Node's V8 and Playwright's bundled
  Chromium V8. `Math.sin`/`Math.cos` are "implementation-approximated" by
  ECMA-262 and carry no IEEE-754 correctly-rounded guarantee, unlike
  `+ - * /` and `Math.sqrt`; `parseExpr.ts` folds `sin`/`cos` to literals at
  parse time, so any scene using trig can bake the divergence into its IR.
  Corrected in `frameHash.ts`'s docstring and recorded in
  `eval/RESULTS-GATE-B.md`. **Read the plan's execution notes before Phase
  5A** — they carry the full defect list (source and plan both), mutation-test
  counts against their suite sizes, and the deferred findings (25 of them; the
  largest is that `compiler.worker.ts` has no automated test at all, so its
  branch order and its six exact log strings are guarded by nothing).
- **Phase 5A — baked Lottie is done and merged.** The independent whole-branch
  review AGENT-LESSONS §8 requires found **no behavioural defect** — its one
  Important finding was that Criterion 2's pixel tolerance is a property of the
  command that measures it, not a fixed number, and the fix at the time was
  disclosure rather than re-measurement. **That is closed as of 2026-09-18**:
  the root cause was found (two Chromium rasterizers, below) and the harness
  now pins one, so the tolerance is a fixed number again. The scoped re-review that followed found the
  phase's own composed-transform test had been proved load-bearing only against
  its own decode logic, never against the encoder; the missing half was run and
  reddens. Both are recorded in the plan's execution notes.
  A bounded subset; `text` is excluded because the Lottie spec's
  text layer has been open 19 months. Static circle/rectangle/polygon/group
  geometry with baked position, rotation, scale and alpha, fixed duration and
  frame rate, and physics baked to keyframes — the emitted file carries no
  Marey or Matter.js dependency at playback. Unsupported input is refused
  outright rather than degraded: `LOTTIE_UNSUPPORTED_TEXT` and
  `LOTTIE_UNSUPPORTED_LINE` were the whole refusal surface at the time, and
  both were pinned by delete-and-run. **Superseded in Phase 5C** (T8 review
  Minor 1): both codes are gone. `line` is no longer refused — Phase 5C
  Task 2 maps it to Lottie stroke geometry. `LOTTIE_UNSUPPORTED_TEXT` was
  removed in Task 8; the text refusal is now `LOTTIE_TEXT_MISSING_GLYPH`,
  which names the object and the specific character's code point, because
  HarfBuzz-shaped text is now supported and only a glyph the font truly
  lacks is refused. Two structural rules carry the independence claim and are
  grep-checkable: neither `lottieGeometry.ts` nor `lottieEncode.ts` imports
  `pixi.js`, and `lottieEncode.ts` does not import `sceneIR` — it sees
  `FrameSnapshot`s only. The encoder boundary and the **opacity asymmetry**
  (transforms stay parented, opacity flattens, because Lottie parenting
  propagates only the transform) are documented in `renderer.md`.
  Design §11 listed six Lottie facts the published specification did not
  settle; all six were measured in lottie-web 5.13.0 and carry two dated
  corrections — the second because a first draft overclaimed what a half-frame
  sample can establish. Exit evidence is `eval/RESULTS-PHASE-5A.md`: a physics
  scene in a third-party player, and a measured tolerance against Marey's own
  PNG export of **max per-channel delta 81 across 0.1185% of pixels** — every
  one of them on an antialiased edge with flat interiors byte-identical.
  That tolerance **was** session-dependent, and is not any more: it was
  root-caused on 2026-09-18 to Chromium rasterizing lottie-web's 2D canvas on
  the GPU or in software — two rasterizers, two discrete answers (60 and 81),
  with the demotion happening part way through a multi-frame run so the
  `--frames` list decided which one drew the compared frame. Marey's own
  output never varied. `lottie-check.mjs` now pins the software rasterizer
  with `--disable-accelerated-2d-canvas`, and 81 / 0.1185% reproduces under
  every `--frames` list. Phase 5A's recorded explanation — that the delta
  tracked how much the content moved between visited frames — was falsified
  by that work, not refined. See Criterion 2 in `RESULTS-PHASE-5A.md`.
  A second renderer, `@lottiefiles/dotlottie-web`, was evaluated and added.
  **Read the plan's execution notes before Phase 5B.** Current-phase status is
  stated once, in `docs/architecture/README.md` — update that line and this
  bullet together.
- **Phase 5B — video is done and merged** (merge commit onto `main`,
  2026-09-24). WebM and MP4 via WebCodecs and the mediabunny muxer (pinned
  at 1.58.0), never `MediaRecorder`. Exit evidence is `eval/RESULTS-PHASE-5B.md`.
  - **What went beyond the plan.** The branch also carries four smaller
    changes: the smiling-face default scene, a generated third-party
    licences file linked from the top bar, the fix for "export breaks the
    next Run" (`destroyExportApp`), and its research docs.
  - **Review coverage.** Those four landed after the independent
    whole-branch review and its fix-wave re-review, and had no independent
    review of their own.
  - **Owner's smoke test.** It found the video visually poor, which none of
    the three exit criteria measures; that is what Phase 5C is for.
  **Read the plan's execution notes before Phase 5C.**
- **Phase 5C — Lottie completion and video quality.** Added by the project
  owner on 2026-09-24. Three pieces:
  - Lottie export of `line`, deferred by Phase 5A §10;
  - Lottie export of `text`, cut by R17 for 5A;
  - a Lottie export button, since the 5A encoder is reachable only through
    the dev seam.
  Plus fixes for the video-export quality the 5B smoke test reported:
  pixelation, and specks in the MP4. The measurements, causes and options
  (with their costs) are in
  `docs/research/2026-09-24-export-quality-findings-and-options.md`, with
  the primary-source note `2026-09-24-video-export-quality-options.md`.
  Which options to take is decided in this phase's design, not here.
  - **Status (2026-09-26): done and merged** (merge commit `081c940` onto
    `main`). The owner chose 2× video (option C) and APNG (option
    B). The phase shipped both, plus Lottie `line`, Lottie `text` as
    HarfBuzz-shaped outlines, and the Lottie button. MP4 specks stay deferred
    to the `marey export` CLI. Evidence is in `eval/RESULTS-PHASE-5C.md`.
    Design: `docs/specs/2026-09-24-marey-phase-5c-lottie-completion-and-video-quality-design.md`.
    Plan and execution notes: `docs/plans/2026-09-24-phase-5c-lottie-video-quality.md`.
  - **Review coverage.** Each of nine tasks had its own review. An
    independent whole-branch review found no Critical and five Important
    issues. One fix wave closed them, and a scoped re-review confirmed it.
    Two commits had no independent review: the three doc-only residuals
    that re-review named, applied afterwards, and this status edit.
- **Phase 6 — packaging and legibility.** Public package, `LICENSE`, a root
  README, `marey check`/`marey export`, and a written account of the
  determinism work. Replaces the old Phase 5B (Distribution); acquisition work
  is deliberately out of scope.
  - **Status (2026-10-07): complete.** Tasks 1-12 are merged on `main`, and
    so are two pieces the owner added within the phase: 6B, the playground
    redesign, and 6C, a smooth animation-to-physics handoff. The README
    (Task 13) and the exit evidence (Task 14) are on `phase-6-finish`. All
    three of roadmap §9.3's exit criteria are closed. The first, the
    package builds and installs from a clean checkout, is closed by CI run
    37596207589 (pull request #1, on `35747ce`): `check:pack` had failed on a
    fresh clone because it installed the tarball with `--offline`, which needs
    registry metadata that `npm ci` does not cache; after the
    `--prefer-offline` fix it passed on the runner, and `check:export` ran in
    CI for the first time at 156 s of a 3 min 56 s job, within spec §9.3's
    ten-minute budget, so CI keeps the full matrix. The second is closed by
    the owner's ruling of 2026-10-07 (spec O6): the one read was by a
    language model, not a person, and no human read was done; its answers
    meet the rubric fixed in spec §6.3, which shows the README carries both
    answers within the word budget, and the owner ruled that sufficient. The
    third is closed by `check --export-ready` and `check:export` on the
    canonical scenes.
    Version 0.4.0 is published on npm as `marey-lang` (2026-10-10; npm refused
    `marey` as too similar to existing names). Evidence is in
    `eval/RESULTS-PHASE-6.md`. Design:
    `docs/specs/2026-09-27-marey-phase-6-packaging-and-legibility-design.md`,
    with 6B's and 6C's own designs and plans dated 2026-10-02 and 2026-10-03.
    Plan and execution notes:
    `docs/plans/2026-09-27-phase-6-packaging-and-legibility.md`.
- **Phase 7 — motion-graphics core.** Color animation, scrubbing, and
  live-edit replay. `stagger` was dropped on 2026-10-07: Phase 3C's `delay`
  already writes a linear stagger in one line, which meets finish-line item 5;
  non-linear distributions need `abs`/`min`/`max` and are further capability
  (roadmap §10, amended).
  - **Status (2026-10-09): done and merged** (fast-forward of `phase-7` onto
    `main` at `1b36cb4`, pushed). It shipped
    `animate { property: color }` on circles,
    rectangles, polygons, lines and text (an sRGB tint on the shapes that
    change colour, display-only, carried through PNG, APNG, video and Lottie
    export); a playback transport (play/pause, restart, a scrub bar, a
    readout) in which seeking replays from tick 0 with the sampler's loop; a
    playhead kept across recompiles and reset when the file is replaced;
    playback that stops at a declared `duration`; and the dev-only
    `window.__mareyPlayback` seam. Evidence is in `eval/RESULTS-PHASE-7.md`:
    colour matches across every output; static output is byte-identical
    except two Lottie documents, which changed in the last digit through the
    rotation fix (`3a32c8a`); seeking equals playing on 25 scenes headless
    and on all five examples in the browser
    (`tools/visual-check/transport-check.mjs`). Design:
    `docs/specs/2026-10-07-marey-phase-7-motion-graphics-core-design.md`.
    Plan: `docs/plans/2026-10-07-phase-7-motion-graphics-core.md`.
- **Phase 8 — remaining physics syntax.** `world`, `lockPosition`,
  `lockRotation`, and `spin`; D13's explicit-body rule remains in force.
  - **Status (2026-10-11): merged into `main` (`2caf55c`).**
    It shipped `world { gravity, bounds }` (world gravity is the default for
    every physics block, and `bounds` picks which scene edges are walls, built
    by one factory, `createWorldForScene`, for the playground and every
    export); `lockPosition` (solid scenery that `animate` can still move,
    with seven named diagnostics for properties and placements it makes
    meaningless); `lockRotation` (infinite inertia); `spin`; the editor and
    `docs/LANGUAGE.md` support; and the Ledges example. Execution found one
    runtime defect, a body asleep on a moving pinned body hanging in mid-air,
    and fixed it. Existing output is unchanged: 25 headless scenes keep their
    sampled-frame hashes (the 17 scenes with text are not hash compared, a
    recorded limit) and the determinism snapshot gained only the new defaulted
    IR fields. An independent whole-branch review found three issues, all
    fixed before the merge. Published on npm as `marey-lang@0.5.1`
    (2026-10-11); 0.5.0 went out without its library and export page and
    is deprecated. Evidence is in
    `eval/RESULTS-PHASE-8.md`, and `eval/RESULTS-FINISH-LINE.md` checks
    roadmap §12's six items. Design:
    `docs/specs/2026-10-11-marey-phase-8-physics-authoring-syntax-design.md`.
    Plan: `docs/plans/2026-10-11-phase-8-physics-authoring-syntax.md`.
- **Finish line.** Phases 3C–8 complete (checked against `eval/RESULTS-FINISH-LINE.md`; declared with the Phase 8
  merge on 2026-10-11). Everything after — the documentation
  site, distribution and integrations, semantic layout, spring easing, derived
  accessibility artifacts, embedded runtimes — is catalogued as further
  capability with no commitment.
- **Phase 9A — embeddable player** (roadmap §13, past the finish line).
  - **Status (2026-11-06): done and merged into `main` (fast-forward).** It
    ships `<marey-player>` as `marey-lang/player`: a custom
    element with `src` or inline-script sources, `autoplay`, `loop` and
    `controls`, a poster frame and reduced-motion handling, `ready`,
    `ended` and `error` events with five `PLAYER_*` codes, and a WebGL
    context budget that releases a context out of view and restores the exact
    frame on return. The playground and the player share one mounting path
    (`mountScene`). Measured in Chromium, the player's frames hash equal to
    `marey export`'s on a physics, a reveal and a text scene. It is
    published on npm as `marey-lang@0.6.0` (2026-11-06; the registry lists
    127 files). Evidence is in
    `eval/RESULTS-PHASE-9A.md`. Design:
    `docs/specs/2026-10-30-marey-phase-9a-embeddable-player-design.md`.
    Plan: `docs/plans/2026-10-30-phase-9a-embeddable-player.md`.
- **Phase 9B — GitHub Action and Gate C** (roadmap §13, past the finish line).
  - **Status: 9B (GitHub Action and Gate C) merged into `main` on 2026-11-13 (fast-forward to `c1808c9`); Gate C measured on the PR #2 runs; evidence in `eval/RESULTS-PHASE-9B.md`. 0.7.0 carries 9B and fitted Lottie keyframes together (below), and was published on npm on 2026-11-20 (127 files).** It adds `action.yml` and `action/` at the repository
    root, `marey check --reporter github`, `examples/starter/` and
    `.github/workflows/action.yml`. Design:
    `docs/specs/2026-11-12-marey-phase-9b-github-action-design.md`.
    Plan: `docs/plans/2026-11-12-phase-9b-github-action.md`.
- **Lottie fitted keyframes — merged into `main` on 2026-11-13; carried by
  `marey-lang@0.7.0`.** Animated tracks export as a few cubic-eased keyframes
  with separated position, and easings that dotlottie-web would otherwise
  share are named. Dusk Hills goes from 23760 keyframes to 3941 (2036666 to
  768839 JSON bytes, 167892 to 39792 gzipped). Design:
  `docs/specs/2026-11-13-marey-lottie-fitted-keyframes-design.md`; plan:
  `docs/plans/2026-11-13-lottie-fitted-keyframes.md`; measurements:
  `eval/RESULTS-LOTTIE-FITTED.md`. Earlier problem statement:
  `docs/specs/2026-11-06-marey-lottie-keyframe-recovery-design.md`.
- **Phase 9C — documentation site and gallery** (past the finish line).
  - **Status: merged into `main` on 2026-11-19 (merge commit `64af52f`),
    pushed and deployed to `https://marey.pages.dev/`; evidence in
    `eval/RESULTS-PHASE-9C.md`.** 14 lessons, six guides, a generated
    reference and a 22-entry gallery, served beside the playground. Version
    notes read "0.7.0 or later"; after 0.7.0 was published the embed snippet
    and the workflow examples moved their pins to 0.7.0. Design:
    `docs/specs/2026-11-13-marey-phase-9c-docs-site-and-gallery-design.md`.
    Plan: `docs/plans/2026-11-13-phase-9c-docs-site-and-gallery.md`.
- **Phase 10A — `from`, spring easing and portable trigonometry** (roadmap
  §13, past the finish line; the first of 10A–10D).
  - **Status: merged into `main` (`b06ea5c`); evidence in
    `eval/RESULTS-PHASE-10A.md`.** It adds `from` on `animate`, `easing: spring`
    with `bounce`, `src/compiler/detMath.ts` (parse-time `sin`/`cos` and the
    spring through operations IEEE-754 specifies exactly) and four diagnostics:
    `TYPE_PARALLEL_ONE_PHYSICS`, `TYPE_BOUNCE_WITHOUT_SPRING`,
    `TYPE_HANDOFF_SPRING` and `TYPE_SPRING_SCALE_PHYSICS`. Design:
    `docs/specs/2026-11-27-marey-phase-10a-from-spring-and-determinism-design.md`.
    Plan: `docs/plans/2026-11-27-phase-10a-from-spring-and-determinism.md`.
- **Phase 10B — layout, measured first** (roadmap §13, R11; the second of
  10A–10D).
  - **Status: merged into `main` (`6163c48`); evidence in
    `eval/RESULTS-PHASE-10B-MEASUREMENT.md`.** A blind round of 36 layout
    scenes, judged by a geometry checker validated on reference scenes, found
    no layout errors, so no layout primitive is built (spec §2.4) and the
    language is unchanged. Design:
    `docs/specs/2026-11-27-marey-phase-10b-layout-design.md`. Plan:
    `docs/plans/2026-11-27-phase-10b-1-layout-measurement.md`.
- **Phase 10C — derived artifacts** (roadmap §13; the third of 10A–10D).
  - **Status: merged into `main` (`d9aba3a`); evidence in
    `eval/RESULTS-PHASE-10C.md`.** One source now yields derived variants
    through `CompileOptions`: string and colour values for top-level `let`s
    (`--set`, `--values`, errors `VALUE_UNKNOWN`, `VALUE_NOT_SETTABLE`,
    `VALUE_KIND`, `VALUE_FILE`), `text`'s `maxWidth` measured from a table
    derived from the shipped font (`TYPE_TEXT_UNMEASURABLE`), a reduced-motion
    variant marked by `motion: essential | decorative` on `animate` (`--motion
    reduced`), and `marey describe`, a description generated from the IR. The
    player gains `motion` and an accessible name and description. The Bakery
    Sign gallery scene and `docs/LANGUAGE.md`'s "Values from outside" are its
    documentation. Design:
    `docs/specs/2026-11-27-marey-phase-10c-derived-artifacts-design.md`. Plan:
    `docs/plans/2026-11-27-phase-10c-derived-artifacts.md`.
- **Phase 10D — a portable C runtime** (roadmap §13, "Other runtimes"; the
  last of 10A–10D).
  - **Status: merged into `main` (`b4ee80e`); evidence in
    `eval/RESULTS-PHASE-10D.md`. 10A–10D ship together as 0.8.0, published on
    npm on 2026-12-04 (150 files).** `marey export --format c` writes a scene as
    a C99 header with every double as an exact hexadecimal constant, and
    `runtime/c/` plays it: the timeline is ported from the TypeScript
    operation for operation, objects with physics are replayed from tracks
    the export sampled, and the core allocates nothing and calls only `sqrt`,
    `fmod`, `floor` and `fabs` from libm. `npm run check:c`, in CI,
    requires the C `frames` hash to equal the export's on every tracked
    scene. `runtime/c/` ships in the package; version notes read
    "`marey-lang` 0.8.0 or later", and after 0.8.0 was published the embed
    snippet and the workflow examples moved their pins to 0.8.0. Design:
    `docs/specs/2026-12-03-marey-phase-10d-portable-c-runtime-design.md`.
    Plan: `docs/plans/2026-12-03-phase-10d-portable-c-runtime.md`. Notes:
    `docs/architecture/c-runtime.md`.
- **Lottie authoring comparison** (past the finish line).
  - **Status: recorded on branch `lottie-authoring`, not yet merged into
    `main`; evidence in `eval/RESULTS-LOTTIE-AUTHORING.md`.** Eight blind
    authors wrote sixteen briefs each, four in Marey and four in raw Lottie
    JSON, and one pixel judge in lottie-web scored every file. Both arms
    passed 44 of 48 core scenes, so under the rule fixed before the round
    there is no clear difference (Fisher's exact p = 1); no gap feature
    became a language candidate. Each arm's four core failures sit on one
    brief with one cause: arm L's C1 text is not drawn by the judge's canvas
    renderer, and arm M's C10 ball drifts sideways in Marey's physics. Design:
    `docs/specs/2026-12-06-marey-lottie-authoring-comparison-design.md`; plan:
    `docs/plans/2026-12-06-lottie-authoring-comparison.md`.

## Reference docs

`docs/LANGUAGE.md` is the formal language reference, specified in
`docs/specs/2026-08-27-language-reference-design.md`. It documents
**behaviour only** — the physics model, freeze vs sleep, `airDrag`'s inverted
range, `yoyo` timing, `handoff`, animation-vs-physics precedence, and the
macro layer's limits. Per-property tables are deliberately absent; a later
phase generates them from `LANGUAGE_CONTRACT`, so the reference is not a
fifth hand-synced list. Its examples are compiled by
`src/compiler/languageDocs.test.ts`, so **a vocabulary rename cannot land
green while the reference still spells it the old way** — that is the
intended failure, not an obstacle; it is what forced Phase 3A's renames to
reach every example in the reference rather than leaving any behind. That
test also rejects any fence tag other than `marey` or `text`, because a
mistagged fence would otherwise be skipped silently and report green.

`docs/plans/` holds step-by-step implementation plans. Each has an
"Execution notes" section recording defects found during execution and issues
deliberately deferred — **read the previous phase's notes before starting the
next one.** Phase 1's record one gap Phase 2 or 3 should close: `adapter.ts` has
no test coverage, and all three bugs found by review were there.
