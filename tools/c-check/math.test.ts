/**
 * `runtime/c/marey_math.c` against the reference, bit for bit: `sinDeg`,
 * `cosDeg` and `detExp` (src/compiler/detMath.ts), `springOmega`,
 * `releaseEndOf` and `evaluateEasing` (src/compiler/renderer/easing.ts), and
 * JavaScript's `Math.round`, which the colour blend and `secondsToTicks` use.
 *
 * The driver reads binary doubles and writes binary doubles, and the results
 * are compared as raw 64-bit patterns, so `-0` against `+0` is a mismatch.
 * Only NaN is compared as a class: JavaScript does not preserve a NaN's
 * payload, so any NaN matches any NaN.
 *
 * Without a C compiler these tests skip with a message; `MAREY_REQUIRE_CC=1`
 * makes a missing compiler (or a missing `nm`) fail instead.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cosDeg, detExp, sinDeg } from "../../src/compiler/detMath";
import { evaluateEasing, releaseEndOf, springOmega, type ReleaseEnd } from "../../src/compiler/renderer/easing";
import {
  CORE_LIBC_SYMBOLS,
  CORE_LIBM_SYMBOLS,
  RUNTIME_C_DIR,
  compileC,
  exeName,
  findNm,
  makeBuildDir,
  removeBuildDir,
  resolveCompiler,
  runExe,
  undefinedSymbols,
} from "./cc.mjs";

const DRIVERS = fileURLToPath(new URL("./drivers", import.meta.url));
const found = resolveCompiler();
// Written straight to stderr: vitest hides console output from passing files,
// and a skip must be seen.
if (!found.cc) process.stderr.write(`[c-check] marey_math tests skipped: ${found.reason}\n`);

/**
 * The C enums' values, in `marey_math.h`'s order. A wrong row here or there
 * shows up as mismatches below, since each code selects a different curve.
 */
const EASING_CODES = ["linear", "easeIn", "easeOut", "easeInOut", "spring", "cut", "hold"] as const;
const RELEASE_CODES: ReleaseEnd[] = [null, "start", "end"];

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

function hex(x: number): string {
  return `0x${bitsOf(x).toString(16).padStart(16, "0")}`;
}

/** The double `steps` ulps away from `x` along the number line. */
function ulpStep(x: number, steps: number): number {
  if (!Number.isFinite(x)) return x;
  const b = bitsOf(x);
  const SIGN = 1n << 63n;
  const ordered = b & SIGN ? -(b & ~SIGN) : b;
  const moved = ordered + BigInt(steps);
  return fromBits(moved < 0n ? SIGN | -moved : moved);
}

/** `x` and the doubles up to `n` ulps either side of it. */
function around(x: number, n: number): number[] {
  const out: number[] = [];
  for (let s = -n; s <= n; s++) out.push(ulpStep(x, s));
  return out;
}

/** mulberry32: a small seeded PRNG, so every corpus is the same on every run. */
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

function unitOf(next: () => number): () => number {
  // 53 random bits, so the values are not all on a 2^-32 grid.
  return () => ((next() >>> 5) * 67108864 + (next() >>> 6)) / 9007199254740992;
}

// ---------------------------------------------------------------------------
// Corpora.

/** Degrees: a dense grid, multiples of 90 and their neighbours, magnitudes from subnormal to huge. */
function degreeCorpus(): number[] {
  const out: number[] = [0, -0, NaN, Infinity, -Infinity, Number.MIN_VALUE, -Number.MIN_VALUE, Number.MAX_VALUE, -Number.MAX_VALUE];
  // Every 1/64 degree over three turns either way: exact on the grid, and it
  // passes through every multiple of 15, 30, 45 and 90 and both octant folds.
  for (let i = -1080 * 64; i <= 1080 * 64; i++) out.push(i / 64);
  // Every 0.01 degree over [-720, 720], rounded as a reader would.
  for (let i = -72000; i <= 72000; i++) out.push(i / 100);
  // Multiples of 15 out to 100 turns, each with four ulps either side.
  for (let k = -2400; k <= 2400; k++) out.push(...around(k * 15, 4));
  // Multiples of 90 at large magnitudes, and the neighbours of each.
  for (let e = 10; e <= 60; e++) {
    const m = Math.floor(2 ** e / 90) * 90;
    out.push(...around(m, 3), ...around(-m, 3));
  }
  // Powers of two and ten, both signs, every exponent.
  for (let e = -1074; e <= 1023; e++) out.push(2 ** e, -(2 ** e));
  for (let k = -323; k <= 308; k++) out.push(Number(`1e${k}`), -Number(`1e${k}`));
  const next = prng(0x5d17);
  const unit = unitOf(next);
  // Uniform over a few turns, over the spring's range of angles (its
  // `wd * t * RAD_TO_DEG` reaches about 5300 degrees at bounce 0.9), and
  // log-uniform out to 1e300.
  for (let i = 0; i < 100_000; i++) out.push((unit() - 0.5) * 1440);
  for (let i = 0; i < 100_000; i++) out.push(unit() * 6000);
  for (let i = 0; i < 50_000; i++) out.push((unit() < 0.5 ? -1 : 1) * 10 ** (unit() * 300));
  // Random bit patterns: every exponent, NaN and Infinity included.
  for (let i = 0; i < 50_000; i++) out.push(fromBits((BigInt(next()) << 32n) | BigInt(next())));
  return out;
}

