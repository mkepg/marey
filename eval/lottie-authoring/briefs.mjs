// Per brief: the file stem, length, sample times and the feature spec (colours,
// regions and points) that the clauses in the design spec read. Plain data, no
// imports, so predicates and the render stage share one set of boxes.

export const SCENE = { width: 800, height: 600 };
export const BACKGROUND = [0x10, 0x18, 0x20];

const hex = (s) => [1, 3, 5].map((k) => parseInt(s.slice(k, k + 2), 16));

export const COLOURS = {
  white: hex("#FFFFFF"),
  red: hex("#E63946"),
  cyan: hex("#2EC4B6"),
  yellow: hex("#FFBE0B"),
  orange: hex("#FB8500"),
  blue: hex("#219EBC"),
  green: hex("#8AC926"),
  pink: hex("#FF006E"),
  chartBlue: hex("#3A86FF"),
  purple: hex("#8338EC"),
};

/** `n` times from `start`, `step` apart, rounded so they print cleanly. */
const every = (step, start, last) => {
  const out = [];
  for (let i = 0; start + i * step <= last + 1e-9; i++) out.push(Math.round((start + i * step) * 1e6) / 1e6);
  return out;
};
const union = (...lists) => [...new Set(lists.flat())].sort((a, b) => a - b);

/** One pixel in from each corner, for the `background` clause. The render
 *  stage also records these points' raw RGBA before compositing. */
export const BACKGROUND_POINTS = [
  { name: "bg_tl", at: [1, 1] },
  { name: "bg_tr", at: [SCENE.width - 2, 1] },
  { name: "bg_bl", at: [1, SCENE.height - 2] },
  { name: "bg_br", at: [SCENE.width - 2, SCENE.height - 2] },
];

const box = (cx, cy, w, h) => ({
  minX: cx - w / 2,
  minY: cy - h / 2,
  maxX: cx + w / 2,
  maxY: cy + h / 2,
});

function brief(id, file, length, kind, times, colours, extra = {}) {
  return {
    id,
    file,
    length,
    kind,
    times: union([0], times),
    spec: {
      background: BACKGROUND,
      colours,
      regions: extra.regions ?? [],
      points: [...BACKGROUND_POINTS, ...(extra.points ?? [])],
    },
  };
}

// C5: each square's inner 160 x 160.
const c5Regions = [
  { name: "orange", colour: "orange", box: box(250, 300, 160, 160) },
  { name: "blue", colour: "blue", box: box(550, 300, 160, 160) },
];

// C7: each square's inner 30 x 30; sq1 is leftmost.
const c7Regions = Array.from({ length: 8 }, (_, k) => ({
  name: `sq${k + 1}`,
  colour: "pink",
  box: box(120 + 80 * k, 300, 30, 30),
}));

// G2: card spans x 250..550, y 200..400. Corner points d px in along both axes
// (mirrored so left/right and top/bottom sit the same distance from the edge),
// plus the four edge midpoints 2 px in.
const g2Points = [];
for (const d of [6, 14]) {
  const xs = { l: 250 + d, r: 549 - d };
  const ys = { t: 200 + d, b: 399 - d };
  for (const [vy, y] of Object.entries(ys)) {
    for (const [vx, x] of Object.entries(xs)) g2Points.push({ name: `corner${d}_${vy}${vx}`, at: [x, y] });
  }
}
g2Points.push(
  { name: "mid_l", at: [252, 300] },
  { name: "mid_r", at: [547, 300] },
  { name: "mid_t", at: [400, 202] },
  { name: "mid_b", at: [400, 397] },
);

// G4: radius 85, 100, 115 at 8 angles (45 degrees apart from 3 o'clock,
// clockwise), plus the centre.
const g4Points = [{ name: "centre", at: [400, 300] }];
for (const r of [85, 100, 115]) {
  for (let a = 0; a < 8; a++) {
    const rad = (a * Math.PI) / 4;
    g4Points.push({
      name: `r${r}_a${a * 45}`,
      at: [Math.round(400 + r * Math.cos(rad)), Math.round(300 + r * Math.sin(rad))],
    });
  }
}

export const BRIEFS = {
  C1: brief("C1", "fade-title", 2, "core", [0, 0.375, 0.75, 1.125, 1.5, 1.9], { white: COLOURS.white }),
  C2: brief("C2", "slide-card", 1.5, "core", [0, 0.25, 0.5, 0.75, 1.0, 1.2], { red: COLOURS.red }),
  C3: brief("C3", "pulse-dot", 4, "core", [0, 0.5, 1, 1.5, 2, 3], { cyan: COLOURS.cyan }),
  C4: brief("C4", "spin-bar", 6, "core", every(0.25, 0, 5.75), { yellow: COLOURS.yellow }),
  C5: brief("C5", "cross-fade", 2.5, "core", [0, 1, 2.2], { orange: COLOURS.orange, blue: COLOURS.blue }, { regions: c5Regions }),
  C6: brief("C6", "grid-16", 1, "core", [0], { green: COLOURS.green }),
  C7: brief("C7", "stagger-in", 2.5, "core", [0.6, 2.2], { pink: COLOURS.pink }, { regions: c7Regions }),
  C8: brief("C8", "radial-dots", 1, "core", [0], { orange: COLOURS.orange }),
  C9: brief("C9", "bar-chart", 1, "core", [0], { blue: COLOURS.chartBlue }),
  C10: brief("C10", "drop-ball", 5, "core", every(0.05, 0, 4.95), { red: COLOURS.red }),
  C11: brief("C11", "collide-stack", 5, "core", every(0.05, 0, 4.95), {
    purple: COLOURS.purple,
    green: COLOURS.green,
    yellow: COLOURS.yellow,
  }),
  C12: brief("C12", "three-act", 3.5, "core", [0.5, 1.0, 1.5, 2.0, 2.5, 3.2], { purple: COLOURS.purple }),
  G1: brief("G1", "gradient-panel", 1, "gap", [0], {}, {
    points: [
      { name: "left", at: [210, 300] },
      { name: "middle", at: [400, 300] },
      { name: "right", at: [590, 300] },
    ],
  }),
  G2: brief("G2", "rounded-card", 1, "gap", [0], { white: COLOURS.white }, { points: g2Points }),
  G3: brief("G3", "draw-line", 2.5, "gap", [0, 0.5, 1.0, 1.5, 2.3], { white: COLOURS.white }),
  G4: brief("G4", "ring", 1, "gap", [0], { cyan: COLOURS.cyan }, { points: g4Points }),
};

/** Which brief a file belongs to, from its name: `<brief id>-<label>.<ext>` or
 *  `<anything>-<brief file>.<ext>` (a bare `<brief file>.<ext>` also counts).
 *  Returns the brief or null. */
export function briefForFile(fileName) {
  const stem = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  const byId = /^(C\d+|G\d+)-/.exec(stem);
  if (byId && BRIEFS[byId[1]]) return BRIEFS[byId[1]];
  for (const b of Object.values(BRIEFS)) {
    if (stem === b.file || stem.endsWith(`-${b.file}`)) return b;
  }
  return null;
}
