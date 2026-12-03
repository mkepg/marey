/**
 * The C header `marey export --format c` writes, read back by a C compiler:
 *
 * - every hex floating constant `hexFloat` writes compiles, and parses with
 *   `strtod`, to the very double it was written from;
 * - a header, with `marey.h`, compiles warning-free under the runtime's
 *   exact flags, and two headers share one translation unit;
 * - every value a header holds, read through the `marey.h` types, equals
 *   the IR value (or the sampled snapshot) it was written from, bit for bit.
 *
 * Without a C compiler these tests skip with a message; `MAREY_REQUIRE_CC=1`
 * makes a missing compiler fail instead.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cHeader, hexFloat } from "../../src/compiler/export/cHeader";
import {
  PHYSICS_SCENE,
  PHYSICS_SCENE_BAKED,
  TIMELINE_SCENE,
  compileFixture,
  sampleInNode,
} from "../../src/compiler/export/cHeader.fixtures";
import type { FrameSnapshot } from "../../src/compiler/renderer/frameSampler";
import type { IRAnimation, IRObjectNode, IRSceneNode } from "../../src/compiler/sceneIR";
import { compileC, exeName, makeBuildDir, removeBuildDir, resolveCompiler, runExe } from "./cc.mjs";

const DRIVERS = fileURLToPath(new URL("./drivers", import.meta.url));
const found = resolveCompiler();
// Written straight to stderr: vitest hides console output from passing files,
// and a skip must be seen.
if (!found.cc) process.stderr.write(`[c-check] C header tests skipped: ${found.reason}\n`);

const scratch = new DataView(new ArrayBuffer(8));

function bitsOf(x: number): bigint {
  scratch.setFloat64(0, x);
  return scratch.getBigUint64(0);
}

function fromBits(bits: bigint): number {
  scratch.setBigUint64(0, BigInt.asUintN(64, bits));
  return scratch.getFloat64(0);
}

/** mulberry32: a small seeded PRNG, so the corpus is the same on every run. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** The double `steps` ulps from `x` along the number line. */
function ulpStep(x: number, steps: number): number {
  const b = bitsOf(x);
  const SIGN = 1n << 63n;
  const ordered = b & SIGN ? -(b & ~SIGN) : b;
  const moved = ordered + BigInt(steps);
  return fromBits(moved < 0n ? SIGN | -moved : moved);
}

/**
 * Every finite double class: zeros, subnormals (the smallest, the largest,
 * and random ones), every power of two and its neighbours, the extremes,
 * decimals a scene writes, and random bit patterns over the whole range.
 */
function doubleCorpus(): number[] {
  const out: number[] = [0, -0, Number.MIN_VALUE, -Number.MIN_VALUE, Number.MAX_VALUE, -Number.MAX_VALUE];
  out.push(2 ** -1022, ulpStep(2 ** -1022, -1), ulpStep(2 ** -1022, 1), -(2 ** -1022));
  for (let e = -1074; e <= 1023; e += 1) {
    const p = 2 ** e;
    out.push(p, -p, ulpStep(p, 1), ulpStep(p, -1));
  }
  for (let i = -2000; i <= 2000; i++) out.push(i / 100, i / 3, i * 0.1);
  const next = prng(0xc4ead);
  while (out.length < 50_000) {
    const x = fromBits((BigInt(next()) << 32n) | BigInt(next()));
    if (Number.isFinite(x)) out.push(x);
    // Subnormals, which random bit patterns almost never hit.
    out.push(fromBits((BigInt(next() & 0xfffff) << 32n) | BigInt(next())));
  }
  return out;
}

let cc: string;
let dir: string;

beforeAll(() => {
  if (!found.cc) return;
  cc = found.cc;
  dir = makeBuildDir("cheader");
});

afterAll(() => {
  if (dir) removeBuildDir(dir);
});

