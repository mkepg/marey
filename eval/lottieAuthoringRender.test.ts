import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { FileReport } from "./lottie-authoring/types";

// Launches Chromium, so it only runs on request: LOTTIE_RENDER=1.
const enabled = process.env.LOTTIE_RENDER === "1";

const dir = mkdtempSync(join(tmpdir(), "lottie-render-"));

function rect(opts: { colour: number[]; size: number; at: [number, number]; ip?: number; op?: number; bg?: boolean }) {
  const prop = (k: unknown) => ({ a: 0, k });
  const layers: unknown[] = [
    {
      ty: 4, ind: 1, ip: opts.ip ?? 0, op: opts.op ?? 45, st: 0, sr: 1,
      ks: { o: prop(100), r: prop(0), p: prop([opts.at[0], opts.at[1], 0]), a: prop([0, 0, 0]), s: prop([100, 100, 100]) },
      shapes: [
        {
          ty: "gr",
          it: [
            { ty: "rc", p: prop([0, 0]), s: prop([opts.size, opts.size]), r: prop(0) },
            { ty: "fl", c: prop([...opts.colour, 1]), o: prop(100) },
            { ty: "tr", p: prop([0, 0]), a: prop([0, 0]), s: prop([100, 100]), r: prop(0), o: prop(100) },
          ],
        },
      ],
    },
  ];
  if (opts.bg) {
    layers.push({
      ty: 1, ind: 2, ip: opts.ip ?? 0, op: opts.op ?? 45, st: 0, sr: 1, sw: 800, sh: 600, sc: "#101820",
      ks: { o: prop(100), r: prop(0), p: prop([400, 300, 0]), a: prop([400, 300, 0]), s: prop([100, 100, 100]) },
    });
  }
  return { v: "5.7.0", fr: 30, ip: opts.ip ?? 0, op: opts.op ?? 45, w: 800, h: 600, nm: "t", ddd: 0, assets: [], layers };
}
const RED = [230 / 255, 57 / 255, 70 / 255];

function write(name: string, content: unknown): string {
  const p = join(dir, name);
  writeFileSync(p, typeof content === "string" ? content : JSON.stringify(content));
  return p;
}

async function render(path: string): Promise<FileReport> {
  // @ts-expect-error plain ESM without declarations
  const { renderPaths } = await import("./lottie-authoring/render.mjs");
  const files = await renderPaths([path]);
  return Object.values(files)[0] as FileReport;
}

