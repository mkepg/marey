/**
 * `npm run check:c-pixels`: the reference rasteriser's frames against the
 * browser's (Phase 10D spec §5.3).
 *
 * For every tracked `.marey` file that compiles and has no text, one export
 * session writes the scene twice at 30 fps for 4 s: `--format png`, the
 * browser's frames, and `--format c`, the header. The header is built into
 * `marey_play`, which plays it and draws frames 0, 30, 60 and 90 (seconds 0,
 * 1, 2 and 3) with `runtime/c/marey_raster.c` into PNGs. Each pair is
 * compared with the metric fixed in the spec before any comparison was made
 * (`pixel-metric.mjs`): a frame passes when at least 99% of its pixels are
 * within 16/255 of the browser's on every channel.
 *
 * A scene with text is listed and left out, because the reference
 * rasteriser does not draw text (spec §3.3, §5.3 "every non-text scene").
 * Whether a scene has text is read from its header (an object of kind
 * MAREY_KIND_TEXT), and it must agree with the closed table's "text" mark,
 * so no scene can drop out of the check unnoticed. A deliberate error sample
 * (the table's "error") does not compile and is listed as such. Every other
 * scene is checked; there is no exclusion list.
 *
 * The C program also prints its `frames` hash, which must equal the hash
 * both exports printed, so every frame it draws is drawn from the reference
 * state.
 *
 * Output: one row per scene with, per frame, the percentage of pixels within
 * tolerance and the largest channel difference. The raw log and a JSON copy
 * go to `.visual-check/10d/pixel-check.txt` and `.json`; for every failing
 * frame, the browser's PNG, the C program's and a diff image go to
 * `.visual-check/10d/pixels/` (for every frame with `--keep`). All of it is
 * git-ignored. Exit status 1 when any frame fails or any scene cannot be
 * checked.
 *
 * Beside the metric, and not part of it, each frame reports its "ink": of
 * the browser frame's pixels that are not the background, the percentage
 * within tolerance. The metric counts every pixel, so a frame whose objects
 * cover less than 1% of it would pass with nothing drawn; the ink figure
 * shows whether what was drawn matched.
 *
 * It is not part of `check:c` and CI does not run it: it exports 120 PNG
 * frames per scene in Chromium, which takes minutes, and its result is
 * evidence for the record (spec §6.3) rather than a gate on every change.
 * Without a C compiler it is skipped with a message; `MAREY_REQUIRE_CC=1`
 * makes that a failure.
 *
 * Usage:
 *   npm run build:export-page && npm run build:cli
 *   npm run check:c-pixels
 *   node tools/c-check/pixel-check.mjs --only gallery   # scenes whose path contains the text
 *   node tools/c-check/pixel-check.mjs --keep           # also keep every passing frame's images
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { C_FLAGS, REPO_ROOT, RUNTIME_C_DIR, compileC, makeBuildDir, removeBuildDir, resolveCompiler } from "./cc.mjs";
import {
  CLI_BUNDLE,
  LIB_SOURCES,
  OUT_DIR,
  buildProgram,
  parsePlayed,
  readClosedTable,
  runAsync,
  trackedScenes,
} from "./corpus-lib.mjs";
import { PASS_FRACTION, TOLERANCE, comparePixels, diffImage, inkAgreement } from "./pixel-metric.mjs";
import { decodePng, encodePng } from "./png.mjs";

/** The closed table's plan; frames 0, 30, 60 and 90 are seconds 0 to 3. */
const PLAN = { fps: 30, durationSeconds: 4 };
const FRAMES = [0, 30, 60, 90];
const PIXELS_DIR = join(OUT_DIR, "pixels");

const pct = (x) => `${(x * 100).toFixed(2)}%`;

