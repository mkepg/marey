/**
 * The C runtime's resource figures for every tracked scene (Phase 10D spec
 * §2 and §6.5): what a header holds, how many bytes of constant data that
 * is, and how many bytes of state a player needs, on the ABI of the compiler
 * that runs this script.
 *
 * Each tracked `.marey` file is exported with `--format c` at 30 fps for 4 s
 * (the plan `check:c` gates), through the CLI bundle's `openExportSession`.
 * The header is compiled with `runtime/c/` and a small program that prints,
 * from the C side:
 *
 * - the header's counts, read from the `marey_scene` it defines (objects,
 *   animations, sequence steps, points, tracks, planned frames);
 * - the bytes of its constant data: `sizeof(marey_scene)`, plus each array
 *   as its count times `sizeof` of its element (which is `sizeof` of the
 *   array the header declares with that count), plus the bytes of every
 *   string it points to (the scene's name, each object's id and each text's
 *   content, with their terminating NULs, each counted once per use);
 * - the player's state: `MAREY_STORAGE_SIZE` of the header's count macros,
 *   which must equal `marey_storage_size(&scene)`, and `sizeof(marey_player)`;
 * - the ids of the objects written as tracks, which the player replays
 *   rather than evaluates.
 *
 * The run fails when the C side's counts differ from the counts the export
 * printed (objects, animations, steps, tracks, tracks times frames for the
 * baked frames, and the number of objects written as tracks), when the two
 * storage figures differ, or when no scene was measured, and it stops when
 * the program that prints the element sizes exits non-zero or prints
 * nothing. A median of an even count is the mean of the middle two. Error
 * samples (the closed table's `error` entries) have no export and are
 * skipped by name.
 *
 * Output: one row per scene on standard output; the same rows, the element
 * sizes and the compiler go to `.visual-check/10d/resources.txt` and
 * `.visual-check/10d/resources.json` (git-ignored). Build products go under
 * the system temporary directory.
 *
 * Usage:
 *   npm run build:export-page && npm run build:cli
 *   node tools/c-check/resources.mjs [--only <text>]
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO_ROOT, RUNTIME_C_DIR, C_FLAGS, compileC, exeName, makeBuildDir, removeBuildDir, resolveCompiler } from "./cc.mjs";
import { CLI_BUNDLE, OUT_DIR, compileAsync, readClosedTable, runAsync, trackedScenes } from "./corpus-lib.mjs";

const PLAN = { fps: 30, durationSeconds: 4 };

/** The program that measures one header, bound to it by identifier. */
function driverSource(identifier) {
  const ID = identifier.toUpperCase();
  return `#include <stdio.h>
#include <string.h>
#include "marey.h"
#include "${identifier}.h"

static unsigned long str_bytes(const char *s) { return s == NULL ? 0ul : (unsigned long)strlen(s) + 1ul; }

int main(void) {
  const marey_scene *s = &${identifier};
  unsigned long strings = str_bytes(s->name), i;
  for (i = 0; i < s->object_count; i++) strings += str_bytes(s->objects[i].id) + str_bytes(s->objects[i].content);
  printf("objects %lu animations %lu steps %lu points %lu tracks %lu frames %lu\\n",
         (unsigned long)s->object_count, (unsigned long)s->animation_count, (unsigned long)s->step_count,
         (unsigned long)s->point_count, (unsigned long)s->track_count, (unsigned long)s->frame_count);
  printf("bytes scene %lu objects %lu animations %lu steps %lu points %lu track_frames %lu strings %lu\\n",
         (unsigned long)sizeof(marey_scene),
         (unsigned long)(${ID}_OBJECT_COUNT * sizeof(marey_object)),
         (unsigned long)(${ID}_ANIMATION_COUNT * sizeof(marey_animation)),
         (unsigned long)(${ID}_STEP_COUNT * sizeof(marey_step)),
         (unsigned long)(${ID}_POINT_COUNT * sizeof(marey_point)),
         (unsigned long)((unsigned long)${ID}_TRACK_COUNT * ${ID}_FRAME_COUNT * sizeof(marey_track_frame)),
         strings);
  printf("storage macro %lu function %lu player %lu\\n",
         (unsigned long)MAREY_STORAGE_SIZE(${ID}_OBJECT_COUNT, ${ID}_ANIMATION_COUNT),
         (unsigned long)marey_storage_size(s), (unsigned long)sizeof(marey_player));
  printf("replayed");
  for (i = 0; i < s->object_count; i++) if (s->objects[i].track >= 0) printf(" %s", s->objects[i].id);
  printf("\\n");
  return 0;
}
`;
}

