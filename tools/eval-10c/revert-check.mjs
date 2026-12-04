/**
 * Delete-and-run checks for Phase 10C (eval/RESULTS-PHASE-10C.md): each entry
 * breaks one rule in one tracked file, runs the check that should catch it,
 * prints the red summary, and puts the file back byte for byte.
 *
 * Groups:
 *   diagnostics  every new diagnostic and error (section 6.1); runs the five
 *                covering test files.
 *   reduced      eval/reducedMotion.test.ts's rules (sections 3.2 and "What
 *                this does not show").
 *   locale       tools/cli-check/locale-check.mjs (section 1.4); rebuilds the
 *                package before each run and once more after the last restore.
 *
 * Usage, from the repository root with a capital drive letter on Windows:
 *   node tools/eval-10c/revert-check.mjs [group] [code-prefix]
 *
 * Every file the chosen mutations touch must have no uncommitted change
 * (`git diff --quiet`) before the run starts, or nothing runs. Each mutated
 * file is restored in a `finally` as soon as its check returns, including
 * when the check throws. Ctrl+C stops the check that is running; the script
 * ignores the signal itself (a listener that does nothing, so Node does not
 * end it first), sees that check end on a signal or on an interrupted exit
 * status (130, or Windows' 0xC000013A), restores the file, and stops with
 * exit 130 instead of going on to the next mutation. A process killed outright (Windows'
 * TerminateProcess, SIGKILL) restores nothing; since only clean tracked files
 * are mutated, `git checkout -- <file>` then restores the one named in the
 * last "mutating" line. The script writes nothing else: its output goes to
 * stdout.
 *
 * vitest finds no tests when the working directory's drive letter is lower
 * case (docs/engineering-lessons.md, section 6), as Git Bash's `/c/...` gives
 * it, so child processes run with the drive letter upper-cased.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";

const DIAGNOSTIC_TESTS = [
  "src/compiler/values.test.ts",
  "src/cli/valueArgs.test.ts",
  "src/cli/check.test.ts",
  "src/compiler/typeChecker/maxWidth.test.ts",
  "src/compiler/derive/reduceMotion.test.ts",
];
const vitest = (...args) => [process.execPath, ["node_modules/vitest/vitest.mjs", "run", ...args]];
const RUN = {
  diagnostics: vitest(...DIAGNOSTIC_TESTS),
  reduced: vitest("--config", "eval/vitest.config.ts", "eval/reducedMotion.test.ts"),
  locale: [process.execPath, ["tools/cli-check/locale-check.mjs"]],
};

const ORIGINAL_EASINGS = 'export const EASING_VALUES = ["linear", "easeIn", "easeOut", "easeInOut", "spring"] as const;';
const REDUCED_EASING = 'easing: anim.loop || anim.yoyo ? "hold" : "cut" });';

const MUTATIONS = [
  // diagnostics
  { group: "diagnostics", code: "VALUE_UNKNOWN", file: "src/compiler/parser/parseBinding.ts", from: "    if (known === undefined) {", to: "    if (known === undefined) { if (false)" },
  { group: "diagnostics", code: "VALUE_NOT_SETTABLE", file: "src/compiler/parser/parseBinding.ts", from: '      pushValueError(state, "VALUE_NOT_SETTABLE",', to: '      if (false) pushValueError(state, "VALUE_NOT_SETTABLE",' },
  { group: "diagnostics", code: "VALUE_KIND", file: "src/compiler/parser/parseBinding.ts", from: '        pushValueError(\n          state,\n          "VALUE_KIND",', to: '        if (false) pushValueError(\n          state,\n          "VALUE_KIND",' },
  { group: "diagnostics", code: "VALUE_FILE (unreadable)", file: "src/cli/valueArgs.ts", from: "return { error: `[VALUE_FILE] Cannot read", to: "return { values: {}, x: `[VALUE_FILE] Cannot read" },
  { group: "diagnostics", code: "VALUE_FILE (not JSON)", file: "src/cli/valueArgs.ts", from: "return { error: `[VALUE_FILE] '${file}' is not valid JSON.", to: "return { values: {}, x: `[VALUE_FILE] '${file}' is not valid JSON." },
  { group: "diagnostics", code: "VALUE_FILE (not an object)", file: "src/cli/valueArgs.ts", from: "return { error: `[VALUE_FILE] '${file}' must hold one JSON object", to: "return { values: {}, x: `[VALUE_FILE] '${file}' must hold one JSON object" },
  { group: "diagnostics", code: "VALUE_FILE (not a string)", file: "src/cli/valueArgs.ts", from: "return { error: `[VALUE_FILE] '${file}': the value of", to: "return { values: {}, x: `[VALUE_FILE] '${file}': the value of" },
  { group: "diagnostics", code: "TYPE_TEXT_UNMEASURABLE", file: "src/compiler/typeChecker/validator.ts", from: '        if ("missing" in measured) {', to: '        if (false && "missing" in measured) {' },
  { group: "diagnostics", code: "motion enum diagnostic", file: "src/compiler/typeChecker/validator.ts", from: '      if (val.kind === "motion" && !(MOTION_VALUES', to: '      if (false && val.kind === "motion" && !(MOTION_VALUES' },
  { group: "diagnostics", code: "easing: cut is unknown in source", file: "src/compiler/languageContract.ts", from: ORIGINAL_EASINGS, to: ORIGINAL_EASINGS.replace('"spring"]', '"spring", "cut", "hold"]') },
  // reduced
  { group: "reduced", code: "cut row", file: "src/compiler/derive/reduceMotion.ts", from: REDUCED_EASING, to: 'easing: anim.loop || anim.yoyo ? "hold" : anim.easing });' },
  { group: "reduced", code: "hold row", file: "src/compiler/derive/reduceMotion.ts", from: REDUCED_EASING, to: 'easing: anim.loop || anim.yoyo ? anim.easing : "cut" });' },
  { group: "reduced", code: "alpha and colour reduced", file: "src/compiler/derive/reduceMotion.ts", from: 'new Set(["position", "rotation", "scale"])', to: 'new Set(["position", "rotation", "scale", "alpha", "color"])' },
  { group: "reduced", code: "duration halved", file: "src/compiler/derive/reduceMotion.ts", from: REDUCED_EASING, to: 'easing: anim.loop || anim.yoyo ? "hold" : "cut", duration: anim.duration / 2 });' },
  { group: "reduced", code: "reduceMotion not applied", file: "src/compiler/compileSource.ts", from: 'options.motion === "reduced" ? reduceMotion(written) : written;', to: 'options.motion === "reduced" ? written : written;' },
  { group: "reduced", code: "a baseline table entry changed", file: "src/compiler/renderer/sceneFrameHashes.test.ts", from: '"../../../docs/media/bars-reveal.marey": "43daf7ed",', to: '"../../../docs/media/bars-reveal.marey": "43daf7ee",' },
  { group: "reduced", code: "one tick: cut read as 1 at t = 0", file: "src/compiler/renderer/easing.ts", from: '  if (easing === "hold") return 0;', to: '  if (easing === "hold") return 0; if (easing === "cut") return 1;' },
  // locale
  { group: "locale", code: "the shrink removed", file: "src/compiler/typeChecker/builder.ts", from: "  return (fontSize * maxWidth) / measured.width;", to: "  return fontSize;" },
  { group: "locale", code: "the fit test removed", file: "src/compiler/typeChecker/builder.ts", from: '  if (!("width" in measured) || measured.width <= maxWidth) return fontSize;', to: '  if (!("width" in measured)) return fontSize;' },
  { group: "locale", code: "values dropped in the export page", file: "src/compiler/export/rasterExport.ts", from: "compileSource(opts.source, { values: opts.values, motion: opts.motion })", to: "compileSource(opts.source, { motion: opts.motion })" },
  { group: "locale", code: "text drawn 1% larger than the IR says", file: "src/compiler/renderer/builder.ts", from: "        fontSize: props.fontSize,", to: "        fontSize: props.fontSize * 1.01," },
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

/** A child stopped by Ctrl+C: 128 + SIGINT, or Windows' STATUS_CONTROL_C_EXIT. */
const INTERRUPTED_STATUS = new Set([130, 0xc000013a]);
class Interrupted extends Error {}
function stopIfInterrupted(r, what) {
  if (r.signal || INTERRUPTED_STATUS.has(r.status)) {
    throw new Interrupted(`${what} was interrupted (${r.signal ?? `exit ${r.status}`}); stopping`);
  }
}

