/**
 * Scenes for the C header's tests (`cHeader.test.ts` and
 * `tools/c-check/cheader.test.ts`). Kept as strings rather than `.marey`
 * files, so they stay out of the first-party corpus that
 * `sceneFrameHashes.test.ts` and `marey check` cover.
 */
import { Container } from "pixi.js";
import { compileSource, type MotionMode } from "../compileSource";
import { buildNode } from "../renderer/builder";
import { createWorldForScene } from "../renderer/physicsWorld";
import { SceneRuntime } from "../renderer/sceneRuntime";
import { sampleFrames, type FrameSnapshot } from "../renderer/frameSampler";
import type { IRSceneNode } from "../sceneIR";
import { planExport, type SamplerPlan } from "./exportContract";

export interface CompiledFixture {
  readonly ir: IRSceneNode;
  readonly plan: SamplerPlan;
}

/** Compiles and plans `source` as `marey export` would, or throws. */
export function compileFixture(
  source: string,
  options: { values?: Record<string, string>; motion?: MotionMode; fps?: number } = {},
): CompiledFixture {
  const outcome = compileSource(source, { values: options.values, motion: options.motion });
  if (!outcome.ok || !outcome.ir) throw new Error(outcome.errors.map((e) => e.message).join(" | "));
  const planned = planExport(outcome.ir, { fps: options.fps ?? 30 });
  if (!planned.ok) throw new Error(planned.diagnostics.map((d) => d.message).join(" | "));
  return { ir: outcome.ir, plan: planned.plan };
}

/**
 * The frames the reference runtime samples for a scene, in Node, the way
 * `withRasterExport` drives it in the export page. A scene with text cannot
 * be built here (a `Text` needs a canvas).
 */
export function sampleInNode({ ir, plan }: CompiledFixture): FrameSnapshot[] {
  const root = new Container();
  for (const node of ir.children) root.addChild(buildNode(node));
  const runtime = new SceneRuntime(createWorldForScene(ir), root);
  try {
    return sampleFrames(runtime, root, plan);
  } finally {
    runtime.destroy();
  }
}

/**
 * No physics, and text: every shape kind, nested groups, every source
 * easing, colour animation, `from`, `delay`, `loop`, `yoyo`, a sequence with
 * a parallel step, and non-ASCII text that also holds `"`, `\` and `??=`.
 * `accent` is settable (`--set`), and one animation is `motion: essential`,
 * so the reduced variant keeps it and cuts the rest.
 */
export const TIMELINE_SCENE = `let accent = #38bdf8
let label = "Café ☕ 𝄞 \\"q\\" ??= a\\\\b"

scene {
  size: (320, 240)
  background: #101820
  fit: cover
  duration: 2

  group outer {
    position: (100, 80)
    rotation: 10
    scale: (1.5, 0.75)
    alpha: 0.9
    layer: 2
    animate { property: rotation, to: -30, duration: 1, easing: easeInOut, loop: true }
    group inner {
      position: (10, -5)
      circle dot {
        position: (0, 0), radius: 8.25, color: accent, origin: (0.25, 0.75)
        animate { property: color, to: #ff00ff, duration: 0.7, easing: easeIn }
        animate { property: scale, from: 0.5, to: 1.25, duration: 0.4, delay: 0.1, easing: spring, bounce: 0.4, motion: essential }
      }
      polygon tri {
        points: [(0, -10), (9.5, 7), (-9.5, 7)], color: #fbbf24
        animate { property: alpha, to: 0.2, duration: 0.3, easing: easeOut, yoyo: true }
      }
    }
    line rule {
      position: (0, 30), points: [(0, 0), (40, 0), (40, 20)], thickness: 3, color: #ffffff
      sequence {
        animate { property: position, to: (20, 40), duration: 0.25, easing: linear }
        parallel {
          animate { property: rotation, from: 45, to: 0, duration: 0.5, easing: easeInOut }
          animate { property: color, from: #00ff00, to: accent, duration: 0.5 }
        }
        animate { property: scale, to: (2, 0.5), duration: 0.25, easing: spring }
      }
    }
  }

  rectangle card {
    position: (40, 200), size: (60.5, 20), color: #223344, rotation: -12.5, layer: 1
    animate { property: position, from: (0, 200), to: (120, 200), duration: 0.6, delay: 0.25, easing: easeInOut }
  }

  text title {
    position: (160, 20), content: label, fontSize: 14, color: #eeeeee, origin: (0, 0)
    animate { property: position, to: (200, 20), duration: 1, easing: easeOut }
  }
}
`;

/**
 * Physics, and no text, so Node can sample it: a locked body; a group with
 * its own physics whose children (one in a nested group) animate; a handoff
 * into a physics step; physics inside a parallel step beside a colour
 * animation; and a static group holding one physics child and one animated
 * sibling. `accent` is settable.
 */
export const PHYSICS_SCENE = `let accent = #38bdf8

scene {
  size: (320, 240)
  background: #000000
  duration: 1.5
  world { gravity: (0, 500) }

  rectangle floor {
    position: (160, 230), size: (300, 10), color: #445566
    physics { lockPosition: true }
  }

  group crate {
    position: (240, 60)
    rotation: 5
    rectangle lid {
      position: (0, -10), size: (30, 6), color: #aa7744
      animate { property: rotation, to: 20, duration: 0.5, easing: linear, yoyo: true, loop: true }
    }
    group inside {
      position: (0, 2)
      circle knob {
        position: (0, 0), radius: 3, color: accent
        animate { property: alpha, to: 0.5, duration: 0.25, easing: easeIn }
      }
    }
    physics { bounce: 0.2, collideBounds: true, duration: 1 }
  }

  circle ball {
    position: (60, 40), radius: 6, color: #ff4444
    sequence {
      animate { property: position, to: (80, 60), duration: 0.3, easing: linear, handoff: true }
      physics { duration: 0.8 }
    }
  }

  polygon wedge {
    points: [(0, -8), (8, 8), (-8, 8)], position: (150, 30), color: accent
    animate { property: color, to: #ffffff, duration: 0.5 }
    sequence {
      parallel {
        animate { property: alpha, from: 0, to: 1, duration: 0.2 }
        physics { spin: 90, duration: 0.6 }
      }
    }
  }

  group shelf {
    position: (40, 100)
    rectangle plank {
      position: (0, 0), size: (40, 4), color: #888888
      physics { duration: 0.5 }
    }
    circle pin {
      position: (0, -10), radius: 2, color: #ffffff
      animate { property: position, to: (10, -10), duration: 1, easing: easeOut }
    }
  }
}
`;

/** The ids in `PHYSICS_SCENE` that a body moves, so are written as tracks. */
export const PHYSICS_SCENE_BAKED = ["scene.floor", "scene.crate", "scene.ball", "scene.wedge", "scene.shelf.plank"];
