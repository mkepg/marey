import { describe, expect, it } from "vitest";
import { compileSource } from "../compileSource";
import type {
  IRAnimation, IRObjectNode, IRParallelStep, IRPhysics, IRSceneNode, IRSequenceStep,
} from "../sceneIR";
import { reduceMotion } from "./reduceMotion";

function irOf(source: string): IRSceneNode {
  const out = compileSource(source);
  if (!out.ir) throw new Error(out.errors.map((e) => e.message).join("\n"));
  return out.ir;
}

/** A scene with one circle holding `body` (its animate blocks and the rest). */
const scene = (body: string) => `scene {
  size: (400, 300)
  circle c {
    position: (100, 100)
    radius: 10
    ${body}
  }
}`;

const isParallel = (s: IRSequenceStep): s is IRParallelStep => "type" in s && s.type === "parallel";
const isAnimation = (s: IRSequenceStep | IRAnimation | IRPhysics): s is IRAnimation => "property" in s;

/** Every animation in the tree, top-level and in sequences, in document order. */
function animationsOf(ir: IRSceneNode): IRAnimation[] {
  const out: IRAnimation[] = [];
  const walk = (node: IRObjectNode) => {
    out.push(...node.props.animations);
    for (const seq of node.props.sequences) {
      for (const step of seq.steps) {
        if (isParallel(step)) out.push(...step.steps.filter(isAnimation));
        else if (isAnimation(step)) out.push(step);
      }
    }
    node.children.forEach(walk);
  };
  ir.children.forEach(walk);
  return out;
}

const onlyAnim = (source: string) => {
  const anims = animationsOf(reduceMotion(irOf(source)));
  expect(anims).toHaveLength(1);
  return anims[0];
};

describe("motion on animate", () => {
  it("is decorative when it is not written", () => {
    expect(animationsOf(irOf(scene(`animate { property: alpha, to: 0, duration: 1 }`)))[0].motion).toBe("decorative");
  });

  it("is carried into the IR as written", () => {
    expect(animationsOf(irOf(scene(`animate { property: alpha, to: 0, duration: 1, motion: essential }`)))[0].motion).toBe("essential");
    expect(animationsOf(irOf(scene(`animate { property: alpha, to: 0, duration: 1, motion: decorative }`)))[0].motion).toBe("decorative");
  });

  it("motion: sometimes is the kind diagnostic, listing both values", () => {
    const out = compileSource(scene(`animate { property: alpha, to: 0, duration: 1, motion: sometimes }`));
    expect(out.ok).toBe(false);
    expect(out.errors.map((e) => e.message)).toEqual([
      "The 'animate' block: property 'motion' expects a motion keyword (essential or decorative), but got 'sometimes'.",
    ]);
    // At the word itself: 'sometimes' starts in column 60 of line 6.
    expect(out.errors[0]).toMatchObject({ line: 6, col: 60 });
  });

  it("a quoted motion value is the quoted-string diagnostic", () => {
    const out = compileSource(scene(`animate { property: alpha, to: 0, duration: 1, motion: "essential" }`));
    expect(out.errors.map((e) => e.message)).toEqual([
      "The 'animate' block: property 'motion' expects a motion keyword (essential or decorative), but a quoted string was given.",
    ]);
  });

  it("motion on a shape is the unknown-property diagnostic", () => {
    const out = compileSource(scene(`motion: essential`));
    expect(out.ok).toBe(false);
    expect(out.errors).toHaveLength(1);
    expect(out.errors[0].message).toMatch(/^'circle' object 'c' has an unknown property 'motion'\. Valid properties for 'circle' are: /);
  });

  it("easing: cut and easing: hold in source are the unknown-easing diagnostic, as for any unknown word", () => {
    const messageFor = (word: string) =>
      compileSource(scene(`animate { property: position, to: (200, 100), duration: 1, easing: ${word} }`)).errors.map((e) => e.message);
    const unknown = (word: string) => [
      `In 'animate' block: Undefined variable '${word}'. Bare names cannot be used as values unless they are declared with 'let'. Variables defined inside 'generate' blocks are strictly block-scoped and cannot be accessed outside of them.`,
    ];
    expect(messageFor("bogus")).toEqual(unknown("bogus"));
    expect(messageFor("cut")).toEqual(unknown("cut"));
    expect(messageFor("hold")).toEqual(unknown("hold"));
  });
});

