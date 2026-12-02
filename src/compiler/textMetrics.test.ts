import { beforeAll, describe, it, expect } from "vitest";
import fontDataUrl from "../../public/fonts/JetBrainsMono-Regular.ttf?inline";
import { groupAdvances, readFontMetrics } from "../../tools/text-metrics/readFontMetrics.mjs";
import { createTextOutliner, canvasWhitespace, type TextOutliner } from "./export/textOutline";
import { compileSource } from "./compileSource";
import { ADVANCE_GROUPS, UNITS_PER_EM, measureText } from "./textMetrics";

function decodeDataUrl(url: string): ArrayBuffer {
  const base64 = url.slice(url.indexOf(",") + 1);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

const fontBytes = decodeDataUrl(fontDataUrl);

/** Every tracked first-party scene, as source text (the closed frame-hash test's pattern). */
const SOURCES: Record<string, string> = import.meta.glob(
  [
    "../../**/*.marey",
    "!../../node_modules/**",
    "!../../dist/**",
    "!../../.*/**",
    "!../../demo/**",
  ],
  { query: "?raw", import: "default", eager: true },
);

describe("the committed advance table", () => {
  it("equals the table re-derived from the font file", () => {
    const { unitsPerEm, advances } = readFontMetrics(fontBytes);
    expect(UNITS_PER_EM).toBe(unitsPerEm);
    expect(ADVANCE_GROUPS.map(([a, r]) => [a, [...r]])).toEqual(groupAdvances(advances));
  });

  it("measures an ASCII line as characters times the advance", () => {
    // JetBrains Mono is monospaced: 600 units per cell at 1000 units per em.
    expect(measureText("hello", 100)).toEqual({ width: 5 * 60 });
    expect(measureText("", 100)).toEqual({ width: 0 });
  });

  it("folds tab, newline, form feed and carriage return to a space", () => {
    expect(measureText("a\tb\nc\fd\re", 10)).toEqual(measureText("a b c d e", 10));
  });

  it("counts a code point once, not its UTF-16 units", () => {
    // U+27F5 is covered at 1200 units; it is one code point.
    expect(measureText("⟵", 10)).toEqual({ width: 12 });
  });

  it("names each uncovered character once, in first-seen order", () => {
    expect(measureText("a你b好你", 10)).toEqual({ missing: ["你", "好"] });
  });
});

describe("the measurement equals what is drawn", () => {
  let outliner: TextOutliner;
  beforeAll(async () => {
    outliner = await createTextOutliner(fontBytes);
  });

  const { advances } = readFontMetrics(fontBytes);

  /** The `hmtx` sum for a line the canvas would draw: folded, then summed per code point. */
  function hmtxSum(line: string): number {
    let total = 0;
    for (const ch of canvasWhitespace(line)) total += advances.get(ch.codePointAt(0) as number) as number;
    return total;
  }

  const shapedSum = (line: string) =>
    outliner.shapeLine(line).reduce((sum, g) => sum + g.xAdvance, 0);

  const PROBES = [
    "->", "==", "!=", "===", "www", "fi", "AV", "To",
    // ligature-heavy and multi-cell lines
    "=> <= >= <-> -->", "/* */ // && || ::", "⟵ ⟶ ⟷",
    // a combining mark composes with its base under `ccmp`
    "é ä",
    "a\tb\nc",
  ];

  function sceneTexts(): string[] {
    const texts = new Set<string>();
    for (const source of Object.values(SOURCES)) {
      const outcome = compileSource(source);
      if (!outcome.ok || !outcome.ir) continue;
      for (const node of Object.values(outcome.ir.registry)) {
        if (node.props.kind === "text") texts.add(node.props.content);
      }
    }
    return [...texts];
  }

  it("shapes every tracked scene's text and every probe to exactly the hmtx sum", () => {
    const inputs = [...sceneTexts(), ...PROBES];
    expect(inputs.length).toBeGreaterThan(PROBES.length);
    const mismatches = inputs
      .filter((line) => shapedSum(line) !== hmtxSum(line))
      .map((line) => ({ line, shaped: shapedSum(line), hmtx: hmtxSum(line) }));
    expect(mismatches).toEqual([]);
  });

  it("measureText agrees with the shaper at a real size", () => {
    for (const line of PROBES) {
      expect(measureText(line, 48)).toEqual({ width: (shapedSum(line) * 48) / outliner.upem });
    }
  });
});
