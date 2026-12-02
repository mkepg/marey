/**
 * The locale variants of `site/gallery/bakery-sign.marey`, measured from the
 * exported pixels (Phase 10C spec §7.1).
 *
 * The scene keeps its headline in a string `let` (`title`) drawn by a `text`
 * with `maxWidth: 620`; `bakery-sign.fr.json` and `bakery-sign.de.json` set it
 * in French and German. For English (no values), French and German, this
 * script runs `marey export --format png` twice through the CLI and checks:
 *
 * - the three languages' PNG frames differ (SHA-256 over every frame's bytes,
 *   as the CLI prints it, and over the decoded pixels of the measured frame);
 * - each language's second export is byte-identical to its first;
 * - the `frames` hash the CLI prints, which samples object state (position,
 *   rotation, scale, alpha, colour) and so not a text's wording or size, is
 *   printed for each and is reported, not gated;
 * - in the last frame, the headline's ink box, measured from the pixels, is
 *   no wider than `maxWidth` plus the overhang the font's side bearings allow
 *   its first and last glyph, and no wider than the rasteriser's own ink
 *   extent allows (below);
 * - the size the compiler gives each headline (the IR's `fontSize`, read
 *   through the built library) is the one spec §3.1 predicts:
 *   `fontSize * maxWidth / measuredWidth` when the line is wider than
 *   `maxWidth`, otherwise `fontSize` unchanged. `measuredWidth` is computed
 *   here from the font file's `hmtx`, not from `src/compiler/textMetrics.ts`.
 *   The same holds for the second text, the opening hours, and both lines'
 *   HarfBuzz-shaped advance equals their `hmtx` sum (the values files'
 *   wording is not in any tracked scene, so `textMetrics.test.ts` does not
 *   shape it).
 *
 * The rasteriser's ink extent. PixiJS draws a `text` into a canvas texture at
 * an integer origin (`CanvasTextGenerator`), one texel per pixel at
 * resolution 1, and draws that texture as a quad whose left edge is the
 * text's position less half its measured width, so at a fractional x in
 * general, sampled with linear filtering. The script measures the first half
 * in Chromium, with the same launch arguments as the export: `measureText`'s
 * `actualBoundingBoxLeft` and `actualBoundingBoxRight` for the line at the
 * IR's size, which is where the rasteriser puts ink (it extends past the
 * `glyf` outline, because the rasteriser's glyph bounds are snapped outward to
 * whole pixels), and it rasterises the line into a canvas at origin 0, as
 * PixiJS does, and reads the first and last column that holds any ink. Linear
 * filtering at a sub-pixel offset reads two neighbouring texels for each
 * pixel, so ink in texture columns `i` to `j` can reach at most `j - i + 2`
 * screen columns, and exactly `j - i + 1` at a whole-pixel offset. That is the
 * bound the drawn box is held to. Its lower bound is `floor` of the outline's
 * ink width (the `glyf` extents): an outline `w` wide covers at least
 * `floor(w)` columns, and anti-aliasing leaves some ink in every column it
 * covers.
 *
 * References, each independent of the thing it measures: the side bearings
 * and advances come from `public/fonts/JetBrainsMono-Regular.ttf` (`hmtx`
 * left side bearings and advances, `glyf` bounding boxes), the glyph ids from
 * HarfBuzz shaping the line (what the Lottie exporter draws with), and the
 * declared `fontSize` and `maxWidth` from the source.
 *
 * Usage (needs `npm run build:package` and the pinned Chromium):
 *   node tools/cli-check/locale-check.mjs [--out .visual-check/10c/locale]
 * Exits 1 if any check fails.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as hb from "harfbuzzjs";
import { chromium } from "playwright";
import { compile } from "../../dist/lib/marey.mjs";
import { EXPORT_LAUNCH_ARGS } from "../../dist/cli/marey.mjs";
import { readFontMetrics } from "../text-metrics/readFontMetrics.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SCENE = "site/gallery/bakery-sign.marey";
const FONT = "public/fonts/JetBrainsMono-Regular.ttf";

/** As the source declares them (`text headline`, `rectangle face`); written here, not read back. */
const HEADLINE = { x: 480, y: 212, fontSize: 48, maxWidth: 620 };
const BOARD = [0xf1, 0xdf, 0xb8];
/** The board's inner face spans x 146..814 and y 145..343; the headline's band is well inside it. */
const FACE = { left: 146, right: 814 };
const BAND = { top: HEADLINE.y - 34, bottom: HEADLINE.y + 34 };

