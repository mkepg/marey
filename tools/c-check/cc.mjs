/**
 * The C toolchain harness for `runtime/c/` (Phase 10D spec §4).
 *
 * Finds a C compiler, compiles with the runtime's exact flags, and runs the
 * result. The compiler is `MAREY_CC` when that is set, else `cc`, else `gcc`.
 * When `MAREY_CC` is set it is the only candidate: a named compiler that does
 * not run is reported, not silently replaced by whatever is on `PATH`.
 *
 * A machine without a compiler skips the C tests with a visible message.
 * `MAREY_REQUIRE_CC=1` (set in CI) turns that skip into a failure, so a CI
 * runner that lost its compiler cannot report the C checks as passed.
 *
 * Build products go under the operating system's temporary directory, never
 * into the repository.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The runtime's flags, exactly (spec §3.1). Nothing is added to them. */
export const C_FLAGS = Object.freeze([
  "-std=c99",
  "-pedantic",
  "-Wall",
  "-Wextra",
  "-Werror",
  "-ffp-contract=off",
]);

/** The repository root and `runtime/c/`, resolved from this file. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const RUNTIME_C_DIR = join(REPO_ROOT, "runtime", "c");

/** An executable's file name on this platform: Windows needs `.exe`. */
export function exeName(base, platform = process.platform) {
  return platform === "win32" ? `${base}.exe` : base;
}

/** True when `cc --version` starts and exits 0 under `env`. */
function runs(cc, env) {
  const r = spawnSync(cc, ["--version"], { env, encoding: "utf8", windowsHide: true });
  return !r.error && r.status === 0;
}

/**
 * Finds the compiler to use under `env`.
 *
 * Returns `{ cc }` on success. Otherwise returns `{ cc: null, reason }`, or
 * throws when `env.MAREY_REQUIRE_CC` is `"1"`, so a required compiler that is
 * missing fails the caller instead of skipping it.
 */
export function resolveCompiler(env = process.env) {
  const named = env.MAREY_CC;
  const candidates = named ? [named] : ["cc", "gcc"];
  for (const cc of candidates) {
    if (runs(cc, env)) return { cc, reason: null };
  }
  const reason = named
    ? `MAREY_CC=${named} does not run`
    : "no C compiler found (tried cc and gcc; set MAREY_CC to choose one)";
  if (env.MAREY_REQUIRE_CC === "1") {
    throw new Error(`MAREY_REQUIRE_CC=1, but ${reason}`);
  }
  return { cc: null, reason };
}

/** A fresh build directory under the system temporary directory. */
export function makeBuildDir(label) {
  return mkdtempSync(join(tmpdir(), `marey-c-${label}-`));
}

export function removeBuildDir(dir) {
  rmSync(dir, { recursive: true, force: true });
}

/**
 * Compiles and links `sources` into `output` with `C_FLAGS`, `-I` for each of
 * `includes` (and always `runtime/c/`), and `-lm`. With `objectOnly`, it
 * compiles one source to an object file (`-c`) and links nothing.
 * `extraFlags` follow `C_FLAGS`; they are for tests that show a build the
 * runtime refuses, never for building the runtime. Throws with the
 * compiler's output when it fails, which includes any warning, since
 * `-Werror` is set.
 */
export function compileC(cc, { sources, output, includes = [], objectOnly = false, extraFlags = [] }) {
  if (objectOnly && sources.length !== 1) {
    throw new Error("compileC: objectOnly compiles exactly one source");
  }
  const args = [
    ...C_FLAGS,
    ...extraFlags,
    "-I", RUNTIME_C_DIR,
    ...includes.flatMap((dir) => ["-I", dir]),
    ...(objectOnly ? ["-c"] : []),
    ...sources,
    "-o", output,
    ...(objectOnly ? [] : ["-lm"]),
  ];
  const r = spawnSync(cc, args, { encoding: "utf8", windowsHide: true });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    throw new Error(`${cc} ${args.join(" ")}\nexited ${r.status}\n${r.stdout}${r.stderr}`);
  }
  return output;
}

