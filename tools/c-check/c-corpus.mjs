/**
 * `npm run check:c`: the C runtime against the reference runtime on every
 * tracked scene (Phase 10D spec §5.1), after the unit-level checks
 * (spec §5.2: `vitest run tools/c-check` under `MAREY_REQUIRE_CC=1`, so no C
 * test can skip).
 *
 * The run fails when no scene is found, and, without `--only`, when the
 * tracked corpus and the closed table do not list the same scenes.
 *
 * For every tracked `.marey` file that compiles, `marey export --format c`
 * writes a header at 30 fps for 4 s (the closed table's plan in
 * `src/compiler/renderer/sceneFrameHashes.test.ts`). The header is compiled
 * with `runtime/c/`, run, and the `frames` hash the C program prints is
 * compared with:
 *
 * - **gated, every scene:** the `frames` hash the same export printed. That
 *   hash comes from the reference runtime sampling in the same headless
 *   Chromium that baked any tracks the header holds;
 * - **gated, every timeline-only scene with a hash in the closed table:** the
 *   table's value, computed in Node;
 * - **reported, not gated, every physics scene with a hash in the closed
 *   table:** the table's value. Matter.js calls `Math.sin`/`Math.cos`, which
 *   engines approximate differently, so a physics scene can differ between
 *   Node and Chromium with nothing wrong in the port.
 *
 * A timeline-only scene (a header with no tracks) is also exported at 24 and
 * 60 fps for 4 s, and at 30 fps for its own length when it has one. All of a
 * scene's headers are built into one program, and the program is run once at
 * each plan with `--fps` and `--frames`. Every header must give that plan's
 * exported hash, so each header is checked at its own plan and also played,
 * from the same data, at every other plan (spec §2: a scene without physics
 * plays at any frame rate that divides 120 and for any length).
 *
 * Every scene reports how many of its objects the C side evaluated and how
 * many it replayed from tracks, so no reader mistakes a baked match for a
 * ported one. The core's two units (`marey.o`, `marey_math.o`) are checked for
 * undefined symbols outside the allowlist in `cc.mjs`, and any such symbol
 * fails the run.
 *
 * A scene the closed table marks `error` (a deliberate error sample) does not
 * compile, so it has no export; it is listed, and it must still fail to
 * compile. Every other tracked scene must export, build and match. There is
 * no tolerance, exclusion or skip list: a mismatch is a defect in the port.
 *
 * Exports go through `openExportSession` from the CLI bundle, which runs each
 * export exactly as `marey export` does (`exportScene`) on a fresh page of
 * one shared browser, so the corpus does not pay a browser launch per export.
 * Nothing is cached between runs.
 *
 * Without a C compiler the check is skipped with a message;
 * `MAREY_REQUIRE_CC=1` (set in CI) makes that a failure. The table, one row
 * per scene, goes to standard output; the full raw output (every export's
 * figures and every line the C programs printed) goes to
 * `.visual-check/10d/check-c.txt` and `.visual-check/10d/check-c.json`, which
 * are git-ignored. Build products go under the system temporary directory.
 *
 * Usage:
 *   npm run build:export-page && npm run build:cli
 *   npm run check:c
 *   node tools/c-check/c-corpus.mjs --only gallery   # scenes whose path contains the text
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  REPO_ROOT,
  RUNTIME_C_DIR,
  C_FLAGS,
  compileC,
  coreSymbolCheck,
  exeName,
  findNm,
  makeBuildDir,
  removeBuildDir,
  resolveCompiler,
} from "./cc.mjs";

const OUT_DIR = join(REPO_ROOT, ".visual-check", "10d");
const TABLE_DIR = join(REPO_ROOT, "src", "compiler", "renderer");
const TABLE_FILE = join(TABLE_DIR, "sceneFrameHashes.test.ts");
const CLI_BUNDLE = join(REPO_ROOT, "dist", "cli", "marey.mjs");

/** The closed table's plan, and the gate's. */
const BASE = { key: "30fps-4s", fps: 30, durationSeconds: 4 };
/** The extra plans for a timeline-only scene; `null` is the scene's own length. */
const EXTRA = [
  { key: "24fps-4s", fps: 24, durationSeconds: 4 },
  { key: "60fps-4s", fps: 60, durationSeconds: 4 },
  { key: "30fps-own", fps: 30, durationSeconds: null },
];

