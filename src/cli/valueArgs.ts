import { readFileSync } from "node:fs";

/**
 * The usage fragment `check` and `export` both print, so the two flags are
 * spelled in one place.
 */
export const VALUE_FLAGS_USAGE = "[--set <name=value>]... [--values <file.json>]";

export type ValueArgsResult =
  | { readonly values: Record<string, string>; readonly rest: string[] }
  | { readonly error: string };

/** Reads `file` as one flat JSON object of names to strings, or says why not. */
function readValuesFile(file: string): { readonly values: Record<string, string> } | { readonly error: string } {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    return { error: `[VALUE_FILE] Cannot read '${file}': ${e instanceof Error ? e.message : String(e)}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: `[VALUE_FILE] '${file}' is not valid JSON.` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: `[VALUE_FILE] '${file}' must hold one JSON object of names to strings.` };
  }
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [name, value] of Object.entries(parsed)) {
    if (typeof value !== "string") {
      return { error: `[VALUE_FILE] '${file}': the value of '${name}' must be a string.` };
    }
    out[name] = value;
  }
  return { values: out };
}

/**
 * Pulls `--set NAME=VALUE` and `--values FILE` out of `argv`, in the order
 * given: a later flag overrides an earlier one for the same name. Everything
 * else is returned in `rest`, untouched, for the command's own parser.
 */
export function parseValueArgs(argv: readonly string[]): ValueArgsResult {
  const values: Record<string, string> = Object.create(null) as Record<string, string>;
  const rest: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--set") {
      const raw = argv[++i];
      const eq = raw === undefined ? -1 : raw.indexOf("=");
      if (raw === undefined || eq <= 0) {
        return { error: `--set requires NAME=VALUE, got ${raw ?? "nothing"}. Usage: ${VALUE_FLAGS_USAGE}` };
      }
      values[raw.slice(0, eq)] = raw.slice(eq + 1);
    } else if (arg === "--values") {
      const file = argv[++i];
      if (file === undefined) {
        return { error: `--values requires a file path. Usage: ${VALUE_FLAGS_USAGE}` };
      }
      const read = readValuesFile(file);
      if ("error" in read) return { error: read.error };
      Object.assign(values, read.values);
    } else {
      rest.push(arg);
    }
  }
  return { values: { ...values }, rest };
}