describe.skipIf(!enabled)("lottie authoring render stage", () => {
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("a hand-made 1-layer Lottie with a red 100x100 rect at (400,300) renders one red component centred there", async () => {
    const r = await render(write("C2-rect.json", rect({ colour: RED, size: 100, at: [400, 300] })));
    expect(r.valid).toBe(true);
    const comps = r.frames["1.200"].colours.red.components;
    expect(comps).toHaveLength(1);
    expect(comps[0].cx).toBeCloseTo(400, 0);
    expect(comps[0].cy).toBeCloseTo(300, 0);
    expect(comps[0].box).toEqual({ minX: 350, minY: 250, maxX: 450, maxY: 350 });
  }, 60_000);

  it("a file with op - ip shorter than the brief still renders every sample", async () => {
    const r = await render(write("C2-short.json", rect({ colour: RED, size: 100, at: [400, 300], op: 15 })));
    expect(r.valid).toBe(true);
    expect(Object.keys(r.frames)).toEqual(["0.000", "0.250", "0.500", "0.750", "1.000", "1.200"]);
    expect(r.frames["1.200"].colours.red.components).toHaveLength(1);
  }, 60_000);

  it("a nonzero ip is a frame offset: the sample wraps within [ip, op)", async () => {
    // Frames 10..40 at 30 fps (1 s); the rect only exists on frames 20..40.
    const doc = rect({ colour: RED, size: 100, at: [400, 300], ip: 10, op: 40 });
    (doc.layers[0] as { ip: number }).ip = 20;
    const r = await render(write("C2-offset.json", doc));
    const n = (t: string) => r.frames[t].colours.red.components.length;
    expect(n("0.000")).toBe(0); // frame 10
    expect(n("0.250")).toBe(0); // frame 17.5
    expect(n("0.500")).toBe(1); // frame 25
    expect(n("1.000")).toBe(0); // wraps to frame 10
  }, 60_000);

  it("a file with no background composites to #101820 at the corners, and its raw corners are transparent", async () => {
    const r = await render(write("C2-nobg.json", rect({ colour: RED, size: 100, at: [400, 300] })));
    for (const k of ["bg_tl", "bg_tr", "bg_bl", "bg_br"]) {
      expect(r.frames["0.000"].points[k]).toEqual([0x10, 0x18, 0x20]);
      expect(r.frames["0.000"].cornersRaw![k][3]).toBe(0);
    }
  }, 60_000);

  it("a file with a #101820 solid layer has opaque raw corners of that colour", async () => {
    const r = await render(write("C2-bg.json", rect({ colour: RED, size: 100, at: [400, 300], bg: true })));
    for (const k of ["bg_tl", "bg_tr", "bg_bl", "bg_br"]) expect(r.frames["0.000"].cornersRaw![k]).toEqual([0x10, 0x18, 0x20, 255]);
  }, 60_000);

  it("a file with layers: [] is valid and has no components", async () => {
    const doc = rect({ colour: RED, size: 100, at: [400, 300] });
    doc.layers = [];
    const r = await render(write("C2-empty.json", doc));
    expect(r.valid).toBe(true);
    expect(r.frames["1.200"].colours.red.components).toHaveLength(0);
    expect(r.frames["1.200"].nonBgBox).toBeNull();
  }, 60_000);

  it("malformed JSON is invalid with the parse error text", async () => {
    const r = await render(write("C2-bad.json", '{"v": "5.7.0", '));
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/JSON|position|Unexpected|end/i);
    expect(r.frames).toEqual({});
  }, 60_000);

  it("a .marey scene that fails check is invalid with the check output", async () => {
    const r = await render(write("C2-bad.marey", "scene { this is not marey"));
    expect(r.valid).toBe(false);
    expect(r.source).toBe("marey");
    expect(r.error ?? "").not.toBe("");
    expect(r.frames).toEqual({});
  }, 60_000);
});

describe("lottie authoring report directory", () => {
  const fr = (brief: string): FileReport => ({
    brief, source: "json", valid: true, error: null, fr: 30, ip: 0, op: 30, bytes: 1, frames: {},
  });

  it("a run writes one JSON per file plus an index listing them", async () => {
    // @ts-expect-error plain ESM without declarations
    const { writeReport } = await import("./lottie-authoring/render.mjs");
    const out = mkdtempSync(join(tmpdir(), "lottie-report-"));
    try {
      writeReport(out, { "a/C2-ok.marey": fr("C2"), "b/C3-ok.json": fr("C3") }, ["C2-ok.marey", "C3-ok.json"]);
      expect(JSON.parse(readFileSync(join(out, "index.json"), "utf8")).files).toEqual(["C2-ok.marey", "C3-ok.json"]);
      expect(JSON.parse(readFileSync(join(out, "C2-ok.marey.json"), "utf8")).brief).toBe("C2");
      expect(readdirSync(out).sort()).toEqual(["C2-ok.marey.json", "C3-ok.json.json", "index.json"]);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("an --only run rewrites its files, keeps the rest, and drops files whose source is gone", async () => {
    // @ts-expect-error plain ESM without declarations
    const { writeReport } = await import("./lottie-authoring/render.mjs");
    const out = mkdtempSync(join(tmpdir(), "lottie-report-"));
    try {
      writeReport(out, { "C2-ok.marey": fr("C2"), "C3-ok.json": fr("C3"), "C4-ok.json": fr("C4") }, ["C2-ok.marey", "C3-ok.json", "C4-ok.json"]);
      const updated = { ...fr("C2"), bytes: 99 };
      const index = writeReport(out, { "C2-ok.marey": updated }, ["C2-ok.marey", "C3-ok.json"], { partial: true });
      expect(index.files).toEqual(["C2-ok.marey", "C3-ok.json"]);
      expect(JSON.parse(readFileSync(join(out, "C2-ok.marey.json"), "utf8")).bytes).toBe(99);
      expect(existsSync(join(out, "C4-ok.json.json"))).toBe(false);
      expect(existsSync(join(out, "C3-ok.json.json"))).toBe(true);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
