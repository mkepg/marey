---
title: Guides
description: Task guides for Marey. Install and check scenes, export every format, make variants of one scene, embed the player, check scenes in CI, edit an export in a Lottie editor, run a scene in C, and read the compiler's errors.
---

The guides cover tasks rather than the language: getting a scene out of the
browser and into a file, a web page or a repository's checks. The language
itself is taught in [the course](/learn/), and stated in full in
[the reference](/reference/).

- [Install and check](/guides/install/): install `marey-lang`, check scene
  files with `marey check`, its options and exit codes, and the compiler as a
  JavaScript function.
- [Export](/guides/export/): every format `marey export` writes, its options,
  what the frames hash proves, and the playground's Export menu.
- [Variants](/guides/variants/): set a title or a colour from outside the
  source, keep a longer translation inside its box with `maxWidth`, export a
  version with less motion, and print a description of a scene in words.
- [Embed a scene](/guides/embed/): the `<marey-player>` element, its
  attributes, events, error codes and JavaScript API, styling, sizing and
  the WebGL context budget.
- [Check scenes in CI](/guides/ci/): a plain workflow step,
  and the Marey GitHub Action, its inputs and outputs, annotations, artifacts
  and pinning.
- [Edit an export in a Lottie editor](/guides/lottie/): what a Marey Lottie
  file holds, its fitted keyframes, what is baked into it, and how to retime a
  motion.
- [Run a scene in C](/guides/c-runtime/): export a scene as a C header, build
  it with the C runtime, check its frames hash, write PNG frames without a
  browser, and draw it on a device.
- [Reading errors](/guides/errors/): how the compiler's messages read, and
  seventeen common mistakes with their fixes.

[Lesson 14](/learn/ship-it/) is a shorter tour of the first four, with one
example of each.
