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
      expect(`${result.text}\n`).toBe(readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
    });
  }
});
