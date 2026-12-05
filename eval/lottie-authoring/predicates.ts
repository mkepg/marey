/**
 * The clauses of the Lottie authoring briefs (design spec section 5.3): one
 * list per brief, each clause a pure function of a file's pixel features.
 * No clause reads a Lottie document; `length` reads only the `fr`, `ip` and
 * `op` the render stage copied out of it.
 *
 * Tolerances are 3 px on positions and lengths and 3 degrees on angles unless
 * a clause states its own. A region is "visible" at mean coverage >= 0.9 and
 * "invisible" at <= 0.05. The briefs fix no easing except where they say
 * "constant speed", so a clause on the middle of a transition accepts any
 * easing: a fade half-way through its time is anywhere in [0.1, 0.9] of its
 * travel. Clause names are stable identifiers: a wrong
 * reference file is named `<brief>-<clause>` after the clause it must fail.
 */
// @ts-expect-error plain ESM without declarations, shared with the render stage
import { BACKGROUND, BRIEFS, COLOURS, SCENE } from "./briefs.mjs";
import type { Box, Component, FileReport, FrameFeatures, RGB } from "./types";

export type BriefId =
  | "C1" | "C2" | "C3" | "C4" | "C5" | "C6" | "C7" | "C8" | "C9" | "C10" | "C11" | "C12"
  | "G1" | "G2" | "G3" | "G4";

export interface ClauseResult {
  clause: string;
  pass: boolean;
  detail: string;
}

type Outcome = { pass: boolean; detail: string };
interface Clause {
  name: string;
  check(file: FileReport): Outcome;
}

interface BriefData {
  length: number;
  times: number[];
  spec: {
    regions: { name: string; colour: string; box: Box }[];
    points: { name: string; at: [number, number] }[];
  };
}
const brief = (id: BriefId): BriefData => (BRIEFS as Record<string, BriefData>)[id];

const TOL = 3;
const ANGLE_TOL = 3;
const VISIBLE = 0.9;
const INVISIBLE = 0.05;
/** Any easing puts the middle of a transition inside this fraction of it. */
const MID: [number, number] = [0.1, 0.9];
const CENTRE = { x: 400, y: 300 };
/** A composited pixel is "the background" or "a colour" within this, per channel:
 *  the same residual `nonBgBox` uses to call a pixel not background. */
const POINT_TOL = 24;
/** The background clause's own tolerance, per channel. */
const BG_TOL = 8;

/** Distance between two orientations modulo 180 degrees, in [0, 90]. */
export function angleDiff(a: number, b: number): number {
  const d = (((a - b) % 180) + 180) % 180;
  return Math.min(d, 180 - d);
}

// ---------------------------------------------------------------- helpers

class Missing extends Error {}

const f2 = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const near = (a: number, b: number, tol = TOL) => Math.abs(a - b) <= tol;
const ok = (pass: boolean, detail: string): Outcome => ({ pass, detail });

function frame(file: FileReport, t: number): FrameFeatures {
  const fr = file.frames[t.toFixed(3)];
  if (!fr) throw new Missing(`no features at ${t.toFixed(3)} s`);
  return fr;
}
function colour(file: FileReport, t: number, name: string) {
  const c = frame(file, t).colours[name];
  if (!c) throw new Missing(`no ${name} features at ${t.toFixed(3)} s`);
  return c;
}
const ink = (file: FileReport, t: number, name: string) => colour(file, t, name).ink;
const comps = (file: FileReport, t: number, name: string) => colour(file, t, name).components;
function largest(file: FileReport, t: number, name: string): Component | null {
  const cs = comps(file, t, name);
  return cs.length === 0 ? null : cs.reduce((a, b) => (b.area > a.area ? b : a));
}
function region(file: FileReport, t: number, name: string): number {
  const v = frame(file, t).regions[name];
  if (v === undefined) throw new Missing(`no region ${name} at ${t.toFixed(3)} s`);
  return v;
}
function point(file: FileReport, t: number, name: string): RGB {
  const v = frame(file, t).points[name];
  if (!v) throw new Missing(`no point ${name} at ${t.toFixed(3)} s`);
  return v;
}
const w = (b: Box) => b.maxX - b.minX;
const h = (b: Box) => b.maxY - b.minY;
const bcx = (b: Box) => (b.minX + b.maxX) / 2;
const bcy = (b: Box) => (b.minY + b.maxY) / 2;
const radiusOf = (c: Component) => Math.sqrt(c.area / Math.PI);
const at = (c: Component) => `(${f2(c.cx)}, ${f2(c.cy)})`;
const boxStr = (b: Box) => `${f2(w(b))} x ${f2(h(b))} at (${f2(bcx(b))}, ${f2(bcy(b))})`;
const rgbStr = (p: RGB) => `(${p.join(", ")})`;
const isRgb = (p: RGB, c: RGB, tol: number) => p.every((v, k) => Math.abs(v - c[k]) <= tol);
const pointNames = (id: BriefId, prefix: string) =>
  brief(id).spec.points.map((p) => p.name).filter((n) => n.startsWith(prefix));
const timesFrom = (id: BriefId, from = 0) => brief(id).times.filter((t) => t >= from - 1e-9);

/** Every listed check, reporting the first failure or a summary. */
function all(checks: [boolean, string][], summary: string): Outcome {
  const bad = checks.find(([pass]) => !pass);
  return bad ? ok(false, bad[1]) : ok(true, summary);
}

