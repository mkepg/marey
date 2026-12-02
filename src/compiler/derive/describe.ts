/**
 * A plain-English description of a scene, generated from its IR (Phase 10C
 * spec §5.1). It states what the source says, not what a scene means.
 *
 * Output is one sentence per line: the scene, then each top-level object in
 * source order (a run of `stem_<n>` objects of one kind is one sentence), each
 * followed by the texts inside it, then each animation in start-time order,
 * then each physics participant. Every text's words are said exactly once.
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

/** The name as the author wrote it, without its parents. */
const localName = (node: IRObjectNode): string => node.id.slice(node.id.lastIndexOf(".") + 1);
const nameOf = (node: IRObjectNode): string => node.id.replace(/^scene\./, "");

/** The numbers in a name, in order: `dot_3_7` is [3, 7]. */
function indices(name: string): number[] {
  return (name.match(/\d+/g) ?? []).map(Number);
}

function byIndex(a: string, b: string): number {
  const x = indices(a);
  const y = indices(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}

/** `lowest to highest` by index, which is the run's extent whatever its source order. */
function extent(names: ReadonlyArray<string>): string {
  const sorted = [...names].sort(byIndex);
  return `${sorted[0]} to ${sorted[sorted.length - 1]}`;
}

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
  // A stem and a numeric suffix of one or more indices, `_<n>` or bare
  // digits: `bar_3`, `dot_3_7` (two indices) and `sky4` all qualify.
  const m = /^(.+?)((?:_?\d+)+)$/.exec(localName(node));
  return m ? `${node.props.kind}:${m[1]}:${m[2].split("_").filter(Boolean).length}` : null;
}

/**
 * For each sibling, the index of the first member of its run, or -1 when it
 * is in no run. A run is two or more siblings of one kind, under one parent,
 * whose names are one stem plus indices (what `generate` produces; a
 * hand-written run of that shape is summarised the same way). Members need
 * not be adjacent: `generate` loops that emit several objects per iteration
 * interleave their runs.
 */
function runStarts(nodes: ReadonlyArray<IRObjectNode>): number[] {
  const first = new Map<string, number>();
  const count = new Map<string, number>();
  const keys = nodes.map(runStem);
  keys.forEach((k, i) => {
    if (k === null) return;
    if (!first.has(k)) first.set(k, i);
    count.set(k, (count.get(k) ?? 0) + 1);
  });
  return keys.map((k) => (k !== null && (count.get(k) ?? 0) >= 2 ? first.get(k)! : -1));
}

const wordsOf = (node: IRObjectNode): string => (node.props.kind === "text" ? node.props.content : "");

/** `"a", "b" and "c"`. */
function quoted(words: ReadonlyArray<string>): string {
  const q = words.map((w) => JSON.stringify(w));
  return q.length === 1 ? q[0] : `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}`;
}

/**
 * The sentence for one text, or for the texts of a run, which says every
 * member's words in index order (the order of the extent it names), or once
 * when they are all the same. A run of shapes is summarised by its colour, but
 * a text's words are what it shows, so they are never summarised away (spec
 * §5.1, amended 2026-12-03).
 */
function textSentence(texts: ReadonlyArray<IRObjectNode>): string {
  const sorted = [...texts].sort((a, b) => byIndex(nameOf(a), nameOf(b)));
  const first = sorted[0];
  if (sorted.length === 1) return `Text ${nameOf(first)} reads ${JSON.stringify(wordsOf(first))} and is ${colour(colourOf(first)!)}.`;
  const words = sorted.map(wordsOf);
  const said = new Set(words).size === 1 ? `each read ${quoted([words[0]])} and` : `read ${quoted(words)}, and`;
  const colours = new Set(sorted.map((n) => colourOf(n)));
  const look = colours.size === 1 ? `are all ${colour(colourOf(first)!)}` : "are in different colours";
  return `${sorted.length} texts, ${extent(sorted.map(nameOf))}, ${said} ${look}.`;
}

