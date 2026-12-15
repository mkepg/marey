/**
 * The Lottie authoring clauses, validated on reference files before any
 * author runs (design spec section 5.4): every `<id>-ok` reference (and every
 * `<id>-ok-<variant>`) passes every clause, and every other reference
 * `<id>-<clause>` fails the clause its name gives. The features come from the committed report, which
 * `node eval/lottie-authoring/render.mjs` regenerates.
 *
 * When the corpus exists, every final file in it is judged and the totals,
 * the section 6 verdict, Fisher's exact p and the gap decisions are compared
 * with the committed `eval/results-lottie-authoring.json`
 * (`LOTTIE_RESULTS_WRITE=1` rewrites it). An author's failing scene never
 * fails this test; results that drift from the report do.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM without declarations, shared with the render stage
import { BRIEFS } from "./lottie-authoring/briefs.mjs";
import { angleDiff, clauseNames, judge, type BriefId } from "./lottie-authoring/predicates";
import type { FileReport, Report } from "./lottie-authoring/types";

const REF_DIR = "eval/lottie-authoring/reference";
const REPORT_DIR = "eval/report-lottie-authoring";

const CORE: BriefId[] = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10", "C11", "C12"];

const refs = readdirSync(REF_DIR)
  .filter((f) => /\.(marey|json)$/.test(f))
  .sort();

/** `C10-floor.marey` -> { brief: "C10", label: "floor" }. */
function parse(file: string): { brief: BriefId; label: string } {
  const m = /^((?:C|G)\d+)-(.+)\.(?:marey|json)$/.exec(file);
  if (!m) throw new Error(`${file}: reference names are <brief id>-<ok or clause>.<ext>`);
  return { brief: m[1] as BriefId, label: m[2] };
}

function report(file: string): FileReport {
  return JSON.parse(readFileSync(join(REPORT_DIR, `${file}.json`), "utf8")) as FileReport;
}

/** Files whose report records a size other than the source's current one: a
 *  source edited after `render.mjs` last ran. */
function staleReports(dir: string, files: string[]): string[] {
  return files
    .map((f) => ({ f, recorded: report(f).bytes, now: statSync(join(dir, f)).size }))
    .filter((x) => x.recorded !== x.now)
    .map((x) => `${x.f}: report says ${x.recorded} bytes, file has ${x.now}; rerun node eval/lottie-authoring/render.mjs`);
}

const isOk = (label: string) => label === "ok" || label.startsWith("ok-");
const okRefs = refs.filter((f) => isOk(parse(f).label));
const wrongRefs = refs.filter((f) => !isOk(parse(f).label));

describe("angleDiff", () => {
  it("angleDiff(89.5, -89.5) is 1: orientations compare modulo 180 degrees", () => {
    expect(angleDiff(89.5, -89.5)).toBeCloseTo(1, 9);
  });

  it("angleDiff(0, 179) is 1", () => {
    expect(angleDiff(0, 179)).toBeCloseTo(1, 9);
  });

  it("angleDiff(0, 90) is 90, the largest distance", () => {
    expect(angleDiff(0, 90)).toBeCloseTo(90, 9);
    expect(angleDiff(30, -30)).toBeCloseTo(60, 9);
  });
});

describe("lottie authoring references", () => {
  it("the report covers every reference file on disk", () => {
    const index = JSON.parse(readFileSync(join(REPORT_DIR, "index.json"), "utf8")) as Report;
    expect(index.command).toBe("node eval/lottie-authoring/render.mjs");
    const missing = refs.filter((f) => !index.files.includes(f) || !existsSync(join(REPORT_DIR, `${f}.json`)));
    expect(missing).toEqual([]);
  });

  it("the report is not stale: every reference's recorded size is its size on disk", () => {
    expect(staleReports(REF_DIR, refs)).toEqual([]);
  });

  it("every core brief has a Marey -ok reference and at least one wrong reference", () => {
    for (const id of CORE) {
      expect(refs, id).toContain(`${id}-ok.marey`);
      expect(wrongRefs.some((f) => parse(f).brief === id), `${id} has a wrong reference`).toBe(true);
    }
  });

  it.each(okRefs)("every -ok reference passes every clause: %s", (file) => {
    const r = report(file);
    const { brief } = parse(file);
    expect(r.brief).toBe(brief);
    const verdict = judge(brief, r);
    const failed = verdict.results.filter((c) => !c.pass).map((c) => `${c.clause}: ${c.detail}`);
    expect(failed).toEqual([]);
    expect(verdict.pass).toBe(true);
    expect(verdict.background).toBe(true);
  });

  it.each(wrongRefs)("every wrong reference fails its named clause: %s", (file) => {
    const { brief, label } = parse(file);
    expect(clauseNames(brief)).toContain(label);
    const verdict = judge(brief, report(file));
    const named = verdict.results.find((c) => c.clause === label)!;
    expect(named.pass, `${label}: ${named.detail}`).toBe(false);
    // background is scored apart from the scene (spec section 5.3).
    expect(verdict.pass).toBe(label === "background");
  });
});

