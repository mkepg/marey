import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "./main";
import { parseDescribeArgs } from "./describe";

afterEach(() => vi.restoreAllMocks());

const dir = mkdtempSync(join(tmpdir(), "marey-describe-"));
const file = (name: string, body: string): string => {
  const p = join(dir, name);
  writeFileSync(p, body);
  return p;
};
const SCENE = `let c = red
scene { size: (100, 100)
  circle k { position: (1, 1), radius: 2, color: c
    animate { property: position, to: (9, 9), duration: 1, delay: 1 } } }`;

describe("marey describe", () => {
  it("prints the description and exits 0", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await main(["describe", file("a.marey", SCENE)])).toBe(0);
    expect(String(log.mock.calls[0][0])).toContain("Circle k is red.");
  });

  it("applies --set and --motion", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await main(["describe", "--set", "c=#00ff00", "--motion", "reduced", file("b.marey", SCENE)])).toBe(0);
    const out = String(log.mock.calls[0][0]);
    expect(out).toContain("Circle k is #00ff00.");
    expect(out).toContain("k appears at (9, 9) at 1 s.");
  });

  it("applies --values", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const values = file("v.json", JSON.stringify({ c: "blue" }));
    expect(await main(["describe", "--values", values, file("c.marey", SCENE)])).toBe(0);
    expect(String(log.mock.calls[0][0])).toContain("Circle k is blue.");
  });

  it("reports compile errors on stderr and exits 1", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await main(["describe", file("bad.marey", "banana")])).toBe(1);
    expect(String(err.mock.calls[0][0])).toContain("bad.marey");
  });

  it("rejects a missing file, extra files and unknown options", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await main(["describe", join(dir, "nope.marey")])).toBe(1);
    expect(parseDescribeArgs([])).toHaveProperty("error");
    expect(parseDescribeArgs(["a", "b"])).toHaveProperty("error");
    expect(parseDescribeArgs(["--fps", "3", "a"])).toHaveProperty("error");
    expect(parseDescribeArgs(["--motion", "loud", "a"])).toHaveProperty("error");
  });
});
