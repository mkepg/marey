import { readFileSync } from "node:fs";
import { describe } from "../compiler/derive/describe";
import type { MotionMode } from "../compiler/compileSource";
import { formatDiagnostic } from "./check";
import { parseValueArgs } from "./valueArgs";
import { parseMotionArg } from "./motionArg";

export interface DescribeArgs {
  readonly file: string;
  readonly values: Readonly<Record<string, string>>;
  readonly motion: MotionMode;
}

export const DESCRIBE_USAGE =
  "marey describe [--set <name=value>]... [--values <file.json>] [--motion <full|reduced>]\n" +
  "               <file>";

/** Pure. Exactly one file; every other `--` token is an error. */
export function parseDescribeArgs(argv: readonly string[]): DescribeArgs | { readonly error: string } {
  const split = parseValueArgs(argv);
  if ("error" in split) return { error: split.error };
  const motionSplit = parseMotionArg(split.rest);
  if ("error" in motionSplit) return { error: motionSplit.error };
  const files: string[] = [];
  for (const arg of motionSplit.rest) {
    if (arg.startsWith("--")) return { error: `Unrecognized option '${arg}'. Usage: ${DESCRIBE_USAGE}` };
    files.push(arg);
  }
  if (files.length !== 1) return { error: `expected one file, got ${files.length}. Usage: ${DESCRIBE_USAGE}` };
  return { file: files[0], values: split.values, motion: motionSplit.motion };
}

/** Prints the description to stdout; compile errors go to stderr with exit code 1. */
export async function runDescribe(rest: readonly string[]): Promise<number> {
  const args = parseDescribeArgs(rest);
  if ("error" in args) {
    console.error(args.error);
    return 1;
  }
  let source: string;
  try {
    source = readFileSync(args.file, "utf8");
  } catch (err) {
    console.error(`${args.file}: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  const result = describe(source, { values: args.values, motion: args.motion });
  if ("errors" in result) {
    for (const e of result.errors) console.error(formatDiagnostic(args.file, e));
    return 1;
  }
  console.log(result.text);
  return 0;
}
