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

  it("says the words of every member of a run of texts, in index order", () => {
    const lines = text(scene(`
      text lbl_2 { position: (1, 1), content: "three", color: orange }
      text lbl_0 { position: (1, 1), content: "one", color: orange }
      text lbl_1 { position: (1, 1), content: "two", color: orange }`));
    expect(lines.slice(1)).toEqual([`3 texts, lbl_0 to lbl_2, read "one", "two" and "three", and are all orange.`]);
  });

  it("says the words of a run of texts once when every member has the same", () => {
    const lines = text(scene(`generate i in 0 to 2 { text lbl { position: (1, 1), content: "go", color: red } }`));
    expect(lines.slice(1)).toEqual([`3 texts, lbl_0 to lbl_2, each read "go" and are all red.`]);
  });

  it("says the words of a text inside a group, after the group's sentence", () => {
    const lines = text(scene(`
      group card {
        rectangle back { position: (1, 1), size: (4, 4) }
        group inner { text title { position: (1, 1), content: "Hello", color: cyan } }
      }
      circle after { position: (1, 1), radius: 5 }`));
    expect(lines.slice(1)).toEqual([
      "Group card holds 3 objects.",
      `Text card.inner.title reads "Hello" and is cyan.`,
      "Circle after is white.",
    ]);
  });

  it("says the words of the texts inside a run of groups in one sentence, each text once", () => {
    const words = ["A", "B", "C"];
    const lines = text(scene(`generate w, i in ["A", "B", "C"] {
      group block { rectangle face { position: (1, 1), size: (4, 4) } text glyph { position: (1, 1), content: w, color: blue } }
    }`));
    expect(lines.slice(1)).toEqual([
      "3 groups, block_0 to block_2.",
      `3 texts, block_0.glyph to block_2.glyph, read "A", "B" and "C", and are all blue.`,
    ]);
    for (const w of words) expect(lines.join("\n").split(JSON.stringify(w)).length - 1).toBe(1);
  });

  it("describes a group by what it holds", () => {
    expect(text(scene(`group g { circle a { position: (1, 1), radius: 5 } circle b { position: (1, 1), radius: 5 } }`)))
      .toContain("Group g holds 2 objects.");
  });

  it("sums a generated run into one sentence", () => {
    const lines = text(scene(`generate i in 0 to 6 { rectangle bar { position: (10, 10), size: (4, 4), color: red } }`));
    expect(lines.filter((l) => l.includes("bar"))).toEqual(["7 rectangles, bar_0 to bar_6, are all red."]);
  });

  it("keeps a run together across other objects, but not across kinds", () => {
    const lines = text(scene(`
      circle p_0 { position: (1, 1), radius: 5 }
      circle p_1 { position: (1, 1), radius: 5 }
      rectangle mid { position: (1, 1), size: (4, 4) }
      circle p_2 { position: (1, 1), radius: 5 }
      rectangle p_3 { position: (1, 1), size: (4, 4) }`));
    expect(lines.slice(1)).toEqual([
      "3 circles, p_0 to p_2, are all white.",
      "Rectangle mid is white.",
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

suite("describe: names that make a run", () => {
  it("takes bare trailing digits and several indices", () => {
    const lines = text(scene(`
      circle sky1 { position: (1, 1), radius: 5 }
      circle sky2 { position: (1, 1), radius: 5 }
      circle dot_0_0 { position: (1, 1), radius: 5 }
      circle dot_0_1 { position: (1, 1), radius: 5 }
      circle dot_1 { position: (1, 1), radius: 5 }
      circle solo7 { position: (1, 1), radius: 5 }`));
    expect(lines.slice(1)).toEqual([
      "2 circles, sky1 to sky2, are all white.",
      "2 circles, dot_0_0 to dot_0_1, are all white.",
      "Circle dot_1 is white.",
      "Circle solo7 is white.",
    ]);
  });
});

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

  it("says a held (looping) animation does not move, once per property", () => {
    const lines = text(box(`
      animate { property: position, to: (7, 8), duration: 1, loop: true, yoyo: true }
      animate { property: rotation, to: 45, duration: 1, loop: true }`), { motion: "reduced" });
    expect(lines.slice(2)).toEqual(["r does not move.", "r does not turn."]);
  });

  it("does not contradict itself when one property is held and another cut", () => {
    const lines = text(box(`
      animate { property: position, to: (7, 8), duration: 1, loop: true }
      animate { property: rotation, to: 45, duration: 1, delay: 1 }`), { motion: "reduced" });
    expect(lines.slice(2)).toEqual(["r does not move.", "r turns to 45 degrees at 1 s."]);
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

const run = (n: number, body: (i: number) => string) =>
  scene(Array.from({ length: n }, (_, i) => `circle t_${i} { position: (0, 0), radius: 3\n${body(i)}\n}`).join("\n"));

suite("describe: runs collapse every sentence kind", () => {
  it("collapses identical animations of a run to one sentence", () => {
    const lines = text(run(4, () => `animate { property: alpha, to: 0.5, duration: 1 }`));
    expect(lines.slice(2)).toEqual(["t_0 to t_3 fade to 50%, starting at 0 s and taking 1 s."]);
  });

  it("states differing times as a range and differing points as their own", () => {
    const lines = text(run(3, (i) => `animate { property: position, to: (${i}, 9), delay: ${i}, duration: ${i + 1} }`));
    expect(lines.slice(2)).toEqual([
      "t_0 to t_2 each move to their own position, starting between 0 s and 2 s and taking between 1 s and 3 s.",
    ]);
  });

  it("states differing numbers of rotation and alpha as ranges, colours as their own", () => {
    const lines = text(run(2, (i) => `
      animate { property: rotation, to: ${10 + i * 80}, duration: 1 }
      animate { property: alpha, to: ${0.1 + i * 0.8}, duration: 1 }
      animate { property: color, to: ${i === 0 ? "red" : "blue"}, duration: 1 }`));
    expect(lines.slice(2)).toEqual([
      "t_0 to t_1 each turn to between 10 degrees and 90 degrees, starting at 0 s and taking 1 s.",
      "t_0 to t_1 each fade to between 10% and 90%, starting at 0 s and taking 1 s.",
      "t_0 to t_1 each change colour to their own colour, starting at 0 s and taking 1 s.",
    ]);
  });

  it("keeps members that differ in kind of sentence apart", () => {
    const lines = text(run(3, (i) => i === 0
      ? `animate { property: alpha, to: 0, duration: 1 }`
      : `animate { property: alpha, to: 0, duration: 1, loop: true }`));
    expect(lines.slice(2)).toEqual([
      "t_0 fades to 0%, starting at 0 s and taking 1 s.",
      "t_1 and t_2 fade to 0%, starting at 0 s and taking 1 s, repeating forever.",
    ]);
  });

  it("keeps an object's several animations of one shape apart", () => {
    const lines = text(run(2, () => `
      animate { property: alpha, to: 0, duration: 1 }
      sequence { animate { property: alpha, to: 1, duration: 1 } }`));
    expect(lines.slice(2)).toEqual([
      "t_0 to t_1 fade to 0%, starting at 0 s and taking 1 s.",
      "t_0 to t_1 fade to 100%, starting at 1 s and taking 1 s.",
    ]);
  });

  it("collapses reduced-motion cut and hold sentences", () => {
    const cut = text(run(2, () => `animate { property: position, to: (7, 8), duration: 2, delay: 1 }`), { motion: "reduced" });
    expect(cut.slice(2)).toEqual(["t_0 to t_1 appear at (7, 8) at 1 s."]);
    const scaled = text(run(2, (i) => `animate { property: scale, to: (2, 2), duration: 2, delay: ${i} }`), { motion: "reduced" });
    expect(scaled.slice(2)).toEqual(["t_0 to t_1 are each scaled to (2, 2) between 0 s and 1 s."]);
    const hold = text(run(3, () => `animate { property: position, to: (7, 8), duration: 2, loop: true }`), { motion: "reduced" });
    expect(hold.slice(2)).toEqual(["t_0 to t_2 do not move."]);
  });

  it("collapses physics sentences", () => {
    const falls = text(run(3, () => `physics { duration: indefinitely }`));
    expect(falls.slice(2)).toEqual(["t_0 to t_2 fall under gravity."]);
    const fixed = text(run(3, () => `physics { lockPosition: true }`));
    expect(fixed.slice(2)).toEqual(["t_0 to t_2 are fixed in place."]);
    const moving = text(run(2, (i) => `physics { gravity: (0, 0), velocity: (${i + 1}, 0), duration: indefinitely }`));
    expect(moving.slice(2)).toEqual(["t_0 to t_1 are each set moving at their own velocity."]);
    const pulled = text(run(2, (i) => `physics { gravity: (${i + 1}, 0), duration: indefinitely }`));
    expect(pulled.slice(2)).toEqual(["t_0 to t_1 are each pulled by gravity of their own gravity."]);
  });

  it("collapses across the members of an outer run, naming the inner objects", () => {
    const src = scene(Array.from({ length: 2 }, (_, g) => `group g_${g} {
      circle spark_0 { position: (0, 0), radius: 3, animate { property: alpha, to: 0, duration: 1, delay: ${g} } }
      circle spark_1 { position: (0, 0), radius: 3, animate { property: alpha, to: 0, duration: 1, delay: ${g} } }
    }`).join("\n"));
    expect(text(src).slice(2)).toEqual(["g_0.spark_0 to g_1.spark_1 each fade to 0%, starting between 0 s and 1 s and taking 1 s."]);
  });

  it("leaves objects outside any run as their own sentences", () => {
    const lines = text(scene(`
      circle a { position: (0, 0), radius: 3, animate { property: alpha, to: 0, duration: 1 } }
      circle b { position: (0, 0), radius: 3, animate { property: alpha, to: 0, duration: 1 } }`));
    expect(lines.slice(3)).toEqual([
      "a fades to 0%, starting at 0 s and taking 1 s.",
      "b fades to 0%, starting at 0 s and taking 1 s.",
    ]);
  });
});

suite("describe: a sentence is never said of a member it is not true of", () => {
  const some = (n: number, has: number[], body: string) =>
    scene(Array.from({ length: n }, (_, i) => `circle t_${i} { position: (0, 0), radius: 3\n${has.includes(i) ? body : ""}\n}`).join("\n"));

  it("names the members of a partial physics run", () => {
    const lines = text(some(4, [0, 3], `physics { duration: 2 }`));
    expect(lines.slice(2)).toEqual(["t_0 and t_3 fall under gravity, for 2 s."]);
  });

  it("names the members of a partial animation run, in contiguous blocks", () => {
    const lines = text(some(8, [0, 1, 2, 5], `animate { property: alpha, to: 0, duration: 1 }`));
    expect(lines.slice(2)).toEqual(["t_0 to t_2 and t_5 fade to 0%, starting at 0 s and taking 1 s."]);
  });

  it("keeps the extent when every member has it", () => {
    const lines = text(some(4, [0, 1, 2, 3], `physics { duration: 2 }`));
    expect(lines.slice(2)).toEqual(["t_0 to t_3 fall under gravity, for 2 s."]);
  });

  it("gives a lone member its own sentence", () => {
    const lines = text(some(4, [2], `physics { duration: 2 }`));
    expect(lines.slice(2)).toEqual(["t_2 falls under gravity, for 2 s."]);
  });

  it("states a run's extent by index, not by source order", () => {
    const lines = text(scene(`
      circle p_9 { position: (1, 1), radius: 5 }
      circle p_2 { position: (1, 1), radius: 5 }
      circle p_5 { position: (1, 1), radius: 5 }`));
    expect(lines[1]).toBe("3 circles, p_2 to p_9, are all white.");
  });
});
