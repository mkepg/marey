/**
 * The shortest hand-off animation in any tracked scene, and whether any is
 * one tick long (Phase 10C, eval/RESULTS-PHASE-10C.md, "What this does not
 * show": a one-tick hand-off keeps its velocity in the reduced variant).
 * Ticks are counted as the runtime counts them, `secondsToTicks`
 * (`max(1, round(seconds * 120))`).
 *
 * Usage (needs `npm run build:package`): node tools/eval-10c/short-handoff.mjs
 * Prints only; writes nothing.
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { compile } from "../../dist/lib/marey.mjs";

const ticksOf = (seconds) => Math.max(1, Math.round(seconds * 120));
const files = execFileSync("git", ["ls-files", "*.marey"], { encoding: "utf8" }).trim().split("\n");
let handoffs = 0;
let shortest = Infinity;
const oneTick = [];
const visit = (node, file) => {
  const anims = [...node.props.animations];
  for (const seq of node.props.sequences) {
    for (const step of seq.steps) {
      if (step.type === "parallel") anims.push(...step.steps.filter((s) => "property" in s));
      else if ("property" in step) anims.push(step);
    }
  }
  for (const a of anims) {
    if (!a.handoff) continue;
    handoffs++;
    shortest = Math.min(shortest, a.duration);
    if (ticksOf(a.duration) <= 1) oneTick.push(`${file} ${node.id} ${a.duration} s`);
  }
  for (const child of node.children) visit(child, file);
};
for (const file of files) {
  const ir = compile(readFileSync(file, "utf8")).ir;
  if (ir) for (const node of ir.children) visit(node, file);
}
console.log(
  `${files.length} tracked scenes, ${handoffs} hand-off animations, shortest ${shortest} s (${ticksOf(shortest)} ticks); ` +
    `one tick long: ${oneTick.length ? oneTick.join("; ") : "none"}`,
);
