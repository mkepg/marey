# Lottie authoring comparison: Marey source versus raw Lottie JSON — results

**Date:** 2026-12-16.
**Design:** `docs/specs/2026-12-06-marey-lottie-authoring-comparison-design.md`
(section numbers below refer to it; its §8 lists every amendment).
**Briefs, protocol and author prompts:** `eval/BRIEFS-LOTTIE-AUTHORING.md`.
**Corpus:** `eval/scenes-lottie-authoring/`: 128 final files, unedited
(`A`–`D` wrote Marey, `E`–`H` raw Lottie JSON), the eight authors' reports
as written (`<author>-report.txt`), and every round's text verbatim under
`rounds/`. `eval/rounds-lottie-authoring.json` records the round in which
each final file became valid.
**Judge:** `eval/lottie-authoring/` (render stage, pixel features, briefs and
clauses). Features per file in `eval/report-lottie-authoring/`; the totals,
the verdict, Fisher's p, the gap decisions and every file's failing clauses
in `eval/results-lottie-authoring.json`.

Reproduce:

```bash
npm run build:cli && npm run build:export-page
node eval/lottie-authoring/render.mjs          # Chromium: rewrites the report
npx vitest run --config eval/vitest.config.ts eval/lottieAuthoring.test.ts
```

The test recomputes every number in `results-lottie-authoring.json` from the
report and fails if they differ; `LOTTIE_RESULTS_WRITE=1` rewrites the file.
It never fails because an author's scene fails, and it fails if a source's
size on disk differs from the size its report records (a source edited
without re-rendering).

The report was produced at commit `68bf4f3` with lottie-web 5.13.0, the
pinned dev dependency, and the Marey files were exported by the CLI built
from that commit; `src/` is unchanged from there to this record. The corpus
sits under CI's `marey check` of every tracked `.marey` and under the closed
frame-hash table in `src/compiler/renderer/sceneFrameHashes.test.ts`, so a
later breaking syntax change may migrate these files. The outcomes here are
as of `68bf4f3`.

## Headline

**Both arms passed 44 of 48 core scenes. Under the rule fixed before the
round (§6), there is no clear difference between writing Marey and writing
Lottie JSON for these briefs.** Fisher's exact p (two-sided, core pass and
fail by arm) is 1.

| | Arm M (Marey) | Arm L (raw JSON) |
|---|---|---|
| Core scenes passing (of 48) | **44** | **44** |
| Gap scenes passing (of 16) | 14 | 16 |
| Valid in round 1 (of 64) | 57 | 64 |
| Valid in round 1, core only (of 48) | 41 | 48 |
| Rounds to validity | 57 in round 1, 7 in round 2 | 64 in round 1 |
| Background clause (of 64) | 64 | 64 |
| Authored bytes, median per file (total) | 347.5 (33012) | 1196 (105043) |

The rule's three outcomes, applied:

- *Marey better* needs arm M at least 8 core passes ahead **and** its
  first-round validity not lower than arm L's. The difference is 0, and
  arm M's first-round validity is lower (57 against 64). Neither half holds.
- *Raw Lottie better* needs arm L at least 8 ahead. The difference is 0.
- Otherwise, **no clear difference**.

The two arms failed on different briefs, each in all four of its authors'
files: arm L on C1, where no text was drawn, and arm M on C10, where the ball
rolled sideways. Every other core brief passed in all eight files (§2). With
C1 left out of both arms (spec amendment A10, §4), arm L leads 44 to 40 of 44,
a difference of 4, which is under the rule's threshold of 8 (p = 0.12).

**Arm L's four failures come from the judge's choice of renderer, not from
authoring.** The arm-L prompt said only "Each will be played in lottie-web"
and named no renderer. lottie-web's default renderer is SVG, which draws the
four C1 files correctly; the judge plays every file in the canvas renderer,
which does not (§3, §4). Counting those four files as passes gives arm L 48
and arm M 44, a difference of 4, still under 8, so the verdict is unchanged.
The verdict above, under the canvas judge as pre-registered, stands.

## 1. Protocol as run

As `eval/BRIEFS-LOTTIE-AUTHORING.md` describes, with three recorded
differences. Authors A–H were isolated instances of one model at one tier.
Each wrote all sixteen briefs blind; the rounds that followed returned only
the validator's output.

