import { describe, expect, it } from "vitest";
import { Container } from "pixi.js";
import { buildNode } from "../renderer/builder";
import { hasPhysicsAnywhere as containerHasPhysics } from "../renderer/physicsSync";
import type { IRObjectNode } from "../sceneIR";
import {
  cHeader,
  cHeaderCounts,
  cIdentifier,
  hasPhysicsAnywhere,
  hexFloat,
  layoutCScene,
  renderCHeader,
} from "./cHeader";
import {
  PHYSICS_SCENE,
  PHYSICS_SCENE_BAKED,
  TIMELINE_SCENE,
  compileFixture,
  sampleInNode,
} from "./cHeader.fixtures";

/** Reads a C99 hex floating constant back, in JavaScript, exactly. */
function parseHexFloat(text: string): number {
  const m = /^(-?)0x([01])(?:\.([0-9a-f]+))?p([+-]\d+)$/.exec(text);
  if (!m) throw new Error(`not a hex float: ${text}`);
  const digits = (m[3] ?? "").padEnd(13, "0");
  const view = new DataView(new ArrayBuffer(8));
  const lead = m[2] === "1";
  const exponent = lead ? Number(m[4]) + 1023 : 0;
  let bits = (BigInt(exponent) << 52n) | BigInt(`0x${digits}`);
  if (m[1] === "-") bits |= 1n << 63n;
  view.setBigUint64(0, bits);
  return view.getFloat64(0);
}

function objectsOf(nodes: ReadonlyArray<IRObjectNode>): IRObjectNode[] {
  return nodes.flatMap((n) => [n, ...objectsOf(n.children)]);
}

describe("hexFloat", () => {
  it("writes C99 hexadecimal floating constants", () => {
    expect(hexFloat(1)).toBe("0x1p+0");
    expect(hexFloat(0.5)).toBe("0x1p-1");
    expect(hexFloat(800)).toBe("0x1.9p+9");
    expect(hexFloat(-12.5)).toBe("-0x1.9p+3");
    expect(hexFloat(0.1)).toBe("0x1.999999999999ap-4");
    expect(hexFloat(0)).toBe("0x0p+0");
    expect(hexFloat(-0)).toBe("-0x0p+0");
    expect(hexFloat(Number.MIN_VALUE)).toBe("0x0.0000000000001p-1022");
    expect(hexFloat(Number.MAX_VALUE)).toBe("0x1.fffffffffffffp+1023");
    expect(hexFloat(2 ** -1022)).toBe("0x1p-1022");
  });

  it("names exactly the double it was given", () => {
    const view = new DataView(new ArrayBuffer(8));
    let seed = 0x9e3779b9;
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    for (let i = 0; i < 20_000; i++) {
      view.setUint32(0, next());
      view.setUint32(4, next());
      const x = view.getFloat64(0);
      if (!Number.isFinite(x)) continue;
      expect(Object.is(parseHexFloat(hexFloat(x)), x), `${x}`).toBe(true);
    }
  });

  it("refuses NaN and the infinities", () => {
    for (const x of [NaN, Infinity, -Infinity]) expect(() => hexFloat(x)).toThrow("A C header cannot hold the number");
  });
});

describe("cIdentifier", () => {
  it("is the output file's name, made a C identifier", () => {
    expect(cIdentifier("out/bar-chart.h")).toBe("bar_chart");
    expect(cIdentifier("C:\\scenes\\logo.h")).toBe("logo");
    expect(cIdentifier("Logo Reveal.v2.h")).toBe("Logo_Reveal_v2");
    expect(cIdentifier("café.h")).toBe("caf_");
  });

  it("prefixes a name that does not start with a letter, a keyword and the runtime's own prefix", () => {
    expect(cIdentifier("3d.h")).toBe("scene_3d");
    expect(cIdentifier("_x.h")).toBe("scene__x");
    expect(cIdentifier("int.h")).toBe("scene_int");
    expect(cIdentifier("marey.h")).toBe("scene_marey");
    expect(cIdentifier("MAREY_logo.h")).toBe("scene_MAREY_logo");
    expect(cIdentifier(".h")).toBe("scene__h");
  });
});

