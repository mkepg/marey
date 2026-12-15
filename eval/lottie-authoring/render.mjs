// Browser stage of the Lottie authoring comparison: plays every file in
// lottie-web (canvas renderer) inside Chromium, extracts pixel features at the
// brief's sample times and writes eval/report-lottie-authoring/ (one JSON per file plus index.json).
//
//   node eval/lottie-authoring/render.mjs [--only <glob>]
//
// Files live in eval/lottie-authoring/reference/ and, when it exists,
// eval/scenes-lottie-authoring/ (both searched recursively). A file belongs to
// the brief named by `<brief id>-<label>.<ext>` or `<anything>-<brief file>.<ext>`.
// `.marey` files are checked and exported to Lottie in child processes before
// Chromium starts: running the export in this process would put a pixi WebGL
// context in the same Node session as the render page, which skews the render
// (tools/visual-check/lottie-render-worker.mjs documents the defect).
//
// Reads pixels only. This module never inspects layer names or property
// layout; the document's fr, ip and op are read for the length clause and to
// map a time to a frame.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { BACKGROUND_POINTS, BRIEFS, SCENE, briefForFile } from "./briefs.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FEATURES_PATH = join(ROOT, "eval/lottie-authoring/features.mjs");
const LOTTIE_PATH = join(ROOT, "node_modules/lottie-web/build/player/lottie.min.js");
const REPORT_DIR = join(ROOT, "eval/report-lottie-authoring");
const EXPORT_DIR = join(ROOT, "eval/render/lottie-authoring");
const SEARCH_DIRS = [join(ROOT, "eval/lottie-authoring/reference"), join(ROOT, "eval/scenes-lottie-authoring")];
const FPS = 30;
const LOAD_TIMEOUT_MS = 10_000;

// Same flags as tools/visual-check/lottie-render-worker.mjs.
const LAUNCH_ARGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--use-gl=angle",
  "--disable-accelerated-2d-canvas",
];

const COMMAND = "node eval/lottie-authoring/render.mjs";

/** Repo-relative path with forward slashes, or the absolute path outside the repo. */
function keyFor(abs) {
  const rel = relative(ROOT, abs).split("\\").join("/");
  return rel.startsWith("..") ? abs.split("\\").join("/") : rel;
}

function run(args) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", timeout: 180_000 });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  return { ok: r.status === 0 && !r.error, output: output || (r.error ? String(r.error.message) : `exit ${r.status}`) };
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Everything that needs no browser: parse, check, export. */
function prepare(item, { renderMarey }) {
  const abs = resolve(item.path);
  const brief = item.brief ? BRIEFS[item.brief] : briefForFile(abs);
  if (!brief) throw new Error(`${abs}: name does not match a brief (<id>-<label> or <anything>-<brief file>)`);
  const source = extname(abs).toLowerCase() === ".marey" ? "marey" : "json";
  const bytes = statSync(abs).size;
  const entry = { key: keyFor(abs), brief, source, bytes, docText: null, error: null };

  if (source === "marey") {
    const checked = run(["bin/marey.mjs", "check", abs]);
    if (!checked.ok) return { ...entry, error: checked.output };
    mkdirSync(EXPORT_DIR, { recursive: true });
    const flat = keyFor(abs).replace(/[\\/:]/g, "__").replace(/\.marey$/i, "");
    const out = join(EXPORT_DIR, `${flat}.json`);
    const exported = run([
      "bin/marey.mjs", "export", abs, "--format", "lottie", "--fps", String(FPS),
      "--duration", String(brief.length), "--out", out,
    ]);
    if (!exported.ok) return { ...entry, error: exported.output };
    if (!renderMarey) return { ...entry, skipRender: true };
    entry.docText = readFileSync(out, "utf8");
  } else {
    entry.docText = readFileSync(abs, "utf8");
  }
  try {
    JSON.parse(entry.docText);
  } catch (e) {
    entry.error = String(e && e.message ? e.message : e);
  }
  return entry;
}

