import { describe, it, expect } from "vitest";
import { compileSource } from "./compileSource";
import { EXAMPLES } from "../examples";
import type { IRSceneNode } from "./sceneIR";

const SIZE = "size: (200, 100)";

/** The compiled value of `property` on the object named `scene.<name>`. */
function prop(ir: IRSceneNode | null, name: string, property: string): unknown {
  expect(ir).not.toBeNull();
  const registry = ir!.registry as unknown as Record<string, Record<string, unknown>>;
  const node = registry[`scene.${name}`] as unknown as { props: Record<string, unknown> };
  return node.props[property];
}

describe("values from outside", () => {
  it("a string let is replaced and its uses follow", () => {
    const src = `let title = "Hi"\nscene { ${SIZE} text t { content: title, position: (10, 10) } }`;
    const plain = compileSource(src);
    expect(plain.errors).toEqual([]);
    expect(prop(plain.ir, "t", "content")).toBe("Hi");

    const out = compileSource(src, { values: { title: "Salut" } });
    expect(out.errors).toEqual([]);
    expect(prop(out.ir, "t", "content")).toBe("Salut");
  });

  it("a colour let accepts hex and named colours", () => {
    const src = `let accent = orange\nscene { ${SIZE} circle c { position: (10, 10), radius: 5, color: accent } }`;
    const base = compileSource(src);
    const hex = compileSource(src, { values: { accent: "#ff8800" } });
    const named = compileSource(src, { values: { accent: "blue" } });
    expect(hex.errors).toEqual([]);
    expect(named.errors).toEqual([]);
    const colours = [base, hex, named].map((o) => JSON.stringify(prop(o.ir, "c", "color")));
    expect(new Set(colours).size).toBe(3);
    expect(colours[1].toLowerCase()).toContain("ff8800");
    // The named colour compiles to the same value writing it in the source would.
    const written = compileSource(src.replace("= orange", "= blue"));
    expect(prop(named.ir, "c", "color")).toEqual(prop(written.ir, "c", "color"));
  });

  it("a derived let follows the let it comes from", () => {
    const src = `let accent = orange\nlet ring = accent\nscene { ${SIZE} circle c { position: (10, 10), radius: 5, color: ring } }`;
    const out = compileSource(src, { values: { accent: "#ff8800" } });
    expect(out.errors).toEqual([]);
    expect(JSON.stringify(prop(out.ir, "c", "color")).toLowerCase()).toContain("ff8800");
  });

  it("an if over a set string picks the branch", () => {
    const src = (colour: string) =>
      `let lang = "en"\nscene { ${SIZE} circle c { position: (10, 10), radius: 5, color: ${colour} } }`;
    const branch = `if lang == "fr" then blue else red`;
    const en = compileSource(src(branch));
    const fr = compileSource(src(branch), { values: { lang: "fr" } });
    expect(prop(en.ir, "c", "color")).toEqual(prop(compileSource(src("red")).ir, "c", "color"));
    expect(prop(fr.ir, "c", "color")).toEqual(prop(compileSource(src("blue")).ir, "c", "color"));
  });

  it("the same source and values compile to the same IR", () => {
    const src = `let title = "Hi"\nscene { ${SIZE} text t { content: title, position: (10, 10) } }`;
    const a = compileSource(src, { values: { title: "x" } });
    const b = compileSource(src, { values: { title: "x" } });
    expect(JSON.stringify(a.ir)).toBe(JSON.stringify(b.ir));
  });

  it("a string value obeys the literal's length limit", () => {
    const src = `let title = "Hi"\nscene { ${SIZE} text t { content: title, position: (10, 10) } }`;
    const out = compileSource(src, { values: { title: "x".repeat(501) } });
    expect(out.ok).toBe(false);
    expect(out.errors.map((e) => e.message).join("\n")).toContain("TYPE_TEXT_TOO_LONG");
  });

  it("a scene-local let of the same name shadows the top-level one", () => {
    const src = `let title = "Hi"\nscene { ${SIZE} let title = "Inner"\n text t { content: title, position: (10, 10) } }`;
    const out = compileSource(src, { values: { title: "Salut" } });
    expect(out.errors).toEqual([]);
    expect(prop(out.ir, "t", "content")).toBe("Inner");
  });
});