describe("judge", () => {
  const empty = (brief: BriefId): FileReport => ({
    brief, source: "json", valid: false, error: "boom", fr: null, ip: null, op: null, bytes: 0, frames: {},
  });

  it.each(Object.keys(BRIEFS) as BriefId[])("an invalid file fails %s without throwing", (id) => {
    const verdict = judge(id, empty(id));
    expect(verdict.pass).toBe(false);
    expect(verdict.results.find((c) => c.clause === "valid")!.pass).toBe(false);
    expect(verdict.results.every((c) => !c.pass)).toBe(true);
  });

  it("a file with no background layer fails background and nothing else, and still passes", () => {
    const verdict = judge("C6", report("C6-background.json"));
    expect(verdict.results.filter((c) => !c.pass).map((c) => c.clause)).toEqual(["background"]);
    expect(verdict.background).toBe(false);
    expect(verdict.pass).toBe(true);
  });

  it("length is within one frame of the brief: C2 (1.5 s at 30 fps) accepts 44 to 46 frames, not 43 or 47", () => {
    const r = report("C2-ok.marey");
    const at = (op: number) => judge("C2", { ...r, ip: 0, op, fr: 30 }).results.find((c) => c.clause === "length")!;
    expect(at(46).pass).toBe(true);
    expect(at(47).pass).toBe(false);
    expect(at(44).pass).toBe(true);
    expect(at(43).pass).toBe(false);
  });
});

describe("C11 no-overlap at the canvas edge", () => {
  const at = "4.500";
  /** C11-ok with purple's visible box at `at` set to 100 wide, `h` tall, ending at `maxY`. */
  function purple(maxY: number, h: number, area = 100 * h): FileReport {
    const r = structuredClone(report("C11-ok.marey"));
    const k = r.frames[at].colours.purple.components[0];
    k.box = { minX: 350, minY: maxY - h, maxX: 450, maxY };
    k.area = area;
    return r;
  }
  const noOverlap = (r: FileReport) => judge("C11", r).results.find((c) => c.clause === "no-overlap")!;

  it("a box cut 10 px short by the bottom edge is clipped, not covered", () => {
    const o = noOverlap(purple(600, 90));
    expect(o.pass, o.detail).toBe(true);
  });

  it("the same 10 px loss away from the edge is covered by another box", () => {
    const o = noOverlap(purple(590, 90));
    expect(o.pass).toBe(false);
    expect(o.detail).toContain("purple shows 9000 px at 4.5 s of its");
    expect(o.detail).toContain("covered by another box");
    expect(o.detail).not.toContain("clipped by the canvas");
  });

  it("a box at the edge that has lost more than the clipped strip names both", () => {
    const o = noOverlap(purple(600, 90, 5000));
    expect(o.pass).toBe(false);
    expect(o.detail).toContain("after adding back 1000 px clipped by the canvas");
    expect(o.detail).toContain("covered by another box");
  });

  it("a box with no component at a sample is reported missing", () => {
    const r = structuredClone(report("C11-ok.marey"));
    r.frames[at].colours.purple.components = [];
    expect(noOverlap(r).detail).toBe("purple box missing at 4.5 s");
  });
});

