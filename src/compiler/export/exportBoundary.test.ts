import { describe, it, expect } from "vitest";
// Vite's `?raw` import (declared by `vite/client`, `tsconfig.app.json`'s
// only `types` entry) rather than `node:fs` + `readFileSync`, which is what
// this file's own brief specified. Measured, not a style choice: `node:fs`,
// `node:path` and `node:url` all fail to resolve under `tsconfig.app.json`
// with TS2307 ("Cannot find module"), because that project carries no Node
// types (`languageDocs.test.ts`'s header comment documents the identical
// constraint and the identical `?raw` fix, for `docs/LANGUAGE.md` rather
// than a sibling source file). `?raw` also resolves statically through
// Vite's own module graph rather than a hand-built relative path, so a typo
// in the specifier is a resolution error at collection time rather than a
// silent read of some other real file -- strictly better than the dynamic
// `resolve(__dirname, rel)` the brief specified, for the same "reads the
// file it claims to read" reason the fourth test below exists.
import videoEncodeSource from "./videoEncode.ts?raw";
import videoContractSource from "./videoContract.ts?raw";
import videoPipelineSource from "./videoPipeline.ts?raw";
import lottiePipelineSource from "./lottiePipeline.ts?raw";
import apngPipelineSource from "./apngPipeline.ts?raw";
import pngPipelineSource from "./pngPipeline.ts?raw";
import rasterExportSource from "./rasterExport.ts?raw";
import cHeaderSource from "./cHeader.ts?raw";
import cPipelineSource from "./cPipeline.ts?raw";
import devExportSeamSource from "../../lib/devExportSeam.ts?raw";
import useExportSource from "../../hooks/useExport.ts?raw";
import topBarSource from "../../components/TopBar/TopBar.tsx?raw";
import lottieEncodeSource from "./lottieEncode.ts?raw";
import lottieFitSource from "./lottieFit.ts?raw";
import lottieEvaluateSource from "./lottieEvaluate.ts?raw";
import lottieGeometrySource from "./lottieGeometry.ts?raw";
import apngEncodeSource from "./apngEncode.ts?raw";
import textOutlineSource from "./textOutline.ts?raw";
import exportPageMainSource from "../../exportPage/main.ts?raw";
import exportPageProtocolSource from "../../exportPage/protocol.ts?raw";

/** `src/exportPage/main.ts`'s last line, after its last comment. */
const EXPORT_PAGE_LANDMARK = "window.__mareyCliExport = cliExport;";

/**
 * True if `source` imports a module whose specifier contains `moduleFragment`,
 * in any of the three forms ESM allows:
 *
 * - a static import, value or type-only (`import ... from "X"`,
 *   `import type ... from "X"`);
 * - a dynamic import (`import("X")`), idiomatic in this Vite/ESM codebase
 *   (`src/lib/devExportSeam.ts`'s and `devLottieSeam.ts`'s dev-only seams
 *   both use one, specifically so Vite can constant-fold the branch away in
 *   a production build);
 * - a bare side-effect import (`import "X"`), which has no `from` at all.
 *
 * A regex anchored on the `from` keyword alone -- this test file's first
 * version -- catches only the first form. Measured during this task's review
 * round: adding `import("pixi.js");` or a bare `import "pixi.js";` to
 * `videoEncode.ts` passed the `from`-only regex undetected, even though both
 * are real imports of `pixi.js` and both are real violations of "must not
 * import pixi.js in any form". See the Step 5 mutation table in this task's
 * report for the RED runs that found this and confirmed the fix.
 *
 * Widened in Task 5 (R21) from "ends with" to "contains". The quoted-specifier
 * pattern used to be `["'][^"']*${moduleFragment}["']` -- `[^"']*` only
 * *before* the fragment, so the fragment had to sit immediately against the
 * closing quote. That misses any specifier with something after the fragment
 * inside the quotes: an extension (`from "../ir/sceneIR.ts"`,
 * `from "../ir/sceneIR.js"`, `await import("../ir/sceneIR.ts")` -- all three
 * compile today, because `allowImportingTsExtensions: true` is set in every
 * tsconfig in this repo), and, more seriously, a pixi.js export subpath
 * (`from "pixi.js/app"`, `from "pixi.js/scene"`, ...). pixi.js 8.16.0 declares
 * 23 export subpaths in its own `package.json`, so `import { Application }
 * from "pixi.js/app"` is a compiling, genuine violation of "must not import
 * pixi.js in any form" that the old regex reported clean, because "pixi.js"
 * there is not immediately followed by the closing quote. `[^"']*` after the
 * fragment too makes the match "contains" rather than "ends with" --
 * over-matching is the safe direction for a guard: a loud false alarm beats a
 * silent pass.
 */
function importsModule(source: string, moduleFragment: string): boolean {
  const quoted = `["'][^"']*${moduleFragment}[^"']*["']`;
  const dynamicImport = new RegExp(`import\\s*\\(\\s*${quoted}`);
  return staticallyImportsModule(source, moduleFragment) || dynamicImport.test(source);
}

/**
 * True if `source` imports a module whose specifier contains `moduleFragment`
 * in a form the bundler resolves at load time: `import ... from "X"`,
 * `import type ... from "X"`, `export ... from "X"`, or a bare `import "X"`.
 * A dynamic `import("X")` is the one form this does not match.
 */
function staticallyImportsModule(source: string, moduleFragment: string): boolean {
  const quoted = `["'][^"']*${moduleFragment}[^"']*["']`;
  const fromClause = new RegExp(`from\\s+${quoted}`);
  const bareImport = new RegExp(`import\\s+${quoted}`);
  return fromClause.test(source) || bareImport.test(source);
}

