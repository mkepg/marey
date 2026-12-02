import { describe, it, expect } from "vitest";
import { parseArgs, formatDiagnostic, checkOne, escapeData, escapeProperty, formatGithubAnnotation } from "./check";

describe("parseArgs", () => {
  it("collects file arguments", () => {
    expect(parseArgs(["a.marey", "b.marey"]).files).toEqual(["a.marey", "b.marey"]);
  });

  it("defaults to no export check and no fps", () => {
    const a = parseArgs(["a.marey"]);
    expect(a.exportReady).toBe(false);
    expect(a.fps).toBeNull();
  });

  it("reads --export-ready and --fps", () => {
    const a = parseArgs(["--export-ready", "--fps", "30", "a.marey"]);
    expect(a.exportReady).toBe(true);
    expect(a.fps).toBe(30);
  });

  it("rejects a non-numeric fps", () => {
    expect(parseArgs(["--fps", "soon", "a.marey"]).error).toContain("--fps");
  });

  it("rejects an empty file list", () => {
    expect(parseArgs([]).error).toContain("no files");
  });

  it("rejects --fps given without --export-ready, rather than silently ignoring it", () => {
    // checkOne never reads args.fps unless args.exportReady is true, so
    // `marey check --fps 30 a.marey` would otherwise report "ok" for a scene
    // that would actually fail an export check under that fps.
    const a = parseArgs(["--fps", "30", "a.marey"]);
    expect(a.error).toContain("has no effect");
  });

  it("does not reject --fps when --export-ready is also given", () => {
    expect(parseArgs(["--export-ready", "--fps", "30", "a.marey"]).error).toBeNull();
  });

  it("rejects an unrecognized flag instead of reading it as a filename", () => {
    // Unhandled, `--fps=30` (a common CLI idiom this parser does not accept)
    // fell through to `files`, and main() went on to report a misleading
    // ENOENT for a "file" named "--fps=30".
    const a = parseArgs(["--fps=30", "a.marey"]);
    expect(a.error).toContain("Unrecognized option '--fps=30'");
    expect(a.files).not.toContain("--fps=30");
  });
});

describe("formatDiagnostic", () => {
  it("renders file, line and column", () => {
    const line = formatDiagnostic("scenes/a.marey", {
      phase: "TYPE", message: "[TYPE_X] bad", line: 4, col: 7,
    });
    expect(line).toContain("scenes/a.marey:4:7");
    expect(line).toContain("[TYPE_X] bad");
  });

  it("renders a diagnostic with no position without inventing one", () => {
    const line = formatDiagnostic("a.marey", { phase: "SYSTEM", message: "boom" });
    expect(line).toContain("a.marey");
    expect(line).not.toContain(":undefined");
  });
});

describe("checkOne", () => {
  const plain = parseArgs(["x.marey"]);
  const ready = parseArgs(["--export-ready", "x.marey"]);
  const ready30 = parseArgs(["--export-ready", "--fps", "30", "x.marey"]);

  it("passes a valid scene", () => {
    expect(checkOne("x.marey", `scene { size: (8, 6) }`, plain).ok).toBe(true);
  });

  it("applies --set values and renders a VALUE error with its position", () => {
    const src = `let title = "Hi"
let n = 3
scene { size: (8, 6) text t { content: title, position: (1, 1) } }`;
    expect(checkOne("x.marey", src, parseArgs(["--set", "title=Salut", "x.marey"])).ok).toBe(true);
    const bad = checkOne("x.marey", src, parseArgs(["--set", "n=4", "--set", "gone=x", "x.marey"]));
    expect(bad.ok).toBe(false);
    expect(bad.lines.some((l) => l.startsWith("x.marey:2:1: [VALUE_NOT_SETTABLE]"))).toBe(true);
    expect(bad.lines.some((l) => l.startsWith("x.marey: [VALUE_UNKNOWN]"))).toBe(true);
  });

  it("fails an invalid scene and names the diagnostic", () => {
    const out = checkOne("x.marey", `scene { size: (8, 6) circle c { position: (1,2), radius: -3 } }`, plain);
    expect(out.ok).toBe(false);
    // The brief's fixture asserted "greater than zero" (spelled out), but
    // compileSource.test.ts:51 already established — by running the
    // validator on this exact source — that the "positive" constraint
    // branch (validator.ts) produces "greater than 0" with a digit.
    // AGENT-LESSONS §3d: a verbatim fixture is a claim to check, not paste.
    expect(out.lines.join("\n")).toContain("greater than 0");
  });

  it("ignores export-readiness unless asked", () => {
    // Byte-identical to "passes a valid scene" above until this contrast was
    // added: same source, `plain` args, same `.ok` check. The source here is
    // deliberately the *same unbounded* scene the next test below fails under
    // `ready`, so this test actually shows that it is the --export-ready flag
    // controlling the outcome, not something about the scene itself.
    const unbounded = `scene { size: (8, 6) }`;
    expect(checkOne("x.marey", unbounded, ready).ok).toBe(false);
    expect(checkOne("x.marey", unbounded, plain).ok).toBe(true);
  });

  it("reports an unbounded scene under --export-ready with no fps", () => {
    const out = checkOne("x.marey", `scene { size: (8, 6) }`, ready);
    expect(out.ok).toBe(false);
    expect(out.lines.join("\n")).toContain("EXPORT_UNBOUNDED_SCENE");
  });

  it("accepts a bounded scene under --export-ready with an fps", () => {
    expect(checkOne("x.marey", `scene { size: (8, 6) duration: 2 }`, ready30).ok).toBe(true);
  });

  it("reports an unsupported fps only when an fps was given", () => {
    const at25 = parseArgs(["--export-ready", "--fps", "25", "x.marey"]);
    const out = checkOne("x.marey", `scene { size: (8, 6) duration: 2 }`, at25);
    expect(out.lines.join("\n")).toContain("EXPORT_UNSUPPORTED_FPS");
    expect(checkOne("x.marey", `scene { size: (8, 6) duration: 2 }`, ready).ok).toBe(true);
  });

  // None of the fixtures above actually exercise the --fps-omitted filter:
  // the scene either has no diagnostics at the probe rate, or its one
  // diagnostic (EXPORT_UNBOUNDED_SCENE) is rate-independent, so it survives
  // the filter either way. Confirmed by deleting the filter outright and
  // re-running this file: all cases above still passed. This case picks a
  // duration whose frame count at the 30fps probe rate (300s * 30 = 9000
  // frames) exceeds MAX_EXPORT_FRAMES (7,200 — exportContract.ts), so
  // EXPORT_FRAME_BUDGET fires only because of *which rate the probe used*.
  // Without --fps that must not surface; with the same rate given
  // explicitly, it must.
  it("does not surface a frame-budget overflow caused only by the probe rate", () => {
    const longScene = `scene { size: (8, 6) duration: 300 }`;
    expect(checkOne("x.marey", longScene, ready).ok).toBe(true);

    const at30 = parseArgs(["--export-ready", "--fps", "30", "x.marey"]);
    const withFps = checkOne("x.marey", longScene, at30);
    expect(withFps.ok).toBe(false);
    expect(withFps.lines.join("\n")).toContain("EXPORT_FRAME_BUDGET");
  });
});