/** Groups sorted values; a value joins a group when within `gap` of its last member. */
function cluster(values: number[], gap: number): number[][] {
  const groups: number[][] = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    const g = groups[groups.length - 1];
    if (g && v - g[g.length - 1] <= gap) g.push(v);
    else groups.push([v]);
  }
  return groups;
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------------------------------------------------------------- shared clauses

const valid: Clause = {
  name: "valid",
  check: (f) => ok(f.valid, f.valid ? "loads and renders" : `invalid: ${String(f.error).split("\n")[0]}`),
};

function lengthClause(id: BriefId): Clause {
  const L = brief(id).length;
  return {
    name: "length",
    check: (f) => {
      if (f.fr === null || f.ip === null || f.op === null || f.fr <= 0) {
        return ok(false, `fr ${f.fr}, ip ${f.ip}, op ${f.op}: not a length`);
      }
      const frames = f.op - f.ip;
      return ok(
        Math.abs(frames - L * f.fr) <= 1,
        `${f2(frames)} frames at ${f2(f.fr)} fps (${f2(frames / f.fr)} s), expected ${L} s within one frame`,
      );
    },
  };
}

const background: Clause = {
  name: "background",
  // Reads the corners as lottie-web drew them, before compositing: the
  // composited corners of a file with no background are #101820 too.
  check: (f) => {
    const bg = BACKGROUND as RGB;
    const raw = frame(f, 0).cornersRaw;
    if (!raw) throw new Missing("no raw corners at 0.000 s");
    for (const n of ["bg_tl", "bg_tr", "bg_bl", "bg_br"]) {
      const p = raw[n];
      if (!p) throw new Missing(`no raw corner ${n} at 0.000 s`);
      if (p[3] !== 255 || !isRgb([p[0], p[1], p[2]], bg, BG_TOL)) {
        return ok(false, `${n} is RGBA (${p.join(", ")}) at 0 s before compositing, expected ${rgbStr(bg)} within ${BG_TOL} at alpha 255`);
      }
    }
    return ok(true, `corners opaque and within ${BG_TOL} of ${rgbStr(bg)}`);
  },
};

// ---------------------------------------------------------------- core briefs

const C1: Clause[] = [
  {
    name: "start-invisible",
    check: (f) => {
      const a = ink(f, 0, "white"), end = ink(f, 1.9, "white");
      return ok(a <= INVISIBLE * end, `white ink ${f2(a)} at 0 s, expected <= ${f2(INVISIBLE * end)} (5% of ${f2(end)} at 1.9 s)`);
    },
  },
  {
    name: "mid-fade",
    check: (f) => {
      const end = ink(f, 1.9, "white");
      const r = end > 0 ? ink(f, 0.75, "white") / end : NaN;
      return ok(r >= MID[0] && r <= MID[1], `white ink at 0.75 s is ${f2(r)} of 1.9 s, expected ${MID[0]} to ${MID[1]}`);
    },
  },
  {
    name: "visible",
    // Fully visible, not only at its final level: the ink at 1.9 s against the
    // area the title covers there. Antialiased edges add ink outside the
    // components, so a fully opaque title sits at or above 1.
    check: (f) => {
      const c = colour(f, 1.9, "white");
      const area = c.components.reduce((a, k) => a + k.area, 0);
      if (area === 0) return ok(false, "no white components at 1.9 s");
      const r = c.ink / area;
      return ok(r >= 0.85, `white ink ${f2(c.ink)} over component area ${area} at 1.9 s is ${f2(r)}, expected >= 0.85`);
    },
  },
  {
    name: "end-centred",
    check: (f) => {
      const b = colour(f, 1.9, "white").box;
      if (!b) return ok(false, "no white at 1.9 s");
      return ok(
        near(bcx(b), CENTRE.x, 10) && near(bcy(b), CENTRE.y, 10),
        `white box centre (${f2(bcx(b))}, ${f2(bcy(b))}) at 1.9 s, expected (400, 300) within 10`,
      );
    },
  },
  {
    name: "end-size",
    check: (f) => {
      const b = colour(f, 1.9, "white").box;
      if (!b) return ok(false, "no white at 1.9 s");
      return ok(h(b) >= 50 && h(b) <= 110, `white box ${f2(h(b))} px tall at 1.9 s, expected 50 to 110`);
    },
  },
  {
    name: "monotonic",
    check: (f) => {
      // 1% of the final ink allows rendering noise between held frames.
      const eps = 0.01 * ink(f, 1.9, "white");
      const ts = [0, 0.375, 0.75, 1.125, 1.5];
      const v = ts.map((t) => ink(f, t, "white"));
      const i = v.findIndex((x, k) => k > 0 && x < v[k - 1] - eps);
      return ok(
        i === -1,
        i === -1
          ? `white ink ${v.map(f2).join(", ")} non-decreasing`
          : `white ink falls from ${f2(v[i - 1])} at ${ts[i - 1]} s to ${f2(v[i])} at ${ts[i]} s`,
      );
    },
  },
];