describe("judgment calls", () => {
  const clause = (id: BriefId, r: FileReport, name: string) => judge(id, r).results.find((c) => c.clause === name)!;

  it("background requires an opaque corner: #101820 at alpha 128 fails", () => {
    const r = structuredClone(report("C6-ok.marey"));
    r.frames["0.000"].cornersRaw!.bg_tl = [0x10, 0x18, 0x20, 128];
    expect(clause("C6", report("C6-ok.marey"), "background").pass).toBe(true);
    expect(clause("C6", r, "background").pass).toBe(false);
  });

  // The briefs fix no easing, so the middle of a fade may sit anywhere in
  // [0.1, 0.9]. A cubic ease-in is at 0.125 of its travel half-way through.
  it("a mid-transition value of 0.125 or 0.875 passes C1, C5 and C12, 0.05 does not", () => {
    const c1 = (ratio: number) => {
      const r = structuredClone(report("C1-ok.marey"));
      r.frames["0.750"].colours.white.ink = ratio * r.frames["1.900"].colours.white.ink;
      return clause("C1", r, "mid-fade").pass;
    };
    const c5 = (orange: number, blue: number) => {
      const r = structuredClone(report("C5-ok.marey"));
      r.frames["1.000"].regions = { orange, blue };
      return clause("C5", r, "mid").pass;
    };
    const c12 = (ratio: number) => {
      const r = structuredClone(report("C12-ok.marey"));
      r.frames["2.500"].colours.purple.ink = ratio * 160 * 60;
      return clause("C12", r, "fade-mid").pass;
    };
    expect([c1(0.125), c5(0.875, 0.125), c12(0.875)]).toEqual([true, true, true]);
    expect([c1(0.05), c5(0.95, 0.05), c12(0.95)]).toEqual([false, false, false]);
  });

  it("C12 turn-half needs a clockwise turn under way at 0.5 s: 70 degrees passes, 0 and -45 fail", () => {
    const at = (deg: number) => {
      const r = structuredClone(report("C12-ok.marey"));
      const k = r.frames["0.500"].colours.purple.components;
      k.forEach((c) => (c.orientation = deg));
      return clause("C12", r, "turn-half").pass;
    };
    expect([at(70), at(0), at(-45)]).toEqual([true, false, false]);
  });
});

// ---------------------------------------------------------------------------
// The corpus (spec section 6). Final files are `<author>-<brief file>.<ext>`
// in eval/scenes-lottie-authoring/: authors A to D wrote Marey (arm M), E to
// H wrote Lottie JSON (arm L). Round files under rounds/ are not judged.

const CORPUS_DIR = "eval/scenes-lottie-authoring";
const ROUNDS_PATH = "eval/rounds-lottie-authoring.json";
const RESULTS_PATH = "eval/results-lottie-authoring.json";
const GAP: BriefId[] = ["G1", "G2", "G3", "G4"];
const ARMS = { M: ["A", "B", "C", "D"], L: ["E", "F", "G", "H"] } as const;
type Arm = keyof typeof ARMS;
/** The difference in core passes the section 6 rule calls clear. */
const MARGIN = 8;

const BRIEF_FILES: Record<string, BriefId> = Object.fromEntries(
  Object.entries(BRIEFS as Record<string, { file: string }>).map(([id, b]) => [b.file, id as BriefId]),
);

function logFactorial(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}

/**
 * Fisher's exact test, two-sided, on the 2 x 2 table [[a, b], [c, d]]: the
 * summed probability of every table with the same margins that is no more
 * likely than the one observed.
 */
function fisherTwoSided(a: number, b: number, c: number, d: number): number {
  const row1 = a + b;
  const col1 = a + c;
  const n = a + b + c + d;
  const fixed = logFactorial(row1) + logFactorial(c + d) + logFactorial(col1) + logFactorial(b + d) - logFactorial(n);
  const p = (x: number) =>
    Math.exp(fixed - logFactorial(x) - logFactorial(row1 - x) - logFactorial(col1 - x) - logFactorial(n - row1 - col1 + x));
  const observed = p(a);
  let total = 0;
  for (let x = Math.max(0, row1 + col1 - n); x <= Math.min(row1, col1); x++) {
    const px = p(x);
    if (px <= observed * (1 + 1e-7)) total += px;
  }
  return Math.min(1, total);
}

/** Section 6's rule, fixed before the round. */
function verdict(passM: number, passL: number, round1M: number, round1L: number): string {
  if (passM - passL >= MARGIN && round1M >= round1L) return "Marey is the better authoring route";
  if (passL - passM >= MARGIN) return "Raw Lottie is the better authoring route";
  return "No clear difference";
}

