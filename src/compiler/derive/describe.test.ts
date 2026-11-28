import { describe as suite, expect, it } from "vitest";
import { describe } from "./describe";

function text(source: string, options?: Parameters<typeof describe>[1]): string[] {
  const r = describe(source, options);
  if (!("text" in r)) throw new Error(r.errors.map((e) => e.message).join("\n"));
  return r.text.split("\n");
}

const scene = (body: string, head = "size: (400, 300)") => `scene {\n  ${head}\n${body}\n}`;

suite("describe: scene and objects", () => {
  it("opens with size, background and length", () => {
    const [first] = text(scene(`circle c { position: (1, 1), radius: 5 }`, `size: (400, 300)\n background: #ff0000\n duration: 4`));
    expect(first).toBe("The scene is 400 by 300 pixels with a red background and lasts 4 seconds.");
  });

  it("says a physics scene plays until it comes to rest", () => {
    const [first] = text(scene(`circle c { position: (1, 1), radius: 5, physics { duration: indefinitely } }`));
    expect(first).toBe("The scene is 400 by 300 pixels with a black background and plays until it comes to rest.");
  });

  it("names the nine colours case-insensitively and prints any other as hex", () => {
    const lines = text(scene(`
      circle a { position: (1, 1), radius: 5, color: #FFA500 }
      circle b { position: (1, 1), radius: 5, color: #123abc }
      circle c { position: (1, 1), radius: 5, color: cyan }`));
    expect(lines).toContain("Circle a is orange.");
    expect(lines).toContain("Circle b is #123abc.");
    expect(lines).toContain("Circle c is cyan.");
  });

  it("quotes a text's content", () => {
    expect(text(scene(`text t { position: (1, 1), content: "Hi there", color: white }`)))
      .toContain(`Text t reads "Hi there" and is white.`);
  });

  it("describes a group by what it holds", () => {
    expect(text(scene(`group g { circle a { position: (1, 1), radius: 5 } circle b { position: (1, 1), radius: 5 } }`)))
      .toContain("Group g holds 2 objects.");
  });

  it("sums a generated run into one sentence", () => {
    const lines = text(scene(`generate i in 0 to 6 { rectangle bar { position: (10, 10), size: (4, 4), color: red } }`));
    expect(lines.filter((l) => l.includes("bar"))).toEqual(["7 rectangles, bar_0 to bar_6, are all red."]);
  });

  it("does not join a run broken by another object, or of another kind", () => {
    const lines = text(scene(`
      circle p_0 { position: (1, 1), radius: 5 }
      circle p_1 { position: (1, 1), radius: 5 }
      rectangle mid { position: (1, 1), size: (4, 4) }
      circle p_2 { position: (1, 1), radius: 5 }
      rectangle p_3 { position: (1, 1), size: (4, 4) }`));
    expect(lines.slice(1)).toEqual([
      "2 circles, p_0 to p_1, are all white.",
      "Rectangle mid is white.",
      "Circle p_2 is white.",
      "Rectangle p_3 is white.",
    ]);
  });

  it("says a run of mixed colours is in different colours", () => {
    const lines = text(scene(`
      circle p_0 { position: (1, 1), radius: 5, color: red }
      circle p_1 { position: (1, 1), radius: 5, color: blue }`));
    expect(lines[1]).toBe("2 circles, p_0 to p_1, are in different colours.");
  });
});

const box = (body: string) => scene(`rectangle r { position: (0, 0), size: (10, 10)\n${body}\n}`);

suite("describe: animations", () => {
  it("uses a fixed verb for each property", () => {
    const lines = text(box(`
      animate { property: position, to: (100, 50), duration: 1 }
      animate { property: rotation, to: 90, duration: 1 }
      animate { property: scale, to: (2, 3), duration: 1 }
      animate { property: alpha, to: 0.5, duration: 1 }
      animate { property: color, to: orange, duration: 1 }`));
    expect(lines.slice(2)).toEqual([
      "r moves to (100, 50), starting at 0 s and taking 1 s.",
      "r turns to 90 degrees, starting at 0 s and taking 1 s.",
      "r scales to (2, 3), starting at 0 s and taking 1 s.",
      "r fades to 50%, starting at 0 s and taking 1 s.",
      "r changes colour to orange, starting at 0 s and taking 1 s.",
    ]);
  });

  it("names a from value and a delay", () => {
    const lines = text(box(`animate { property: alpha, from: 0, to: 1, delay: 0.5, duration: 2 }`));
    expect(lines[2]).toBe("r fades from 0% to 100%, starting at 0.5 s and taking 2 s.");
  });

  it("says how a loop, a yoyo and both behave", () => {
    const lines = text(box(`
      animate { property: rotation, to: 90, duration: 1, loop: true }
      animate { property: alpha, to: 0.5, duration: 1, loop: true, yoyo: true }
      animate { property: scale, to: 2, duration: 1, yoyo: true }`));
    expect(lines.slice(2)).toEqual([
      "r turns to 90 degrees, starting at 0 s and taking 1 s, repeating forever.",
      "r fades to 50%, starting at 0 s and taking 1 s, going back and forth forever.",
      "r scales to (2, 2), starting at 0 s and taking 1 s, then returning.",
    ]);
  });

  it("orders by start time, keeping source order for ties", () => {
    const lines = text(scene(`
      circle a { position: (0, 0), radius: 3, animate { property: alpha, to: 0, duration: 1, delay: 2 } }
      circle b { position: (0, 0), radius: 3, animate { property: alpha, to: 0, duration: 1, delay: 1 } }
      circle c { position: (0, 0), radius: 3, animate { property: alpha, to: 0, duration: 1, delay: 1 } }`));
    expect(lines.slice(4).map((l) => l[0])).toEqual(["b", "c", "a"]);
  });

  it("starts each sequence step when the previous one ends, a parallel with its longest child", () => {
    const lines = text(box(`sequence {
      animate { property: position, to: (5, 5), duration: 1.5 }
      parallel {
        animate { property: alpha, to: 0, duration: 0.25 }
        animate { property: rotation, to: 45, duration: 1 }
      }
      animate { property: scale, to: 3, duration: 0.5, delay: 0.25 }
    }`));
    expect(lines.slice(2)).toEqual([
      "r moves to (5, 5), starting at 0 s and taking 1.5 s.",
      "r fades to 0%, starting at 1.5 s and taking 0.25 s.",
      "r turns to 45 degrees, starting at 1.5 s and taking 1 s.",
      "r scales to (3, 3), starting at 2.75 s and taking 0.5 s.",
    ]);
  });

  it("starts a sequence after the object's own animations", () => {
    const lines = text(box(`
      animate { property: alpha, to: 0.5, duration: 2 }
      sequence { animate { property: rotation, to: 10, duration: 1 } }`));
    expect(lines[3]).toBe("r turns to 10 degrees, starting at 2 s and taking 1 s.");
  });
});