const C2: Clause[] = [
  {
    name: "start-hidden",
    // At most a 3 px sliver of the 100 px tall square: the position tolerance.
    check: (f) => {
      const a = ink(f, 0, "red");
      return ok(a <= 300, `red ink ${f2(a)} at 0 s, expected <= 300 (3 px of the square)`);
    },
  },
  {
    name: "end",
    check: (f) => {
      const cs = comps(f, 1.2, "red");
      if (cs.length !== 1) return ok(false, `${cs.length} red components at 1.2 s, expected 1`);
      const c = cs[0];
      return all(
        [
          [near(w(c.box), 100) && near(h(c.box), 100), `red box ${boxStr(c.box)} at 1.2 s, expected 100 x 100`],
          [near(c.cx, 400) && near(c.cy, 300), `red centre ${at(c)} at 1.2 s, expected (400, 300)`],
        ],
        `one red ${boxStr(c.box)} at 1.2 s`,
      );
    },
  },
  {
    name: "decelerating",
    check: (f) => {
      const ts = [0.25, 0.5, 0.75, 1.0];
      const edges: number[] = [];
      for (const t of ts) {
        const c = largest(f, t, "red");
        if (!c) return ok(false, `no red at ${t} s`);
        edges.push(c.box.maxX);
      }
      // Accepts ease-out and ease-in-out, rejects linear and ease-in: the
      // last quarter-second moves at most 0.8 of the fastest earlier one.
      const inc = edges.slice(1).map((e, i) => e - edges[i]);
      const rising = inc.every((d) => d > 0);
      const fastest = Math.max(inc[0], inc[1]);
      const slowing = inc[2] <= 0.8 * fastest;
      return ok(
        rising && slowing,
        `right edge ${edges.join(", ")} at ${ts.join(", ")} s; increments ${inc.join(", ")}, expected all positive and the last <= ${f2(0.8 * fastest)} (0.8 of the largest earlier one)`,
      );
    },
  },
  {
    name: "centre-line",
    check: (f) => {
      for (const t of timesFrom("C2")) {
        const c = largest(f, t, "red");
        if (c && !near(c.cy, 300)) return ok(false, `red centre y ${f2(c.cy)} at ${t} s, expected 300`);
      }
      return ok(true, "red centre y 300 wherever red exists");
    },
  },
];

const C3: Clause[] = [
  {
    name: "radius",
    check: (f) => {
      const want: [number, number][] = [[0, 50], [1, 70], [2, 50], [3, 70]];
      const got: string[] = [];
      for (const [t, r] of want) {
        const c = largest(f, t, "cyan");
        if (!c) return ok(false, `no cyan at ${t} s`);
        got.push(f2(radiusOf(c)));
        if (!near(radiusOf(c), r, 2)) return ok(false, `radius ${f2(radiusOf(c))} at ${t} s, expected ${r} within 2`);
      }
      return ok(true, `radius ${got.join(", ")} at 0, 1, 2, 3 s`);
    },
  },
  {
    name: "between",
    check: (f) => {
      for (const t of [0.5, 1.5]) {
        const c = largest(f, t, "cyan");
        if (!c) return ok(false, `no cyan at ${t} s`);
        const r = radiusOf(c);
        if (!(r > 50 && r < 70)) return ok(false, `radius ${f2(r)} at ${t} s, expected strictly between 50 and 70`);
      }
      return ok(true, "radius strictly between 50 and 70 at 0.5 and 1.5 s");
    },
  },
  {
    name: "centred",
    check: (f) => {
      for (const t of timesFrom("C3")) {
        const c = largest(f, t, "cyan");
        if (!c) return ok(false, `no cyan at ${t} s`);
        if (!near(c.cx, 400) || !near(c.cy, 300)) return ok(false, `cyan centre ${at(c)} at ${t} s, expected (400, 300)`);
      }
      return ok(true, "cyan centred at every sample");
    },
  },
];

const C4: Clause[] = [
  {
    name: "one-bar",
    check: (f) => {
      for (const t of timesFrom("C4")) {
        const n = comps(f, t, "yellow").length;
        if (n !== 1) return ok(false, `${n} yellow components at ${t} s, expected 1`);
      }
      return ok(true, "one yellow component at every sample");
    },
  },
  {
    name: "start-horizontal",
    check: (f) => {
      const c = largest(f, 0, "yellow");
      if (!c) return ok(false, "no yellow at 0 s");
      return ok(angleDiff(c.orientation, 0) <= ANGLE_TOL, `orientation ${f2(c.orientation)} at 0 s, expected 0`);
    },
  },
  {
    name: "turn-rate",
    // Clockwise is positive (y down); 0.25 s of a 3 s turn is +30 degrees.
    check: (f) => {
      const ts = timesFrom("C4");
      let worst = 0;
      for (let i = 1; i < ts.length; i++) {
        const a = largest(f, ts[i - 1], "yellow"), b = largest(f, ts[i], "yellow");
        if (!a || !b) return ok(false, `no yellow at ${a ? ts[i] : ts[i - 1]} s`);
        const d = angleDiff(b.orientation, a.orientation + 30);
        worst = Math.max(worst, d);
        if (d > ANGLE_TOL) {
          return ok(false, `orientation ${f2(a.orientation)} at ${ts[i - 1]} s to ${f2(b.orientation)} at ${ts[i]} s, expected +30 (mod 180) within 3`);
        }
      }
      return ok(true, `every step +30 within ${f2(worst)} degrees`);
    },
  },
  {
    name: "centred",
    check: (f) => {
      for (const t of timesFrom("C4")) {
        const c = largest(f, t, "yellow");
        if (!c) return ok(false, `no yellow at ${t} s`);
        if (!near(c.cx, 400) || !near(c.cy, 300)) return ok(false, `yellow centre ${at(c)} at ${t} s, expected (400, 300)`);
      }
      return ok(true, "yellow centred at every sample");
    },
  },
];

