/**
 * `npm run check:export`: `marey export`'s driver over every canonical scene
 * and format (spec Phase 6 §9.2).
 *
 * Default mode (CI; needs the built export page and CLI bundle, and the pinned
 * Chromium, but no dev server):
 * - every scene in `SCENES`, in every format in `FORMATS`, is exported twice
 *   through `exportScene`, each call launching its own browser. The two runs
 *   must give the same `hash` (the sampler's `hashFrames`, simulation state
 *   rather than pixels) and, for every format in `BYTE_GATED_FORMATS`, the
 *   same SHA-256 of the output; mp4's SHA-256 identity is reported, not
 *   gated (see that constant). For png the number of frames received must
 *   equal `frameCount`;
 * - the size is checked against the bytes, not only against what the page
 *   reports: png frames and the APNG by their IHDR, the Lottie document by its
 *   `w`/`h`, the C header by its scene's `.width`/`.height`, all at the
 *   scene's size; webm and mp4 by the coded size
 *   mediabunny reads from the container, at exactly twice the scene's size
 *   (`VIDEO_SCALE`);
 * - the variant rows (Phase 10C): `values-variant` exported with `--set`'s
 *   value and `reduced-variant` exported with `--motion reduced`, each in every
 *   format. A row passes only when its export differs from the same scene
 *   exported with no options, repeats byte for byte (mp4 on its frame hash),
 *   carries the same frame hash as the variant's png export, and shows the
 *   variant in the output itself (`checkVariantContent`). Dropping `values` or
 *   `motion` anywhere on the path from the CLI to the encoder turns the rows
 *   of that format red, because the scene is then exported as written;
 * - a C header (`c`) must also report its counts, and a scene with physics
 *   (`compound-logo`) must carry at least one track while the others carry
 *   none (Phase 10D spec §2);
 * - the font refusal (5C deferral 14): `bar-chart` as png with the font
 *   request aborted must reject with a message that starts with
 *   `[EXPORT_FONT_UNAVAILABLE]`.
 *
 * `--compare-seams` (before merge; needs `npx vite --port 5199 --strictPort`):
 * for each scene, the CLI's png frames, APNG file, Lottie text and WebM file
 * must equal, byte for byte, what the app's dev seams produce in a Chromium
 * launched with the same `EXPORT_LAUNCH_ARGS`, and every `hash` a seam
 * reports must equal the CLI's. The APNG seam reports no `hash`, so for apng
 * the file bytes are the whole comparison. mp4 is compared with
 * `__mareyExportVideo({ container: "mp4" })` on the frame `hash`, the coded
 * width and height and the frame count, not on bytes: WebCodecs' H.264 is not
 * byte-identical between runs (R47), so a byte gate would fail by
 * construction. The line reports both SHA-256s and whether they happen to be
 * equal, without gating on them.
 *
 * Every case prints one line; the exit code is 1 if any case failed.
 *
 * Usage:
 *   npm run build:export-page && npm run build:cli
 *   node tools/cli-check/export-matrix.mjs                     # default mode
 *   node tools/cli-check/export-matrix.mjs --only reduced-variant  # rows whose label contains the text
 *   node tools/cli-check/export-matrix.mjs --compare-seams [--url http://localhost:5199]
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { EXPORT_LAUNCH_ARGS, cIdentifier, exportScene } from "../../dist/cli/marey.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * The four canonical scenes, with the size each declares in its own
 * `scene { size: ... }`. The size is written here rather than read back from
 * an export, so every size assertion below has a value no export produced.
 */
const SCENES = [
  { name: "bar-chart", path: "eval/scenes-3b/bar-chart.marey", width: 800, height: 600, physics: false },
  { name: "radial-dots", path: "eval/scenes-3b/radial-dots.marey", width: 800, height: 600, physics: false },
  { name: "compound-logo", path: "eval/scenes-3b/compound-logo.marey", width: 800, height: 600, physics: true },
  { name: "timeline-ticks", path: "eval/scenes-3b/timeline-ticks.marey", width: 800, height: 600, physics: false },
];