const HEX8 = /^[0-9a-f]{8}$/;

// ---------------------------------------------------------------------------
// Inputs.

/**
 * The closed table, read from its one copy in `sceneFrameHashes.test.ts`, as
 * absolute path -> value (an 8-hex hash, "text" or "error"). Every line of
 * the `BASELINE` literal must be an entry of that shape, so a change to the
 * table's layout fails here instead of silently dropping entries.
 */
function readClosedTable(text = readFileSync(TABLE_FILE, "utf8")) {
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

/** Terminal colour codes, removed from vitest's output before it is read or logged. */
const ANSI = /\x1b\[[0-9;]*m/g;

/**
 * Runs the unit-level checks (spec §5.2: number formatting, detMath and the
 * easings, the header, the runtime core and the symbol test) with
 * `MAREY_REQUIRE_CC=1`, so none of them can skip. Vitest runs from the
 * repository root. On Windows the root is spelled with an upper-case drive
 * letter, because from a lower-case one vitest finds no tests.
 */
function runUnitChecks() {
  const root = process.platform === "win32" ? REPO_ROOT.replace(/^([a-z]):/, (_, d) => `${d.toUpperCase()}:`) : REPO_ROOT;
  const r = spawnSync(process.execPath, [join(root, "node_modules", "vitest", "vitest.mjs"), "run", "tools/c-check"], {
    cwd: root,
    env: { ...process.env, MAREY_REQUIRE_CC: "1" },
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1 << 28,
  });
  if (r.error) throw r.error;
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
}

function trackedScenes() {
  const r = spawnSync("git", ["ls-files", "*.marey"], { cwd: REPO_ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ls-files failed: ${r.stderr}`);
  return r.stdout.split(/\r?\n/).filter((line) => line !== "");
}

// ---------------------------------------------------------------------------
// Building and running.

function runAsync(exe, args) {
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
async function compileAsync(cc, { sources, output, includes }) {
  const args = [...C_FLAGS, "-I", RUNTIME_C_DIR, ...includes.flatMap((d) => ["-I", d]), ...sources, "-o", output, "-lm"];
  const r = await runAsync(cc, args);
  if (r.status !== 0) throw new Error(`${cc} ${args.join(" ")}\nexited ${r.status}\n${r.stdout}${r.stderr}`);
  return output;
}

/** One program holding every header of a scene, as `marey_play_scene.c` binds one. */
async function buildProgram(cc, libObjects, dir, headers) {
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
function parsePlayed(stdout) {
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

// ---------------------------------------------------------------------------
// One scene.

/**
 * Exports, builds and runs one scene. Returns its row: every comparison it
 * made, what failed, and the raw lines for the log.
 */
async function checkScene(ctx, path, index) {
  const { session, cIdentifier, cc, libObjects, buildDir, table } = ctx;
  const rel = path;
  const abs = resolve(REPO_ROOT, path);
  const tableValue = table.get(abs);
  const row = {
    scene: rel,
    table: tableValue ?? null,
    kind: null,
    exportHash: null,
    cHash: null,
    counts: null,
    evaluated: null,
    replayed: null,
    tableGate: null,
    plans: [],
    failures: [],
    raw: [],
  };
  const fail = (msg) => row.failures.push(msg);

  if (tableValue === undefined) {
    fail("not in the closed table (sceneFrameHashes.test.ts)");
    return row;
  }

  const source = readFileSync(abs, "utf8");
  const tag = `s${String(index).padStart(3, "0")}`;
  const exportPlan = async (plan) => {
    const identifier = cIdentifier(`${tag}_${plan.key.replace(/-/g, "_")}.h`);
    const result = await session.exportScene({
      source,
      format: "c",
      fps: plan.fps,
      durationSeconds: plan.durationSeconds,
      identifier,
    });
    const text = Buffer.from(result.file).toString("utf8");
    const c = result.counts;
    row.raw.push(
      `export ${rel} ${plan.key}: ${identifier}.h  ${result.frameCount} frames @ ${result.fps} fps  ${result.width}x${result.height}  ${result.file.byteLength} B  frames ${result.hash}  objects ${c.objects}  animations ${c.animations}  steps ${c.steps}  tracks ${c.tracks}  baked frames ${c.bakedFrames}`,
    );
    return { plan, identifier, text, fps: result.fps, frameCount: result.frameCount, hash: result.hash, counts: c };
  };

  // The deliberate error samples: listed, and still refused.
  if (tableValue === "error") {
    row.kind = "error";
    try {
      await exportPlan(BASE);
      fail("the closed table marks it 'error', but it exports");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      row.raw.push(`export ${rel}: refused: ${message}`);
      if (!/^\d+:\d+: /.test(message)) fail(`refused, but not as a compile error: ${message}`);
    }
    return row;
  }

  let base;
  try {
    base = await exportPlan(BASE);
  } catch (e) {
    fail(`export failed: ${e instanceof Error ? e.message : String(e)}`);
    return row;
  }
  row.exportHash = base.hash;
  row.counts = base.counts;
  const physics = base.counts.tracks > 0;
  row.kind = physics ? "physics" : "timeline";

  const exported = [base];
  if (!physics) {
    for (const plan of EXTRA) {
      try {
        exported.push(await exportPlan(plan));
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (plan.durationSeconds === null && message.startsWith("[EXPORT_UNBOUNDED_SCENE]")) {
          row.plans.push({ key: plan.key, indefinite: true });
          row.raw.push(`export ${rel} ${plan.key}: the scene declares no duration`);
        } else {
          fail(`${plan.key} export failed: ${message}`);
        }
      }
    }
  }

  const dir = join(buildDir, tag);
  mkdirSync(dir, { recursive: true });
  let exe;
  try {
    exe = await buildProgram(cc, libObjects, dir, exported);
  } catch (e) {
    fail(`build failed: ${e instanceof Error ? e.message : String(e)}`);
    return row;
  }

  for (const want of exported) {
    const args = ["--fps", String(want.fps), "--frames", String(want.frameCount)];
    const r = await runAsync(exe, args);
    row.raw.push(`run ${rel} ${want.plan.key} (${args.join(" ")}): exit ${r.status}`);
    for (const line of r.stdout.trim().split(/\r?\n/)) if (line !== "") row.raw.push(`  ${line}`);
    for (const line of r.stderr.trim().split(/\r?\n/)) if (line !== "") row.raw.push(`  stderr: ${line}`);
    if (r.status !== 0 || r.stderr !== "") {
      fail(`${want.plan.key}: marey_play exited ${r.status}: ${r.stderr.trim()}`);
      continue;
    }
    let played;
    try {
      played = parsePlayed(r.stdout);
    } catch (e) {
      fail(`${want.plan.key}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    if (played.length !== exported.length) {
      fail(`${want.plan.key}: ${played.length} scenes played, ${exported.length} built`);
      continue;
    }
    // Every header in the program, played at this plan, gives this plan's hash.
    const wrong = played.filter((p) => p.hash !== want.hash);
    for (const p of wrong) fail(`${want.plan.key}: header ${p.name} played to ${p.hash}, export printed ${want.hash}`);
    const own = played.find((p) => p.name === want.identifier);
    if (own === undefined) {
      fail(`${want.plan.key}: no line for ${want.identifier}`);
      continue;
    }
    if (want === base) {
      row.cHash = own.hash;
      row.evaluated = own.evaluated;
      row.replayed = own.replayed;
      // The C program's counts agree with the header's.
      if (own.objects !== base.counts.objects) fail(`C reports ${own.objects} objects, the export ${base.counts.objects}`);
      if (own.replayed !== base.counts.tracks) fail(`C replays ${own.replayed} objects, the header has ${base.counts.tracks} tracks`);
      if (own.evaluated + own.replayed !== own.objects) fail(`evaluated ${own.evaluated} + replayed ${own.replayed} != ${own.objects} objects`);
    } else {
      row.plans.push({ key: want.plan.key, frames: want.frameCount, exportHash: want.hash, cHash: own.hash, headers: played.length, ok: wrong.length === 0 });
    }
  }

  const order = (key) => EXTRA.findIndex((plan) => plan.key === key);
  row.plans.sort((a, b) => order(a.key) - order(b.key));

  // The closed table: gated for timeline-only scenes, reported for physics.
  if (HEX8.test(tableValue) && row.cHash !== null) {
    const same = row.cHash === tableValue;
    if (physics) {
      row.tableGate = same ? "reported: same" : "reported: differs";
    } else {
      row.tableGate = same ? "gated: same" : "gated: DIFFERS";
      if (!same) fail(`C hash ${row.cHash}, closed table ${tableValue}`);
    }
  } else {
    row.tableGate = "no table hash";
  }
  return row;
}

// ---------------------------------------------------------------------------
// Report.

function formatRow(r) {
  const status = r.failures.length === 0 ? "ok  " : "FAIL";
  const failures = r.failures.length ? `\n      ${r.failures.join("\n      ")}` : "";
  if (r.kind === "error") return `${status}  ${r.scene}  error sample (does not compile)${failures}`;
  if (r.cHash === null) return `${status}  ${r.scene}${failures}`;
  const extra = r.plans
    .map((p) => (p.indefinite ? `${p.key} indefinite` : `${p.key} ${p.ok ? "ok" : "DIFFERS"} (${p.frames}f ${p.cHash})`))
    .join(", ");
  return [
    status,
    r.scene.padEnd(66),
    r.kind.padEnd(8),
    `table ${r.table.padEnd(8)}`,
    `export ${r.exportHash}`,
    `C ${r.cHash}`,
    (r.tableGate ?? "").padEnd(17),
    `eval ${r.evaluated} replay ${r.replayed}`,
    extra === "" ? "" : `| ${extra}`,
  ].join("  ") + failures;
}

// ---------------------------------------------------------------------------

async function main() {
  const started = Date.now();
  const only = (() => {
    const i = process.argv.indexOf("--only");
    return i >= 0 ? process.argv[i + 1] : null;
  })();

  const found = resolveCompiler();
  if (!found.cc) {
    console.log(`check:c skipped: ${found.reason}`);
    return 0;
  }
  const cc = found.cc;
  if (!existsSync(CLI_BUNDLE)) {
    console.error(`check:c: ${relative(REPO_ROOT, CLI_BUNDLE)} is missing. Run: npm run build:export-page && npm run build:cli`);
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

  const buildDir = makeBuildDir("corpus");
  let failed = 0;
  let session = null;
  try {
    const libObjects = ["marey.c", "marey_math.c", "marey_hash.c", "marey_play.c"].map((file) =>
      compileC(cc, { sources: [join(RUNTIME_C_DIR, file)], output: join(buildDir, file.replace(/\.c$/, ".o")), objectOnly: true }),
    );

    // The core's undefined symbols (spec §3.1).
    const tool = findNm(cc);
    if (tool.nm === null) {
      say(`core symbol check skipped: ${tool.reason}`);
    } else {
      const check = coreSymbolCheck(tool.nm, libObjects[1], libObjects[0]);
      say(`marey_math.o undefined symbols: ${check.math.join(", ")}`);
      say(`marey.o undefined symbols: ${check.core.join(", ")}`);
      for (const [unit, outside] of [["marey_math.o", check.mathOutside], ["marey.o", check.coreOutside]]) {
        if (outside.length > 0) {
          say(`FAIL  ${unit} references symbols outside the core's allowlist: ${outside.join(", ")}`);
          failed++;
        }
      }
      // A list without these read nothing: marey_math.o calls fmod, and
      // marey.o calls the easing marey_math.o defines.
      for (const [unit, list, symbol] of [
        ["marey_math.o", check.math, "fmod"],
        ["marey.o", check.core, "marey_evaluate_easing"],
      ]) {
        if (!list.includes(symbol)) {
          say(`FAIL  ${unit} lists no ${symbol}: the symbol check read nothing`);
          failed++;
        }
      }
    }

    // §5.2: the unit-level checks (tools/c-check), with a missing compiler a failure.
    const units = runUnitChecks();
    const plain = units.output.replace(ANSI, "");
    for (const line of plain.trimEnd().split(/\r?\n/)) log.push(`vitest: ${line}`);
    say(`unit checks (vitest run tools/c-check, MAREY_REQUIRE_CC=1): exit ${units.status}`);
    for (const line of plain.split(/\r?\n/)) {
      if (/^\s*(Test Files|Tests)\s/.test(line)) say(`  ${line.trim()}`);
    }
    if (units.status !== 0) {
      say("FAIL  the unit checks failed (their full output is in the raw log)");
      failed++;
    }

    const table = readClosedTable();
    const tracked = trackedScenes();
    const scenes = tracked.filter((p) => only === null || p.includes(only));
    say(`scenes: ${scenes.length} tracked .marey files${only === null ? "" : ` matching '${only}'`}; closed table: ${table.size} entries`);
    if (scenes.length === 0) {
      say(`FAIL  no scene to check: ${only === null ? "git ls-files listed no .marey file" : `none matches '${only}'`}`);
      failed++;
    }
    // Without --only, the corpus and the closed table cover one set of scenes, both ways.
    if (only === null) {
      const trackedSet = new Set(tracked.map((p) => resolve(REPO_ROOT, p)));
      const notInTable = [...trackedSet].filter((p) => !table.has(p));
      const notTracked = [...table.keys()].filter((p) => !trackedSet.has(p));
      for (const [what, list] of [
        ["are tracked but not in the closed table", notInTable],
        ["are in the closed table but not tracked", notTracked],
      ]) {
        if (list.length > 0) {
          say(`FAIL  ${list.length} scenes ${what}: ${list.map((p) => relative(REPO_ROOT, p).replace(/\\/g, "/")).join(", ")}`);
          failed++;
        }
      }
    }
    say("");

    session = await openExportSession();
    const ctx = { session, cIdentifier, cc, libObjects, buildDir, table };

    // A few scenes at a time: each export runs on its own page, and a scene's
    // build and runs overlap the next scene's exports. Rows print in path
    // order as soon as every row before them is done.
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

    // The table, in path order, and the raw lines, to the log.
    log.push(...rows.map(formatRow), "");
    for (const r of rows) log.push(...r.raw);
    log.push("");

    const timeline = rows.filter((r) => r.kind === "timeline");
    const physics = rows.filter((r) => r.kind === "physics");
    const errors = rows.filter((r) => r.kind === "error");
    const bad = rows.filter((r) => r.failures.length > 0);
    failed += bad.length;
    const matchedExport = rows.filter((r) => r.cHash !== null && r.cHash === r.exportHash).length;
    const tableGated = timeline.filter((r) => HEX8.test(r.table ?? ""));
    const tableSame = tableGated.filter((r) => r.cHash === r.table).length;
    const physHashed = physics.filter((r) => HEX8.test(r.table ?? ""));
    const physSame = physHashed.filter((r) => r.cHash === r.table).length;
    const extraPlans = timeline.flatMap((r) => r.plans.filter((p) => !p.indefinite));
    const extraOk = extraPlans.filter((p) => p.ok).length;
    const indefinite = timeline.flatMap((r) => r.plans.filter((p) => p.indefinite)).length;
    const evaluated = rows.reduce((n, r) => n + (r.evaluated ?? 0), 0);
    const replayed = rows.reduce((n, r) => n + (r.replayed ?? 0), 0);

    say("");
    say(`gated, export hash: ${matchedExport} of ${rows.length - errors.length} scenes match (${timeline.length} timeline-only, ${physics.length} physics)`);
    say(`gated, closed table: ${tableSame} of ${tableGated.length} timeline-only hashed scenes match`);
    say(`reported, closed table: ${physSame} of ${physHashed.length} physics hashed scenes match (not gated)`);
    if (physHashed.length > physSame) {
      for (const r of physHashed.filter((x) => x.cHash !== x.table)) say(`  differs: ${r.scene}  table ${r.table}  export ${r.exportHash}  C ${r.cHash}`);
    }
    say(`extra plans: ${extraOk} of ${extraPlans.length} match (24 and 60 fps, own length; ${indefinite} scenes have no own length)`);
    say(`objects: ${evaluated} evaluated, ${replayed} replayed from tracks`);
    say(`error samples (do not compile, out of scope): ${errors.length === 0 ? "none" : errors.map((r) => r.scene).join(", ")}`);
    if (bad.length > 0) {
      say(`FAIL  ${bad.length} scenes:`);
      for (const r of bad) say(`  ${r.scene}: ${r.failures.join("; ")}`);
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    say(`check:c: ${failed === 0 ? "all passed" : `${failed} failed`}  (${seconds} s)`);

    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, "check-c.txt"), log.join("\n") + "\n");
    writeFileSync(
      join(OUT_DIR, "check-c.json"),
      JSON.stringify(rows.map(({ raw: _raw, ...r }) => r), null, 2) + "\n",
    );
    console.log(`raw output: ${relative(REPO_ROOT, join(OUT_DIR, "check-c.txt"))}`);
  } finally {
    if (session !== null) await session.close();
    removeBuildDir(buildDir);
  }
  return failed === 0 ? 0 : 1;
}

process.exitCode = await main();
