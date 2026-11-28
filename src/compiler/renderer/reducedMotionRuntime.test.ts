import { describe, it, expect } from "vitest";
import { Container } from "pixi.js";
import { buildNode } from "./builder";
import { createWorldForScene } from "./physicsWorld";
import { SceneRuntime } from "./sceneRuntime";
import { compileSource, type CompileOptions } from "../compileSource";

type Motion = NonNullable<CompileOptions["motion"]>;

/**
 * Compile a scene in one motion mode and build its runtime the way the
 * sampler's callers do. Every `setVelocity` the runtime makes is recorded
 * with the tick it was made on, so a hand-off can be read back.
 */
function build(source: string, motion: Motion) {
  const out = compileSource(source, { motion });
  if (!out.ir) {
    throw new Error(`scene did not compile:\n${out.errors.map((e) => e.message).join("\n")}`);
  }
  const root = new Container();
  for (const node of out.ir.children) root.addChild(buildNode(node));
  const world = createWorldForScene(out.ir);
  const state = { tick: 0 };
  const velocities: { tick: number; vx: number; vy: number }[] = [];
  const setVelocity = world.setVelocity.bind(world);
  world.setVelocity = (id, vx, vy) => {
    velocities.push({ tick: state.tick, vx, vy });
    setVelocity(id, vx, vy);
  };
  const runtime = new SceneRuntime(world, root);
  return { world, runtime, state, velocities, obj: root.children[0] as Container };
}

const bodyOf = (c: Container) => (c as Container & { __body?: string }).__body!;

interface Sample {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly rotation: number;
  readonly alpha: number;
}

/** The object's painted state at ticks 0..`ticks`; index 0 is read before any tick or paint. */
function trace(source: string, motion: Motion, ticks: number) {
  const b = build(source, motion);
  const read = (): Sample => {
    const layout = b.obj.__mareyLayout!;
    return {
      x: layout.currentPos.x,
      y: layout.currentPos.y,
      scale: layout.currentScale.x,
      rotation: b.obj.rotation,
      alpha: b.obj.alpha,
    };
  };
  const samples = [read()];
  for (let tick = 1; tick <= ticks; tick++) {
    b.state.tick = tick;
    b.runtime.advanceOneTick();
    b.runtime.paintExactTick();
    samples.push(read());
  }
  return { ...b, samples };
}

/** The first tick from which `pick` holds its final value for the rest of the trace. */
function settledAt(samples: readonly Sample[], pick: (s: Sample) => number): number {
  const last = pick(samples[samples.length - 1]);
  let i = samples.length - 1;
  while (i > 0 && pick(samples[i - 1]) === last) i--;
  return i;
}

