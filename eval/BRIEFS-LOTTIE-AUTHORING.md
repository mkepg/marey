# Lottie authoring comparison — briefs and protocol

Does a model produce better Lottie files when it writes Marey and the compiler
exports Lottie, than when it writes the Lottie JSON itself? This file fixes the
briefs, the protocol and the author prompts before any author runs, so the
result cannot be fitted to the measurement. The design is
`docs/specs/2026-12-06-marey-lottie-authoring-comparison-design.md`; section
numbers below (§4, §5.1, §5.3) refer to it.

Every file, from either arm, is played in lottie-web and judged on the pixels
it draws. The clauses are in `eval/lottie-authoring/predicates.ts`, and
`eval/lottieAuthoring.test.ts` validates them on the reference files in
`eval/lottie-authoring/reference/`: each `<id>-ok` file passes every clause
and each `<id>-<clause>` file fails the clause it names. Authors see neither.

## Conventions

This paragraph (spec §4's opening, without its sentence about the clauses) is
given to authors with the briefs.

> All scenes are 800 × 600 on a background of `#101820`. Every file must be
> exactly the stated length. Positions are in pixels from the top-left, y down;
> "clockwise" is as seen on screen.

## Briefs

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

## Protocol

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

## Author prompts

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
