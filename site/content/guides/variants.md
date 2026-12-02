---
title: Variants
description: Make several scenes from one Marey source. Set a title or a colour from outside, keep a longer translation inside its box with maxWidth, play a version with less motion, and print a description of the scene in words.
---

A scene's source says what moves, to where, for how long and with what easing.
Because the compiler has all of that, it can derive other versions of one source
instead of making you keep copies: the same scene with its words in another
language, the same scene with less movement, and a description of the scene
written out for a reader who cannot see it. Each is an option of the compile,
so each is as deterministic as the compile itself, and an export of any of them
prints the hashes that [Export](/guides/export/) explains.

:::note
Everything on this page needs `marey-lang` 0.8.0 or later. Version 0.7.0, the
one the rest of this site documents, does not have it. The commands
below are written for a checkout of the repository, where `site/gallery/` holds
the Bakery Sign scene they use; the package's own scenes work the same way.
:::

## Values from outside

A top-level `let` whose value is one string or one colour can be given a new
value when the scene is compiled, without editing the file. This scene keeps
its wording and one colour in `let`s:

```marey
let title    = "Fresh bread each day"
let accent   = orange
let headSize = 48

scene {
  size: (960, 540)
  background: #2b1b14
  duration: 2

  text headline {
    position: (480, 270)
    content: title
    fontSize: headSize
    maxWidth: 620
    color: accent
  }
}
```

Save it as `sign.marey`. `title` and `accent` can be set, and `headSize` cannot,
because it is a number. Two options give values, on `marey check`,
`marey export` and `marey describe`:

- `--set NAME=VALUE`, once for each value. The name is what comes before the
  first `=`.
- `--values FILE.json`, a file holding one JSON object whose values are all
  strings:

```text
{ "title": "Jeden Morgen frisches Brot", "accent": "#ff8800" }
```

Colours are written as a hex colour or one of the nine colour names, such as
`"orange"`. Saved as `de.json`, that file is used like this:

```bash
npx marey describe --values de.json sign.marey
```

```text
The scene is 960 by 540 pixels with a #2b1b14 background and lasts 2 seconds.
Text headline reads "Jeden Morgen frisches Brot" and is #ff8800.
```

The options are applied in the order they are written, and a later one wins for
a name, whether it is a `--set` or a `--values` file. This sets `accent` from the
file, and then replaces it:

```bash
npx marey describe --values de.json --set accent=cyan sign.marey
```

```text
The scene is 960 by 540 pixels with a #2b1b14 background and lasts 2 seconds.
Text headline reads "Jeden Morgen frisches Brot" and is cyan.
```

With the two written the other way round, the file comes last and gives
`#ff8800`.

### What can be set, and why only that

