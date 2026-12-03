/**
 * `runtime/c/marey_png.c` against a reader that shares no code with it
 * (`png.mjs`: Node's zlib inflates and checks the Adler-32, `zlib.crc32`
 * checks every chunk). A PNG the C program writes must decode to exactly the
 * bytes it was given.
 *
 * Without a C compiler these tests skip with a message; `MAREY_REQUIRE_CC=1`
 * makes a missing compiler fail instead.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RUNTIME_C_DIR, compileC, exeName, makeBuildDir, removeBuildDir, resolveCompiler } from "./cc.mjs";
import { decodePng, encodePng } from "./png.mjs";

const found = resolveCompiler();
if (!found.cc) process.stderr.write(`[c-check] PNG writer tests skipped: ${found.reason}\n`);

const DRIVER = fileURLToPath(new URL("./drivers/png_driver.c", import.meta.url));

/** The driver's image: png_driver.c's generator, byte for byte. */
function lcgImage(width: number, height: number, seed: number): Buffer {
  const out = Buffer.alloc(width * height * 4);
  let state = seed >>> 0;
  for (let i = 0; i < out.byteLength; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

let dir = "";
let exe = "";
let made = 0;

beforeAll(() => {
  if (!found.cc) return;
  dir = makeBuildDir("png");
  exe = compileC(found.cc, {
    sources: [DRIVER, join(RUNTIME_C_DIR, "marey_png.c")],
    output: join(dir, exeName("png_driver")),
  });
}, 60_000);

afterAll(() => {
  if (dir) removeBuildDir(dir);
});

/** Writes an image with the C program; returns the file's bytes and the size it predicted. */
function writeWithC(width: number, height: number, seed: number): { bytes: Buffer; predicted: number } {
  const out = join(dir, `img${made++}.png`);
  const r = spawnSync(exe, [String(width), String(height), String(seed), out], { encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  return { bytes: readFileSync(out), predicted: Number(r.stdout.trim()) };
}

/** The stored blocks' header bytes, walked from the IDAT's zlib stream: each block's BFINAL/BTYPE byte and LEN. */
function storedBlocks(bytes: Buffer): Array<{ head: number; len: number }> {
  const idatAt = bytes.indexOf("IDAT", 8, "latin1");
  const length = bytes.readUInt32BE(idatAt - 4);
  const z = bytes.subarray(idatAt + 4, idatAt + 4 + length);
  expect([z[0], z[1]]).toEqual([0x78, 0x01]);
  const blocks: Array<{ head: number; len: number }> = [];
  let at = 2;
  for (;;) {
    const head = z[at];
    const len = z.readUInt16LE(at + 1);
    expect(z.readUInt16LE(at + 3)).toBe(~len & 0xffff);
    blocks.push({ head, len });
    at += 5 + len;
    if (head & 1) break;
  }
  expect(at + 4).toBe(z.byteLength); // then only the Adler-32
  return blocks;
}

describe.skipIf(!found.cc)("marey_png.c", () => {
  // Sizes chosen for the stored-block boundaries: the raw stream is
  // height * (1 + 4 * width) bytes, and a stored block holds at most 65535.
  const cases: Array<[string, number, number, number]> = [
    ["one pixel", 1, 1, 0],
    ["an odd size", 37, 23, 1],
    ["exactly one full block (3 x 21845 bytes)", 5461, 3, 2],
    ["exactly two full blocks", 5461, 6, 3],
    ["two blocks, the last 2 bytes", 16384, 1, 4],
    ["several blocks (240200 bytes)", 300, 200, 5],
  ];

  it.each(cases)("a PNG the C program writes decodes to the identical RGBA buffer: %s", (_label, w, h, seed) => {
    const { bytes, predicted } = writeWithC(w, h, seed);
    const image = decodePng(bytes);
    expect([image.width, image.height]).toEqual([w, h]);
    expect(image.rgba.equals(lcgImage(w, h, seed))).toBe(true);
    expect(bytes.byteLength).toBe(predicted);
  });

  it("writes stored blocks of at most 65535 bytes, BFINAL on the last only", () => {
    const raw = 6 * (1 + 4 * 5461);
    const blocks = storedBlocks(writeWithC(5461, 6, 3).bytes);
    expect(blocks).toEqual([
      { head: 0, len: 65535 },
      { head: 1, len: 65535 },
    ]);
    expect(blocks.reduce((n, b) => n + b.len, 0)).toBe(raw);
    expect(storedBlocks(writeWithC(16384, 1, 4).bytes)).toEqual([
      { head: 0, len: 65535 },
      { head: 1, len: 2 },
    ]);
  });

  it("the reader it is checked by refuses a wrong CRC, a wrong Adler-32 and a changed pixel", () => {
    // The round trip is only as strong as this reader: it must notice each.
    const { bytes } = writeWithC(37, 23, 1);
    const idatAt = bytes.indexOf("IDAT", 8, "latin1");

    const badCrc = Buffer.from(bytes);
    badCrc[bytes.byteLength - 1] ^= 1; // IEND's CRC
    expect(() => decodePng(badCrc)).toThrow(/IEND CRC/);

    // A pixel byte changed inside the stored data, with the chunk's CRC
    // recomputed so that only the zlib stream's Adler-32 can catch it.
    const badAdler = Buffer.from(bytes);
    const length = bytes.readUInt32BE(idatAt - 4);
    badAdler[idatAt + 4 + 2 + 5 + 10] ^= 0x40;
    const fixed = encodeChunkCrc(badAdler, idatAt - 4, length);
    expect(() => decodePng(fixed)).toThrow(/incorrect data check/);

    // The same image with one pixel changed is not the same image.
    const image = decodePng(bytes);
    const other = Buffer.from(image.rgba);
    other[4 * 100 + 2] ^= 1;
    expect(image.rgba.equals(other)).toBe(false);
    expect(decodePng(encodePng(other, 37, 23)).rgba.equals(other)).toBe(true);
  });
});

/** Recomputes one chunk's CRC in place (the chunk starts at `at`, its body is `length` bytes). */
function encodeChunkCrc(bytes: Buffer, at: number, length: number): Buffer {
  // Every other byte stays as the C program wrote it.
  bytes.writeUInt32BE(crc32(bytes.subarray(at + 4, at + 8 + length)), at + 8 + length);
  return bytes;
}
