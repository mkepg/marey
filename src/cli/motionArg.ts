import { MOTION_MODES, type MotionMode } from "../compiler/compileSource";

/**
 * The usage fragment `check` and `export` both print, so the flag is spelled
 * in one place.
 */
export const MOTION_FLAG_USAGE = `[--motion <${MOTION_MODES.join("|")}>]`;

export type MotionArgResult =
  | { readonly motion: MotionMode; readonly rest: string[] }
  | { readonly error: string };

/**
 * Pulls `--motion full|reduced` out of `argv`; a later flag overrides an
 * earlier one, and without one the mode is `full`. Everything else is
 * returned in `rest`, untouched, for the command's own parser.
 */
export function parseMotionArg(argv: readonly string[]): MotionArgResult {
  let motion: MotionMode = "full";
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg !== "--motion") {
      rest.push(arg);
      continue;
    }
    const raw = argv[++i];
    const known = MOTION_MODES.find((m) => m === raw);
    if (known === undefined) {
      const got = raw === undefined ? "nothing" : `'${raw}'`;
      return { error: `--motion requires ${MOTION_MODES.join(" or ")}, got ${got}. Usage: ${MOTION_FLAG_USAGE}` };
    }
    motion = known;
  }
  return { motion, rest };
}