const regionCheck = (f: FileReport, t: number, name: string, test: "visible" | "invisible" | [number, number]) => {
  const v = region(f, t, name);
  const pass = test === "visible" ? v >= VISIBLE : test === "invisible" ? v <= INVISIBLE : v >= test[0] && v <= test[1];
  const want = test === "visible" ? `>= ${VISIBLE}` : test === "invisible" ? `<= ${INVISIBLE}` : `${test[0]} to ${test[1]}`;
  return [pass, `${name} region ${f2(v)} at ${t} s, expected ${want}`] as [boolean, string];
};

const C5: Clause[] = [
  {
    name: "start",
    check: (f) => all([regionCheck(f, 0, "orange", "visible"), regionCheck(f, 0, "blue", "invisible")], "orange visible, blue invisible at 0 s"),
  },
  {
    name: "mid",
    check: (f) =>
      all([regionCheck(f, 1, "orange", MID), regionCheck(f, 1, "blue", MID)], "both partly visible at 1 s"),
  },
  {
    name: "end",
    check: (f) => all([regionCheck(f, 2.2, "orange", "invisible"), regionCheck(f, 2.2, "blue", "visible")], "orange invisible, blue visible at 2.2 s"),
  },
];

/** The 4 x 4 lattice along one axis: four groups of four, 100 apart. */
function lattice(values: number[], axis: string): [boolean, string] {
  const groups = cluster(values, 10);
  if (groups.length !== 4 || groups.some((g) => g.length !== 4)) {
    return [false, `${axis} centres fall in ${groups.length} groups of ${groups.map((g) => g.length).join(", ")}, expected 4 of 4`];
  }
  const means = groups.map(mean);
  for (let i = 0; i < 4; i++) {
    const spread = Math.max(...groups[i].map((v) => Math.abs(v - means[i])));
    if (spread > TOL) return [false, `${axis} group ${i + 1} spreads ${f2(spread)} px, expected within ${TOL}`];
    if (i > 0 && !near(means[i] - means[i - 1], 100)) {
      return [false, `${axis} spacing ${f2(means[i] - means[i - 1])} between groups ${i} and ${i + 1}, expected 100`];
    }
  }
  return [true, `${axis} groups at ${means.map(f2).join(", ")}`];
}

const C6: Clause[] = [
  {
    name: "count",
    check: (f) => {
      const n = comps(f, 0, "green").length;
      return ok(n === 16, `${n} green components, expected 16`);
    },
  },
  {
    name: "size",
    check: (f) => {
      const cs = comps(f, 0, "green");
      if (cs.length === 0) return ok(false, "no green components");
      const bad = cs.find((c) => !near(w(c.box), 40) || !near(h(c.box), 40));
      return bad ? ok(false, `green box ${boxStr(bad.box)}, expected 40 x 40`) : ok(true, "every green component 40 x 40");
    },
  },
  {
    name: "lattice",
    check: (f) => {
      const cs = comps(f, 0, "green");
      return all([lattice(cs.map((c) => c.cx), "x"), lattice(cs.map((c) => c.cy), "y")], "centres on a 100 px lattice");
    },
  },
  {
    name: "centred",
    check: (f) => {
      const cs = comps(f, 0, "green");
      if (cs.length === 0) return ok(false, "no green components");
      const x = mean(cs.map((c) => c.cx)), y = mean(cs.map((c) => c.cy));
      return ok(near(x, 400) && near(y, 300), `mean centre (${f2(x)}, ${f2(y)}), expected (400, 300)`);
    },
  },
];

const c7Squares = () => brief("C7").spec.regions.map((r) => r.name);

const C7: Clause[] = [
  {
    name: "early",
    check: (f) => {
      const sq = c7Squares();
      return all(
        [regionCheck(f, 0.6, sq[0], "visible"), ...sq.slice(3).map((n) => regionCheck(f, 0.6, n, "invisible"))],
        "square 1 visible, squares 4 to 8 invisible at 0.6 s",
      );
    },
  },
  {
    name: "order",
    check: (f) => {
      const sq = c7Squares();
      const v = sq.map((n) => region(f, 0.6, n));
      // 0.01 allows rendering noise between two equally faded squares.
      const i = v.findIndex((x, k) => k > 0 && x > v[k - 1] + 0.01);
      return ok(i === -1, `regions at 0.6 s ${v.map(f2).join(", ")}, expected non-increasing left to right`);
    },
  },
  {
    name: "end-visible",
    check: (f) => all(c7Squares().map((n) => regionCheck(f, 2.2, n, "visible")), "all eight visible at 2.2 s"),
  },
  {
    name: "end-placed",
    check: (f) => {
      const cs = [...comps(f, 2.2, "pink")].sort((a, b) => a.cx - b.cx);
      if (cs.length !== 8) return ok(false, `${cs.length} pink components at 2.2 s, expected 8`);
      return all(
        cs.map((c, k) => [near(c.cx, 120 + 80 * k) && near(c.cy, 300), `square ${k + 1} at ${at(c)}, expected (${120 + 80 * k}, 300)`]),
        "eight squares at x = 120 + 80k, y = 300",
      );
    },
  },
];

/** Clockwise from 12 o'clock about the scene centre, in [0, 360). */
const clockAngle = (c: Component) => {
  const a = (Math.atan2(c.cx - CENTRE.x, -(c.cy - CENTRE.y)) * 180) / Math.PI;
  return (a + 360) % 360;
};