A value replaces the `let`'s starting value before anything else is worked out,
so everything that uses it follows: a second `let` that is computed from it, a
conditional that compares it, a property that reads it. It is a string or a
colour on purpose. The language keeps the number of objects and their names
readable from the source alone, and a string or a colour cannot change either,
whereas a number could (`generate i in 0 to n`). So numbers, booleans, points
and lists cannot be set, and a `let` that is worked out from another one is set
through the one it comes from. [The language reference](/reference/language/#values-from-outside)
states the rules in full.

A value the scene cannot take is a compile error, with its own code:

```bash
npx marey check --set nope=1 sign.marey
```

```text
sign.marey: [VALUE_UNKNOWN] No top-level 'let' is named 'nope'. Settable names: title, accent.
```

`VALUE_NOT_SETTABLE` and `VALUE_KIND` have a position, the `let` they are about:

```bash
npx marey check --set headSize=60 --set accent=Fresh sign.marey
```

```text
sign.marey:2:1: [VALUE_KIND] 'accent' is a colour, so it takes a hex colour (#rgb or #rrggbb) or a named colour, but was given "Fresh".
sign.marey:3:1: [VALUE_NOT_SETTABLE] 'headSize' cannot be set from outside: a number, boolean, point or list can change how many objects the scene has or what they are named, so only a single string or colour literal can be set.
```

A `--values` file that is not one object of strings stops the command before
anything compiles, with `[VALUE_FILE]` and the file's name:

```text
[VALUE_FILE] 'bad.json': the value of 'title' must be a string.
```

Every command exits with 1 on any of these. A string value, like a string
written in the source, may be at most 500 characters when it is a `content`.

## Keeping a longer translation inside its box

A translation is often longer than the wording a design was drawn for. A `text`
with `maxWidth` is drawn at the largest size that fits inside that many pixels,
and at its `fontSize` when it already fits:

```text
effective size = fontSize * maxWidth / measured width
```

The width is measured from JetBrains Mono, the font every `text` is drawn in, so
the compiler knows it without a browser, and the preview, every export and the
player agree. It only ever shrinks, and the shrunk size is what `origin`
anchors. The `sign.marey` above has `maxWidth: 620` at `fontSize: 48`, and
each JetBrains Mono character is 28.8 pixels wide at 48. The English title, 20
characters, measures 576 and is drawn at 48. The German one, 26 characters,
measures 748.8, so it is drawn at 48 times 620 divided by 748.8, which is about
39.7.

Two things to know. A character the font has no glyph for cannot be measured,
so a `text` that has `maxWidth` and one of those characters is a compile error,
`TYPE_TEXT_UNMEASURABLE`, which names them. And `maxWidth` is a shrink-to-fit
and nothing else: there is no wrapping, no ellipsis and no way to style a
language differently. [The language reference](/reference/language/#shapes)
has the rules.

## The Bakery Sign, in three languages

The gallery's [Bakery Sign](/gallery/bakery-sign/) is that idea as a whole
scene: its two lines of text are `let`s, with `maxWidth` set, and the files
`bakery-sign.fr.json` and `bakery-sign.de.json` sit beside the source with
the French and German wording. Checking and exporting each language, from the
repository root:

```bash
npx marey check --values site/gallery/bakery-sign.de.json site/gallery/bakery-sign.marey
npx marey export site/gallery/bakery-sign.marey --format apng --duration 2 --out out/bakery-en.png
npx marey export site/gallery/bakery-sign.marey --format apng --duration 2 --values site/gallery/bakery-sign.de.json --out out/bakery-de.png
```

```text
site/gallery/bakery-sign.marey: ok
wrote out/bakery-en.png  60 frames @ 30 fps  960x540  1874596 B  sha256 13b3c02e48d021962ef88b055c0d40a2043b732d39b55c008ba74b7aeef38b1d  frames aac5b170
wrote out/bakery-de.png  60 frames @ 30 fps  960x540  2002095 B  sha256 693d3cbb4bd778a36af8f187b41239ffdd65d8f0625cca6ae54dbaa8e2f7307d  frames aac5b170
```

The two files are different, so their `sha256` differs. Their `frames` hash is
the same, because that hash covers every object's position, rotation, scale,
alpha and colour at each frame, which a change of wording and of font size does
not touch. A change of colour would move it. Re-running either export gives the
same two hashes.

## Less motion

An `animate` block takes `motion: essential` or `motion: decorative`, and
`decorative` is the default. Compiled with `--motion reduced`, the scene keeps
every start, end and duration, so everything that waits for an animation, a
`sequence`'s steps and a `handoff` included, waits as long as before. A
decorative animation of `position`, `rotation` or `scale` stops travelling:

- One that runs once holds its starting value, then shows its end value from its
  first tick and keeps it. It is a cut.
- One that has `loop` or `yoyo` holds its starting value and never moves.

Fades and colour changes, animations marked `essential`, and `physics` are not
changed. A scene with all three kinds:

```marey
scene {
  size: (960, 540)
  duration: 4

  circle ball {
    position: (100, 270)
    radius: 30
    color: cyan
    animate { property: position, from: (100, 270), to: (860, 270), duration: 2, delay: 1 }
  }
  circle spinner {
    position: (480, 100)
    radius: 20
    color: orange
    animate { property: scale, to: 2, duration: 1, loop: true, yoyo: true }
  }
  rectangle bar {
    position: (100, 450)
    size: (400, 20)
    origin: (0, 0.5)
    scale: (0, 1)
    color: white
    animate { property: scale, to: (1, 1), duration: 3, motion: essential }
  }
}
```

Saved as `motion.marey`, `marey describe` reads it in words as written and with
`--motion reduced`. The `ball` cuts to its end at 1 second, where it would have started to
move, the `spinner` holds, and the essential `bar` keeps filling over three
seconds:

```bash
npx marey describe motion.marey
npx marey describe --motion reduced motion.marey
```

```text
The scene is 960 by 540 pixels with a black background and lasts 4 seconds.
Circle ball is cyan.
Circle spinner is orange.
Rectangle bar is white.
spinner scales to (2, 2), starting at 0 s and taking 1 s, going back and forth forever.
bar scales to (1, 1), starting at 0 s and taking 3 s.
ball moves from (100, 270) to (860, 270), starting at 1 s and taking 2 s.
```

```text
The scene is 960 by 540 pixels with a black background and lasts 4 seconds.
Circle ball is cyan.
Circle spinner is orange.
Rectangle bar is white.
spinner does not scale.
bar scales to (1, 1), starting at 0 s and taking 3 s.
ball appears at (860, 270) at 1 s.
```

`marey export --motion reduced` writes the same file types, in every format. It
is a different scene to Marey, so it has its own `frames` hash. For the Bakery
Sign, whose sign drops in over 1.2 seconds, exported for 2 seconds at 30 frames
a second as above, the reduced variant has `frames c54dff7f` where the full
one has `frames aac5b170`. The frames hash is how
a reviewer who approved the reduced version can check later that they are
looking at the same one.

In a page, [`<marey-player>`](/guides/embed/) follows the reader's
`prefers-reduced-motion` by default and has a `motion` attribute to fix one
variant.

## A description in words

`marey describe` prints a description of what a scene states: a sentence for
the scene, a sentence for each top-level object with its colour and, for a
`text`, its words, a sentence for each animation in the order they start, and a
sentence for each physics block. A `text` inside a group has its own sentence,
so every text's words are said. Objects that `generate` made are described as
a run in one sentence, so a scene made of many of them stays short; a run of
texts still lists every member's words. For the Bakery Sign in German:

```bash
npx marey describe --values site/gallery/bakery-sign.de.json site/gallery/bakery-sign.marey
```

```text
The scene is 960 by 540 pixels with a #2b1b14 background and lasts 8 seconds.
Rectangle bracket is #6b4226.
Rectangle counter is #6b4226.
Rectangle counterTop is #8a5a34.
Line chainL is #9a8f86.
Line chainR is #9a8f86.
Rectangle frame is #6b4226.
Rectangle face is #f1dfb8.
Text headline reads "Jeden Morgen frisches Brot" and is #3b2314.
Text opening reads "Geöffnet von 6 bis 18 Uhr" and is #6b4226.
3 groups, loaf_0 to loaf_2.
chainL moves from (180, -376) to (180, 44), starting at 0 s and taking 1.2 s.
chainR moves from (780, -376) to (780, 44), starting at 0 s and taking 1.2 s.
frame moves from (480, -176) to (480, 244), starting at 0 s and taking 1.2 s.
face moves from (480, -176) to (480, 244), starting at 0 s and taking 1.2 s.
headline moves from (480, -208) to (480, 212), starting at 0 s and taking 1.2 s.
opening moves from (480, -140) to (480, 280), starting at 0 s and taking 1.2 s.
loaf_0.steam to loaf_2.steam each fade to 55%, starting between 0 s and 1 s and taking 1.5 s, going back and forth forever.
```

A colour that is one of the nine names is printed as its name and any other as
hex. The description is generated from the compiled scene and never guesses
what it means, so it says that a rectangle named `counter` is `#6b4226`, not
that it is a counter. The same text is what the player gives a screen reader,
and the repository keeps one for every gallery scene, which a test compares
with what the compiler writes now. The description is no longer than 60 lines
for any gallery scene except nine: they have too many differently named
objects, or keyframe lists too long, for runs to shorten, and in one of them,
Toy Box, the words of six texts inside groups take a line each.

## From JavaScript

The library takes the same values and motion as options, and `describe` is
exported beside `compile`:

```text
import { compile, describe } from "marey-lang";

const options = { values: { title: "Jeden Morgen frisches Brot" }, motion: "reduced" };

const result = compile(source, options);   // { ok, ir, errors }
const words = describe(source, options);   // { text } or { errors }
```

`values` is an object of names to strings and `motion` is `"full"` or
`"reduced"`. A value that cannot be used is an entry in `errors` with the
phase `VALUE`, like any other compile error. The playground and the player
compile the scene as written and take no values.
