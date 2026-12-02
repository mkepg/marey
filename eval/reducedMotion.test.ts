/**
 * The reduced-motion variant of every tracked scene, sampled tick by tick
 * (Phase 10C spec §7.3).
 *
 * The scenes are every file `git ls-files '*.marey'` lists that compiles and
 * holds at least one decorative `position`, `rotation` or `scale` animation
 * (the animations `reduceMotion` changes). Each is compiled twice, with no
 * options and with `motion: "reduced"`, and both are run through the real
 * `SceneRuntime`, one tick at a time, painted at the exact tick as the export
 * sampler paints. The full variant is the reference for the reduced one:
 *
 * 1. **No travel.** While a decorative travel animation runs in the reduced
 *    variant (from the tick it is scheduled up to the tick before it
 *    completes), its property only ever reads its start value or its end
 *    value. Both are the ends of the full variant's path for the same
 *    animation: the value its runner started from, and the value at progress
 *    1. A `loop` or `yoyo` animation may read only its start. The completion
 *    tick itself is not sampled: the runtime snaps every easing to progress 1
 *    there, and the same tick's paint can already show what takes the
 *    property over (the next step's physics, or a body the animation
 *    released), which is not the animation's value.
 * 2. **Fades and colours unchanged.** Every object's alpha and colour equal
 *    the full variant's on every tick.
 * 3. **Same timeline.** Every animation runner, matched by object, property
 *    and order, is scheduled and completes on the same tick in both variants.
 *
 * The trace runs at least 4 s, or the scene's own `duration` if longer, and on
 * until every non-looping runner has completed and every sequence has ended
 * (capped at 30 s, for a sequence held forever behind an endless physics step).
 *
 * The reduced variant's frame hash, the hash `sceneFrameHashes.test.ts` takes
 * (4 s at 30 fps), is printed per scene; the full variant's is printed beside
 * it and, for a scene without text, must equal that table's baseline, which
 * shows this harness drives the runtime as the table does.
 *
 * A `text` needs a canvas to measure, which Node has not, so each `text` is
 * built as a rectangle of the width `measureText` gives and its font size's
 * height. The sampled values (position, rotation, scale, alpha, colour) do
 * not depend on a shape's size unless it takes part in physics, where the
 * size is its collider; such scenes are named in the output, and both
 * variants run with the same stand-in either way.
 *
 * A second test measures what the fitted Lottie encoder makes of a cut. It
 * samples frames, so a cut on the first tick and a one-frame move give it the
 * same two samples, and it writes an ordinary keyframe pair between them. A
 * player that draws between frame times shows the ramp. The test prints the
 * size of that ramp against the runtime at every tick of the first frames,
 * and asserts only what holds: at frame times the Lottie position is the
 * runtime's, and the reduced variant reached it (only start or end values).
 *
 * A third measures the one case where the reduced variant still hands a body
 * a velocity: a hand-off from an animation one tick long.
 *
 * Run: npx vitest run --config eval/vitest.config.ts eval/reducedMotion.test.ts --disable-console-intercept
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Container } from "pixi.js";
import { compileSource } from "../src/compiler/compileSource";
import { buildNode } from "../src/compiler/renderer/builder";
import { createWorldForScene } from "../src/compiler/renderer/physicsWorld";
import { SceneRuntime, type RunningAnim } from "../src/compiler/renderer/sceneRuntime";
import { sampleFrames, snapshotFor, type ObjectSnapshot } from "../src/compiler/renderer/frameSampler";
import { hashFrames } from "../src/compiler/export/frameHash";
import { planExport } from "../src/compiler/export/exportContract";
import { measureText } from "../src/compiler/textMetrics";
import { encodeLottie } from "../src/compiler/export/lottieEncode";
import { evaluateProperty } from "../src/compiler/export/lottieEvaluate";
import { LOTTIE_FIT_TOLERANCE } from "../src/compiler/export/lottieFit";
import { hexToRgb01, planLottie } from "../src/compiler/export/lottieGeometry";
import type {
  IRAnimation,
  IRObjectNode,
  IRPoint,
  IRSceneNode,
  IRSequenceStep,
} from "../src/compiler/sceneIR";

const TRAVEL = new Set(["position", "rotation", "scale"]);
const MIN_TICKS = 480;
const CAP_TICKS = 3600;

// ---------------------------------------------------------------- IR

function stepAnimations(step: IRSequenceStep): IRAnimation[] {
  if ("type" in step && step.type === "parallel") {
    return step.steps.filter((s): s is IRAnimation => "property" in s);
  }
  return "property" in step ? [step as IRAnimation] : [];
}

function animationsOf(node: IRObjectNode): IRAnimation[] {
  const own = [...node.props.animations];
  for (const seq of node.props.sequences) for (const step of seq.steps) own.push(...stepAnimations(step));
  return [...own, ...node.children.flatMap(animationsOf)];
}

function hasPhysics(node: IRObjectNode): boolean {
  if (node.props.physics) return true;
  if (node.props.sequences.some((s) => s.steps.some((st) => ("type" in st && st.type === "parallel" ? st.steps.some((x) => !("property" in x)) : !("property" in st))))) return true;
  return node.children.some(hasPhysics);
}

function hasText(node: IRObjectNode): boolean {
  return node.props.kind === "text" || node.children.some(hasText);
}

/** The scene with every `text` replaced by a rectangle the size of its measured line. */
function withoutText(ir: IRSceneNode): IRSceneNode {
  const swap = (node: IRObjectNode): IRObjectNode => {
    if (node.props.kind === "text") {
      const { content, fontSize, kind: _kind, ...rest } = node.props;
      const measured = measureText(content, fontSize);
      const width = "width" in measured && measured.width > 0 ? measured.width : fontSize;
      return { ...node, props: { ...rest, kind: "rectangle", width, height: fontSize }, children: [] };
    }
    return { ...node, children: node.children.map(swap) };
  };
  return { ...ir, children: ir.children.map(swap) };
}