async function checkScene(ctx, path, index) {
  const { session, cIdentifier, cc, libObjects, buildDir, table, keep } = ctx;
  const abs = resolve(REPO_ROOT, path);
  const tableValue = table.get(abs);
  const row = { scene: path, kind: null, hash: null, frames: [], failures: [], raw: [] };
  const fail = (msg) => row.failures.push(msg);

  if (tableValue === undefined) {
    fail("not in the closed table (sceneFrameHashes.test.ts)");
    return row;
  }
  if (tableValue === "error") {
    row.kind = "error";
    return row;
  }

  const source = readFileSync(abs, "utf8");
  const tag = `p${String(index).padStart(3, "0")}`;
  const identifier = cIdentifier(`${tag}.h`);
  let header;
  try {
    header = await session.exportScene({ source, format: "c", ...PLAN, identifier });
  } catch (e) {
    fail(`c export failed: ${e instanceof Error ? e.message : String(e)}`);
    return row;
  }
  const text = Buffer.from(header.file).toString("utf8");
  row.raw.push(`export ${path} c: ${header.frameCount} frames @ ${header.fps} fps  ${header.width}x${header.height}  frames ${header.hash}`);

  const hasText = /\bMAREY_KIND_TEXT\b/.test(text);
  if (hasText !== (tableValue === "text")) {
    fail(hasText ? "the header has text, but the closed table does not mark the scene 'text'" : "the closed table marks the scene 'text', but its header has none");
    return row;
  }
  if (hasText) {
    row.kind = "text";
    return row;
  }
  row.kind = header.counts.tracks > 0 ? "physics" : "timeline";
  row.hash = header.hash;
  const background = /.background = 0x([0-9a-f]{6}),/.exec(text);
  if (background === null) {
    fail("no background in the header");
    return row;
  }
  row.background = parseInt(background[1], 16);

  let png;
  try {
    png = await session.exportScene({ source, format: "png", ...PLAN });
  } catch (e) {
    fail(`png export failed: ${e instanceof Error ? e.message : String(e)}`);
    return row;
  }
  row.raw.push(`export ${path} png: ${png.frameCount} frames @ ${png.fps} fps  ${png.width}x${png.height}  frames ${png.hash}`);
  if (png.hash !== header.hash) fail(`the png export's frames hash ${png.hash} differs from the c export's ${header.hash}`);

  const dir = join(buildDir, tag);
  const framesDir = join(dir, "frames");
  mkdirSync(framesDir, { recursive: true });
  let exe;
  try {
    exe = await buildProgram(cc, libObjects, dir, [{ identifier, text }]);
  } catch (e) {
    fail(`build failed: ${e instanceof Error ? e.message : String(e)}`);
    return row;
  }
  const args = ["--fps", String(header.fps), "--frames", String(header.frameCount), "--png", framesDir, "--png-frames", FRAMES.join(",")];
  const run = await runAsync(exe, args);
  row.raw.push(`run ${path} (${args.slice(0, 4).join(" ")} --png <dir> --png-frames ${FRAMES.join(",")}): exit ${run.status}`);
  for (const line of run.stdout.trim().split(/\r?\n/)) if (line !== "") row.raw.push(`  ${line}`);
  for (const line of run.stderr.trim().split(/\r?\n/)) if (line !== "") row.raw.push(`  stderr: ${line}`);
  if (run.status !== 0 || run.stderr !== "") {
    fail(`marey_play exited ${run.status}: ${run.stderr.trim()}`);
    return row;
  }
  const played = parsePlayed(run.stdout);
  if (played.length !== 1 || played[0].hash !== header.hash) {
    fail(`marey_play's frames hash ${played[0]?.hash} differs from the export's ${header.hash}`);
  }

  const written = readdirSync(framesDir).sort();
  const expected = FRAMES.map((f) => `${identifier}-${String(f).padStart(4, "0")}.png`);
  if (written.join(",") !== expected.join(",")) fail(`marey_play wrote [${written.join(", ")}], expected [${expected.join(", ")}]`);

  for (const f of FRAMES) {
    const name = `${identifier}-${String(f).padStart(4, "0")}.png`;
    if (!written.includes(name)) continue;
    const ref = decodePng(png.frames[f]);
    const got = decodePng(readFileSync(join(framesDir, name)));
    if (ref.width !== got.width || ref.height !== got.height) {
      fail(`frame ${f}: the browser's is ${ref.width}x${ref.height}, the C program's ${got.width}x${got.height}`);
      continue;
    }
    const m = comparePixels(ref, got);
    const ink = inkAgreement(ref, got, row.background);
    row.frames.push({ frame: f, within: m.within, total: m.total, fraction: m.fraction, maxDiff: m.maxDiff, pass: m.pass, ...ink });
    if (!m.pass) fail(`frame ${f}: ${pct(m.fraction)} of pixels within ${TOLERANCE}/255, needs ${pct(PASS_FRACTION)}`);
    if (!m.pass || keep) {
      const stem = `${basename(path, ".marey")}-${tag}-f${String(f).padStart(2, "0")}`;
      writeFileSync(join(PIXELS_DIR, `${stem}-browser.png`), png.frames[f]);
      writeFileSync(join(PIXELS_DIR, `${stem}-c.png`), encodePng(got.rgba, got.width, got.height));
      const d = diffImage(ref, got);
      writeFileSync(join(PIXELS_DIR, `${stem}-diff.png`), encodePng(d.rgba, d.width, d.height));
    }
  }
  return row;
}

