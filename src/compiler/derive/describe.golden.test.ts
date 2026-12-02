import { describe as suite, expect, it } from "vitest";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe } from "./describe";
import { gallerySourcePaths } from "../../../site/build/gallery";

/**
 * One golden description per gallery scene, in `__golden__/<scene>.txt`.
 * After an intended wording change, regenerate with
 *   UPDATE_GOLDEN=1 npx vitest run src/compiler/derive/describe.golden.test.ts
 * and read `git diff` on the goldens before committing.
 */
const root = process.cwd();

/** Spec §5.1 (amended 2026-11-29): a gallery description is at most this many lines. */
const MAX_LINES = 60;

/**
 * Scenes that exceed the bound, with the reason. They are long because they
 * hold many distinct objects or one object's long keyframe list, not runs of
 * generated ones, which the run rule cannot shorten, or because every text's
 * words are said, which no summary may drop. The test keeps this list
 * honest: a scene listed here must still be over the bound, and every scene
 * not listed must be within it.
 */
const OVER_BOUND: Readonly<Record<string, string>> = {
  aurora: "many hand-named objects",
  "day-to-night": "many hand-named objects and colour changes",
  "domino-run": "distinct objects with their own sequences",
  "easing-race": "many hand-named objects",
  fireworks: "five rockets with several named parts each",
  hourglass: "a hundred distinct hand-named objects",
  lighthouse: "two beams with long keyframe sequences",
  metronome: "many hand-named objects",
  "toy-box": "hand-named letter blocks, each text's words said in a sentence of its own",
};
const goldenDir = join(root, "src/compiler/derive/__golden__");

const scenes = [
  ...readdirSync(join(root, "site/gallery")).filter((f) => f.endsWith(".marey")).map((f) => `site/gallery/${f}`),
  ...gallerySourcePaths(root),
].sort();

suite("describe: gallery goldens", () => {
  it("covers every gallery scene", () => {
    expect(scenes.length).toBeGreaterThanOrEqual(22);
  });

  for (const scene of scenes) {
    const name = basename(scene, ".marey");
    it(name, () => {
      const result = describe(readFileSync(join(root, scene), "utf8"));
      if (!("text" in result)) throw new Error(result.errors.map((e) => e.message).join("\n"));
      const file = join(goldenDir, `${name}.txt`);
      if (process.env.UPDATE_GOLDEN === "1") {
        mkdirSync(goldenDir, { recursive: true });
        writeFileSync(file, `${result.text}\n`);
      }
      expect(existsSync(file), `missing golden ${file}; regenerate with UPDATE_GOLDEN=1`).toBe(true);
      const lines = result.text.split("\n").length;
      if (name in OVER_BOUND) expect(lines, `${name} is listed in OVER_BOUND but fits`).toBeGreaterThan(MAX_LINES);
      else expect(lines, `${name} exceeds ${MAX_LINES} lines`).toBeLessThanOrEqual(MAX_LINES);
      expect(`${result.text}\n`).toBe(readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
    });
  }
});
