/*
 * marey_play_scene.c: binds one scene header to marey_play.c.
 *
 * Built with the header to play and its scene's identifier:
 *
 *   cc ... -DMAREY_SCENE_HEADER='"logo.h"' -DMAREY_SCENE=logo \
 *       marey_play.c marey_play_scene.c marey.c marey_math.c marey_hash.c \
 *       marey_raster.c marey_earcut.c marey_png.c -lm
 *
 * The header gets a translation unit of its own, which includes nothing but
 * the header (and through it marey.h). The scene's identifier is derived from
 * the output file's name, so it can be any C identifier the exporter does
 * not reserve, including `main`, `printf` or `exit`. Here none of those is
 * declared, so none clashes; in marey_play.c, beside `int main` and
 * <stdio.h>, each would.
 */
#include "marey.h"

#ifndef MAREY_SCENE_HEADER
#error "Define MAREY_SCENE_HEADER as the scene header to play, quoted: -DMAREY_SCENE_HEADER='\"logo.h\"'"
#endif
#ifndef MAREY_SCENE
#error "Define MAREY_SCENE as the scene's identifier: -DMAREY_SCENE=logo"
#endif

#include MAREY_SCENE_HEADER

extern const marey_scene *const marey_play_scenes[];
extern const uint32_t marey_play_scene_count;

const marey_scene *const marey_play_scenes[] = {&MAREY_SCENE};
const uint32_t marey_play_scene_count = 1;