const LOCALES = [
  { name: "en", values: null },
  { name: "fr", values: "site/gallery/bakery-sign.fr.json" },
  { name: "de", values: "site/gallery/bakery-sign.de.json" },
];

const argv = process.argv.slice(2);
const outAt = argv.indexOf("--out");
const OUT = resolve(ROOT, outAt >= 0 ? argv[outAt + 1] : ".visual-check/10c/locale");
const DURATION = "2"; // 60 frames at 30 fps; the sign is in place from 1.2 s.

const failures = [];
const check = (ok, line) => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${line}`);
  if (!ok) failures.push(line);
};

// ---------------------------------------------------------------- the font

const fontBytes = readFileSync(resolve(ROOT, FONT));
const { unitsPerEm, advances } = readFontMetrics(fontBytes);

/** `hmtx` left side bearing and advance, and the `glyf` x extent, of one glyph id. */
function glyphMetrics(gid) {
  const dv = new DataView(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength);
  const tables = {};
  for (let i = 0; i < dv.getUint16(4); i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(...fontBytes.subarray(rec, rec + 4));
    tables[tag] = dv.getUint32(rec + 8);
  }
  const numberOfHMetrics = dv.getUint16(tables.hhea + 34);
  const longFormat = dv.getInt16(tables.head + 50) === 1;
  const metric = Math.min(gid, numberOfHMetrics - 1);
  const advance = dv.getUint16(tables.hmtx + 4 * metric);
  const lsb = gid < numberOfHMetrics
    ? dv.getInt16(tables.hmtx + 4 * gid + 2)
    : dv.getInt16(tables.hmtx + 4 * numberOfHMetrics + 2 * (gid - numberOfHMetrics));
  const loca = (i) => (longFormat ? dv.getUint32(tables.loca + 4 * i) : 2 * dv.getUint16(tables.loca + 2 * i));
  const at = tables.glyf + loca(gid);
  const xMin = dv.getInt16(at + 2);
  const xMax = dv.getInt16(at + 6);
  return { advance, lsb, xMin, xMax, rsb: advance - lsb - (xMax - xMin) };
}

const face = new hb.Face(new hb.Blob(fontBytes.buffer.slice(fontBytes.byteOffset, fontBytes.byteOffset + fontBytes.byteLength)));
const hbFont = new hb.Font(face);

/** Shape one line as the exporter does and return its glyph ids and total advance in font units. */
function shape(line) {
  const buffer = new hb.Buffer();
  buffer.addText(line);
  buffer.guessSegmentProperties();
  hb.shape(hbFont, buffer);
  const infos = buffer.getGlyphInfos();
  const positions = buffer.getGlyphPositions();
  return { gids: infos.map((i) => i.codepoint), advance: positions.reduce((s, p) => s + p.xAdvance, 0) };
}

// ---------------------------------------------------------------- PNG

function decodePng(bytes) {
  let at = 8;
  let header = null;
  const idat = [];
  while (at + 8 <= bytes.byteLength) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.subarray(at + 4, at + 8).toString("latin1");
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
    if (type === "IDAT") idat.push(body);
    if (type === "IEND") break;
    at += 12 + length;
  }
  if (header === null || header.depth !== 8 || header.interlace !== 0 || (header.color !== 2 && header.color !== 6)) {
    throw new Error("unsupported PNG");
  }
  const { width, height } = header;
  const bpp = header.color === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const rows = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? rows[y * stride + i - bpp] : 0;
      const b = y > 0 ? rows[(y - 1) * stride + i] : 0;
      const c = i >= bpp && y > 0 ? rows[(y - 1) * stride + i - bpp] : 0;
      let predictor = 0;
      if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rows[y * stride + i] = (src[i] + predictor) & 0xff;
    }
  }
  const pixel = (x, y) => {
    const o = y * stride + x * bpp;
    return [rows[o], rows[o + 1], rows[o + 2]];
  };
  return { width, height, rows, pixel };
}

/**
 * The headline's ink box in one frame: the leftmost and rightmost columns, and
 * the top and bottom rows, inside the headline's band on the board, holding
 * any pixel that is not exactly the board's colour. Anti-aliased edge pixels
 * count as ink, so this is the widest reading of the box.
 */
function inkBox(png) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let y = BAND.top; y <= BAND.bottom; y++) {
    for (let x = FACE.left + 4; x <= FACE.right - 4; x++) {
      const p = png.pixel(x, y);
      if (p[0] === BOARD[0] && p[1] === BOARD[1] && p[2] === BOARD[2]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return { left, right, top, bottom, width: right - left + 1 };
}

// ---------------------------------------------------------------- exports

function exportOnce(locale, run) {
  const out = join(OUT, `${locale.name}-${run}`);
  rmSync(out, { recursive: true, force: true });
  const args = ["bin/marey.mjs", "export", SCENE, "--format", "png", "--fps", "30", "--duration", DURATION, "--out", out];
  if (locale.values) args.push("--values", locale.values);
  const line = execFileSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" }).trim();
  const files = readdirSync(out).filter((f) => f.endsWith(".png")).sort();
  const frames = files.map((f) => readFileSync(join(out, f)));
  const sha = createHash("sha256");
  for (const f of frames) sha.update(f);
  const framesHash = /frames ([0-9a-f]{8})/.exec(line)?.[1] ?? "none";
  return { line, frames, sha256: sha.digest("hex"), framesHash };
}

const source = readFileSync(resolve(ROOT, SCENE), "utf8");
const results = [];

/**
 * Each headline as Chromium's text rasteriser sees it, at the size the
 * compiler gives it: its advance width (what PixiJS measures and centres
 * on), the ink bounds `measureText` reports, and the first and last column a
 * canvas rasterisation at origin 0 actually inks.
 */
async function rasterise(lines) {
  const browser = await chromium.launch({ args: [...EXPORT_LAUNCH_ARGS] });
  try {
    const page = await browser.newPage();
    return await page.evaluate(async ({ font, lines }) => {
      const bytes = Uint8Array.from(atob(font), (c) => c.charCodeAt(0));
      const face = new FontFace("JetBrains Mono", bytes.buffer);
      await face.load();
      document.fonts.add(face);
      return lines.map(({ name, text, size }) => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        const font = `${size}px 'JetBrains Mono', monospace`;
        ctx.font = font;
        const m = ctx.measureText(text);
        canvas.width = Math.ceil(m.width) + 4;
        canvas.height = Math.ceil(size * 1.5);
        ctx.font = font;
        ctx.textBaseline = "alphabetic";
        ctx.fillText(text, 0, Math.ceil(size * 1.1));
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let inkFrom = -1, inkTo = -1;
        for (let x = 0; x < canvas.width; x++) {
          for (let y = 0; y < canvas.height; y++) {
            if (data[(y * canvas.width + x) * 4 + 3] > 0) { if (inkFrom < 0) inkFrom = x; inkTo = x; break; }
          }
        }
        return { name, width: m.width, left: -m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, inkFrom, inkTo };
      });
    }, { font: fontBytes.toString("base64"), lines });
  } finally {
    await browser.close();
  }
}

const raster = new Map(
  (await rasterise(LOCALES.map((locale) => {
    const values = locale.values ? JSON.parse(readFileSync(resolve(ROOT, locale.values), "utf8")) : {};
    const ir = compile(source, locale.values ? { values } : undefined).ir;
    return { name: locale.name, text: ir.registry["scene.headline"].props.content, size: ir.registry["scene.headline"].props.fontSize };
  }))).map((r) => [r.name, r]),
);
for (const r of raster.values()) {
  console.log(`${r.name}  rasteriser: advance ${r.width}, ink bounds ${r.left}..${r.right}, inked columns ${r.inkFrom}..${r.inkTo}`);
}

for (const locale of LOCALES) {
  const values = locale.values ? JSON.parse(readFileSync(resolve(ROOT, locale.values), "utf8")) : {};
  const title = values.title ?? /let title = "([^"]*)"/.exec(source)[1];

  const runs = [exportOnce(locale, 1), exportOnce(locale, 2)];
  console.log(`${locale.name}  run 1: ${runs[0].line}`);
  console.log(`${locale.name}  run 2: ${runs[1].line}`);
  check(runs[0].sha256 === runs[1].sha256, `${locale.name}: the repeated export is byte-identical (sha256 ${runs[0].sha256.slice(0, 16)})`);
  check(
    runs[0].frames.length === runs[1].frames.length && runs[0].frames.every((f, i) => f.equals(runs[1].frames[i])),
    `${locale.name}: every one of the ${runs[0].frames.length} frames repeats byte for byte`,
  );

  // The compiler's size for the headline, read from the IR the library builds.
  const compiled = compile(source, locale.values ? { values } : undefined);
  if (!compiled.ir) throw new Error(`${locale.name}: did not compile: ${JSON.stringify(compiled.errors)}`);
  const headline = compiled.ir.registry["scene.headline"];
  const irSize = headline.props.fontSize;

  // The prediction, from the font file: the sum of the code points' hmtx
  // advances at the declared size (spec §3.2), then §3.1's formula.
  const advanceUnits = [...title].reduce((s, ch) => s + advances.get(ch.codePointAt(0)), 0);
  const measured = (advanceUnits * HEADLINE.fontSize) / unitsPerEm;
  const predicted = measured > HEADLINE.maxWidth ? (HEADLINE.fontSize * HEADLINE.maxWidth) / measured : HEADLINE.fontSize;
  check(
    irSize === predicted,
    `${locale.name}: "${title}" is ${[...title].length} code points, ${advanceUnits} units, ${measured} px at ${HEADLINE.fontSize}; ` +
      `predicted size ${predicted}, IR fontSize ${irSize}`,
  );

  // The second text, the opening hours (`text opening`, fontSize 26, the same
  // maxWidth): it fits in every language, so the IR keeps 26. Its wording
  // ("à", "ö") is shaped too, since only the values files hold it.
  const hours = values.hours ?? /let hours = "([^"]*)"/.exec(source)[1];
  const hoursUnits = [...hours].reduce((s, ch) => s + advances.get(ch.codePointAt(0)), 0);
  const hoursMeasured = (hoursUnits * 26) / unitsPerEm;
  const hoursPredicted = hoursMeasured > HEADLINE.maxWidth ? (26 * HEADLINE.maxWidth) / hoursMeasured : 26;
  const hoursIr = compiled.ir.registry["scene.opening"].props.fontSize;
  check(hoursIr === hoursPredicted, `${locale.name}: "${hours}" is ${hoursMeasured} px at 26; predicted size ${hoursPredicted}, IR fontSize ${hoursIr}`);
  const hoursShaped = shape(hours).advance;
  check(hoursShaped === hoursUnits, `${locale.name}: HarfBuzz's shaped advance of the hours ${hoursShaped} units equals the hmtx sum ${hoursUnits}`);

  // The ink the font predicts at the drawn size: the shaped advance, less the
  // first glyph's left side bearing and the last glyph's right side bearing.
  const shaped = shape(title);
  check(shaped.advance === advanceUnits, `${locale.name}: HarfBuzz's shaped advance ${shaped.advance} units equals the hmtx sum ${advanceUnits}`);
  const first = glyphMetrics(shaped.gids[0]);
  const last = glyphMetrics(shaped.gids[shaped.gids.length - 1]);
  const scale = irSize / unitsPerEm;
  const inkPredicted = (shaped.advance - first.lsb - last.rsb) * scale;
  const overhang = (Math.max(0, -first.lsb) + Math.max(0, -last.rsb)) * scale;
  const bound = HEADLINE.maxWidth + overhang;

  const lastFrame = decodePng(runs[0].frames[runs[0].frames.length - 1]);
  const box = inkBox(lastFrame);
  const pixelSha = createHash("sha256").update(lastFrame.rows).digest("hex");
  console.log(
    `${locale.name}  first glyph ${shaped.gids[0]} lsb ${first.lsb} (advance ${first.advance}, glyf x ${first.xMin}..${first.xMax}); ` +
      `last glyph ${shaped.gids[shaped.gids.length - 1]} rsb ${last.rsb} (advance ${last.advance}, lsb ${last.lsb}, glyf x ${last.xMin}..${last.xMax})`,
  );
  check(
    box.width <= bound,
    `${locale.name}: ink box x ${box.left}..${box.right}, y ${box.top}..${box.bottom}: ${box.width} px wide <= maxWidth ${HEADLINE.maxWidth} + overhang ${overhang} = ${bound}`,
  );
  const ras = raster.get(locale.name);
  check(
    ras.inkFrom >= Math.floor(ras.left) && ras.inkTo <= Math.ceil(ras.right) - 1,
    `${locale.name}: the rasteriser inks texture columns ${ras.inkFrom}..${ras.inkTo}, inside its reported ink bounds ${ras.left}..${ras.right}`,
  );
  const low = Math.floor(inkPredicted);
  const high = ras.inkTo - ras.inkFrom + 2;
  const x0 = HEADLINE.x - ras.width / 2;
  check(
    box.width >= low && box.width <= high,
    `${locale.name}: ink width ${box.width} px; outline ink ${inkPredicted.toFixed(3)} px, texture inked columns ${ras.inkFrom}..${ras.inkTo}, ` +
      `texture left edge at x ${x0.toFixed(4)}: allowed ${low}..${high} (${high - box.width} under the upper bound)`,
  );
  results.push({ locale: locale.name, sha256: runs[0].sha256, pixelSha, framesHash: runs[0].framesHash, frames: runs[0].frames });
}

// ---------------------------------------------------------------- across languages

const distinct = new Set(results.map((r) => r.sha256));
check(distinct.size === 3, `three distinct PNG exports: ${results.map((r) => `${r.locale} ${r.sha256.slice(0, 16)}`).join(", ")}`);
const distinctPixels = new Set(results.map((r) => r.pixelSha));
check(distinctPixels.size === 3, `three distinct decoded last frames: ${results.map((r) => `${r.locale} ${r.pixelSha.slice(0, 16)}`).join(", ")}`);
for (let i = 0; i < results.length; i++) {
  for (let j = i + 1; j < results.length; j++) {
    const a = results[i];
    const b = results[j];
    const differing = a.frames.filter((f, k) => !f.equals(b.frames[k])).length;
    console.log(`      ${a.locale} vs ${b.locale}: ${differing} of ${a.frames.length} frames differ`);
  }
}
console.log(`      frames hash (object state only, not gated): ${results.map((r) => `${r.locale} ${r.framesHash}`).join(", ")}`);

console.log(failures.length === 0 ? "locale-check: all passed" : `locale-check: ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