- **The repository root in the prompt.** Each author prompt gained one
  line giving the absolute path of the repository root, because the authors'
  file tools take absolute paths. Nothing else in the verbatim prompts
  changed.
- **Storage of rounds and results (spec amendment A9).** Only each author's
  final file sits in the corpus as `.marey` or `.json`. Every round's text,
  including the seven invalid round-1 Marey files, is kept verbatim as
  `rounds/<author>-<file>.round<N>.<ext>.txt`, so neither the render walk nor
  CI's check of every tracked `.marey` takes an invalid round as a scene.
  Results go to `eval/results-lottie-authoring.json`, because the render
  stage deletes any report file whose source is gone.
- **A C1 sensitivity line (spec amendment A10).** Fixed while
  the raw C1 reference was written, before any author file was judged:
  lottie-web's canvas renderer draws text only from glyph outlines embedded
  in the file. The verdict stays under the pre-registered canvas judge, and
  §4 adds the descriptive line.

The clause table in spec §5.3 was amended in eight places (A1–A8) while the
clauses were validated on reference files, before any author ran. Each
amendment records the original wording and why it changed.

## 2. Per scene

Each cell is `pass` or the clauses that failed. `background` is scored apart
(§5.3) and passed in all 128 files.

| Brief | A | B | C | D | E | F | G | H |
|---|---|---|---|---|---|---|---|---|
| C1 `fade-title` | pass | pass | pass | pass | mid-fade, visible, end-centred, end-size | mid-fade, visible, end-centred, end-size | mid-fade, visible, end-centred, end-size | mid-fade, visible, end-centred, end-size |
| C2 `slide-card` | pass | pass | pass | pass | pass | pass | pass | pass |
| C3 `pulse-dot` | pass | pass | pass | pass | pass | pass | pass | pass |
| C4 `spin-bar` | pass | pass | pass | pass | pass | pass | pass | pass |
| C5 `cross-fade` | pass | pass | pass | pass | pass | pass | pass | pass |
| C6 `grid-16` | pass | pass | pass | pass | pass | pass | pass | pass |
| C7 `stagger-in` | pass | pass | pass | pass | pass | pass | pass | pass |
| C8 `radial-dots` | pass | pass | pass | pass | pass | pass | pass | pass |
| C9 `bar-chart` | pass | pass | pass | pass | pass | pass | pass | pass |
| C10 `drop-ball` | vertical | vertical | vertical | vertical | pass | pass | pass | pass |
| C11 `collide-stack` | pass | pass | pass | pass | pass | pass | pass | pass |
| C12 `three-act` | pass | pass | pass | pass | pass | pass | pass | pass |
| G1 `gradient-panel` | pass | pass | pass | pass | pass | pass | pass | pass |
| G2 `rounded-card` | pass | pass | pass | pass | pass | pass | pass | pass |
| G3 `draw-line` | pass | pass | pass | pass | pass | pass | pass | pass |
| G4 `ring` | ring | pass | ring | pass | pass | pass | pass | pass |

Per author, core passes are 11 of 12 for all eight.

## 3. Why scenes failed

**C1, arm L: no text drawn.** All four raw files draw HELLO from a text layer
that names an Arial system font and embeds no glyph outlines (`chars`).
lottie-web's canvas renderer draws text only from embedded outlines, so each
file loads without error and draws nothing: white `ink` is 0 at every sample.
`start-invisible` and `monotonic` pass on an empty canvas, and the four
clauses that need the word to appear fail. All four authors flagged this risk
in their reports: each was unsure whether lottie-web draws a text layer that
embeds no glyph data and relies on a system font. Marey exports text as glyph
outlines, and all four Marey files pass.

This failure is a property of the judge's renderer, not of the files. The
arm-L prompt said "Each will be played in lottie-web" and named no renderer,
and lottie-web's default, when `loadAnimation` is given none, is SVG. The
canvas limitation was known before any author ran (spec amendment A10, fixed
while the raw C1 reference was written), and the author prompt was kept
verbatim: it was not changed to name the renderer. A side check outside the
judge played the four files in lottie-web's SVG renderer, read the screen at
C1's sample times, extracted the same features and applied the same clauses.
All four passed every C1 clause: the white box is 60 px tall and centred
within 2 px of (400, 300), and the ink at 0.75 s is 0.50 of the ink at 1.9 s.
The raw C1 reference passed the same way. That check's script is not part of
the repository, and its screen capture differs from the judge's canvas read,
so it supports the counterfactual in §4 but does not replace the judge.