// ---------------------------------------------------------------- runtime

type Value = number | IRPoint;

interface Runner {
  readonly key: string;
  readonly ra: RunningAnim;
  readonly spawn: number;
  end: number | null;
  /** The runner's property as painted on each tick of its life. */
  readonly samples: Array<{ tick: number; value: Value }>;
}

interface Internals {
  runningAnims: RunningAnim[];
  sequenceRunners: Array<{ state: string }>;
}

function build(ir: IRSceneNode) {
  const root = new Container();
  for (const node of ir.children) root.addChild(buildNode(node));
  const runtime = new SceneRuntime(createWorldForScene(ir), root);
  return { root, runtime, internals: runtime as unknown as Internals };
}

function read(ra: RunningAnim): Value {
  const c = ra.container;
  const layout = c.__mareyLayout!;
  if (ra.anim.property === "position") return { x: layout.currentPos.x, y: layout.currentPos.y };
  if (ra.anim.property === "scale") return { x: layout.currentScale.x, y: layout.currentScale.y };
  return c.rotation;
}

const same = (a: Value, b: Value): boolean =>
  typeof a === "number" ? a === b : typeof b !== "number" && a.x === b.x && a.y === b.y;

const show = (v: Value): string => (typeof v === "number" ? String(v) : `(${v.x}, ${v.y})`);

/**
 * Run a scene tick by tick for `ticks` ticks (or, with `ticks` null, until
 * every non-looping runner has completed and every sequence has ended, at
 * least `minTicks`), recording every runner and every object's snapshot.
 */
function trace(ir: IRSceneNode, ticks: number | null, minTicks: number) {
  const { root, runtime, internals } = build(ir);
  const runners: Runner[] = [];
  const seen = new Map<RunningAnim, Runner>();
  const ordinal = new Map<string, number>();
  const frames: ObjectSnapshot[][] = [];

  const discover = (tick: number) => {
    for (const ra of internals.runningAnims) {
      if (seen.has(ra)) continue;
      const base = `${ra.container.__mareyId}|${ra.anim.property}`;
      const n = ordinal.get(base) ?? 0;
      ordinal.set(base, n + 1);
      const r: Runner = { key: `${base}|${n}`, ra, spawn: tick, end: null, samples: [] };
      seen.set(ra, r);
      runners.push(r);
    }
  };
  const sample = (tick: number) => {
    for (const r of runners) {
      if (!TRAVEL.has(r.ra.anim.property)) continue;
      if (r.end !== null && r.end <= tick) continue;
      r.samples.push({ tick, value: read(r.ra) });
    }
    frames.push(snapshotFor(root));
  };
  const settled = () =>
    runners.every((r) => r.end !== null || r.ra.anim.loop) &&
    internals.sequenceRunners.every((s) => s.state === "DONE");

  discover(0);
  sample(0);
  let tick = 0;
  while (ticks !== null ? tick < ticks : tick < minTicks || (!settled() && tick < CAP_TICKS)) {
    tick++;
    runtime.advanceOneTick();
    for (const r of runners) if (r.ra.completedThisTick && r.end === null) r.end = tick;
    discover(tick);
    runtime.paintExactTick();
    sample(tick);
  }
  return { runners, frames, ticks: tick };
}