describe.skipIf(!found.cc)("the C header", () => {
  it("numbers are written as exact hex floats", () => {
    const values = doubleCorpus();
    const literals = values.map(hexFloat);
    const header = [
      `#define VALUE_COUNT ${values.length}`,
      "static const double values[VALUE_COUNT] = {",
      ...literals.map((l) => `  ${l},`),
      "};",
      "static const char *const texts[VALUE_COUNT] = {",
      ...literals.map((l) => `  "${l}",`),
      "};",
      "static const unsigned long long expected[VALUE_COUNT] = {",
      ...values.map((x) => `  0x${bitsOf(x).toString(16).padStart(16, "0")}ULL,`),
      "};",
      "",
    ].join("\n");
    writeFileSync(join(dir, "hexfloat_values.h"), header);
    const exe = compileC(cc, {
      sources: [join(DRIVERS, "hexfloat_driver.c")],
      output: join(dir, exeName("hexfloat_driver")),
      includes: [dir],
    });
    const lines = runExe(exe).trim().split(/\r?\n/);
    // "<literal mismatches> <strtod mismatches>", after any mismatch lines.
    console.info(`[c-check] sweep hex floats: ${values.length} doubles written as literals and read back`);
    expect(lines.at(-1), lines.slice(0, -1).join("\n")).toBe("0 0");
    expect(values.length).toBeGreaterThanOrEqual(50_000);
  }, 120_000);

  it("the emitted header compiles warning-free", () => {
    const timeline = compileFixture(TIMELINE_SCENE);
    const physics = compileFixture(PHYSICS_SCENE);
    // The longest text the language allows (500 UTF-16 units), each unit
    // half of a four-byte character: 1000 bytes in one literal.
    const long = compileFixture(
      `scene {\n  size: (100, 100)\n  duration: 1\n  text t { position: (0, 0), content: "${"𝄞".repeat(250)}", fontSize: 10 }\n}\n`,
    );
    writeFileSync(join(dir, "timeline.h"), cHeader(timeline.ir, timeline.plan, "timeline"));
    writeFileSync(join(dir, "physics.h"), cHeader(physics.ir, physics.plan, "physics", sampleInNode(physics)));
    writeFileSync(join(dir, "long_text.h"), cHeader(long.ir, long.plan, "long_text"));
    // Every header in one translation unit: their names and macros must not
    // clash, and each scene is used, as a program would.
    writeFileSync(
      join(dir, "headers_tu.c"),
      [
        '#include "timeline.h"',
        '#include "physics.h"',
        '#include "long_text.h"',
        "int main(void) {",
        "  return (int)(timeline.object_count + physics.track_count + long_text.objects[0].content[0]",
        "    + TIMELINE_OBJECT_COUNT + PHYSICS_TRACK_COUNT * PHYSICS_FRAME_COUNT + LONG_TEXT_FPS) == 0;",
        "}",
        "",
      ].join("\n"),
    );
    // compileC builds with exactly C_FLAGS (-Werror among them), so any
    // warning fails here with the compiler's output.
    const exe = compileC(cc, {
      sources: [join(dir, "headers_tu.c")],
      output: join(dir, exeName("headers_tu")),
      includes: [dir],
    });
    runExe(exe);
  }, 60_000);

  it.each([
    ["a scene without physics", TIMELINE_SCENE, {}],
    ["a scene with physics", PHYSICS_SCENE, {}],
    ["a scene with physics, --set", PHYSICS_SCENE, { values: { accent: "#ff8800" } }],
    ["a scene without physics, --motion reduced", TIMELINE_SCENE, { motion: "reduced" as const }],
  ])("%s: every value the header holds equals the one it was written from", (_name, source, options) => {
    const fixture = compileFixture(source, options);
    const hasPhysics = source === PHYSICS_SCENE;
    const frames = hasPhysics ? sampleInNode(fixture) : undefined;
    const name = "dumped";
    writeFileSync(join(dir, "dumped.h"), cHeader(fixture.ir, fixture.plan, name, frames));
    writeFileSync(
      join(dir, "dump_tu.c"),
      `#include "dumped.h"\n#define SCENE ${name}\n#include "header_dump.c"\n`,
    );
    const exe = compileC(cc, {
      sources: [join(dir, "dump_tu.c")],
      output: join(dir, exeName("dump_tu")),
      includes: [dir, DRIVERS],
    });
    const got = runExe(exe).trim().split(/\r?\n/);
    const want = expectedDump(fixture.ir, fixture.plan.fps, fixture.plan.frameCount, name, hasPhysics ? PHYSICS_SCENE_BAKED : [], frames);
    expect(got).toEqual(want);
  }, 60_000);
});

// ---------------------------------------------------------------------------
// What `header_dump.c` should print, from the IR alone.

const KIND = ["circle", "rectangle", "polygon", "line", "text", "group"];
const FIT = ["contain", "cover", "fill", "none"];
const PROPERTY = ["position", "scale", "rotation", "alpha", "color"];
const EASING = ["linear", "easeIn", "easeOut", "easeInOut", "spring", "cut", "hold"];

const d = (x: number): string => ` d:${bitsOf(x).toString(16).padStart(16, "0")}`;
const n = (v: number): string => ` i:${v}`;
const s = (text: string | null): string => (text === null ? " s:null" : ` s:${Buffer.from(text, "utf8").toString("hex")}`);
const colorOf = (hex: string): number => Number.parseInt(hex.slice(1), 16);

