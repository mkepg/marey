/**
 * Which `text` objects a gallery scene's description reads out (Phase 10C,
 * eval/RESULTS-PHASE-10C.md, "What this does not show"). For every gallery
 * scene with text, it compiles the scene, describes it, and counts the texts
 * whose content appears in quotes in the description, split by whether the
 * text is a top-level object.
 *
 * Usage (needs `npm run build:package`): node tools/eval-10c/text-voiced.mjs
 * Prints only; writes nothing.
 */
import { readFileSync, readdirSync } from "node:fs";
import { compile, describe } from "../../dist/lib/marey.mjs";

const files = [
  ...readdirSync("site/gallery").filter((f) => f.endsWith(".marey")).map((f) => `site/gallery/${f}`),
  ...readdirSync("src/examples").filter((f) => f.endsWith(".marey")).map((f) => `src/examples/${f}`),
];
for (const f of files) {
  const source = readFileSync(f, "utf8");
  const ir = compile(source).ir;
  const texts = Object.values(ir.registry).filter((n) => n.props.kind === "text");
  if (texts.length === 0) continue;
  const top = new Set(ir.children.map((n) => n.id));
  const nested = texts.filter((n) => !top.has(n.id));
  const words = describe(source).text;
  const unvoiced = texts.filter((n) => !words.includes(JSON.stringify(n.props.content)));
  console.log(
    `${f}: ${texts.length} texts, ${nested.length} inside a group, ${texts.length - unvoiced.length} read out` +
      (unvoiced.length ? `; not read out: ${unvoiced.slice(0, 3).map((n) => n.id).join(", ")}${unvoiced.length > 3 ? ", ..." : ""}` : ""),
  );
}
