import { readFileSync } from "node:fs";
import { compileSource } from "../compiler/compileSource";
import { planExport, type ExportDiagnosticCode } from "../compiler/export/exportContract";
import type { CompilerError } from "../compiler/types";
import { parseValueArgs } from "./valueArgs";
import { parseMotionArg } from "./motionArg";
import type { MotionMode } from "../compiler/compileSource";

export interface CheckArgs {
  readonly files: readonly string[];
  readonly exportReady: boolean;
  readonly fps: number | null;
  readonly reporter: Reporter;
  /** From `--set` and `--values`; replaces top-level string and colour `let`s. */
  readonly values: Readonly<Record<string, string>>;
  /** From `--motion`; `reduced` checks the reduced-motion variant. */
  readonly motion: MotionMode;
  readonly error: string | null;
}

export type Reporter = "text" | "github";
const REPORTERS: readonly Reporter[] = ["text", "github"];

/**
 * The rate `--export-ready` probes with when the caller gave no `--fps`.
 *
 * It divides TICK_HZ (120), so `planExport`'s own EXPORT_UNSUPPORTED_FPS can
 * never fire *because of this particular value* — the point is not to guess
 * a frame rate the user would want, it is to ask a rate-independent question
 * ("is this scene bounded at all?") using a rate that cannot itself be the
 * problem. Its exact value is otherwise unobservable: every diagnostic whose
 * meaning depends on *which* rate was picked is filtered out below, in
 * RATE_DEPENDENT_CODES, precisely because no rate was actually requested and
 * the output must not pretend one was.
 */
const PROBE_FPS = 30;

const RATE_DEPENDENT_CODES: ReadonlySet<ExportDiagnosticCode> = new Set([
  "EXPORT_UNSUPPORTED_FPS",
  "EXPORT_EMPTY_SEQUENCE",
  "EXPORT_FRAME_BUDGET",
]);

/**
 * `main.ts`'s overall usage text composes this rather than retyping the
 * synopsis, so there is exactly one copy of it (PF-R4). It holds only the
 * synopsis line, with the two-space gap spec §3 lays out after `check` so
 * its arguments line up with `export`'s in `--help`'s combined listing; this
 * file's own error messages below supply their own "Usage: " label, since
 * `main.ts`'s combined listing supplies just one heading for every command
 * instead.
 */
export const CHECK_USAGE =
  "marey check  [--export-ready] [--fps <n>] [--reporter <text|github>]\n" +
  "             [--set <name=value>]... [--values <file.json>] [--motion <full|reduced>]\n" +
  "             <file...>";

/** Workflow-command data escaping, as GitHub's runner decodes it. */
export function escapeData(s: string): string {
  return s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/** A property value is data with `:` and `,` escaped as well. */
export function escapeProperty(s: string): string {
  return escapeData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
}

/**
 * One `::error` workflow command. GitHub shows it as an annotation on the
 * file, and on the line when the diagnostic has a position. Position-less
 * diagnostics (every `--export-ready` one) get a file-level annotation.
 */
export function formatGithubAnnotation(
  file: string,
  e: { readonly line?: number; readonly col?: number; readonly message: string },
  title = "marey check"
): string {
  const props = [`file=${escapeProperty(file)}`];
  if (e.line !== undefined && e.col !== undefined) props.push(`line=${e.line}`, `col=${e.col}`);
  props.push(`title=${escapeProperty(title)}`);
  return `::error ${props.join(",")}::${escapeData(e.message)}`;
}

/** Pure. Never touches argv beyond what is passed in. */
export function parseArgs(rawArgv: readonly string[]): CheckArgs {
  const failed = (error: string): CheckArgs =>
    ({ files: [], exportReady: false, fps: null, reporter: "text", values: {}, motion: "full", error });
  const split = parseValueArgs(rawArgv);
  if ("error" in split) return failed(split.error);
  const motionSplit = parseMotionArg(split.rest);
  if ("error" in motionSplit) return failed(motionSplit.error);
  const { values } = split;
  const { motion, rest: argv } = motionSplit;
  const files: string[] = [];
  let exportReady = false;
  let fps: number | null = null;
  let reporter: Reporter = "text";
  let error: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--export-ready") {
      exportReady = true;
      continue;
    }
    if (arg === "--fps") {
      const raw = argv[i + 1];
      i++;
      const parsed = raw === undefined ? NaN : Number(raw);
      if (error === null) {
        if (!Number.isFinite(parsed)) {
          error = `--fps requires a numeric value, got ${raw ?? "nothing"}`;
        } else {
          fps = parsed;
        }
      }
      continue;
    }
    if (arg === "--reporter") {
      const raw = argv[i + 1];
      i++;
      const known = REPORTERS.find((r) => r === raw);
      if (known !== undefined) {
        reporter = known;
      } else if (error === null) {
        error = `Unrecognized reporter '${raw ?? "nothing"}'. Usage: ${CHECK_USAGE}`;
      }
      continue;
    }
    // Any other `--`-prefixed token is a typo'd or unsupported flag, not a
    // filename — e.g. `--fps=30` (the more common CLI idiom, which this
    // parser does not accept) must not be silently read as a file to open.
    // Left uncaught, that produced a misleading ENOENT blaming a "missing
    // file" for what was actually a flag-syntax mistake.
    if (arg.startsWith("--")) {
      if (error === null) {
        error = `Unrecognized option '${arg}'. Usage: ${CHECK_USAGE}`;
      }
      continue;
    }
    files.push(arg);
  }

  // --fps only means anything alongside --export-ready (checkOne never reads
  // args.fps otherwise). Silently accepting it as a no-op would let a
  // mistyped flag pair (e.g. forgetting --export-ready) report "ok" for a
  // scene that would actually fail an export check — a false pass from a
  // tool whose entire job is to not produce one.
  if (error === null && fps !== null && !exportReady) {
    error = `--fps has no effect without --export-ready. Usage: ${CHECK_USAGE}`;
  }

  if (error === null && files.length === 0) {
    error = `no files given. Usage: ${CHECK_USAGE}`;
  }

  return { files, exportReady, fps, reporter, values, motion, error };
}

