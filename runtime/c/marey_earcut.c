/*
 * marey_earcut.c: a port of earcut 3.0.2's triangulation without holes
 * (src/earcut.js, https://github.com/mapbox/earcut), function for function,
 * so that the reference rasteriser fills a polygon with the triangles PixiJS
 * 8 fills it with. Each function names the one it ports. The comparisons and
 * arithmetic follow the JavaScript literally, in doubles.
 *
 * Left out, with the reason:
 *   - eliminateHoles and what only it uses: Marey's polygons have no holes.
 *   - isEarHashed, indexCurve, sortLinked and zOrder: earcut switches to them
 *     for outlines of more than 80 points, as a speed-up. isEarHashed tests
 *     the same candidates as isEar (every other node of the ring whose point
 *     lies in the ear's bounding box, since the z-order curve is monotone in
 *     x and y) with the same test, so it makes the same decisions; this port
 *     always uses isEar.
 *
 * earcut's licence:
 *
 *   ISC License
 *
 *   Copyright (c) 2024, Mapbox
 *
 *   Permission to use, copy, modify, and/or distribute this software for any
 *   purpose with or without fee is hereby granted, provided that the above
 *   copyright notice and this permission notice appear in all copies.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 *   WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 *   MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 *   ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 *   WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 *   ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 *   OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 */
#include "marey_earcut.h"

#include <limits.h>
#include <stdlib.h>

/* createNode's object. */
typedef struct ec_node {
  uint32_t i;
  double x, y;
  struct ec_node *prev, *next;
} ec_node;

typedef struct ec_state {
  ec_node *pool;
  size_t used, cap;
  uint32_t *triangles;
  long count, max_triangles;
  int failed; /* the pool or the triangle buffer ran out; the result is refused */
} ec_state;

/*
 * The nodes the pool holds for a polygon of n points. linkedList makes n.
 * Give a ring of k nodes the potential k - 2: an ear or a cured intersection
 * lowers it, and a split turns one ring of m nodes into two of at least 3
 * whose potentials sum to m - 2, each at least 1. So the splits form a binary
 * tree whose n - 2 or fewer units of potential bound its leaves, there are at
 * most n - 3 splits, each making two nodes, and fewer than 3n + 4 nodes in
 * all. Likewise at most n - 2 triangles. Both are checked anyway, and a test
 * build defines a smaller pool to show that running out is refused, not
 * written past.
 */
#ifndef MAREY_EARCUT_POOL_NODES
#define MAREY_EARCUT_POOL_NODES(n) (3 * (size_t)(n) + 4)
#endif

/* createNode; NULL, and the state failed, when the pool is used up. */
static ec_node *create_node(ec_state *s, uint32_t i, double x, double y) {
  ec_node *p;
  if (s->used >= s->cap) {
    s->failed = 1;
    return NULL;
  }
  p = &s->pool[s->used++];
  p->i = i;
  p->x = x;
  p->y = y;
  p->prev = p->next = NULL;
  return p;
}

static void push_triangle(ec_state *s, uint32_t a, uint32_t b, uint32_t c) {
  if (s->count >= s->max_triangles) {
    s->failed = 1;
    return;
  }
  s->triangles[3 * s->count] = a;
  s->triangles[3 * s->count + 1] = b;
  s->triangles[3 * s->count + 2] = c;
  s->count++;
}

/* insertNode; NULL when the pool is used up. */
static ec_node *insert_node(ec_state *s, uint32_t i, double x, double y, ec_node *last) {
  ec_node *p = create_node(s, i, x, y);
  if (p == NULL) return NULL;
  if (last == NULL) {
    p->prev = p;
    p->next = p;
  } else {
    p->next = last->next;
    p->prev = last;
    last->next->prev = p;
    last->next = p;
  }
  return p;
}

/* removeNode, without the z-order links this port does not keep. */
static void remove_node(ec_node *p) {
  p->next->prev = p->prev;
  p->prev->next = p->next;
}

/* area */
static double area(const ec_node *p, const ec_node *q, const ec_node *r) {
  return (q->y - p->y) * (r->x - q->x) - (q->x - p->x) * (r->y - q->y);
}

/* equals */
static int equals(const ec_node *p1, const ec_node *p2) { return p1->x == p2->x && p1->y == p2->y; }

/* sign */
static int sign(double num) { return num > 0 ? 1 : num < 0 ? -1 : 0; }

static double max2(double a, double b) { return a > b ? a : b; }
static double min2(double a, double b) { return a < b ? a : b; }

/* onSegment */
static int on_segment(const ec_node *p, const ec_node *q, const ec_node *r) {
  return q->x <= max2(p->x, r->x) && q->x >= min2(p->x, r->x) && q->y <= max2(p->y, r->y) &&
         q->y >= min2(p->y, r->y);
}