suite("describe: yoyo timing", () => {
  it("counts both legs of a yoyo before a sequence starts", () => {
    const lines = text(box(`
      animate { property: alpha, to: 0.5, duration: 1, yoyo: true }
      sequence { animate { property: rotation, to: 10, duration: 1 } }`));
    expect(lines[3]).toBe("r turns to 10 degrees, starting at 2 s and taking 1 s.");
  });
});

suite("describe: reduced motion wording", () => {
  const anim = (prop: string, to: string, extra = "") =>
    box(`animate { property: ${prop}, to: ${to}, duration: 2, delay: 1 ${extra} }`);

  it("says what is seen for a cut, at the first tick of motion", () => {
    expect(text(anim("position", "(7, 8)"), { motion: "reduced" })[2]).toBe("r appears at (7, 8) at 1 s.");
    expect(text(anim("rotation", "45"), { motion: "reduced" })[2]).toBe("r turns to 45 degrees at 1 s.");
    expect(text(anim("scale", "(2, 3)"), { motion: "reduced" })[2]).toBe("r is scaled to (2, 3) at 1 s.");
  });

  it("says a held (looping) animation stays still, once per object", () => {
    const lines = text(box(`
      animate { property: position, to: (7, 8), duration: 1, loop: true, yoyo: true }
      animate { property: rotation, to: 45, duration: 1, loop: true }`), { motion: "reduced" });
    expect(lines.slice(2)).toEqual(["r stays still."]);
  });

  it("keeps alpha, colour and essential animations as written", () => {
    const lines = text(box(`
      animate { property: alpha, to: 0.5, duration: 1 }
      animate { property: position, to: (7, 8), duration: 1, motion: essential }`), { motion: "reduced" });
    expect(lines.slice(2)).toEqual([
      "r fades to 50%, starting at 0 s and taking 1 s.",
      "r moves to (7, 8), starting at 0 s and taking 1 s.",
    ]);
  });

  it("keeps every start time", () => {
    const src = box(`sequence {
      animate { property: position, to: (5, 5), duration: 1 }
      animate { property: alpha, to: 0, duration: 1 }
    }`);
    expect(text(src, { motion: "reduced" })[3]).toBe(text(src)[3]);
  });
});

suite("describe: physics", () => {
  it("says a body falls, is fixed, or is set moving", () => {
    const lines = text(scene(`
      circle ball { position: (0, 0), radius: 3, physics { gravity: (0, 500), duration: indefinitely } }
      rectangle floor { position: (0, 0), size: (9, 9), physics { lockPosition: true } }
      circle shot { position: (0, 0), radius: 3, physics { gravity: (0, 0), velocity: (10, -20), duration: indefinitely } }`));
    expect(lines.slice(4)).toEqual([
      "ball falls under gravity.",
      "floor is fixed in place.",
      "shot is set moving at (10, -20).",
    ]);
  });

  it("combines gravity and velocity, and gives a finite duration", () => {
    const lines = text(scene(`circle b { position: (0, 0), radius: 3, physics { velocity: (3, 4), duration: 2 } }`));
    expect(lines[2]).toBe("b falls under gravity and is set moving at (3, 4), for 2 s.");
  });

  it("starts a sequence's physics step at its time", () => {
    const lines = text(box(`sequence {
      animate { property: position, to: (5, 5), duration: 1.5 }
      physics { duration: 2 }
    }`));
    expect(lines).toContain("r falls under gravity, from 1.5 s, for 2 s.");
  });

  it("does not describe steps that follow forever", () => {
    const lines = text(box(`
      animate { property: alpha, to: 0.5, duration: 1, loop: true }
      sequence { animate { property: rotation, to: 10, duration: 1 } }`));
    expect(lines.some((l) => l.includes("turns"))).toBe(false);
  });
});

suite("describe: errors and determinism", () => {
  it("returns compile errors", () => {
    const r = describe("banana");
    expect("errors" in r && r.errors.length > 0).toBe(true);
  });

  it("applies values", () => {
    const src = `let c = red\nscene { size: (10, 10)\n circle k { position: (1, 1), radius: 2, color: c } }`;
    expect(text(src, { values: { c: "#00ff00" } })).toContain("Circle k is #00ff00.");
  });

  it("is deterministic", () => {
    const src = box(`animate { property: alpha, to: 0.5, duration: 1 }`);
    expect(text(src)).toEqual(text(src));
  });
});