/** The frame hash `sceneFrameHashes.test.ts` takes: 4 s at 30 fps. */
function frameHash(ir: IRSceneNode): string {
  const { root, runtime } = build(ir);
  const planned = planExport(ir, { fps: 30, durationSeconds: 4 });
  if (!planned.ok) throw new Error(planned.diagnostics.map((d) => d.message).join("; "));
  return hashFrames(sampleFrames(runtime, root, planned.plan));
}

// ---------------------------------------------------------------- the check

interface SceneResult {
  readonly path: string;
  readonly text: boolean;
  readonly physics: boolean;
  readonly ticks: number;
  readonly runners: number;
  readonly travelRunners: number;
  readonly travelSamples: number;
  readonly startDiffers: number;
  readonly fullHash: string;
  readonly reducedHash: string;
  readonly problems: string[];
}

function checkScene(path: string, source: string): SceneResult | null {
  const full = compileSource(source);
  if (!full.ir) return null;
  const decorativeTravel = full.ir.children
    .flatMap(animationsOf)
    .filter((a) => a.motion === "decorative" && TRAVEL.has(a.property));
  if (decorativeTravel.length === 0) return null;
  const reduced = compileSource(source, { motion: "reduced" });
  if (!reduced.ir) throw new Error(`${path}: the reduced variant did not compile`);

  const text = full.ir.children.some(hasText);
  const physics = full.ir.children.some(hasPhysics);
  const fullIr = text ? withoutText(full.ir) : full.ir;
  const reducedIr = text ? withoutText(reduced.ir) : reduced.ir;

  const a = trace(fullIr, null, Math.max(MIN_TICKS, Math.round((full.ir.duration ?? 0) * 120)));
  const b = trace(reducedIr, a.ticks, 0);
  const problems: string[] = [];
  const note = (line: string) => {
    if (problems.length < 8) problems.push(line);
  };

  // 3. Same timeline.
  const byKey = new Map(a.runners.map((r) => [r.key, r]));
  const fullKeys = a.runners.map((r) => r.key).sort();
  const reducedKeys = b.runners.map((r) => r.key).sort();
  if (fullKeys.join() !== reducedKeys.join()) note(`runners differ: full ${fullKeys.length}, reduced ${reducedKeys.length}`);
  for (const r of b.runners) {
    const f = byKey.get(r.key);
    if (!f) continue;
    if (f.spawn !== r.spawn) note(`${r.key}: scheduled at tick ${r.spawn}, full motion ${f.spawn}`);
    if (f.end !== r.end) note(`${r.key}: completes at tick ${r.end}, full motion ${f.end}`);
  }

  // 1. No travel.
  let travelRunners = 0;
  let travelSamples = 0;
  let startDiffers = 0;
  for (const r of b.runners) {
    if (r.ra.anim.motion !== "decorative" || !TRAVEL.has(r.ra.anim.property)) continue;
    const f = byKey.get(r.key);
    if (!f) continue;
    travelRunners++;
    const anim = f.ra.anim;
    // The path's two ends, as the full variant's runner has them: its start
    // value, and its value at progress 1 (the runtime's `a + (b - a) * p`).
    // When physics earlier in a sequence left the object somewhere else in
    // the reduced variant, its own runner's ends are used instead.
    const ends = (ra: RunningAnim): [Value, Value] => {
      const s = ra.startVal as Value;
      const t = ra.targetVal as Value;
      return typeof s === "number"
        ? [s, s + ((t as number) - s) * 1]
        : [s, { x: s.x + ((t as IRPoint).x - s.x) * 1, y: s.y + ((t as IRPoint).y - s.y) * 1 }];
    };
    const startsTheSame = same(r.ra.startVal as Value, f.ra.startVal as Value);
    if (!startsTheSame) startDiffers++;
    const [start, end] = ends(startsTheSame ? f.ra : r.ra);
    const allowed: Value[] = anim.loop || anim.yoyo ? [start] : [start, end];
    for (const s of r.samples) {
      travelSamples++;
      if (!allowed.some((v) => same(v, s.value))) {
        note(`${r.key} (${anim.easing} in full motion): tick ${s.tick} reads ${show(s.value)}, allowed ${allowed.map(show).join(" or ")}`);
        break;
      }
    }
  }

  // 2. Fades and colours unchanged.
  for (let t = 0; t < a.frames.length; t++) {
    const fa = a.frames[t];
    const fb = b.frames[t];
    for (let i = 0; i < fa.length; i++) {
      if (fa[i].id !== fb[i].id || fa[i].alpha !== fb[i].alpha || fa[i].color !== fb[i].color) {
        note(`${fa[i].id} at tick ${t}: alpha ${fb[i].alpha} colour ${fb[i].color}, full motion alpha ${fa[i].alpha} colour ${fa[i].color}`);
        t = a.frames.length;
        break;
      }
    }
  }

  return {
    path,
    text,
    physics,
    ticks: a.ticks,
    runners: a.runners.length,
    travelRunners,
    travelSamples,
    startDiffers,
    fullHash: frameHash(fullIr),
    reducedHash: frameHash(reducedIr),
    problems,
  };
}

