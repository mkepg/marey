---
title: Bakery Sign
summary: A bakery's sign drops in over a counter of loaves, with its wording in two named strings. The French and German files beside it swap the words in from outside, and the long German title is drawn smaller to fit the board.
tags:
- generative
- text
poster: 2
---

A bakery sign drops in from above and hangs over three loaves, each with a
wisp of steam. It lasts eight seconds. What the sign says is not written into
its `text` objects but kept in two strings at the top of the source,
`let title = "Fresh bread each day"` and `let hours = "Open from 6 to 18"`. The
source is the English sign. Beside it, `bakery-sign.fr.json` and
`bakery-sign.de.json` hold the same two names in French and German.

### One scene, three languages

A values file replaces the string a top-level `let` starts with, before
anything reads it, so the text that uses it follows. Exporting the scene with
the French file, or with the German one, gives the same scene in that language.
Its motion is the same in all three, so the frames hash an export prints is the
same in all three, and only the hash of the file differs. The description the
compiler writes of the scene quotes the headline and the opening hours in each
language. [The guide to variants](/guides/variants/) has the commands.

### A title that fits

Both texts carry `maxWidth: 620`, the width of the board less its margin. The
English and the French headlines are narrower than that at `fontSize: 48`, so
they are drawn as written. The German one, "Jeden Morgen frisches Brot", is 26
characters, and JetBrains Mono gives every character the same width, so it
measures 748.8 pixels at 48. The compiler draws it at 48 times 620 divided by
748.8, which is 39.7, and its width is then 620 pixels. `maxWidth` only ever
shrinks text: a text that already fits is not enlarged.

### The sign and the steam

The six parts of the sign, two chains, a frame, the board and the two texts,
each animate `position` from `rise` pixels above their place with
`easing: easeOut`, so they arrive together after 1.2 seconds. The loaves are
made by one `generate`, and each steam line fades in and out on an `alpha`
yoyo that starts half a second after the one before, from `delay: i * 0.5`.

### With less motion

The drop is travel. In the reduced-motion variant, which the variants guide
describes, the sign is in place from the first tick and stays there, on the
same timeline, while the steam, which is `alpha`, plays as written.
