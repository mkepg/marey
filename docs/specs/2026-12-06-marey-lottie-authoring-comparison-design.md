# Lottie authoring comparison: Marey source versus raw Lottie JSON

**Date:** 2026-12-06. **Status:** design, decided by the owner's standing
instruction to proceed without a review round. Run and recorded on
2026-12-16: results in `eval/RESULTS-LOTTIE-AUTHORING.md`. The clause table in
§5.3 and the `background` clause were amended while the judge was validated,
before any author ran; §8 lists every amendment with its date and reason.

## 1. The question

Does a model produce better Lottie files when it writes Marey and the
compiler exports Lottie, than when it writes the Lottie JSON itself?

Every earlier authorability round (`eval/BRIEFS.md`, `eval/BRIEFS-LAYOUT.md`)
measured Marey against its own compiler. None compared it with the format it
exports to. This one does, with one judge for both: every file, from either
arm, is played in lottie-web and graded on the pixels it draws.

It also answers a second question that the first one raises. Marey's Lottie
export covers a bounded subset of the format (renderer.md, "The Lottie encoder
boundary"). Four briefs ask for things that subset lacks. They show which
missing features would cost Marey most, and whether its existing primitives
can approximate them.

## 2. Goals, non-goals, anti-goals

**Goals**

- A pre-registered verdict on the core briefs, under a rule fixed before any
  author runs (§6).
- A per-brief list of where each arm fails, so the result says *why*, not only
  *who wins*.
- For the four gap briefs, a recorded decision per feature: a candidate for
  the language, or not.

**Non-goals**

- No language or exporter change. `src/` is untouched.
- Not a benchmark. Two arms of four authors each, one model family.
- Not a test of AI that writes a program to generate Lottie. Both arms write
  their files directly, with no commands. That third arm is the obvious
  follow-up and is recorded as such.

**Anti-goals: what would make this worthless even if it ran**

- A judge shaped to Marey's output. A checker that reads Marey's layer names,
  or the IR, or the encoder's property layout, would score the Marey arm on
  its own terms. The judge reads pixels only, and is validated on hand-written
  raw Lottie references as well as Marey exports (§5.4).
- Briefs written so that only one arm can pass. The core briefs sit inside
  the subset both arms can express; the gap briefs are labelled and scored
  separately.
- Moving the rule after seeing the results.

## 3. Approaches considered

1. **Pixel judge in a real player (chosen).** Render every file with
   lottie-web's canvas renderer in Chromium, extract colour-matte features at
   fixed times, and apply per-brief clauses to the features. Format-agnostic,
   and it measures what a viewer would see. Costs a browser stage that CI
   cannot run, so the features are written to a committed report and the
   clauses run headless in the eval suite.
2. **Structural judge on the JSON.** Evaluate layer transforms and shape
   items with `lottieEvaluate.ts`. Rejected: that reader was written for the
   encoder's own subset and cannot evaluate what raw authors will write
   (shape-group transforms, `el`/`rc`/`sh` items, text layers, masks,
   precompositions). Extending it to the full format is a second Lottie
   player, and it would be judged against itself.
3. **Human or model rating of renders.** Rejected: unrepeatable, and it
   reopens the question of whether the rater favours one arm.

## 4. The briefs

All scenes are 800 × 600 on a background of `#101820`. Every file must be
exactly the stated length. Positions are in pixels from the top-left, y down;
"clockwise" is as seen on screen. The briefs' text is what authors see; the
clauses in §5.3 are not shown to them.

### Core briefs (inside both arms' reach)

| Id | File | Brief |
|---|---|---|
| C1 | `fade-title` | The word HELLO in white (`#FFFFFF`), about 80 px tall, centred in the scene. It fades from invisible to fully visible over the first 1.5 seconds, then holds. Length 2 s. |
| C2 | `slide-card` | A 100 × 100 red (`#E63946`) square, vertically centred, starts just outside the left edge (its right edge touching x = 0) and slides right until it is centred in the scene, over 1 second, decelerating as it arrives. Then it holds. Length 1.5 s. |
| C3 | `pulse-dot` | A cyan (`#2EC4B6`) circle centred in the scene. Its radius is 50 at 0 s, grows smoothly to 70 at 1 s, and shrinks back to 50 at 2 s, repeating forever. Length 4 s. |
| C4 | `spin-bar` | A 200 × 60 yellow (`#FFBE0B`) bar centred in the scene, horizontal at 0 s, turning clockwise about its centre at a constant speed of one full turn every 3 seconds, forever. Length 6 s. |
| C5 | `cross-fade` | Two 200 × 200 squares, an orange (`#FB8500`) one centred at (250, 300) and a blue (`#219EBC`) one centred at (550, 300). Over the first 2 seconds the orange one fades from fully visible to invisible while the blue one fades from invisible to fully visible, at the same time. Then they hold. Length 2.5 s. |
| C6 | `grid-16` | A 4 × 4 grid of 40 × 40 green (`#8AC926`) squares, 100 px between neighbouring centres in both directions, the grid centred in the scene. Nothing moves. Length 1 s. |
| C7 | `stagger-in` | Eight 40 × 40 pink (`#FF006E`) squares in a row at y = 300, centres from x = 120 to x = 680, 80 px apart. Each fades from invisible to fully visible over 0.5 s; the leftmost starts at 0 s and each of the others starts 0.2 s after its left neighbour. Length 2.5 s. |
| C8 | `radial-dots` | Twelve orange (`#FB8500`) dots of radius 12, evenly spaced around a circle of radius 200 centred in the scene, the first at 12 o'clock. Nothing moves. Length 1 s. |
| C9 | `bar-chart` | A bar chart of the values 3, 7, 2, 9, 5, 8, 4, left to right: seven blue (`#3A86FF`) bars, each 60 px wide with 20 px between neighbouring bars, all rising from a baseline at y = 500, each 40 px tall per unit of value, the chart centred horizontally. Nothing moves. Length 1 s. |
| C10 | `drop-ball` | A red (`#E63946`) ball of radius 30, at rest with its centre at (400, 100) at 0 s, falls under gravity to the bottom edge of the scene, bounces several times with each bounce lower than the last, and comes to rest on the bottom edge by 4 s. It does not move sideways. Length 5 s. |
| C11 | `collide-stack` | Three 100 × 100 boxes at x = 400, at rest at 0 s: purple (`#8338EC`) centred at y = 450, green (`#8AC926`) at y = 250, yellow (`#FFBE0B`) at y = 50. They fall under gravity onto the bottom edge of the scene and onto each other, never passing through one another, and come to rest by 4 s as a stack: purple at the bottom, green on it, yellow on top. Length 5 s. |
| C12 | `three-act` | A 160 × 60 purple (`#8338EC`) bar centred at (200, 300), horizontal. Strictly one step after another: first it turns 90° clockwise about its centre over 1 s; then it slides right until centred at (600, 300) over 1 s; then it fades out over 1 s. Length 3.5 s. |

### Gap briefs (beyond Marey's current Lottie subset)

| Id | File | Brief |
|---|---|---|
| G1 | `gradient-panel` | A 400 × 200 rectangle centred in the scene, filled with a horizontal linear gradient from pure red (`#FF0000`) at its left edge to pure blue (`#0000FF`) at its right edge. Nothing moves. Length 1 s. |
| G2 | `rounded-card` | A 300 × 200 white (`#FFFFFF`) rectangle centred in the scene, with corners rounded to a radius of 40 px. Nothing moves. Length 1 s. |
| G3 | `draw-line` | A straight white (`#FFFFFF`) line 6 px thick from (100, 300) to (700, 300) that draws itself from left to right at a constant speed over the first 2 s: at 0 s nothing is drawn, at 1 s it reaches x = 400, at 2 s it is complete. Then it holds. Length 2.5 s. |
| G4 | `ring` | An unfilled cyan (`#2EC4B6`) circle outline centred in the scene: radius 100 to the middle of the stroke, stroke 10 px wide, nothing inside it. Nothing moves. Length 1 s. |

## 5. The judge

### 5.1 Render

`eval/lottie-authoring/render.mjs` is a Node script that loads each file into
lottie-web 5.13 (the repository's pinned dev dependency) with the canvas
renderer, on an `about:blank` page in Chromium with the launch flags
`tools/visual-check/lottie-render-worker.mjs` uses. It never loads the Marey
app, so the defect that worker's header documents cannot occur.

A time t maps to the frame a looping player shows: `ip + ((t × fr) mod (op −
ip))`, rendered with `goToAndStop(frame, true)`. Every sample time is below
the brief's length, so a file of the right length is never wrapped.

The canvas is read with `getImageData` and composited over `#101820`, so a
file that omits its background fails only the background clause (§5.3), and
its objects are still judged.

A file is **valid** when it parses as JSON, lottie-web's `DOMLoaded` fires
without a thrown error or `data_failed`, and no page error is raised while
any sample renders.

### 5.2 Features

`eval/lottie-authoring/features.mjs` is a pure function of an RGBA buffer and
a feature spec, and runs both in the page and in Node tests. For each colour
c a brief names, each pixel p gets a coverage estimate

  α = clamp(((p − bg) · (c − bg)) / |c − bg|², 0, 1)

kept only if |p − (bg + α(c − bg))| ≤ 24 (8-bit units), else 0. This reads an
antialiased edge or a half-faded fill as partial coverage of one colour, and
rejects a pixel of another colour that merely projects onto it.

Per colour, at each sample time:

- `ink`: Σα.
- `box`: the bounding box of pixels with α ≥ 0.5.
- `components`: 4-connected components of α ≥ 0.5 with area ≥ 20 px, each
  with area, centroid, bounding box and orientation. Orientation is the
  principal axis from second central moments, in degrees in (−90, 90], y down,
  clockwise positive.
- `regions`: the mean α over each box the brief names.

Plus, per frame: `points`, the composited RGB at each point the brief names;
and `nonBgBox`, the box of pixels differing from the background by more than
24 in any channel.

### 5.3 Clauses

`eval/lottie-authoring/predicates.ts` holds one clause list per brief. Every
clause is a function of features only. Tolerances: 3 px on positions and
lengths, 3° on angles, unless a clause states its own. "Visible" means region
α ≥ 0.9; "invisible" means region α ≤ 0.05.

Every brief has two shared clauses: `valid` (§5.1) and `length`
(`(op − ip) / fr` within one frame of the stated length). `background` (all
four corner pixels within 8 of `#101820` at t = 0) is reported per scene but
scored as a separate count, not as part of a scene's pass, because a model
leaving the background transparent says little about motion authoring. The
corners are read as lottie-web drew them, before compositing, and must be
opaque (amendment A1, §8).

| Id | Clauses (sample times in seconds) |
|---|---|
| C1 | white `ink` at 0 at most 5% of the `ink` at 1.9; `ink` at 0.75 in [0.1, 0.9] of the `ink` at 1.9; at 1.9 visible (`ink` ≥ 0.85 × the summed area of the white components), white `box` centred on (400, 300) within 10 px and 50 to 110 px tall; white `ink` non-decreasing over 0, 0.375, 0.75, 1.125, 1.5. *Amended: A2, A3, A4.* |
| C2 | no red ink at 0 (at most 300, a 3 px sliver of the square); at 1.2 one red component, 100 × 100, centred (400, 300); right edge x at 0.25, 0.5, 0.75, 1.0 strictly increasing, and the last increment at most 0.8 × the larger of the first two (decelerating); centroid y 300 at every sample where a component exists. *Amended: A3, A8.* |
| C3 | at 0, 1, 2, 3: radius from area (√(area/π)) 50, 70, 50, 70 within 2 px; at 0.5 and 1.5 strictly between 50 and 70; centroid (400, 300) at every sample. |
| C4 | one yellow component at every sample 0, 0.25, …, 5.75; at 0 orientation 0°; each 0.25 s step turns +30° clockwise (mod 180) within 3°; centroid (400, 300). |
| C5 | at 0 orange visible, blue invisible; at 1 both region α in [0.1, 0.9]; at 2.2 orange invisible, blue visible; regions are each square's inner 160 × 160. *Amended: A3.* |
| C6 | 16 green components, each 40 × 40; centres on a 100 px lattice in both axes; the mean centre (400, 300). |
| C7 | regions are each square's inner 30 × 30; at 0.6 squares 4 to 8 invisible and square 1 visible; at 0.6 region α non-increasing left to right; at 2.2 all eight visible and centred at x = 120 + 80k, y = 300. |
| C8 | 12 orange components of radius 12 within 1.5 px; every centre 200 from (400, 300); angles 30° apart, one at 12 o'clock, within 1.5°. |
| C9 | 7 blue components; widths 60; bottoms at 500; heights 120, 280, 80, 360, 200, 320, 160 left to right; gaps 20; leftmost minX + rightmost maxX = 800 within 4. |
| C10 | samples every 0.05 s; one red component throughout; centroid x 400; y at 0 is 100; the first six increments non-decreasing within 1 px and the sixth at least 2 px more than the first (accelerating, *amended: A5*); maximum y in [560, 573] (reaches the floor, never sinks into it); at least two rebounds, a rebound being a rise of ≥ 15 px after a descent; each apex after a rebound lower than the one before; y 570 at every sample from 4.0. |
| C11 | samples every 0.05 s; one component per colour throughout; at 0 centres as stated; from 4.0 centres purple (400, 550), green (400, 450), yellow (400, 350) within 5 px and each box 100 × 100 within 4 px; at every sample no two boxes overlap by more than 4 px in both axes, and no box's visible area falls more than a 4 px strip (4 × √area) below its largest over the run, adding back any strip the canvas edge cut off (*amended: A6*). |
| C12 | at 0.5 orientation clockwise in [5°, 85°] and centre x 200; at 1.0 orientation 90° and x 200; at 1.5 orientation 90°, x strictly between 230 and 570, purple `ink` ≥ 0.9 × 9600 (the bar's full area); at 2.0 x 600; at 2.5 `ink` in [0.1, 0.9] × 9600; at 3.2 `ink` ≤ 0.05 × 9600. *Amended: A3, A7.* |
| G1 | `nonBgBox` 400 × 200 centred; point (210, 300) has R ≥ 200 and B ≤ 60; point (400, 300) has R and B both in [80, 175]; point (590, 300) has B ≥ 200 and R ≤ 60. |
| G2 | white `box` 300 × 200 centred; the four points 6 px in from each corner along both axes are background; the four points 14 px in are white; the midpoints of the four edges, 2 px in, are white. |
| G3 | at 0 no white ink; left end of the white `box` at 100 within 4 px whenever ink exists; right end at 0.5, 1.0, 1.5 at 250, 400, 550 within 15 px; at 2.3 right end at 700 within 4 px and height 6 within 2. |
| G4 | the centre point is background; at 8 angles, points at radius 100 are cyan; points at radii 85 and 115 are background. |

A scene **passes** when every clause except `background` passes.

### 5.4 Validating the judge before any author runs

`eval/lottie-authoring/reference/` holds, per brief:

- a correct Marey scene (`<id>-ok.marey`), for every core brief;
- a correct hand-written raw Lottie file (`<id>-ok.json`) for every gap brief
  and for C1, C3, C4, C5, C12, written in the idioms a Lottie author uses
  (shape-group transforms, `el`/`rc` items, a text layer for C1) rather than
  the encoder's layout;
- at least one wrong file per brief, each wrong in one named way that should
  fail one named clause (a 5 px shift, an anticlockwise turn, a linear slide
  for C2, a ball that sinks into the floor, a fade that is not simultaneous).

The eval test requires every `-ok` file to pass every clause and every wrong
file to fail its named clause. Before the round, three clauses of different
kinds are disabled one at a time to confirm the matching wrong reference's
test goes red (engineering-lessons §2c).

### 5.5 Where the browser stage stops

The vitest eval suite cannot launch Chromium on every run, so `render.mjs`
writes one JSON per file to `eval/report-lottie-authoring/` (validity,
length and the features at every sample time) and an `index.json`; one
file per source keeps each under the repository's 1 MB limit. `eval/lottieAuthoring.test.ts` reads that
report, applies the clauses and the §6 rule, and unit-tests `features.mjs` on
synthetic buffers. The report states the command that regenerates it.

## 6. Protocol and the decision rule

**Arms.** Arm M writes Marey; arm L writes Lottie JSON. Four authors per arm
(M: A to D; L: E to H), each an isolated instance of one model at one tier,
each writing all sixteen briefs: 64 files per arm.

**Readable material.** Arm M: the surface `eval/BRIEFS-LAYOUT.md` allows
(the worked example, the editor completions and hovers, `docs/LANGUAGE.md`,
`site/content/learn/`). Arm L: nothing in the repository; it works from what
the model already knows about Lottie. Neither arm may run commands or open
the web. This asymmetry is the real-world one, a model knows Lottie from
training and must be given Marey's documentation, and is recorded, not
removed.

**Rounds.** Round 1 is blind: every file is written before any is checked.
Then each invalid file goes back to its author with the exact validator
output, up to three more rounds. Arm M's validator is `marey check` followed
by `marey export --format lottie` at 30 fps and the brief's length; arm L's
is the §5.1 validity check, reporting the JSON parse error or lottie-web's
error text. Neither validator reports anything about what the file draws.
Fidelity is judged on the first valid version; authors never see a render or
a clause result.

**Primary metric.** Core scenes passing (§5.3), out of 48 per arm.

**Rule, fixed before the round.**

- Marey is the better authoring route for these briefs if arm M passes at
  least 8 more core scenes than arm L and arm M's first-round validity count
  is not lower than arm L's.
- Raw Lottie is the better route if arm L passes at least 8 more than arm M.
- Otherwise, no clear difference.

Eight of 48 is one sixth of the sample. It is a descriptive threshold, not a
significance test, and the results report Fisher's exact p alongside it.

**Gap features.** A gap brief's feature becomes a candidate for the language
if arm L passes it in at least 3 of 4 scenes and arm M in at most 1. If arm M
passes it in 3 or more by approximating with existing primitives, the result
records that the feature is not needed for this brief.

**Descriptive numbers** (no rule attached): per-arm first-round validity,
rounds to validity, the authored file size, per-clause failure counts, and the
authors' recorded uncertainties.

## 7. What this cannot show

- Eight authors, one model family, one tier. Not a benchmark.
- The briefs were written by the people who built Marey, and the core set is
  bounded by what Marey can express. The gap set exists to expose that bias,
  not to cancel it.
- Arm L's knowledge of Lottie comes from training data that cannot be
  inspected; arm M's knowledge of Marey comes from documents in this
  repository.
- Neither arm could run code. A model that writes a program to generate
  Lottie is a different and stronger competitor.
- Compliance with the reading restrictions cannot be verified.

## 8. Amendments

Each entry gives the original wording, the change, the date and the reason.
A1 to A8 were made on 2026-12-06 while the clauses were written and
validated on the reference files (§5.4), before any author ran. A9 and A10
were made on 2026-12-16, before any author file was judged: A10 and the
storage of rounds in A9 while the raw references were written and the round
was prepared, and the location of the results in A9 after the round had run.

- **A1, `background`.** Was: the four corner pixels within 8 of `#101820`
  at t = 0. The features are composited over `#101820` before they are
  measured (§5.1), so a file with no background composited to exactly that
  colour and the clause could not fail. The render stage now also records the
  four corners' RGBA before compositing, and the clause requires alpha 255
  and RGB within 8. A raw reference with no background layer fails it and
  nothing else.
- **A2, C1 by ink, not by region.** Was: "white invisible in the centre box
  at 0", "white region α in [0.2, 0.8] at 0.75", "at 1.9 visible". Glyphs
  never fill a box, so the mean α of any fixed region cannot reach 0.9 for a
  fully visible word. Invisible and mid-fade are now ratios of the white
  `ink` to the `ink` at 1.9, and visible is the white `box` existing at 1.9.
- **A3, mid-transition windows accept any easing.** Was: C1 at 0.75 and C12
  at 2.5 in [0.2, 0.8], C5 at 1 in [0.25, 0.75], C12 at 0.5 orientation 45°,
  and C2 "strictly decreasing increments". The briefs fix no easing except
  where they say "constant speed", and a cubic ease-in is at 0.125 of its
  travel half-way through, so the old windows failed correct files written
  with common easings. Mid-fades are now [0.1, 0.9]; C12 at 0.5 accepts any
  clockwise orientation in [5°, 85°]; C2 accepts ease-out and ease-in-out and
  rejects linear and ease-in (the last of the three quarter-second
  increments at most 0.8 of the larger of the first two).
- **A4, C1 fully visible.** With A2 alone, a word that stopped at 60% opacity
  passed. Visible at 1.9 now also requires the white `ink` to be at least
  0.85 of the summed area of the white components there.
- **A5, C10 accelerating.** Was: the first six increments non-decreasing
  within 1 px. A fall at constant speed passes that. The sixth increment must
  now also be at least 2 px larger than the first; a constant-speed wrong
  reference fails it.
- **A6, C11 occlusion.** Was: no two boxes overlap by more than 4 px in both
  axes. Opaque boxes drawn over one another never show overlapping pixel
  boxes, since the one behind is cut to what remains visible, so the clause
  alone could not fail. A box's visible area may now also not drop more than
  a 4 px strip below its largest over the run. Area lost past the canvas edge
  is added back, taking the box as 100 × 100, so a box falling off the bottom
  is not counted as covered.
- **A7, C12 visibility by ink.** Was: "region α visible" at 1.5, "region α
  in [0.2, 0.8]" at 2.5, "invisible" at 3.2. The bar moves, so no fixed region
  fits it. Visibility is now the purple `ink` against the bar's full area,
  160 × 60 = 9600 px.
- **A8, tolerances the table did not state.** C2 "no red ink at 0" applies
  the 3 px position tolerance: at most 300 px of red ink, a 3 px sliver of
  the 100 px tall square. C1's non-decreasing ink allows a fall of 1% of the
  ink at 1.9, and C7's left-to-right order a rise of 0.01 in region α, for
  rendering noise between held or equally faded frames.
- **A9, storage of rounds and results (2026-12-16).** The storage of
  rounds was fixed before the round, and the location of the results after
  it had run, before any judging. Only each author's final file sits in
  `eval/scenes-lottie-authoring/` as `.marey` or `.json`.
  Every round's text is kept verbatim under
  `eval/scenes-lottie-authoring/rounds/` as `<author>-<file>.round<N>.<ext>.txt`,
  and `eval/rounds-lottie-authoring.json` records the round in which each
  final file became valid. Invalid round files with a judged extension would
  have been taken by the render walk and by CI's check of every tracked
  `.marey`. The corpus results are written to
  `eval/results-lottie-authoring.json` rather than into the report
  directory, because the render stage deletes any report file whose source
  is gone.
- **A10, a C1 sensitivity line (2026-12-16).** While the raw C1 reference
  was written, lottie-web's canvas renderer was found to draw text only from
  glyph outlines embedded in the file (`chars`); a text layer that names a
  font and embeds no glyphs loads without error and draws nothing.
  lottie-web's SVG renderer draws such a layer from a system font; other
  players were not checked. The arm-L prompt says only "Each will be played
  in lottie-web" and names no renderer, and lottie-web's default renderer is
  SVG. This was known before any author ran, and the prompt was kept
  verbatim. The judge stays on the canvas renderer, as pre-registered, and
  the verdict is reported under the rule as written. The results add, as a
  descriptive line, the core-pass difference with C1 left out of both arms,
  the number of arm-L C1 files whose text layer embeds no glyphs, and the
  totals if those files are counted as passes. An arm-L C1 failure of this
  kind comes from the judge's renderer, not from the file.