/**
 * Every `text` below `node`, keyed by its run-aware path the way `collect`
 * keys it, so the texts at one place in each member of a run share a key.
 */
function textsBelow(node: IRObjectNode, key: string, found: Map<string, IRObjectNode[]>): void {
  const starts = runStarts(node.children);
  node.children.forEach((c, i) => {
    const k = `${key}/${starts[i] >= 0 ? `run:${runStem(c)}` : localName(c)}`;
    if (c.props.kind === "text") {
      const at = found.get(k);
      if (at) at.push(c);
      else found.set(k, [c]);
    }
    textsBelow(c, k, found);
  });
}

function describeObjects(nodes: ReadonlyArray<IRObjectNode>): string[] {
  const out: string[] = [];
  const starts = runStarts(nodes);
  nodes.forEach((node, i) => {
    if (starts[i] >= 0 && starts[i] !== i) return; // said with the run's first member
    const members = starts[i] === i ? nodes.filter((_, j) => starts[j] === i) : [node];
    if (node.props.kind === "text") {
      out.push(textSentence(members));
    } else if (starts[i] === i) {
      const head = `${members.length} ${KIND_PLURAL[node.props.kind]}, ${extent(members.map(nameOf))}`;
      const colours = new Set(members.map((n) => colourOf(n)));
      if (node.props.kind === "group") out.push(`${head}.`);
      else if (colours.size === 1) out.push(`${head}, are all ${colour(colourOf(node)!)}.`);
      else out.push(`${head}, are in different colours.`);
    } else {
      const p = node.props;
      const name = nameOf(node);
      if (p.kind === "group") {
        out.push(`Group ${name} holds ${plural(countDescendants(node), "object", "objects")}.`);
      } else {
        out.push(`${p.kind[0].toUpperCase() + p.kind.slice(1)} ${name} is ${colour(p.color)}.`);
      }
    }
    // The texts inside, after the sentence of the object or run holding them.
    const below = new Map<string, IRObjectNode[]>();
    const key = starts[i] === i ? `/run:${runStem(node)}` : `/${localName(node)}`;
    for (const m of members) textsBelow(m, key, below);
    for (const texts of below.values()) out.push(textSentence(texts));
  });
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

const VERBS: Record<string, [string, string]> = {
  position: ["moves", "move"],
  rotation: ["turns", "turn"],
  scale: ["scales", "scale"],
  alpha: ["fades", "fade"],
  color: ["changes colour", "change colour"],
};

/** What differing members are called, by property. */
const OWN: Record<string, string> = {
  position: "their own position",
  rotation: "their own angle",
  scale: "their own size",
  alpha: "their own level",
  color: "their own colour",
};

/**
 * One value in a sentence. When the members of a run agree it prints as
 * `text`; when they differ it prints as a range if they are all numbers
 * (`num` with `fmt`) and as `own` otherwise.
 */
interface Field {
  readonly text: string;
  readonly num: number | null;
  readonly fmt: (n: number) => string;
  readonly own: string;
  /** Put before a single value / before a range or `own`. */
  readonly pre1: string;
  readonly preN: string;
}

const field = (text: string, own: string, pre1 = "", preN = pre1, num: number | null = null,
  fmt: (n: number) => string = String): Field => ({ text, own, pre1, preN, num, fmt });

/** The fields of a sentence, summarised over its members. */
type Say = (key: string) => string;

interface Item {
  readonly seq: number;
  readonly tick: number;
  readonly name: string;
  /** The run-aware path, or null when no ancestor-or-self is in a run. */
  readonly chain: string | null;
  /** Everything fixed about the sentence apart from its fields. */
  readonly shape: string;
  readonly fields: Readonly<Record<string, Field>>;
  readonly render: (subject: string, say: Say, many: boolean, each: boolean) => string;
}

function summarise(members: ReadonlyArray<Item>): { say: Say; differs: () => boolean } {
  let each = false;
  const say: Say = (key) => {
    const fs = members.map((m) => m.fields[key]);
    const first = fs[0];
    if (fs.every((f) => f.text === first.text)) return `${first.pre1}${first.text}`;
    each = true;
    if (fs.every((f) => f.num !== null)) {
      const ns = fs.map((f) => f.num as number);
      return `${first.preN}between ${first.fmt(Math.min(...ns))} and ${first.fmt(Math.max(...ns))}`;
    }
    return `${first.preN}${first.own}`;
  };
  return { say, differs: () => each };
}

/**
 * `each`, for members whose values differ, in its grammatical place: after a
 * leading "are" (`are each scaled`, `are each set moving`, never `each are`),
 * and before any other verb (`each fall`).
 */
function eachAfterAre(predicate: string, each: boolean): string {
  if (!each) return predicate;
  return predicate.startsWith("are ") ? `are each ${predicate.slice(4)}` : `each ${predicate}`;
}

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

interface Ctx {
  readonly items: Item[];
  readonly phys: Item[];
  /** Every node under each run-aware path, in walk order: who a sentence could cover. */
  readonly population: Map<string, string[]>;
}

const timeField = (tick: number, pre1: string, preN: string): Field =>
  field(seconds(tick), "", pre1, preN, tick, seconds);

function animationItem(name: string, chain: string | null, a: IRAnimation, start: number, seq: number): Item {
  const [one, many] = VERBS[a.property] ?? ["changes", "change"];
  const to = valueText(a.property, a.to);
  const toField = a.property === "rotation" || a.property === "alpha"
    ? field(a.property === "rotation" ? `${to} degrees` : to, OWN[a.property], "", "", a.to as number,
        a.property === "rotation" ? (n) => `${num(n)} degrees` : (n) => `${num(n * 100)}%`)
    : field(to, OWN[a.property] ?? "their own value");
  const cut = a.easing === "cut" && TRAVEL.has(a.property);
  if (cut) {
    return {
      seq, tick: start, name, chain, shape: `cut:${a.property}`,
      fields: { to: toField, at: timeField(start, "at ", "") },
      render: (subj, say, plur, each) => {
        const e = each ? "each " : "";
        const to = say("to");
        const at = say("at");
        if (a.property === "position") return `${subj} ${e}${plur ? "appear" : "appears"} at ${to} ${at}.`;
        if (a.property === "rotation") return `${subj} ${e}${plur ? "turn" : "turns"} to ${to} ${at}.`;
        return `${subj} ${eachAfterAre(`${plur ? "are" : "is"} scaled`, each)} to ${to} ${at}.`;
      },
    };
  }
  const fromField = a.from === null ? null : field(valueText(a.property, a.from), "their own start",
    "", "", typeof a.from === "number" && (a.property === "rotation" || a.property === "alpha") ? a.from : null,
    toField.fmt);
  const tail = a.loop && a.yoyo ? ", going back and forth forever"
    : a.loop ? ", repeating forever" : a.yoyo ? ", then returning" : "";
  return {
    seq, tick: start, name, chain,
    shape: `anim:${a.property}:${a.from === null ? "n" : "f"}:${a.loop}:${a.yoyo}`,
    fields: {
      to: toField,
      ...(fromField ? { from: fromField } : {}),
      start: timeField(start, "at ", ""),
      dur: field(`${num(a.duration)} s`, "", "", "", a.duration, (n) => `${num(n)} s`),
    },
    render: (subj, say, plur, each) =>
      `${subj} ${each ? "each " : ""}${plur ? many : one}${fromField ? ` from ${say("from")}` : ""} to ${say("to")}, starting ${say("start")} and taking ${say("dur")}${tail}.`,
  };
}

const STILL_VERB: Record<string, string> = { position: "move", rotation: "turn", scale: "scale" };

function stillItem(name: string, chain: string | null, property: string, tick: number, seq: number): Item {
  return {
    seq, tick, name, chain, shape: `still:${property}`, fields: {},
    render: (subj, _say, plur) => `${subj} ${plur ? "do" : "does"} not ${STILL_VERB[property]}.`,
  };
}

function physicsItem(name: string, chain: string | null, p: IRPhysics, start: number | null, seq: number): Item {
  const falls = !p.lockPosition && p.gravity.x === 0 && p.gravity.y > 0;
  const pulled = !p.lockPosition && !falls && (p.gravity.x !== 0 || p.gravity.y !== 0);
  const moving = !p.lockPosition && (p.velocity.x !== 0 || p.velocity.y !== 0);
  const finite = !p.lockPosition && p.duration !== "indefinitely";
  const plain = !p.lockPosition && !falls && !pulled && !moving;
  return {
    seq, tick: start ?? 0, name, chain,
    shape: `phys:${p.lockPosition}:${falls}:${pulled}:${moving}:${finite}:${start !== null}`,
    fields: {
      gravity: field(pt(p.gravity), "their own gravity"),
      velocity: field(pt(p.velocity), "their own velocity"),
      start: timeField(start ?? 0, ", from ", ", starting "),
      dur: field(`${num(typeof p.duration === "number" ? p.duration : 0)} s`, "", ", for ", ", for ", typeof p.duration === "number" ? p.duration : 0, (n) => `${num(n)} s`),
    },
    render: (subj, say, plur, each) => {
      const be = plur ? "are" : "is";
      const parts: string[] = [];
      if (p.lockPosition) parts.push(`${be} fixed in place`);
      if (falls) parts.push(plur ? "fall under gravity" : "falls under gravity");
      if (pulled) parts.push(`${be} pulled by gravity of ${say("gravity")}`);
      if (moving) parts.push(`${be} set moving at ${say("velocity")}`);
      if (plain) parts.push(plur ? "take part in the physics simulation" : "takes part in the physics simulation");
      return `${subj} ${eachAfterAre(parts.join(" and "), each)}${start !== null ? say("start") : ""}${finite ? say("dur") : ""}.`;
    },
  };
}

function collect(node: IRObjectNode, chain: string | null, parentKey: string, starts: number[], index: number, ctx: Ctx): void {
  const name = nameOf(node);
  const local = localName(node);
  const run = starts[index] >= 0;
  const key = `${parentKey}/${run ? `run:${runStem(node)}` : local}`;
  const myChain = run || chain !== null ? key : null;

  if (myChain !== null) {
    const pop = ctx.population.get(myChain);
    if (pop) pop.push(name);
    else ctx.population.set(myChain, [name]);
  }

  // Earliest held animation of each property: a sentence "does not move".
  const still = new Map<string, number>();
  const addAnim = (a: IRAnimation, base: number): void => {
    const start = base + delayTicks(a);
    if (a.easing === "hold") {
      const at = still.get(a.property);
      if (at === undefined || start < at) still.set(a.property, start);
    } else {
      ctx.items.push(animationItem(name, myChain, a, start, ctx.items.length));
    }
  };

  let baseEnd = 0;
  for (const a of node.props.animations) {
    addAnim(a, 0);
    baseEnd = Math.max(baseEnd, animEnd(a, 0));
  }
  if (node.props.physics) {
    ctx.phys.push(physicsItem(name, myChain, node.props.physics, null, ctx.phys.length));
    baseEnd = Math.max(baseEnd, physicsEnd(node.props.physics, 0));
  }

  // An object holds at most one `sequence` (TYPE_ONE_STORY), and the runtime
  // runs `__sequences[0]`, so this loop describes everything that runs.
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
          ctx.phys.push(physicsItem(name, myChain, m, at, ctx.phys.length));
          end = Math.max(end, physicsEnd(m, at));
        }
      }
      at = end;
    }
  }

  for (const [property, tick] of still) ctx.items.push(stillItem(name, myChain, property, tick, ctx.items.length));
  const childStarts = runStarts(node.children);
  node.children.forEach((c, i) => collect(c, myChain, key, childStarts, i, ctx));
}