describe("which objects are written as tracks", () => {
  it("is the rule physicsSync.ts uses to give an object a body", () => {
    const { ir } = compileFixture(PHYSICS_SCENE);
    const built = new Map<string, Container>();
    const visit = (c: Container): void => {
      if (c.__mareyId !== undefined) built.set(c.__mareyId, c);
      for (const child of c.children) visit(child as Container);
    };
    for (const node of ir.children) visit(buildNode(node));
    const objects = objectsOf(ir.children);
    expect(objects.length).toBe(built.size);
    for (const node of objects) {
      expect(hasPhysicsAnywhere(node.props), node.id).toBe(containerHasPhysics(built.get(node.id)!));
    }
  });

  it("an object with physics anywhere is written as a track and no timeline", () => {
    const fixture = compileFixture(PHYSICS_SCENE);
    const frames = sampleInNode(fixture);
    const layout = layoutCScene(fixture.ir, fixture.plan, frames);

    const baked = layout.objects.filter((o) => o.track >= 0).map((o) => o.id);
    expect(baked).toEqual(PHYSICS_SCENE_BAKED);
    expect(layout.trackCount).toBe(PHYSICS_SCENE_BAKED.length);
    expect(layout.trackFrames.length).toBe(PHYSICS_SCENE_BAKED.length * fixture.plan.frameCount);

    for (const o of layout.objects.filter((x) => x.track >= 0)) {
      // No timeline: not the object's own animations (the wedge's colour),
      // not its sequence, nothing before its physics (the ball's handoff).
      expect([o.animationCount, o.hasSequence, o.stepCount], o.id).toEqual([0, false, 0]);
      // Its track is its sampled snapshot, every frame.
      frames.forEach((frame, f) => {
        const s = frame.objects.find((x) => x.id === o.id)!;
        const t = layout.trackFrames[o.track * fixture.plan.frameCount + f];
        expect(t, `${o.id} frame ${f}`).toEqual({
          x: s.x, y: s.y, rotation: s.rotation, scaleX: s.scaleX, scaleY: s.scaleY,
          alpha: s.alpha, visible: s.visible, color: s.color ?? -1,
        });
      });
    }

    // The children of a body are not baked with it: they keep their own
    // animations and are evaluated in its local frame.
    const evaluated = layout.objects.filter((o) => o.track < 0);
    expect(evaluated.map((o) => [o.id, o.animationCount])).toEqual([
      ["scene.crate.lid", 1],
      ["scene.crate.inside", 0],
      ["scene.crate.inside.knob", 1],
      ["scene.shelf", 0],
      ["scene.shelf.pin", 1],
    ]);
    expect(layout.animations.map((a) => a.property)).toEqual(["rotation", "alpha", "position"]);
    expect(layout.steps).toEqual([]);

    // The track moves: the ball falls, so a frame that only repeated frame 0 would show.
    const ball = layout.objects.find((o) => o.id === "scene.ball")!;
    const first = layout.trackFrames[ball.track * fixture.plan.frameCount];
    const last = layout.trackFrames[(ball.track + 1) * fixture.plan.frameCount - 1];
    expect(last.y).toBeGreaterThan(first.y + 20);

    const text = cHeader(fixture.ir, fixture.plan, "physics_scene", frames);
    expect(text).toContain("static const marey_track_frame physics_scene_track_frames[PHYSICS_SCENE_TRACK_COUNT * PHYSICS_SCENE_FRAME_COUNT] = {");
    expect(text).toContain(`#define PHYSICS_SCENE_TRACK_COUNT ${PHYSICS_SCENE_BAKED.length}`);
    expect(text).toContain("#define PHYSICS_SCENE_ANIMATION_COUNT 3");
  });

  it("a scene without physics has no tracks", () => {
    const { ir, plan } = compileFixture(TIMELINE_SCENE);
    // No frames are passed: a scene without physics needs none.
    const layout = layoutCScene(ir, plan);
    expect(layout.trackCount).toBe(0);
    expect(layout.trackFrames).toEqual([]);
    expect(layout.objects.every((o) => o.track === -1)).toBe(true);
    const text = cHeader(ir, plan, "timeline");
    expect(text).toContain("#define TIMELINE_TRACK_COUNT 0");
    expect(text).toContain(".track_count = TIMELINE_TRACK_COUNT, .track_frames = 0");
    expect(text).not.toContain("marey_track_frame");
  });

  it("refuses a scene with physics when it is given no frames, or frames of another plan", () => {
    const fixture = compileFixture(PHYSICS_SCENE);
    expect(() => layoutCScene(fixture.ir, fixture.plan)).toThrow(
      "[export] The scene has physics, so its C header needs the frames the reference runtime sampled.",
    );
    const frames = sampleInNode(fixture);
    expect(() => layoutCScene(fixture.ir, fixture.plan, frames.slice(1))).toThrow(
      `[export] ${frames.length - 1} sampled frames were given for a plan of ${fixture.plan.frameCount}.`,
    );
  });

  it("refuses frames that lack a snapshot of an object it writes as a track", () => {
    const fixture = compileFixture(PHYSICS_SCENE);
    const frames = sampleInNode(fixture);
    const id = PHYSICS_SCENE_BAKED[0];
    // Frame 3 loses that one object; every other frame is whole.
    const gap = frames.map((f, i) => (i === 3 ? { ...f, objects: f.objects.filter((o) => o.id !== id) } : f));
    expect(() => layoutCScene(fixture.ir, fixture.plan, gap)).toThrow(`[export] Frame 3 has no snapshot of '${id}'.`);
  });
});