const C8: Clause[] = [
  {
    name: "count",
    check: (f) => {
      const n = comps(f, 0, "orange").length;
      return ok(n === 12, `${n} orange components, expected 12`);
    },
  },
  {
    name: "radius",
    check: (f) => {
      const cs = comps(f, 0, "orange");
      if (cs.length === 0) return ok(false, "no orange components");
      const bad = cs.find((c) => !near(radiusOf(c), 12, 1.5));
      return bad ? ok(false, `dot at ${at(bad)} has radius ${f2(radiusOf(bad))}, expected 12 within 1.5`) : ok(true, "every dot radius 12 within 1.5");
    },
  },
  {
    name: "ring",
    check: (f) => {
      const cs = comps(f, 0, "orange");
      if (cs.length === 0) return ok(false, "no orange components");
      const bad = cs.find((c) => !near(Math.hypot(c.cx - 400, c.cy - 300), 200));
      return bad
        ? ok(false, `dot at ${at(bad)} is ${f2(Math.hypot(bad.cx - 400, bad.cy - 300))} from the centre, expected 200`)
        : ok(true, "every dot 200 from (400, 300)");
    },
  },
  {
    name: "angles",
    check: (f) => {
      const cs = comps(f, 0, "orange");
      if (cs.length !== 12) return ok(false, `${cs.length} dots, expected 12 at 30 degree steps`);
      const slots = new Set<number>();
      let worst = 0;
      for (const c of cs) {
        const a = clockAngle(c);
        const k = Math.round(a / 30) % 12;
        const err = Math.abs(a - Math.round(a / 30) * 30);
        worst = Math.max(worst, err);
        if (err > 1.5) return ok(false, `dot at ${at(c)} is at ${f2(a)} degrees from 12 o'clock, expected a multiple of 30 within 1.5`);
        slots.add(k);
      }
      return ok(slots.size === 12, `${slots.size} distinct 30 degree slots from 12 o'clock, worst error ${f2(worst)} degrees`);
    },
  },
];

const C9_HEIGHTS = [3, 7, 2, 9, 5, 8, 4].map((v) => v * 40);
const bars = (f: FileReport) => [...comps(f, 0, "blue")].sort((a, b) => a.box.minX - b.box.minX);
const sevenBars = (f: FileReport): Component[] | Outcome => {
  const bs = bars(f);
  return bs.length === 7 ? bs : ok(false, `${bs.length} blue bars, expected 7`);
};

const C9: Clause[] = [
  {
    name: "count",
    check: (f) => {
      const n = bars(f).length;
      return ok(n === 7, `${n} blue components, expected 7`);
    },
  },
  {
    name: "widths",
    check: (f) => {
      const bs = bars(f);
      if (bs.length === 0) return ok(false, "no blue bars");
      const bad = bs.find((b) => !near(w(b.box), 60));
      return bad ? ok(false, `bar ${boxStr(bad.box)}, expected width 60`) : ok(true, "every bar 60 wide");
    },
  },
  {
    name: "bottoms",
    check: (f) => {
      const bs = bars(f);
      if (bs.length === 0) return ok(false, "no blue bars");
      const bad = bs.find((b) => !near(b.box.maxY, 500));
      return bad ? ok(false, `bar ${boxStr(bad.box)} ends at y ${bad.box.maxY}, expected 500`) : ok(true, "every bar ends at y 500");
    },
  },
  {
    name: "heights",
    check: (f) => {
      const bs = sevenBars(f);
      if (!Array.isArray(bs)) return bs;
      const hs = bs.map((b) => h(b.box));
      return ok(hs.every((x, i) => near(x, C9_HEIGHTS[i])), `heights ${hs.join(", ")}, expected ${C9_HEIGHTS.join(", ")}`);
    },
  },
  {
    name: "gaps",
    check: (f) => {
      const bs = sevenBars(f);
      if (!Array.isArray(bs)) return bs;
      const gaps = bs.slice(1).map((b, i) => b.box.minX - bs[i].box.maxX);
      return ok(gaps.every((g) => near(g, 20)), `gaps ${gaps.join(", ")}, expected 20`);
    },
  },
  {
    name: "centred",
    check: (f) => {
      const bs = sevenBars(f);
      if (!Array.isArray(bs)) return bs;
      const s = bs[0].box.minX + bs[6].box.maxX;
      return ok(near(s, 800, 4), `leftmost minX + rightmost maxX = ${s}, expected 800 within 4`);
    },
  },
];

/** The ball's centre y at each C10 sample, or null where there is not exactly one. */
function ballYs(f: FileReport): { t: number; y: number | null }[] {
  return timesFrom("C10").map((t) => {
    const cs = comps(f, t, "red");
    return { t, y: cs.length === 1 ? cs[0].cy : null };
  });
}

/** Rebounds (rises of >= 15 px after a descent) and the apex after each, y down. */
function rebounds(ys: number[]): { count: number; apexes: number[] } {
  const apexes: number[] = [];
  let count = 0;
  let falling = true;
  let extreme = ys[0];
  for (const y of ys.slice(1)) {
    if (falling) {
      if (y > extreme) extreme = y;
      else if (extreme - y >= 15) {
        count++;
        falling = false;
        extreme = y;
      }
    } else if (y < extreme) extreme = y;
    else if (y > extreme + 1) {
      apexes.push(extreme);
      falling = true;
      extreme = y;
    }
  }
  if (!falling) apexes.push(extreme);
  return { count, apexes };
}