/**
 * `source` with its comments removed, leaving string and template literals
 * intact.
 *
 * Needed because the `__mareyExportVideo` guard below asks "does this file's
 * *code* reach for the dev-only global?", and a raw substring search cannot
 * tell code from prose. Both guarded modules earn their keep partly by
 * *explaining* the prohibition: `videoPipeline.ts` and `useExport.ts` (the
 * Phase 5B video-only hook this was later generalised from) each name
 * `window.__mareyExportVideo` in a docstring in order to say why they do not
 * call it. Measured, not assumed — the first
 * version of this guard searched the raw source and went RED on both files
 * for exactly that reason (2 failed / 9 passed; see the FIX 2 section of this
 * task's report). Deleting the prose to appease the guard would have traded
 * the best documentation of the constraint for a green tick; stripping
 * comments keeps both.
 *
 * Handles the three ways this repo's sources can hide a `//` or a `/*`:
 * quoted strings, template literals, and `${...}` substitutions nested inside
 * template literals -- `TopBar.tsx:169` has a template literal inside a
 * substitution inside a template literal, so the naive "a backtick runs to the
 * next backtick" scanner mis-tracks state from that line onward and eats real
 * code after it. Block comments collapse to a single space rather than to
 * nothing so that stripping can never *join* two tokens into a match that was
 * not in the source.
 *
 * Known limitation: a regex literal containing `//` or `/*` would be read as
 * a comment. A character-class regex literal of the `/[/*]/` shape is worse
 * than either: this scanner has no notion of regex literals at all, so the
 * `/*` inside the character class is read as an ordinary block-comment
 * opener -- and unlike the `//` case, which a line comment ends at the next
 * newline, nothing bounds that misreading to one line. It consumes source
 * until it reaches the file's own next block-comment terminator, however far
 * away that is, rather than merely misreading a single line. None of the
 * guarded files contains a regex literal at all, and each guard below
 * re-asserts a code landmark from *after* the file's last comment, so a
 * scanner that ran off the rails mid-file fails loudly rather than silently
 * reporting a clean file.
 */
function stripComments(source: string): string {
  const out: string[] = [];
  // Nesting stack. `template: true` is "inside a template literal's text";
  // `template: false` is "inside code" -- either the file's top level or a
  // `${...}` substitution. `braces` counts `{`/`}` pairs opened inside a
  // substitution, so the `}` that closes it is told apart from the `}` of an
  // object literal written inside it.
  const stack: { template: boolean; braces: number }[] = [{ template: false, braces: 0 }];
  let i = 0;
  while (i < source.length) {
    const ctx = stack[stack.length - 1];
    const c = source[i];
    const next = source[i + 1];

    if (ctx.template) {
      if (c === "\\") {
        out.push(source.slice(i, i + 2));
        i += 2;
      } else if (c === "`") {
        stack.pop();
        out.push(c);
        i += 1;
      } else if (c === "$" && next === "{") {
        stack.push({ template: false, braces: 0 });
        out.push("${");
        i += 2;
      } else {
        out.push(c);
        i += 1;
      }
      continue;
    }

    if (c === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      continue; // the newline itself is left in place
    }
    if (c === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 2;
      out.push(" ");
      continue;
    }
    if (c === '"' || c === "'") {
      out.push(c);
      i += 1;
      while (i < source.length) {
        const s = source[i];
        if (s === "\\") {
          out.push(source.slice(i, i + 2));
          i += 2;
          continue;
        }
        out.push(s);
        i += 1;
        if (s === c || s === "\n") break; // an unterminated literal cannot eat past its line
      }
      continue;
    }
    if (c === "`") {
      stack.push({ template: true, braces: 0 });
      out.push(c);
      i += 1;
      continue;
    }
    if (stack.length > 1 && c === "{") {
      ctx.braces += 1;
    } else if (stack.length > 1 && c === "}") {
      if (ctx.braces === 0) {
        stack.pop();
        out.push(c);
        i += 1;
        continue;
      }
      ctx.braces -= 1;
    }
    out.push(c);
    i += 1;
  }
  return out.join("");
}

/**
 * The two structural rules that carry Phase 5B's encoder-boundary claim.
 *
 * Asserted against the source text rather than by importing the modules,
 * because a type-only import leaves no runtime trace to observe — and a
 * type-only `import type { Container } from "pixi.js"` in videoEncode.ts
 * would still be a violation of the rule as written.
 *
 * Each of the first three tests also pins that it inspected the file it
 * claims to, by a string only that file contains -- not just the fourth
 * "reads the file it claims to read" test. Without that, a test named
 * "videoEncode.ts does not import pixi.js" could silently inspect
 * `videoContractSource` instead: both files are pixi-clean, so the
 * assertion would still pass, and the test would prove nothing about the
 * file its name claims to cover. Measured during this task's review round by
 * making exactly that swap: with only the fourth test's identity checks in
 * the file, the swap passed 4/4; with an identity check inlined into each of
 * the first three tests, the same swap goes RED (see the Step 5 mutation
 * table in this task's report).
 */