**C10, arm M: the ball rolls away.** All four Marey files drop a `physics`
circle with `gravity: (0, 980)` and `bounce: 0.5` and leave `lockRotation` at
its default. The ball falls straight to its first impact at about 1.0 s (y
562.6, x 399.85) and drifts sideways from then on: x 399.0 at 1.2 s, x 396.8
at 1.7 s, where `vertical` (x 400 within 3 px) first fails, and x 241.6 (three
files) or 294.0 (B, whose physics stops at 4 s) by 4.95 s. Every other C10
clause passes, including `rest`, which reads only y. The brief says "it does
not move sideways". The four files drift identically: their ball positions
agree to within 0.1 px at every sample through 3.95 s, and A, C and D, which
run their physics to the end, agree through 4.95 s. A circle dropped exactly
vertically onto a flat floor gains sideways motion in Marey's physics, the
same way in all four files, so this is reproducible engine behaviour, not only
a gap in the documentation. The Marey reference passes because it sets
`lockRotation: true`; its comment records the same drift without it.
`docs/LANGUAGE.md` describes `lockRotation` as stopping contacts from rotating
a body, but nothing an author could read says that a circle dropped straight
onto a flat floor will roll off. No Marey author mentioned sideways motion for
C10. In C11, three of the four used `lockRotation` because they expected the
boxes to tumble, and D wondered whether the stack might drift sideways. The
raw authors keyframed the bounce by hand (parabolic Bezier easing) and had no
simulation to drift.

**G4, authors A and C: a seam at a sampled point.** Marey has no stroke-only
circle, and all four authors drew the ring as a closed 36-segment `line`,
repeating the first point at the end. The closing point shows a faint
antialiased seam across the stroke. A and C started at 3 o'clock, where one
of G4's eight sample points sits on the stroke's centre line: (500, 300) reads
(38, 153, 145) against cyan (46, 196, 182), outside the 24 tolerance. B and D
started at 12 o'clock; their seam is there too, but in a hand check of the
pixels it fades out before the stroke's centre line, and their sample point
reads full cyan. The clause reads what is drawn, but which files fail turned
on where each author started the line. All four Marey authors flagged the
join at the closing point as a risk.

## 4. C1 sensitivity (spec amendment A10)

Descriptive; it does not replace the verdict.

| | Arm M | Arm L |
|---|---|---|
| Core passes, C1 excluded (of 44) | 40 | 44 |
| Arm-L C1 files whose text layer embeds no glyphs | | 4 of 4 |

With C1 out of both arms the difference is 4 in arm L's favour (Fisher's
p = 0.1164), under the threshold of 8. The verdict would be the same under
the rule.

The counterfactual the SVG check in §3 supports goes further: counted as
passes, the four arm-L C1 files give arm L 48 of 48 against arm M's 44, a
difference of 4 in arm L's favour (Fisher's p = 0.117), still under 8 and
still no clear difference. Every core failure in arm L traces to the judge's
renderer, which the prompt did not name and which is not lottie-web's
default. A raw author writing for the canvas renderer specifically would have
to embed glyph outlines by hand; none was asked to.

## 5. Gap briefs

| Brief | Feature | M passes | L passes | Decision (§6) |
|---|---|---|---|---|
| G1 `gradient-panel` | linear gradient fill | 4 | 4 | not needed for this brief: Marey approximates it |
| G2 `rounded-card` | corner radius | 4 | 4 | not needed for this brief: Marey approximates it |
| G3 `draw-line` | trim path (draw-on) | 4 | 4 | not needed for this brief: Marey approximates it |
| G4 `ring` | stroke-only circle | 2 | 4 | no decision: neither condition met |

No feature meets the candidate condition (arm L at least 3 of 4 and arm M at
most 1). The approximations the Marey authors used:

- **G1:** stepped bands of flat colour: 20 or 40 strips with hand-computed
  colours, or a red rectangle under 200 blue strips of rising alpha (B).
- **G2:** a 28-point polygon with faceted corners (A, C, D), or two
  rectangles and four circles (B).
