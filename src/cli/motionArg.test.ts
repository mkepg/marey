import { describe, it, expect, vi } from "vitest";
import { parseMotionArg } from "./motionArg";
import { compileSource } from "../compiler/compileSource";
import { parseArgs, checkOne } from "./check";
import { parseExportArgs } from "./exportArgs";

// The real compiler, watched: a reduced compile keeps every timing and is
// type-checked before it is reduced, so `check`'s verdict is the same in both
// modes by design, and only the options it compiles with can show the flag
// reached it.
vi.mock("../compiler/compileSource", async (importOriginal) => {
  const real = await importOriginal<typeof import("../compiler/compileSource")>();
  return { ...real, compileSource: vi.fn(real.compileSource) };
});

describe("parseMotionArg", () => {
  it("is full when --motion is not given, and leaves everything else", () => {
    expect(parseMotionArg(["--fps", "30", "a.marey"])).toEqual({ motion: "full", rest: ["--fps", "30", "a.marey"] });
  });

  it("reads --motion full and --motion reduced; the last one wins", () => {
    expect(parseMotionArg(["--motion", "reduced", "a.marey"])).toEqual({ motion: "reduced", rest: ["a.marey"] });
    expect(parseMotionArg(["--motion", "reduced", "--motion", "full", "a.marey"])).toEqual({ motion: "full", rest: ["a.marey"] });
  });

  it("rejects an unknown or missing mode, naming both", () => {
    expect(parseMotionArg(["--motion", "less", "a.marey"])).toEqual({
      error: "--motion requires full or reduced, got 'less'. Usage: [--motion <full|reduced>]",
    });
    expect(parseMotionArg(["--motion"])).toEqual({
      error: "--motion requires full or reduced, got nothing. Usage: [--motion <full|reduced>]",
    });
  });
});

describe("--motion on marey check", () => {
  const SOURCE = `scene {
  size: (400, 300)
  circle c { position: (100, 100), radius: 10, animate { property: position, to: (200, 100), duration: 1 } }
}`;

  it("parses into the check arguments, defaulting to full", () => {
    expect(parseArgs(["a.marey"]).motion).toBe("full");
    expect(parseArgs(["--motion", "reduced", "a.marey"])).toMatchObject({ motion: "reduced", files: ["a.marey"], error: null });
    expect(parseArgs(["--motion", "sometimes", "a.marey"]).error).toBe(
      "--motion requires full or reduced, got 'sometimes'. Usage: [--motion <full|reduced>]",
    );
  });

  it("compiles the reduced variant, and the scene as written without the flag", () => {
    const spy = vi.mocked(compileSource);
    spy.mockClear();
    expect(checkOne("a.marey", SOURCE, parseArgs(["--motion", "reduced", "a.marey"])).ok).toBe(true);
    expect(spy).toHaveBeenLastCalledWith(SOURCE, { values: {}, motion: "reduced" });
    expect(spy.mock.results[0].value.ir.children[0].props.animations[0].easing).toBe("cut");
    expect(checkOne("a.marey", SOURCE, parseArgs(["a.marey"])).ok).toBe(true);
    expect(spy).toHaveBeenLastCalledWith(SOURCE, { values: {}, motion: "full" });
  });
});

describe("--motion on marey export", () => {
  it("parses into the export arguments, defaulting to full", () => {
    expect(parseExportArgs(["a.marey", "--format", "png"]).motion).toBe("full");
    expect(parseExportArgs(["a.marey", "--format", "png", "--motion", "reduced"])).toMatchObject({ motion: "reduced", error: null });
    expect(parseExportArgs(["a.marey", "--format", "png", "--motion", "slow"]).error).toBe(
      "--motion requires full or reduced, got 'slow'. Usage: [--motion <full|reduced>]",
    );
  });
});