describe("the layout", () => {
  const { ir, plan } = compileFixture(TIMELINE_SCENE);
  const layout = layoutCScene(ir, plan);
  const byId = (id: string) => layout.objects.find((o) => o.id === id)!;

  it("lists every object depth first in IR order, with its parent and the end of its subtree", () => {
    expect(layout.objects.map((o) => [o.id, o.parent, o.end])).toEqual([
      ["scene.title", -1, 1],
      ["scene.card", -1, 2],
      ["scene.outer", -1, 7],
      ["scene.outer.inner", 2, 6],
      ["scene.outer.inner.dot", 3, 5],
      ["scene.outer.inner.tri", 3, 6],
      ["scene.outer.rule", 2, 7],
    ]);
    expect(layout.objects.map((o) => o.id)).toEqual(objectsOf(ir.children).map((n) => n.id));
  });

  it("carries the initial layout and geometry from the IR", () => {
    expect(byId("scene.outer")).toMatchObject({
      kind: "group", x: 100, y: 80, rotation: 10, scaleX: 1.5, scaleY: 0.75, alpha: 0.9,
      originX: 0, originY: 0, color: -1, layer: 2,
    });
    expect(byId("scene.outer.inner.dot")).toMatchObject({
      kind: "circle", radius: 8.25, originX: 0.25, originY: 0.75, color: 0x38bdf8,
    });
    expect(byId("scene.card")).toMatchObject({ kind: "rectangle", width: 60.5, height: 20, rotation: -12.5, layer: 1 });
    const rule = byId("scene.outer.rule");
    expect(rule).toMatchObject({ kind: "line", thickness: 3, pointCount: 3 });
    expect(layout.points.slice(rule.pointFirst, rule.pointFirst + 3)).toEqual([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }]);
    const tri = byId("scene.outer.inner.tri");
    expect(layout.points.slice(tri.pointFirst, tri.pointFirst + 3)).toEqual([{ x: 0, y: -10 }, { x: 9.5, y: 7 }, { x: -9.5, y: 7 }]);
    expect(byId("scene.title")).toMatchObject({ kind: "text", content: 'Café ☕ 𝄞 "q" ??= a\\b', fontSize: 14 });
    expect(layout).toMatchObject({ width: 320, height: 240, background: 0x101820, fit: "cover", duration: 2, fps: 30, frameCount: 60 });
  });

  it("writes a sequence's steps in order, each pointing at its own animations", () => {
    const rule = byId("scene.outer.rule");
    expect(rule.hasSequence).toBe(true);
    const steps = layout.steps.slice(rule.stepFirst, rule.stepFirst + rule.stepCount);
    expect(steps.map((s) => [s.parallel, s.count])).toEqual([[false, 1], [true, 2], [false, 1]]);
    const props = steps.map((s) => layout.animations.slice(s.first, s.first + s.count).map((a) => a.property));
    expect(props).toEqual([["position"], ["rotation", "color"], ["scale"]]);
    const parallel = layout.animations.slice(steps[1].first, steps[1].first + 2);
    expect(parallel[0]).toMatchObject({ easing: "easeInOut", from: { kind: "number", x: 45 }, to: { kind: "number", x: 0 } });
    expect(parallel[1]).toMatchObject({ from: { kind: "color", color: 0x00ff00 }, to: { kind: "color", color: 0x38bdf8 } });
  });

  it("writes every animation field the runtime reads", () => {
    const dot = byId("scene.outer.inner.dot");
    const [color, scale] = layout.animations.slice(dot.animationFirst, dot.animationFirst + dot.animationCount);
    expect(color).toEqual({
      property: "color", easing: "easeIn", loop: false, yoyo: false, handoff: false,
      to: { kind: "color", x: 0, y: 0, color: 0xff00ff }, from: { kind: "none", x: 0, y: 0, color: 0 },
      duration: 0.7, delay: 0, bounce: 0.25,
    });
    expect(scale).toMatchObject({
      property: "scale", easing: "spring", bounce: 0.4, delay: 0.1, duration: 0.4,
      from: { kind: "number", x: 0.5 }, to: { kind: "number", x: 1.25 },
    });
    const outer = byId("scene.outer");
    expect(layout.animations[outer.animationFirst]).toMatchObject({ property: "rotation", loop: true, to: { kind: "number", x: -30 } });
    const tri = byId("scene.outer.inner.tri");
    expect(layout.animations[tri.animationFirst]).toMatchObject({ property: "alpha", yoyo: true, easing: "easeOut" });
    const card = byId("scene.card");
    expect(layout.animations[card.animationFirst]).toMatchObject({ from: { kind: "point", x: 0, y: 200 }, to: { kind: "point", x: 120, y: 200 } });
  });

  it("counts what it wrote", () => {
    expect(cHeaderCounts(layout)).toEqual({ objects: 7, animations: 10, steps: 3, tracks: 0, bakedFrames: 0 });
  });
});