describe("reduced motion at runtime: a hand-off (Review Focus 2)", () => {
  // 0.5 s is 60 ticks. The sequence's first step starts at the end of tick 1,
  // runs ticks 2..61 and hands off to the physics step on its last tick.
  const HANDOFF = `scene {
  size: (400, 300)
  circle c {
    position: (100, 100)
    radius: 10
    sequence {
      animate { property: position, to: (300, 100), duration: 0.5, easing: easeOut, handoff: true }
      physics { gravity: (0, 0), duration: 1 }
    }
  }
}`;

  it("hands off at the same tick as in full motion, with zero velocity", () => {
    const full = trace(HANDOFF, "full", 120);
    const reduced = trace(HANDOFF, "reduced", 120);
    expect(full.velocities).toHaveLength(1);
    expect(reduced.velocities).toHaveLength(1);
    expect(reduced.velocities[0].tick).toBe(full.velocities[0].tick);
    // Full motion hands over momentum; the reduced variant's last ticks do
    // not move, so the same computation hands over none.
    expect(full.velocities[0].vx).toBeGreaterThan(100);
    expect(reduced.velocities[0]).toEqual({ tick: full.velocities[0].tick, vx: 0, vy: 0 });
  });

  it("starts the body at rest at to, and the drawing never takes an intermediate position", () => {
    const reduced = trace(HANDOFF, "reduced", 120);
    const handoffTick = reduced.velocities[0].tick;
    for (const [tick, s] of reduced.samples.entries()) {
      expect([100, 300], `x at tick ${tick}`).toContain(s.x);
      expect(s.y, `y at tick ${tick}`).toBe(100);
    }
    // At rest at `to` from the hand-off on: no gravity and no velocity.
    for (let tick = handoffTick; tick <= 120; tick++) {
      expect(reduced.samples[tick].x, `x at tick ${tick}`).toBe(300);
    }
    const id = bodyOf(reduced.obj);
    expect(reduced.world.readState(id, 1)).toMatchObject({ x: 300, y: 100 });
    // Full motion does pass through intermediate positions, and keeps going.
    const full = trace(HANDOFF, "full", 120);
    expect(full.samples[30].x).toBeGreaterThan(100);
    expect(full.samples[30].x).toBeLessThan(300);
    expect(full.samples[120].x).toBeGreaterThan(300);
  });

  it("a non-looping yoyo hand-off holds its start and hands off at rest at the same tick", () => {
    const YOYO = `scene {
  size: (400, 300)
  circle c {
    position: (100, 100)
    radius: 10
    animate { property: position, to: (300, 100), duration: 0.5, easing: easeIn, yoyo: true, handoff: true }
    physics { gravity: (0, 0), duration: indefinitely }
  }
}`;
    const full = trace(YOYO, "full", 180);
    const reduced = trace(YOYO, "reduced", 180);
    expect(full.velocities).toHaveLength(1);
    expect(full.velocities[0].vx).toBeLessThan(-100);
    expect(reduced.velocities).toEqual([{ tick: full.velocities[0].tick, vx: 0, vy: 0 }]);
    for (const [tick, s] of reduced.samples.entries()) expect(s.x, `x at tick ${tick}`).toBe(100);
  });
});

describe("reduced motion at runtime: a delayed scale step with from (Review Focus 3)", () => {
  // Step 1 (alpha) runs ticks 2..31 and is done at the end of tick 31, where
  // step 2 is scheduled and writes its from. Its delay is 30 ticks, then it
  // runs 60; step 3 (alpha again) follows it.
  const SEQ = `scene {
  size: (400, 300)
  circle c {
    position: (100, 100)
    radius: 10
    sequence {
      animate { property: alpha, to: 0.5, duration: 0.25, easing: linear }
      animate { property: scale, from: 0.5, to: 2, duration: 0.5, delay: 0.25, easing: easeInOut }
      animate { property: alpha, to: 1, duration: 0.5, easing: linear }
    }
  }
}`;
  const TICKS = 240;

  it("holds from through the delay, shows to from its first tick, and holds it to the end", () => {
    const { samples } = trace(SEQ, "reduced", TICKS);
    const scheduled = samples.findIndex((s) => s.scale === 0.5);
    expect(scheduled).toBe(31);
    // Before step 2 is scheduled, the declared scale.
    for (let tick = 0; tick < scheduled; tick++) expect(samples[tick].scale, `tick ${tick}`).toBe(1);
    // Through the 30-tick delay and the step's own tick 0: from.
    for (let tick = scheduled; tick <= scheduled + 30; tick++) expect(samples[tick].scale, `tick ${tick}`).toBe(0.5);
    // From its first tick on: to, and nothing in between ever.
    for (let tick = scheduled + 31; tick <= TICKS; tick++) expect(samples[tick].scale, `tick ${tick}`).toBe(2);
  });

  it("starts the next step at the same tick as in full motion, and every alpha sample matches", () => {
    const full = trace(SEQ, "full", TICKS);
    const reduced = trace(SEQ, "reduced", TICKS);
    // Step 3's first tick: alpha leaves step 1's 0.5.
    const step3 = (samples: readonly Sample[]) => samples.findIndex((s, i) => i > 40 && s.alpha > 0.5);
    expect(step3(full.samples)).toBe(step3(reduced.samples));
    expect(reduced.samples.map((s) => s.alpha)).toEqual(full.samples.map((s) => s.alpha));
    // End ticks: scale reaches to, and alpha its last value, on the same tick.
    expect(settledAt(reduced.samples, (s) => s.alpha)).toBe(settledAt(full.samples, (s) => s.alpha));
    expect(full.samples[TICKS].scale).toBe(2);
    // Full motion passes through intermediate scales; the reduced variant does not.
    expect(full.samples.some((s) => s.scale > 0.5 && s.scale < 2)).toBe(true);
  });
});