describe("export boundary", () => {
  it("videoContract.ts does not import pixi.js in any form", () => {
    expect(videoContractSource).toContain("export function planVideo");
    expect(importsModule(videoContractSource, "pixi\\.js")).toBe(false);
  });

  it("videoEncode.ts does not import pixi.js in any form", () => {
    expect(videoEncodeSource).toContain("export async function encodeVideo");
    expect(importsModule(videoEncodeSource, "pixi\\.js")).toBe(false);
  });

  it("videoEncode.ts does not import sceneIR in any form", () => {
    expect(videoEncodeSource).toContain("export async function encodeVideo");
    expect(importsModule(videoEncodeSource, "sceneIR")).toBe(false);
  });

  /**
   * Global Constraint 6 / design §7's table, Task 2's `line` piece: these two
   * rows were never written down as tests even though `lottieEncode.ts` and
   * `lottieGeometry.ts` have carried the constraint since Phase 5A. Each
   * import check is paired with an identity check for the same reason the
   * video-module tests above are, so a swapped source constant cannot pass
   * silently just because both files happen to be clean today.
   */
  it("lottieEncode.ts does not import pixi.js, sceneIR or harfbuzzjs in any form", () => {
    expect(lottieEncodeSource).toContain("export function encodeLottie");
    expect(importsModule(lottieEncodeSource, "pixi\\.js")).toBe(false);
    expect(importsModule(lottieEncodeSource, "sceneIR")).toBe(false);
    expect(importsModule(lottieEncodeSource, "harfbuzzjs")).toBe(false);
  });

  /**
   * The CLI imports `cHeader.ts` (`cIdentifier`), so a pixi.js import here,
   * or one of the pipeline that samples, would pull the renderer into the
   * Node bundle, and even a type import of `frameSampler.ts` takes the
   * renderer's types into the CLI's project, which cannot check them.
   */
  it("cHeader.ts does not import pixi.js, rasterExport or the renderer's runtime or types", () => {
    expect(cHeaderSource).toContain("export function renderCHeader");
    expect(importsModule(cHeaderSource, "pixi\\.js")).toBe(false);
    expect(importsModule(cHeaderSource, "rasterExport")).toBe(false);
    expect(importsModule(cHeaderSource, "sceneRuntime")).toBe(false);
    expect(importsModule(cHeaderSource, "builder")).toBe(false);
    expect(importsModule(cHeaderSource, "frameSampler")).toBe(false);
  });

  it("lottieFit.ts does not import pixi.js, sceneIR or harfbuzzjs in any form", () => {
    expect(lottieFitSource).toContain("export function fitKeyframes");
    expect(importsModule(lottieFitSource, "pixi\\.js")).toBe(false);
    expect(importsModule(lottieFitSource, "sceneIR")).toBe(false);
    expect(importsModule(lottieFitSource, "harfbuzzjs")).toBe(false);
  });

  it("lottieEvaluate.ts does not import pixi.js, sceneIR or harfbuzzjs in any form", () => {
    expect(lottieEvaluateSource).toContain("export function evaluateKeyframes");
    expect(importsModule(lottieEvaluateSource, "pixi\\.js")).toBe(false);
    expect(importsModule(lottieEvaluateSource, "sceneIR")).toBe(false);
    expect(importsModule(lottieEvaluateSource, "harfbuzzjs")).toBe(false);
  });

  it("lottieGeometry.ts does not import pixi.js or harfbuzzjs in any form", () => {
    expect(lottieGeometrySource).toContain("export function planLottie");
    expect(importsModule(lottieGeometrySource, "pixi\\.js")).toBe(false);
    expect(importsModule(lottieGeometrySource, "harfbuzzjs")).toBe(false);
  });

  /**
   * Task 8: `lottieGeometry.ts` needs `Contour`/`TextLayout`/`TextGlyphRun`,
   * which live in `textOutline.ts`, the one module that imports harfbuzzjs.
   * A type-only import is erased and keeps the geometry module free of it; a
   * value import would put harfbuzzjs in its dependency graph, and in
   * `lottieEncode.ts`'s through it. The direct-import guard above cannot see
   * that, so this pins the form: every import of `textOutline` here is
   * `import type`. (`import { type X }` is not enough: under
   * `verbatimModuleSyntax` it leaves a side-effect import behind.)
   */
  it("lottieGeometry.ts imports textOutline.ts for types only", () => {
    const code = stripComments(lottieGeometrySource);
    expect(code).toContain("export function planLottie");
    const imports = code.match(/import\s+[^;]*?from\s+["'][^"']*textOutline[^"']*["']/g) ?? [];
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.every((line) => /^import\s+type\s/.test(line))).toBe(true);
    // Nor a dynamic import, which would load it (and harfbuzzjs) at runtime.
    expect(/import\s*\(\s*["'][^"']*textOutline/.test(code)).toBe(false);
  });

  /**
   * Global constraint 6 / design §7's table, Task 5's `apngEncode.ts`: a
   * pure muxer with no pixi.js and no Scene IR, the same shape as
   * `lottieEncode.ts`/`lottieGeometry.ts` above. Paired with an identity
   * check for the same reason those two are.
   */
  it("apngEncode.ts does not import pixi.js or sceneIR in any form", () => {
    expect(apngEncodeSource).toContain("export function encodeApng");
    expect(importsModule(apngEncodeSource, "pixi\\.js")).toBe(false);
    expect(importsModule(apngEncodeSource, "sceneIR")).toBe(false);
  });

  /**
   * The rest of spec §7's `apngEncode.ts` row: "nothing from the app" and
   * "must not import ... the DOM" (final review M-5). The muxer takes PNG
   * bytes and returns APNG bytes, so it needs no import of any kind, and
   * its code names no DOM global. Checked on comment-stripped source, so
   * prose that explains the rule cannot trip it. The landmark is the
   * function's last statement, so a stripper that ran off the rails
   * mid-file fails here rather than hiding code.
   */
  it("apngEncode.ts imports nothing, and its code names no DOM global", () => {
    const code = stripComments(apngEncodeSource);
    expect(code).toContain("return appendAll(parts);");
    expect(/(^|\n)\s*import\b/.test(code)).toBe(false);
    expect(/\bimport\s*\(/.test(code)).toBe(false);
    for (const global of ["document", "window", "HTMLCanvasElement"]) {
      expect(new RegExp(`\\b${global}\\b`).test(code), global).toBe(false);
    }
  });

  /**
   * Global constraint 6 / design §7's table, Task 7's `textOutline.ts`: it
   * gets what it knows about a text object as a `TextLayout` of plain
   * numbers, so it needs neither pixi.js nor the Scene IR. Paired with an
   * identity check for the same reason the rows above are.
   */
  it("textOutline.ts does not import pixi.js or sceneIR in any form", () => {
    expect(textOutlineSource).toContain("export async function createTextOutliner");
    expect(importsModule(textOutlineSource, "harfbuzzjs")).toBe(true);
    expect(importsModule(textOutlineSource, "pixi\\.js")).toBe(false);
    expect(importsModule(textOutlineSource, "sceneIR")).toBe(false);
  });

  it("lottiePipeline.ts reaches harfbuzzjs only through textOutline.ts", () => {
    expect(lottiePipelineSource).toContain("export async function collectTextLayouts");
    expect(importsModule(lottiePipelineSource, "textOutline")).toBe(true);
    expect(importsModule(lottiePipelineSource, "harfbuzzjs")).toBe(false);
  });

  /**
   * Spec §6.3/§7: `textOutline.ts` is the ONLY module that imports
   * harfbuzzjs. The two rows above name two files; this one reads every
   * `.ts`/`.tsx` file under `src/` through Vite's `import.meta.glob`, so a
   * third importer anywhere fails here. The count guard stops a glob that
   * silently matched nothing from passing.
   */
  it("no module under src/ but textOutline.ts imports harfbuzzjs", () => {
    const sources = import.meta.glob<string>("../../**/*.{ts,tsx}", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    const paths = Object.keys(sources);
    expect(paths.length).toBeGreaterThan(100);
    expect(paths).toContain("./textOutline.ts");
    const importers = paths.filter((path) => importsModule(sources[path], "harfbuzzjs"));
    expect(importers).toEqual(["./textOutline.ts"]);
  });

  it("matches a pixi.js export subpath, not just the bare specifier", () => {
    // The serious miss R21 names: pixi.js 8.16.0 declares 23 export
    // subpaths, so this is a real, compiling violation of "must not import
    // pixi.js in any form" -- not a hypothetical.
    expect(
      importsModule('import { Application } from "pixi.js/app";', "pixi\\.js"),
    ).toBe(true);
    expect(
      importsModule('import { Container } from "pixi.js/scene";', "pixi\\.js"),
    ).toBe(true);
  });

  it("matches a static import with a file extension after the fragment", () => {
    expect(
      importsModule('import { x } from "../ir/sceneIR.ts";', "sceneIR"),
    ).toBe(true);
    expect(
      importsModule('import { x } from "../ir/sceneIR.js";', "sceneIR"),
    ).toBe(true);
  });

  it("matches a dynamic import with a file extension after the fragment", () => {
    expect(
      importsModule('await import("../ir/sceneIR.ts");', "sceneIR"),
    ).toBe(true);
  });

  it("tells a static import of a module from a dynamic one", () => {
    const fragment = "videoPipeline";
    expect(staticallyImportsModule('import { runVideoExport } from "./videoPipeline";', fragment)).toBe(true);
    expect(staticallyImportsModule('import type { RunVideoExportOptions } from "./videoPipeline";', fragment)).toBe(true);
    expect(staticallyImportsModule('export { runVideoExport } from "./videoPipeline";', fragment)).toBe(true);
    expect(staticallyImportsModule('import "./videoPipeline";', fragment)).toBe(true);
    expect(staticallyImportsModule('const m = await import("./videoPipeline");', fragment)).toBe(false);
    expect(importsModule('const m = await import("./videoPipeline");', fragment)).toBe(true);
  });

  it("still returns false when the fragment is entirely absent", () => {
    expect(
      importsModule('import { x } from "../renderer/builder.ts";', "sceneIR"),
    ).toBe(false);
  });

  it("strips a line comment but not a `//` inside a string literal", () => {
    expect(stripComments('const a = 1; // __mareyExportVideo\nconst b = 2;')).toBe(
      "const a = 1; \nconst b = 2;",
    );
    expect(stripComments('const url = "https://example.com/__mareyExportVideo";')).toContain(
      "__mareyExportVideo",
    );
  });

  it("strips a block comment but not a `/*` inside a template literal", () => {
    expect(stripComments("const a = /* __mareyExportVideo */ 1;")).toBe("const a =   1;");
    expect(stripComments("const t = `/* __mareyExportVideo */`;")).toContain(
      "__mareyExportVideo",
    );
  });

  it("keeps code that follows a template literal nested inside a substitution", () => {
    // `TopBar.tsx:169`'s shape. A scanner that treats a backtick as toggling
    // one flag leaves template state inverted after this line and then
    // swallows, or fails to swallow, everything after it.
    const source = 'const c = `${a}${b ? ` ${d}` : ""}`;\nwindow.__mareyExportVideo();';
    expect(stripComments(source)).toContain("window.__mareyExportVideo();");
    expect(stripComments(source)).toContain('`${a}${b ? ` ${d}` : ""}`');
  });

  it("reads the file it claims to read", () => {
    // Without this, a typo in a specifier above would be a build-time
    // resolution failure (caught immediately, unlike the brief's
    // `readFileSync` version where a typo silently reads whatever the
    // miscomputed path happens to name) -- but it is still worth pinning
    // that each import is the module it claims to be, by a string only that
    // file contains, in case a future refactor renames the export. Kept
    // alongside the inlined identity checks above rather than removed: this
    // test pins each *source constant's* identity once; the inlined checks
    // above pin that each *individual test* consulted the right constant.
    // They catch different mutations.
    expect(videoEncodeSource).toContain("export async function encodeVideo");
    expect(videoContractSource).toContain("export function planVideo");
    expect(lottieEncodeSource).toContain("export function encodeLottie");
    expect(lottieGeometrySource).toContain("export function planLottie");
    expect(apngEncodeSource).toContain("export function encodeApng");
    expect(textOutlineSource).toContain("export async function createTextOutliner");
  });
});

/**
 * Task 5's R3, widened by Task 3 from video-only to both shipped pipelines:
 * `useExport.ts` (Task 3 generalised this from Phase 5B's video-only hook)
 * needs the same compile -> plan -> build -> sample -> rasterize/encode
 * pipelines `src/lib/devVideoSeam.ts` and `src/lib/devLottieSeam.ts` run,
 * but must not
 * reach either through its `window.__mareyExportVideo`/
 * `window.__mareyExportLottie` global (both dev-only, constant-folded out of
 * a production build) and must not import either dev seam itself (each dev
 * seam's own docstring is written for a Node harness, not a shipped button,
 * and importing one would pull its whole dev-seam shape -- base64 encoding,
 * reference-frame re-extraction, `window` global assignment -- into the
 * production bundle regardless of whether it is ever called).
 * `videoPipeline.ts`/`lottiePipeline.ts` are the extracted answers.
 *
 * Review (task-5-review.md, F2) found the first version of this guard only
 * covered `videoPipeline.ts` -- the file *least* likely to reach for the dev
 * seam, since it was written from scratch in this task by an author who had
 * just read the constraint. The two files that actually form the production
 * entry point -- `useExport.ts` and `TopBar.tsx` -- were unguarded, and
 * a future edit adding `window.__mareyExportVideo?.(...)` to either would
 * ship a button broken in production with every test green. Worse:
 * `importsModule` can never detect `window.__mareyExportVideo` at all,
 * because a global property read is not an import statement -- so the
 * `devVideoSeam`-import check alone cannot catch the specific mechanism the
 * brief forbids ("Do not call `window.__mareyExportVideo`"), regardless of
 * which file it is pointed at. Each guarded file below therefore gets BOTH
 * an import-based check (`devVideoSeam`/`devLottieSeam`, reusing
 * `importsModule`) and a plain substring check for each dev-seam global --
 * they catch different mistakes: importing the dev-only module (which would
 * also pull its whole seam shape into production regardless of whether it is
 * ever called) versus reaching through the global it installs.
 *
 * Both checks run against `stripComments(...)` output, not raw source. For
 * the dev-global checks that is mandatory, not tidiness: several of these
 * files document the prohibition in a docstring, so the raw-source version
 * of this guard failed on them (see `stripComments`). The dev-seam import
 * check is stripped for the same reason one step earlier -- `videoPipeline.ts`
 * already writes "read directly from `devVideoSeam.ts`'s `exportVideo`" in
 * prose, which today escapes `importsModule` only because the specifier is
 * in backticks rather than quotes. That is luck, not a property, and a guard
 * that goes RED on a comment edit trains people to weaken it.
 *
 * Each test re-asserts a code landmark taken from *after* its file's last
 * long comment, so the two things that would make these guards vacuous both
 * fail loudly: reading the wrong source constant, and a `stripComments` that
 * ran off the rails and deleted the code it was meant to search.
 *
 * `videoPipeline.ts`/`lottiePipeline.ts` legitimately import `pixi.js` and
 * `sceneIR`-adjacent renderer modules -- unlike the encoders, they are the
 * orchestration layer that builds the scene tree -- so none of these files
 * are checked against "must not import pixi.js"; that is a different
 * property, already covered for `videoContract.ts`/`videoEncode.ts`/
 * `lottieEncode.ts`/`lottieGeometry.ts` above.
 */
describe("export boundary — R3 shared pipelines and their production entry points", () => {
  it("videoPipeline.ts does not import devVideoSeam.ts, and does not reach __mareyExportVideo", () => {
    const code = stripComments(videoPipelineSource);
    expect(code).toContain("export async function runVideoExport");
    // Task 4 moved the teardown this landmark used to pin into
    // `rasterExport.ts` (see the retargeted `exportApp.test.ts` assertion,
    // and the `withRasterExport` guard below). This file's own
    // near-the-end landmark is now the lazy encode loop's own call.
    expect(code).toContain("return await encodeVideo(plan, rasterized(), {");
    expect(importsModule(code, "devVideoSeam")).toBe(false);
    expect(code).not.toContain("__mareyExportVideo");
  });

  it("lottiePipeline.ts does not import devLottieSeam.ts, and does not reach __mareyExportLottie", () => {
    const code = stripComments(lottiePipelineSource);
    expect(code).toContain("export async function runLottieExport");
    // Same Task 4 retargeting as videoPipeline.ts above: this file's own
    // teardown moved into `rasterExport.ts` too, so the near-the-end
    // landmark is now the encode call.
    expect(code).toContain("const doc: LottieDoc = encodeLottie(layers, frames, plan, {");
    expect(importsModule(code, "devLottieSeam")).toBe(false);
    expect(code).not.toContain("__mareyExportLottie");
  });

  /**
   * Task 5's new pipeline, same shape as the `videoPipeline.ts`/
   * `lottiePipeline.ts` guards above: built on `withRasterExport`, so it
   * must not reach `devApngSeam.ts` or its `__mareyExportApng` global.
   */
  it("apngPipeline.ts does not import devApngSeam.ts, and does not reach __mareyExportApng", () => {
    const code = stripComments(apngPipelineSource);
    expect(code).toContain("export async function runApngExport");
    expect(code).toContain("return encodeApng(pngs, { fps: plan.fps });");
    expect(importsModule(code, "devApngSeam")).toBe(false);
    expect(code).not.toContain("__mareyExportApng");
  });

  /**
   * Task 4: `pngPipeline.ts` is the newest of the four pipelines built on
   * `withRasterExport`, and the PNG sequence's own dev seam is
   * `devExportSeam.ts` rather than a `devPngSeam.ts` -- so "does not import
   * any dev seam" is checked against all four names here, the same breadth
   * the shared it.each table below gives the other three pipelines, rather
   * than against just one seam's name the way the apng/video/lottie checks
   * above are (each of those has its own differently-named seam file).
   */
  it("pngPipeline.ts does not import any dev seam, and does not reach a dev export global", () => {
    const code = stripComments(pngPipelineSource);
    expect(code).toContain("export async function runPngExport");
    for (const seam of ["devVideoSeam", "devLottieSeam", "devApngSeam", "devExportSeam"]) {
      expect(importsModule(code, seam), seam).toBe(false);
    }
    for (const global of ["__mareyExportVideo", "__mareyExportLottie", "__mareyExportApng", "__mareyExportPng"]) {
      expect(code, global).not.toContain(global);
    }
  });

  /**
   * Task 4's other half of the same property: `devExportSeam.ts` is the one
   * dev seam that is ALLOWED to know about its pipeline -- it is the harness
   * entry point, not a production module -- but it must *observe*
   * `runPngExport` rather than hold a second copy of the compile -> plan ->
   * build -> sample prefix `runPngExport` already runs. Before this task the
   * seam imported `rasterExport` directly and called `withRasterExport`
   * itself; this pins that it no longer does, the same "one orchestration
   * per export" property (global constraint 7) the pipelines' own tests
   * guard from the other side.
   */
  it("devExportSeam.ts imports pngPipeline and does not import rasterExport", () => {
    const code = stripComments(devExportSeamSource);
    expect(code).toContain("export function installExportSeam");
    expect(importsModule(code, "pngPipeline")).toBe(true);
    expect(importsModule(code, "rasterExport")).toBe(false);
  });

  /**
   * Task 4's new shared module: `videoPipeline.ts`, `lottiePipeline.ts`,
   * `apngPipeline.ts` and `devExportSeam.ts` are all built on
   * `withRasterExport` (`rasterExport.ts`), so a dev-seam import reaching in
   * through the one remaining copy of the compile -> plan -> build -> sample
   * prefix would defeat the whole point of extracting it (global constraint
   * 6's last row, design §7's table). `rasterExport.ts` has no reason to
   * reach any of the four dev-only globals either, since it is the shared
   * prefix, not an entry point -- checked for the same reason the entry
   * points above are, even though nothing currently calls through it that
   * way.
   */
  it("rasterExport.ts does not import any dev seam, and does not reach a dev export global", () => {
    const code = stripComments(rasterExportSource);
    expect(code).toContain("export async function withRasterExport");
    expect(importsModule(code, "devVideoSeam")).toBe(false);
    expect(importsModule(code, "devLottieSeam")).toBe(false);
    expect(importsModule(code, "devExportSeam")).toBe(false);
    expect(importsModule(code, "devApngSeam")).toBe(false);
    expect(code).not.toContain("__mareyExportVideo");
    expect(code).not.toContain("__mareyExportLottie");
    expect(code).not.toContain("__mareyExportPng");
    expect(code).not.toContain("__mareyExportApng");
  });

  /**
   * Spec §7's pipeline row: `lottiePipeline.ts`, `apngPipeline.ts`,
   * `videoPipeline.ts` and `rasterExport.ts` must not import "the dev seams".
   * That means all four, not only each pipeline's own. The tests above check
   * each pipeline against its own seam. That leaves, for example,
   * `videoPipeline.ts` importing `devApngSeam.ts` unguarded (final review
   * M-5). This row checks every pipeline against every seam and every
   * dev-only global. Each landmark is a line near the end of its own file,
   * so a swapped source constant or a stripper that stopped early fails here.
   */
  it.each([
    ["videoPipeline.ts", videoPipelineSource, "return await encodeVideo(plan, rasterized(), {"],
    ["lottiePipeline.ts", lottiePipelineSource, "const doc: LottieDoc = encodeLottie(layers, frames, plan, {"],
    ["apngPipeline.ts", apngPipelineSource, "return encodeApng(pngs, { fps: plan.fps });"],
    ["rasterExport.ts", rasterExportSource, "return await use({ ir, plan, app, root, frames, rasterize } as RasterizingExport);"],
    ["cPipeline.ts", cPipelineSource, "text: renderCHeader(layout, opts.identifier),"],
    // Not a pipeline: the CLI's export page (spec §4.2), which calls the
    // four pipelines above and must reach no dev seam for the same reason.
    ["exportPage/main.ts", exportPageMainSource, EXPORT_PAGE_LANDMARK],
  ])("%s imports none of the four dev seams and reaches none of their globals", (_name, source, landmark) => {
    const code = stripComments(source);
    expect(code).toContain(landmark);
    for (const seam of ["devVideoSeam", "devLottieSeam", "devApngSeam", "devExportSeam"]) {
      expect(importsModule(code, seam), seam).toBe(false);
    }
    for (const global of ["__mareyExportVideo", "__mareyExportLottie", "__mareyExportApng", "__mareyExportPng"]) {
      expect(code, global).not.toContain(global);
    }
  });

  it("useExport.ts does not import any dev seam, and does not reach a dev export global", () => {
    const code = stripComments(useExportSource);
    expect(code).toContain("export function useExport");
    expect(code).toContain('await import("../compiler/export/videoPipeline")');
    expect(code).toContain('await import("../compiler/export/lottiePipeline")');
    expect(code).toContain('await import("../compiler/export/apngPipeline")');
    expect(importsModule(code, "devVideoSeam")).toBe(false);
    expect(importsModule(code, "devLottieSeam")).toBe(false);
    expect(importsModule(code, "devApngSeam")).toBe(false);
    expect(code).not.toContain("__mareyExportVideo");
    expect(code).not.toContain("__mareyExportLottie");
    expect(code).not.toContain("__mareyExportApng");
  });

  it("useExport.ts loads videoPipeline, lottiePipeline and apngPipeline only through a dynamic import()", () => {
    // Whole-branch review M-3, ruling R49. The dynamic import is why
    // mediabunny and the rest of the export path live in a click-loaded
    // chunk instead of the entry chunk every visitor downloads (+283,561
    // bytes measured in Task 5). A static import added beside the dynamic
    // one compiles, works, and silently undoes that. Task 3 widened this
    // from "tells a static import of videoPipeline" to both pipelines the
    // hook loaded then; Task 5 widens it again to all three.
    const code = stripComments(useExportSource);
    expect(code).toContain('await import("../compiler/export/videoPipeline")');
    expect(code).toContain('await import("../compiler/export/lottiePipeline")');
    expect(code).toContain('await import("../compiler/export/apngPipeline")');
    expect(staticallyImportsModule(code, "videoPipeline")).toBe(false);
    expect(staticallyImportsModule(code, "lottiePipeline")).toBe(false);
    expect(staticallyImportsModule(code, "apngPipeline")).toBe(false);
  });

  it("TopBar.tsx does not import any dev seam, and does not reach a dev export global", () => {
    const code = stripComments(topBarSource);
    expect(code).toContain("export const TopBar");
    expect(code).toContain("handleExportClick(option.kind)");
    expect(code).toContain('kind: "webm"');
    expect(code).toContain('kind: "apng"');
    expect(importsModule(code, "devVideoSeam")).toBe(false);
    expect(importsModule(code, "devLottieSeam")).toBe(false);
    expect(importsModule(code, "devApngSeam")).toBe(false);
    expect(code).not.toContain("__mareyExportVideo");
    expect(code).not.toContain("__mareyExportLottie");
    expect(code).not.toContain("__mareyExportApng");
  });
});

/**
 * Every module specifier `code` names, in each form `importsModule` matches:
 * `import ... from "X"`, `import type ... from "X"`, `export ... from "X"`,
 * a bare `import "X"`, and a dynamic `import("X")`. Run it on
 * `stripComments` output, so prose naming a module is not read as an import.
 */
function importSpecifiers(code: string): string[] {
  const pattern = /(?:\bfrom\s+|\bimport\s+|\bimport\s*\(\s*)["']([^"']+)["']/g;
  return [...code.matchAll(pattern)].map((match) => match[1]);
}

/** A `/`-separated path with its `.` and `..` segments folded away. */
function normalizePath(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && out.length > 0 && out[out.length - 1] !== "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

/**
 * Every `.ts`/`.tsx` file under `src/`, keyed by its path from the repository
 * root (`src/exportPage/main.ts`). `import.meta.glob` keys paths relative to
 * this file, so a sibling is `./x.ts` and the export page is
 * `../../exportPage/main.ts`; re-rooting them gives one spelling per file,
 * which is what resolving an import against them needs.
 */
function sourcesByPath(): Map<string, string> {
  const sources = import.meta.glob<string>("../../**/*.{ts,tsx}", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  return new Map(
    Object.entries(sources).map(([key, source]) => [normalizePath(`src/compiler/export/${key}`), source]),
  );
}

/**
 * Every path `entry` reaches through relative imports, followed transitively
 * and in every import form (a dynamic `import()` loads its module too),
 * including `entry` itself. A relative specifier resolves the way this
 * repository writes them: extensionless, `.ts`, `.tsx`, or a directory's
 * `index`. One that names no source file (a stylesheet, say) is still
 * returned, as its resolved path, so a check on *where* a path lives sees it;
 * it is just not walked. Package specifiers (`pixi.js`) are not paths under
 * `src/` and are skipped.
 */
function reachableFrom(entry: string, sources: ReadonlyMap<string, string>): Set<string> {
  const reached = new Set<string>();
  const pending = [entry];
  while (pending.length > 0) {
    const path = pending.pop()!;
    if (reached.has(path)) continue;
    reached.add(path);
    const source = sources.get(path);
    if (source === undefined) continue;
    const dir = path.slice(0, path.lastIndexOf("/"));
    for (const specifier of importSpecifiers(stripComments(source))) {
      if (!specifier.startsWith(".")) continue;
      const base = normalizePath(`${dir}/${specifier.split("?")[0]}`);
      const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
      pending.push(candidates.find((candidate) => sources.has(candidate)) ?? base);
    }
  }
  return reached;
}

/**
 * Phase 6's export page (spec §4.2, §11): the page `marey export` loads in
 * headless Chromium to run the shipped pipelines with no UI. The website
 * redesign must not be able to break it, so nothing it loads may come from
 * the app's UI, and nothing it loads may be a dev seam, which production
 * builds drop. It calls the pipelines and holds no orchestration of its own
 * (ruling R45), and the Node CLI imports its request/result protocol too, so
 * the protocol module must stay free of imports and of the DOM.
 */
describe("export boundary — the CLI export page", () => {
  /**
   * Transitive, not just `main.ts`'s own import lines: a UI module reached
   * through a pipeline would put the UI in the page's bundle just as surely
   * as a direct import would, and "a UI change can't reach it" is a claim
   * about the whole graph. The expected modules are checked first, so a walk
   * that stopped early (a resolver that misread the specifiers) fails here
   * rather than reporting an empty, clean graph.
   */
  it("nothing main.ts loads, directly or transitively, is a dev seam or lives under src/components/, src/hooks/ or src/store/", () => {
    const sources = sourcesByPath();
    expect(sources.get("src/exportPage/main.ts")).toBe(exportPageMainSource);
    const reached = reachableFrom("src/exportPage/main.ts", sources);
    for (const expected of [
      "src/exportPage/protocol.ts",
      "src/compiler/export/pngPipeline.ts",
      "src/compiler/export/apngPipeline.ts",
      "src/compiler/export/videoPipeline.ts",
      "src/compiler/export/lottiePipeline.ts",
      "src/compiler/export/cPipeline.ts",
      "src/compiler/export/cHeader.ts",
      "src/compiler/export/rasterExport.ts",
      "src/compiler/export/textOutline.ts",
      "src/compiler/renderer/frameSampler.ts",
    ]) {
      expect(reached, expected).toContain(expected);
    }
    const offending = [...reached].filter(
      (path) => /^src\/(components|hooks|store)\//.test(path) || /^src\/lib\/dev\w*Seam(\.tsx?)?$/.test(path),
    );
    expect(offending).toEqual([]);
  });

  /**
   * An allowlist rather than a denylist: the page may import the five
   * pipelines' entry points, `hashFrames`, and its own protocol, and nothing
   * else. So `rasterExport.ts` (whose `withRasterExport` would let the page
   * hold a second copy of the orchestration, R45), a pipeline's other exports
   * (`lottiePipeline.ts`'s `collectTextLayouts`), and any module not listed
   * here all fail, each by name.
   */
  it("main.ts reaches the pipelines only through runPngExport, runApngExport, runVideoExport, runLottieExport and runCExport, and never imports rasterExport", () => {
    const code = stripComments(exportPageMainSource);
    expect(code).toContain(EXPORT_PAGE_LANDMARK);
    expect(importsModule(code, "rasterExport")).toBe(false);
    const entryPoints: Record<string, string> = {
      "../compiler/export/pngPipeline": "runPngExport",
      "../compiler/export/apngPipeline": "runApngExport",
      "../compiler/export/videoPipeline": "runVideoExport",
      "../compiler/export/lottiePipeline": "runLottieExport",
      "../compiler/export/cPipeline": "runCExport",
    };
    expect(importSpecifiers(code).sort()).toEqual(
      [...Object.keys(entryPoints), "../compiler/export/frameHash", "./protocol"].sort(),
    );
    for (const [specifier, entryPoint] of Object.entries(entryPoints)) {
      const clause = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*["']${specifier}["']`).exec(code);
      const names = clause?.[1].split(",").map((name) => name.trim()).filter(Boolean);
      expect(names, specifier).toEqual([entryPoint]);
      expect(new RegExp(`\\b${entryPoint}\\(`).test(code), `${entryPoint} is called`).toBe(true);
    }
  });

  it("protocol.ts imports nothing, and its code names no DOM global", () => {
    const code = stripComments(exportPageProtocolSource);
    expect(code).toContain("return btoa(binary);");
    expect(code).toContain('export const EXPORT_ORIGIN = "https://marey.export";');
    expect(importSpecifiers(code)).toEqual([]);
    expect(/(^|\n)\s*import\b/.test(code)).toBe(false);
    for (const global of ["document", "window", "fetch", "HTMLCanvasElement"]) {
      expect(new RegExp(`\\b${global}\\b`).test(code), global).toBe(false);
    }
  });

  it("importSpecifiers reads every import form, and reachableFrom follows and resolves them", () => {
    expect(
      importSpecifiers(
        'import { a } from "./a";\nimport type { B } from "../b.ts";\nexport { c } from "./c";\nimport "./d.scss";\nconst e = await import("./e");',
      ),
    ).toEqual(["./a", "../b.ts", "./c", "./d.scss", "./e"]);
    const sources = new Map([
      ["src/x/entry.ts", 'import { a } from "./a";\nimport "../y/style.scss";\nimport { p } from "pixi.js";'],
      ["src/x/a.ts", 'const m = await import("../y");'],
      ["src/y/index.ts", 'export { z } from "./z";'],
      ["src/y/z.tsx", ""],
    ]);
    expect([...reachableFrom("src/x/entry.ts", sources)].sort()).toEqual([
      "src/x/a.ts",
      "src/x/entry.ts",
      "src/y/index.ts",
      "src/y/style.scss",
      "src/y/z.tsx",
    ]);
  });
});