describe("the C text", () => {
  it("writes text and ids as C string literals of their UTF-8 bytes", () => {
    const { ir, plan } = compileFixture(TIMELINE_SCENE);
    const text = cHeader(ir, plan, "timeline");
    // é is C3 A9, ☕ is E2 98 95, 𝄞 is F0 9D 84 9E; `"` and `\` escaped,
    // and `?` written `\?` so that `??=` is not a trigraph.
    expect(text).toContain(
      '.content = "Caf\\303\\251 \\342\\230\\225 \\360\\235\\204\\236 \\"q\\" \\?\\?= a\\\\b"',
    );
    expect(text).toContain('.id = "scene.outer.inner.dot"');
    expect(text).toContain('.name = "timeline"');
  });

  it("writes every double as an exact hex float", () => {
    const { ir, plan } = compileFixture(TIMELINE_SCENE);
    const text = cHeader(ir, plan, "timeline");
    expect(text).toContain(".radius = 0x1.08p+3,"); // 8.25
    expect(text).toContain(".width = 0x1.e4p+5, .height = 0x1.4p+4,"); // 60.5, 20
    expect(text).toContain(".alpha = 0x1.ccccccccccccdp-1,"); // 0.9
    // No decimal number is left in an initializer: every one is hex or an integer.
    const initializers = text.split("\n").filter((l) => /^\s+[.{]/.test(l));
    for (const line of initializers) expect(line).not.toMatch(/(?<![\w.])\d+\.\d/);
  });

  it("refuses a string C cannot hold: past 4095 bytes, with a lone surrogate, or with U+0000", () => {
    const { ir, plan } = compileFixture(TIMELINE_SCENE);
    const layout = layoutCScene(ir, plan);
    const withId = (id: string) => ({ ...layout, objects: [{ ...layout.objects[0], id }] });
    expect(() => renderCHeader(withId("a".repeat(4095)), "t")).not.toThrow();
    expect(() => renderCHeader(withId("a".repeat(4096)), "t")).toThrow(
      "[export] A C header cannot hold a 4096-byte string; C99 compilers need only accept 4095.",
    );
    expect(() => renderCHeader(withId("a\uD800b"), "t")).toThrow("it has a lone surrogate");
    expect(() => renderCHeader(withId("a\uDC00"), "t")).toThrow("it has a lone surrogate");
    expect(() => renderCHeader(withId("a\u0000b"), "t")).toThrow("C strings end at U+0000");
  });

  it("refuses an animated property it has no code for", () => {
    // The validator admits five properties, so compiled source never reaches
    // this; a layout built by hand can.
    const { ir, plan } = compileFixture(TIMELINE_SCENE);
    const layout = layoutCScene(ir, plan);
    const skewed = { ...layout, animations: [{ ...layout.animations[0], property: "skew" }] };
    expect(() => renderCHeader(skewed, "t")).toThrow("[export] A C header cannot hold an animation of 'skew'.");
  });

  it("refuses an identifier that is not one", () => {
    const { ir, plan } = compileFixture(TIMELINE_SCENE);
    expect(() => cHeader(ir, plan, "bar-chart")).toThrow("'bar-chart' is not a C identifier.");
  });

  it("writes the same bytes for the same scene", () => {
    const a = compileFixture(PHYSICS_SCENE);
    const b = compileFixture(PHYSICS_SCENE);
    expect(cHeader(a.ir, a.plan, "s", sampleInNode(a))).toBe(cHeader(b.ir, b.plan, "s", sampleInNode(b)));
  });

  it("options shape the header", () => {
    const plain = compileFixture(TIMELINE_SCENE);
    const set = compileFixture(TIMELINE_SCENE, { values: { accent: "#ff8800" } });
    const reduced = compileFixture(TIMELINE_SCENE, { motion: "reduced" });
    const dotColor = (f: typeof plain) => layoutCScene(f.ir, f.plan).objects.find((o) => o.id === "scene.outer.inner.dot")!.color;
    expect(dotColor(plain)).toBe(0x38bdf8);
    expect(dotColor(set)).toBe(0xff8800);
    expect(cHeader(set.ir, set.plan, "t")).toContain(".color = 0xff8800,");
    expect(cHeader(plain.ir, plain.plan, "t")).not.toContain("0xff8800");

    // Reduced motion: decorative travel is cut, every other decorative
    // animation holds, and the essential spring is kept.
    const easings = (f: typeof plain) => layoutCScene(f.ir, f.plan).animations.map((a) => `${a.property}:${a.easing}`);
    expect(easings(plain)).toContain("scale:spring");
    expect(easings(reduced)).toContain("scale:spring");
    expect(easings(reduced)).not.toEqual(easings(plain));
    expect(cHeader(reduced.ir, reduced.plan, "t")).toContain("MAREY_EASE_CUT");
    expect(cHeader(plain.ir, plain.plan, "t")).not.toContain("MAREY_EASE_CUT");

    // And for a scene with tracks, the set value reaches the evaluated child.
    const physics = compileFixture(PHYSICS_SCENE, { values: { accent: "#ff8800" } });
    const knob = layoutCScene(physics.ir, physics.plan, sampleInNode(physics)).objects.find((o) => o.id === "scene.crate.inside.knob")!;
    expect(knob.color).toBe(0xff8800);
  });
});