const C10: Clause[] = [
  {
    name: "one-ball",
    check: (f) => {
      for (const t of timesFrom("C10")) {
        const n = comps(f, t, "red").length;
        if (n !== 1) return ok(false, `${n} red components at ${t} s, expected 1`);
      }
      return ok(true, "one red component at every sample");
    },
  },
  {
    name: "vertical",
    check: (f) => {
      for (const t of timesFrom("C10")) {
        const c = largest(f, t, "red");
        if (c && !near(c.cx, 400)) return ok(false, `ball x ${f2(c.cx)} at ${t} s, expected 400`);
      }
      return ok(true, "ball x 400 wherever it exists");
    },
  },
  {
    name: "start",
    check: (f) => {
      const c = largest(f, 0, "red");
      if (!c) return ok(false, "no red at 0 s");
      return ok(near(c.cy, 100), `ball y ${f2(c.cy)} at 0 s, expected 100`);
    },
  },
  {
    name: "accelerating",
    check: (f) => {
      const ys = ballYs(f).slice(0, 7);
      if (ys.some((s) => s.y === null)) return ok(false, "no single ball in the first 0.3 s");
      const y = ys.map((s) => s.y as number);
      const inc = y.slice(1).map((v, i) => v - y[i]);
      // Non-decreasing alone accepts a fall at constant speed; the sixth
      // increment must also beat the first by 2 px.
      const i = inc.findIndex((d, k) => k > 0 && d < inc[k - 1] - 1);
      const gains = inc[5] >= inc[0] + 2;
      return ok(
        i === -1 && gains,
        `first increments ${inc.map(f2).join(", ")}, expected non-decreasing within 1 px and the sixth >= the first + 2`,
      );
    },
  },
  {
    name: "floor",
    check: (f) => {
      const ys = ballYs(f).filter((s) => s.y !== null).map((s) => s.y as number);
      if (ys.length === 0) return ok(false, "no ball");
      const max = Math.max(...ys);
      return ok(max >= 560 && max <= 573, `lowest ball y ${f2(max)}, expected 560 to 573`);
    },
  },
  {
    name: "rebounds",
    check: (f) => {
      const ys = ballYs(f);
      if (ys.some((s) => s.y === null)) return ok(false, "not one ball at every sample");
      const { count, apexes } = rebounds(ys.map((s) => s.y as number));
      const start = ys[0].y as number;
      const chain = [start, ...apexes];
      const lower = chain.slice(1).every((a, i) => a > chain[i]);
      return ok(
        count >= 2 && lower,
        `${count} rebounds, apexes at y ${chain.map(f2).join(", ")}; expected at least 2, each apex lower than the one before`,
      );
    },
  },
  {
    name: "rest",
    check: (f) => {
      for (const t of timesFrom("C10", 4.0)) {
        const c = largest(f, t, "red");
        if (!c) return ok(false, `no red at ${t} s`);
        if (!near(c.cy, 570)) return ok(false, `ball y ${f2(c.cy)} at ${t} s, expected 570`);
      }
      return ok(true, "ball y 570 at every sample from 4.0 s");
    },
  },
];

const C11_BOXES = ["purple", "green", "yellow"] as const;
const C11_START = { purple: 450, green: 250, yellow: 50 };
const C11_REST = { purple: 550, green: 450, yellow: 350 };
const C11_SIDE = 100;

const C11: Clause[] = [
  {
    name: "one-each",
    check: (f) => {
      for (const t of timesFrom("C11")) {
        for (const c of C11_BOXES) {
          const n = comps(f, t, c).length;
          if (n !== 1) return ok(false, `${n} ${c} components at ${t} s, expected 1`);
        }
      }
      return ok(true, "one component per colour at every sample");
    },
  },
  {
    name: "start",
    check: (f) => {
      const checks: [boolean, string][] = C11_BOXES.map((c) => {
        const k = largest(f, 0, c);
        return k
          ? [near(k.cx, 400) && near(k.cy, C11_START[c]), `${c} at ${at(k)} at 0 s, expected (400, ${C11_START[c]})`]
          : [false, `no ${c} at 0 s`];
      });
      return all(checks, "every box at its start at 0 s");
    },
  },
  {
    name: "rest",
    check: (f) => {
      for (const t of timesFrom("C11", 4.0)) {
        for (const c of C11_BOXES) {
          const k = largest(f, t, c);
          if (!k) return ok(false, `no ${c} at ${t} s`);
          if (!near(k.cx, 400, 5) || !near(k.cy, C11_REST[c], 5)) {
            return ok(false, `${c} at ${at(k)} at ${t} s, expected (400, ${C11_REST[c]}) within 5`);
          }
          if (!near(w(k.box), 100, 4) || !near(h(k.box), 100, 4)) {
            return ok(false, `${c} box ${boxStr(k.box)} at ${t} s, expected 100 x 100 within 4`);
          }
        }
      }
      return ok(true, "stacked purple, green, yellow from 4.0 s");
    },
  },
  {
    name: "no-overlap",
    // Pixels only show the front box where two overlap: the one behind is cut
    // to what remains visible, so the two visible boxes rarely intersect. An
    // overlap therefore also shows as a box losing visible area. Both tests
    // run: a box may not lose more than a 4 px strip along its side (from its
    // largest visible area over the run), and no two visible boxes may
    // intersect by more than 4 px on both axes.
    //
    // Area lost past the canvas edge is not an overlap. Where a box's visible
    // box touches an edge, the strip the canvas cut off is added back, taking
    // the box as the brief's 100 x 100. That also adds back anything another
    // box hides on the same axis, so a box covered while it touches an edge
    // is not caught by the area test.
    check: (f) => {
      const lost: string[] = [];
      let clippedMost = 0;
      for (const c of C11_BOXES) {
        const seen: { t: number; area: number; clipped: number }[] = [];
        for (const t of timesFrom("C11")) {
          const k = largest(f, t, c);
          if (!k) return ok(false, `${c} box missing at ${t} s`);
          const b = k.box;
          let clipped = 0;
          if (b.minY <= 0 || b.maxY >= SCENE.height) clipped += Math.max(0, C11_SIDE - h(b)) * w(b);
          if (b.minX <= 0 || b.maxX >= SCENE.width) clipped += Math.max(0, C11_SIDE - w(b)) * h(b);
          clippedMost = Math.max(clippedMost, clipped);
          seen.push({ t, area: k.area + clipped, clipped });
        }
        const full = Math.max(...seen.map((a) => a.area));
        const floor = full - 4 * Math.sqrt(full);
        const least = seen.reduce((a, b) => (b.area < a.area ? b : a));
        if (least.area < floor) {
          const edge = least.clipped > 0 ? ` (after adding back ${least.clipped} px clipped by the canvas)` : "";
          return ok(false, `${c} shows ${least.area} px at ${least.t} s${edge} of its ${full}, expected at least ${f2(floor)}: covered by another box`);
        }
        lost.push(`${c} ${full - least.area}`);
      }
      let worst = 0;
      for (const t of timesFrom("C11")) {
        const ks = C11_BOXES.map((c) => [c, largest(f, t, c)] as const);
        for (let i = 0; i < ks.length; i++) {
          for (let j = i + 1; j < ks.length; j++) {
            const [ca, a] = ks[i], [cb, b] = ks[j];
            if (!a || !b) continue;
            const ox = Math.min(a.box.maxX, b.box.maxX) - Math.max(a.box.minX, b.box.minX);
            const oy = Math.min(a.box.maxY, b.box.maxY) - Math.max(a.box.minY, b.box.minY);
            const o = Math.min(ox, oy);
            worst = Math.max(worst, o);
            if (ox > 4 && oy > 4) return ok(false, `${ca} and ${cb} overlap ${ox} x ${oy} px at ${t} s, expected at most 4 on one axis`);
          }
        }
      }
      return ok(
        true,
        `no two boxes overlap by more than 4 px on both axes (worst ${f2(worst)}); most area hidden: ${lost.join(", ")} px; most clipped by the canvas: ${clippedMost} px`,
      );
    },
  },
];

