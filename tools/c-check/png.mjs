/**
 * A strict PNG reader and a small writer, on Node's `zlib` only.
 *
 * `decodePng` is the round trip's reference for `runtime/c/marey_png.c`, so
 * it shares no code with it and checks everything a reader can: the
 * signature, every chunk's CRC-32 (`zlib.crc32`), the IHDR fields, the
 * zlib stream (`inflateSync` verifies its Adler-32), the decompressed
 * length, and every row's filter. It reads 8-bit RGB and RGBA without
 * interlace, which covers what the C writer and the browser's PNG export
 * write, and throws on anything else rather than guessing.
 *
 * `encodePng` writes RGBA with zlib compression, for the pixel check's
 * diff images.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Decodes a PNG to `{ width, height, rgba }`, `rgba` a Buffer of width * height * 4 bytes. */
export function decodePng(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.byteLength < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new Error("png: bad signature");
  let at = 8;
  let header = null;
  let ended = false;
  const idat = [];
  while (at < buf.byteLength) {
    if (at + 12 > buf.byteLength) throw new Error("png: truncated chunk");
    const length = buf.readUInt32BE(at);
    const type = buf.subarray(at + 4, at + 8).toString("latin1");
    if (at + 12 + length > buf.byteLength) throw new Error(`png: ${type} runs past the end`);
    const body = buf.subarray(at + 8, at + 8 + length);
    const stored = buf.readUInt32BE(at + 8 + length);
    const computed = crc32(buf.subarray(at + 4, at + 8 + length));
    if (stored !== computed) {
      throw new Error(`png: ${type} CRC ${stored.toString(16).padStart(8, "0")}, computed ${computed.toString(16).padStart(8, "0")}`);
    }
    if (type === "IHDR") {
      if (length !== 13) throw new Error("png: IHDR is not 13 bytes");
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        depth: body[8],
        color: body[9],
        compression: body[10],
        filter: body[11],
        interlace: body[12],
      };
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") {
      ended = true;
      at += 12 + length;
      break;
    }
    at += 12 + length;
  }
  if (header === null) throw new Error("png: no IHDR");
  if (!ended) throw new Error("png: no IEND");
  if (at !== buf.byteLength) throw new Error("png: bytes after IEND");
  const { width, height } = header;
  if (width === 0 || height === 0) throw new Error("png: empty image");
  if (header.depth !== 8 || (header.color !== 2 && header.color !== 6) || header.compression !== 0 || header.filter !== 0 || header.interlace !== 0) {
    throw new Error(`png: unsupported format ${JSON.stringify(header)}`);
  }
  const bpp = header.color === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.byteLength !== height * (stride + 1)) {
    throw new Error(`png: ${raw.byteLength} bytes of image data, expected ${height * (stride + 1)}`);
  }
  const rows = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    if (filter > 4) throw new Error(`png: row ${y} has filter ${filter}`);
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? rows[y * stride + i - bpp] : 0;
      const b = y > 0 ? rows[(y - 1) * stride + i] : 0;
      const c = i >= bpp && y > 0 ? rows[(y - 1) * stride + i - bpp] : 0;
      let predictor = 0;
      if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rows[y * stride + i] = (src[i] + predictor) & 0xff;
    }
  }
  if (bpp === 4) return { width, height, rgba: rows };
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = rows[i * 3];
    rgba[i * 4 + 1] = rows[i * 3 + 1];
    rgba[i * 4 + 2] = rows[i * 3 + 2];
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
}

function chunk(type, body) {
  const out = Buffer.alloc(12 + body.byteLength);
  out.writeUInt32BE(body.byteLength, 0);
  out.write(type, 4, "latin1");
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.byteLength)), 8 + body.byteLength);
  return out;
}

/** Encodes width * height RGBA pixels as a PNG, compressed. */
export function encodePng(rgba, width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