/** Exponents: densely over the spring's range, [-200, 0], and across the whole of [-708, 709]. */
function expCorpus(): number[] {
  const out: number[] = [0, -0, NaN, Infinity, -Infinity, Number.MIN_VALUE, -Number.MIN_VALUE];
  // The cut-offs, and the doubles either side of them.
  out.push(...around(709, 4), ...around(-708, 4), ...around(709.782712893384, 4), ...around(-745.1332191019411, 4));
  // Each half-integer multiple of ln 2, where the reduction's k changes.
  for (let k = -1022; k <= 1024; k++) out.push(...around((k + 0.5) * Math.LN2, 2), ...around(k * Math.LN2, 1));
  // Every 1/256 over the spring's range: `springOmega` calls exp at
  // -mid and -zeta * mid with mid in [1, 200], and the curve at
  // -w t and -zeta w t, which lie in [-200, 0].
  for (let i = -210 * 256; i <= 256; i++) out.push(i / 256);
  const next = prng(0xe4a);
  const unit = unitOf(next);
  for (let i = 0; i < 200_000; i++) out.push(-210 * unit());
  for (let i = 0; i < 50_000; i++) out.push(-1e-3 * unit());
  for (let i = 0; i < 100_000; i++) out.push(-708 + 1417 * unit());
  for (let i = 0; i < 20_000; i++) out.push((unit() < 0.5 ? -1 : 1) * 10 ** (unit() * 20 - 18));
  return out;
}

/** Rounding: ties of both signs, the half-ulp neighbours of 0.5, large magnitudes, and the runtime's own uses. */
function roundCorpus(): number[] {
  const out: number[] = [0, -0, NaN, Infinity, -Infinity, Number.MIN_VALUE, -Number.MIN_VALUE, Number.MAX_VALUE, -Number.MAX_VALUE];
  // Every tie from -1000.5 to 1000.5, with two ulps either side.
  for (let k = -1001; k <= 1000; k++) out.push(...around(k + 0.5, 2));
  // Around 0 and ±0.5, where -0 and the classic floor(x + 0.5) error live.
  out.push(...around(0.5, 8), ...around(-0.5, 8), ...around(0.49999999999999994, 2), ...around(-0.49999999999999994, 2));
  out.push(0.1, -0.1, 0.4, -0.4, 1.5, -1.5, 2.5, -2.5, 254.5, 255.5, -254.5);
  // Large magnitudes: around 2^51 (the last binade with halves), 2^52 (the
  // first with no fraction, where x + 0.5 itself rounds) and 2^53.
  for (const e of [50, 51, 52, 53, 54, 60, 100, 1023]) {
    out.push(...around(2 ** e, 6), ...around(-(2 ** e), 6));
  }
  for (let k = 0; k < 64; k++) out.push(2 ** 52 + k, -(2 ** 52) - k, 2 ** 51 + k + 0.5, -(2 ** 51) - k - 0.5);
  const next = prng(0x20d);
  const unit = unitOf(next);
  // The colour blend's argument: ca + (cb - ca) * e for byte channels.
  for (let i = 0; i < 100_000; i++) {
    const ca = next() & 0xff;
    const cb = next() & 0xff;
    const e = i % 10 === 0 ? Math.round(unit() * 64) / 64 : unit() * 1.4 - 0.2;
    out.push(ca + (cb - ca) * e);
  }
  // secondsToTicks's argument: seconds * 120, from milliseconds to hours.
  for (let i = 0; i < 50_000; i++) out.push((i % 4 === 0 ? Math.round(unit() * 4000) / 1000 : unit() * 10 ** (unit() * 4)) * 120);
  for (let i = 0; i < 50_000; i++) out.push((unit() - 0.5) * 10 ** (unit() * 40 - 20));
  for (let i = 0; i < 20_000; i++) out.push(fromBits((BigInt(next()) << 32n) | BigInt(next())));
  return out;
}