/** Section 6's gap rule for one brief, from each arm's passes out of 4. */
function gapDecision(passM: number, passL: number): string {
  if (passL >= 3 && passM <= 1) return "candidate for the language";
  if (passM >= 3) return "not needed for this brief: Marey approximates it";
  return "no decision: neither condition met";
}

/** Descriptive (spec amendment A10): does this Lottie document draw text from a text
 *  layer with no embedded glyph outlines? Reads the document, not pixels, and
 *  feeds no clause. */
function fontOnlyText(doc: { chars?: unknown[]; layers?: { ty?: number }[]; assets?: { layers?: { ty?: number }[] }[] }): boolean {
  const layers = [...(doc.layers ?? []), ...(doc.assets ?? []).flatMap((a) => a.layers ?? [])];
  return layers.some((l) => l.ty === 5) && !(Array.isArray(doc.chars) && doc.chars.length > 0);
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

interface RoundEntry { author: string; arm: Arm; validRound: number; round1Valid: boolean }

function corpusResults() {
  const rounds = (JSON.parse(readFileSync(ROUNDS_PATH, "utf8")) as { files: Record<string, RoundEntry> }).files;
  const finals = readdirSync(CORPUS_DIR).filter((f) => /\.(marey|json)$/.test(f)).sort();
  const files: Record<string, {
    author: string; arm: Arm; brief: BriefId; pass: boolean; background: boolean;
    failed: string[]; bytes: number; validRound: number; round1Valid: boolean;
  }> = {};
  for (const f of finals) {
    const m = /^([A-H])-(.+)\.(marey|json)$/.exec(f);
    if (!m || !BRIEF_FILES[m[2]]) throw new Error(`${f}: corpus names are <author>-<brief file>.<ext>`);
    const author = m[1];
    const arm: Arm = (ARMS.M as readonly string[]).includes(author) ? "M" : "L";
    const brief = BRIEF_FILES[m[2]];
    const r = report(f);
    const v = judge(brief, r);
    const round = rounds[f];
    if (!round) throw new Error(`${f}: no entry in ${ROUNDS_PATH}`);
    files[f] = {
      author, arm, brief, pass: v.pass, background: v.background,
      failed: v.results.filter((c) => !c.pass && c.clause !== "background").map((c) => c.clause),
      bytes: r.bytes, validRound: round.validRound, round1Valid: round.round1Valid,
    };
  }
  const all = Object.values(files);
  const of = (arm: Arm, ids?: BriefId[]) => all.filter((f) => f.arm === arm && (!ids || ids.includes(f.brief)));

  const arms = Object.fromEntries((["M", "L"] as Arm[]).map((arm) => {
    const core = of(arm, CORE);
    const validRounds: Record<string, number> = {};
    for (const f of of(arm)) validRounds[f.validRound] = (validRounds[f.validRound] ?? 0) + 1;
    const bytes = of(arm).map((f) => f.bytes);
    return [arm, {
      files: of(arm).length,
      corePass: core.filter((f) => f.pass).length,
      coreFiles: core.length,
      coreBackground: core.filter((f) => f.background).length,
      round1Valid: of(arm).filter((f) => f.round1Valid).length,
      round1ValidCore: core.filter((f) => f.round1Valid).length,
      validRounds,
      bytes: { total: bytes.reduce((s, x) => s + x, 0), median: median(bytes) },
      corePassWithoutC1: core.filter((f) => f.pass && f.brief !== "C1").length,
      coreFilesWithoutC1: core.filter((f) => f.brief !== "C1").length,
    }];
  })) as Record<Arm, {
    files: number; corePass: number; coreFiles: number; coreBackground: number; round1Valid: number;
    round1ValidCore: number; validRounds: Record<string, number>; bytes: { total: number; median: number };
    corePassWithoutC1: number; coreFilesWithoutC1: number;
  }>;

  const { M, L } = arms;
  const perBrief = Object.fromEntries([...CORE, ...GAP].map((id) => [id, {
    M: of("M", [id]).filter((f) => f.pass).length,
    L: of("L", [id]).filter((f) => f.pass).length,
    medianBytes: { M: median(of("M", [id]).map((f) => f.bytes)), L: median(of("L", [id]).map((f) => f.bytes)) },
  }]));
  const gaps = Object.fromEntries(GAP.map((id) => [id, gapDecision(perBrief[id].M, perBrief[id].L)]));

  const clauseFailures: Record<Arm, Record<string, number>> = { M: {}, L: {} };
  for (const f of all) {
    for (const c of [...f.failed, ...(f.background ? [] : ["background"])]) {
      const k = `${f.brief} ${c}`;
      clauseFailures[f.arm][k] = (clauseFailures[f.arm][k] ?? 0) + 1;
    }
  }

  const c1L = Object.keys(files).filter((k) => files[k].arm === "L" && files[k].brief === "C1");
  const fontOnly = c1L.filter((k) => fontOnlyText(JSON.parse(readFileSync(join(CORPUS_DIR, k), "utf8")))).length;

  const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    note: "Recomputed from eval/report-lottie-authoring/ by eval/lottieAuthoring.test.ts; LOTTIE_RESULTS_WRITE=1 rewrites it.",
    rule: `Marey better if arm M passes at least ${MARGIN} more core scenes and its first-round validity is not lower; raw Lottie better if arm L passes at least ${MARGIN} more; otherwise no clear difference (spec section 6). First-round validity counts all 64 files per arm.`,
    verdict: verdict(M.corePass, L.corePass, M.round1Valid, L.round1Valid),
    corePassDifference: M.corePass - L.corePass,
    fisherP: round4(fisherTwoSided(M.corePass, M.coreFiles - M.corePass, L.corePass, L.coreFiles - L.corePass)),
    sensitivityWithoutC1: {
      corePassDifference: M.corePassWithoutC1 - L.corePassWithoutC1,
      fisherP: round4(fisherTwoSided(
        M.corePassWithoutC1, M.coreFilesWithoutC1 - M.corePassWithoutC1,
        L.corePassWithoutC1, L.coreFilesWithoutC1 - L.corePassWithoutC1,
      )),
      armLC1FontOnlyText: fontOnly,
      armLC1Files: c1L.length,
    },
    arms,
    perBrief,
    gaps,
    clauseFailures,
    files,
  };
}

