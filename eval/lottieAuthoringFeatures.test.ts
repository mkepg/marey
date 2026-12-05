import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM without declarations, shared with the browser page
import { compositeOver, extractFeatures } from "./lottie-authoring/features.mjs";
import type { Box, FeatureSpec, FrameFeatures, RGB } from "./lottie-authoring/types";

const W = 100;
const H = 100;
const BG: RGB = [0x10, 0x18, 0x20];
const RED: RGB = [0xe6, 0x39, 0x46];

function canvas(): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) buf.set([...BG, 255], i * 4);
  return buf;
}

function fill(buf: Uint8ClampedArray, x: number, y: number, w: number, h: number, c: RGB) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) buf.set([...c, 255], (j * W + i) * 4);
}

function run(buf: Uint8ClampedArray, extra: Partial<FeatureSpec> = {}): FrameFeatures {
  const spec: FeatureSpec = { background: BG, colours: { red: RED }, ...extra };
  return extractFeatures(buf, W, H, spec);
}

describe("lottie authoring pixel features", () => {
  it("a solid 20x10 red rect at (30,40) on bg gives one component, area 200, centroid (40, 45), box {30,40,50,50}, orientation 0", () => {
    const buf = canvas();
    fill(buf, 30, 40, 20, 10, RED);
    const red = run(buf).colours.red;
    expect(red.components).toHaveLength(1);
    const c = red.components[0];
    expect(c.area).toBe(200);
    expect(c.cx).toBeCloseTo(40, 6);
    expect(c.cy).toBeCloseTo(45, 6);
    expect(c.box).toEqual({ minX: 30, minY: 40, maxX: 50, maxY: 50 });
    expect(c.orientation).toBeCloseTo(0, 6);
    expect(red.ink).toBeCloseTo(200, 6);
    expect(red.box).toEqual({ minX: 30, minY: 40, maxX: 50, maxY: 50 });
  });

  it("the same rect rotated 90 degrees gives orientation 90 (or -90 within 1e-6 modulo 180)", () => {
    const buf = canvas();
    fill(buf, 30, 40, 10, 20, RED);
    const o = run(buf).colours.red.components[0].orientation;
    const mod = ((o % 180) + 180) % 180;
    expect(Math.abs(mod - 90)).toBeLessThan(1e-6);
    expect(o).toBeGreaterThan(-90);
    expect(o).toBeLessThanOrEqual(90);
  });

  it("a rect drawn at 45% opacity over bg gives region alpha 0.45 +- 0.01 and no component", () => {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let j = 40; j < 60; j++) {
      for (let i = 40; i < 60; i++) rgba.set([...RED, Math.round(0.45 * 255)], (j * W + i) * 4);
    }
    const buf = compositeOver(rgba, BG);
    const box: Box = { minX: 40, minY: 40, maxX: 60, maxY: 60 };
    const f = run(buf, { regions: [{ name: "r", colour: "red", box }] });
    expect(Math.abs(f.regions.r - 0.45)).toBeLessThan(0.01);
    expect(f.colours.red.components).toHaveLength(0);
    expect(f.colours.red.box).toBeNull();
  });

  it("a pixel of another colour that projects onto red is rejected by the residual", () => {
    const buf = canvas();
    fill(buf, 50, 50, 1, 1, [0x10, 0x18, 0x80]);
    const f = run(buf, { regions: [{ name: "p", colour: "red", box: { minX: 50, minY: 50, maxX: 51, maxY: 51 } }] });
    expect(f.regions.p).toBe(0);
    expect(f.colours.red.ink).toBe(0);
  });

  it("two touching-diagonal squares are two 4-connected components", () => {
    const buf = canvas();
    fill(buf, 10, 10, 6, 6, RED);
    fill(buf, 16, 16, 6, 6, RED);
    expect(run(buf).colours.red.components).toHaveLength(2);
  });

  it("a component of area 19 is dropped, 20 is kept", () => {
    const small = canvas();
    fill(small, 10, 10, 19, 1, RED);
    expect(run(small).colours.red.components).toHaveLength(0);
    const ok = canvas();
    fill(ok, 10, 10, 20, 1, RED);
    expect(run(ok).colours.red.components).toHaveLength(1);
  });

  it("compositeOver on a fully transparent buffer gives bg everywhere", () => {
    const out = compositeOver(new Uint8ClampedArray(W * H * 4), BG);
    for (let i = 0; i < W * H; i++) {
      expect([...out.subarray(i * 4, i * 4 + 4)]).toEqual([...BG, 255]);
    }
  });

  it("nonBgBox is null on a bg-only buffer and bounds a 1-pixel speck otherwise", () => {
    expect(run(canvas()).nonBgBox).toBeNull();
    const buf = canvas();
    fill(buf, 7, 9, 1, 1, [255, 255, 255]);
    expect(run(buf).nonBgBox).toEqual({ minX: 7, minY: 9, maxX: 8, maxY: 10 });
  });

  it("points returns the composited RGB at integer coordinates", () => {
    const buf = canvas();
    fill(buf, 12, 34, 1, 1, [1, 2, 3]);
    const f = run(buf, {
      points: [
        { name: "hit", at: [12, 34] },
        { name: "bg", at: [0, 0] },
      ],
    });
    expect(f.points.hit).toEqual([1, 2, 3]);
    expect(f.points.bg).toEqual(BG);
  });
});