const CWD = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const run = ([cmd, args]) => {
  const r = spawnSync(cmd, args, { cwd: CWD, encoding: "utf8", maxBuffer: 256 << 20 });
  stopIfInterrupted(r, "the check");
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};
const buildPackage = () => {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const r = spawnSync(npm, ["run", "build:package"], { cwd: CWD, encoding: "utf8", shell: process.platform === "win32" });
  stopIfInterrupted(r, "build:package");
  if (r.status !== 0) throw new Error(`build:package failed:\n${r.stdout}${r.stderr}`);
};

function summary(group, { status, out }) {
  const lines = [];
  if (group === "locale") {
    for (const l of out.split(/\r?\n/)) if (/^FAIL|^locale-check:/.test(l)) lines.push(l);
  } else {
    const tests = /Tests\s+(.*)/.exec(out)?.[1]?.trim();
    if (tests) lines.push(`Tests ${tests}`);
    for (const m of out.matchAll(/^\s*(?:×|FAIL)\s+(.*)$/gm)) lines.push(m[1].trim());
    for (const m of out.matchAll(/^(AssertionError: .*|\+\s+".*|\+\s+scene\..*)$/gm)) lines.push(m[1].slice(0, 240));
  }
  return { status, lines: [...new Set(lines)].slice(0, 16) };
}

const [groupArg, codeArg] = process.argv.slice(2);
const chosen = MUTATIONS.filter((m) => (!groupArg || m.group === groupArg) && (!codeArg || m.code.startsWith(codeArg)));
const groups = [...new Set(chosen.map((m) => m.group))];
const dirty = [...new Set(chosen.map((m) => m.file))].filter((f) => spawnSync("git", ["diff", "--quiet", "--", f]).status !== 0);
if (dirty.length > 0) {
  console.error(`uncommitted changes in ${dirty.join(", ")}; nothing was run`);
  process.exit(2);
}
let rebuilt = false;

try {
  for (const group of groups) {
    if (group === "locale") buildPackage();
    const base = summary(group, run(RUN[group]));
    console.log(`\n=== ${group}: unbroken, exit ${base.status}${base.lines.length ? `; ${base.lines.at(-1)}` : ""}`);
    for (const m of chosen.filter((x) => x.group === group)) {
      if (spawnSync("git", ["diff", "--quiet", "--", m.file]).status !== 0) {
        throw new Error(`${m.file} has uncommitted changes; refusing to mutate it`);
      }
      const original = readFileSync(m.file, "utf8");
      const count = original.split(m.from).length - 1;
      if (count !== 1) {
        console.log(`\n${m.code}: anchor found ${count} times in ${m.file}; not run`);
        continue;
      }
      pending.set(m.file, original);
      console.log(`\nmutating ${m.file}`);
      try {
        writeFileSync(m.file, original.replace(m.from, m.to));
        if (group === "locale") { buildPackage(); rebuilt = true; }
        const s = summary(group, run(RUN[group]));
        console.log(`\n${m.code}  (${m.file})  exit ${s.status}`);
        for (const l of s.lines) console.log(`  ${l}`);
      } finally {
        restoreAll();
      }
      const after = execFileSync("git", ["diff", "--stat", "--", m.file], { encoding: "utf8" }).trim();
      console.log(`  restored: git diff --stat ${after === "" ? "empty" : after}`);
    }
    if (group === "locale") { buildPackage(); rebuilt = false; }
    const again = summary(group, run(RUN[group]));
    console.log(`=== ${group}: after every restore, exit ${again.status}${again.lines.length ? `; ${again.lines.at(-1)}` : ""}`);
  }
} catch (e) {
  if (!(e instanceof Interrupted)) throw e;
  restoreAll();
  console.error(`\n${e.message}`);
  process.exitCode = 130;
} finally {
  restoreAll();
  // The package was built from a mutated file; build it again from the restored one.
  if (rebuilt) buildPackage();
}