const FORMATS = ["png", "apng", "webm", "mp4", "lottie", "c"];

/**
 * One export's request. A C header is named after its output file, which the
 * matrix never writes, so it names each as `marey export --out <scene>.h`
 * would.
 */
function requestFor(scene, format, source) {
  const request = { source, format, fps: FPS, durationSeconds: null };
  return format === "c" ? { ...request, identifier: cIdentifier(`${scene.name}.h`) } : request;
}

/**
 * The two variant scenes (Phase 10C), 200x150 each, and the option each is
 * exported with. `accent` is `#38bdf8` in the source and `#ff8800` here.
 */
const VARIANT_ACCENT = "#ff8800";
const VARIANTS = [
  {
    name: "values-variant",
    path: "tools/cli-check/scenes/values-variant.marey",
    width: 200,
    height: 150,
    options: { values: { accent: VARIANT_ACCENT } },
  },
  {
    name: "reduced-variant",
    path: "tools/cli-check/scenes/reduced-variant.marey",
    width: 200,
    height: 150,
    options: { motion: "reduced" },
  },
];

/**
 * The formats whose two runs must give byte-identical output. mp4 is not one
 * of them while it is encoded through WebCodecs: that H.264 path is not
 * byte-identical between runs (the compressed bitstream differs, and the
 * muxer writes each export's wall-clock time into `mvhd`, `tkhd` and `mdhd`),
 * which is the standing rule R47 in `docs/architecture/renderer.md`, "The
 * container determinism asymmetry". Like `video-check.mjs`, this check
 * reports mp4's byte identity on its line and gates mp4 on its frame `hash`
 * and its size instead. An mp4 encoder that is byte-identical belongs in this
 * set.
 */
const BYTE_GATED_FORMATS = new Set(["png", "apng", "webm", "lottie", "c"]);

/** The button's rate and the CLI's default (`EXPORT_FPS`, `src/compiler/export/exportDefaults.ts`). */
const FPS = 30;

/** Video is coded at twice the scene's size (`VIDEO_SCALE`, `src/compiler/export/videoContract.ts`). */
const VIDEO_SCALE = 2;

/** The path the export page loads its font from (`EXPORT_FONT_URL` in `exportFonts.ts`). */
const FONT_PATH = "/fonts/JetBrainsMono-Regular.ttf";

const readScene = (scene) => readFileSync(resolve(ROOT, scene.path), "utf8");

/** Over the frames in index order for png, as `marey export` hashes what it writes. */
function sha256Of(result) {
  const sha = createHash("sha256");
  if (result.frames !== null) for (const frame of result.frames) sha.update(frame);
  else if (result.file !== null) sha.update(result.file);
  return sha.digest("hex");
}

/** A PNG's size from its IHDR: signature, IHDR's length and type, then width and height big-endian. */
function pngSize(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = "89504e470d0a1a0a";
  if (buf.byteLength < 24 || buf.subarray(0, 8).toString("hex") !== signature) return null;
  if (buf.subarray(12, 16).toString("latin1") !== "IHDR") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** The coded size of the container's video track, read by mediabunny's demuxer. */
async function videoSize(bytes) {
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    return track === null ? null : { width: track.codedWidth, height: track.codedHeight };
  } finally {
    input.dispose();
  }
}

/** A C99 hex floating constant as `hexFloat` (`cHeader.ts`) writes it, read back exactly; NaN otherwise. */
function parseHexFloat(text) {
  const m = /^(-?)0x([01])(?:\.([0-9a-f]+))?p([+-]\d+)$/.exec(text);
  if (!m) return NaN;
  const view = new DataView(new ArrayBuffer(8));
  const exponent = m[2] === "1" ? Number(m[4]) + 1023 : 0;
  let bits = (BigInt(exponent) << 52n) | BigInt(`0x${(m[3] ?? "").padEnd(13, "0")}`);
  if (m[1] === "-") bits |= 1n << 63n;
  view.setBigUint64(0, bits);
  return view.getFloat64(0);
}