/* intersects */
static int intersects(const ec_node *p1, const ec_node *q1, const ec_node *p2, const ec_node *q2) {
  const int o1 = sign(area(p1, q1, p2));
  const int o2 = sign(area(p1, q1, q2));
  const int o3 = sign(area(p2, q2, p1));
  const int o4 = sign(area(p2, q2, q1));
  if (o1 != o2 && o3 != o4) return 1;
  if (o1 == 0 && on_segment(p1, p2, q1)) return 1;
  if (o2 == 0 && on_segment(p1, q2, q1)) return 1;
  if (o3 == 0 && on_segment(p2, p1, q2)) return 1;
  if (o4 == 0 && on_segment(p2, q1, q2)) return 1;
  return 0;
}

/* pointInTriangle */
static int point_in_triangle(double ax, double ay, double bx, double by, double cx, double cy, double px, double py) {
  return (cx - px) * (ay - py) >= (ax - px) * (cy - py) && (ax - px) * (by - py) >= (bx - px) * (ay - py) &&
         (bx - px) * (cy - py) >= (cx - px) * (by - py);
}

/* pointInTriangleExceptFirst */
static int point_in_triangle_except_first(double ax, double ay, double bx, double by, double cx, double cy, double px,
                                          double py) {
  return !(ax == px && ay == py) && point_in_triangle(ax, ay, bx, by, cx, cy, px, py);
}

/* signedArea */
static double signed_area(const double *data, uint32_t n) {
  double sum = 0;
  uint32_t i, j;
  for (i = 0, j = n - 1; i < n; i++) {
    sum += (data[2 * j] - data[2 * i]) * (data[2 * i + 1] + data[2 * j + 1]);
    j = i;
  }
  return sum;
}

/* linkedList(data, 0, data.length, 2, true) */
static ec_node *linked_list(ec_state *s, const double *data, uint32_t n) {
  ec_node *last = NULL;
  uint32_t i;
  if (signed_area(data, n) > 0) {
    for (i = 0; i < n; i++) {
      last = insert_node(s, i, data[2 * i], data[2 * i + 1], last);
      if (last == NULL) return NULL;
    }
  } else {
    for (i = n; i-- > 0;) {
      last = insert_node(s, i, data[2 * i], data[2 * i + 1], last);
      if (last == NULL) return NULL;
    }
  }
  if (last != NULL && equals(last, last->next)) {
    remove_node(last);
    last = last->next;
  }
  return last;
}

/* filterPoints. No node here is a Steiner point: those come only from holes. */
static ec_node *filter_points(ec_node *start, ec_node *end) {
  ec_node *p;
  int again;
  if (start == NULL) return start;
  if (end == NULL) end = start;
  p = start;
  do {
    again = 0;
    if (equals(p, p->next) || area(p->prev, p, p->next) == 0) {
      remove_node(p);
      p = end = p->prev;
      if (p == p->next) break;
      again = 1;
    } else {
      p = p->next;
    }
  } while (again || p != end);
  return end;
}

/* isEar */
static int is_ear(const ec_node *ear) {
  const ec_node *a = ear->prev, *b = ear, *c = ear->next, *p;
  double ax, bx, cx, ay, by, cy, x0, y0, x1, y1;
  if (area(a, b, c) >= 0) return 0;
  ax = a->x;
  bx = b->x;
  cx = c->x;
  ay = a->y;
  by = b->y;
  cy = c->y;
  x0 = min2(ax, min2(bx, cx));
  y0 = min2(ay, min2(by, cy));
  x1 = max2(ax, max2(bx, cx));
  y1 = max2(ay, max2(by, cy));
  p = c->next;
  while (p != a) {
    if (p->x >= x0 && p->x <= x1 && p->y >= y0 && p->y <= y1 &&
        point_in_triangle_except_first(ax, ay, bx, by, cx, cy, p->x, p->y) && area(p->prev, p, p->next) >= 0) {
      return 0;
    }
    p = p->next;
  }
  return 1;
}

/* locallyInside */
static int locally_inside(const ec_node *a, const ec_node *b) {
  return area(a->prev, a, a->next) < 0 ? area(a, b, a->next) >= 0 && area(a, a->prev, b) >= 0
                                       : area(a, b, a->prev) < 0 || area(a, a->next, b) < 0;
}

/* middleInside */
static int middle_inside(const ec_node *a, const ec_node *b) {
  const ec_node *p = a;
  int inside = 0;
  const double px = (a->x + b->x) / 2;
  const double py = (a->y + b->y) / 2;
  do {
    if (((p->y > py) != (p->next->y > py)) && p->next->y != p->y &&
        (px < (p->next->x - p->x) * (py - p->y) / (p->next->y - p->y) + p->x)) {
      inside = !inside;
    }
    p = p->next;
  } while (p != a);
  return inside;
}