/**
 * Sentences of run members that differ only in the member's name and
 * per-member values become one sentence (spec §5.1, amended 2026-11-29): the
 * members share a path through the run(s) they sit in and a shape (property,
 * verb, loop, `from` present, ...). The group sits where its earliest member
 * does; a member that is alone in its shape stays a sentence of its own.
 */
function render(items: ReadonlyArray<Item>, population: ReadonlyMap<string, string[]>): Array<{ tick: number; seq: number; text: string }> {
  const groups = new Map<string, Item[]>();
  const out: Array<{ tick: number; seq: number; text: string }> = [];
  const seen = new Map<string, number>();
  for (const it of items) {
    if (it.chain === null) {
      out.push({ tick: it.tick, seq: it.seq, text: it.render(it.name, singleSay(it), false, false) });
      continue;
    }
    // The nth sentence of this shape on one object stays apart from the
    // nth of its siblings, not from its own others.
    const own = `${it.chain}\u0000${it.shape}\u0000${it.name}`;
    const nth = seen.get(own) ?? 0;
    seen.set(own, nth + 1);
    const gk = `${it.chain}\u0000${it.shape}\u0000${nth}`;
    const g = groups.get(gk);
    if (g) g.push(it);
    else groups.set(gk, [it]);
  }
  for (const g of groups.values()) {
    if (g.length === 1) {
      out.push({ tick: g[0].tick, seq: g[0].seq, text: g[0].render(g[0].name, singleSay(g[0]), false, false) });
      continue;
    }
    const s = summarise(g);
    const subject = subjectOf(g.map((m) => m.name), population.get(g[0].chain!) ?? []);
    // `each` depends on which fields differ, which only rendering reveals.
    g[0].render(subject, s.say, true, false);
    const each = s.differs();
    out.push({
      tick: Math.min(...g.map((m) => m.tick)),
      seq: g[0].seq,
      text: g[0].render(subject, s.say, true, each),
    });
  }
  return out;
}