/**
 * 10^5 values of t: the ends and their neighbours, both sides of the
 * easeInOut branch at 0.5, out-of-range and non-finite values, and the rest
 * random over (0, 1).
 */
function tCorpus(): number[] {
  const out: number[] = [0, -0, 1, NaN, Infinity, -Infinity, -1, 2, Number.MIN_VALUE, -Number.MIN_VALUE];
  out.push(...around(0, 12), ...around(1, 12), ...around(0.5, 12));
  for (let e = -1074; e <= -1; e++) out.push(2 ** e, 1 - 2 ** e);
  const next = prng(0x7e);
  const unit = unitOf(next);
  while (out.length < 100_000) out.push(unit());
  return out;
}

/** Bounces: the plan's three, the critical edge and its neighbours, and a spread. */
const SPRING_BOUNCES = [0, 0.25, 0.9, 2 ** -54, 2 ** -53, 2 ** -52, 0.045, 0.5, 0.65, 0.899];

// ---------------------------------------------------------------------------

/** Writes `rows` (flattened doubles) to a file, runs the driver's `mode`, and reads one double per row back. */
function runMode(exe: string, dir: string, mode: string, rows: Float64Array): Float64Array {
  const input = join(dir, `${mode}.in`);
  const output = join(dir, `${mode}.out`);
  writeFileSync(input, new Uint8Array(rows.buffer, rows.byteOffset, rows.byteLength));
  runExe(exe, [mode, input, output]);
  const bytes = readFileSync(output);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float64Array(copy.buffer);
}

/** Compares `got` against `want` bit for bit; any NaN matches any NaN. */
function compareBits(label: (i: number) => string, want: Float64Array, got: Float64Array) {
  expect(got.length).toBe(want.length);
  const wantBits = new BigUint64Array(want.buffer, want.byteOffset, want.length);
  const gotBits = new BigUint64Array(got.buffer, got.byteOffset, got.length);
  let count = 0;
  const first: string[] = [];
  for (let i = 0; i < want.length; i++) {
    if (wantBits[i] === gotBits[i]) continue;
    if (Number.isNaN(want[i]) && Number.isNaN(got[i])) continue;
    count++;
    if (first.length < 10) first.push(`${label(i)}: want ${want[i]} (${hex(want[i])}), got ${got[i]} (${hex(got[i])})`);
  }
  return { mismatches: count, first };
}

const NONE = { mismatches: 0, first: [] };

