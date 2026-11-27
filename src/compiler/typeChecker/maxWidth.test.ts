import { describe, it, expect } from "vitest";
import { compileSource } from "../compileSource";
import type { IRSceneNode } from "../sceneIR";

const SIZE = "size: (400, 200)";

function text(src: string, options?: Parameters<typeof compileSource>[1]) {
  const out = compileSource(src, options);
  const node = (out.ir as IRSceneNode | null)?.registry["scene.t"];
  return { out, props: node?.props as unknown as Record<string, unknown> | undefined };
}

const scene = (body: string) => `scene { ${SIZE} text t { ${body} } }`;

describe("text maxWidth", () => {
  it("maxWidth leaves fitting text unchanged", () => {
    // 10 cells at 600/1000 em, 20 px: 120 px wide.
    const { out, props } = text(scene(`content: "abcdefghij", position: (10, 10), fontSize: 20, maxWidth: 120`));
    expect(out.errors).toEqual([]);
    expect(props?.fontSize).toBe(20);
    expect(props).not.toHaveProperty("maxWidth");
  });

  it("maxWidth shrinks to the predicted size", () => {
    // 120 px wide at 20 px, limit 80: 20 * 80 / 120.
    const { out, props } = text(scene(`content: "abcdefghij", position: (10, 10), fontSize: 20, maxWidth: 80`));
    expect(out.errors).toEqual([]);
    expect(props?.fontSize).toBe((20 * 80) / 120);
    expect(props).not.toHaveProperty("maxWidth");
  });

  it("maxWidth uses the default fontSize when none is written", () => {
    // Default 16 px: 10 cells * 9.6 = 96 px, limit 48 halves it.
    const { props } = text(scene(`content: "abcdefghij", position: (10, 10), maxWidth: 48`));
    expect(props?.fontSize).toBe(8);
  });

  it("text without maxWidth is built exactly as written", () => {
    const { props } = text(scene(`content: "a very long line that would not fit anywhere", position: (10, 10), fontSize: 20`));
    expect(props?.fontSize).toBe(20);
  });

  it("maxWidth measures the ligature probe exactly", () => {
    // `->` is two cells whether or not the font ligates it.
    const { props } = text(scene(`content: "->", position: (10, 10), fontSize: 100, maxWidth: 60`));
    expect(props?.fontSize).toBe((100 * 60) / 120);
  });

  it("TYPE_TEXT_UNMEASURABLE names the missing characters", () => {
    const { out } = text(scene(`content: "a你b好", position: (10, 10), maxWidth: 50`));
    expect(out.ok).toBe(false);
    const message = out.errors.map((e) => e.message).join("\n");
    expect(message).toContain("[TYPE_TEXT_UNMEASURABLE]");
    expect(message).toContain("你");
    expect(message).toContain("U+4F60");
    expect(message).toContain("好");
    expect(message).toContain("U+597D");
  });

  it("an uncovered character is fine without maxWidth", () => {
    const { out } = text(scene(`content: "你", position: (10, 10)`));
    expect(out.errors).toEqual([]);
  });

  it("maxWidth must be greater than 0", () => {
    const { out } = text(scene(`content: "a", position: (10, 10), maxWidth: 0`));
    expect(out.errors.map((e) => e.message)).toContain("'text' object 't': 'maxWidth' must be greater than 0, but got 0.");
  });

  it("maxWidth follows a set string", () => {
    const src = `let title = "Hi"\nscene { ${SIZE} text t { content: title, position: (10, 10), fontSize: 20, maxWidth: 80 } }`;
    expect(text(src).props?.fontSize).toBe(20);
    // 10 cells at 20 px is 120 px; the limit is 80.
    const longer = text(src, { values: { title: "abcdefghij" } });
    expect(longer.out.errors).toEqual([]);
    expect(longer.props?.fontSize).toBe((20 * 80) / 120);
  });

  it("a set string with an uncovered character is unmeasurable", () => {
    const src = `let title = "Hi"\nscene { ${SIZE} text t { content: title, position: (10, 10), maxWidth: 80 } }`;
    const { out } = text(src, { values: { title: "你" } });
    expect(out.errors.map((e) => e.message).join("\n")).toContain("TYPE_TEXT_UNMEASURABLE");
  });
});
