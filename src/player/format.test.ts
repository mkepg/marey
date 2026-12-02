import { describe, it, expect } from "vitest";
import { accessibleLabel, formatTime, diagnosticLines } from "./format";

describe("formatTime", () => {
  it("formats minutes and zero-padded seconds", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65.4)).toBe("1:05");
  });
  it("shows the infinity sign for an indefinite scene", () => {
    expect(formatTime(Infinity)).toBe("∞");
  });
});

describe("diagnosticLines", () => {
  it("leads with the code and message, then one line per error", () => {
    const lines = diagnosticLines("PLAYER_COMPILE_FAILED", "The scene did not compile.", [
      { phase: "parse", message: "[E1] unexpected token", line: 3, col: 7 },
      { phase: "lint", message: "[E2] scene has no size" },
    ]);
    expect(lines).toEqual([
      "PLAYER_COMPILE_FAILED: The scene did not compile.",
      "3:7 [E1] unexpected token",
      "[E2] scene has no size",
    ]);
  });
});

describe("accessibleLabel", () => {
  it("is the description's first two sentences, which are its first two lines", () => {
    expect(accessibleLabel(null, "The scene is 4 by 3.\nCircle c is red.\nCircle c fades to 0%.")).toBe(
      "The scene is 4 by 3. Circle c is red.",
    );
    expect(accessibleLabel(null, "The scene is 4 by 3.")).toBe("The scene is 4 by 3.");
  });

  it("is the author's aria-label, as written, when there is one", () => {
    expect(accessibleLabel(" Our  logo ", "The scene is 4 by 3.\nCircle c is red.")).toBe(" Our  logo ");
  });

  // ARIA treats an empty or blank aria-label as no label at all.
  it("is generated when the author's aria-label is blank", () => {
    for (const blank of ["", "  "]) expect(accessibleLabel(blank, "The scene is 4 by 3.")).toBe("The scene is 4 by 3.");
  });
});
