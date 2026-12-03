export interface DecodedPng {
  width: number;
  height: number;
  /** width * height * 4 bytes, RGBA, rows top to bottom. */
  rgba: Buffer;
}
export function decodePng(bytes: Uint8Array): DecodedPng;
export function encodePng(rgba: Uint8Array, width: number, height: number): Buffer;
