/*
 * marey_earcut: polygon triangulation as earcut 3.0.2 computes it.
 *
 * A desktop unit for the reference rasteriser (marey_raster.c), not part of
 * the core: it allocates with malloc. PixiJS fills a polygon by drawing the
 * triangles earcut gives for its outline (triangulateWithHoles.mjs), so to
 * draw what PixiJS draws the rasteriser needs the same triangles: for a
 * simple outline they cover exactly its inside, but for one whose edges
 * cross they cover whatever earcut's ear clipping, local-intersection cure
 * and splitting leave, which no fill rule reproduces.
 *
 * It is a port of earcut's no-hole path (see marey_earcut.c for its licence).
 */
#ifndef MAREY_EARCUT_H
#define MAREY_EARCUT_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/*
 * Triangulates the polygon of `n` points `xy` (x0, y0, x1, y1, ...), as
 * earcut(xy) does with no holes, and writes the triangles' point indices,
 * three per triangle, to `triangles`, which must hold 3 * n entries (earcut
 * makes at most n - 2 triangles). Returns the number of triangles, or -1 when
 * it cannot: memory runs out, n is too large to count in a long or a size_t,
 * or the node pool or the triangle buffer would be exceeded (which the bound
 * in marey_earcut.c rules out, but is checked rather than written past).
 */
long marey_earcut(const double *xy, uint32_t n, uint32_t *triangles);

#ifdef __cplusplus
}
#endif

#endif /* MAREY_EARCUT_H */
