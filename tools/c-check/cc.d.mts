export const C_FLAGS: readonly string[];
export const REPO_ROOT: string;
export const RUNTIME_C_DIR: string;
export function exeName(base: string, platform?: string): string;
export function resolveCompiler(
  env?: Record<string, string | undefined>,
): { cc: string; reason: null } | { cc: null; reason: string };
export function makeBuildDir(label: string): string;
export function removeBuildDir(dir: string): void;
export function compileC(
  cc: string,
  options: { sources: string[]; output: string; includes?: string[] },
): string;
export function runExe(exe: string, args?: string[]): string;