describe("reduceMotion: spec 4.2's table", () => {
  for (const property of ["position", "rotation", "scale"] as const) {
    const to = property === "position" ? "(200, 100)" : property === "rotation" ? "90" : "2";

    it(`a decorative ${property} animation with neither loop nor yoyo becomes cut`, () => {
      const a = onlyAnim(scene(`animate { property: ${property}, to: ${to}, duration: 1, easing: easeOut }`));
      expect(a.easing).toBe("cut");
    });

    it(`a decorative ${property} animation with loop becomes hold`, () => {
      const a = onlyAnim(scene(`animate { property: ${property}, to: ${to}, duration: 1, loop: true }`));
      expect(a.easing).toBe("hold");
    });

    it(`a decorative ${property} animation with yoyo becomes hold`, () => {
      const a = onlyAnim(scene(`animate { property: ${property}, to: ${to}, duration: 1, yoyo: true }`));
      expect(a.easing).toBe("hold");
    });
  }

  it("changes nothing but the easing: every timing and value is kept", () => {
    const source = scene(`animate { property: scale, from: 0.5, to: 2, duration: 0.75, delay: 0.25, easing: spring, bounce: 0.5 }`);
    const full = animationsOf(irOf(source))[0];
    const reduced = animationsOf(reduceMotion(irOf(source)))[0];
    expect(reduced).toEqual({ ...full, easing: "cut" });
  });

  it("reduces the steps of a sequence and of a parallel inside it", () => {
    const anims = animationsOf(reduceMotion(irOf(scene(`sequence {
      animate { property: rotation, to: 90, duration: 0.5 }
      parallel {
        animate { property: position, to: (200, 100), duration: 0.5 }
        animate { property: alpha, to: 0.5, duration: 0.5 }
      }
    }`))));
    expect(anims.map((a) => [a.property, a.easing])).toEqual([
      ["rotation", "cut"],
      ["position", "cut"],
      ["alpha", "easeInOut"],
    ]);
  });

  it("reduces the animations of nested children", () => {
    const ir = reduceMotion(irOf(`scene {
  size: (400, 300)
  group g {
    position: (0, 0)
    animate { property: rotation, to: 45, duration: 1 }
    circle inner {
      position: (10, 10)
      radius: 5
      animate { property: position, to: (50, 50), duration: 1 }
    }
  }
}`));
    expect(animationsOf(ir).map((a) => a.easing)).toEqual(["cut", "cut"]);
    const inner = ir.children[0].children[0];
    expect(ir.registry[inner.id]).toBe(inner);
    expect(ir.registry[inner.id].props.animations[0].easing).toBe("cut");
  });
});

describe("reduceMotion: what it leaves alone", () => {
  it("alpha and color are unchanged", () => {
    for (const body of [
      `animate { property: alpha, to: 0, duration: 1, easing: easeIn }`,
      `animate { property: alpha, to: 0, duration: 1, loop: true, yoyo: true }`,
      `animate { property: color, to: #ff8800, duration: 1, easing: linear }`,
      `animate { property: color, to: #ff8800, duration: 1, loop: true }`,
    ]) {
      const source = scene(body);
      expect(animationsOf(reduceMotion(irOf(source))), body).toEqual(animationsOf(irOf(source)));
    }
  });

  it("essential is unchanged", () => {
    for (const body of [
      `animate { property: position, to: (200, 100), duration: 1, easing: easeOut, motion: essential }`,
      `animate { property: rotation, to: 90, duration: 1, loop: true, motion: essential }`,
      `animate { property: scale, to: 2, duration: 1, yoyo: true, motion: essential }`,
    ]) {
      const source = scene(body);
      expect(animationsOf(reduceMotion(irOf(source))), body).toEqual(animationsOf(irOf(source)));
    }
  });

  it("physics is unchanged, on the object and as a sequence step", () => {
    const source = scene(`physics { gravity: (0, 500), duration: 1 }`);
    expect(reduceMotion(irOf(source))).toEqual(irOf(source));
    const seq = scene(`sequence {
      animate { property: alpha, to: 0.5, duration: 0.5 }
      physics { gravity: (0, 500), duration: 1 }
    }`);
    expect(reduceMotion(irOf(seq))).toEqual(irOf(seq));
  });

  it("is pure: the input is not changed, and the registry names the new nodes", () => {
    const source = scene(`animate { property: position, to: (200, 100), duration: 1 }`);
    const input = irOf(source);
    const before = JSON.stringify(input);
    const out = reduceMotion(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(out).not.toBe(input);
    const c = out.children[0];
    expect(Object.keys(out.registry)).toEqual(Object.keys(input.registry));
    expect(out.registry[c.id]).toBe(c);
    expect(c.props.animations[0].easing).toBe("cut");
    expect(Object.isFrozen(out)).toBe(true);
    expect(Object.isFrozen(out.children[0].props.animations[0])).toBe(true);
  });
});

describe("compileSource and the motion option", () => {
  const source = scene(`animate { property: position, to: (200, 100), duration: 1, easing: easeOut }`);

  it("motion: reduced compiles the reduced variant", () => {
    const out = compileSource(source, { motion: "reduced" });
    expect(out.ok).toBe(true);
    expect(out.ir).toEqual(reduceMotion(irOf(source)));
    expect(animationsOf(out.ir!)[0].easing).toBe("cut");
  });

  it("motion: full and no motion compile the scene as written", () => {
    expect(animationsOf(compileSource(source, { motion: "full" }).ir!)[0].easing).toBe("easeOut");
    expect(animationsOf(compileSource(source).ir!)[0].easing).toBe("easeOut");
  });
});
