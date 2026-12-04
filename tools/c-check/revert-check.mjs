/**
 * Delete-and-run checks for the refusals Phase 10D added (eval/RESULTS-PHASE-10D.md,
 * section 6.1): each entry disables one refusal in one tracked file, runs
 * the tests that should catch it, prints the red summary, and puts the file
 * back byte for byte.
 *
 * Groups:
 *   export   the C export's refusals (`cHeader.ts`, the export page, the CLI
 *            driver); runs their TypeScript tests and `cheader.test.ts`.
 *   runtime  the C runtime's: `marey_init`'s status codes, the rasteriser's
 *            and earcut's limits, `marey_play`'s options, the compile-time
 *            guards and the core's include and symbol allowlists; runs
 *            `vitest run tools/c-check`.
 *
 * Every C test runs under `MAREY_REQUIRE_CC=1`, so a missing compiler fails
 * instead of skipping. A mutation is written so that the build still
 * compiles under `-Werror` (a refusal is disabled with `0 &&` or `false &&`,
 * never deleted, so no parameter becomes unused): a test that goes red on a
 * compile error would prove nothing about the refusal.
 *
 * A mutation marked `unreachable` disables a guard no input can reach (the
 * reason is stated beside it): it must stay green, and the run reports it
 * apart from the others rather than as a red. If one goes red, the guard is
 * reachable after all: the run counts it on its own line and exits 1.
 *
 * Usage, from the repository root:
 *   node tools/c-check/revert-check.mjs [group] [name-prefix]
 *
 * Every file the chosen mutations touch must have no uncommitted change
 * (`git diff --quiet`) before the run starts, or nothing runs. Each mutated
 * file is restored in a `finally` as soon as its tests return, including
 * when they throw. A process killed outright restores nothing; since only
 * clean tracked files are mutated, `git checkout -- <file>` then restores
 * the one named in the last "mutating" line.
 *
 * vitest finds no tests when the working directory's drive letter is lower
 * case (docs/engineering-lessons.md, section 6), so child processes run with
 * the drive letter upper-cased.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";

const vitest = (...files) => [process.execPath, ["node_modules/vitest/vitest.mjs", "run", ...files]];
const RUN = {
  export: vitest(
    "src/compiler/export/cHeader.test.ts",
    "src/exportPage/main.test.ts",
    "src/cli/exportDriver.test.ts",
    "src/cli/exportArgs.test.ts",
    "tools/c-check/cheader.test.ts",
  ),
  runtime: vitest("tools/c-check"),
};

const CH = "src/compiler/export/cHeader.ts";
const MAREY_C = "runtime/c/marey.c";
const RASTER_C = "runtime/c/marey_raster.c";

const MUTATIONS = [
  // export
  { group: "export", name: "a number C cannot hold (NaN, an infinity)", file: CH, from: "  if (!Number.isFinite(x)) {", to: "  if (false && !Number.isFinite(x)) {" },
  { group: "export", name: "a lone high surrogate", file: CH, from: "      if (!(low >= 0xdc00 && low <= 0xdfff)) {", to: "      if (false && !(low >= 0xdc00 && low <= 0xdfff)) {" },
  { group: "export", name: "a lone low surrogate", file: CH, from: "    } else if (unit >= 0xdc00 && unit <= 0xdfff) {", to: "    } else if (false && unit >= 0xdc00 && unit <= 0xdfff) {" },
  { group: "export", name: "U+0000 in a string", file: CH, from: "    if (cp === 0) {", to: "    if (false && cp === 0) {" },
  { group: "export", name: "a string longer than 4095 bytes", file: CH, from: "    if (bytes.length > MAX_LITERAL_BYTES) {", to: "    if (false && bytes.length > MAX_LITERAL_BYTES) {" },
  { group: "export", name: "an identifier that is not C", file: CH, from: "  if (!IDENTIFIER.test(identifier)) {", to: "  if (false && !IDENTIFIER.test(identifier)) {" },
  { group: "export", name: "a physics scene without sampled frames", file: CH, from: "    if (!frames) {", to: "    if (false && !frames) {" },
  { group: "export", name: "sampled frames that are not the plan's count", file: CH, from: "    if (frames.length !== plan.frameCount) {", to: "    if (false && frames.length !== plan.frameCount) {" },
  { group: "export", name: "a frame without a tracked object's snapshot", file: CH, from: "        if (!s) throw new Error(`[export] Frame ${frame.index} has no snapshot of", to: "        if (false && !s) throw new Error(`[export] Frame ${frame.index} has no snapshot of" },
  {
    group: "export",
    name: "a physics step on an evaluated object",
    file: CH,
    from: '            if (!("property" in sub)) {',
    to: '            if (false && !("property" in sub)) {',
    // The guard sits under `track < 0`, which `hasPhysicsAnywhere(props)`
    // decides with the same `!("property" in sub)` test over every step and
    // parallel sub-step of every sequence, a superset of the `sequences[0]`
    // this loop reads. No layout reaches it, so no test can go red.
    unreachable: "hasPhysicsAnywhere already made any object with a physics step a track",
  },
  { group: "export", name: "an animated property C does not know", file: CH, from: "  if (code === undefined) throw", to: "  if (false && code === undefined) throw" },
  { group: "export", name: "the export page: a C request without an identifier", file: "src/exportPage/main.ts", from: "      if (request.identifier === undefined) {", to: "      if (false && request.identifier === undefined) {" },
  { group: "export", name: "the CLI driver: a C export without an identifier", file: "src/cli/exportDriver.ts", from: '  if (opts.format === "c" && opts.identifier === undefined) {', to: '  if (false && opts.format === "c" && opts.identifier === undefined) {' },
  // runtime
  { group: "runtime", name: "MAREY_ERR_ARGUMENT (a null player or scene)", file: MAREY_C, from: "  if (player == NULL || scene == NULL) return MAREY_ERR_ARGUMENT;", to: "  if (0 && (player == NULL || scene == NULL)) return MAREY_ERR_ARGUMENT;" },
  { group: "runtime", name: "MAREY_ERR_STORAGE (null storage)", file: MAREY_C, from: "  if (storage == NULL || storage_size < marey_storage_size(scene)) return MAREY_ERR_STORAGE;", to: "  if ((0 && storage == NULL) || storage_size < marey_storage_size(scene)) return MAREY_ERR_STORAGE;" },
  { group: "runtime", name: "MAREY_ERR_STORAGE (too little storage)", file: MAREY_C, from: "  if (storage == NULL || storage_size < marey_storage_size(scene)) return MAREY_ERR_STORAGE;", to: "  if (storage == NULL || (0 && storage_size < marey_storage_size(scene))) return MAREY_ERR_STORAGE;" },
  { group: "runtime", name: "MAREY_ERR_FPS (a rate that does not divide 120)", file: MAREY_C, from: "  if (fps == 0 || MAREY_TICK_HZ % fps != 0) return MAREY_ERR_FPS;", to: "  if (fps == 0) return MAREY_ERR_FPS;" },
  { group: "runtime", name: "MAREY_ERR_FRAME_COUNT (zero frames)", file: MAREY_C, from: "  if (frame_count == 0) return MAREY_ERR_FRAME_COUNT;", to: "  if (0 && frame_count == 0) return MAREY_ERR_FRAME_COUNT;" },
  { group: "runtime", name: "MAREY_ERR_PLAN (a physics scene at another plan)", file: MAREY_C, from: "  if (scene->track_count > 0 && (fps != scene->fps", to: "  if (0 && scene->track_count > 0 && (fps != scene->fps" },
  { group: "runtime", name: "MAREY_ERR_ALIGNMENT (storage one byte off)", file: MAREY_C, from: "  if ((uintptr_t)storage % STORAGE_ALIGNMENT != 0) return MAREY_ERR_ALIGNMENT;", to: "  if (0 && (uintptr_t)storage % STORAGE_ALIGNMENT != 0) return MAREY_ERR_ALIGNMENT;" },
  {
    group: "runtime",
    name: "MAREY_ERR_STORAGE (a scene too large to size)",
    file: MAREY_C,
    from: "  if (marey_storage_size(scene) == 0 && (scene->object_count > 0 || scene->animation_count > 0)) return MAREY_ERR_STORAGE;",
    to: "  if (0 && marey_storage_size(scene) == 0 && (scene->object_count > 0 || scene->animation_count > 0)) return MAREY_ERR_STORAGE;",
    // Two uint32_t counts at most 112 bytes each cannot wrap a 64-bit size_t,
    // so marey_storage_size never returns 0 for a scene with anything in it
    // on the hosts these tests run on. A 32-bit build reaches it; the record
    // of that build is in eval/RESULTS-PHASE-10D.md.
    unreachable: "a 64-bit size_t holds the storage size of any two uint32_t counts",
  },
  { group: "runtime", name: "a circle too large to draw", file: RASTER_C, from: "  if (!(segments <= MAX_CIRCLE_SEGMENTS)) {", to: "  if (0 && !(segments <= MAX_CIRCLE_SEGMENTS)) {" },
  { group: "runtime", name: "a polygon earcut could not triangulate", file: RASTER_C, from: "      if (triangles < 0) {", to: "      if (0 && triangles < 0) {" },
  { group: "runtime", name: "earcut's node pool bound", file: "runtime/c/marey_earcut.c", from: "  if (s->used >= s->cap) {", to: "  if (0 && s->used >= s->cap) {" },
  { group: "runtime", name: "a drawing size above 65535", file: RASTER_C, from: "    if (width > 65535 || height > 65535 || !(lw > 0 && lh > 0)) return 0;", to: "    if (!(lw > 0 && lh > 0)) return 0;" },
  { group: "runtime", name: "marey_play: a --size past 65535", file: "runtime/c/marey_play.c", from: "  if (end == text || *end != 'x' || a == 0 || a > 65535) return 0;", to: "  if (end == text || *end != 'x' || a == 0) return 0;" },
  { group: "runtime", name: "marey_play: --png-frames or --size without --png", file: "runtime/c/marey_play.c", from: "  if (png.dir == NULL && (png.frames != NULL || png.width != 0)) {", to: "  if (0 && png.dir == NULL && (png.frames != NULL || png.width != 0)) {" },
  { group: "runtime", name: "#error when FLT_EVAL_METHOD is not 0", file: "runtime/c/marey_math.h", from: "#if !defined(FLT_EVAL_METHOD) || FLT_EVAL_METHOD != 0", to: "#if 0" },
  { group: "runtime", name: "the core's symbol allowlist (cos called in marey_math.c)", file: "runtime/c/marey_math.c", from: "#include <math.h>\n", to: "#include <math.h>\ndouble marey_probe_cos(double x);\ndouble marey_probe_cos(double x) { return cos(x); }\n" },
  { group: "runtime", name: "the core's include allowlist (<stdio.h> in marey.c)", file: MAREY_C, from: "#include <string.h>\n", to: "#include <string.h>\n#include <stdio.h>\n" },
];

/** Files currently mutated, with their original text, for every exit path to restore. */
const pending = new Map();
function restoreAll() {
  for (const [file, text] of pending) writeFileSync(file, text);
  pending.clear();
}
process.on("uncaughtException", (e) => {
  restoreAll();
  console.error(e);
  process.exit(1);
});
/**
 * Ctrl+C reaches this process as well as the check it is running. Without a
 * listener, Node's default action ends this process at once, before any
 * `finally` can put a mutated file back. A listener that does nothing keeps
 * it alive: the check ends on the signal, `spawnSync` returns, and the
 * interrupted status below restores the file and stops the run.
 */
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {});