describe.skipIf(!found.cc)("marey_math.c against the reference", () => {
  let dir = "";
  let exe = "";
  let object = "";
  let coreObject = "";

  beforeAll(() => {
    const cc = found.cc as string;
    dir = makeBuildDir("math");
    const lib = join(RUNTIME_C_DIR, "marey_math.c");
    exe = compileC(cc, { sources: [join(DRIVERS, "math_driver.c"), lib], output: join(dir, exeName("math_driver")) });
    object = compileC(cc, { sources: [lib], output: join(dir, "marey_math.o"), objectOnly: true });
    // The other core unit, the timeline player. Built here so the
    // symbol and header checks below cover the whole core in one place.
    coreObject = compileC(cc, {
      sources: [join(RUNTIME_C_DIR, "marey.c")],
      output: join(dir, "marey.o"),
      objectOnly: true,
    });
  }, 60_000);

  afterAll(() => {
    if (dir) removeBuildDir(dir);
  });

  /** Runs a one-argument function over `xs` in C and in TypeScript, and compares. */
  function unary(mode: string, xs: number[], reference: (x: number) => number) {
    const input = Float64Array.from(xs);
    const got = runMode(exe, dir, mode, input);
    const want = input.map(reference);
    return compareBits((i) => `${mode}(${input[i]} = ${hex(input[i])})`, want, got);
  }

  it("sinDeg, over a dense sweep of degrees", () => {
    const xs = degreeCorpus();
    expect(xs.length).toBeGreaterThan(500_000);
    expect(unary("sin", xs, sinDeg)).toEqual(NONE);
  }, 60_000);

  it("cosDeg, over a dense sweep of degrees", () => {
    expect(unary("cos", degreeCorpus(), cosDeg)).toEqual(NONE);
  }, 60_000);

  it("detExp, over the spring's range and its edges", () => {
    const xs = expCorpus();
    expect(xs.length).toBeGreaterThan(400_000);
    expect(unary("exp", xs, detExp)).toEqual(NONE);
  }, 60_000);

  it("marey_js_round is Math.round, at ties, negative ties and large magnitudes", () => {
    const xs = roundCorpus();
    // The cases the tie rule decides, stated outright as well as compared.
    const cases: Array<[number, number]> = [
      [2.5, 3], [-2.5, -2], [0.5, 1], [-0.5, -0], [-0.4, -0], [0.49999999999999994, 0],
      [-1.5, -1], [254.5, 255], [2 ** 52 + 1, 2 ** 52 + 1], [-(2 ** 52) - 1, -(2 ** 52) - 1],
      [2 ** 51 + 0.5, 2 ** 51 + 1], [-(2 ** 51) - 0.5, -(2 ** 51)],
    ];
    const got = runMode(exe, dir, "round", Float64Array.from(cases.map(([x]) => x)));
    expect(Array.from(got, hex)).toEqual(cases.map(([, r]) => hex(r)));
    expect(cases.every(([x, r]) => Object.is(Math.round(x), r))).toBe(true);
    expect(unary("round", xs, Math.round)).toEqual(NONE);
  }, 60_000);

  it("springOmega, at every bounce from 0 to 0.9 in steps of 0.001", () => {
    const bounces: number[] = [...SPRING_BOUNCES, -0, 0.9 + 2 ** -53, 1e-300, 2 ** -1074];
    for (let i = 0; i <= 900; i++) bounces.push(i / 1000);
    expect(unary("omega", bounces, springOmega)).toEqual(NONE);
  }, 60_000);

  it("releaseEndOf, for every combination of handoff, yoyo and loop", () => {
    const rows: number[] = [];
    const want: number[] = [];
    for (const handoff of [false, true]) {
      for (const yoyo of [false, true]) {
        for (const loop of [false, true]) {
          rows.push(+handoff, +yoyo, +loop);
          want.push(RELEASE_CODES.indexOf(releaseEndOf({ handoff, yoyo, loop })));
        }
      }
    }
    const got = runMode(exe, dir, "release", Float64Array.from(rows));
    expect(Array.from(got)).toEqual(want);
  });

  /** Rows of (t, bounce, easing code, release code); the reference evaluates each by name. */
  function easingRows(rows: number[]) {
    const input = Float64Array.from(rows);
    const n = input.length / 4;
    const want = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const [t, bounce, e, r] = input.subarray(4 * i, 4 * i + 4);
      const name = EASING_CODES[e] ?? "an easing the runtime does not know";
      want[i] = evaluateEasing(t, name, RELEASE_CODES[r], bounce);
    }
    const got = runMode(exe, dir, "easing", input);
    const label = (i: number) => {
      const [t, bounce, e, r] = input.subarray(4 * i, 4 * i + 4);
      return `${EASING_CODES[e] ?? `code ${e}`} release ${RELEASE_CODES[r] ?? "none"} bounce ${bounce} t ${t} (${hex(t)})`;
    };
    return { n, result: compareBits(label, want, got) };
  }

  it("every non-spring easing, at 10^5 values of t, under each release end", () => {
    const ts = tCorpus();
    expect(ts.length).toBe(100_000);
    const rows: number[] = [];
    // Code 7 is outside the enum: the reference's `default` case, linear.
    for (const e of [0, 1, 2, 3, 5, 6, 7]) {
      for (let r = 0; r < RELEASE_CODES.length; r++) {
        for (const t of ts) rows.push(t, 0.25, e, r);
      }
    }
    const { n, result } = easingRows(rows);
    expect(n).toBe(7 * 3 * 100_000);
    expect(result).toEqual(NONE);
  }, 120_000);

  it("spring, at 10^5 values of t, at bounces 0, 0.25 and 0.9 and the critical edge", () => {
    const ts = tCorpus();
    const rows: number[] = [];
    for (const bounce of [0, 0.25, 0.9]) for (const t of ts) rows.push(t, bounce, 4, 0);
    // Fewer at the other bounces, and under a release end, which a spring
    // ignores (the validator never sets one).
    for (const bounce of SPRING_BOUNCES) for (const t of ts.slice(0, 5_000)) rows.push(t, bounce, 4, 0);
    for (let r = 1; r < RELEASE_CODES.length; r++) for (const t of ts.slice(0, 5_000)) rows.push(t, 0.25, 4, r);
    const { n, result } = easingRows(rows);
    expect(n).toBe(3 * 100_000 + SPRING_BOUNCES.length * 5_000 + 2 * 5_000);
    expect(result).toEqual(NONE);
  }, 120_000);

  it("cut and hold, at their edges", () => {
    // Stated outright: `hold` is 0 even at t = 1, `cut` is 1 for any t in (0, 1).
    const rows: number[] = [];
    const want: number[] = [];
    for (const [t, cut, hold] of [
      [0, 0, 0], [Number.MIN_VALUE, 1, 0], [0.5, 1, 0], [ulpStep(1, -1), 1, 0], [1, 1, 0], [2, 1, 0], [-1, 0, 0],
    ]) {
      rows.push(t, 0.25, 5, 0, t, 0.25, 6, 0);
      want.push(cut, hold);
    }
    const got = runMode(exe, dir, "easing", Float64Array.from(rows));
    expect(Array.from(got, hex)).toEqual(want.map(hex));
  });

  it("references no external symbol outside the core's allowlist", (ctx) => {
    // findNm throws under MAREY_REQUIRE_CC=1; otherwise a missing nm marks
    // this test skipped in the report, never passed.
    const tool = findNm(found.cc as string);
    if (tool.nm === null) {
      process.stderr.write(`[c-check] core symbol check skipped: ${tool.reason}\n`);
      ctx.skip(tool.reason);
      return;
    }
    const nm = tool.nm;
    const allowed = new Set([...CORE_LIBM_SYMBOLS, ...CORE_LIBC_SYMBOLS]);
    const symbols = undefinedSymbols(nm, object);
    console.info(`[c-check] marey_math.o undefined symbols (${nm}): ${symbols.join(", ")}`);
    expect(symbols.filter((s) => !allowed.has(s))).toEqual([]);
    // It does call into libm: a check that lists nothing has checked nothing.
    expect(symbols).toContain("fmod");

    // marey.o may also call what marey_math.o defines, the other core unit,
    // and nothing from the desktop units (marey_hash.c, marey_play.c).
    const mathDefines = runExe(nm, ["-g", "--defined-only", object])
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/).pop() ?? "")
      .filter((name) => name !== "")
      .map((name) => (process.platform === "darwin" ? name.replace(/^_/, "") : name));
    expect(mathDefines).toContain("marey_evaluate_easing");
    const coreSymbols = undefinedSymbols(nm, coreObject);
    console.info(`[c-check] marey.o undefined symbols (${nm}): ${coreSymbols.join(", ")}`);
    const coreAllowed = new Set([...allowed, ...mathDefines]);
    expect(coreSymbols.filter((s) => !coreAllowed.has(s))).toEqual([]);
    expect(coreSymbols).toContain("marey_evaluate_easing");
  });

  it("includes only the core's allowed headers", () => {
    const allowed = new Set(["stddef.h", "stdint.h", "float.h", "string.h", "math.h", "marey_math.h", "marey.h"]);
    for (const file of ["marey_math.h", "marey_math.c", "marey.h", "marey.c"]) {
      const source = readFileSync(join(RUNTIME_C_DIR, file), "utf8");
      const included = [...source.matchAll(/^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm)].map((m) => m[1]);
      expect(included.length).toBeGreaterThan(0);
      expect(included.filter((h) => !allowed.has(h)), file).toEqual([]);
    }
  });

  it("refuses to compile where doubles are evaluated in x87 extended precision", (ctx) => {
    // gcc on x86 selects x87 arithmetic with -mfpmath=387, which sets
    // FLT_EVAL_METHOD to 2. Other compilers and targets have no such switch,
    // so the check runs only for gcc on x86.
    const cc = found.cc as string;
    const isGcc = /Free Software Foundation/.test(runExe(cc, ["--version"]));
    const isX86 = process.arch === "x64" || process.arch === "ia32";
    if (!isGcc || !isX86) {
      ctx.skip("needs gcc on an x86 host");
      return;
    }
    // Both core units: marey.c reaches the guard through marey.h.
    for (const file of ["marey_math.c", "marey.c"]) {
      const build = () =>
        compileC(cc, {
          sources: [join(RUNTIME_C_DIR, file)],
          output: join(dir, "x87.o"),
          objectOnly: true,
          extraFlags: ["-mfpmath=387"],
        });
      expect(build, file).toThrow("Marey's runtime needs FLT_EVAL_METHOD == 0");
    }
  });
});
