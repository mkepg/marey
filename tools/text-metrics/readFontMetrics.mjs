/**
 * Reads the two things the compiler's text measurement needs out of a
 * TrueType file: `head.unitsPerEm` and, for every code point the `cmap`
 * covers, that glyph's `hmtx` advance. Shared by `generate.mjs`, which writes
 * `src/compiler/textMetrics.ts`, and by `textMetrics.test.ts`, which re-reads
 * the font and fails if the committed table differs. It lives here, not in
 * `src/compiler`, so the compiler bundle never carries a font parser.
 *
 * Supports cmap subtables of format 4 and 12, which is every Unicode subtable
 * JetBrains Mono ships. Format 12 (full Unicode) wins when present.
 */

/**
 * @param {ArrayBuffer | Uint8Array} bytes
 * @returns {{ unitsPerEm: number, advances: Map<number, number> }}
 */
export function readFontMetrics(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);

  const numTables = dv.getUint16(4);
  /** @type {Record<string, { offset: number, length: number }>} */
  const tables = {};
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(u8[rec], u8[rec + 1], u8[rec + 2], u8[rec + 3]);
    tables[tag] = { offset: dv.getUint32(rec + 8), length: dv.getUint32(rec + 12) };
  }
  for (const need of ["head", "hhea", "hmtx", "cmap", "maxp"]) {
    if (!tables[need]) throw new Error(`font has no '${need}' table`);
  }

  const unitsPerEm = dv.getUint16(tables.head.offset + 18);
  const numberOfHMetrics = dv.getUint16(tables.hhea.offset + 34);
  const numGlyphs = dv.getUint16(tables.maxp.offset + 4);

  const hmtx = tables.hmtx.offset;
  /** @param {number} gid */
  const advanceOf = (gid) => dv.getUint16(hmtx + 4 * Math.min(gid, numberOfHMetrics - 1));

  // Pick the cmap subtable: format 12 first, then format 4.
  const cmap = tables.cmap.offset;
  const count = dv.getUint16(cmap + 2);
  let chosen = -1;
  let chosenFormat = 0;
  for (let i = 0; i < count; i++) {
    const rec = cmap + 4 + i * 8;
    const platform = dv.getUint16(rec);
    const encoding = dv.getUint16(rec + 2);
    const offset = cmap + dv.getUint32(rec + 4);
    const format = dv.getUint16(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    if (format === 12 && chosenFormat !== 12) { chosen = offset; chosenFormat = 12; }
    else if (format === 4 && chosenFormat === 0) { chosen = offset; chosenFormat = 4; }
  }
  if (chosen < 0) throw new Error("font has no Unicode cmap subtable of format 4 or 12");

  /** @type {Map<number, number>} code point -> glyph id */
  const glyphs = new Map();
  if (chosenFormat === 12) {
    const groups = dv.getUint32(chosen + 12);
    for (let g = 0; g < groups; g++) {
      const rec = chosen + 16 + g * 12;
      const start = dv.getUint32(rec);
      const end = dv.getUint32(rec + 4);
      const firstGlyph = dv.getUint32(rec + 8);
      for (let cp = start; cp <= end; cp++) glyphs.set(cp, firstGlyph + (cp - start));
    }
  } else {
    const segX2 = dv.getUint16(chosen + 6);
    const segCount = segX2 / 2;
    const endCodes = chosen + 14;
    const startCodes = endCodes + segX2 + 2;
    const idDeltas = startCodes + segX2;
    const idRangeOffsets = idDeltas + segX2;
    for (let s = 0; s < segCount; s++) {
      const end = dv.getUint16(endCodes + 2 * s);
      const start = dv.getUint16(startCodes + 2 * s);
      const delta = dv.getInt16(idDeltas + 2 * s);
      const rangeOffsetAt = idRangeOffsets + 2 * s;
      const rangeOffset = dv.getUint16(rangeOffsetAt);
      for (let cp = start; cp <= end; cp++) {
        if (cp === 0xffff) continue;
        let gid;
        if (rangeOffset === 0) {
          gid = (cp + delta) & 0xffff;
        } else {
          const at = rangeOffsetAt + rangeOffset + 2 * (cp - start);
          const raw = dv.getUint16(at);
          gid = raw === 0 ? 0 : (raw + delta) & 0xffff;
        }
        if (gid !== 0) glyphs.set(cp, gid);
      }
    }
  }

  /** @type {Map<number, number>} */
  const advances = new Map();
  for (const [cp, gid] of glyphs) {
    if (gid >= numGlyphs) continue;
    advances.set(cp, advanceOf(gid));
  }
  return { unitsPerEm, advances };
}

/**
 * Groups covered code points by advance into ascending inclusive ranges:
 * `[[advance, [start, end, start, end, ...]], ...]`, advances ascending.
 *
 * @param {Map<number, number>} advances
 * @returns {Array<[number, number[]]>}
 */
export function groupAdvances(advances) {
  /** @type {Map<number, number[]>} */
  const byAdvance = new Map();
  for (const cp of [...advances.keys()].sort((a, b) => a - b)) {
    const adv = /** @type {number} */ (advances.get(cp));
    let ranges = byAdvance.get(adv);
    if (!ranges) { ranges = []; byAdvance.set(adv, ranges); }
    const n = ranges.length;
    if (n > 0 && ranges[n - 1] === cp - 1) ranges[n - 1] = cp;
    else ranges.push(cp, cp);
  }
  return [...byAdvance.entries()].sort((a, b) => a[0] - b[0]);
}
