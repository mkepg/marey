/**
 * Full and reduced `frames` hashes of every tracked scene that has text and a
 * decorative position, rotation or scale animation, as `marey export` prints
 * them: 4 s at 30 fps, the window `sceneFrameHashes.test.ts` hashes (Phase
 * 10C, eval/RESULTS-PHASE-10C.md, section 3.1). Text needs a browser, so
 * these hashes come from the export, in Chromium.
 *
 * Usage (needs `npm run build:package` and the pinned Chromium):
 *   node tools/eval-10c/text-scene-hashes.mjs [--out .visual-check/10c/text-hashes]
 * The Lottie files go under --out (git-ignored by default); nothing else is
 * written.
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, resolve } from "node:path";
import { compile } from "../../dist/lib/marey.mjs";

const argv = process.argv.slice(2);
const outAt = argv.indexOf("--out");
const OUT = resolve(outAt >= 0 ? argv[outAt + 1] : ".visual-check/10c/text-hashes");
const TRAVEL = new Set(["position", "rotation", "scale"]);

const animationsOf = (node) => {
  const own = [...node.props.animations];
  for (const seq of node.props.sequences) {
    for (const step of seq.steps) {
      if (step.type === "parallel") own.push(...step.steps.filter((s) => "property" in s));
      else if ("property" in step) own.push(step);
    }
  }
  return [...own, ...node.children.flatMap(animationsOf)];
};

const files = execFileSync("git", ["ls-files", "*.marey"], { encoding: "utf8" }).trim().split("\n");
let count = 0;
for (const file of files) {
  const ir = compile(readFileSync(file, "utf8")).ir;
  if (!ir) continue;
  if (!Object.values(ir.registry).some((n) => n.props.kind === "text")) continue;
  if (!ir.children.flatMap(animationsOf).some((a) => a.motion === "decorative" && TRAVEL.has(a.property))) continue;
  count++;
  const hashes = {};
  for (const motion of ["full", "reduced"]) {
    const line = execFileSync(
      process.execPath,
      ["bin/marey.mjs", "export", file, "--format", "lottie", "--fps", "30", "--duration", "4", "--motion", motion,
        "--out", resolve(OUT, `${basename(file, ".marey")}-${motion}.json`)],
      { encoding: "utf8" },
    );
    hashes[motion] = /frames ([0-9a-f]{8})/.exec(line)?.[1] ?? "none";
  }
  console.log(`${hashes.full}  ${hashes.reduced}  ${file}`);
}
console.log(`${count} scenes with text and a decorative travel animation`);
