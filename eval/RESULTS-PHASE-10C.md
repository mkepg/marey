# Phase 10C results: derived artifacts

Measured on 2026-12-02 and 2026-12-03 on branch `phase-10c`. Every number
below was produced by the command beside it, re-run for this document; none
is quoted from an earlier record. The product code (`src/`, `site/`,
`public/`) is the same at every commit from `93bf447` to `6eb3ad5`: the
commits after `93bf447` add measurement code only. Where each command
ran: section 1 on `b9a58b9`; the revert checks (sections 1.4, 3.2 and 6.1)
and the `tools/eval-10c/` scripts on `5eb0d19`; the four checks (section 6.2) on
`6eb3ad5`; sections 2, 3, 4.1 and 5 on trees from `93bf447` to `c38d4fd`;
the player check (section 4.2) on `93bf447`; and `check:export`,
`check:pack` and the site check (sections 6.3 to 6.5) on `c7950ca`.
Sections 4.1, 4.2, 6.2 and 6.4 to 6.6 were then run again after the
description fix described below, on the commits they name. Raw
output is in `.visual-check/10c/` (git-ignored; re-run the commands to
regenerate it).

Design: `docs/specs/2026-11-27-marey-phase-10c-derived-artifacts-design.md`
(exit evidence in section 7). Plan:
`docs/plans/2026-11-27-phase-10c-derived-artifacts.md`. Phase base: `a03516b`
(the plan's commit).

Scope of every browser number: Playwright 1.62.1's Chromium 151.0.7922.34
(headless; `marey export` launches it with SwiftShader, `EXPORT_LAUNCH_ARGS`)
against Node 22.13.1 (V8 12.4.254.21-node.22), on one Windows machine.

The site check ran against `npx vite preview --port 5199 --strictPort`,
serving `npm run build`'s `dist/`. The server was stopped afterwards, and
`netstat` showed no listener on 5199. `marey export`, `player-check.mjs` and
`check:pack` start their own browsers and servers and use no dev server.

Seven commits were added while gathering this evidence, each because a
section 7 item had no command that measured it, a check had been fitted to
the number it checked, or a measurement rested on a script that was not
committed:

- `ebcf3e9` `test(eval): check the reduced-motion variant of every tracked scene`.
  Item 3 asks for every tracked scene with a decorative position, rotation or
  scale animation. The suite had runtime tests of hand-written fixtures
  (`reducedMotionRuntime.test.ts`) and none over the tracked scenes.
  `eval/reducedMotion.test.ts` runs each such scene in both modes, tick by
  tick, and checks the item's three clauses (section 3). Its second test
  measures the reduced Lottie at a cut ("What this does not show").
- `c7950ca` `test(cli-check): measure the locale variants from the exported pixels`.
  Item 1 asks for an ink box measured from pixels and a size checked against
  the formula; nothing measured either. `tools/cli-check/locale-check.mjs`
  does (section 1).
- `c38d4fd` `test(eval): measure the hand-off from a one-tick animation in the reduced variant`.
  "What this does not show" states that a one-tick hand-off keeps its
  velocity in the reduced variant. Nothing measured that. A third test in
  `eval/reducedMotion.test.ts` does.
- `6358e36` `test(cli-check): bound the ink box by the rasteriser's measured ink`.
  The ink-width bound in `c7950ca` was fitted to the French line, the one that
  had failed its first version (below). It is replaced by a bound derived
  from a measurement of the rasteriser and of how PixiJS places a text
  texture (section 1.3). No bound became wider.
- `b9a58b9` `test(eval): commit the 10C measurement scripts`. The revert
  checks, the text-scene hashes and three counts in "What this does not show"
  came from scripts kept only in the git-ignored output directory. They are
  now in `tools/eval-10c/`, and every number they give was re-run from there.
- `5eb0d19` `test(eval): refuse a dirty tree and run vitest from an upper-case drive`.
  The first full run of `revert-check.mjs`, started from a Git Bash path
  (`/c/...`), found no tests in its unbroken baseline (the lower-case drive
  trap of `docs/engineering-lessons.md` section 6); stopping it then killed
  the process before its restore ran, and one mutated line in
  `src/cli/valueArgs.ts` was put back with `git checkout`. The script now
  upper-cases the drive for its child processes, refuses to start if a file
  it would mutate has uncommitted changes, and prints each file before
  mutating it.
- `6eb3ad5` `test(cli-check): state what the rasteriser's ink bounds were measured to show`.
  A comment in `locale-check.mjs` gave a reason for the rasteriser's ink
  reaching past the outline that was not measured; it now states only what
  was measured. This commit was made before the four checks were run on its
  tree; they were run straight after and pass (section 6.2).

Two checks had their rule changed after a first run failed and before they
were committed:

- **The ink-width bound** (section 1.3). The first version of
  `locale-check.mjs` required the headline's ink box to be within 2 px of the
  outline's ink width. French measured 541 px against 538.464 and failed. The
  bound committed in `c7950ca`, `[floor(w), ceil(w) + 2]`, was chosen after
  reading that French frame, so French sat on it with no margin and the
  "+2" was not derived from anything. `6358e36` replaces it with a bound
  derived from the measured rasteriser ink and the texture's placement, which
  is the same or narrower for all three lines.
- **The reduced-motion check's window** (section 3). The first version of
  `eval/reducedMotion.test.ts` sampled each animation's completion tick and
  took the end value from the full variant's paint there. It failed on
  `domino-run` and `hourglass` at values that belong to physics, not to the
  animation. The window was changed to end one tick before completion and the
  end value to `start + (to - start) * 1`, before `ebcf3e9`.

After this record was first written, a review of the whole branch found
that the description left out the words of every text in a run or inside a
group: title-card said none of its 3 texts, toy-box none of its 32 and
bar-chart-reveal 1 of its 15. The first version of this record listed that
under "What this does not show". Since `<marey-player>` hands the
description to a screen reader as the canvas's description, and words
drawn in an image belong in its text alternative, it was fixed in code
instead, with the review's smaller findings:

- `be241f6` `fix(compiler): voice the words of every text in the description`.
  A run of texts lists its members' words; a text inside a group has its own
  sentence. Spec 5.1 is amended (2026-12-03), and toy-box joins the
  over-bound list (section 4.1).
- `97ea6ed` `fix(compiler): say "are each", not "each are", in run sentences`.
- `dbf01d8` `fix(player): keep playing when the description fails`. A throw
  in `describeIR` rejected `load()` and the scene never mounted.
- `d4de51a` `docs: name compared strings among the frames hash's inputs`;
  `ee2a9d5` `test(eval): stop the revert checks on Ctrl+C, and say how a
  file is restored`; `5886d5b` `refactor(cli): write the export usage's line
  break as an escape`; `27e9b71` `test(eval): count texts quoted more
  often than drawn`.

These change product code, so sections 4.1, 4.2, 6.2 and 6.4 to 6.6 and
the description bullets of "What this does not show" were run again after
them, on the commits each section names. Sections 1, 2, 3, 5 and 6.3 measure
exports, metrics, reduced motion and frame hashes, which none of these
commits touches (the one export file changed, `src/cli/exportArgs.ts`, has
its usage text checked byte-identical before and after), and stand as first
measured; section 5's table is part of `npm test`, which passes.

Each new check was run with the rule it checks broken and went red; the red
output is in the section that uses it, and `tools/eval-10c/revert-check.mjs`
re-runs every one. The exception is `locale-check.mjs`'s repeat check (each
language exported twice must be byte-identical): it compares an export with
itself, no rule of the language can be removed to make the two runs differ,
and it was not run red.

## 1. Locale variants

Scene: `site/gallery/bakery-sign.marey`. Its headline is the string `let
title`, drawn by `text headline` with `fontSize: 48` and `maxWidth: 620`; the
opening hours are `let hours`, drawn at `fontSize: 26` with the same
`maxWidth`. `bakery-sign.fr.json` and `bakery-sign.de.json` beside it set both
in French and German; English is the source with no values.