function valueDump(v: IRAnimation["to"] | null): string {
  if (v === null) return n(0) + d(0) + d(0) + n(0);
  if (typeof v === "number") return n(1) + d(v) + d(0) + n(0);
  if (typeof v === "string") return n(3) + d(0) + d(0) + n(colorOf(v));
  return n(2) + d(v.x) + d(v.y) + n(0);
}

function animationDump(a: IRAnimation): string {
  return (
    n(PROPERTY.indexOf(a.property)) + n(EASING.indexOf(a.easing)) +
    n(Number(a.loop)) + n(Number(a.yoyo)) + n(Number(a.handoff)) +
    valueDump(a.to) + valueDump(a.from) + d(a.duration) + d(a.delay) + d(a.bounce)
  );
}

function expectedDump(
  ir: IRSceneNode,
  fps: number,
  frameCount: number,
  name: string,
  baked: readonly string[],
  frames: ReadonlyArray<FrameSnapshot> | undefined,
): string[] {
  const order: IRObjectNode[] = [];
  const walk = (node: IRObjectNode): void => {
    order.push(node);
    node.children.forEach(walk);
  };
  ir.children.forEach(walk);

  const lines: string[] = [];
  const objectLines: string[] = [];
  let animations = 0;
  let steps = 0;
  let points = 0;
  const parentOf = new Map<IRObjectNode, number>();
  order.forEach((node, i) => node.children.forEach((c) => parentOf.set(c, i)));
  const sizeOf = (node: IRObjectNode): number => 1 + node.children.reduce((sum, c) => sum + sizeOf(c), 0);

  order.forEach((node, i) => {
    const p = node.props;
    const group = p.kind === "group";
    const track = baked.indexOf(node.id);
    const sequence = track < 0 ? p.sequences[0] : undefined;
    objectLines.push(
      `object ${i}` + s(node.id) + n(KIND.indexOf(p.kind)) + n(parentOf.get(node) ?? -1) + n(i + sizeOf(node)) +
        d(group ? p.transform.position.x : p.position.x) + d(group ? p.transform.position.y : p.position.y) +
        d(group ? p.transform.rotation : p.rotation) +
        d(group ? p.transform.scale.x : p.scale.x) + d(group ? p.transform.scale.y : p.scale.y) +
        d(p.alpha) + d(group ? 0 : p.origin.x) + d(group ? 0 : p.origin.y) +
        n(group ? -1 : colorOf(p.color)) + d(p.layer) +
        d(p.kind === "circle" ? p.radius : 0) +
        d(p.kind === "rectangle" ? p.width : 0) + d(p.kind === "rectangle" ? p.height : 0) +
        d(p.kind === "line" ? p.thickness : 0) +
        s(p.kind === "text" ? p.content : null) + d(p.kind === "text" ? p.fontSize : 0) +
        n(sequence ? 1 : 0) + n(track),
    );
    if (p.kind === "polygon" || p.kind === "line") {
      for (const pt of p.points) objectLines.push("point" + d(pt.x) + d(pt.y));
      points += p.points.length;
    }
    if (track >= 0) {
      for (const frame of frames!) {
        const o = frame.objects.find((x) => x.id === node.id)!;
        objectLines.push(
          "frame" + d(o.x) + d(o.y) + d(o.rotation) + d(o.scaleX) + d(o.scaleY) + d(o.alpha) +
            n(Number(o.visible)) + n(o.color ?? -1),
        );
      }
      return;
    }
    for (const a of p.animations) objectLines.push("animation" + animationDump(a));
    animations += p.animations.length;
    for (const step of sequence?.steps ?? []) {
      const parallel = "type" in step && step.type === "parallel";
      const subs = parallel ? step.steps : [step];
      objectLines.push("step" + n(Number(parallel)));
      for (const sub of subs) objectLines.push("step-animation" + animationDump(sub as IRAnimation));
      animations += subs.length;
      steps++;
    }
  });

  lines.push(
    "scene" + s(name) + d(ir.width) + d(ir.height) + n(colorOf(ir.background)) + n(FIT.indexOf(ir.fit)) +
      n(ir.duration === null ? 0 : 1) + d(ir.duration ?? 0) + n(fps) + n(frameCount),
  );
  lines.push("counts" + n(order.length) + n(animations) + n(steps) + n(points) + n(baked.length));
  return [...lines, ...objectLines];
}
