---
title: Run a scene in C
description: Export a Marey scene as a C99 header with marey export --format c, build it with the C runtime that ships in the package, check its frames hash against the export's, write PNG frames without a browser, and draw it on a device through the draw-list callback.
---

`marey export --format c` writes a scene as one C99 header of constant data,
and the package carries a small C runtime, in `runtime/c/`, that plays it with
no browser and no JavaScript, and whose core allocates no memory. The runtime
is a second implementation of Marey's timeline, written from the TypeScript
one, and on every scene in the repository it produces the same object state,
frame for frame and bit for bit, as the export's own simulation. Objects with
physics are the exception: the runtime replays them from the export rather
than simulating them, as [Physics](#physics) explains. The `frames` hash that
[Export](/guides/export/) describes is how you check that for yourself.

:::note
Everything on this page needs `marey-lang` 0.8.0 or later. The commands use the
gallery's [Lighthouse](/gallery/lighthouse/) and [Hourglass](/gallery/hourglass/),
saved as `lighthouse.marey` and `hourglass.marey` in a directory where the
package is installed, and gcc. The flags are standard C99 options that gcc
and clang both accept. On Windows and on Linux, a gcc build and a clang build
give each other's `frames` hash on every scene the project tests.
:::

## Export a header

Name the scene, `--format c` and, optionally, the header's name:

```bash
npx marey export lighthouse.marey --format c
```

```text
wrote lighthouse.h  360 frames @ 30 fps  960x540  211864 B  sha256 8578121f04387940047d4aa124a315a8f0833310b8fd6c06befd3b842f8a953a  frames 679a454e  objects 302  animations 77  steps 40  tracks 0  baked frames 0
```

The line is the one every format prints, with the header's contents counted at
the end: the objects, the animations, the sequence steps, the objects written
as tracks and the frames those tracks hold (both 0 here, because the
Lighthouse has no physics). The export runs the scene in the same headless
Chromium as every other format, so it needs the export browser that
[Export](/guides/export/#install-the-export-browser) installs, and it takes the
same options: `--fps`, `--duration`, `--out`, `--set`, `--values` and
`--motion`.

The header defines one `marey_scene`, named after the file: `lighthouse.h`
defines `lighthouse`, and `--out out/bar-chart.h` would define `bar_chart`.
Because the identifier comes from the file name, a name such as `exit.h` or
`log.h` defines a `marey_scene` that collides with a C library function in a
program that includes `<stdlib.h>` or `<math.h>`, so choose another name with
`--out`. Beside it are macros counting its parts, such as
`LIGHTHOUSE_OBJECT_COUNT` and `LIGHTHOUSE_ANIMATION_COUNT`, which size the
player's memory at compile time. Every number is written as a C99
hexadecimal constant, such as `0x1.4p+1`, so the C program starts from
exactly the doubles the export used.

## Build the desktop player

The runtime is in the installed package, at
`node_modules/marey-lang/runtime/c/`. `marey_play.c` is a small command-line
player. Build it with the header, naming the header and its scene:

```bash
R=node_modules/marey-lang/runtime/c
gcc -std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off -I $R -iquote . \
  -DMAREY_SCENE_HEADER='"lighthouse.h"' -DMAREY_SCENE=lighthouse \
  $R/*.c -o marey_play -lm
```

`-ffp-contract=off` is required: it stops the compiler fusing a multiply and
an add into one instruction, which rounds once instead of twice, as JavaScript
never does. The runtime also refuses to compile where the compiler would
evaluate doubles at a higher precision (`FLT_EVAL_METHOD` other than 0, as
with 32-bit x86's x87 unit). The other flags are the ones the runtime is
tested with; it compiles under them with no warnings. Leave out
`-ffast-math` and any flag that implies it. `-iquote .` searches the current
directory only for headers included with quotes, as the scene header is, so a
scene header named like a standard header, such as `math.h`, cannot take the
place of the one the runtime includes with `#include <math.h>`; `-I .` would
let it.

## Play it

With no options, `marey_play` samples the scene at the rate and length it was
exported with, and prints the `frames` hash of what it computed:

```bash
./marey_play
```

```text
lighthouse  frames 679a454e  objects 302  evaluated 302  replayed 0
```

`679a454e` is the hash the export printed. The C program computed every
object's position, rotation, scale, alpha, visibility and colour itself, at
every one of the 360 frames, and wrote down the same values as the reference
runtime to the last bit. `evaluated 302` says it computed all 302 objects;
`replayed` counts the ones it copied from tracks, which this scene has none of.

A scene without physics plays at any frame rate that divides 120 and for any
number of frames, from the same header. `--fps` and `--frames` choose them, and
each hash matches an export made at that plan:

```bash
./marey_play --fps 60 --frames 720
./marey_play --fps 24 --frames 48
npx marey export lighthouse.marey --format c --fps 60 --out l60.h
npx marey export lighthouse.marey --format c --fps 24 --duration 2 --out l24.h
```

```text
lighthouse  frames 6e0ee878  objects 302  evaluated 302  replayed 0
lighthouse  frames 34f9a46a  objects 302  evaluated 302  replayed 0
wrote l60.h  720 frames @ 60 fps  960x540  211640 B  sha256 837381f2db9bf253f54cfd8d28d1666d285c5bd3c51050eacbfe770a48788c00  frames 6e0ee878  objects 302  animations 77  steps 40  tracks 0  baked frames 0
wrote l24.h  48 frames @ 24 fps  960x540  211638 B  sha256 429eef1542db8749daa4720ed16f09bdf1bf21461e904215e20f1c15d0cad76b  frames 34f9a46a  objects 302  animations 77  steps 40  tracks 0  baked frames 0
```

A rate that does not divide 120 is refused, and the program exits with 2:

```bash
./marey_play --fps 25
```

```text
lighthouse: refused (3): the frame rate must be a positive divisor of 120
```

Options shape the header as they shape every format. The reduced-motion
variant from [Variants](/guides/variants/) plays the same way:

```bash
npx marey export lighthouse.marey --format c --motion reduced --out calm.h
gcc -std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off -I $R -iquote . \
  -DMAREY_SCENE_HEADER='"calm.h"' -DMAREY_SCENE=calm $R/*.c -o calm_play -lm
./calm_play
```

```text
wrote calm.h  360 frames @ 30 fps  960x540  211599 B  sha256 5a85c966c18be5eb45db39e76f0fe37470e48230fd764bdf556918ba5a6e2e3e  frames b40b7979  objects 302  animations 77  steps 40  tracks 0  baked frames 0
calm  frames b40b7979  objects 302  evaluated 302  replayed 0
```

## Write PNG frames

`--png DIR` also draws frames with the runtime's reference rasteriser and
writes each as a PNG, named after the scene and the frame index.
`--png-frames` picks frames by index, and `--size` draws at another size,
laid out by the scene's `fit`:

```bash
mkdir -p frames
./marey_play --png frames --png-frames 0,90,180
```

```text
lighthouse  frames 679a454e  objects 302  evaluated 302  replayed 0
```

That writes `frames/lighthouse-0000.png`, `frames/lighthouse-0090.png` and
`frames/lighthouse-0180.png`, each 960x540. The rasteriser draws circles,
rectangles, polygons and lines, anti-aliased, as close to the browser's export
as its own tests and a pixel comparison against `--format png` hold it. It does
not draw text, which needs a font engine (below).

## Draw it on a device

The desktop player is one host of the runtime. On a device you write your
own: the runtime computes each frame's state, and your code draws it with
whatever graphics library the device has. A device needs only two of the
runtime's files, `marey.c` and `marey_math.c`, the core. They allocate nothing,
print nothing, and call only `sqrt`, `fmod`, `floor` and `fabs` from the
maths library, functions whose results every conforming library rounds the
same way. The rest of `runtime/c/` (the hash, the rasteriser, the PNG
writer and the player) is for the desktop and for checking.

This program, `host.c`, plays the Lighthouse with its state in a static array
and counts what it would draw:

```text
#include <stdio.h>

#include "marey.h"
#include "lighthouse.h"

/* The player's state, sized from the header's counts. Nothing is allocated. */
static marey_storage_cell storage[MAREY_STORAGE_CELLS(LIGHTHOUSE_OBJECT_COUNT, LIGHTHOUSE_ANIMATION_COUNT)];

/* Called once per drawn object, back to front. A device draws it here. */
static void draw(void *ctx, const marey_draw_item *item) {
  unsigned *drawn = ctx;
  switch (item->object->kind) {
    case MAREY_KIND_CIRCLE:    /* centre (radius, radius) in local space */
    case MAREY_KIND_RECTANGLE: /* (0, 0) to (width, height) */
    case MAREY_KIND_POLYGON:   /* item->points, closed and filled */
    case MAREY_KIND_LINE:      /* item->points, open, thickness wide */
    case MAREY_KIND_TEXT:      /* object->content at object->font_size */
      /* Map the geometry through (a, b, c, d, tx, ty) and fill it with
         item->color (0xRRGGBB) at item->alpha. */
      (*drawn)++;
      break;
  }
}

int main(void) {
  marey_player player;
  unsigned frame, t;
  marey_status s = marey_init(&player, &lighthouse, storage, sizeof storage, 30, LIGHTHOUSE_FRAME_COUNT);
  if (s != MAREY_OK) {
    printf("refused: %s\n", marey_status_text(s));
    return 1;
  }
  for (frame = 0; frame < LIGHTHOUSE_FRAME_COUNT; frame++) {
    unsigned drawn = 0;
    if (frame > 0) {
      for (t = 0; t < player.ticks_per_frame; t++) marey_tick(&player);
    }
    marey_draw(&player, draw, &drawn);
    if (frame % 120 == 0) printf("frame %u: %u objects drawn\n", frame, drawn);
  }
  printf("storage: %u bytes\n", (unsigned)sizeof storage);
  return 0;
}
```

```bash
gcc -std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off -I $R -iquote . \
  host.c $R/marey.c $R/marey_math.c -o host -lm
./host
```

```text
frame 0: 208 objects drawn
frame 120: 208 objects drawn
frame 240: 208 objects drawn
storage: 27648 bytes
```

The steps are the same on any host:

1. `marey_init` builds the scene at tick 0 in storage you provide. The
   storage must be aligned for a `marey_storage_cell` (a `double`, a
   `uint64_t` or a pointer), as an array of them is. After 0.8.0,
   `marey_init` refuses any other address with `MAREY_ERR_ALIGNMENT`; 0.8.0
   does not check, and on a part that requires aligned access a plain
   `uint8_t` buffer can fault.
   `MAREY_STORAGE_CELLS` sizes it at compile time from the header's macros;
   `marey_storage_size(&scene)` gives the same figure in bytes at run time. The
   figure above is for a 64-bit desktop; it depends on the ABI.
2. `marey_tick` advances one tick of 120 a second. A frame is
   `player.ticks_per_frame` ticks, 4 at 30 frames a second.
3. `marey_draw` calls your function once per visible object, in paint order.
   Groups draw nothing; their transforms and alpha are already folded into
   their children's.

Each `marey_draw_item` carries the object (its kind, geometry, and a text's
content and size), its points for a polygon or line, its current colour, its
alpha multiplied by every enclosing group's, and a matrix that maps the
object's local geometry to scene coordinates: a point `(x, y)` lands at
`(a*x + c*y + tx, b*x + d*y + ty)`. `marey.h` states each kind's local
geometry. Scale the scene's coordinates to your display as you like; the
scene's size and `fit` are in the `marey_scene`.

`marey_snapshot` gives one object's state as the hash sees it, in the parent
group's coordinates, for a host that wants positions rather than a draw list.

## Physics

The runtime does not simulate physics. An object that the physics world moves
is written into the header as a track: its state at every frame of the export,
from the export's own simulation. Its animations are not written, and the
runtime replays the track. The Hourglass has 228 such objects:

```bash
npx marey export hourglass.marey --format c
gcc -std=c99 -pedantic -Wall -Wextra -Werror -ffp-contract=off -I $R -iquote . \
  -DMAREY_SCENE_HEADER='"hourglass.h"' -DMAREY_SCENE=hourglass $R/*.c -o hourglass_play -lm
./hourglass_play
./hourglass_play --fps 60
```

```text
wrote hourglass.h  360 frames @ 30 fps  960x540  8406317 B  sha256 bc5bf6f2d7b82ac5338f08dbd5e27e8d344ce7c49dc075d21fd5071f1dbf5fa8  frames 5cbe68a8  objects 500  animations 70  steps 63  tracks 228  baked frames 82080
hourglass  frames 5cbe68a8  objects 500  evaluated 272  replayed 228
hourglass: refused (5): a scene with physics plays only at the frame rate and frame count it was exported with
```

`evaluated 272  replayed 228` says which is which: the hash matches, but for
228 objects the match is a copy, not a computation. A track has one row per
exported frame, so a scene with physics plays only at the frame rate and
length it was exported with, and the header grows with its tracks times its
frames: 8.4 MB here, against 212 kB for the Lighthouse. Export a physics scene
at the plan the device will play it at, and keep it short.

## What it does not do

- **No physics simulation.** Physics objects are replayed from tracks, as
  above.
- **No text drawing.** The runtime evaluates a text's position, rotation,
  scale, alpha and colour like any object's, and hands its content and font
  size to your draw function, which draws it with the device's own font.
  The reference rasteriser skips it. A text's pivot depends on its measured
  size, which the header does not carry: for a text, the matrix puts the
  text box's top-left corner at the pivot, and your code places the box at
  `(-origin_x * w, -origin_y * h)` from there, with `w` and `h` measured in
  your font. With the default `origin`, `(0.5, 0.5)`, the box is centred on
  that point.
- **Double precision only.** The bit-for-bit match depends on IEEE-754 double
  arithmetic. A device without a double-precision floating-point unit runs the
  same code through its compiler's software floating point, more slowly; no
  such build has been measured. There is no fixed-point version, because it
  could not match the reference.
- **No run on real microcontroller hardware yet.** The runtime is checked on
  desktop compilers and is written to the constraints a microcontroller
  imposes, but no device has run it.
- **No Lottie or video from C.** It plays the scene, and writes PNG frames on
  the desktop.