Command (after `npm run build:package`):

```
node tools/cli-check/locale-check.mjs
```

It runs `marey export site/gallery/bakery-sign.marey --format png --fps 30
--duration 2 --out <dir> [--values <file>]` twice per language (60 frames; the
sign is in place from 1.2 s), and measures the last frame. Output:
`.visual-check/10c/locale-check-fix1.txt`. It ended `locale-check: all passed`, exit
0.

### 1.1 Three distinct exports, each repeatable

| Language | Headline | Bytes (60 frames) | SHA-256 of the frames | Second export | Last frame's pixels (SHA-256) | `frames` hash |
|---|---|---|---|---|---|---|
| en | Fresh bread each day | 1 880 631 | `70df6ed24be95bf5` | byte-identical, all 60 frames | `f5e1bc86b669926e` | `aac5b170` |
| fr | Pain frais du matin | 1 858 714 | `f1671a5dc69a0ba5` | byte-identical, all 60 frames | `4ffbe194144ea06c` | `aac5b170` |
| de | Jeden Morgen frisches Brot | 2 008 406 | `8729e27c96dd2be4` | byte-identical, all 60 frames | `6e37cad602180bc4` | `aac5b170` |

The three exports differ in their bytes and in the decoded pixels of the
measured frame. Frame by frame, en and fr differ in 54 of 60 frames, en and de
in 54, fr and de in 53. Between en and fr the frames that agree byte for byte
are frames 0 to 5, while the falling sign's text is still above the top
edge.

**The `frames` hash is the same for all three, and that is expected.** It is
`hashFrames` over the sampler's snapshots, which record each object's
position, rotation, scale, alpha, visibility and colour
(`frameSampler.ts`, `ObjectSnapshot`). A text's wording is not in a snapshot,
and neither is its font size, so neither the translation nor the German
headline's smaller size can move it. The three distinct hashes spec 7.1 asks
for are therefore the hashes of the PNG frames. The export guide already says
this (`site/content/guides/export.md`, "The frames hash").

### 1.2 The German headline's size is the one section 3.1 predicts

The prediction is computed in the script from the font file, not from the
compiler's table: `readFontMetrics` reads `public/fonts/JetBrainsMono-Regular.ttf`'s
`cmap` and `hmtx` (`unitsPerEm` 1000), the advances of the line's code points
are summed, and `fontSize * maxWidth / width` is applied when the line is
wider than `maxWidth`. The size compared with it is the IR's `fontSize`, read
from `compile(source, { values })` in the built library.

| Language | Line | hmtx sum | Width at its `fontSize` | Predicted | IR `fontSize` |
|---|---|---|---|---|---|
| en | Fresh bread each day | 12000 | 576 px at 48 | 48 | 48 |
| fr | Pain frais du matin | 11400 | 547.2 px at 48 | 48 | 48 |
| de | Jeden Morgen frisches Brot | 15600 | 748.8 px at 48 | 39.743589743589745 | 39.743589743589745 |
| en | Open from 6 to 18 | 10200 | 265.2 px at 26 | 26 | 26 |
| fr | Ouvert de 6 h à 18 h | 12000 | 312 px at 26 | 26 | 26 |
| de | Geöffnet von 6 bis 18 Uhr | 15000 | 390 px at 26 | 26 | 26 |

`48 * 620 / 748.8 = 39.743589743589745`, equal as doubles. For every line,
HarfBuzz's shaped advance (what the Lottie exporter draws with) equals the
`hmtx` sum, for example `de: HarfBuzz's shaped advance 15600 units equals the
hmtx sum 15600`. The values files' wording is in no tracked scene, so the
shaping test of section 2 does not cover it; this does.

### 1.3 The ink box, measured from pixels

The ink box is the leftmost and rightmost column, inside the headline's band
on the board (y 178 to 246, x 150 to 810), holding any pixel that is not
exactly the board's colour `#f1dfb8`. Anti-aliased edge pixels count as ink,
so this is the widest reading.

