export function readFontMetrics(bytes: ArrayBuffer | Uint8Array): {
  unitsPerEm: number;
  advances: Map<number, number>;
};
export function groupAdvances(advances: Map<number, number>): Array<[number, number[]]>;
