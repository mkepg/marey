import { copyFileSync, linkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { C_FLAGS, exeName, findNm, makeBuildDir, removeBuildDir, resolveCompiler } from "./cc.mjs";

describe("the C toolchain harness", () => {
  // A compiler name that cannot exist, and a PATH with nothing on it, so
  // neither MAREY_CC nor the cc/gcc fallback can find anything.
  const missing = { PATH: "", MAREY_CC: "marey-no-such-compiler-7f3a" };
  const nothingOnPath = { PATH: "" };

  it("a missing compiler skips, and fails under MAREY_REQUIRE_CC=1", () => {
    expect(resolveCompiler(missing)).toEqual({
      cc: null,
      reason: "MAREY_CC=marey-no-such-compiler-7f3a does not run",
    });
    expect(resolveCompiler(nothingOnPath)).toEqual({
      cc: null,
      reason: "no C compiler found (tried cc and gcc; set MAREY_CC to choose one)",
    });
    expect(() => resolveCompiler({ ...missing, MAREY_REQUIRE_CC: "1" })).toThrow(
      "MAREY_REQUIRE_CC=1, but MAREY_CC=marey-no-such-compiler-7f3a does not run",
    );
    expect(() => resolveCompiler({ ...nothingOnPath, MAREY_REQUIRE_CC: "1" })).toThrow(
      "MAREY_REQUIRE_CC=1, but no C compiler found",
    );
    // Only the value 1 makes it required.
    expect(resolveCompiler({ ...missing, MAREY_REQUIRE_CC: "0" }).cc).toBeNull();
  });

  it("takes MAREY_CC as the only candidate when it is set", () => {
    // Any program that answers `--version` passes the probe; Node does.
    expect(resolveCompiler({ PATH: "", MAREY_CC: process.execPath })).toEqual({
      cc: process.execPath,
      reason: null,
    });
  });

  it("uses exactly the runtime's flags", () => {
    expect(C_FLAGS).toEqual(["-std=c99", "-pedantic", "-Wall", "-Wextra", "-Werror", "-ffp-contract=off"]);
  });

  it("a missing nm skips the symbol check, and fails under MAREY_REQUIRE_CC=1", () => {
    const cc = "marey-no-such-compiler-7f3a";
    expect(findNm(cc, nothingOnPath)).toEqual({ nm: null, reason: `no nm found beside ${cc} or on PATH` });
    expect(() => findNm(cc, { ...nothingOnPath, MAREY_REQUIRE_CC: "1" })).toThrow(
      `MAREY_REQUIRE_CC=1, but no nm found beside ${cc} or on PATH`,
    );
  });

  it("finds the nm beside a compiler named by its path, its target prefix first", () => {
    // Any program that answers `--version` passes the probe; Node does, so a
    // link to it stands in for nm. Nothing is on PATH, so only the
    // compiler's own directory can supply it.
    const dir = makeBuildDir("nm");
    const place = (name: string) => {
      const to = join(dir, exeName(name));
      try {
        linkSync(process.execPath, to);
      } catch {
        copyFileSync(process.execPath, to);
      }
      return to;
    };
    try {
      const plain = place("nm");
      expect(findNm(join(dir, exeName("gcc")), nothingOnPath)).toEqual({ nm: plain, reason: null });
      const prefixed = place("x86_64-w64-mingw32-nm");
      expect(findNm(join(dir, exeName("x86_64-w64-mingw32-gcc")), nothingOnPath)).toEqual({ nm: prefixed, reason: null });
    } finally {
      removeBuildDir(dir);
    }
    // It copies or links the Node executable twice and runs each copy, which
    // took 6.8 to 13 s on a loaded Windows machine: past vitest's default
    // 5 s, so it is given the C tests' time.
  }, 60_000);

  it("names executables for the platform", () => {
    expect(exeName("fmt", "win32")).toBe("fmt.exe");
    expect(exeName("fmt", "linux")).toBe("fmt");
  });
});
