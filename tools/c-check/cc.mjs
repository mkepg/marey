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
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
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
 * `includes` (and always `runtime/c/`), and `-lm`. Throws with the compiler's
 * output when it fails, which includes any warning, since `-Werror` is set.
 */
export function compileC(cc, { sources, output, includes = [] }) {
  const args = [
    ...C_FLAGS,
    "-I", RUNTIME_C_DIR,
    ...includes.flatMap((dir) => ["-I", dir]),
    ...sources,
    "-o", output,
    "-lm",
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
