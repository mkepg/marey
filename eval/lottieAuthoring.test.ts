/**
 * The Lottie authoring clauses, validated on reference files before any
 * author runs (design spec section 5.4): every `<id>-ok` reference passes
 * every clause, and every other reference `<id>-<clause>` fails the clause
 * its name gives. The features come from the committed report, which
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

const okRefs = refs.filter((f) => parse(f).label === "ok");
const wrongRefs = refs.filter((f) => parse(f).label !== "ok");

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
    if (label !== "background") expect(verdict.pass).toBe(false);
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

  it("a scene with only a transparent background still passes when its clauses pass", () => {
    const r = report("C2-ok.marey");
    const transparent: FileReport = structuredClone(r);
    transparent.frames["0.000"].points.bg_tl = [0, 0, 0];
    const verdict = judge("C2", transparent);
    expect(verdict.background).toBe(false);
    expect(verdict.results.find((c) => c.clause === "background")!.pass).toBe(false);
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
