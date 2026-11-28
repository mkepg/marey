/**
 * The reduced-motion variant of a scene, as an IR-to-IR pass (Phase 10C
 * spec §4.2).
 *
 * Every start, end and duration is kept exactly as written, so a sequence's
 * steps, a `parallel`'s children, a hand-off and anything that waits on an
 * animation run on the same ticks as in full motion. Only the path of a
 * decorative `position`, `rotation` or `scale` animation changes, through its
 * easing:
 *
 * - with neither `loop` nor `yoyo` it becomes `cut`: it holds its start (its
 *   `from`, if written) through `delay`, shows `to` from its first tick, and
 *   holds `to` to its original end;
 * - with `loop` or `yoyo` it becomes `hold`: it holds its start for its whole
 *   life. `loop` and `yoyo` are illegal inside `sequence` and `parallel`, so
 *   this changes no step's length.
 *
 * A hand-off needs no case of its own: `finalTickVelocity` reads the curve's
 * last ticks, which under `cut` and `hold` do not move once the animation is
 * two or more ticks long, so the body starts at rest. A one-tick animation is
 * already a cut in full motion, so it hands off the same velocity in both
 * modes. `alpha` and `color` (a fade is the usual substitute for movement),
 * essential animations and `physics` are left as they are.
 *
 * Pure: the input is not changed. Imports nothing from the DOM or PixiJS.
 */
import type {
  IRAnimation,
  IRObjectNode,
  IRObjectProps,
  IRPhysics,
  IRSceneNode,
  IRSequence,
  IRSequenceStep,
} from "../sceneIR";

/** The properties whose animation is travel, and so is removed. */
const TRAVEL_PROPERTIES: ReadonlySet<string> = new Set(["position", "rotation", "scale"]);

function reduceAnimation(anim: IRAnimation): IRAnimation {
  if (anim.motion !== "decorative" || !TRAVEL_PROPERTIES.has(anim.property)) return anim;
  return Object.freeze({ ...anim, easing: anim.loop || anim.yoyo ? "hold" : "cut" });
}

function reduceStep<T extends IRAnimation | IRPhysics>(step: T): T {
  return "property" in step ? (reduceAnimation(step) as T) : step;
}

function reduceSequenceStep(step: IRSequenceStep): IRSequenceStep {
  if ("type" in step && step.type === "parallel") {
    return Object.freeze({ ...step, steps: Object.freeze(step.steps.map(reduceStep)) });
  }
  return reduceStep(step as IRAnimation | IRPhysics);
}

function reduceSequence(seq: IRSequence): IRSequence {
  return Object.freeze({ ...seq, steps: Object.freeze(seq.steps.map(reduceSequenceStep)) });
}

function reduceNode(node: IRObjectNode, replaced: Map<IRObjectNode, IRObjectNode>): IRObjectNode {
  const props: IRObjectProps = Object.freeze({
    ...node.props,
    animations: Object.freeze(node.props.animations.map(reduceAnimation)),
    sequences: Object.freeze(node.props.sequences.map(reduceSequence)),
  });
  const out: IRObjectNode = Object.freeze({
    ...node,
    props,
    children: Object.freeze(node.children.map((child) => reduceNode(child, replaced))),
  });
  replaced.set(node, out);
  return out;
}

export function reduceMotion(ir: IRSceneNode): IRSceneNode {
  const replaced = new Map<IRObjectNode, IRObjectNode>();
  const children = Object.freeze(ir.children.map((child) => reduceNode(child, replaced)));
  // The registry indexes the same nodes the tree holds, so it is rebuilt from
  // the new ones, in its own key order.
  const registry: Record<string, IRObjectNode> = {};
  for (const [id, node] of Object.entries(ir.registry)) registry[id] = replaced.get(node) ?? node;
  return Object.freeze({ ...ir, children, registry: Object.freeze(registry) });
}