/** The full bar's area in px: visibility for C12 is measured against it. */
const C12_FULL = 160 * 60;
const c12 = (f: FileReport, t: number, angle: number | null, x: [number, number] | number): Outcome => {
  const c = largest(f, t, "purple");
  if (!c) return ok(false, `no purple at ${t} s`);
  const checks: [boolean, string][] = [];
  if (angle !== null) checks.push([angleDiff(c.orientation, angle) <= ANGLE_TOL, `orientation ${f2(c.orientation)} at ${t} s, expected ${angle}`]);
  if (typeof x === "number") checks.push([near(c.cx, x), `centre x ${f2(c.cx)} at ${t} s, expected ${x}`]);
  else checks.push([c.cx > x[0] && c.cx < x[1], `centre x ${f2(c.cx)} at ${t} s, expected strictly between ${x[0]} and ${x[1]}`]);
  return all(checks, `orientation ${f2(c.orientation)}, x ${f2(c.cx)} at ${t} s`);
};
const c12Ink = (f: FileReport, t: number, lo: number, hi: number): Outcome => {
  const r = ink(f, t, "purple") / C12_FULL;
  const want = hi === Infinity ? `>= ${lo}` : lo === 0 ? `<= ${hi}` : `${lo} to ${hi}`;
  return ok(r >= lo && r <= hi, `purple ink ${f2(r)} of the full bar at ${t} s, expected ${want}`);
};

const C12: Clause[] = [
  {
    name: "turn-half",
    // Any easing: part-way through the turn, clockwise, still at x 200.
    check: (f) => {
      const c = largest(f, 0.5, "purple");
      if (!c) return ok(false, "no purple at 0.5 s");
      return all(
        [
          [c.orientation >= 5 && c.orientation <= 85, `orientation ${f2(c.orientation)} at 0.5 s, expected clockwise 5 to 85`],
          [near(c.cx, 200), `centre x ${f2(c.cx)} at 0.5 s, expected 200`],
        ],
        `orientation ${f2(c.orientation)}, x ${f2(c.cx)} at 0.5 s`,
      );
    },
  },
  { name: "turn-done", check: (f) => c12(f, 1.0, 90, 200) },
  {
    name: "slide-mid",
    check: (f) => {
      const a = c12(f, 1.5, 90, [230, 570]);
      return a.pass ? c12Ink(f, 1.5, VISIBLE, Infinity) : a;
    },
  },
  { name: "slide-done", check: (f) => c12(f, 2.0, null, 600) },
  { name: "fade-mid", check: (f) => c12Ink(f, 2.5, MID[0], MID[1]) },
  { name: "fade-done", check: (f) => c12Ink(f, 3.2, 0, INVISIBLE) },
];

// ---------------------------------------------------------------- gap briefs

const pointIs = (f: FileReport, name: string, c: RGB, what: string): [boolean, string] => {
  const p = point(f, 0, name);
  return [isRgb(p, c, POINT_TOL), `${name} is ${rgbStr(p)}, expected ${what} ${rgbStr(c)} within ${POINT_TOL}`];
};
const isBg = (f: FileReport, name: string) => pointIs(f, name, BACKGROUND as RGB, "background");