/** Page-side: load one document, then render each time. Returns plain data. */
async function sampleInPage({ docText, times, spec, extract, scene, bg, corners }) {
  const doc = JSON.parse(docText);
  const fail = (error) => ({ ok: false, error, frames: {} });
  const container = document.createElement("div");
  container.style.cssText = `position:fixed;left:0;top:0;width:${scene.width}px;height:${scene.height}px`;
  document.body.appendChild(container);
  let anim;
  try {
    const loaded = new Promise((done) => {
      const timer = setTimeout(() => done("lottie-web did not finish loading within the timeout"), 10000);
      const settle = (v) => { clearTimeout(timer); done(v); };
      try {
        anim = window.lottie.loadAnimation({
          container, renderer: "canvas", loop: false, autoplay: false, animationData: doc,
          rendererSettings: { dpr: 1, clearCanvas: true },
        });
      } catch (e) {
        settle(String(e && e.message ? e.message : e));
        return;
      }
      const msg = (e) => (e && e.nativeError && e.nativeError.message) || (e && e.message) || String((e && e.type) || e);
      anim.addEventListener("data_failed", (e) => settle(`data_failed: ${msg(e)}`));
      anim.addEventListener("error", (e) => settle(`error: ${msg(e)}`));
      anim.addEventListener("DOMLoaded", () => settle(null));
      if (anim.isLoaded) settle(null);
    });
    const loadError = await loaded;
    if (loadError) return fail(loadError);

    const canvas = container.querySelector("canvas");
    if (!canvas) return fail("lottie-web created no canvas");
    const ctx = canvas.getContext("2d");
    const fr = typeof doc.fr === "number" && doc.fr > 0 ? doc.fr : null;
    const span = typeof doc.op === "number" && typeof doc.ip === "number" ? doc.op - doc.ip : 0;
    const frames = {};
    for (const t of times) {
      // A looping player shows frame ip + ((t * fr) mod (op - ip)); goToAndStop
      // counts from ip, so the offset is passed without it.
      const raw = fr === null ? 0 : Math.round(t * fr * 1e6) / 1e6;
      const rel = span > 0 ? raw % span : 0;
      anim.goToAndStop(rel, true);
      if (!extract) continue;
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const flat = window.__features.compositeOver(rgba, bg);
      const features = window.__features.extractFeatures(flat, canvas.width, canvas.height, spec);
      // The corners before compositing: a file without a background of its
      // own composites to #101820 and only its alpha tells it apart.
      features.cornersRaw = {};
      for (const c of corners) {
        const i = (c.at[1] * canvas.width + c.at[0]) * 4;
        features.cornersRaw[c.name] = [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
      }
      frames[t.toFixed(3)] = features;
    }
    return { ok: true, error: null, frames };
  } catch (e) {
    return fail(String(e && e.message ? e.message : e));
  } finally {
    try { anim && anim.destroy(); } catch { /* the document is already judged */ }
    container.remove();
  }
}

async function renderInBrowser(browser, entry, extract) {
  const page = await browser.newPage({ viewport: { width: SCENE.width, height: SCENE.height } });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  try {
    await page.goto("about:blank");
    await page.addScriptTag({ path: LOTTIE_PATH });
    await page.addScriptTag({
      type: "module",
      content: `${readFileSync(FEATURES_PATH, "utf8")}\nwindow.__features = { extractFeatures, compositeOver };`,
    });
    await page.waitForFunction(() => window.__features && window.lottie, null, { timeout: LOAD_TIMEOUT_MS });
    const result = await page.evaluate(sampleInPage, {
      docText: entry.docText,
      times: entry.brief.times,
      spec: entry.brief.spec,
      extract,
      scene: SCENE,
      bg: entry.brief.spec.background,
      corners: BACKGROUND_POINTS,
    });
    await page.waitForTimeout(0);
    if (result.ok && pageErrors.length > 0) return { ok: false, error: pageErrors.join("; "), frames: {} };
    if (!result.ok && pageErrors.length > 0) return { ...result, error: `${result.error}; ${pageErrors.join("; ")}` };
    return result;
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Render files. `items` are paths or `{ path, brief }`. Returns a map from
 * repo-relative path to FileReport. `extract: false` plays the samples without
 * computing features; `renderMarey: false` stops a `.marey` file after export.
 */
export async function renderPaths(items, { extract = true, renderMarey = true } = {}) {
  const prepared = items.map((i) => prepare(typeof i === "string" ? { path: i } : i, { renderMarey }));
  const files = {};
  let browser = null;
  try {
    for (const e of prepared) {
      const report = {
        brief: e.brief.id, source: e.source, valid: false, error: e.error,
        fr: null, ip: null, op: null, bytes: e.bytes, frames: {},
      };
      files[e.key] = report;
      if (e.skipRender) { report.valid = true; continue; }
      if (e.error) continue;
      const doc = JSON.parse(e.docText);
      if (doc && typeof doc === "object") {
        report.fr = num(doc.fr); report.ip = num(doc.ip); report.op = num(doc.op);
      }
      browser ??= await chromium.launch({ headless: true, args: LAUNCH_ARGS });
      let r;
      try {
        r = await renderInBrowser(browser, e, extract);
      } catch (err) {
        // A page crash or a throw outside the page function: this file is
        // invalid, the run goes on with the next one.
        r = { ok: false, error: String(err && err.message ? err.message : err), frames: {} };
      }
      report.valid = r.ok;
      report.error = r.error;
      report.frames = r.frames;
    }
  } finally {
    if (browser) await browser.close();
  }
  return files;
}

/**
 * The section 5.1 validity check and nothing else: the file parses, lottie-web
 * loads it without an error event or `data_failed`, and no page error is raised
 * while any sample time renders. A `.marey` file is checked and exported only.
 * `briefId` is needed when the file name does not name a brief.
 * @returns {Promise<{ valid: boolean, error: string | null }>}
 */
export async function validate(path, briefId) {
  const files = await renderPaths([{ path, brief: briefId }], { extract: false, renderMarey: false });
  const r = Object.values(files)[0];
  return { valid: r.valid, error: r.error };
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if ([".json", ".marey"].includes(extname(name).toLowerCase())) out.push(p);
  }
  return out;
}

function globToRegExp(glob) {
  const body = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${body}$`);
}

const round = (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v);

/**
 * Write one `<source file name>.json` per rendered file plus `index.json`.
 * `rendered` maps a source path to its FileReport; `existing` lists the base
 * names of every source file now on disk. A partial run keeps the other files'
 * JSONs; any JSON whose source is gone is deleted and dropped from the index.
 */
export function writeReport(dir, rendered, existing, { partial = false } = {}) {
  mkdirSync(dir, { recursive: true });
  const keep = new Set(existing);
  for (const [key, report] of Object.entries(rendered)) {
    writeFileSync(join(dir, `${basename(key)}.json`), JSON.stringify(report, round) + "\n");
  }
  const names = new Set(Object.keys(rendered).map((k) => basename(k)));
  if (partial) {
    for (const f of readdirSync(dir)) {
      if (f !== "index.json" && f.endsWith(".json")) names.add(f.slice(0, -".json".length));
    }
  }
  for (const f of readdirSync(dir)) {
    if (f === "index.json" || !f.endsWith(".json")) continue;
    const src = f.slice(0, -".json".length);
    if (!keep.has(src) || (!partial && !names.has(src))) {
      rmSync(join(dir, f));
      names.delete(src);
    }
  }
  const index = { command: COMMAND, generated: new Date().toISOString(), files: [...names].sort() };
  writeFileSync(join(dir, "index.json"), JSON.stringify(index, null, 2) + "\n");
  return index;
}

async function main() {
  const started = Date.now();
  const at = process.argv.indexOf("--only");
  const only = at !== -1 ? process.argv[at + 1] : null;
  if (at !== -1 && !only) throw new Error("--only needs a glob");
  const re = only ? globToRegExp(only) : null;

  let paths = SEARCH_DIRS.flatMap(walk);
  // Report files are named by the source's base name, so two sources with one
  // name would overwrite each other's report.
  const seen = new Map();
  for (const p of paths) {
    const name = basename(p);
    if (seen.has(name)) throw new Error(`two sources share the name ${name}: ${keyFor(seen.get(name))} and ${keyFor(p)}`);
    seen.set(name, p);
  }
  if (re) paths = paths.filter((p) => re.test(basename(p)) || re.test(keyFor(p)));

  const files = await renderPaths(paths);
  const existing = SEARCH_DIRS.flatMap(walk).map((p) => basename(p));
  writeReport(REPORT_DIR, files, existing, { partial: Boolean(re) });
  const invalid = Object.entries(files).filter(([, f]) => !f.valid);
  console.log(
    `rendered ${paths.length} file(s) in ${((Date.now() - started) / 1000).toFixed(1)} s; ${invalid.length} invalid; wrote ${keyFor(REPORT_DIR)}/`,
  );
  for (const [k, f] of invalid) console.log(`  invalid ${k}: ${String(f.error).split("\n")[0]}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