/** Runs `exe` with `args` and returns its standard output. Throws on a non-zero exit. */
export function runExe(exe, args = []) {
  const r = spawnSync(exe, args, {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1 << 30,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    throw new Error(`${exe} exited ${r.status}\n${r.stderr}`);
  }
  return r.stdout;
}

/**
 * The only external symbols the runtime core may reference (spec §3.1).
 *
 * From libm, the five functions that are exact or correctly rounded under
 * IEEE-754 and C99 Annex F, so none brings an approximation in.
 *
 * From libc, four `<string.h>` functions. `<string.h>` is one of the core's
 * allowed headers, and these four do no floating-point arithmetic and
 * allocate nothing. A compiler also emits calls to `memcpy` and `memset` on
 * its own, for a struct copy or a zeroed initialiser, so a core unit can
 * reference them without naming them.
 *
 * From the toolchain, the support routines a compiler inserts on its own
 * for the fixed flags, listed by name in `CORE_TOOLCHAIN_SYMBOLS`. None is
 * called by the runtime's source and none does arithmetic on its values.
 * Anything else fails the check until it is added here with its reason.
 */
export const CORE_LIBM_SYMBOLS = Object.freeze(["sqrt", "fmod", "floor", "trunc", "fabs"]);
export const CORE_LIBC_SYMBOLS = Object.freeze(["memcpy", "memset", "memmove", "memcmp"]);

/**
 * Toolchain-inserted symbols, each named, none written in the runtime.
 *
 * - `__stack_chk_fail`, `__stack_chk_guard`: gcc's stack protector. Ubuntu's
 *   gcc (the CI runner's) enables `-fstack-protector-strong` by default, so a
 *   function with a local array reads the guard and calls the failure
 *   routine when its canary is overwritten. `__stack_chk_fail_local` is the
 *   same routine as 32-bit position-independent code calls it. The flags are
 *   fixed (spec §3.1), so the protector is accepted rather than turned off.
 * - `___chkstk_ms`, `__chkstk_ms`: the stack probe a Windows target (MinGW
 *   gcc; the name gains an underscore on 32-bit) calls before a frame larger
 *   than a page, so the guard page is touched in order. It moves the stack
 *   pointer and nothing else.
 */
export const CORE_TOOLCHAIN_SYMBOLS = Object.freeze([
  "__stack_chk_fail",
  "__stack_chk_fail_local",
  "__stack_chk_guard",
  "___chkstk_ms",
  "__chkstk_ms",
]);

/** Every external symbol a core unit may reference: libm, libc and toolchain. */
export const CORE_ALLOWED_SYMBOLS = Object.freeze([
  ...CORE_LIBM_SYMBOLS,
  ...CORE_LIBC_SYMBOLS,
  ...CORE_TOOLCHAIN_SYMBOLS,
]);

/** The directory `cmd` runs from: its own when it is a path, else the first match on `PATH`. */
function commandDir(cmd, env) {
  if (/[\\/]/.test(cmd)) return dirname(cmd);
  const names = process.platform === "win32" && !/\.exe$/i.test(cmd) ? [cmd, `${cmd}.exe`] : [cmd];
  for (const dir of (env.PATH ?? env.Path ?? "").split(delimiter)) {
    if (!dir) continue;
    if (names.some((n) => existsSync(join(dir, n)))) return dir;
  }
  return null;
}

/**
 * Finds an `nm` that matches the compiler: beside it first (with the
 * compiler's target prefix, as in `x86_64-w64-mingw32-nm`, then plain `nm`
 * and `llvm-nm`), then `nm` and `llvm-nm` on `PATH`.
 *
 * Returns `{ nm }`, or `{ nm: null, reason }`, or throws under
 * `MAREY_REQUIRE_CC=1`, as `resolveCompiler` does.
 */
export function findNm(cc, env = process.env) {
  const candidates = [];
  const dir = commandDir(cc, env);
  if (dir) {
    const base = basename(cc).replace(/\.exe$/i, "");
    const prefix = /^(.*-)?(?:gcc|cc|clang)(?:-[\d.]+)?$/.exec(base)?.[1] ?? "";
    for (const n of [`${prefix}nm`, "nm", "llvm-nm"]) candidates.push(join(dir, exeName(n)));
  }
  candidates.push("nm", "llvm-nm");
  for (const nm of new Set(candidates)) {
    if (/[\\/]/.test(nm) && !existsSync(nm)) continue;
    if (runs(nm, env)) return { nm, reason: null };
  }
  const reason = `no nm found beside ${cc} or on PATH`;
  if (env.MAREY_REQUIRE_CC === "1") throw new Error(`MAREY_REQUIRE_CC=1, but ${reason}`);
  return { nm: null, reason };
}

/**
 * The undefined symbols of `objectFile`, as `nm -u` lists them, sorted. A
 * Mach-O object's leading underscore is removed, so names read as in C.
 */
export function undefinedSymbols(nm, objectFile) {
  const out = runExe(nm, ["-u", objectFile]);
  const names = out
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/).pop() ?? "")
    .filter((name) => name !== "")
    .map((name) => (process.platform === "darwin" ? name.replace(/^_/, "") : name));
  return [...new Set(names)].sort();
}

/** The global symbols `objectFile` defines, as `nm -g --defined-only` lists them. */
export function definedSymbols(nm, objectFile) {
  const out = runExe(nm, ["-g", "--defined-only", objectFile]);
  const names = out
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/).pop() ?? "")
    .filter((name) => name !== "")
    .map((name) => (process.platform === "darwin" ? name.replace(/^_/, "") : name));
  return [...new Set(names)].sort();
}

/**
 * The core's undefined-symbol check (spec §3.1) over its two units.
 * `marey_math.o` may reference only `CORE_ALLOWED_SYMBOLS`; `marey.o` may
 * also reference what `marey_math.o` defines, and nothing from the desktop
 * units. Returns each unit's undefined symbols and those outside its
 * allowlist.
 */
export function coreSymbolCheck(nm, mathObject, coreObject) {
  const allowed = new Set(CORE_ALLOWED_SYMBOLS);
  const mathDefines = definedSymbols(nm, mathObject);
  const coreAllowed = new Set([...allowed, ...mathDefines]);
  const math = undefinedSymbols(nm, mathObject);
  const core = undefinedSymbols(nm, coreObject);
  return {
    math,
    core,
    mathDefines,
    mathOutside: math.filter((s) => !allowed.has(s)),
    coreOutside: core.filter((s) => !coreAllowed.has(s)),
  };
}