/**
 * Pure. `e` is typed as `CompilerError`, but this also formats
 * `ExportDiagnostic`s from `checkOne` below via an inline `{ phase, message }`
 * literal — both shapes carry a `message`, and only `CompilerError` carries a
 * position, so a diagnostic with no `line`/`col` renders with no position
 * rather than `:undefined:undefined`.
 */
export function formatDiagnostic(file: string, e: CompilerError): string {
  const position = e.line !== undefined && e.col !== undefined ? `:${e.line}:${e.col}` : "";
  return `${file}${position}: ${e.message}`;
}

/** Pure: compiles `source` in memory and never touches the filesystem. */
export function checkOne(
  file: string,
  source: string,
  args: CheckArgs
): { readonly ok: boolean; readonly lines: readonly string[] } {
  const render = (e: CompilerError): string =>
    args.reporter === "github" ? formatGithubAnnotation(file, e) : formatDiagnostic(file, e);

  const outcome = compileSource(source, { values: args.values, motion: args.motion });

  if (!outcome.ok) {
    return { ok: false, lines: outcome.errors.map(render) };
  }

  if (!args.exportReady) {
    return { ok: true, lines: [] };
  }

  // outcome.ok === true guarantees outcome.ir !== null (compileSource.ts's
  // own contract: `ok: errors.length === 0 && ir !== null`).
  const fps = args.fps ?? PROBE_FPS;
  const result = planExport(outcome.ir!, { fps });

  if (result.ok) {
    return { ok: true, lines: [] };
  }

  // No --fps means no rate was actually requested, so drop every diagnostic
  // whose meaning depends on which rate was picked (see PROBE_FPS above).
  // What survives answers only "is this scene bounded at all?".
  const diagnostics =
    args.fps === null
      ? result.diagnostics.filter((d) => !RATE_DEPENDENT_CODES.has(d.code))
      : result.diagnostics;

  if (diagnostics.length === 0) {
    return { ok: true, lines: [] };
  }

  return {
    ok: false,
    lines: diagnostics.map((d) => render({ phase: "EXPORT", message: d.message })),
  };
}

/**
 * The only impure part: reads files, prints, and reports an exit code.
 *
 * `rest` is the arguments after the `check` command name — `main.ts`'s
 * dispatcher has already looked up the command and stripped that token.
 */
export async function runCheck(rest: readonly string[]): Promise<number> {
  const args = parseArgs(rest);
  if (args.error !== null) {
    console.error(args.error);
    return 1;
  }

  let allOk = true;
  for (const file of args.files) {
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (args.reporter === "github") console.log(formatGithubAnnotation(file, { message }));
      else console.error(`${file}: ${message}`);
      allOk = false;
      continue;
    }

    const { ok, lines } = checkOne(file, source, args);
    for (const line of lines) console.log(line);
    if (ok) {
      console.log(`${file}: ok`);
    } else {
      allOk = false;
    }
  }

  return allOk ? 0 : 1;
}
