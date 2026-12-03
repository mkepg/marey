/**
 * `runtime/c/marey_earcut.c` against the earcut PixiJS fills polygons with
 * (`earcut` as `pixi.js` exports it): the same triangles, index for index,
 * in the same order.
 *
 * The polygons are every polygon of every tracked scene that compiles, the
 * shapes earcut treats specially (collinear and repeated points, either
 * winding, self-crossing outlines that reach its cure and split passes), and
 * seeded random outlines, small ones on a coarse grid so that points
 * coincide and edges are collinear, and ones of more than 80 points, where
 * earcut switches to its z-order hashed ear test and the port does not.
 *
 * Without a C compiler these tests skip with a message; `MAREY_REQUIRE_CC=1`
 * makes a missing compiler fail instead.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { earcut } from "pixi.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compileSource } from "../../src/compiler/compileSource";
import { hexFloat } from "../../src/compiler/export/cHeader";
import type { IRObjectNode } from "../../src/compiler/sceneIR";
import { REPO_ROOT, RUNTIME_C_DIR, compileC, exeName, makeBuildDir, removeBuildDir, resolveCompiler } from "./cc.mjs";

const found = resolveCompiler();
if (!found.cc) process.stderr.write(`[c-check] earcut tests skipped: ${found.reason}\n`);

const DRIVER = fileURLToPath(new URL("./drivers/earcut_driver.c", import.meta.url));

let dir = "";
let exe = "";
/** The driver with the node pool cut to n nodes, so any split runs out. */
let smallPoolExe = "";

beforeAll(() => {
  if (!found.cc) return;
  dir = makeBuildDir("earcut");
  exe = compileC(found.cc, {
    sources: [DRIVER, join(RUNTIME_C_DIR, "marey_earcut.c")],
    output: join(dir, exeName("earcut_driver")),
  });
  smallPoolExe = compileC(found.cc, {
    sources: [DRIVER, join(RUNTIME_C_DIR, "marey_earcut.c")],
    output: join(dir, exeName("earcut_driver_small_pool")),
    extraFlags: ["-DMAREY_EARCUT_POOL_NODES(n)=(n)"],
  });
}, 60_000);

afterAll(() => {
  if (dir) removeBuildDir(dir);
});

/** The driver's line for each polygon (flat x, y lists): its triangles, "-" for none, "x" for refused. */
function portLines(polygons: number[][], driver = exe): string[] {
  const input = polygons.map((p) => `${p.length / 2} ${p.map(hexFloat).join(" ")}`).join("\n") + "\n";
  const r = spawnSync(driver, [], { input, encoding: "utf8", maxBuffer: 1 << 28 });
  expect(r.status, r.stderr).toBe(0);
  const lines = r.stdout.trim().split(/\r?\n/);
  expect(lines).toHaveLength(polygons.length);
  return lines;
}

/** The C port's triangles for each polygon. */
function portTriangles(polygons: number[][]): number[][] {
  return portLines(polygons).map((line) => (line === "-" ? [] : line.split(" ").map(Number)));
}

/** Compares the port with earcut over `polygons`; returns how many differ, naming the first. */
function compare(polygons: number[][]): { differing: number; first: string | null } {
  const got = portTriangles(polygons);
  let differing = 0;
  let first: string | null = null;
  polygons.forEach((p, k) => {
    const want = earcut(p);
    if (want.join(" ") !== got[k].join(" ")) {
      differing++;
      first ??= `polygon ${k} [${p.join(", ")}]: earcut ${want.join(" ")}, port ${got[k].join(" ")}`;
    }
  });
  return { differing, first };
}

