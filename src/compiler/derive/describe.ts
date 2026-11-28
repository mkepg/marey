/**
 * A plain-English description of a scene, generated from its IR (Phase 10C
 * spec §5.1). It states what the source says, not what a scene means.
 *
 * Output is one sentence per line: the scene, then each top-level object in
 * source order (a run of `stem_<n>` objects of one kind is one sentence), then
 * each animation in start-time order, then each physics participant.
 *
 * Imports only IR types, `secondsToTicks` and the colour table, so the player
 * can bundle it: no DOM, no Node.
 *
 * Times: every start is worked out in simulation ticks the way the runtime
 * does (top-level animations start at tick 0 and begin moving after their
 * `delay`; a `sequence` starts when the object's own animations and physics
 * have finished; a step starts when the previous one ends; a `parallel` ends
 * with its longest child) and printed in seconds rounded to two decimals with
 * trailing zeros dropped. The runtime starts a sequence's first step one tick
 * (0.008 s) after its peers finish; that offset is left out so a time prints
 * as the durations the author wrote add up.
 *
 * A step that follows something that never ends (a loop, indefinite physics)
 * never runs, so it is not described.
 */
import { NAMED_COLORS } from "../languageContract";
import { secondsToTicks, TICK_HZ } from "../sceneIR";
import type {
  IRAnimation,
  IRObjectNode,
  IRPhysics,
  IRPoint,
  IRSceneNode,
} from "../sceneIR";
import type { CompileOptions } from "../compileSource";
import { compileSource } from "../compileSource";
import type { CompilerError } from "../types";

const COLOR_NAMES: ReadonlyMap<string, string> = new Map(
  Object.entries(NAMED_COLORS).map(([name, hex]) => [hex, name])
);

/** At most two decimals, no trailing zeros, no "-0". */
function num(n: number): string {
  const r = Math.round(n * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r);
}

const pt = (p: IRPoint): string => `(${num(p.x)}, ${num(p.y)})`;

function colour(hex: string): string {
  const key = hex.toLowerCase();
  return COLOR_NAMES.get(key) ?? key;
}

function seconds(ticks: number): string {
  return `${num(ticks / TICK_HZ)} s`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const nameOf = (node: IRObjectNode): string => node.id.replace(/^scene\./, "");

function countDescendants(node: IRObjectNode): number {
  let n = 0;
  for (const c of node.children) n += 1 + countDescendants(c);
  return n;
}

function colourOf(node: IRObjectNode): string | null {
  return node.props.kind === "group" ? null : node.props.color;
}

const KIND_PLURAL: Record<string, string> = {
  circle: "circles", rectangle: "rectangles", polygon: "polygons",
  line: "lines", text: "texts", group: "groups",
};

function runStem(node: IRObjectNode): string | null {
  // A stem and one or more `_<n>` suffixes; `dot_3_7` (a grid) runs with
  // `dot_0_0` because both are `dot` with two indices.
  const m = /^(.*?)((?:_\d+)+)$/.exec(nameOf(node));
  return m ? `${node.props.kind}:${m[1]}:${m[2].split("_").length - 1}` : null;
}

function describeObjects(nodes: ReadonlyArray<IRObjectNode>): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < nodes.length) {
    const node = nodes[i];
    const stem = runStem(node);
    let j = i + 1;
    if (stem !== null) while (j < nodes.length && runStem(nodes[j]) === stem) j++;
    if (j - i >= 2) {
      const run = nodes.slice(i, j);
      const head = `${run.length} ${KIND_PLURAL[node.props.kind]}, ${nameOf(run[0])} to ${nameOf(run[run.length - 1])}`;
      const colours = new Set(run.map((n) => colourOf(n)));
      if (node.props.kind === "group") out.push(`${head}.`);
      else if (colours.size === 1) out.push(`${head}, are all ${colour(colourOf(node)!)}.`);
      else out.push(`${head}, are in different colours.`);
      i = j;
      continue;
    }
    const p = node.props;
    const name = nameOf(node);
    const kind = p.kind[0].toUpperCase() + p.kind.slice(1);
    if (p.kind === "group") {
      out.push(`Group ${name} holds ${plural(countDescendants(node), "object", "objects")}.`);
    } else if (p.kind === "text") {
      out.push(`Text ${name} reads ${JSON.stringify(p.content)} and is ${colour(p.color)}.`);
    } else {
      out.push(`${kind} ${name} is ${colour(p.color)}.`);
    }
    i++;
  }
  return out;
}

function sceneSentence(ir: IRSceneNode): string {
  const length = ir.duration === null
    ? "plays until it comes to rest"
    : `lasts ${num(ir.duration)} ${ir.duration === 1 ? "second" : "seconds"}`;
  return `The scene is ${ir.width} by ${ir.height} pixels with a ${colour(ir.background)} background and ${length}.`;
}

function valueText(property: string, v: number | IRPoint | string): string {
  if (typeof v === "string") return colour(v);
  if (typeof v === "number") {
    if (property === "alpha") return `${num(v * 100)}%`;
    if (property === "scale") return `(${num(v)}, ${num(v)})`;
    return num(v);
  }
  return pt(v);
}

const VERBS: Record<string, string> = {
  position: "moves",
  rotation: "turns",
  scale: "scales",
  alpha: "fades",
  color: "changes colour",
};