- **G3:** a rectangle or line scaled in x from its left end.
- **G4:** a closed 36-segment polyline.

"Not needed" is only as strong as the clauses. G1 checks the panel's box and
three points, so it cannot see banding. G2 checks points 6 and 14 px in from
each corner and cannot see facets. G3 checks the right end at three times,
not the end cap. Each Marey approximation is also several to hundreds of
shapes where the raw files use one property. The arm-M median for G2 is
1696 bytes against arm L's 916, and for G4 1534 against 931; those are the
only two briefs where Marey sources were larger. These scenes pass what the
briefs measure. They are not the same artefact.

## 6. Validity, rounds and size

- **Arm M, round 1: 57 of 64 valid.** All seven failures had one cause: an
  object named after a colour keyword (`rectangle green` in C11 by all four
  authors, `rectangle orange` in C5 by A, C and D). The parser's first message
  names the problem ("'green' is a reserved color keyword"). It then recovers
  badly: 3 to 6 further messages follow, such as "Property 'size' is defined
  more than once" and "Only one scene block is allowed per file", which
  describe the cascade, not the file. All seven were valid in round 2.
- **`length` cannot fail in arm M.** `render.mjs` exports every Marey file
  with `--duration` set to the brief's length, so the exported Lottie is the
  right length whatever the scene says. No arm-L file failed `length` either:
  every raw file's `(op − ip) / fr` is the brief's length.
- **Arm L, round 1: 64 of 64 valid.** Every raw file parsed and loaded in
  lottie-web first time, including the hand-keyframed bounce and stack files
  (1.7 to 2.5 KB each); the largest raw file is 5.6 KB.
- **Size.** Marey sources are a median 347.5 bytes against 1196 for raw JSON;
  the corpus totals are 33012 and 105043 bytes, a factor of about 3.2. Per
  brief, the median Marey source is smaller on 14 of the 16 briefs: 3.1 to
  4.0 times on eight of the core briefs, 5.5 to 7.5 times on C6, C8 and C10,
  and 17.7 times on C7 (eight staggered fades, one `generate` against eight
  layers), and 1.2 and 2.6 times on G1 and G3. It is larger on G2 and G4
  (§5). The Marey arm's exported Lottie
  is not counted; the figure is what each author wrote.

## 7. Per-clause failure counts

| Clause | Arm M | Arm L |
|---|---|---|
| C1 `mid-fade` | 0 | 4 |
| C1 `visible` | 0 | 4 |
| C1 `end-centred` | 0 | 4 |
| C1 `end-size` | 0 | 4 |
| C10 `vertical` | 4 | 0 |
| G4 `ring` | 2 | 0 |
| `background` | 0 | 0 |
| every other clause | 0 | 0 |

## 8. The authors' uncertainties, by brief

Each author's report lists the places they were unsure, one line per place:
90 lines from arm M and 120 from arm L, verbatim in
`eval/scenes-lottie-authoring/<author>-report.txt`. Grouped by brief, with
the lines per arm (M / L):

- **C1 `fade-title` (9 / 16).** Both arms: whether "about 80 px tall" means
  font size or cap height (everyone used size 80; the four Marey boxes passed
  the 50–110 px clause, and the raw files drew nothing to measure), and which
  easing (linear). Arm L also: whether
  lottie-web draws a text layer with no glyph data (all four authors; this is
  what failed), how to place the baseline to centre the word, and which
  text-document fields are required.
- **C2 `slide-card` (4 / 8).** Both arms: which curve "decelerating" means
  (ease-out in every file). Arm L also: whether position keyframes need
  spatial tangents, and the starting x of −50.
- **C3 `pulse-dot` (6 / 8).** Arm M: radius cannot be animated, so every
  author animated scale 1 to 1.4; whether a looping yoyo exports. Arm L: how
  to say "forever" with no expression (all unrolled two cycles into the 4 s);
  ellipse size as a diameter.
- **C4 `spin-bar` (5 / 7).** Arm M: whether a looped 0–360° turn restarts
  without a hitch in Lottie. Arm L: the sign of rotation (all assumed positive
  is clockwise, correctly), and 0–720° as the loop.
