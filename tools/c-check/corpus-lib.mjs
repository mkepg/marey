/**
 * What the two corpus checks share: `c-corpus.mjs` (`npm run check:c`, the
 * hashes) and `pixel-check.mjs` (`npm run check:c-pixels`, the pixels). Both
 * walk the tracked scenes against the closed table, export through the CLI
 * bundle's `openExportSession` and build `marey_play` with scene headers.
 */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { REPO_ROOT, RUNTIME_C_DIR, C_FLAGS, exeName } from "./cc.mjs";

/** Raw output of both checks, git-ignored. */
export const OUT_DIR = join(REPO_ROOT, ".visual-check", "10d");
export const TABLE_DIR = join(REPO_ROOT, "src", "compiler", "renderer");
export const TABLE_FILE = join(TABLE_DIR, "sceneFrameHashes.test.ts");
export const CLI_BUNDLE = join(REPO_ROOT, "dist", "cli", "marey.mjs");

/** The desktop program's sources, after the two core units; index 0 is marey.c, 1 is marey_math.c. */
export const LIB_SOURCES = Object.freeze([
  "marey.c",
  "marey_math.c",
  "marey_hash.c",
  "marey_play.c",
  "marey_raster.c",
  "marey_earcut.c",
  "marey_png.c",
]);

/**
 * The closed table, read from its one copy in `sceneFrameHashes.test.ts`, as
 * absolute path -> value (an 8-hex hash, "text" or "error"). Every line of
 * the `BASELINE` literal must be an entry of that shape, so a change to the
 * table's layout fails here instead of silently dropping entries.
 */
export function readClosedTable(text = readFileSync(TABLE_FILE, "utf8")) {
  const open = "const BASELINE: Readonly<Record<string, string>> = {";
  const start = text.indexOf(open);
  if (start < 0) throw new Error(`${TABLE_FILE}: no BASELINE literal`);
  const end = text.indexOf("\n};", start);
  if (end < 0) throw new Error(`${TABLE_FILE}: BASELINE is not closed`);
  const table = new Map();
  for (const line of text.slice(start + open.length, end).split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const m = /^\s*"([^"]+\.marey)": "([0-9a-f]{8}|text|error)",$/.exec(line);
    if (!m) throw new Error(`${TABLE_FILE}: unexpected BASELINE line: ${line.trim()}`);
    table.set(resolve(TABLE_DIR, m[1]), m[2]);
  }
  return table;
}

export function trackedScenes() {
  const r = spawnSync("git", ["ls-files", "*.marey"], { cwd: REPO_ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ls-files failed: ${r.stderr}`);
  return r.stdout.split(/\r?\n/).filter((line) => line !== "");
}

export function runAsync(exe, args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(exe, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (status) => resolvePromise({ status, stdout, stderr }));
  });
}

/** `compileC`'s link, without blocking the exports running beside it. */
export async function compileAsync(cc, { sources, output, includes }) {
  const args = [...C_FLAGS, "-I", RUNTIME_C_DIR, ...includes.flatMap((d) => ["-I", d]), ...sources, "-o", output, "-lm"];
  const r = await runAsync(cc, args);
  if (r.status !== 0) throw new Error(`${cc} ${args.join(" ")}\nexited ${r.status}\n${r.stdout}${r.stderr}`);
  return output;
}

/** One program holding every header of a scene, as `marey_play_scene.c` binds one. */
export async function buildProgram(cc, libObjects, dir, headers) {
  const lines = ['#include "marey.h"'];
  for (const h of headers) {
    writeFileSync(join(dir, `${h.identifier}.h`), h.text);
    lines.push(`#include "${h.identifier}.h"`);
  }
  lines.push(
    "extern const marey_scene *const marey_play_scenes[];",
    "extern const uint32_t marey_play_scene_count;",
    `const marey_scene *const marey_play_scenes[] = { ${headers.map((h) => `&${h.identifier}`).join(", ")} };`,
    `const uint32_t marey_play_scene_count = ${headers.length};`,
    "",
  );
  const tu = join(dir, "scenes.c");
  writeFileSync(tu, lines.join("\n"));
  return compileAsync(cc, { sources: [tu, ...libObjects], output: join(dir, exeName("marey_play")), includes: [dir] });
}

/** `marey_play`'s line: `<name>  frames <hash>  objects <n>  evaluated <n>  replayed <n>`. */
export function parsePlayed(stdout) {
  return stdout
    .trim()
    .split(/\r?\n/)
    .filter((line) => line !== "")
    .map((line) => {
      const m = /^(\S+) {2}frames ([0-9a-f]{8}) {2}objects (\d+) {2}evaluated (\d+) {2}replayed (\d+)$/.exec(line);
      if (!m) throw new Error(`unexpected marey_play output: ${line}`);
      return { name: m[1], hash: m[2], objects: +m[3], evaluated: +m[4], replayed: +m[5] };
    });
}