/* intersectsPolygon */
static int intersects_polygon(const ec_node *a, const ec_node *b) {
  const ec_node *p = a;
  do {
    if (p->i != a->i && p->next->i != a->i && p->i != b->i && p->next->i != b->i && intersects(p, p->next, a, b)) {
      return 1;
    }
    p = p->next;
  } while (p != a);
  return 0;
}

/* JavaScript's truthiness of a number: neither 0 nor NaN. */
static int truthy(double x) { return x != 0 && x == x; }

/* isValidDiagonal */
static int is_valid_diagonal(const ec_node *a, const ec_node *b) {
  return a->next->i != b->i && a->prev->i != b->i && !intersects_polygon(a, b) &&
         ((locally_inside(a, b) && locally_inside(b, a) && middle_inside(a, b) &&
           (truthy(area(a->prev, a, b->prev)) || truthy(area(a, b->prev, b)))) ||
          (equals(a, b) && area(a->prev, a, a->next) > 0 && area(b->prev, b, b->next) > 0));
}

/* splitPolygon; NULL, leaving the ring as it was, when the pool is used up. */
static ec_node *split_polygon(ec_state *s, ec_node *a, ec_node *b) {
  ec_node *a2 = create_node(s, a->i, a->x, a->y);
  ec_node *b2 = a2 == NULL ? NULL : create_node(s, b->i, b->x, b->y);
  ec_node *an = a->next;
  ec_node *bp = b->prev;
  if (b2 == NULL) return NULL;
  a->next = b;
  b->prev = a;
  a2->next = an;
  an->prev = a2;
  b2->next = a2;
  a2->prev = b2;
  bp->next = b2;
  b2->prev = bp;
  return b2;
}

/* cureLocalIntersections */
static ec_node *cure_local_intersections(ec_state *s, ec_node *start) {
  ec_node *p = start;
  do {
    ec_node *a = p->prev, *b = p->next->next;
    if (!equals(a, b) && intersects(a, p, p->next, b) && locally_inside(a, b) && locally_inside(b, a)) {
      push_triangle(s, a->i, p->i, b->i);
      remove_node(p);
      remove_node(p->next);
      p = start = b;
    }
    p = p->next;
  } while (p != start);
  return filter_points(p, NULL);
}

static void earcut_linked(ec_state *s, ec_node *ear, int pass);

/* splitEarcut */
static void split_earcut(ec_state *s, ec_node *start) {
  ec_node *a = start;
  do {
    ec_node *b = a->next->next;
    while (b != a->prev) {
      if (a->i != b->i && is_valid_diagonal(a, b)) {
        ec_node *c = split_polygon(s, a, b);
        if (c == NULL) return;
        a = filter_points(a, a->next);
        c = filter_points(c, c->next);
        earcut_linked(s, a, 0);
        earcut_linked(s, c, 0);
        return;
      }
      b = b->next;
    }
    a = a->next;
  } while (a != start);
}

/* earcutLinked */
static void earcut_linked(ec_state *s, ec_node *ear, int pass) {
  ec_node *stop;
  if (ear == NULL) return;
  stop = ear;
  while (!s->failed && ear->prev != ear->next) {
    ec_node *prev = ear->prev, *next = ear->next;
    if (is_ear(ear)) {
      push_triangle(s, prev->i, ear->i, next->i);
      remove_node(ear);
      ear = next->next;
      stop = next->next;
      continue;
    }
    ear = next;
    if (ear == stop) {
      if (!pass) {
        earcut_linked(s, filter_points(ear, NULL), 1);
      } else if (pass == 1) {
        ear = cure_local_intersections(s, filter_points(ear, NULL));
        earcut_linked(s, ear, 2);
      } else if (pass == 2) {
        split_earcut(s, ear);
      }
      break;
    }
  }
}

long marey_earcut(const double *xy, uint32_t n, uint32_t *triangles) {
  ec_state s;
  ec_node *outer;
  if (n < 3) return 0;
  /*
   * The result is a long, and n - 2 triangles must fit in one. Only a 32-bit
   * long can be too small for a uint32_t count. Where long is wider, the test
   * is always false, and gcc's -Wtype-limits (in -Wextra) refuses to compile
   * it under -Werror, so it is left out there.
   */
#if LONG_MAX < 4294967295
  if (n > (uint32_t)LONG_MAX) return -1;
#endif
  /* 3n + 4 nodes may not fit in a 32-bit size_t's count of bytes. */
  s.cap = MAREY_EARCUT_POOL_NODES(n);
  if (s.cap > SIZE_MAX / sizeof(ec_node)) return -1;
  s.pool = (ec_node *)malloc(s.cap * sizeof(ec_node));
  if (s.pool == NULL) return -1;
  s.used = 0;
  s.triangles = triangles;
  s.count = 0;
  s.max_triangles = (long)n;
  s.failed = 0;
  outer = linked_list(&s, xy, n);
  if (outer != NULL && outer->next != outer->prev) earcut_linked(&s, outer, 0);
  free(s.pool);
  return s.failed ? -1 : s.count;
}