/** `sceneFrameHashes.test.ts`'s baseline, read from its source, for the scenes it hashes. */
function baseline(): Map<string, string> {
  const table = readFileSync("src/compiler/renderer/sceneFrameHashes.test.ts", "utf8");
  const out = new Map<string, string>();
  for (const m of table.matchAll(/"((?:\.\.\/)+)([^"]+\.marey)": "([0-9a-f]{8}|text|error)"/g)) {
    const depth = m[1].length / 3;
    const path = depth === 3 ? m[2] : `src/${m[2]}`;
    out.set(path, m[3]);
  }
  return out;
}

describe("the reduced-motion variant of every tracked scene", () => {
  it("never travels, keeps every fade and colour, and keeps every animation's ticks", () => {
    const files = execFileSync("git", ["ls-files", "*.marey"], { encoding: "utf8" }).trim().split("\n");
    const table = baseline();
    const results: SceneResult[] = [];
    let compiled = 0;
    for (const path of files) {
      const source = readFileSync(path, "utf8");
      if (compileSource(source).ir) compiled++;
      const r = checkScene(path, source);
      if (r) results.push(r);
    }

    const lines = results.map((r) => {
      const flags = [r.text ? "text" : "", r.physics ? "physics" : ""].filter(Boolean).join("+") || "-";
      return `${r.reducedHash}  ${r.fullHash}  ${flags.padEnd(12)} ${String(r.ticks).padStart(4)} ticks  ` +
        `${String(r.travelRunners).padStart(3)}/${String(r.runners).padStart(3)} runners  ` +
        `${String(r.travelSamples).padStart(6)} samples  ${r.startDiffers ? `${r.startDiffers} start(s) after physics  ` : ""}${r.path}`;
    });
    console.log(
      `reduced-motion check: ${files.length} tracked scenes, ${compiled} compile, ${results.length} with a decorative position, rotation or scale animation\n` +
        `reduced   full      kind         trace       travel/all   samples   scene\n` +
        lines.join("\n"),
    );

    // The harness drives the runtime as the baseline table does.
    const tableMismatch = results
      .filter((r) => !r.text)
      .filter((r) => table.get(r.path) !== r.fullHash)
      .map((r) => `${r.path}: full ${r.fullHash}, table ${table.get(r.path)}`);
    expect(tableMismatch).toEqual([]);

    const failed = results.filter((r) => r.problems.length > 0).map((r) => `${r.path}\n  ${r.problems.join("\n  ")}`);
    expect(failed).toEqual([]);
    expect(results.length).toBeGreaterThan(0);
  }, 600_000);
});