describe("section 6 statistics and rules", () => {
  it("fisherTwoSided matches known values", () => {
    // Expected values summed exactly over integer binomial coefficients.
    expect(fisherTwoSided(3, 1, 1, 3)).toBeCloseTo(0.4857143, 6);
    expect(fisherTwoSided(10, 2, 3, 15)).toBeCloseTo(0.0005367241, 9);
    expect(fisherTwoSided(24, 24, 24, 24)).toBeCloseTo(1, 9);
  });

  it("the rule and the gap rule read as section 6 states them", () => {
    expect(verdict(40, 32, 64, 64)).toBe("Marey is the better authoring route");
    expect(verdict(40, 32, 63, 64)).toBe("No clear difference");
    expect(verdict(39, 32, 64, 64)).toBe("No clear difference");
    expect(verdict(32, 40, 50, 64)).toBe("Raw Lottie is the better authoring route");
    expect(gapDecision(1, 3)).toBe("candidate for the language");
    expect(gapDecision(2, 4)).toBe("no decision: neither condition met");
    expect(gapDecision(3, 4)).toBe("not needed for this brief: Marey approximates it");
  });
});

describe.runIf(existsSync(CORPUS_DIR))("lottie authoring corpus", () => {
  it("the report covers every final corpus file, and the round log every one", () => {
    const index = JSON.parse(readFileSync(join(REPORT_DIR, "index.json"), "utf8")) as Report;
    const finals = readdirSync(CORPUS_DIR).filter((f) => /\.(marey|json)$/.test(f));
    expect(finals).toHaveLength(128);
    expect(finals.filter((f) => !index.files.includes(f) || !existsSync(join(REPORT_DIR, `${f}.json`)))).toEqual([]);
    expect(staleReports(CORPUS_DIR, finals)).toEqual([]);
    const rounds = (JSON.parse(readFileSync(ROUNDS_PATH, "utf8")) as { files: Record<string, unknown> }).files;
    expect(Object.keys(rounds).sort()).toEqual([...finals].sort());
  });

  it("the committed results match the report", () => {
    const results = corpusResults();
    if (process.env.LOTTIE_RESULTS_WRITE === "1") {
      writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2) + "\n");
    }
    expect(results).toEqual(JSON.parse(readFileSync(RESULTS_PATH, "utf8")));
  });
});
