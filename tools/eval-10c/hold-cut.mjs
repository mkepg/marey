/**
 * A hold and a cut on the same property of one object, described in both
 * motion modes (Phase 10C, eval/RESULTS-PHASE-10C.md, "What this does not
 * show"). The scene is written here rather than as a tracked `.marey` file,
 * so it does not join the corpus every scene check runs over.
 *
 * Usage (needs `npm run build:package`): node tools/eval-10c/hold-cut.mjs
 * Prints only; writes nothing.
 */
import { describe } from "../../dist/lib/marey.mjs";

const SCENE = `scene {
  size: (400, 300)
  duration: 4
  circle r {
    position: (100, 100)
    radius: 10
    animate { property: position, to: (200, 100), duration: 1, yoyo: true }
    sequence {
      animate { property: position, to: (300, 200), duration: 1 }
    }
  }
}
`;
for (const motion of ["full", "reduced"]) {
  const out = describe(SCENE, { motion });
  console.log(`--- ${motion}\n${"text" in out ? out.text : JSON.stringify(out.errors)}`);
}