The side bearings come from the font file: the glyph ids from HarfBuzz
shaping the line, the left side bearing and advance from `hmtx`, and the
glyph's x extent from `glyf`, giving the right side bearing as `advance - lsb
- (xMax - xMin)`. They are in font units.

| Language | First glyph lsb | Last glyph rsb | Overhang past the advance box | Ink box (px) | Bound: `maxWidth` + overhang | Font's ink width at the IR size |
|---|---|---|---|---|---|---|
| en | 95 (`F`) | 55 (`y`) | 0 | x 196..765, 570 | 620 | 568.800 |
| fr | 92 (`P`) | 90 (`n`) | 0 | x 210..750, 541 | 620 | 538.464 |
| de | 45 (`J`) | 80 (`t`) | 0 | x 171..786, 616 | 620 | 615.032 |

All three bearings are positive, so no glyph overhangs its advance box and the
bound is `maxWidth` itself; the German ink, 616 px, is under it.

**The box against the drawn size.** Section 1.2 shows the IR carries the
predicted size; this checks that the pixels were drawn at it. The drawing
path is two steps, both read from PixiJS 8.16.0's source: `CanvasTextGenerator`
rasterises the line into a canvas texture at an integer origin, one texel per
pixel at the PNG export's resolution 1, and the texture is drawn as a quad
whose left edge is the text's position less half its measured width
(`Text`'s bounds use the canvas `measureText` width, not rounded), sampled
with linear filtering. The script measures the first step in the same
Chromium, launched with the export's arguments: it rasterises each headline
at the IR's size in a canvas at origin 0 and reads the first and last column
that holds any ink. For the second, linear filtering reads the two texels
nearest each pixel's centre, so ink in texture columns `i` to `j` reaches at
most `j - i + 2` screen columns when the texture sits at a fractional x, and
exactly `j - i + 1` at a whole-pixel x. The bound is `j - i + 2`; the lower
bound is `floor` of the outline's ink width.

| Language | Outline ink (`glyf`, px) | Rasteriser's ink bounds (`measureText`) | Texture columns inked | Texture's left edge on screen | Ink box | Allowed | Margin |
|---|---|---|---|---|---|---|---|
| en | 568.800 | 4 .. 574.20 | 4..573 (570) | x 192.0001 | 570 | 568..571 | 1 |
| fr | 538.464 | 4 .. 543.40 | 4..543 (540) | x 206.4001 | 541 | 538..541 | 0 |
| de | 615.032 | 1 .. 617.10 | 1..616 (616) | x 170.0281 | 616 | 615..617 | 1 |

What the measurement shows about each box:

- The rasteriser inks past the outline. French's last inked texture column
  is 543 while the `n`'s outline ends at 542.88, and `measureText` reports
  ink to 543.40. That column is why French's box is one wider than the
  outline alone gives.
- French's texture sits at x 206.4, a fractional position, and its box is
  `j - i + 2` = 541: the one extra column the bound allows for linear
  filtering. French meets the bound with no margin, as the mechanism
  predicts for a texture at a fractional x whose last texel holds ink; the
  bound was not chosen to admit it.
- English sits at x 192.0001 and its box is `j - i + 1` = 570.
- German sits at x 170.0281 and its box is also `j - i + 1` = 616. Here the
  measurement is narrower than a plain linear-filter model of the second step
  predicts: weighting the last inked texel by 0.028 would leave a trace of
  ink in column 787, and the frame has none there (the box ends at 786). Either the texture's x is
  not exactly what `measureText`'s width gives, or the filter's weights are
  coarser than that. The bound is an upper bound and holds either way, but
  this record does not claim to predict German's last column.

The bound replaces `[floor(w), ceil(w) + 2]`, which `c7950ca` committed after
French failed a first version (opening block). For English and French the
new upper bound is the same, 571 and 541; for German it is one column
narrower, 617 against 618. Output: `.visual-check/10c/locale-check-fix1.txt`.

### 1.4 Each check fails when its rule is broken

`node tools/eval-10c/revert-check.mjs locale` makes each mutation in the
source, rebuilds the package (`npm run build:package`), runs the script, and
restores the file (`git diff --stat` empty afterwards; the package rebuilt
again). Output: `.visual-check/10c/revert-all.txt`.

The shrink removed (`builder.ts`, `effectiveTextFontSize` returns `fontSize`):

```
FAIL  de: "Jeden Morgen frisches Brot" is 26 code points, 15600 units, 748.8 px at 48; predicted size 39.743589743589745, IR fontSize 48
FAIL  de: ink box x 150..810, y 193..240: 661 px wide <= maxWidth 620 + overhang 0 = 620
FAIL  de: ink width 661 px; outline ink 742.800 px, texture inked columns 1..745, texture left edge at x 105.6002: allowed 742..746 (85 under the upper bound)
locale-check: 3 failed
```

(The box reads 661 because the search band ends at the board's edge; the text
runs past it, so here it fails the lower bound.)

The fit test removed, so every text is scaled to `maxWidth`:

```
FAIL  en: "Fresh bread each day" is 20 code points, 12000 units, 576 px at 48; predicted size 48, IR fontSize 51.666666666666664
FAIL  en: "Open from 6 to 18" is 265.2 px at 26; predicted size 26, IR fontSize 60.7843137254902
FAIL  fr: "Pain frais du matin" is 19 code points, 11400 units, 547.2 px at 48; predicted size 48, IR fontSize 54.3859649122807
FAIL  fr: "Ouvert de 6 h à 18 h" is 312 px at 26; predicted size 26, IR fontSize 51.666666666666664
FAIL  de: "Geöffnet von 6 bis 18 Uhr" is 390 px at 26; predicted size 26, IR fontSize 41.333333333333336
locale-check: 5 failed
```

Values dropped in the export page (`rasterExport.ts` compiles without
`values`), so every language renders the English source:

```
FAIL  fr: ink width 570 px; outline ink 538.464 px, texture inked columns 4..543, texture left edge at x 206.4001: allowed 538..541 (-29 under the upper bound)
FAIL  de: ink width 570 px; outline ink 615.032 px, texture inked columns 1..616, texture left edge at x 170.0281: allowed 615..617 (47 under the upper bound)
FAIL  three distinct PNG exports: en 70df6ed24be95bf5, fr 70df6ed24be95bf5, de 70df6ed24be95bf5
FAIL  three distinct decoded last frames: en f5e1bc86b669926e, fr f5e1bc86b669926e, de f5e1bc86b669926e
locale-check: 4 failed
```

The text drawn 1 % larger than the IR says (`renderer/builder.ts`, the
`Text` style's `fontSize` times 1.01), with the IR untouched, so only the
pixels can tell:

```
FAIL  en: ink width 577 px; outline ink 568.800 px, texture inked columns 4..573, texture left edge at x 192.0001: allowed 568..571 (-6 under the upper bound)
FAIL  fr: ink width 546 px; outline ink 538.464 px, texture inked columns 4..543, texture left edge at x 206.4001: allowed 538..541 (-5 under the upper bound)
FAIL  de: ink box x 167..790, y 196..235: 624 px wide <= maxWidth 620 + overhang 0 = 620
FAIL  de: ink width 624 px; outline ink 615.032 px, texture inked columns 1..616, texture left edge at x 170.0281: allowed 615..617 (-7 under the upper bound)
locale-check: 4 failed
```

### 1.5 The variants guide's published numbers

`site/content/guides/variants.md` prints the output of two APNG exports and
the reduced variant's `frames` hash. Re-run on this tree, they match it
exactly:

```
$ node bin/marey.mjs export site/gallery/bakery-sign.marey --format apng --duration 2 --out .visual-check/10c/guide/bakery-en.png
wrote ...  60 frames @ 30 fps  960x540  1874596 B  sha256 13b3c02e48d021962ef88b055c0d40a2043b732d39b55c008ba74b7aeef38b1d  frames aac5b170
$ node bin/marey.mjs export ... --values site/gallery/bakery-sign.de.json ...
wrote ...  60 frames @ 30 fps  960x540  2002095 B  sha256 693d3cbb4bd778a36af8f187b41239ffdd65d8f0625cca6ae54dbaa8e2f7307d  frames aac5b170
$ node bin/marey.mjs export ... --format lottie --duration 2 --motion reduced ...
wrote ...  60 frames @ 30 fps  960x540  68697 B  sha256 000a76cd...  frames c54dff7f
```

## 2. Metrics

Two tests in `src/compiler/textMetrics.test.ts`:

- **The table against the font file.** `equals the table re-derived from the
  font file` reads the `.ttf` with `tools/text-metrics/readFontMetrics.mjs`
  (`cmap` formats 4 and 12, `hmtx`, `head`) and requires
  `src/compiler/textMetrics.ts`'s `UNITS_PER_EM` and `ADVANCE_GROUPS` to equal
  what it derives.
- **The shaped advances against the table.** `shapes every tracked scene's
  text and every probe to exactly the hmtx sum` shapes, with
  `createTextOutliner` from `textOutline.ts`, every `text` content of every
  first-party scene plus the probes `->`, `==`, `!=`, `===`, `www`, `fi`,
  `AV`, `To` and five more (ligature runs, the long arrows, combining marks,
  folded whitespace), and requires the shaped total to equal the `hmtx` sum;
  `measureText agrees with the shaper at a real size` ties the committed table
  to the shaper at 48 px.

```
$ npx vitest run src/compiler/textMetrics.test.ts --reporter verbose
 ✓ the committed advance table > equals the table re-derived from the font file
 ✓ the committed advance table > measures an ASCII line as characters times the advance
 ✓ the committed advance table > folds tab, newline, form feed and carriage return to a space
 ✓ the committed advance table > counts a code point once, not its UTF-16 units
 ✓ the committed advance table > names each uncovered character once, in first-seen order
 ✓ the measurement equals what is drawn > shapes every tracked scene's text and every probe to exactly the hmtx sum
 ✓ the measurement equals what is drawn > measureText agrees with the shaper at a real size
      Tests  7 passed (7)
```

With `textMetrics.test.ts` and `maxWidth.test.ts` together: 17 passed.

One range of the committed table changed (`32, 126` to `32, 125`, dropping
`~` from the 600-unit group) and the table test goes red, then green on
restore:

```
 FAIL  the committed advance table > equals the table re-derived from the font file
-       126,
+       125,
      Tests  1 failed | 6 passed (7)
```

The shaping equality is a property of the font: no change to Marey's code
can make HarfBuzz's advance differ from `hmtx` for a given line. What the test
can catch is a line the two disagree on, and none of the inputs does.

## 3. Reduced motion

Command:

```
npx vitest run --config eval/vitest.config.ts eval/reducedMotion.test.ts --disable-console-intercept
```

The scenes are every file `git ls-files '*.marey'` lists: 192, all of which
compile. 63 of them hold at least one decorative `position`, `rotation` or
`scale` animation (no tracked scene writes `motion:`, so every animation is
decorative). Each of the 63 is compiled with no options and with
`motion: "reduced"`, and both are run through `SceneRuntime`, one tick at a
time, painted with `paintExactTick` as the export sampler paints, from tick 0
for at least 4 s (or the scene's `duration`, if longer) and on until every
non-looping animation has completed and every sequence has ended (capped at
30 s). The full variant is the reference:

1. **No intermediate value.** For every decorative travel animation, on every
   tick from the one it is scheduled on up to the one before it completes,
   its property in the reduced variant equals the start or the end of the full
   variant's path for that animation: the full runner's start value, or the
   value at progress 1, `start + (to - start) * 1` as the runtime computes it.
   A `loop` or `yoyo` animation may read only its start. Where physics earlier
   in a sequence left the object somewhere else in the reduced variant (30
   animations in `domino-run`, 660 in `hourglass`), the reduced runner's own
   start is used.
2. **Alpha and colour.** Every object's alpha and colour, on every tick,
   equal the full variant's.
3. **End ticks.** Every animation runner, matched by object, property and
   order, is scheduled on the same tick and completes on the same tick in
   both variants.

The completion tick itself is not in clause 1's window. There the runtime
snaps every easing to progress 1, and the same tick's paint can already show
whatever takes the property over: the next step's physics, or a body the
animation just released. The first run of the test sampled that tick, and
took the end value from the full variant's paint on it. It failed on
`domino-run` and `hourglass` only, at values that belong to physics, not to
the animation: a domino tile read `(0, 0.025000391666424093)` on the tick its
last hold released it to gravity, and an hourglass grain's end value came
out as `(512.4, 76.66805555555555)`, the full variant's paint on its
completion tick, where the next step's physics had already moved the grain,
rather than its `to`, `(512.4, 76.6)`, which the reduced variant correctly
showed. The window and the end value were corrected to the
definitions above before the test was committed.

A `text` needs a canvas to measure, which Node lacks, so in this test each
`text` is built as a rectangle of its measured width and its font size's
height. Snapshots do not depend on a shape's size unless it is a physics
body: for 22 of the 24 text scenes the stand-in hashes exactly as the real
export does in both variants (section 3.1).

Output, `.visual-check/10c/reduced-final.txt`:

```
reduced-motion check: 192 tracked scenes, 192 compile, 63 with a decorative position, rotation or scale animation
...
 Test Files  1 passed (1)
      Tests  3 passed (3)