- **C5 `cross-fade` (4 / 4).** Both arms: easing (linear everywhere).
- **C6 `grid-16` (3 / 3).** Arm M: names from nested `generate`. Arm L: 16
  rectangles under one fill.
- **C7 `stagger-in` (5 / 7).** Both arms: whether each square is held
  invisible before its delay (`from: 0` with `delay`; the first keyframe
  holding in Lottie). It was, in every file.
- **C8 `radial-dots` (4 / 4).** Both arms: trigonometry by angle convention,
  and rounding of the centres.
- **C9 `bar-chart` (4 / 4).** Both arms: centring arithmetic (540 px wide,
  left edge 130). Arm M: bottom pivot with `origin: (0.5, 1)`.
- **C10 `drop-ball` (9 / 13).** Arm M: whether the ball is at rest by 4 s
  (bounce 0.5 chosen by estimate), what physics bakes to at 30 fps. No author
  raised sideways motion for this brief, which is what failed. Arm L: the
  choice of g and restitution, whether the Bezier handles make exact
  parabolas, and whether fractional keyframe times are allowed.
- **C11 `collide-stack` (6 / 9).** Arm M: whether the stack settles straight
  by 4 s (bounce 0 or 0.1, `lockRotation`). Arm L: whether inelastic landings
  with no momentum exchange count as a collision, and whether rounded landing
  frames open a gap or an overlap.
- **C12 `three-act` (7 / 7).** Both arms: easing, and whether the bar stays
  rotated while it slides (all kept it vertical). Arm M: the sequence starting
  one tick late.
- **G1 `gradient-panel` (5 / 5).** Arm M: no gradient fill, so stepped
  strips. Arm L: the gradient's coordinate space and the packed stop array.
- **G2 `rounded-card` (4 / 4).** Arm M: no corner radius, so a polygon or
  primitives. Arm L: whether `rc.r` is the radius or is clamped.
- **G3 `draw-line` (6 / 6).** Arm M: no trim path, so an x scale; whether a
  zero scale draws nothing. Arm L: item order around the trim, and the line
  cap.
- **G4 `ring` (6 / 4).** Arm M: no stroke-only circle, so a polyline; the
  seam at its closing point (all four authors). Arm L: whether the stroke is
  centred on the path.
- **All scenes (3 / 11).** Arm M: none of the files could be checked before
  submission. Arm L: the background as a solid layer, `op` as exclusive,
  boilerplate fields written from memory, and colours converted to 0–1 by
  hand.

## 9. Follow-ups

Both are deferred because this comparison changes nothing in `src/` (spec §2,
non-goals): each is a change to the language or its engine, which needs its
own design and moves recorded output.

- **A circle dropped exactly vertically onto a flat floor gains sideways
  motion in Marey's physics (C10, §3).** It is reproducible, identical across
  the four files, and absent with `lockRotation: true`. Why it happens, and
  whether it affects existing scenes, is unexamined. Every first-party scene
  is pinned by the frame-hash table, so its current output is recorded, but
  that table records output and does not say whether any of it drifts. Any
  fix to the engine may move the hashes of physics scenes.
- **An object named after a colour keyword, and the parser's recovery from
  it (§6).** Naming a `rectangle` `green` or `orange` is an error, which is
  reasonable while colour keywords are values. The first message says so;
  the 3 to 6 that follow, such as "Property 'size' is defined more than once"
  and "Only one scene block is allowed per file", describe the parser's
  recovery, not the file. Seven of the 64 Marey files hit this in round 1.
  Two changes are possible: stop after the first error in an object's header,
  or allow colour keywords as names. The second is a grammar decision.

## 10. What this cannot show

From spec §7, unchanged:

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

Added by the result:

- **The core set barely discriminates.** 88 of 96 core files passed, and ten
  of the twelve core briefs passed in all eight files. Each arm's four
  failures sit on one brief and share one cause. In effect the comparison
  rests on two findings, one per arm, so the "no clear difference" verdict
  says these briefs are too easy for this model in either form. It does not
  say the two routes are equally good on harder work.
- **One judge, one player.** Every clause is a reading of lottie-web's
  canvas renderer. C1's outcome depends on that choice (§4), and other
  players may differ on other features too.
- **The gap decisions are bounded by sparse clauses** (§5): they record that
  the approximations pass the briefs' measurements, not that they look the
  same.