/** A seeded 32-bit linear congruential generator, in [0, 1). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function trackedPolygons(): number[][] {
  const r = spawnSync("git", ["ls-files", "*.marey"], { cwd: REPO_ROOT, encoding: "utf8" });
  const out: number[][] = [];
  const visit = (n: IRObjectNode): void => {
    if (n.props.kind === "polygon") out.push(n.props.points.flatMap((p) => [p.x, p.y]));
    for (const c of n.children) visit(c);
  };
  for (const file of r.stdout.split(/\r?\n/).filter((f) => f !== "")) {
    const outcome = compileSource(readFileSync(join(REPO_ROOT, file), "utf8"));
    if (outcome.ok && outcome.ir) for (const c of outcome.ir.children) visit(c);
  }
  return out;
}

// Compiling every tracked scene takes seconds on its own, longer beside the rest of the suite.
describe.skipIf(!found.cc)("marey_earcut.c", () => {
  it("triangulates every polygon of the tracked scenes as earcut does", () => {
    const polygons = trackedPolygons();
    // A corpus that lost its polygons would pass vacuously.
    expect(polygons.length).toBeGreaterThan(200);
    console.info(`[c-check] sweep earcut: ${polygons.length} polygons of the tracked scenes`);
    expect(compare(polygons)).toEqual({ differing: 0, first: null });
  }, 120_000);

  it("matches earcut on the outlines it treats specially", () => {
    const polygons = [
      [0, 0, 10, 0, 10, 10, 0, 10], // a square
      [0, 10, 10, 10, 10, 0, 0, 0], // the other winding
      [0, 0, 5, 0, 10, 0, 10, 10, 0, 10], // a collinear point
      [0, 0, 10, 0, 10, 0, 10, 10, 0, 10], // a repeated point
      [0, 0, 10, 0, 10, 10, 0, 10, 0, 0], // closed by repeating the first point
      [0, 0, 10, 10, 10, 0, 0, 10], // a bow tie: crosses itself once
      [0, 0, 20, 0, 0, 10, 20, 10, 0, 20, 20, 20], // a zigzag that crosses itself twice
      [0, 0, 10, 0, 0, 0, 10, 0], // degenerate: no area
      [5, 0, 6.5, 3.5, 10, 4, 7, 6.5, 8, 10, 5, 8, 2, 10, 3, 6.5, 0, 4, 3.5, 3.5], // a star, concave
      [0, 0, 30, 0, 30, 30, 20, 30, 20, 10, 10, 10, 10, 30, 0, 30], // a U
    ];
    expect(compare(polygons)).toEqual({ differing: 0, first: null });
  }, 120_000);

  it("matches earcut on 20000 random outlines of 3 to 14 points, crossing or not", () => {
    const rnd = random(1);
    const polygons: number[][] = [];
    for (let k = 0; k < 20000; k++) {
      const n = 3 + Math.floor(rnd() * 12);
      // Half on a 6 x 6 grid, so that points repeat and edges are collinear.
      const grid = k % 2 === 0;
      polygons.push(Array.from({ length: 2 * n }, () => (grid ? Math.floor(rnd() * 6) : rnd() * 100 - 50)));
    }
    expect(compare(polygons)).toEqual({ differing: 0, first: null });
  }, 120_000);

  it("matches earcut above 80 points, where earcut's ear test is hashed and the port's is not", () => {
    const rnd = random(2);
    const polygons: number[][] = [];
    for (let k = 0; k < 400; k++) {
      const n = 81 + Math.floor(rnd() * 120);
      if (k % 2 === 0) {
        // A simple star-shaped outline with a random radius per point.
        polygons.push(
          Array.from({ length: n }, (_, i) => {
            const a = (2 * Math.PI * i) / n;
            const r = 20 + rnd() * 80;
            return [r * Math.cos(a), r * Math.sin(a)];
          }).flat(),
        );
      } else {
        // Random points, crossing everywhere.
        polygons.push(Array.from({ length: 2 * n }, () => rnd() * 200 - 100));
      }
    }
    expect(compare(polygons)).toEqual({ differing: 0, first: null });
  }, 120_000);

  it("refuses a polygon when its node pool runs out, instead of writing past it", () => {
    // The pool's bound (3n + 4) is proved in marey_earcut.c, so no input
    // reaches the guard in a normal build. Built with a pool of exactly n
    // nodes, every split runs out. Each such polygon must come back refused
    // ("x"), and every other one exactly as earcut gives it.
    const rnd = random(3);
    const polygons: number[][] = [];
    for (let k = 0; k < 3000; k++) {
      const n = 4 + Math.floor(rnd() * 6);
      polygons.push(Array.from({ length: 2 * n }, () => Math.floor(rnd() * 6)));
    }
    const lines = portLines(polygons, smallPoolExe);
    expect(lines.filter((l) => l === "x").length).toBeGreaterThan(0);
    lines.forEach((line, k) => {
      if (line !== "x") expect(line === "-" ? "" : line, `polygon ${k}`).toBe(earcut(polygons[k]).join(" "));
    });
  }, 120_000);
});