/** The `.width`/`.height` of the header's `marey_scene` initializer; null when it has none. */
function headerSize(bytes) {
  const text = Buffer.from(bytes).toString("utf8");
  const m = /static const marey_scene \w+ = \{[\s\S]*?\.width = (\S+), \.height = (\S+),/.exec(text);
  return m === null ? null : { width: parseHexFloat(m[1]), height: parseHexFloat(m[2]) };
}

const sizeText = (s) => (s === null ? "unreadable" : `${s.width}x${s.height}`);
const sameSize = (a, b) => a !== null && b !== null && a.width === b.width && a.height === b.height;

/**
 * Each size the bytes say, for one result. Bytes that cannot be read at all
 * give `null`, reported as "unreadable" on the case's line, so one malformed
 * file fails its case without stopping the rest of the matrix.
 */
async function sizesInBytes(format, result) {
  switch (format) {
    case "png":
      return result.frames.map(pngSize);
    case "apng":
      return [pngSize(result.file)];
    case "lottie": {
      try {
        const doc = JSON.parse(Buffer.from(result.file).toString("utf8"));
        return [{ width: doc.w, height: doc.h }];
      } catch {
        return [null];
      }
    }
    case "webm":
    case "mp4":
      return [await videoSize(result.file).catch(() => null)];
    case "c":
      return [headerSize(result.file)];
  }
}

/** What one result must satisfy on its own: its frame count and its size. */
async function checkOne(format, scene, result, label) {
  const problems = [];
  if (format === "png") {
    if (result.frames === null || result.frames.length !== result.frameCount) {
      problems.push(`${label}: ${result.frames?.length ?? "no"} frames received, frameCount ${result.frameCount}`);
      return problems;
    }
  } else if (result.file === null) {
    problems.push(`${label}: no file`);
    return problems;
  }

  const scale = format === "webm" || format === "mp4" ? VIDEO_SCALE : 1;
  const expected = { width: scene.width * scale, height: scene.height * scale };
  if (!sameSize(result, expected)) {
    problems.push(`${label}: reported ${sizeText(result)}, expected ${sizeText(expected)}`);
  }
  const sizes = await sizesInBytes(format, result);
  const wrong = sizes.findIndex((s) => !sameSize(s, expected));
  if (wrong >= 0) {
    const where = format === "png" ? `frame ${wrong}'s IHDR` : format === "lottie" ? "w/h" : format === "c" ? "scene size" : "bytes";
    problems.push(`${label}: ${where} ${sizeText(sizes[wrong])}, expected ${sizeText(expected)}`);
  }
  if (format === "c") {
    const c = result.counts;
    if (c === null) problems.push(`${label}: no counts`);
    else if (scene.physics !== undefined && (c.tracks > 0) !== scene.physics) {
      problems.push(`${label}: ${c.tracks} tracks, but the scene ${scene.physics ? "has" : "has no"} physics`);
    }
  }
  return problems;
}

/** A C header's counts, for its line. */
const countsText = (result) =>
  result.counts === null
    ? ""
    : `  objects ${result.counts.objects} animations ${result.counts.animations} steps ${result.counts.steps} tracks ${result.counts.tracks} baked ${result.counts.bakedFrames}`;

async function runCase(scene, format) {
  const source = readScene(scene);
  const started = Date.now();
  const runs = [];
  try {
    for (let i = 0; i < 2; i++) {
      runs.push(await exportScene(requestFor(scene, format, source)));
    }
  } catch (e) {
    return { ok: false, ms: Date.now() - started, detail: `export ${runs.length + 1} threw: ${e.message}` };
  }
  const ms = Date.now() - started;
  const [a, b] = runs;
  const [shaA, shaB] = runs.map(sha256Of);

  const problems = [
    ...(await checkOne(format, scene, a, "run 1")),
    ...(await checkOne(format, scene, b, "run 2")),
  ];
  const bytes = shaA === shaB ? "sha256 identical" : `sha256 differs: ${shaA.slice(0, 16)} vs ${shaB.slice(0, 16)}`;
  let note = "";
  if (BYTE_GATED_FORMATS.has(format)) {
    if (shaA !== shaB) problems.push(bytes);
  } else {
    note = `  ${bytes} (reported, not gated: R47)`;
  }
  if (a.hash !== b.hash) problems.push(`hash differs: ${a.hash} vs ${b.hash}`);

  const detail =
    `${a.frameCount} frames  ${sizeText(a)}  sha256 ${shaA.slice(0, 16)}  frames ${a.hash}${note}${countsText(a)}` +
    (problems.length > 0 ? `  | ${problems.join("; ")}` : "");
  return { ok: problems.length === 0, ms, detail };
}

// ---------------------------------------------------------------------------
// The variant rows

/**
 * Decodes a PNG's first image (an APNG's default image is its first frame) to
 * 8-bit RGBA rows. Handles colour types 2 and 6, 8 bits, no interlace, every
 * filter: all the exporter writes. `null` for anything else.
 */
function decodePng(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (pngSize(bytes) === null) return null;
  let at = 8;
  let header = null;
  const idat = [];
  while (at + 8 <= buf.byteLength) {
    const length = buf.readUInt32BE(at);
    const type = buf.subarray(at + 4, at + 8).toString("latin1");
    const body = buf.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
    if (type === "IDAT") idat.push(body);
    if (type === "IEND") break;
    at += 12 + length;
  }
  if (header === null || header.depth !== 8 || header.interlace !== 0 || (header.color !== 2 && header.color !== 6)) return null;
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
  return { width, height, pixel };
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgbText = (rgb) => `rgb(${rgb.join(",")})`;
const sameRgb = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The x of the middle of the ball's extent in one decoded frame of
 * `reduced-variant`: the span of pixels that differ from the background,
 * read off row 75, the ball's row. `null` when there is no ball.
 */
function ballCentre(image) {
  const background = hexToRgb("#101820");
  let lo = Infinity;
  let hi = -Infinity;
  for (let x = 0; x < image.width; x++) {
    if (!sameRgb(image.pixel(x, 75), background)) {
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
  }
  return hi < lo ? null : (lo + hi + 1) / 2;
}

/** A Lottie document's layer by name. */
const layerOf = (doc, name) => doc.layers.find((l) => l.nm === name);
const fillOf = (layer) => layer.shapes.find((s) => s.ty === "fl");
/** The keyframes' values of a Lottie property, or its one static value. */
const valuesOf = (prop) => (prop.a === 1 ? prop.k.map((k) => k.s) : [prop.k]);
const rgb01 = (hex) => hexToRgb(hex).map((n) => n / 255);

/**
 * What the output itself shows of the variant, beside the frame hash every
 * format is gated on. Returns the problems found, and the same facts for the
 * default export so a check that passes on both would show.
 *
 * - `values-variant`, png and apng: the box's centre pixel in the first image
 *   is the set colour (and the source's colour in the default export); png
 *   also the dot's pixel in the last frame, which the colour animation
 *   reaches. Lottie: the box's fill and the dot's last colour keyframe.
 * - `reduced-variant`, png: the ball's centre in every frame is its start or
 *   its end and never between, while the default export does pass between.
 *   Lottie: every keyframe of the position track is the start or the end.
 *   (The track is a linear ramp between frames 0 and 1, so a player drawing
 *   between frames shows an intermediate position: the encoder samples at
 *   frame times and cannot tell a cut from a one-frame move. Reported in the
 *   Phase 10C notes, not gated here.)
 * - webm and mp4: no decoder runs in Node, so these rows are gated on the
 *   frame hash and, for webm, on the bytes differing from the default's.
 * - c: `values-variant`'s header holds the set colour as an integer
 *   (`0xff8800`) and the default's does not; `reduced-variant`'s holds a
 *   `cut` easing and the default's does not.
 */
function checkVariantContent(variant, format, variantRun, defaultRun) {
  const problems = [];
  const accent = hexToRgb(VARIANT_ACCENT);
  const source = hexToRgb("#38bdf8");
  if (variant.name === "values-variant") {
    if (format === "png" || format === "apng") {
      const first = (run) => decodePng(format === "png" ? run.frames[0] : run.file);
      const a = first(variantRun);
      const d = first(defaultRun);
      if (a === null || d === null) return ["a png could not be decoded"];
      const got = a.pixel(60, 75);
      const was = d.pixel(60, 75);
      if (!sameRgb(got, accent)) problems.push(`box pixel ${rgbText(got)}, expected ${rgbText(accent)}`);
      if (!sameRgb(was, source)) problems.push(`default box pixel ${rgbText(was)}, expected ${rgbText(source)}`);
      if (format === "png") {
        const last = decodePng(variantRun.frames[variantRun.frames.length - 1]);
        const dot = last === null ? null : last.pixel(150, 75);
        if (dot === null || !sameRgb(dot, accent)) problems.push(`last frame's dot pixel ${dot === null ? "unreadable" : rgbText(dot)}, expected ${rgbText(accent)}`);
      }
    } else if (format === "lottie") {
      const read = (run) => JSON.parse(Buffer.from(run.file).toString("utf8"));
      const a = read(variantRun);
      const d = read(defaultRun);
      const box = valuesOf(fillOf(layerOf(a, "box")).c)[0];
      const boxDefault = valuesOf(fillOf(layerOf(d, "box")).c)[0];
      if (!sameRgb(box, rgb01(VARIANT_ACCENT))) problems.push(`box fill ${JSON.stringify(box)}, expected ${JSON.stringify(rgb01(VARIANT_ACCENT))}`);
      if (!sameRgb(boxDefault, rgb01("#38bdf8"))) problems.push(`default box fill ${JSON.stringify(boxDefault)}`);
      const dots = valuesOf(fillOf(layerOf(a, "dot")).c);
      const dotEnd = dots[dots.length - 1];
      if (!sameRgb(dotEnd, rgb01(VARIANT_ACCENT))) problems.push(`dot's last colour ${JSON.stringify(dotEnd)}, expected ${JSON.stringify(rgb01(VARIANT_ACCENT))}`);
    }
    if (format === "c") {
      const has = (run) => Buffer.from(run.file).toString("utf8").includes(".color = 0xff8800");
      if (!has(variantRun)) problems.push("the header does not hold the set colour 0xff8800");
      if (has(defaultRun)) problems.push("the default header holds 0xff8800, so this check could not fail");
    }
  } else if (variant.name === "reduced-variant") {
    if (format === "c") {
      const cut = (run) => Buffer.from(run.file).toString("utf8").includes("MAREY_EASE_CUT");
      if (!cut(variantRun)) problems.push("the header holds no cut easing");
      if (cut(defaultRun)) problems.push("the default header holds a cut easing, so this check could not fail");
    }
    const START = 30;
    const END = 170;
    const between = (x) => x !== START && x !== END;
    if (format === "png") {
      const centres = (run) => run.frames.map((f) => ballCentre(decodePng(f)));
      const reduced = centres(variantRun);
      const full = centres(defaultRun);
      if (reduced.some((x) => x === null)) problems.push("a reduced frame has no ball");
      const stray = reduced.findIndex((x) => x !== null && Math.abs(x - START) > 1 && Math.abs(x - END) > 1);
      if (stray >= 0) problems.push(`reduced frame ${stray} has the ball at x ${reduced[stray]}, between ${START} and ${END}`);
      if (!full.some((x) => x !== null && Math.abs(x - START) > 1 && Math.abs(x - END) > 1)) {
        problems.push("the default export never takes an intermediate position, so this check could not fail");
      }
    } else if (format === "lottie") {
      const x = (run) => valuesOf(JSON.parse(Buffer.from(run.file).toString("utf8")).layers.find((l) => l.nm === "ball").ks.p.x).map((v) => v[0] ?? v);
      const reduced = x(variantRun);
      if (reduced.some(between)) problems.push(`position keyframes ${JSON.stringify(reduced)} include a value between ${START} and ${END}`);
      if (!x(defaultRun).some(between)) problems.push("the default export has no intermediate position keyframe, so this check could not fail");
    }
  }
  return problems;
}

async function runVariantCase(variant, format, cache) {
  const source = readFileSync(resolve(ROOT, variant.path), "utf8");
  const request = requestFor(variant, format, source);
  const started = Date.now();
  const runs = [];
  let plain;
  try {
    plain = await exportScene(request);
    for (let i = 0; i < 2; i++) runs.push(await exportScene({ ...request, ...variant.options }));
  } catch (e) {
    return { ok: false, ms: Date.now() - started, detail: `export threw: ${e.message}` };
  }
  const ms = Date.now() - started;
  const [a, b] = runs;
  const [shaA, shaB, shaPlain] = [a, b, plain].map(sha256Of);

  const problems = [
    ...(await checkOne(format, variant, a, "run 1")),
    ...(await checkOne(format, variant, b, "run 2")),
  ];
  if (BYTE_GATED_FORMATS.has(format) && shaA !== shaB) problems.push(`sha256 differs between runs: ${shaA.slice(0, 16)} vs ${shaB.slice(0, 16)}`);
  if (a.hash !== b.hash) problems.push(`hash differs between runs: ${a.hash} vs ${b.hash}`);
  if (a.hash === plain.hash) problems.push(`hash ${a.hash} equals the default export's: the option did not reach the sampler`);
  if (BYTE_GATED_FORMATS.has(format) && shaA === shaPlain) problems.push("output bytes equal the default export's");
  // One variant, one sampler: every format of it hashes the same frames.
  const key = variant.name;
  if (format === "png") cache.set(key, a.hash);
  else if (cache.get(key) !== undefined && cache.get(key) !== a.hash) problems.push(`hash ${a.hash} differs from the png export's ${cache.get(key)}`);
  problems.push(...checkVariantContent(variant, format, a, plain));

  const detail =
    `${a.frameCount} frames  ${sizeText(a)}  sha256 ${shaA.slice(0, 16)}  frames ${a.hash} (default ${plain.hash})` +
    (problems.length > 0 ? `  | ${problems.join("; ")}` : "");
  return { ok: problems.length === 0, ms, detail };
}

async function runFontAbort() {
  const scene = SCENES.find((s) => s.name === "bar-chart");
  const started = Date.now();
  const code = "[EXPORT_FONT_UNAVAILABLE]";
  try {
    await exportScene({
      source: readScene(scene),
      format: "png",
      fps: FPS,
      durationSeconds: null,
      abortPaths: [FONT_PATH],
    });
    return { ok: false, ms: Date.now() - started, detail: `resolved; expected a rejection starting ${code}` };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const ok = message.startsWith(code);
    return { ok, ms: Date.now() - started, detail: ok ? message : `rejected with: ${message}` };
  }
}

function printLine(label, result) {
  const seconds = (result.ms / 1000).toFixed(1).padStart(6);
  console.log(`${result.ok ? "ok  " : "FAIL"}  ${label.padEnd(28)} ${seconds} s  ${result.detail}`);
}

/** `--only <text>`: run only the rows whose label contains the text. */
const onlyIndex = process.argv.indexOf("--only");
const only = onlyIndex >= 0 ? process.argv[onlyIndex + 1] : "";
const wanted = (label) => label.includes(only);

async function defaultMode() {
  let failed = 0;
  for (const scene of SCENES) {
    for (const format of FORMATS) {
      if (!wanted(`${scene.name} ${format}`)) continue;
      const result = await runCase(scene, format);
      printLine(`${scene.name} ${format}`, result);
      if (!result.ok) failed++;
    }
  }
  const variantHashes = new Map();
  for (const variant of VARIANTS) {
    for (const format of FORMATS) {
      if (!wanted(`${variant.name} ${format}`)) continue;
      const result = await runVariantCase(variant, format, variantHashes);
      printLine(`${variant.name} ${format}`, result);
      if (!result.ok) failed++;
    }
  }
  if (wanted("bar-chart png, font aborted")) {
    const font = await runFontAbort();
    printLine(`bar-chart png, font aborted`, font);
    if (!font.ok) failed++;
  }
  return failed;
}

// ---------------------------------------------------------------------------
// --compare-seams

const base64Bytes = (b64) => Buffer.from(b64, "base64");

/** Byte equality, and the first differing offset when there is one. */
function compareBytes(cli, seam) {
  const a = Buffer.from(cli.buffer, cli.byteOffset, cli.byteLength);
  if (a.equals(seam)) return null;
  const n = Math.min(a.byteLength, seam.byteLength);
  let at = 0;
  while (at < n && a[at] === seam[at]) at++;
  return `CLI ${a.byteLength} B, seam ${seam.byteLength} B, first difference at byte ${at}`;
}

/** Calls one dev seam in a fresh page of the app, as the visual checks do. */
async function callSeam(browser, url, source, format) {
  const { default: LZString } = await import("lz-string");
  const { seam, call } = SEAM_CALLS[format];
  const page = await browser.newPage();
  try {
    await page.goto(`${url}/#code=${LZString.compressToEncodedURIComponent(source)}`, {
      waitUntil: "load",
      timeout: 60_000,
    });
    // `main.tsx` installs the seams through a dynamic import in dev mode.
    await page.waitForFunction((name) => typeof window[name] === "function", seam, { timeout: 20_000 });
    return await page.evaluate(call, { source, fps: FPS });
  } finally {
    await page.close();
  }
}

// Each `call` runs inside the page. Base64 and strings cross `page.evaluate`
// exactly; the Lottie document is stringified in the page, as the button does.
const SEAM_CALLS = {
  png: {
    seam: "__mareyExportPng",
    call: async ({ source, fps }) => {
      const r = await window.__mareyExportPng(source, { fps });
      return { frames: r.frames, hash: r.hash, frameCount: r.frameCount, width: r.width, height: r.height };
    },
  },
  apng: {
    seam: "__mareyExportApng",
    call: async ({ source, fps }) => {
      const r = await window.__mareyExportApng(source, { fps, withReferenceCapture: false });
      return { file: r.apng, frameCount: r.frameCount };
    },
  },
  lottie: {
    seam: "__mareyExportLottie",
    call: async ({ source, fps }) => {
      const r = await window.__mareyExportLottie(source, { fps });
      return { text: JSON.stringify(r.doc), hash: r.hash, frameCount: r.frameCount };
    },
  },
  mp4: {
    seam: "__mareyExportVideo",
    call: async ({ source, fps }) => {
      const r = await window.__mareyExportVideo(source, { container: "mp4", fps, withReferenceFrames: false });
      return { file: r.video, hash: r.hash, frameCount: r.frameCount, width: r.width, height: r.height };
    },
  },
  webm: {
    seam: "__mareyExportVideo",
    call: async ({ source, fps }) => {
      const r = await window.__mareyExportVideo(source, { container: "webm", fps, withReferenceFrames: false });
      return {
        file: r.video,
        hash: r.hash,
        frameCount: r.frameCount,
        width: r.width,
        height: r.height,
        encoderConfigs: r.encoderConfigs,
      };
    },
  },
};

async function compareCase(browser, url, scene, format) {
  const source = readScene(scene);
  const started = Date.now();
  let cli;
  let seam;
  try {
    cli = await exportScene({ source, format, fps: FPS, durationSeconds: null });
  } catch (e) {
    return { ok: false, ms: Date.now() - started, detail: `CLI export threw: ${e.message}` };
  }
  try {
    seam = await callSeam(browser, url, source, format);
  } catch (e) {
    return { ok: false, ms: Date.now() - started, detail: `seam threw: ${e.message}` };
  }
  const ms = Date.now() - started;

  const problems = [];
  let mp4Note = "";
  if (seam.frameCount !== cli.frameCount) problems.push(`frameCount CLI ${cli.frameCount}, seam ${seam.frameCount}`);
  if (seam.hash !== undefined && seam.hash !== cli.hash) problems.push(`hash CLI ${cli.hash}, seam ${seam.hash}`);
  if (seam.width !== undefined && !sameSize(cli, seam)) problems.push(`size CLI ${sizeText(cli)}, seam ${sizeText(seam)}`);

  if (format === "png") {
    if (seam.frames.length !== cli.frames.length) {
      problems.push(`CLI ${cli.frames.length} frames, seam ${seam.frames.length}`);
    }
    const differing = [];
    for (let i = 0; i < Math.min(seam.frames.length, cli.frames.length); i++) {
      if (compareBytes(cli.frames[i], base64Bytes(seam.frames[i])) !== null) differing.push(i);
    }
    if (differing.length > 0) {
      problems.push(`${differing.length} frame(s) differ, first ${differing.slice(0, 5).join(", ")}`);
    }
  } else if (format === "lottie") {
    const diff = compareBytes(cli.file, Buffer.from(seam.text, "utf8"));
    if (diff !== null) problems.push(`Lottie text differs: ${diff}`);
  } else if (format === "mp4") {
    // Gated on hash, size and frame count above; the bytes are reported only.
    const seamSha = createHash("sha256").update(base64Bytes(seam.file)).digest("hex");
    mp4Note = `  seam sha256 ${seamSha.slice(0, 16)}  bytes ${seamSha === sha256Of(cli) ? "equal" : "differ"} (reported, not gated)`;
  } else {
    const diff = compareBytes(cli.file, base64Bytes(seam.file));
    if (diff !== null) problems.push(`file differs: ${diff}`);
  }

  if (format === "webm" && problems.length > 0) {
    problems.push(`seam encoderConfigs ${JSON.stringify(seam.encoderConfigs)}`);
  }

  const bytes = format === "png" ? cli.frames.reduce((n, f) => n + f.byteLength, 0) : cli.file.byteLength;
  const hash = seam.hash === undefined ? "seam reports no hash" : `frames ${cli.hash}`;
  const detail =
    `${cli.frameCount} frames  ${bytes} B  sha256 ${sha256Of(cli).slice(0, 16)}  ${hash}${mp4Note}` +
    (problems.length > 0 ? `  | ${problems.join("; ")}` : "  equal");
  return { ok: problems.length === 0, ms, detail };
}

async function compareSeamsMode() {
  const urlIndex = process.argv.indexOf("--url");
  const url = urlIndex >= 0 ? process.argv[urlIndex + 1] : "http://localhost:5199";
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ args: [...EXPORT_LAUNCH_ARGS] });
  let failed = 0;
  try {
    for (const scene of SCENES) {
      for (const format of ["png", "apng", "lottie", "webm", "mp4"]) {
        const result = await compareCase(browser, url, scene, format);
        printLine(`${scene.name} ${format}`, result);
        if (!result.ok) failed++;
      }
    }
  } finally {
    await browser.close();
  }
  return failed;
}

const started = Date.now();
const compare = process.argv.includes("--compare-seams");
const failed = compare ? await compareSeamsMode() : await defaultMode();
const total = ((Date.now() - started) / 1000).toFixed(1);
console.log(`\n${compare ? "compare-seams" : "matrix"}: ${failed === 0 ? "all passed" : `${failed} failed`}  (${total} s)`);
process.exitCode = failed === 0 ? 0 : 1;
