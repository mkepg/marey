/**
 * The reference rasteriser (`runtime/c/marey_raster.c`), case by case.
 *
 * `drivers/raster_driver.c` draws one case through `marey_raster_draw`, as
 * `marey_draw` would call it, and writes the frame with `marey_png`; each
 * test reads the PNG back with `png.mjs`. The corpus comparison with the
 * browser's frames is `pixel-check.mjs` (`npm run check:c-pixels`); these
 * pin the rules it depends on, each with values worked out by hand.
 *
 * Without a C compiler these tests skip with a message; `MAREY_REQUIRE_CC=1`
 * makes a missing compiler fail instead.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RUNTIME_C_DIR, compileC, exeName, makeBuildDir, removeBuildDir, resolveCompiler } from "./cc.mjs";
import { decodePng } from "./png.mjs";

const found = resolveCompiler();
if (!found.cc) process.stderr.write(`[c-check] rasteriser tests skipped: ${found.reason}\n`);

const DRIVER = fileURLToPath(new URL("./drivers/raster_driver.c", import.meta.url));

let dir = "";
let exe = "";

beforeAll(() => {
  if (!found.cc) return;
  dir = makeBuildDir("raster");
  exe = compileC(found.cc, {
    sources: [DRIVER, ...["marey_raster.c", "marey_earcut.c", "marey_png.c"].map((f) => join(RUNTIME_C_DIR, f))],
    output: join(dir, exeName("raster_driver")),
  });
}, 60_000);

afterAll(() => {
  if (dir) removeBuildDir(dir);
});

interface Frame {
  width: number;
  height: number;
  textSkipped: number;
  /** [r, g, b, a] at (x, y). */
  px: (x: number, y: number) => number[];
  /** The red channel summed over the frame, in units of 255. */
  redArea: () => number;
}