/**
 * Who a merged sentence names. All of the run: its extent. Only some of it:
 * those members, as blocks that are contiguous in the run, so the sentence is
 * never said of a member it is not true of (`t_0 and t_3`, `t_0 to t_2 and t_5`).
 */
function subjectOf(names: ReadonlyArray<string>, population: ReadonlyArray<string>): string {
  const all = [...new Set(population)].sort(byIndex);
  if (names.length >= all.length) return extent(names);
  const chosen = new Set(names);
  const blocks: string[][] = [];
  let open = false;
  for (const n of all) {
    if (!chosen.has(n)) { open = false; continue; }
    if (open) blocks[blocks.length - 1].push(n);
    else blocks.push([n]);
    open = true;
  }
  const parts = blocks.map((b) => (b.length === 1 ? b[0] : b.length === 2 ? `${b[0]} and ${b[1]}` : `${b[0]} to ${b[b.length - 1]}`));
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function singleSay(it: Item): Say {
  return (key) => {
    const f = it.fields[key];
    return `${f.pre1}${f.text}`;
  };
}

/**
 * The description of a compiled scene, one sentence per line. The player
 * imports this by module path; the package API carries `describe` only.
 */
export function describeIR(ir: IRSceneNode): string {
  const ctx: Ctx = { items: [], phys: [], population: new Map() };
  const starts = runStarts(ir.children);
  ir.children.forEach((c, i) => collect(c, null, "", starts, i, ctx));
  const anims = render(ctx.items, ctx.population);
  // Array.prototype.sort is stable; `seq` keeps source order for equal ticks.
  anims.sort((a, b) => a.tick - b.tick || a.seq - b.seq);
  const phys = render(ctx.phys, ctx.population).sort((a, b) => a.seq - b.seq);
  return [sceneSentence(ir), ...describeObjects(ir.children), ...anims.map((a) => a.text), ...phys.map((p) => p.text)].join("\n");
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