/** The element sizes on this ABI, printed once. */
const SIZES_SOURCE = `#include <stdio.h>
#include "marey.h"
int main(void) {
  printf("pointer %lu marey_scene %lu marey_object %lu marey_animation %lu marey_step %lu marey_point %lu marey_track_frame %lu marey_runner %lu marey_node %lu marey_player %lu\\n",
         (unsigned long)sizeof(void *), (unsigned long)sizeof(marey_scene), (unsigned long)sizeof(marey_object),
         (unsigned long)sizeof(marey_animation), (unsigned long)sizeof(marey_step), (unsigned long)sizeof(marey_point),
         (unsigned long)sizeof(marey_track_frame), (unsigned long)sizeof(marey_runner), (unsigned long)sizeof(marey_node),
         (unsigned long)sizeof(marey_player));
  return 0;
}
`;

/** `key value key value ...` after a leading label, as numbers. */
function fields(line, label) {
  const parts = line.trim().split(/\s+/);
  if (parts[0] !== label) throw new Error(`expected a '${label}' line, got: ${line}`);
  const out = {};
  for (let i = 1; i + 1 < parts.length; i += 2) out[parts[i]] = Number(parts[i + 1]);
  return out;
}

async function measure(ctx, path, index) {
  const { session, cIdentifier, cc, coreObjects, buildDir } = ctx;
  const row = { scene: path, failures: [] };
  const fail = (msg) => row.failures.push(msg);
  const identifier = cIdentifier(`r${String(index).padStart(3, "0")}.h`);
  let result;
  try {
    result = await session.exportScene({
      source: readFileSync(resolve(REPO_ROOT, path), "utf8"),
      format: "c",
      fps: PLAN.fps,
      durationSeconds: PLAN.durationSeconds,
      identifier,
    });
  } catch (e) {
    fail(`export failed: ${e instanceof Error ? e.message : String(e)}`);
    return row;
  }
  row.headerBytes = result.file.byteLength;
  row.exported = result.counts;
  const dir = join(buildDir, identifier);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${identifier}.h`), Buffer.from(result.file));
  writeFileSync(join(dir, "measure.c"), driverSource(identifier));
  let r;
  try {
    const exe = await compileAsync(cc, { sources: [join(dir, "measure.c"), ...coreObjects], output: join(dir, exeName("measure")), includes: [dir] });
    r = await runAsync(exe, []);
  } catch (e) {
    fail(`build failed: ${e instanceof Error ? e.message : String(e)}`);
    return row;
  }
  if (r.status !== 0 || r.stderr !== "") {
    fail(`measure exited ${r.status}: ${r.stderr.trim()}`);
    return row;
  }
  const [countsLine, bytesLine, storageLine, replayedLine] = r.stdout.trim().split(/\r?\n/);
  row.counts = fields(`counts ${countsLine}`, "counts");
  row.bytes = fields(bytesLine, "bytes");
  row.dataBytes = Object.values(row.bytes).reduce((a, b) => a + b, 0);
  row.storage = fields(storageLine, "storage");
  row.replayedIds = replayedLine.trim().split(/\s+/).slice(1);

  const c = row.counts;
  const e = row.exported;
  const pairs = [
    ["objects", c.objects, e.objects],
    ["animations", c.animations, e.animations],
    ["steps", c.steps, e.steps],
    ["tracks", c.tracks, e.tracks],
    ["baked frames", c.tracks * c.frames, e.bakedFrames],
    ["frames", c.frames, result.frameCount],
    ["replayed objects", row.replayedIds.length, e.tracks],
  ];
  for (const [what, inC, inExport] of pairs) {
    if (inC !== inExport) fail(`${what}: the header holds ${inC}, the export printed ${inExport}`);
  }
  if (row.storage.macro !== row.storage.function) {
    fail(`MAREY_STORAGE_SIZE is ${row.storage.macro}, marey_storage_size ${row.storage.function}`);
  }
  return row;
}

function formatRow(r) {
  if (r.counts === undefined) return `FAIL  ${r.scene}\n      ${r.failures.join("\n      ")}`;
  const c = r.counts;
  const status = r.failures.length === 0 ? "ok  " : "FAIL";
  return [
    status,
    r.scene.padEnd(66),
    `objects ${c.objects}`,
    `animations ${c.animations}`,
    `steps ${c.steps}`,
    `points ${c.points}`,
    `tracks ${c.tracks}`,
    `track frames ${c.tracks * c.frames}`,
    `header ${r.headerBytes} B`,
    `data ${r.dataBytes} B`,
    `storage ${r.storage.macro} B`,
  ].join("  ") + (r.failures.length ? `\n      ${r.failures.join("\n      ")}` : "");
}

async function main() {
  const started = Date.now();
  const i = process.argv.indexOf("--only");
  const only = i >= 0 ? process.argv[i + 1] : null;

  const { cc } = resolveCompiler({ ...process.env, MAREY_REQUIRE_CC: "1" });
  if (!existsSync(CLI_BUNDLE)) {
    console.error(`resources: ${relative(REPO_ROOT, CLI_BUNDLE)} is missing. Run: npm run build:export-page && npm run build:cli`);
    return 1;
  }
  const { openExportSession, cIdentifier } = await import(pathToFileURL(CLI_BUNDLE).href);

  const log = [];
  const say = (line) => {
    console.log(line);
    log.push(line);
  };
  const version = (args) => spawnSync(cc, args, { encoding: "utf8" }).stdout.split(/\r?\n/)[0];
  say(`compiler: ${cc} (${version(["--version"])})  target: ${version(["-dumpmachine"])}  flags: ${C_FLAGS.join(" ")}`);

  const buildDir = makeBuildDir("resources");
  let session = null;
  let failed = 0;
  try {
    const sizesExe = compileC(cc, { sources: [writeTo(buildDir, "sizes.c", SIZES_SOURCE)], output: join(buildDir, exeName("sizes")) });
    const sr = spawnSync(sizesExe, [], { encoding: "utf8" });
    if (sr.status !== 0 || sr.stdout.trim() === "") {
      throw new Error(`the sizes program exited ${sr.status ?? sr.error?.message} and printed ${sr.stdout.trim() === "" ? "nothing" : sr.stdout.trim()}: ${(sr.stderr ?? "").trim()}`);
    }
    const sizes = fields(`sizeof ${sr.stdout}`, "sizeof");
    say(`sizeof: ${Object.entries(sizes).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    const coreObjects = ["marey.c", "marey_math.c"].map((f) =>
      compileC(cc, { sources: [join(RUNTIME_C_DIR, f)], output: join(buildDir, f.replace(/\.c$/, ".o")), objectOnly: true }),
    );

    const table = readClosedTable();
    const scenes = trackedScenes()
      .filter((p) => only === null || p.includes(only))
      .filter((p) => table.get(resolve(REPO_ROOT, p)) !== "error");
    say(`scenes: ${scenes.length}${only === null ? "" : ` matching '${only}'`}, exported at ${PLAN.fps} fps for ${PLAN.durationSeconds} s`);
    if (scenes.length === 0) {
      say("FAIL  no scene to measure");
      failed++;
    }

    session = await openExportSession();
    const ctx = { session, cIdentifier, cc, coreObjects, buildDir };
    const rows = new Array(scenes.length);
    let next = 0;
    let printed = 0;
    const worker = async () => {
      while (next < scenes.length) {
        const k = next++;
        rows[k] = await measure(ctx, scenes[k], k);
        while (printed < rows.length && rows[printed] !== undefined) say(formatRow(rows[printed++]));
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));

    const bad = rows.filter((r) => r.failures.length > 0);
    failed += bad.length;
    const ok = rows.filter((r) => r.counts !== undefined);
    if (ok.length > 0) {
      for (const [label, pick] of [
        ["header", (r) => r.headerBytes],
        ["data", (r) => r.dataBytes],
        ["storage", (r) => r.storage.macro],
      ]) {
        const top = ok.reduce((best, r) => (pick(r) > pick(best) ? r : best));
        const sorted = ok.map(pick).sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        // With an even count, the median is the mean of the two middle values.
        const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        say(`${label} bytes: median ${median}, largest ${pick(top)} (${top.scene})`);
      }
    }
    say(`resources: ${failed === 0 ? `all ${rows.length} measured` : `${failed} failed`}  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, "resources.txt"), log.join("\n") + "\n");
    writeFileSync(join(OUT_DIR, "resources.json"), JSON.stringify({ compiler: cc, sizes, rows }, null, 2) + "\n");
  } finally {
    if (session !== null) await session.close();
    removeBuildDir(buildDir);
  }
  return failed === 0 ? 0 : 1;
}

function writeTo(dir, name, text) {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
}

process.exitCode = await main();