const CWD = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const run = ([cmd, args]) => {
  const r = spawnSync(cmd, args, {
    cwd: CWD,
    env: { ...process.env, MAREY_REQUIRE_CC: "1" },
    encoding: "utf8",
    maxBuffer: 256 << 20,
  });
  if (r.signal || r.status === 130 || r.status === 0xc000013a) {
    restoreAll();
    console.error("the tests were interrupted; stopping");
    process.exit(130);
  }
  return { status: r.status, out: ((r.stdout ?? "") + (r.stderr ?? "")).replace(/\x1b\[[0-9;]*m/g, "") };
};

function summary({ status, out }) {
  const lines = [];
  const tests = /Tests\s+(.*)/.exec(out)?.[1]?.trim();
  if (tests) lines.push(`Tests ${tests}`);
  for (const m of out.matchAll(/^\s*×\s+(.*)$/gm)) lines.push(`× ${m[1].trim()}`);
  for (const m of out.matchAll(/^((?:AssertionError|Error|TypeError): .*)$/gm)) lines.push(m[1].slice(0, 240));
  for (const m of out.matchAll(/error: (.*)$/gm)) lines.push(`cc error: ${m[1].slice(0, 200)}`);
  return { status, lines: [...new Set(lines)].slice(0, 14) };
}

const [groupArg, nameArg] = process.argv.slice(2);
const chosen = MUTATIONS.filter((m) => (!groupArg || m.group === groupArg) && (!nameArg || m.name.startsWith(nameArg)));
if (chosen.length === 0) {
  console.error("no mutation matches; nothing was run");
  process.exit(2);
}
const dirty = [...new Set(chosen.map((m) => m.file))].filter((f) => spawnSync("git", ["diff", "--quiet", "--", f]).status !== 0);
if (dirty.length > 0) {
  console.error(`uncommitted changes in ${dirty.join(", ")}; nothing was run`);
  process.exit(2);
}

let stillGreen = 0;
let unreachable = 0;
// A guard recorded as unreachable whose tests went red: the record is wrong.
let unreachableRed = 0;
try {
  for (const group of [...new Set(chosen.map((m) => m.group))]) {
    const base = summary(run(RUN[group]));
    console.log(`\n=== ${group}: unbroken, exit ${base.status}; ${base.lines[0] ?? "no test summary"}`);
    if (base.status !== 0) {
      for (const l of base.lines) console.log(`  ${l}`);
      throw new Error(`the ${group} tests fail before any mutation`);
    }
    for (const m of chosen.filter((x) => x.group === group)) {
      const original = readFileSync(m.file, "utf8");
      const count = original.split(m.from).length - 1;
      if (count !== 1) {
        console.log(`\n${m.name}: anchor found ${count} times in ${m.file}; not run`);
        stillGreen++;
        continue;
      }
      pending.set(m.file, original);
      console.log(`\nmutating ${m.file}`);
      try {
        writeFileSync(m.file, original.replace(m.from, m.to));
        const s = summary(run(RUN[group]));
        if (m.unreachable) {
          if (s.status !== 0) unreachableRed++;
          unreachable++;
          console.log(`${m.name}  (${m.file})  exit ${s.status}  ${s.status === 0 ? `green, as expected: unreachable (${m.unreachable})` : "RED, but the guard was recorded as unreachable"}`);
        } else {
          if (s.status === 0) stillGreen++;
          console.log(`${m.name}  (${m.file})  exit ${s.status}${s.status === 0 ? "  STILL GREEN" : ""}`);
        }
        for (const l of s.lines) console.log(`  ${l}`);
      } finally {
        restoreAll();
      }
      const after = execFileSync("git", ["diff", "--stat", "--", m.file], { encoding: "utf8" }).trim();
      console.log(`  restored: git diff --stat ${after === "" ? "empty" : after}`);
    }
    const again = summary(run(RUN[group]));
    console.log(`=== ${group}: after every restore, exit ${again.status}; ${again.lines[0] ?? "no test summary"}`);
  }
} finally {
  restoreAll();
}
console.log(
  `\nrevert-check: ${chosen.length - unreachable - stillGreen} of ${chosen.length - unreachable} mutations went red` +
    (unreachable - unreachableRed > 0 ? `; ${unreachable - unreachableRed} guarded nothing reachable and stayed green` : "") +
    (unreachableRed > 0 ? `; ${unreachableRed} recorded as unreachable went RED` : ""),
);
process.exitCode = stillGreen === 0 && unreachableRed === 0 ? 0 : 1;