```

All 63 pass all three clauses. Over them the runtime scheduled 12 255
animation runs, matched one for one between the variants; 5 607 were
decorative travel, and their properties were read 1 118 520 times.

### 3.1 Reduced frame hashes

The hash is `sceneFrameHashes.test.ts`'s: `hashFrames` over 4 s at 30 fps.
For a scene without text it is taken in Node by the test above, and its full
hash, printed beside it, equals the baseline table's entry for all 39 such
scenes (the test asserts it). For a text scene it is the `frames` hash
`marey export` prints, in Chromium:

```
node bin/marey.mjs export <scene> --format lottie --fps 30 --duration 4 --motion <full|reduced> --out <file>
```

for the 24 text scenes (`node tools/eval-10c/text-scene-hashes.mjs`, output
`.visual-check/10c/text-scene-hashes.txt`). For 22 of them both hashes equal the Node stand-in's. The
two that differ have text that is a physics body: `toy-box` (both variants)
and `plinko` (the full variant only). There the stand-in's collider is not the
drawn text's, so the table records the export's hash and gives the stand-in's
beside it.

| Scene | Kind | Full | Reduced | Taken by | Decorative travel runs / all runs | Values checked |
|---|---|---|---|---|---|---|
| docs/media/bars-reveal.marey |  | 43daf7ed | 719b5eb6 | Node | 7 of 7 | 857 |
| eval/scenes-3b/compound-logo.marey | physics | 39dfd698 | 3bd2210f | Node | 1 of 1 | 192 |
| eval/scenes-r2/param-easing.marey |  | ade13aeb | 7b1fd977 | Node | 4 of 4 | 960 |
| eval/scenes-r2/pulse-dot.marey |  | 496d226f | ede128fb | Node | 1 of 1 | 481 |
| eval/scenes-r2/slide-card.marey |  | 19227344 | 12fff5f8 | Node | 1 of 1 | 120 |
| eval/scenes-r2/spin-triangle.marey |  | 4688688c | fa17764f | Node | 1 of 1 | 481 |
| eval/scenes-r2/stagger-bars.marey |  | 5fc1433a | ad3d193b | Node | 10 of 10 | 4810 |
| eval/scenes-r2/three-act.marey | physics | 9403aca0 | 6817ab41 | Node | 3 of 3 | 396 |
| eval/scenes-r2/throw-arc.marey | physics | a23fe813 | c1c6caa3 | Node | 1 of 1 | 120 |
| eval/scenes/param-easing.marey | text | 6c486d8a | 19ad3a13 | CLI | 4 of 4 | 1924 |
| eval/scenes/pulse-dot.marey |  | 83af4d37 | ede128fb | Node | 1 of 1 | 481 |
| eval/scenes/slide-card.marey |  | 19227344 | 12fff5f8 | Node | 1 of 1 | 120 |
| eval/scenes/spin-triangle.marey |  | 013d9036 | c6f4df4f | Node | 1 of 1 | 481 |
| eval/scenes/stagger-bars.marey |  | 0a974a0c | f2f7a11f | Node | 10 of 10 | 4810 |
| eval/scenes/three-act.marey | physics | 7b06fec7 | 992435e4 | Node | 3 of 3 | 396 |
| eval/scenes/throw-arc.marey | physics | 38c19e07 | 400721ad | Node | 1 of 1 | 120 |
| examples/starter/hello.marey |  | 6166ea56 | 9b64c1ce | Node | 2 of 2 | 336 |
| site/gallery/aurora.marey |  | fc3c6e30 | d0c0a75d | Node | 14 of 189 | 18805 |
| site/gallery/bakery-sign.marey | text | c3fd47be | 100bb1c3 | CLI | 6 of 9 | 864 |
| site/gallery/day-to-night.marey |  | e593bfb3 | 8cfdc23f | Node | 4 of 152 | 5768 |
| site/gallery/domino-run.marey | physics | b77f71d6 | b8ba62f2 | Node | 80 of 103 | 18262 (30 runs start after physics) |
| site/gallery/easing-race.marey | text | 44514e95 | c88ef9f1 | CLI | 49 of 49 | 11760 |
| site/gallery/fireworks.marey |  | eca6dc52 | 27ae2f0c | Node | 2002 of 5247 | 286996 |
| site/gallery/forest.marey |  | d679d5fc | 9680d541 | Node | 61 of 202 | 87901 |
| site/gallery/hourglass.marey | physics | fea19796 | f7333fa2 | Node | 994 of 1646 | 249978 (660 runs start after physics) |
| site/gallery/lighthouse.marey |  | db91b0cf | 1ab8a8e0 | Node | 42 of 77 | 18737 |
| site/gallery/metronome.marey |  | ce519e9f | e5305779 | Node | 7 of 20 | 5047 |
| site/gallery/orrery.marey | text | d7ba83bc | 7d139103 | CLI | 9 of 15 | 12969 |
| site/gallery/plinko.marey | text+physics | a6b9ba7d | f77806fe | CLI (Node stand-in: 6380454a / f77806fe) | 28 of 90 | 17618 |
| site/gallery/postcard.marey | text | 7188343f | 1170a794 | CLI | 3 of 11 | 2883 |
| site/gallery/ripple.marey |  | d0184acb | 394173dd | Node | 2020 of 4047 | 249530 |
| site/gallery/set-sail.marey | text | 20e01d93 | 82ba6f77 | CLI | 7 of 7 | 6720 |
| site/gallery/spring-cards.marey | text | b77f36c1 | e81338a1 | CLI | 6 of 18 | 1308 |
| site/gallery/sunrise.marey |  | 1d86398c | 1d47f2f9 | Node | 31 of 31 | 22140 |
| site/gallery/title-card.marey | text | b5d8b786 | 6560159b | CLI | 29 of 42 | 7446 |
| site/gallery/toy-box.marey | text+physics | f59d75c1 | d57ba3ae | CLI (Node stand-in: 4ffcce1d / b5f6a7d0) | 13 of 13 | 8636 |
| src/examples/bar-chart-reveal.marey | text | 2a5eecac | b335dc4a | CLI | 7 of 14 | 1386 |
| src/examples/dusk-hills.marey |  | 64a175b5 | 2922a3c8 | Node | 15 of 46 | 21615 |
| src/examples/ledges.marey | physics | a7c966fc | 551a77f9 | Node | 1 of 1 | 1081 |
| src/examples/logo-reveal.marey | text | 440295d8 | 7c746a44 | CLI | 6 of 11 | 1356 |
| tools/cli-check/scenes/reduced-variant.marey |  | 8846cdc4 | 56802764 | Node | 1 of 2 | 60 |
| tools/visual-check/scenes/bars-reveal.marey | text | d8a8cb7d | 2e19889a | CLI | 7 of 7 | 857 |
| tools/visual-check/scenes/hello-face.marey | text+physics | 7a8a63a1 | 73d11a62 | CLI | 41 of 73 | 11081 |
| tools/visual-check/scenes/linear-motion.marey |  | 03ed227f | 9219a0a2 | Node | 2 of 2 | 720 |
| tools/visual-check/scenes/lottie-ease-handoff-yoyo.marey | physics | cb330345 | db052990 | Node | 1 of 2 | 240 |
| tools/visual-check/scenes/lottie-ease-handoff.marey | physics | 9e1427cf | 13250ae6 | Node | 1 of 2 | 240 |
| tools/visual-check/scenes/lottie-ease-in.marey |  | 19c03279 | 90a122ea | Node | 1 of 2 | 240 |
| tools/visual-check/scenes/lottie-ease-inout.marey |  | 378aa964 | 5af74f9d | Node | 1 of 2 | 240 |
| tools/visual-check/scenes/lottie-ease-linear.marey |  | 1105d04e | 99fdc8af | Node | 1 of 2 | 240 |
| tools/visual-check/scenes/lottie-ease-out.marey |  | a2bdf655 | 13250ae6 | Node | 1 of 2 | 240 |
| tools/visual-check/scenes/lottie-easing-halfframe.marey |  | 6842c45c | 6842c45c | Node | 1 of 1 | 4 |
| tools/visual-check/scenes/lottie-outpoint.marey |  | 44e44158 | e91c6ce6 | Node | 1 of 1 | 12 |
| tools/visual-check/scenes/lottie-text-ascii.marey | text | 7d246eb7 | 81819c9f | CLI | 1 of 1 | 120 |
| tools/visual-check/scenes/lottie-text-ligature.marey | text | 891b1041 | e8ddb770 | CLI | 1 of 1 | 120 |
| tools/visual-check/scenes/lottie-text-mark.marey | text | 35c9b639 | e73d10f4 | CLI | 1 of 1 | 120 |
| tools/visual-check/scenes/lottie-text-multiline.marey | text | 5c1c03a4 | 7cbbc26a | CLI | 1 of 1 | 120 |
| tools/visual-check/scenes/lottie-text-scaled.marey | text | 4a88a05b | 969d5cc3 | CLI | 3 of 3 | 577 |
| tools/visual-check/scenes/origin-physics.marey | text+physics | 6e372c4a | 1c33812d | CLI | 1 of 1 | 168 |
| tools/visual-check/scenes/ring-pulse.marey | text | 3cc9ee05 | 95316677 | CLI | 12 of 12 | 5772 |
| tools/visual-check/scenes/spring-from.marey |  | 59bc2edc | a53f8bd9 | Node | 5 of 8 | 756 |
| tools/visual-check/scenes/test-card.marey | text+physics | 48032a60 | 90cbdf51 | CLI | 21 of 21 | 13006 |
| tools/visual-check/scenes/timeline-sweep.marey | text | fd36c5cf | 6135abd3 | CLI | 1 of 1 | 481 |
| tools/visual-check/scenes/wave-row.marey | text | 27bb3c14 | 6930d16f | CLI | 15 of 15 | 7215 |

Two things in the table:

- `tools/visual-check/scenes/lottie-easing-halfframe` has the same hash in
  both variants, `6842c45c`. Its only animation lasts exactly one frame at
  30 fps (4 ticks), so the sampler reads only its start (frame 0) and its end
  (frame 1), which the two variants share. Ticks 1 to 3 differ, and the
  per-tick check reads them.
- `eval/scenes/pulse-dot` and `eval/scenes-r2/pulse-dot` share the reduced hash
  `ede128fb` though their full hashes differ. They differ in `fit`, the
  radius (neither is in a snapshot) and the looping scale's `to` (1.25 and
  1.3), which the reduced variant holds at its start. `lottie-ease-handoff`
  and `lottie-ease-out` share `13250ae6`: the first hands its slide off to a
  zero-gravity body, and the reduced variant's cut hands off no velocity, so
  the body rests where the second scene's slide ends.

### 3.2 Each clause fails when its rule is broken

`node tools/eval-10c/revert-check.mjs reduced` makes each mutation, runs
`eval/reducedMotion.test.ts`, and restores the file (`git diff --stat`
empty). Output: `.visual-check/10c/revert-all.txt`.

| Rule broken | Scenes failing | First lines of the red output |
|---|---|---|
| The `cut` row: a decorative run-once animation keeps its easing | 44 of 63 | `scene.bar_0\|scale\|0 (easeOut in full motion): tick 7 reads (1, 0.03007346189164371), allowed (1, 0) or (1, 1)` (`docs/media/bars-reveal`) |
| The `hold` row: a looping or yoyo animation keeps its easing | 29 of 63 | `scene.spinner\|rotation\|0 (linear in full motion): tick 1 reads 0.017453292519943295, allowed 0` (`eval/scenes-r2/spin-triangle`) |
| `alpha` and `color` reduced too | 27 of 63 | `scene.star_0 at tick 1: alpha 0.85 colour 15659775, full motion alpha 0.8499027777777778 colour 15659775` (`site/gallery/aurora`) |
| A cut animation's duration halved | 46 of 63 | `scene.bar_0\|scale\|0: completes at tick 39, full motion 72` (`docs/media/bars-reveal`) |
| `compileSource` does not apply `reduceMotion` | 63 of 63, and the Lottie test | `runtime x at frame 1: expected [ 30, 170 ] to include 31.244444444444444` |
| One entry of `sceneFrameHashes.test.ts`'s table changed (`43daf7ed` to `43daf7ee`) | the baseline comparison | `"docs/media/bars-reveal.marey: full 43daf7ed, table 43daf7ee"` |

## 4. Description

### 4.1 Goldens for every gallery scene

`src/compiler/derive/describe.golden.test.ts` builds its list from
`site/gallery/*.marey` and the gallery's sources in `src/examples/`: 24
scenes, the 24 entries of `site/site.json`'s gallery. For each it compares
`describe(source)` with the committed golden in
`src/compiler/derive/__golden__/`, and holds each to 60 lines unless it is in
an exception list, which must be exact in both directions.

```
$ npx vitest run src/compiler/derive/describe.golden.test.ts --reporter verbose
 ✓ covers every gallery scene
 ✓ aurora ... ✓ physics-pile        (24 scenes)
      Tests  25 passed (25)
```

With `describe.test.ts`: 71 passed. Both run on `5886d5b`.

A golden is a regression pin, not a reference: it is what `describe` wrote.
Two further readings:

- **The CLI prints the golden.** `node bin/marey.mjs describe <scene>` for
  all 24, compared with `diff --strip-trailing-cr` against its golden: 24
  compared, 0 differ (re-run on `27e9b71`).
- **One golden read against its source.** `bakery-sign.txt` (18 lines) against
  `bakery-sign.marey`: 960 by 540, `#2b1b14`, 8 seconds; the colours are the
  `let`s' (`wood` `#6b4226`, `board` `#f1dfb8`, `ink` `#3b2314`); each drop
  starts at its `to` less `rise` (420), e.g. the headline from `(480, -208)`
  to `(480, 212)` over 1.2 s; the steam fades to 55 % (`alpha` 0.55) with
  delays 0, 0.5 and 1 s (`i * 0.5`), back and forth forever (`loop`, `yoyo`).
  Every stated fact matches the source. The loaves' parts, inside the three
  groups, are not described ("What this does not show").
- **Every text's words are read out, once.**
  `node tools/eval-10c/text-voiced.mjs` (on `27e9b71`, against `npm run
  build:package`'s library) compiles each of the 11 gallery scenes with
  text, describes it, and counts the texts whose content appears in quotes,
  and the contents quoted more often than there are texts drawing them:

  ```
  site/gallery/bakery-sign.marey: 2 texts, 0 inside a group, 2 read out; quoted more often than drawn: none
  site/gallery/easing-race.marey: 16 texts, 0 inside a group, 16 read out; quoted more often than drawn: none
  site/gallery/orrery.marey: 4 texts, 0 inside a group, 4 read out; quoted more often than drawn: none
  site/gallery/plinko.marey: 18 texts, 0 inside a group, 18 read out; quoted more often than drawn: none
  site/gallery/postcard.marey: 2 texts, 0 inside a group, 2 read out; quoted more often than drawn: none
  site/gallery/set-sail.marey: 2 texts, 0 inside a group, 2 read out; quoted more often than drawn: none
  site/gallery/spring-cards.marey: 7 texts, 0 inside a group, 7 read out; quoted more often than drawn: none
  site/gallery/title-card.marey: 3 texts, 3 inside a group, 3 read out; quoted more often than drawn: none
  site/gallery/toy-box.marey: 32 texts, 6 inside a group, 32 read out; quoted more often than drawn: none
  src/examples/bar-chart-reveal.marey: 15 texts, 0 inside a group, 15 read out; quoted more often than drawn: none
  src/examples/logo-reveal.marey: 1 texts, 0 inside a group, 1 read out; quoted more often than drawn: none
  ```

  102 texts, 9 of them inside a group, all read out. On `96f9d43`, before
  `be241f6`, the same script (without the last column) gave 17 of 102:
  easing-race 2 of 16, title-card 0 of 3, toy-box 0 of 32, bar-chart-reveal
  1 of 15, orrery 1 of 4, plinko 4 of 18, spring-cards 2 of 7. Two of the new sentences:
  `2 texts, clock0 to clock2, read "0 s" and "2 s", and are all #8d93ab.`
  (easing-race, which before said only `are all #8d93ab`) and
  `Text card.title reads "MOTION, WRITTEN" and is #f4efe6.` (title-card,
  inside the group `card`). The tests that go red when either rule is
  removed are in `describe.test.ts` (`says the words of every member of a
  run of texts, in index order` and three beside it).

Lines per golden, re-measured (`awk 'END{print NR}'` on each file):

| Scene | Lines | | Scene | Lines |
|---|---|---|---|---|
| bar-chart-reveal | 8 | | plinko | 54 |
| ledges | 10 | | sunrise | 54 |
| spring-cards | 11 | | **metronome** | **61** |
| physics-pile | 15 | | **aurora** | **62** |
| logo-reveal | 17 | | **toy-box** | **62** |
| bakery-sign | 18 | | **easing-race** | **74** |
| orrery | 18 | | **day-to-night** | **76** |
| dusk-hills | 19 | | **lighthouse** | **84** |
| postcard | 30 | | **fireworks** | **88** |
| forest | 32 | | **domino-run** | **94** |
| ripple | 32 | | **hourglass** | **116** |
| set-sail | 35 | | | |
| title-card | 51 | | | |

The nine in bold are over 60 and are exactly the test's `OVER_BOUND` list.
toy-box joined it with `be241f6`: it was 56 lines, and saying the words of
the six texts inside its groups (five hand-named letter blocks and the lid's
`TOYS`) takes it to 62. title-card went from 48 to 51 the same way; the
five other goldens that changed kept their line count, because a run of
texts is still one sentence.

### 4.2 The player's accessibility tree

`node tools/visual-check/player-check.mjs --out .visual-check/10c/player-fix`:
`83/83 checks passed`, 0 console warnings, in 49 s, run on `5886d5b`, after
the description fix (the first run, on `93bf447`, also passed 83/83). It
serves the repository from its own server. Requirement 8 reads the
tree through the DevTools protocol (`Accessibility.getPartialAXTree` and
`getFullAXTree`); its 15 lines:

```
PASS  8 accessibility tree  auto: the canvas is an image named by the first two sentences and described by all that marey describe prints  image "The scene is 800 by 600 pixels with a #1a1b41 background and lasts 9 seconds. 3 rectangles, ledge_0 to ledge_2, are all #6b4a7a."; description of 479 characters, ..."3 fall under gravity. crate_0 to crate_2 fall under gravity."
PASS  8 accessibility tree  auto: the hidden element holds what marey describe prints
PASS  8 accessibility tree  text: the canvas is an image named by the first two sentences and described by all that marey describe prints  image "The scene is 800 by 600 pixels with a #1a1b41 background and lasts 5 seconds. Text title reads \"Sales by week\" and is #f5e6d3."; description of 576 characters, ..."to 100%, starting between 0.9 s and 2.4 s and taking 0.25 s."
PASS  8 accessibility tree  text: the hidden element holds what marey describe prints
PASS  8 accessibility tree  blank: the canvas is an image named by the first two sentences and described by all that marey describe prints  image "The scene is 800 by 600 pixels with a #0a0e1a background and lasts 2 seconds. 7 rectangles, bar_0 to bar_6, are all #38bdf8."; description of 215 characters, ..."1, 1), starting between 0.05 s and 0.89 s and taking 0.55 s."
PASS  8 accessibility tree  blank: the hidden element holds what marey describe prints
PASS  8 accessibility tree  the hidden element takes 1 x 1 px, all of it clipped, in the canvas's own tree scope  {"width":1,"height":1,"clip":"inset(50%)","sameTree":true}
PASS  8 accessibility tree  named: the canvas has the author's aria-label and the generated description, and the attribute is as written  image "A chart our author named"; description of 215 characters, ..."1, 1), starting between 0.05 s and 0.89 s and taking 0.55 s."; host aria-label "A chart our author named"
PASS  8 accessibility tree  named: a changed aria-label is followed, and a removed one gives way to the generated label and is not put back  "Renamed", then "The scene is 800 by 600 pixels with a #0a0e1a background and lasts 2 seconds. 7 rectangles, bar_0 to bar_6, are all #38bdf8."; host aria-label null
PASS  8 accessibility tree  after a flip to reduce, auto's new canvas is described as the reduced variant  image "The scene is 800 by 600 pixels with a #1a1b41 background and lasts 9 seconds. 3 rectangles, ledge_0 to ledge_2, are all #6b4a7a."; description of 411 characters, ..."3 fall under gravity. crate_0 to crate_2 fall under gravity."
PASS  8 accessibility tree  and named's new canvas has the author's label and the reduced description  image "A chart our author named"; description of 192 characters, ..."o bar_6 are each scaled to (1, 1) between 0.05 s and 0.89 s."
PASS  8 accessibility tree  the full tree holds one named image for each canvas, and auto's play button and seek slider  7 images, 7 canvases; buttons Pause; sliders Seek
PASS  8 accessibility tree  no node but an image carries a sentence of a description (the hidden element is out of the reading order)  63 nodes, 29 ignored; 22 distinct sentences; carried by 0
PASS  8 accessibility tree  and every canvas is still described by its player's full description, through aria-describedby  auto 411, full 479, reduced 411, unknown 411, text 554, named 192, blank 192
PASS  8 accessibility tree  a source that does not compile leaves no description and no image  text:PLAYER_COMPILE_FAILED; description ""; no canvas
```

The bar chart's description ("text") grew from 475 to 576 characters
because its two runs of texts now say their words, and the reduced bars
scene ("named") ends `bar_6 are each scaled to (1, 1) between 0.05 s and
0.89 s.`, where it ended `bar_6 each are scaled` before `97ea6ed`.

The reference for each description is `marey describe`'s output for the same
scene and mode, which the check runs itself. Requirement 7 (the `motion`
attribute) passes too: `motion="full"` draws `0ec0752e` and `motion="reduced"`
`6ad07258` over 270 ticks, each equal to `marey export`'s `frames` hash for that
mode, and a flip while playing keeps the tick (146 before, adopted at 146).

## 5. No existing hash moves

Reference: the closed table in `src/compiler/renderer/sceneFrameHashes.test.ts`
(every tracked scene has an entry; `npm test` requires each to match).

```
$ git diff a03516b..HEAD -- src/compiler/renderer/sceneFrameHashes.test.ts
+  "../../../site/gallery/bakery-sign.marey": "text",
+  "../../../tools/cli-check/scenes/reduced-variant.marey": "8846cdc4",
+  "../../../tools/cli-check/scenes/values-variant.marey": "64dfee30",
```

Three lines are added and none is removed or changed, so all 189 entries the
table held at the phase base are unchanged. The three added are the new
scenes: the locale scene (`4e2777f`, text, so not hashed) and the export
matrix's two variant fixtures (`f6133a2`). The table now has 192 entries,
157 hashes and 35 `"text"`, against 192 files from `git ls-files '*.marey'`.
`npm test` passes it (section 6). Section 3 also re-derived the full hash of
the 39 hashed scenes it ran, in its own harness, and every one equals its
table entry.

The IR snapshot moved only by the new field:
`git diff -U0 a03516b..HEAD -- src/compiler/__snapshots__/determinism.test.ts.snap`
adds 10 lines, each `"motion": "decorative",`, and removes none.

## 6. The checks

### 6.1 Each new diagnostic fails its tests when deleted

For each, the line that raises it was disabled (an `if (false)` in front of
the push, or the error return turned into a success for `VALUE_FILE`), the
five covering files run (`values.test.ts`, `valueArgs.test.ts`,
`check.test.ts`, `maxWidth.test.ts`, `reduceMotion.test.ts`; 100 tests), and
the file restored byte for byte, with `git diff --stat` empty after each. The
script is `node tools/eval-10c/revert-check.mjs diagnostics`; output
`.visual-check/10c/revert-all.txt`. 100 passed before and after.

| Code | Disabled in | Red |
|---|---|---|
| `VALUE_UNKNOWN` | `parseBinding.ts`, `checkOutsideValues` | 4 failed: `VALUE_UNKNOWN lists the settable names`, `VALUE_UNKNOWN does not match a let declared inside the scene`, `reports every problem at once`, `checkOne > applies --set values and renders a VALUE error with its position` |
| `VALUE_NOT_SETTABLE` | `parseBinding.ts`, `checkOutsideValues` | 5 failed: `for a number let, positioned at the let`, `for a derived let, positioned at the let`, `reports every problem at once`, `only a let with one literal as its whole initializer is settable`, the `checkOne` test |
| `VALUE_KIND` | `parseBinding.ts`, `parseBinding` | 3 failed: `VALUE_KIND for a value that is not a colour, positioned at the let`, `a malformed hex colour is a VALUE_KIND`, `reports every problem at once` |
| `VALUE_FILE`, unreadable | `valueArgs.ts` | 2 failed: `VALUE_FILE for a missing file`, `both commands report a VALUE_FILE error as their error` |
| `VALUE_FILE`, not JSON | `valueArgs.ts` | 1 failed: `VALUE_FILE for a file that is not JSON` |
| `VALUE_FILE`, not an object | `valueArgs.ts` | 1 failed: `VALUE_FILE for JSON that is not an object` |
| `VALUE_FILE`, a value not a string | `valueArgs.ts` | 1 failed: `VALUE_FILE for a value that is not a string, naming the key` |
| `TYPE_TEXT_UNMEASURABLE` | `validator.ts` | 2 failed: `TYPE_TEXT_UNMEASURABLE names the missing characters` (`expected true to be false`), `a set string with an uncovered character is unmeasurable` (`expected '' to contain 'TYPE_TEXT_UNMEASURABLE'`) |
| `motion` enum diagnostic | `validator.ts` | 1 failed: `motion: sometimes is the kind diagnostic, listing both values` |
| `easing: cut` is the unknown-easing diagnostic | `languageContract.ts`, `cut` and `hold` added to `EASING_VALUES` | 1 failed: `easing: cut and easing: hold in source are the unknown-easing diagnostic, as for any unknown word` (`expected [] to deeply equal [ Array(1) ]`) |

### 6.2 The four `AGENTS.md` checks

Run on `6eb3ad5`, the last measurement commit, and on the trees of the
other commits listed at the top before each was made (`6eb3ad5`'s were run
after it, as stated there). The eval suite's 24 tests include the three of
`eval/reducedMotion.test.ts`; run again with `--disable-console-intercept`
on `6eb3ad5`, its printed table is the same as section 3's, line for line:

```
$ npm test
 Test Files  131 passed (131)
      Tests  2438 passed (2438)

$ npx vitest run --config eval/vitest.config.ts
 Test Files  3 passed (3)
      Tests  24 passed (24)

$ npm run build
✓ built in 2.33s        exit 0

$ npm run build:cli && node bin/marey.mjs check $(git ls-files '*.marey')
check exit 0; 192 lines, 192 ending ": ok"
```

After the description fix the four were run on the tree of each of its
commits before it was made, and passed every time. On `27e9b71`'s tree
(the five tests over 2438 are the description's four, the physics and
reduced-scale assertions of `97ea6ed` inside existing tests, and the
player's describe-throws test):

```
$ npm test
 Test Files  131 passed (131)
      Tests  2443 passed (2443)

$ npx vitest run --config eval/vitest.config.ts
 Test Files  3 passed (3)
      Tests  24 passed (24)

$ npm run build
✓ built in 2.55s        exit 0

$ npm run build:cli && node bin/marey.mjs check $(git ls-files '*.marey')
check exit 0; 192 lines, 192 ending ": ok"
```

### 6.3 `npm run check:export`

```
matrix: all passed  (164.1 s)
```

30 cases (bar-chart, radial-dots, compound-logo, timeline-ticks,
values-variant and reduced-variant, each in png, apng, webm, mp4 and lottie)
and the font-refusal case. The variant rows: `values-variant` `frames
9da7b9b2` (default `69d34960`) and `reduced-variant` `frames 5fc02538`
(default `2b7c6c18`) in all five formats. Output:
`.visual-check/10c/check-export.txt`. Run on `c7950ca`; the commit after it
changes only `eval/reducedMotion.test.ts`. Not run again after the
description fix, which changes no export code (see the top).

### 6.4 `npm run check:pack`

```
ok    npm pack --json                               1.2 s  135 files, 938010 B packed, 3092127 B unpacked
ok    tarball file count                            0.0 s  135 files
check:pack: all passed
```

Run on `5886d5b` (the first run, on `c7950ca`, packed 936776 B; the
description fix adds 1234 B). 135 is the pin. Every other row (install,
`marey --version` 0.7.0, `check`, a Lottie export from the installed
package, the library import, both consumer typechecks, no PixiJS in the
library bundle or the player's static closure, the player's inline draw in
Chromium) is `ok`. `package.json`'s version was
not touched.

### 6.5 `site-check.mjs`

Against `npm run build`'s `dist/`, served by `npx vite preview --port 5199
--strictPort` (the check refuses a development server), stopped afterwards:

```
node tools/visual-check/site-check.mjs --out .visual-check/10c/site-fix
...
pages /gallery/spring-cards/: 1/1 ready, pooled max 1, 0 problem(s), 1.9 s
pages /gallery/bakery-sign/: 1/1 ready, pooled max 1, 0 problem(s), 2.1 s
pages /404.html: 0/0 ready, pooled max 0, 0 problem(s), 0.6 s
budget: largest /learn/ship-it/ 50.9 kB gzipped
pool: 1280x900: at most 12 players connected; at most 9 cards on screen, 0 without a player once still
pool: 1280x2400: at most 12 players connected; at most 18 cards on screen, 6 without a player once still
shots: 38 screenshots
site-check: all passed
```

Run on `5886d5b`, after the description fix: all 54 pages report
`0 problem(s)`, in about 11 minutes, and `netstat` showed no listener on 5199
after the server was stopped. Output: `.visual-check/10c/site-fix.txt`. The
first run, on `c7950ca`, also passed, with the same largest page at
50.6 kB gzipped; what the 0.3 kB added since is made of was not measured.

### 6.6 `player-check.mjs`

Section 4.2: `83/83 checks passed`, on `5886d5b`.

## What this does not show

- **A reduced variant's Lottie ramps across the frame of a cut.** The fitted
  encoder is given sampled frames only. A cut on an animation's first tick and
  a one-frame move give it the same two samples, so it writes an ordinary
  keyframe pair between them, not a hold. Measured on the export matrix's
  reduced fixture (a 140 px slide, `easeInOut`, cut in the reduced variant),
  with `lottieEvaluate.ts`, which plays keyframes back as lottie-web 5.x does
  (second test of `eval/reducedMotion.test.ts`, `.visual-check/10c/reduced-final.txt`):

  ```
  frame 0.00 (tick 0): runtime x 30, Lottie x 30.000, |difference| 0.000, from the nearer end 0.000
  frame 0.25 (tick 1): runtime x 170, Lottie x 65.000, |difference| 105.000, from the nearer end 35.000
  frame 0.50 (tick 2): runtime x 170, Lottie x 100.000, |difference| 70.000, from the nearer end 70.000
  frame 0.75 (tick 3): runtime x 170, Lottie x 135.000, |difference| 35.000, from the nearer end 35.000
  frame 1.00 (tick 4): runtime x 170, Lottie x 170.000, |difference| 0.000, from the nearer end 0.000
  worst over every tick of 30 frames: 105.000 px from the runtime, 70.000 px from the nearer of 30 and 170
  ```

  At frame times the file is exact. A player that draws between them (a
  60 Hz display on a 30 fps file) shows the object part-way, up to half the
  travel from either end, during the one frame after each cut; against what
  the runtime shows at the same moment, the error is up to 105 px here and,
  in general, approaches the whole travel just after the frame starts. It was
  measured with the evaluator, not in a real Lottie player, for this record.
  No tolerance was loosened: the matrix's reduced Lottie row checks only that
  every position keyframe is 30 or 170. Filed: hold keyframes (`h: 1`) for
  cuts, which needs the encoder to know which jumps are cuts.
- **The reduced APNG, WebM and MP4 rows of `check:export` have no content
  check.** They gate on the frame hash (the sampler's, before encoding), on
  the bytes repeating (APNG, WebM) and on the bytes differing from the
  default export; of the reduced rows only PNG and Lottie look at what was
  drawn (the ball's centre in every PNG frame, the Lottie position
  keyframes). An option dropped after sampling, inside one of those three
  encoders, would pass. The values rows have the same gap for WebM and MP4,
  and the APNG values row decodes only the file's default image, which is its
  first frame (`export-matrix.mjs`, `checkVariantContent`).
- **Physics is not reduced** (spec section 6). 15 of the 63 scenes in section
  3 have physics; their bodies fall, bounce and tumble as in full motion. The
  reduced variant's cut hand-off starts a body at rest, so where a scene
  throws a body the reduced trajectory differs, and nothing here judges
  whether that reads well.
- **Descriptions.**
  - Nine gallery scenes are over the 60-line bound, by name: metronome 61,
    aurora 62, toy-box 62, easing-race 74, day-to-night 76, lighthouse 84,
    fireworks 88, domino-run 94, hourglass 116 (re-measured, section 4.1; the
    same as the test's list). toy-box is over only because the words of its
    six texts inside groups now take a sentence each (`be241f6`).
  - **That every text is read out is measured by content, not by object.**
    `text-voiced.mjs` counts a text as read out when its content appears in
    quotes anywhere in the description, and flags a content quoted more often
    than texts draw it. Two texts with the same words therefore pass if
    either is said, and a run whose members all read the same says the words
    once for all of them (`each read "go"`), by design. The tests in
    `describe.test.ts` pin which sentence carries which words; the script
    covers the gallery. A long run of texts is one long sentence (toy-box
    lists its 26 letters, A to Z, in one); how a screen reader paces it was
    not measured.
  - Group children are not described: bakery-sign's "3 groups, loaf_0 to
    loaf_2." is all a listener hears of the loaves. The exception is text: a
    text inside a group has its own sentence.
  - A hold and a cut on the same property of one object contradict each other.
    A circle with a non-looping `yoyo` position animation and then a sequence
    position step is described, reduced, as `r does not move.` followed by `r
    appears at (300, 200) at 2 s.` (`node tools/eval-10c/hold-cut.mjs`, which holds the scene as a string so it does not join the tracked corpus; re-run on `27e9b71`, same output).
- **A hand-off from a one-tick animation keeps its velocity.** Such an
  animation is already a cut in full motion, so the reduced variant hands off
  the same velocity: its whole travel times 120 per second. Measured (third
  test of `eval/reducedMotion.test.ts`), for a 100 px hand-off:

  ```
  1 tick(s), 100 px: full [{"tick":2,"vx":12000,"vy":0}], reduced [{"tick":2,"vx":12000,"vy":0}]
  2 tick(s), 100 px: full [{"tick":3,"vx":3750,"vy":0}], reduced [{"tick":3,"vx":0,"vy":0}]
  60 tick(s), 100 px: full [{"tick":61,"vx":100.02777777777851,"vy":0}], reduced [{"tick":61,"vx":0,"vy":0}]
  ```

  The test fails both ways. With the `cut` row removed from
  `reduceMotion.ts`: `expected { tick: 3, vx: 3750, vy: +0 } to match object
  { vx: +0, vy: +0 }`. With `cut` made to read 1 at t = 0 in `easing.ts`,
  which would zero the one-tick velocity: `expected [ { tick: 2, vx: +0, vy:
  +0 } ] to deeply equal [ { tick: 2, vx: 12000, vy: +0 } ]`. Both restored.
  No tracked scene has a hand-off that short: the 31 hand-off animations in
  the 192 tracked scenes are 0.55 s or longer
  (`node tools/eval-10c/short-handoff.mjs`).
- **The player.** When the motion mode flips on an indefinite or endless
  scene, the new variant replays from tick 0 to the playhead on the main
  thread, so the flip costs more the longer the scene has played; that cost
  was not measured. A flip takes the old canvas down before the new mount
  arrives, so the stage is empty for a few frames: the check sees `canvas
  false` straight after the change and the new mount adopted later, but the
  number of empty frames was not counted. Only an author's `aria-label`
  passes through to the canvas; `aria-labelledby` and `aria-describedby` on
  the element name ids outside its shadow root and cannot reach it.
- **The frame hashes do not see text.** Neither the `frames` hash nor the
  table in `sceneFrameHashes.test.ts` records a text's wording or size, so
  the three languages of section 1 share one `frames` hash, and a change to
  `maxWidth`'s arithmetic would move no hash. Section 1 measures text from
  pixels instead. The table's 35 `"text"` entries pin only that those scenes
  still have text; section 5's "no hash moves" covers the 157 hashed entries,
  and the text scenes' exports were not compared with the phase base's.
- **The text stand-in.** Section 3 runs text scenes in Node with each text as
  a rectangle. For `toy-box` and `plinko`, whose texts are physics bodies, the
  stand-in's colliders are not the drawn text's, and their reduced-motion
  clauses were checked on that stand-in, not on the drawn scene. Their
  recorded hashes are the export's.
- **Scope of every number.** One Windows machine. Node 22.13.1 for the
  headless runs and Playwright 1.62.1's Chromium 151.0.7922.34 for exports and
  the browser checks, both V8 engines. The reduced hashes of the 39 scenes
  without text were taken in Node only, and those of the 24 text scenes in
  Chromium only; for physics scenes the two engines can disagree (Phase 10A's
  record), and that was not measured here. No other browser engine was run.
- **The goldens are pins.** They are `describe`'s own output, committed. One
  (bakery-sign) was read against its source here; the other 23 were not.
- **Version numbers.** The site's notes say "`marey-lang` 0.8.0 or later" and
  `package.json` is still 0.7.0; the version moves once, at the end of 10D.
