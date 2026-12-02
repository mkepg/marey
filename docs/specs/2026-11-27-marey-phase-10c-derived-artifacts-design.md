# Phase 10C: derived artifacts

**Date:** 2026-11-27
**Status:** design.
**Roadmap:** `2026-09-09-marey-engineering-roadmap-design.md` §13 ("Derived
artifacts"), amended 2026-11-27 (Phase 10). Research:
`docs/research/2026-09-09-marey-adjacent-gaps.md` §1 and §3.

---

## 0. Decisions already taken

- The owner started the rest of §13 as Phase 10 on 2026-11-27 and delegated
  every decision in it. 10C is the third sub-phase.
- The four items are the roadmap's: a reduced-motion variant, a generated
  text description, one source emitting many locale variants, and the text
  metrics the locale variants need. Flash-threshold analysis (WCAG 2.3.1) is
  not on the roadmap's list and is not in this phase.
- "Demand is unverified" (§13) stands. This phase builds the capability and
  measures that it works; it makes no adoption claim.

## 1. Intent

Marey source states property-level intent: which property moves, to what,
for how long, with which easing. Pixels (video), baked keyframes (Lottie) and
a binary editor format (Rive) do not carry that intent. A compiler can
therefore *derive* variants no competitor can derive from its own artifact: a
version with less motion, a description in words, a version in another
language. Every variant is still a deterministic compile, so each has a frame
hash and can be re-verified later — what a reviewer who approved "variant 17"
needs.

### 1.1 Approaches considered

- **Variants as source rewrites** (a tool that emits a second `.marey`).
  Transparent, but duplicates sources; every later edit must be made twice.
  Rejected.
- **Variants as compile options** (chosen). One source; the compiler takes
  values, a motion mode, or a description request as options and produces the
  variant's IR, artifact or text.
- **Runtime substitution in the player** (Lottie's `textProvider`, Rive's text
  runs). Needs a shipped player, which file-only channels (email, video ad
  ingest, signage) cannot run. The player gets the motion mode and the
  description (§4.3, §5.2) because it is also a consumer; values stay
  CLI and library only in this phase.

### 1.2 One options object

`compileSource(source, options?)` gains an optional second parameter,
`CompileOptions { values?: Record<string, string>; motion?: "full" | "reduced" }`.
Omitted, behaviour is exactly today's, so no existing caller or test changes.
The library's `compile(source, options?)` passes it through. The CLI builds it
from flags. The playground and its worker pass nothing in this phase.

## 2. Values from outside

### 2.1 What can be set

`--set NAME=VALUE` (repeatable) and `--values FILE.json` on `marey check` and
`marey export`, and `values` in `CompileOptions`, replace the initializer of a
**top-level `let`** (declared before `scene`) **whose initializer is a single
string literal, a single hex colour literal, or a single named colour**.

- **Only strings and colours.** The design rule is "data decides values; the
  source's literal structure decides shape" (LANGUAGE.md, "Where expressions
  stop"). Strings and colours support only equality, so neither can change
  how many objects a scene has or what they are named. A number could
  (`generate i in 0 to n`), so numbers, booleans, points and lists cannot be
  set. Allowing numbers that provably never reach a cardinality is filed.
- **The override replaces the initializer before it is evaluated**, in the
  parser's environment, at the `let`'s declaration. Everything evaluated
  later sees the new value: `let b = a` follows an override of `a`, as does
  `if a == "fr" then … else …`. Such a derived `let` is not itself settable.
- A template parameter or a `let` inside the scene with the same name
  shadows the top-level binding in its own scope, as it does today.
- Without options, the declared value is used, so the source compiles and
  previews unchanged.
- `FILE.json` is one flat JSON object of names to strings. A colour is
  written as hex (`"#ff8800"`) or a named colour (`"orange"`). `--set` after
  `--values` overrides it per name.

### 2.2 Errors

A new error phase, `VALUE`, reported by the compiler in its normal error list
(so `marey check` and the library show them like any other):

- `VALUE_UNKNOWN` — no top-level `let` has that name; lists the settable
  names. No source position.
- `VALUE_NOT_SETTABLE` — the `let` exists but its initializer is not a single
  string or colour literal; says why (a number or list can change shape; a
  derived value follows the `let` it comes from). Positioned at the `let`.
- `VALUE_KIND` — a colour `let` given a value that is not a hex colour or a
  named colour. (Any value is a valid string, so a string `let` never gets
  this.) Positioned at the `let`.
- `VALUE_FILE` — reported by the CLI before compiling: the file is unreadable
  or not a flat object of strings.

A string value obeys the same limits as a string literal (500 characters for
`content`).

## 3. Text metrics: `maxWidth`

### 3.1 The property

`text` gains an optional `maxWidth` (a number greater than 0). If the
content's measured width at `fontSize` exceeds `maxWidth`, the text is built
at the largest size that fits:
`effectiveFontSize = fontSize × maxWidth / measuredWidth(fontSize)`. If it
fits, nothing changes. The effective size is computed in the IR builder and
is the `fontSize` the IR carries; `maxWidth` itself does not reach the IR. The
preview, every exporter and the player therefore agree, and `origin`
anchoring (which reads the drawn width) anchors the shrunk text the same way
it anchors any text.

`content` is one line (the renderer folds `\t\n\f\r` to spaces,
`textOutline.ts` `canvasWhitespace`), so the measured width is the line's.

### 3.2 Measuring

Every `text` is drawn in JetBrains Mono (`builder.ts`), whose file ships at
`public/fonts/JetBrainsMono-Regular.ttf`. Width is the sum of the glyph
advances of the content's code points, from that font's `cmap` and `hmtx`,
times `fontSize / unitsPerEm`, after the same whitespace folding.

- The advances and the covered code points are derived from the font file
  into a committed module (`src/compiler/textMetrics.ts`, no dependency), with
  a test that re-derives them from the `.ttf` and fails if they differ.
- **The measurement must equal what is drawn.** A test shapes, with the
  HarfBuzz shaper the Lottie exporter already uses (`textOutline.ts`), every
  `text` content in the first-party scenes plus a fixed set of ligature and
  kerning probes (`->`, `==`, `!=`, `===`, `www`, `fi`, `AV`, `To`), and
  asserts the shaped total advance equals the `hmtx` sum exactly. If any
  differs, the `hmtx` approach is wrong for that input and the build stops:
  the fallback is to report it, not to ship a measurement that disagrees with
  the drawing.
- A code point the font does not cover cannot be measured:
  `TYPE_TEXT_UNMEASURABLE` when `maxWidth` is set, naming the characters.
  Without `maxWidth` nothing is measured and nothing changes.

### 3.3 Why only shrink-to-fit

Wrapping, ellipsis and per-locale styling are larger designs. Shrink-to-fit
is the one behaviour that makes a longer translation never overflow, and it
needs no layout engine. The others are filed.

## 4. The reduced-motion variant

### 4.1 Marking

`animate` gains `motion: essential | decorative`, default `decorative`. The
two values are identifiers checked by the type checker (no new reserved
words). An essential animation carries information the scene needs (a
progress bar filling, a state change); the reduced variant keeps it.
`IRAnimation` gains `motion: "essential" | "decorative"`, always present,
like `from` and `bounce`; IR snapshots gain the field, and no frame hash
moves (hashes sample runtime output, not IR shape).

### 4.2 The policy: same timeline, no travel

The reduced variant keeps **every start, end and duration** exactly as in
the full variant, so sequences, `parallel` steps, hand-offs and everything
that waits on an animation behave the same. Only the path a decorative
motion animation takes is replaced. An IR-to-IR pass, `reduceMotion(ir)`,
changes the easing of each decorative `animate` whose property is
`position`, `rotation` or `scale`:

| The animation | Reduced easing | What is seen |
|---|---|---|
| neither `loop` nor `yoyo` | `cut` | It holds its start value (its `from`, if written) through `delay`, then shows `to` from its first tick on, and holds it to its original end. |
| `loop: true` or `yoyo: true` | `hold` | It holds its start value for its whole life: nothing moves. |

- `cut` and `hold` are **internal easings**: `IREasing` gains them, the
  language does not (writing `easing: cut` is the existing unknown-easing
  diagnostic). `cut` is y = 0 at t = 0 and y = 1 for t > 0; `hold` is y = 0
  everywhere.
- **Hand-off follows from the easing.** A hand-off passes the velocity of the
  animation's last ticks to physics (`finalTickVelocity`). Under `cut` and
  `hold` the last ticks do not move, so the body starts at rest. No special
  case.
- `alpha` and `color` animations are **unchanged**: a fade is the standard
  substitute for movement under reduced motion.
- Essential animations and `physics` are unchanged. Physics is not reduced in
  this phase: a simulation's motion is usually the content, and freezing it
  changes collisions. `motion` on `physics` is filed.
- `loop` and `yoyo` are already forbidden inside `sequence` and `parallel`
  (`TYPE_SEQ_LOOP`, `TYPE_SEQ_YOYO`), so `hold` occurs only on top-level
  animations, and no step's length changes.
- The reduced variant still changes a position in one tick under `cut`. That
  is a cut, not motion; it is what reduced-motion guidance asks for in place
  of travel.

### 4.3 Where the mode is chosen

- `marey export --motion reduced`, `marey check --motion reduced`;
  `motion: "reduced"` in `CompileOptions`. Default `full`.
- `<marey-player motion="auto | full | reduced">`, default `auto`, which
  follows the viewer's `prefers-reduced-motion`. A change to the attribute or
  to the media query recompiles, remounts, and seeks to the same playhead
  time, keeping the play/pause state.

### 4.4 Diagnostics

An unknown `motion` value uses the contract's existing enum diagnostic,
listing both values. `motion` on any block but `animate` is the existing
unknown-property diagnostic.

## 5. The text description

### 5.1 What it says

`marey describe FILE [--values F] [--set …] [--motion reduced]` prints, and
`describe(source, options?)` in the library returns, a plain-English
description generated from the compiled IR:

1. One sentence for the scene: size, background colour, and its length (`4
   seconds`, or `plays until it comes to rest`).
2. One sentence per top-level object in source order: kind, name, colour, and
   a `text`'s content in quotes. **Runs of consecutive objects of the same
   kind whose names are one stem plus `_<n>`** (what `generate` produces) are
   one sentence: "7 rectangles, bar_0 to bar_6". A hand-written run of the
   same shape is summarised the same way, which is harmless.
3. One sentence per animation, in start-time order, with a fixed verb per
   property: *moves to (x, y)*, *turns to N degrees*, *scales to (x, y)*,
   *fades to N%*, *changes colour to C* — plus when it starts, how long it
   takes, and whether it loops. Under `--motion reduced`, cut and held
   animations are described as what is seen ("appears at (x, y) at 1 s").
4. One sentence per physics participant, from its physics block: it falls
   under gravity, is fixed in place (`static`), or is set moving (`velocity`).

**Colours:** a colour equal (case-insensitively) to one of the nine named
colours prints by name; any other prints as hex. The output is deterministic
and golden-tested. It describes what the source states, not what a scene
means.

**Amended 2026-11-29: the run rule covers every sentence kind.** The
description is a text alternative for a screen reader, and one sentence per
animation or physics block made a generated scene's description thousands of
lines long (fireworks: 5344 lines, 403 KB). So the run rule of item 2 applies
to animation and physics sentences too. A run is two or more siblings of one
kind, under one parent, whose names are one stem plus indices: `bar_3`,
`dot_3_7` (a run's members may carry several indices) or `sky4`; the members
need not be adjacent, because a `generate` that emits several objects per
iteration interleaves its runs. Sentences of run members (and of the members'
descendants, which carry the same path through the run) that differ only in
the member's name and per-member values are one sentence: `tile_0 to tile_23
fall under gravity.` Fields all members share are stated once; differing
times, durations, rotations and opacities are a range (`starting between 0 s
and 1.1 s`), and differing points, colours and scales are `their own`
position, colour or size, with `each` before the verb. A member whose
sentence differs in kind (another property, verb, loop, `yoyo` or `from`, a
cut or a hold under reduced motion, or a different physics form) is in a
separate group, and a lone member keeps its own sentence. Bound: a gallery
scene's description is at most 60 lines. Eight scenes exceed it because they
hold many distinct hand-named objects or long keyframe lists, which no run
rule shortens; the golden test lists them by name and fails if the list is
wrong in either direction.

**Amended 2026-12-03: a summary never drops a text's words.** Item 2 calls
summarising a hand-written run harmless. It is harmless for shapes, whose
sentence gives only kind, name and colour, but not for text: the summary
`2 texts, clock0 to clock2, are all #8d93ab.` stood for the words "0 s" and
"2 s", and a text inside a group had no sentence at all, so the description
the player hands a screen reader left out words the image shows. Every
drawn text's words are now said exactly once. A run of texts keeps one
sentence and lists its members' words in index order (`7 texts, week_0 to
week_6, read "W1", "W2", "W3", "W4", "W5", "W6" and "W7", and are all
#b8a9d6.`), or says them once when every member's are the same (`each read
"go"`). A text inside a group has a sentence of its own after the sentence of
the top-level object or run that holds it, named by its path (`Text
card.title reads "MOTION, WRITTEN" and is #f4efe6.`); the texts at one place
in every member of a run of groups share one sentence of the run form. This
puts toy-box over the bound (62 lines: five hand-named letter blocks and the
lid each hold a text), so nine scenes now exceed it, toy-box among them.

### 5.2 Accessibility in the player

`<marey-player>` gives its canvas `role="img"` and an `aria-label` of the
description's first two sentences, and links the full description through
`aria-describedby` to a visually hidden element it owns. An `aria-label`
the author put on the element wins and is left alone. The description is
generated from the IR the player already compiled, so `describe` ships in the
player bundle; if that changes the published file count, `check:pack`'s pin
moves with a stated reason.

## 6. Non-goals

Flash-threshold analysis; wrapping, ellipsis or styling by locale; numbers,
points or lists from outside; values in the player or the playground;
data-file `generate`; reduced physics; a description that interprets
meaning; an `import` in source.

## 7. Exit evidence (`eval/RESULTS-PHASE-10C.md`)

1. **Locale variants.** A gallery scene (`site/gallery/`) with its title in a
   string `let`, `maxWidth` set, and two values files beside it (French,
   German, the German longest), plus the default English. Exported to PNG
   three times: three distinct frame hashes; each repeated export identical.
   In each PNG, the title's ink box measured from pixels is no wider than
   `maxWidth` plus the font's stated side bearings, and the German title's
   effective size is the one §3.1 predicts.
2. **Metrics.** The derived table against the font file, and the shaped
   advances against the table (§3.2), as tests.
3. **Reduced motion.** For every tracked scene with a decorative position,
   rotation or scale animation: sample the reduced variant and show that no
   such property takes an intermediate value (every sampled value is a start
   or end value), that alpha and colour samples equal the full variant's, and
   that every animation's end tick is unchanged. Reduced frame hashes are
   recorded for those scenes.
4. **Description.** Golden descriptions for every gallery scene; the
   player's accessibility tree read in the browser harness.
5. **No existing hash moves** when no options are given.
6. Every new diagnostic's and error's revert check; the four AGENTS.md
   checks; `check:export`; `check:pack`; the site check.
7. What this does not show.

## 8. Left to the builder

The internal shape of the metrics module; the CLI's flag parsing within §2's
rules; the player's hidden-element markup; message wording within the rules
above.
