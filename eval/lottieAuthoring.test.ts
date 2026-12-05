/**
 * The Lottie authoring clauses, validated on reference files before any
 * author runs (design spec section 5.4): every `<id>-ok` reference (and every
 * `<id>-ok-<variant>`) passes every clause, and every other reference
 * `<id>-<clause>` fails the clause its name gives. The features come from the committed report, which
 * `node eval/lottie-authoring/render.mjs` regenerates.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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

  it.each(["C1", "C4", "C10", "C11", "G2"] as BriefId[])("an invalid file fails %s without throwing", (id) => {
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
