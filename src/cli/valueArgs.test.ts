import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseValueArgs } from "./valueArgs";
import { parseArgs } from "./check";
import { parseExportArgs } from "./exportArgs";

let dir = "";
const file = (name: string, text: string): string => {
  const p = join(dir, name);
  writeFileSync(p, text);
  return p;
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "marey-values-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("parseValueArgs", () => {
  it("reads --set NAME=VALUE and leaves everything else", () => {
    expect(parseValueArgs(["--fps", "30", "--set", "title=Salut", "a.marey"])).toEqual({
      values: { title: "Salut" },
      rest: ["--fps", "30", "a.marey"],
    });
  });

  it("splits at the first '=' only, and allows an empty value", () => {
    expect(parseValueArgs(["--set", "t=a=b", "--set", "u="])).toEqual({ values: { t: "a=b", u: "" }, rest: [] });
  });

  it("rejects --set without NAME=VALUE", () => {
    for (const argv of [["--set"], ["--set", "novalue"], ["--set", "=x"]]) {
      expect(parseValueArgs(argv)).toHaveProperty("error");
    }
  });

  it("reads --values FILE", () => {
    const f = file("ok.json", JSON.stringify({ title: "Bonjour", accent: "#ff8800" }));
    expect(parseValueArgs(["--values", f])).toEqual({ values: { title: "Bonjour", accent: "#ff8800" }, rest: [] });
  });

  it("a later flag wins per name, in the order given", () => {
    const f = file("order.json", JSON.stringify({ title: "file", other: "file" }));
    expect(parseValueArgs(["--values", f, "--set", "title=set"])).toMatchObject({ values: { title: "set", other: "file" } });
    expect(parseValueArgs(["--set", "title=set", "--values", f])).toMatchObject({ values: { title: "file", other: "file" } });
  });

  it("VALUE_FILE for a missing file", () => {
    const r = parseValueArgs(["--values", join(dir, "absent.json")]) as { error: string };
    expect(r.error).toContain("VALUE_FILE");
    expect(r.error).toContain("Cannot read");
  });

  it("VALUE_FILE for a file that is not JSON", () => {
    const r = parseValueArgs(["--values", file("bad.json", "{nope")]) as { error: string };
    expect(r.error).toContain("VALUE_FILE");
    expect(r.error).toContain("not valid JSON");
  });

  it("VALUE_FILE for JSON that is not an object", () => {
    for (const text of ["[]", '"x"', "null", "3"]) {
      const r = parseValueArgs(["--values", file("shape.json", text)]) as { error: string };
      expect(r.error, text).toContain("VALUE_FILE");
      expect(r.error, text).toContain("one JSON object");
    }
  });

  it("VALUE_FILE for a value that is not a string, naming the key", () => {
    const r = parseValueArgs(["--values", file("num.json", JSON.stringify({ title: "ok", count: 3 }))]) as { error: string };
    expect(r.error).toContain("VALUE_FILE");
    expect(r.error).toContain("'count'");
  });

  it("a name called 'error' is an ordinary name", () => {
    const f = file("err.json", JSON.stringify({ error: "x" }));
    expect(parseValueArgs(["--values", f])).toEqual({ values: { error: "x" }, rest: [] });
  });
});

describe("the flags on check and export", () => {
  it("marey check carries the values and still reads its own flags", () => {
    const a = parseArgs(["--set", "title=Salut", "--reporter", "github", "a.marey"]);
    expect(a).toMatchObject({ values: { title: "Salut" }, reporter: "github", files: ["a.marey"], error: null });
  });

  it("marey export carries the values and still reads its own flags", () => {
    const a = parseExportArgs(["a.marey", "--set", "title=Salut", "--format", "png"]);
    expect(a).toMatchObject({ values: { title: "Salut" }, format: "png", file: "a.marey", error: null });
  });

  it("both commands report a VALUE_FILE error as their error", () => {
    const missing = join(dir, "nope.json");
    expect(parseArgs(["--values", missing, "a.marey"]).error).toContain("VALUE_FILE");
    expect(parseExportArgs(["a.marey", "--format", "png", "--values", missing]).error).toContain("VALUE_FILE");
  });

  it("no flags means no values", () => {
    expect(parseArgs(["a.marey"]).values).toEqual({});
    expect(parseExportArgs(["a.marey", "--format", "png"]).values).toEqual({});
  });
});