const G1: Clause[] = [
  {
    name: "box",
    check: (f) => {
      const b = frame(f, 0).nonBgBox;
      if (!b) return ok(false, "nothing drawn");
      return ok(
        near(w(b), 400) && near(h(b), 200) && near(bcx(b), 400) && near(bcy(b), 300),
        `drawn box ${boxStr(b)}, expected 400 x 200 at (400, 300)`,
      );
    },
  },
  {
    name: "left",
    check: (f) => {
      const p = point(f, 0, "left");
      return ok(p[0] >= 200 && p[2] <= 60, `left ${rgbStr(p)}, expected R >= 200 and B <= 60`);
    },
  },
  {
    name: "middle",
    check: (f) => {
      const p = point(f, 0, "middle");
      const inRange = (v: number) => v >= 80 && v <= 175;
      return ok(inRange(p[0]) && inRange(p[2]), `middle ${rgbStr(p)}, expected R and B in 80 to 175`);
    },
  },
  {
    name: "right",
    check: (f) => {
      const p = point(f, 0, "right");
      return ok(p[2] >= 200 && p[0] <= 60, `right ${rgbStr(p)}, expected B >= 200 and R <= 60`);
    },
  },
];

const WHITE = COLOURS.white as RGB;

const G2: Clause[] = [
  {
    name: "box",
    check: (f) => {
      const b = colour(f, 0, "white").box;
      if (!b) return ok(false, "no white");
      return ok(
        near(w(b), 300) && near(h(b), 200) && near(bcx(b), 400) && near(bcy(b), 300),
        `white box ${boxStr(b)}, expected 300 x 200 at (400, 300)`,
      );
    },
  },
  {
    name: "corners",
    check: (f) => all(pointNames("G2", "corner6_").map((n) => isBg(f, n)), "6 px in from each corner is background"),
  },
  {
    name: "inner",
    check: (f) => all(pointNames("G2", "corner14_").map((n) => pointIs(f, n, WHITE, "white")), "14 px in from each corner is white"),
  },
  {
    name: "edges",
    check: (f) => all(pointNames("G2", "mid_").map((n) => pointIs(f, n, WHITE, "white")), "every edge midpoint 2 px in is white"),
  },
];

const G3_TIMES = () => timesFrom("G3");

const G3: Clause[] = [
  {
    name: "start-empty",
    // At most 3 px of the 6 px thick line: the position tolerance.
    check: (f) => {
      const a = ink(f, 0, "white");
      return ok(a <= 18, `white ink ${f2(a)} at 0 s, expected <= 18 (3 px of the line)`);
    },
  },
  {
    name: "left-end",
    check: (f) => {
      let seen = 0;
      for (const t of G3_TIMES()) {
        const b = colour(f, t, "white").box;
        if (!b) continue;
        seen++;
        if (!near(b.minX, 100, 4)) return ok(false, `left end ${b.minX} at ${t} s, expected 100 within 4`);
      }
      return ok(seen > 0, seen > 0 ? `left end at 100 at ${seen} samples` : "no white at any sample");
    },
  },
  {
    name: "progress",
    check: (f) => {
      const want: [number, number][] = [[0.5, 250], [1.0, 400], [1.5, 550]];
      for (const [t, x] of want) {
        const b = colour(f, t, "white").box;
        if (!b) return ok(false, `no white at ${t} s`);
        if (!near(b.maxX, x, 15)) return ok(false, `right end ${b.maxX} at ${t} s, expected ${x} within 15`);
      }
      return ok(true, "right end at 250, 400, 550 at 0.5, 1, 1.5 s");
    },
  },
  {
    name: "complete",
    check: (f) => {
      const b = colour(f, 2.3, "white").box;
      if (!b) return ok(false, "no white at 2.3 s");
      return ok(near(b.maxX, 700, 4) && near(h(b), 6, 2), `line ends at ${b.maxX}, ${h(b)} px thick at 2.3 s; expected 700 within 4, 6 within 2`);
    },
  },
];

const CYAN = COLOURS.cyan as RGB;

const G4: Clause[] = [
  { name: "hollow", check: (f) => all([isBg(f, "centre")], "centre is background") },
  {
    name: "ring",
    check: (f) => all(pointNames("G4", "r100_").map((n) => pointIs(f, n, CYAN, "cyan")), "radius 100 is cyan at 8 angles"),
  },
  {
    name: "clear",
    check: (f) =>
      all([...pointNames("G4", "r85_"), ...pointNames("G4", "r115_")].map((n) => isBg(f, n)), "radii 85 and 115 are background at 8 angles"),
  },
];

// ---------------------------------------------------------------- judge

const CLAUSES: Record<BriefId, Clause[]> = { C1, C2, C3, C4, C5, C6, C7, C8, C9, C10, C11, C12, G1, G2, G3, G4 };

function clausesOf(id: BriefId): Clause[] {
  return [valid, lengthClause(id), ...CLAUSES[id], background];
}

/** Every clause name a brief reports, `background` included. */
export function clauseNames(id: BriefId): string[] {
  return clausesOf(id).map((c) => c.name);
}

/**
 * Applies a brief's clauses to one file. `pass` is every clause but
 * `background`, which is reported on its own (spec section 5.3). A clause
 * whose features are missing, as for an invalid file, fails rather than throws.
 */
export function judge(id: BriefId, file: FileReport): { pass: boolean; background: boolean; results: ClauseResult[] } {
  const results = clausesOf(id).map((c): ClauseResult => {
    try {
      return { clause: c.name, ...c.check(file) };
    } catch (e) {
      if (e instanceof Missing) return { clause: c.name, pass: false, detail: e.message };
      throw e;
    }
  });
  const bg = results.find((r) => r.clause === "background")!;
  return { pass: results.every((r) => r === bg || r.pass), background: bg.pass, results };
}
