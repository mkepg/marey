export const C_FLAGS: readonly string[];
export const REPO_ROOT: string;
export const RUNTIME_C_DIR: string;
export const CORE_LIBM_SYMBOLS: readonly string[];
export const CORE_LIBC_SYMBOLS: readonly string[];
export const CORE_TOOLCHAIN_SYMBOLS: readonly string[];
export const CORE_ALLOWED_SYMBOLS: readonly string[];
export function exeName(base: string, platform?: string): string;
export function resolveCompiler(
  env?: Record<string, string | undefined>,
): { cc: string; reason: null } | { cc: null; reason: string };
export function makeBuildDir(label: string): string;
export function removeBuildDir(dir: string): void;
export function compileC(
  cc: string,
  options: { sources: string[]; output: string; includes?: string[]; objectOnly?: boolean; extraFlags?: string[] },
): string;
export function runExe(exe: string, args?: string[]): string;
export function findNm(
  cc: string,
  env?: Record<string, string | undefined>,
): { nm: string; reason: null } | { nm: null; reason: string };
export function undefinedSymbols(nm: string, objectFile: string): string[];
export function definedSymbols(nm: string, objectFile: string): string[];
export function coreSymbolCheck(
  nm: string,
  mathObject: string,
  coreObject: string,
): { math: string[]; core: string[]; mathDefines: string[]; mathOutside: string[]; coreOutside: string[] };