describe("value errors", () => {
  const src = [
    `let title = "Hi"`,
    `let accent = orange`,
    `let n = 3`,
    `let ring = accent`,
    `let pick = if title == "Hi" then red else blue`,
    `scene { ${SIZE} circle c { position: (10, 10), radius: n, color: ring } text t { content: title, position: (1, 1) } }`,
  ].join("\n");

  it("VALUE_UNKNOWN lists the settable names", () => {
    const out = compileSource(src, { values: { missing: "x" } });
    expect(out.ok).toBe(false);
    expect(out.errors).toHaveLength(1);
    const [e] = out.errors;
    expect(e.phase).toBe("VALUE");
    expect(e.message).toContain("VALUE_UNKNOWN");
    expect(e.message).toContain("'missing'");
    expect(e.message).toContain("Settable names: title, accent.");
    expect(e.line).toBeUndefined();
  });

  it("VALUE_UNKNOWN does not match a let declared inside the scene", () => {
    const inner = `let a = "x"\nscene { ${SIZE} let local = "y"\n text t { content: local, position: (1, 1) } }`;
    const out = compileSource(inner, { values: { local: "z" } });
    expect(out.errors[0].message).toContain("VALUE_UNKNOWN");
  });

  it("VALUE_NOT_SETTABLE for a number let, positioned at the let", () => {
    const out = compileSource(src, { values: { n: "5" } });
    expect(out.errors).toHaveLength(1);
    const [e] = out.errors;
    expect(e.phase).toBe("VALUE");
    expect(e.message).toContain("VALUE_NOT_SETTABLE");
    expect(e.message).toContain("can change how many objects");
    expect([e.line, e.col]).toEqual([3, 1]);
  });

  it("VALUE_NOT_SETTABLE for a derived let, positioned at the let", () => {
    for (const [name, line] of [["ring", 4], ["pick", 5]] as const) {
      const out = compileSource(src, { values: { [name]: "red" } });
      expect(out.errors).toHaveLength(1);
      const [e] = out.errors;
      expect(e.message).toContain("VALUE_NOT_SETTABLE");
      expect(e.message).toContain("derived from other values");
      expect([e.line, e.col]).toEqual([line, 1]);
    }
  });

  it("VALUE_KIND for a value that is not a colour, positioned at the let", () => {
    const out = compileSource(src, { values: { accent: "nope" } });
    expect(out.errors).toHaveLength(1);
    const [e] = out.errors;
    expect(e.phase).toBe("VALUE");
    expect(e.message).toContain("VALUE_KIND");
    expect(e.message).toContain('"nope"');
    expect([e.line, e.col]).toEqual([2, 1]);
  });

  it("a string let never gives VALUE_KIND", () => {
    expect(compileSource(src, { values: { title: "#zzz" } }).errors).toEqual([]);
  });

  it("a malformed hex colour is a VALUE_KIND", () => {
    for (const bad of ["#ff", "#ffff", "ff8800", "#gg0000", " red"]) {
      const out = compileSource(src, { values: { accent: bad } });
      expect(out.errors[0]?.message, bad).toContain("VALUE_KIND");
    }
  });

  it("reports every problem at once", () => {
    const out = compileSource(src, { values: { missing: "x", n: "1", accent: "nope" } });
    const codes = out.errors.map((e) => /VALUE_[A-Z_]+/.exec(e.message)![0]).sort();
    expect(codes).toEqual(["VALUE_KIND", "VALUE_NOT_SETTABLE", "VALUE_UNKNOWN"]);
  });
});

describe("no options", () => {
  for (const example of EXAMPLES) {
    it(`compiles ${example.id} exactly as before`, () => {
      const bare = compileSource(example.source);
      expect(compileSource(example.source, {}).ir).toEqual(bare.ir);
      expect(compileSource(example.source, { values: {} }).ir).toEqual(bare.ir);
      expect(compileSource(example.source, { motion: "full" }).errors).toEqual(bare.errors);
    });
  }

  it("only a let with one literal as its whole initializer is settable", () => {
    const src = `let a = "x"\nlet b = a\nlet c = if a == "y" then red else blue\nscene { ${SIZE} }`;
    expect(compileSource(src, { values: { a: "y" } }).errors).toEqual([]);
    expect(compileSource(src, { values: { b: "y" } }).errors[0].message).toContain("VALUE_NOT_SETTABLE");
    expect(compileSource(src, { values: { c: "red" } }).errors[0].message).toContain("VALUE_NOT_SETTABLE");
  });
});