describe("the fitted Lottie of a reduced variant at a cut", () => {
  it("is exact at frame times, and its ramp between frames is measured", () => {
    // The export matrix's reduced fixture: a decorative 0.5 s slide from
    // x = 30 to x = 170, which the reduced variant cuts on its first tick.
    const out = compileSource(readFileSync("tools/cli-check/scenes/reduced-variant.marey", "utf8"), { motion: "reduced" });
    const ir = out.ir!;
    const geo = planLottie(ir);
    const exp = planExport(ir, { fps: 30 });
    if (!geo.ok || !exp.ok) throw new Error("the fixture did not plan");
    const sampled = build(ir);
    const frames = sampleFrames(sampled.runtime, sampled.root, exp.plan);
    const doc = encodeLottie(geo.layers, frames, exp.plan, {
      width: ir.width, height: ir.height, background: hexToRgb01(ir.background), name: "reduced-variant",
    });
    const index = geo.layers.findIndex((l) => l.id === "scene.ball");
    const layer = (doc.layers as ReadonlyArray<{ ind: number; ks: { p: unknown } }>).find((l) => l.ind === index + 1)!;

    // The runtime's x at every tick, painted as the sampler paints.
    const live = build(ir);
    const ball = live.root.children[0] as Container;
    const xs = [ball.__mareyLayout!.currentPos.x];
    const ticksPerFrame = 120 / 30;
    for (let t = 1; t <= frames.length * ticksPerFrame; t++) {
      live.runtime.advanceOneTick();
      live.runtime.paintExactTick();
      xs.push(ball.__mareyLayout!.currentPos.x);
    }

    const rows: string[] = [];
    let worstLive = 0;
    let worstIntermediate = 0;
    for (let t = 0; t < xs.length - ticksPerFrame; t++) {
      const frame = t / ticksPerFrame;
      const lottieX = evaluateProperty(layer.ks.p, frame)[0];
      const vsLive = Math.abs(lottieX - xs[t]);
      const intermediate = Math.min(Math.abs(lottieX - 30), Math.abs(lottieX - 170));
      worstLive = Math.max(worstLive, vsLive);
      worstIntermediate = Math.max(worstIntermediate, intermediate);
      if (t <= 2 * ticksPerFrame) rows.push(`frame ${frame.toFixed(2)} (tick ${t}): runtime x ${xs[t]}, Lottie x ${lottieX.toFixed(3)}, |difference| ${vsLive.toFixed(3)}, from the nearer end ${intermediate.toFixed(3)}`);
      if (t % ticksPerFrame === 0) {
        expect(Math.abs(lottieX - xs[t]), `frame ${frame}`).toBeLessThanOrEqual(LOTTIE_FIT_TOLERANCE.position);
        expect([30, 170], `runtime x at frame ${frame}`).toContain(xs[t]);
      }
    }
    console.log(
      `reduced Lottie at a cut (lottieEvaluate, lottie-web's interpolation), x keyframes ${JSON.stringify(layer.ks.p)}\n` +
        rows.join("\n") +
        `\nworst over every tick of ${frames.length} frames: ${worstLive.toFixed(3)} px from the runtime, ${worstIntermediate.toFixed(3)} px from the nearer of 30 and 170`,
    );
  });
});

describe("a hand-off from a one-tick animation in the reduced variant", () => {
  // A hand-off passes on the velocity of the animation's last tick. Under
  // `cut` that tick does not move once the animation is two or more ticks
  // long, so the body starts at rest. A one-tick animation is already a cut
  // in full motion, its one tick is the whole move, and the reduced variant
  // hands off the same velocity: travel times 120 per second. This measures
  // it, and fails if that changes, so the record can be corrected.
  const scene = (ticks: number) => `scene {
  size: (400, 300)
  circle c {
    position: (100, 100)
    radius: 10
    sequence {
      animate { property: position, to: (200, 100), duration: ${ticks} / 120, easing: easeOut, handoff: true }
      physics { gravity: (0, 0), duration: 1 }
    }
  }
}`;
  const handOff = (ticks: number, motion: "full" | "reduced") => {
    const ir = compileSource(scene(ticks), { motion }).ir!;
    const root = new Container();
    for (const node of ir.children) root.addChild(buildNode(node));
    const world = createWorldForScene(ir);
    const calls: Array<{ tick: number; vx: number; vy: number }> = [];
    let tick = 0;
    const setVelocity = world.setVelocity.bind(world);
    world.setVelocity = (id, vx, vy) => {
      calls.push({ tick, vx, vy });
      setVelocity(id, vx, vy);
    };
    const runtime = new SceneRuntime(world, root);
    for (tick = 1; tick <= 120; tick++) {
      runtime.advanceOneTick();
      runtime.paintExactTick();
    }
    return calls;
  };

  it("keeps full motion's velocity at one tick, and is at rest from two", () => {
    const rows: string[] = [];
    for (const ticks of [1, 2, 60]) {
      const full = handOff(ticks, "full");
      const reduced = handOff(ticks, "reduced");
      rows.push(`${ticks} tick(s), 100 px: full ${JSON.stringify(full)}, reduced ${JSON.stringify(reduced)}`);
      expect(reduced).toHaveLength(1);
      expect(reduced[0].tick).toBe(full[0].tick);
      if (ticks === 1) expect(reduced).toEqual(full);
      else expect(reduced[0]).toMatchObject({ vx: 0, vy: 0 });
    }
    console.log(`hand-off velocity (px/s):\n${rows.join("\n")}`);
    expect(handOff(1, "reduced")[0].vx).toBe(12000);
  });
});