function formatRow(r) {
  const status = r.failures.length === 0 ? "ok  " : "FAIL";
  const failures = r.failures.length ? `\n      ${r.failures.join("\n      ")}` : "";
  if (r.kind === "error") return `${status}  ${r.scene}  error sample (does not compile)${failures}`;
  if (r.kind === "text") return `${status}  ${r.scene}  text (not drawn; out of scope)${failures}`;
  const frames = r.frames
    .map((f) => `f${f.frame} ${pct(f.fraction).padStart(7)} max ${String(f.maxDiff).padStart(3)} ink ${f.inkFraction === null ? "none" : pct(f.inkFraction)}${f.pass ? "" : " FAIL"}`)
    .join(" | ");
  return `${status}  ${r.scene.padEnd(66)}  ${(r.kind ?? "").padEnd(8)}  ${frames}${failures}`;
}

async function main() {
  const started = Date.now();
  const only = (() => {
    const i = process.argv.indexOf("--only");
    return i >= 0 ? process.argv[i + 1] : null;
  })();
  const keep = process.argv.includes("--keep");

  const found = resolveCompiler();
  if (!found.cc) {
    console.log(`check:c-pixels skipped: ${found.reason}`);
    return 0;
  }
  const cc = found.cc;
  if (!existsSync(CLI_BUNDLE)) {
    console.error(`check:c-pixels: ${relative(REPO_ROOT, CLI_BUNDLE)} is missing. Run: npm run build:export-page && npm run build:cli`);
    return 1;
  }
  const { openExportSession, cIdentifier } = await import(pathToFileURL(CLI_BUNDLE).href);

  const log = [];
  const say = (line) => {
    console.log(line);
    log.push(line);
  };
  const ccVersion = spawnSync(cc, ["--version"], { encoding: "utf8" }).stdout.split(/\r?\n/)[0];
  say(`compiler: ${cc} (${ccVersion})  flags: ${C_FLAGS.join(" ")}`);
  say(`metric (spec §5.3, pre-registered): a frame passes when at least ${pct(PASS_FRACTION)} of its pixels are within ${TOLERANCE}/255 on every channel`);
  say(`plan: ${PLAN.fps} fps for ${PLAN.durationSeconds} s; frames ${FRAMES.join(", ")} (seconds 0 to 3)`);

  rmSync(PIXELS_DIR, { recursive: true, force: true });
  mkdirSync(PIXELS_DIR, { recursive: true });
  const buildDir = makeBuildDir("pixels");
  let session = null;
  let failed = 0;
  try {
    const libObjects = LIB_SOURCES.map((file) =>
      compileC(cc, { sources: [join(RUNTIME_C_DIR, file)], output: join(buildDir, file.replace(/\.c$/, ".o")), objectOnly: true }),
    );
    const table = readClosedTable();
    const scenes = trackedScenes().filter((p) => only === null || p.includes(only));
    say(`scenes: ${scenes.length} tracked .marey files${only === null ? "" : ` matching '${only}'`}`);
    if (scenes.length === 0) {
      say("FAIL  no scene to check");
      failed++;
    }
    say("");

    session = await openExportSession();
    const ctx = { session, cIdentifier, cc, libObjects, buildDir, table, keep };
    const rows = new Array(scenes.length);
    let next = 0;
    let printed = 0;
    const worker = async () => {
      while (next < scenes.length) {
        const i = next++;
        rows[i] = await checkScene(ctx, scenes[i], i);
        while (printed < rows.length && rows[printed] !== undefined) console.log(formatRow(rows[printed++]));
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));

    log.push(...rows.map(formatRow), "");
    for (const r of rows) log.push(...r.raw);
    log.push("");

    const checked = rows.filter((r) => r.kind === "timeline" || r.kind === "physics");
    const text = rows.filter((r) => r.kind === "text");
    const errors = rows.filter((r) => r.kind === "error");
    const frames = checked.flatMap((r) => r.frames.map((f) => ({ scene: r.scene, ...f })));
    const passed = frames.filter((f) => f.pass).length;
    const bad = rows.filter((r) => r.failures.length > 0);
    failed += bad.length;
    const worst = [...frames].sort((a, b) => a.fraction - b.fraction)[0];

    say("");
    say(`frames: ${passed} of ${frames.length} pass (${checked.length} scenes x ${FRAMES.length} frames; ${checked.filter((r) => r.kind === "physics").length} of the scenes replay physics tracks)`);
    if (worst) say(`lowest: ${pct(worst.fraction)} within tolerance (${worst.scene}, frame ${worst.frame}); largest channel difference anywhere: ${Math.max(...frames.map((f) => f.maxDiff))}`);
    const inked = frames.filter((f) => f.inkFraction !== null);
    const inkWithin = inked.reduce((n, f) => n + f.inkWithin, 0);
    const inkTotal = inked.reduce((n, f) => n + f.ink, 0);
    const blank = frames.length - inked.length;
    const lowestInk = [...inked].sort((a, b) => a.inkFraction - b.inkFraction)[0];
    say(`reported, not gated: of the browser frames' ${inkTotal} non-background pixels, ${pct(inkWithin / inkTotal)} are within tolerance; lowest frame ${lowestInk ? pct(lowestInk.inkFraction) : "n/a"}${lowestInk ? ` (${lowestInk.scene}, frame ${lowestInk.frame})` : ""}; ${blank} frames are background only`);
    say(`left out: ${text.length} scenes with text (not drawn), ${errors.length} error samples (do not compile)`);
    if (bad.length > 0) {
      say(`FAIL  ${bad.length} scenes:`);
      for (const r of bad) say(`  ${r.scene}: ${r.failures.join("; ")}`);
      say(`diff images: ${relative(REPO_ROOT, PIXELS_DIR)}`);
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    say(`check:c-pixels: ${failed === 0 ? "all passed" : `${failed} failed`}  (${seconds} s)`);

    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, "pixel-check.txt"), log.join("\n") + "\n");
    writeFileSync(join(OUT_DIR, "pixel-check.json"), JSON.stringify(rows.map(({ raw: _raw, ...r }) => r), null, 2) + "\n");
    console.log(`raw output: ${relative(REPO_ROOT, join(OUT_DIR, "pixel-check.txt"))}`);
  } finally {
    if (session !== null) await session.close();
    removeBuildDir(buildDir);
  }
  return failed === 0 ? 0 : 1;
}

process.exitCode = await main();