function draw(name: string): Frame {
  const out = join(dir, `${name}.png`);
  const r = spawnSync(exe, [name, out], { encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  const m = /^(\d+) (\d+) text_skipped (\d+)$/.exec(r.stdout.trim());
  expect(m, r.stdout).not.toBeNull();
  const image = decodePng(readFileSync(out));
  expect([image.width, image.height]).toEqual([Number(m![1]), Number(m![2])]);
  return {
    width: image.width,
    height: image.height,
    textSkipped: Number(m![3]),
    px: (x, y) => [...image.rgba.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)],
    redArea: () => {
      let sum = 0;
      for (let i = 0; i < image.width * image.height; i++) sum += image.rgba[i * 4];
      return sum / 255;
    },
  };
}

const grey = (v: number) => [v, v, v, 255];

describe.skipIf(!found.cc)("marey_raster.c", () => {
  it("covers a rectangle's samples exactly", () => {
    // White, from (10, 20.5) to (40, 31), on black. A pixel's four samples
    // sit at y + 0.125, 0.375, 0.625 and 0.875, so row 20 has its last two
    // inside, which the pairwise resolve averages to
    // ((0 + 0 + 1) / 2 + (255 + 255 + 1) / 2 + 1) / 2 = 128; rows 21 to 30
    // are inside, row 31 and columns 9 and 40 outside.
    const f = draw("rect");
    for (let y = 0; y < f.height; y++) {
      for (let x = 0; x < f.width; x++) {
        const inX = x >= 10 && x <= 39;
        const want = !inX ? 0 : y === 20 ? 128 : y >= 21 && y <= 30 ? 255 : 0;
        expect(f.px(x, y), `(${x}, ${y})`).toEqual(grey(want));
      }
    }
  });

  it("fills a disc of radius 20 at its centre, to within 0.5% of its area", () => {
    // PixiJS draws the disc as a 60-gon (n = ceil(2.3 * sqrt(40)) = 15
    // points a quarter-turn), whose area, 30 * 400 * sin(6 deg) = 1254.3, is
    // 0.18% under pi * 400 = 1256.6. Four samples per pixel over its ~250
    // edge pixels add an error of a few square pixels either way. 0.5% (6.3)
    // holds both; a disc drawn as its bounding square (1600) or one clipped
    // by the frame's edge is far outside it.
    const f = draw("circle");
    const area = f.redArea();
    expect(Math.abs(area - Math.PI * 400) / (Math.PI * 400)).toBeLessThan(0.005);
    // Its local centre is (radius, radius), drawn at (12, 12) + (20, 20).
    let sx = 0;
    let sy = 0;
    for (let y = 0; y < f.height; y++) {
      for (let x = 0; x < f.width; x++) {
        const w = f.px(x, y)[0] / 255;
        sx += w * (x + 0.5);
        sy += w * (y + 0.5);
      }
    }
    expect(Math.abs(sx / area - 32)).toBeLessThan(0.05);
    expect(Math.abs(sy / area - 32)).toBeLessThan(0.05);
  });

  it("strokes a right angle with a miter join and butt caps", () => {
    // (8, 40) to (40, 40) to (40, 8), 8 wide: the outer corner of a miter is
    // the square's corner (44, 44), which a bevel would cut along x + y = 84.
    const f = draw("miter");
    expect(f.px(43, 43)).toEqual(grey(255));
    // Butt caps end the stroke at its end points, at x = 8 and y = 8.
    expect(f.px(7, 40)).toEqual(grey(0));
    expect(f.px(8, 40)).toEqual(grey(255));
    expect(f.px(40, 7)).toEqual(grey(0));
    expect(f.px(40, 8)).toEqual(grey(255));
    // The stroke's half-width either side of the path.
    expect(f.px(20, 36)).toEqual(grey(255));
    expect(f.px(20, 43)).toEqual(grey(255));
    expect(f.px(20, 35)).toEqual(grey(0));
    expect(f.px(20, 44)).toEqual(grey(0));
  });

  it("mitres a 14-degree corner and bevels a 9-degree one, the miter limit being 10", () => {
    // Both corners are at x = 40. The 14-degree miter (ratio 8.206) reaches
    // 1 / sin(7 deg) = 8.2 past the corner, to x = 48.2; the 9-degree corner
    // (ratio 12.745) is over the limit and is cut off at about x = 40.1.
    const f = draw("corners");
    const lit = (y: number) => Array.from({ length: f.width - 41 }, (_, i) => 41 + i).filter((x) => f.px(x, y)[0] > 0);
    expect(Math.max(...lit(16))).toBeGreaterThanOrEqual(46);
    expect(lit(46)).toEqual([]);
  });

  it("blends source-over with premultiplied alpha, the alpha truncated to 8 bits", () => {
    // Red at 0.5 over blue: the alpha byte is trunc(127.5) = 127, so red is
    // round(255 * 127/255) = 127 and blue round(255 * 128/255) = 128.
    expect(draw("alpha-half").px(3, 3)).toEqual([127, 0, 128, 255]);
    // Twice: red 127 + 127 * 128/255 = 190.75 -> 191, blue 128 * 128/255 = 64.25 -> 64.
    expect(draw("alpha-twice").px(3, 3)).toEqual([191, 0, 64, 255]);
    // 0.999 * 255 = 254.745 truncates to 254, not 255, leaving 1 of blue.
    expect(draw("alpha-near-one").px(3, 3)).toEqual([254, 0, 1, 255]);
  });

  it("lays the scene out by its fit at another size, and clips to its bounds", () => {
    // A 100 x 50 scene contained in 200 x 200: scale 2, offset (0, 50).
    const f = draw("fit");
    expect([f.width, f.height]).toEqual([200, 200]);
    expect(f.px(5, 25)).toEqual([0, 0, 0, 255]); // letterbox
    expect(f.px(5, 55)).toEqual([255, 0, 0, 255]); // the square at the scene's origin, now (0, 50) to (20, 70)
    expect(f.px(25, 55)).toEqual([128, 128, 128, 255]); // background
    expect(f.px(85, 145)).toEqual([255, 0, 0, 255]); // the square across the bottom edge, inside it
    expect(f.px(85, 155)).toEqual([0, 0, 0, 255]); // and outside it: clipped
    expect(f.px(5, 160)).toEqual([0, 0, 0, 255]);
  });

  it("snaps vertices to sixteenths of a pixel, as the export's rasteriser does", () => {
    // A stroke 1.8 wide along y = 8 has edges at 7.1 and 8.9, which snap to
    // 7.125 and 8.875. Row 8's last sample, at 8.875, is then on the bottom
    // edge and outside, so the row is ((255 + 255 + 1) / 2 + (255 + 0 + 1) / 2
    // + 1) / 2 = 192, where an unsnapped edge would leave it at 255. Row 7's
    // samples, 7.125 to 7.875, are all inside either way (a top edge is
    // inside): 255. Measured against the export, snapping is what took the
    // gallery from 99.77% of pixels exactly equal to 99.998% (marey_raster.c).
    const f = draw("snap");
    expect(f.px(8, 8)).toEqual(grey(192));
    expect(f.px(8, 7)).toEqual(grey(255));
    expect(f.px(8, 6)).toEqual(grey(0));
    expect(f.px(8, 9)).toEqual(grey(0));
  });

  it("does not draw text, and counts what it left out", () => {
    const f = draw("text");
    expect(f.textSkipped).toBe(1);
    expect(f.redArea()).toBe(0);
  });
});