describe("reduced motion at runtime: loop and yoyo hold", () => {
  it("a looping yoyo rotation never moves, while its alpha twin fades exactly as in full motion", () => {
    const SOURCE = `scene {
  size: (400, 300)
  circle c {
    position: (100, 100)
    radius: 10
    animate { property: rotation, to: 90, duration: 0.5, loop: true, yoyo: true }
    animate { property: alpha, to: 0.2, duration: 0.5, loop: true, yoyo: true }
  }
}`;
    const full = trace(SOURCE, "full", 300);
    const reduced = trace(SOURCE, "reduced", 300);
    for (const [tick, s] of reduced.samples.entries()) expect(s.rotation, `tick ${tick}`).toBe(0);
    expect(full.samples.some((s) => s.rotation !== 0)).toBe(true);
    expect(reduced.samples.map((s) => s.alpha)).toEqual(full.samples.map((s) => s.alpha));
  });

  it("an essential animation moves exactly as in full motion", () => {
    const SOURCE = `scene {
  size: (400, 300)
  circle c {
    position: (100, 100)
    radius: 10
    animate { property: position, to: (300, 100), duration: 0.5, easing: easeOut, motion: essential }
  }
}`;
    expect(trace(SOURCE, "reduced", 80).samples).toEqual(trace(SOURCE, "full", 80).samples);
  });
});

describe("reduced motion at runtime: a parallel step mixing a cut and a fade", () => {
  // The longer child decides when the parallel ends, so both orders are
  // checked: the cut child shorter than the fade, and the cut child longer.
  const parallelScene = (positionDuration: number, alphaDuration: number) => `scene {
  size: (400, 300)
  circle c {
    position: (100, 100)
    radius: 10
    sequence {
      parallel {
        animate { property: position, to: (300, 100), duration: ${positionDuration}, easing: easeInOut }
        animate { property: alpha, to: 0.25, duration: ${alphaDuration}, easing: linear }
      }
      animate { property: alpha, to: 1, duration: 0.5, easing: linear }
    }
  }
}`;

  it.each([
    ["the fade outlasts the cut", 0.25, 1],
    ["the cut outlasts the fade", 1, 0.25],
  ])("ends on the same tick in both modes when %s", (_name, positionDuration, alphaDuration) => {
    const source = parallelScene(positionDuration, alphaDuration);
    const full = trace(source, "full", 240);
    const reduced = trace(source, "reduced", 240);
    // The step after the parallel starts on the tick the parallel ends, so
    // every alpha sample, before and after it, is the same in both modes.
    expect(reduced.samples.map((s) => s.alpha)).toEqual(full.samples.map((s) => s.alpha));
    expect(settledAt(reduced.samples, (s) => s.alpha)).toBe(settledAt(full.samples, (s) => s.alpha));
    // Position cuts to `to` and never takes an intermediate value; full
    // motion does, so the comparison above is between two different paths.
    for (const [tick, s] of reduced.samples.entries()) expect([100, 300], `x at tick ${tick}`).toContain(s.x);
    expect(reduced.samples[240].x).toBe(300);
    expect(full.samples.some((s) => s.x > 100 && s.x < 300)).toBe(true);
  });
});