describe("--reporter", () => {
  it("defaults to text", () => {
    expect(parseArgs(["a.marey"]).reporter).toBe("text");
  });

  it("reads --reporter github", () => {
    const a = parseArgs(["--reporter", "github", "a.marey"]);
    expect(a.reporter).toBe("github");
    expect(a.error).toBeNull();
    expect(a.files).toEqual(["a.marey"]);
  });

  it("rejects an unknown reporter", () => {
    expect(parseArgs(["--reporter", "xml", "a.marey"]).error).toBe(
      "Unrecognized reporter 'xml'. Usage: marey check  [--export-ready] [--fps <n>] [--reporter <text|github>]\n" +
      "             [--set <name=value>]... [--values <file.json>] [--motion <full|reduced>]\n" +
      "             <file...>"
    );
  });

  it("rejects --reporter with no value", () => {
    expect(parseArgs(["--reporter"]).error).toContain("Unrecognized reporter 'nothing'");
  });
});

describe("workflow-command escaping", () => {
  it("escapes %, CR and LF in data", () => {
    expect(escapeData("100% a\r\nb")).toBe("100%25 a%0D%0Ab");
  });

  it("also escapes : and , in a property", () => {
    expect(escapeProperty("a:b,c%")).toBe("a%3Ab%2Cc%25");
  });
});

describe("formatGithubAnnotation", () => {
  it("puts file, line and column on an error command", () => {
    expect(formatGithubAnnotation("scenes/a.marey", { line: 4, col: 7, message: "[TYPE_X] bad" })).toBe(
      "::error file=scenes/a.marey,line=4,col=7,title=marey check::[TYPE_X] bad"
    );
  });

  it("leaves the position out when the diagnostic has none", () => {
    expect(formatGithubAnnotation("a.marey", { message: "unbounded" })).toBe(
      "::error file=a.marey,title=marey check::unbounded"
    );
  });

  it("escapes the file as a property and the message as data", () => {
    expect(formatGithubAnnotation("x,y.marey", { message: "50%\nmore" })).toBe(
      "::error file=x%2Cy.marey,title=marey check::50%25%0Amore"
    );
  });

  it("takes another title", () => {
    expect(formatGithubAnnotation("a.marey", { message: "m" }, "marey export")).toBe(
      "::error file=a.marey,title=marey export::m"
    );
  });
});

describe("checkOne with the github reporter", () => {
  const broken = "scene {\n  size: (100, 100)\n  circle c { radius: oops }\n}\n";

  it("reports a compile error as an annotation on its line and column", () => {
    const r = checkOne("b.marey", broken, parseArgs(["--reporter", "github", "b.marey"]));
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toMatch(/^::error file=b\.marey,line=3,col=22,title=marey check::In 'circle' object 'c': Undefined variable 'oops'\./);
  });

  it("keeps the text reporter's output unchanged", () => {
    const r = checkOne("b.marey", broken, parseArgs(["b.marey"]));
    expect(r.lines[0]).toMatch(/^b\.marey:3:22: In 'circle' object 'c'/);
  });

  it("reports an export-ready diagnostic as a file-level annotation", () => {
    const r = checkOne(
      "x.marey",
      `scene { size: (8, 6) }`,
      parseArgs(["--export-ready", "--reporter", "github", "x.marey"])
    );
    expect(r.ok).toBe(false);
    expect(r.lines[0].startsWith("::error file=x.marey,title=marey check::")).toBe(true);
    expect(r.lines[0]).not.toContain("line=");
  });
});