function targetPhrase(a: IRAnimation): string {
  const to = valueText(a.property, a.to);
  switch (a.property) {
    case "rotation": return `to ${to} degrees`;
    default: return `to ${to}`;
  }
}

/** What is seen when `reduceMotion` replaced the easing with `cut`. */
function cutSentence(name: string, a: IRAnimation, at: number): string {
  const to = valueText(a.property, a.to);
  switch (a.property) {
    case "position": return `${name} appears at ${to} at ${seconds(at)}.`;
    case "rotation": return `${name} turns to ${to} degrees at ${seconds(at)}.`;
    default: return `${name} is scaled to ${to} at ${seconds(at)}.`;
  }
}

function animationSentence(name: string, a: IRAnimation, start: number): string {
  const verb = VERBS[a.property] ?? "changes";
  const from = a.from === null ? "" : ` from ${valueText(a.property, a.from)}`;
  let s = `${name} ${verb}${from} ${targetPhrase(a)}, starting at ${seconds(start)} and taking ${num(a.duration)} s`;
  if (a.loop && a.yoyo) s += ", going back and forth forever";
  else if (a.loop) s += ", repeating forever";
  else if (a.yoyo) s += ", then returning";
  return `${s}.`;
}

function physicsSentence(name: string, p: IRPhysics, start: number | null): string {
  const parts: string[] = [];
  if (p.lockPosition) parts.push("is fixed in place");
  else {
    if (p.gravity.x !== 0 || p.gravity.y !== 0) {
      parts.push(p.gravity.x === 0 && p.gravity.y > 0 ? "falls under gravity" : `is pulled by gravity of ${pt(p.gravity)}`);
    }
    if (p.velocity.x !== 0 || p.velocity.y !== 0) parts.push(`is set moving at ${pt(p.velocity)}`);
  }
  if (parts.length === 0) parts.push("takes part in the physics simulation");
  let s = `${name} ${parts.join(" and ")}`;
  if (start !== null) s += `, from ${seconds(start)}`;
  if (!p.lockPosition && p.duration !== "indefinitely") s += `, for ${num(p.duration)} s`;
  return `${s}.`;
}

interface Timed { readonly tick: number; readonly text: string }

const TRAVEL = new Set(["position", "rotation", "scale"]);

function delayTicks(a: IRAnimation): number {
  return a.delay <= 0 ? 0 : secondsToTicks(a.delay);
}

/** Tick at which an animation started at `base` stops, or Infinity. */
function animEnd(a: IRAnimation, base: number): number {
  if (a.loop) return Infinity;
  const run = secondsToTicks(a.duration) * (a.yoyo ? 2 : 1);
  return base + delayTicks(a) + run;
}

function physicsEnd(p: IRPhysics, base: number): number {
  if (p.lockPosition || p.duration === "indefinitely") return Infinity;
  return base + secondsToTicks(p.duration);
}

function collect(node: IRObjectNode, anims: Timed[], phys: string[]): void {
  const name = nameOf(node);
  // Earliest held animation: one "stays still" sentence per object.
  const still: { tick: number | null } = { tick: null };

  const addAnim = (a: IRAnimation, base: number): void => {
    const start = base + delayTicks(a);
    if (a.easing === "hold") {
      if (still.tick === null || start < still.tick) still.tick = start;
    } else if (a.easing === "cut" && TRAVEL.has(a.property)) {
      anims.push({ tick: start, text: cutSentence(name, a, start) });
    } else {
      anims.push({ tick: start, text: animationSentence(name, a, start) });
    }
  };

  let baseEnd = 0;
  for (const a of node.props.animations) {
    addAnim(a, 0);
    baseEnd = Math.max(baseEnd, animEnd(a, 0));
  }
  if (node.props.physics) {
    phys.push(physicsSentence(name, node.props.physics, null));
    baseEnd = Math.max(baseEnd, physicsEnd(node.props.physics, 0));
  }

  for (const seq of node.props.sequences) {
    let at = baseEnd;
    for (const step of seq.steps) {
      if (!Number.isFinite(at)) break;
      const members: ReadonlyArray<IRAnimation | IRPhysics> =
        "type" in step && step.type === "parallel" ? step.steps : [step as IRAnimation | IRPhysics];
      let end = at;
      for (const m of members) {
        if ("property" in m) {
          addAnim(m, at);
          end = Math.max(end, animEnd(m, at));
        } else {
          phys.push(physicsSentence(name, m, at));
          end = Math.max(end, physicsEnd(m, at));
        }
      }
      at = end;
    }
  }

  if (still.tick !== null) anims.push({ tick: still.tick, text: `${name} stays still.` });
  for (const c of node.children) collect(c, anims, phys);
}

/** The description of a compiled scene, one sentence per line. */
export function describeIR(ir: IRSceneNode): string {
  const anims: Timed[] = [];
  const phys: string[] = [];
  for (const child of ir.children) collect(child, anims, phys);
  // Array.prototype.sort is stable: equal ticks keep source order.
  anims.sort((a, b) => a.tick - b.tick);
  return [sceneSentence(ir), ...describeObjects(ir.children), ...anims.map((a) => a.text), ...phys].join("\n");
}

/** Compile `source` and describe it, or return the compile errors. */
export function describe(
  source: string,
  options?: CompileOptions
): { text: string } | { errors: CompilerError[] } {
  const out = compileSource(source, options);
  if (!out.ok || out.ir === null) return { errors: [...out.errors] };
  return { text: describeIR(out.ir) };
}
