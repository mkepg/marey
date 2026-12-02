import { describe, expect, it } from "vitest";
import { C_FLAGS, exeName, resolveCompiler } from "./cc.mjs";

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

  it("names executables for the platform", () => {
    expect(exeName("fmt", "win32")).toBe("fmt.exe");
    expect(exeName("fmt", "linux")).toBe("fmt");
  });
});
