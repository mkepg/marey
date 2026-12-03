/**
 * `runtime/c/marey_hash.c` against the reference: number formatting against
 * `String(x)`, and the frames hash against `hashFrames`.
 *
 * Both run the C through small drivers in `drivers/`, built with the
 * runtime's exact flags. Without a C compiler these tests skip with a
 * message; `MAREY_REQUIRE_CC=1` makes a missing compiler fail instead.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashFrames } from "../../src/compiler/export/frameHash";
// frameHash.ts's types reach the renderer, whose Container fields are declared
// in builder.ts; the app project includes that file and this one must too.
import type {} from "../../src/compiler/renderer/builder";
import { RUNTIME_C_DIR, compileC, exeName, makeBuildDir, removeBuildDir, resolveCompiler, runExe } from "./cc.mjs";

type Frames = Parameters<typeof hashFrames>[0];
type Frame = Frames[number];
type ObjectState = Frame["objects"][number];

const DRIVERS = fileURLToPath(new URL("./drivers", import.meta.url));
const found = resolveCompiler();
// Written straight to stderr: vitest hides console output from passing files,
// and a skip must be seen.
if (!found.cc) process.stderr.write(`[c-check] marey_hash tests skipped: ${found.reason}\n`);

// ---------------------------------------------------------------------------
// Doubles, exactly, by bit pattern.

const scratch = new DataView(new ArrayBuffer(8));

function bitsOf(x: number): bigint {
  scratch.setFloat64(0, x, true);
  return scratch.getBigUint64(0, true);
}

function fromBits(bits: bigint): number {
  scratch.setBigUint64(0, BigInt.asUintN(64, bits), true);
  return scratch.getFloat64(0, true);
}

/** The double `steps` ulps away from `x` (towards +Infinity when positive). */
function ulpStep(x: number, steps: number): number {
  if (!Number.isFinite(x)) return x;
  // Order the bit patterns as a number line: negatives below +0.
  const b = bitsOf(x);
  const SIGN = 1n << 63n;
  const ordered = b & SIGN ? -(b & ~SIGN) : b;
  const moved = ordered + BigInt(steps);
  const out = moved < 0n ? SIGN | -moved : moved;
  return fromBits(out);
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

/**
 * At least 10^6 doubles: every edge the formatter has (integers to 2^53,
 * subnormals, both sides of 1e21 and 1e-7, -0), one and two ulps either side
 * of each, and seeded random values of several shapes.
 */
function formattingCorpus(): Float64Array {
  const out: number[] = [];
  const next = prng(0x10d);
  const unit = () => next() / 2 ** 32;
  const pick = (n: number) => Math.floor(unit() * n);

  // Edges, each with one and two ulps either side, in both signs.
  const edges: number[] = [
    0, Number.MIN_VALUE, Number.MAX_VALUE, Number.EPSILON,
    2 ** -1022, 2 ** -1022 - 2 ** -1074, // smallest normal, largest subnormal
    2 ** 53, 2 ** 53 - 1, Number.MAX_SAFE_INTEGER,
    1e21, 1e-7, 1e-6, 1e20, 1e22, 999999999999999900000,
    0.1, 0.2, 0.3, 0.1 + 0.2, 1 / 3, 2 / 3, 5e-324, 1.7976931348623157e308,
    123456789012345680000, 1.2345678901234567e-7, 0.000001234,
  ];
  for (let e = -1074; e <= 1023; e++) edges.push(2 ** e);
  for (let k = -323; k <= 308; k++) edges.push(Number(`1e${k}`));
  for (let k = -323; k <= 308; k++) edges.push(Number(`9.999999999999999e${k}`));
  for (const x of edges) {
    for (const s of [-2, -1, 0, 1, 2]) {
      const y = ulpStep(x, s);
      out.push(y, -y);
    }
  }
  out.push(NaN, Infinity, -Infinity, -0);

  // Every ulp out to 1000 either side of the two exponent thresholds.
  for (const x of [1e21, 1e-7]) {
    for (let s = -1000; s <= 1000; s++) out.push(ulpStep(x, s));
  }

  // Integers: all of 0..65535, then random ones up to 2^53, uniform and by bit length.
  for (let i = 0; i <= 65535; i++) out.push(i);
  for (let i = 0; i < 100_000; i++) out.push(Math.floor(unit() * 2 ** 53) + (unit() < 0.5 ? 0 : 1));
  for (let i = 0; i < 100_000; i++) {
    const bits = 1 + pick(53);
    const v = Math.floor(unit() * 2 ** bits);
    out.push(unit() < 0.5 ? v : -v);
  }

  // Subnormals: random mantissas, uniform and by leading-bit position.
  for (let i = 0; i < 100_000; i++) {
    const hi = next() & 0xfffff;
    const lo = next();
    const mant = (BigInt(hi) << 32n) | BigInt(lo);
    out.push(fromBits(mant));
  }
  for (let i = 0; i < 50_000; i++) {
    const width = 1 + pick(52);
    const mant = BigInt(Math.floor(unit() * 2 ** Math.min(width, 32))) << BigInt(Math.max(0, width - 32));
    out.push(-fromBits(mant | 1n));
  }

  // Random bit patterns: every exponent, both signs, NaN and Infinity included.
  for (let i = 0; i < 250_000; i++) {
    out.push(fromBits((BigInt(next()) << 32n) | BigInt(next())));
  }

  // Short decimals, parsed: the values where the shortest digits are fewest
  // and more than one candidate of that length can round-trip.
  for (let i = 0; i < 200_000; i++) {
    const digits = 1 + pick(17);
    let m = String(1 + pick(9));
    for (let d = 1; d < digits; d++) m += String(pick(10));
    out.push(Number(`${unit() < 0.5 ? "-" : ""}${m}e${pick(650) - 340}`));
  }

  // Both sides of the thresholds, spread across the decades around them.
  for (let i = 0; i < 50_000; i++) out.push(10 ** (20 + 2 * unit()));
  for (let i = 0; i < 50_000; i++) out.push(10 ** (-8 + 2 * unit()));

  // Values shaped like animation state: positions, angles, scales and alphas.
  for (let i = 0; i < 100_000; i++) {
    const t = unit();
    const shape = i % 4;
    out.push(
      shape === 0 ? (unit() - 0.5) * 2000 :
      shape === 1 ? t * 2 * Math.PI :
      shape === 2 ? t * t * (3 - 2 * t) :
      1 - Math.pow(1 - t, 3) * (unit() - 0.5),
    );
  }

  return Float64Array.from(out);
}

// ---------------------------------------------------------------------------
// Frames, serialised for the hash driver.

class Writer {
  private bytes: number[] = [];
  private readonly dv = new DataView(new ArrayBuffer(8));
  u32(v: number): void {
    this.dv.setUint32(0, v >>> 0, true);
    for (let i = 0; i < 4; i++) this.bytes.push(this.dv.getUint8(i));
  }
  f64(v: number): void {
    this.dv.setFloat64(0, v, true);
    for (let i = 0; i < 8; i++) this.bytes.push(this.dv.getUint8(i));
  }
  raw(b: Uint8Array): void {
    for (const x of b) this.bytes.push(x);
  }
  done(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

function encodeCases(cases: ReadonlyArray<Frames>): Uint8Array {
  const w = new Writer();
  const utf8 = new TextEncoder();
  w.u32(cases.length);
  for (const frames of cases) {
    w.u32(frames.length);
    for (const f of frames) {
      w.f64(f.index);
      w.f64(f.tick);
      w.u32(f.objects.length);
      for (const o of f.objects) {
        const id = utf8.encode(o.id);
        w.u32(id.length);
        w.raw(id);
        w.f64(o.x);
        w.f64(o.y);
        w.f64(o.rotation);
        w.f64(o.scaleX);
        w.f64(o.scaleY);
        w.f64(o.alpha);
        w.u32(o.visible ? 1 : 0);
        w.u32(o.color === null ? 0xffffffff : o.color);
      }
    }
  }
  return w.done();
}

function obj(id: string, v: Partial<ObjectState> = {}): ObjectState {
  // Key order matters: it is ObjectSnapshot's, which JSON.stringify follows.
  return {
    id,
    x: v.x ?? 0,
    y: v.y ?? 0,
    rotation: v.rotation ?? 0,
    scaleX: v.scaleX ?? 1,
    scaleY: v.scaleY ?? 1,
    alpha: v.alpha ?? 1,
    visible: v.visible ?? true,
    color: v.color === undefined ? 0xff8800 : v.color,
  };
}

function frameCases(): Frames[] {
  const cases: Frames[] = [];
  cases.push([]);
  cases.push([{ index: 0, tick: 0, objects: [] }]);
  // The plan's case: a group's null colour, a culled object, negative values.
  cases.push([
    {
      index: 0, tick: 0, objects: [
        obj("scene.group", { color: null, x: -12.5, y: -0.1 }),
        obj("scene.group.dot_0", { visible: false, rotation: -Math.PI / 3, scaleX: -1, alpha: 0.35 }),
      ],
    },
    {
      index: 1, tick: 4, objects: [
        obj("scene.group", { color: null, x: -0, y: -1e-7 }),
        obj("scene.group.dot_0", { visible: true, rotation: -0, scaleX: -1e21, color: 0 }),
      ],
    },
  ]);
  // Ids that need JSON escapes, and ones that must pass through unescaped.
  cases.push([
    {
      index: 0, tick: 0, objects: [
        "quote\"back\\slash/solidus",
        "\b\f\n\r\t",
        "\u0001\u001f\u007f",
        "é€  ",
        "😀 astral",
        "",
      ].map((id) => obj(id)),
    },
  ]);
  // Numbers JSON writes specially: non-finite as null, and the thresholds.
  cases.push([
    {
      index: 2, tick: 8, objects: [
        obj("scene.n", { x: NaN, y: Infinity, rotation: -Infinity, scaleX: 1e21, scaleY: 1e-7, alpha: 5e-324 }),
        obj("scene.m", { x: Number.MAX_VALUE, y: 0.1 + 0.2, rotation: 999999999999999900000, scaleX: 1e-6, color: 0xffffff }),
      ],
    },
  ]);
  // Many frames of varied values, the shape an export produces.
  const next = prng(0xf4a3e);
  const unit = () => next() / 2 ** 32;
  const many: Frame[] = [];
  for (let f = 0; f < 120; f++) {
    const objects: ObjectState[] = [];
    for (let i = 0; i < 12; i++) {
      objects.push(obj(`scene.layer.dot_${i}`, {
        x: (unit() - 0.5) * 1600,
        y: Math.sin(f / 7 + i) * 300,
        rotation: unit() * 4 * Math.PI - 2 * Math.PI,
        scaleX: 1 + unit(),
        scaleY: unit() < 0.1 ? 0 : 1 / (1 + unit()),
        alpha: Math.round(unit() * 100) / 100,
        visible: unit() > 0.05,
        color: i === 0 ? null : Math.floor(unit() * 0x1000000),
      }));
    }
    many.push({ index: f, tick: f * 4, objects });
  }
  cases.push(many);
  return cases;
}

// ---------------------------------------------------------------------------

describe.skipIf(!found.cc)("marey_hash.c against the reference", () => {
  let dir = "";
  let fmtExe = "";
  let hashExe = "";

  beforeAll(() => {
    const cc = found.cc as string;
    dir = makeBuildDir("hash");
    const lib = join(RUNTIME_C_DIR, "marey_hash.c");
    fmtExe = compileC(cc, { sources: [join(DRIVERS, "fmt_driver.c"), lib], output: join(dir, exeName("fmt_driver")) });
    hashExe = compileC(cc, { sources: [join(DRIVERS, "hash_driver.c"), lib], output: join(dir, exeName("hash_driver")) });
  }, 60_000);

  afterAll(() => {
    if (dir) removeBuildDir(dir);
  });

  it("formats every double as JavaScript does", () => {
    const xs = formattingCorpus();
    expect(xs.length).toBeGreaterThanOrEqual(1_000_000);
    const input = join(dir, "doubles.bin");
    const output = join(dir, "doubles.txt");
    writeFileSync(input, new Uint8Array(xs.buffer));
    const started = performance.now();
    runExe(fmtExe, [input, output]);
    const elapsed = performance.now() - started;
    const lines = readFileSync(output, "latin1").split("\n");
    expect(lines.pop()).toBe("");
    expect(lines.length).toBe(xs.length);
    const mismatches: string[] = [];
    let count = 0;
    for (let i = 0; i < xs.length; i++) {
      const want = String(xs[i]);
      if (lines[i] !== want) {
        count++;
        if (mismatches.length < 12) {
          mismatches.push(`0x${bitsOf(xs[i]).toString(16).padStart(16, "0")}: want ${want}, got ${lines[i]}`);
        }
      }
    }
    console.info(`[c-check] formatted ${xs.length} doubles in C in ${elapsed.toFixed(0)} ms`);
    expect({ mismatches: count, first: mismatches }).toEqual({ mismatches: 0, first: [] });
  }, 120_000);

  it("hashes frames as hashFrames does", () => {
    const cases = frameCases();
    const input = join(dir, "frames.bin");
    const output = join(dir, "frames.txt");
    writeFileSync(input, encodeCases(cases));
    runExe(hashExe, [input, output]);
    const got = readFileSync(output, "latin1").split("\n").filter((l) => l !== "");
    console.info(`[c-check] sweep hashFrames: ${cases.length} frame lists`);
    expect(got).toEqual(cases.map((frames) => hashFrames(frames)));
  }, 60_000);
});
