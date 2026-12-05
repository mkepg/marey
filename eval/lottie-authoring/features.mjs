// Pixel features for judging Lottie renders. Plain ESM with no imports so the
// same file runs in a browser page and in Node tests.

/** Coverage residual, in 8-bit units: a pixel further than this from the
 *  line between background and colour is not that colour. */
const RESIDUAL = 24;
/** Smallest component kept, in pixels. */
const MIN_AREA = 20;

/** @typedef {[number, number, number]} RGB */
/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Box */

/**
 * Composite straight-alpha RGBA over an opaque background.
 * @param {Uint8ClampedArray} rgba
 * @param {RGB} bg
 * @returns {Uint8ClampedArray} RGBA with every alpha 255
 */
export function compositeOver(rgba, bg) {
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    for (let k = 0; k < 3; k++) out[i + k] = Math.round(rgba[i + k] * a + bg[k] * (1 - a));
    out[i + 3] = 255;
  }
  return out;
}

/**
 * Per-pixel coverage of one colour over the background, 0 where the pixel
 * is not on the background-to-colour line.
 * @returns {Float32Array}
 */
function coverage(rgba, n, bg, c) {
  const dr = c[0] - bg[0], dg = c[1] - bg[1], db = c[2] - bg[2];
  const len2 = dr * dr + dg * dg + db * db;
  const alpha = new Float32Array(n);
  if (len2 === 0) return alpha;
  for (let i = 0; i < n; i++) {
    const pr = rgba[i * 4] - bg[0], pg = rgba[i * 4 + 1] - bg[1], pb = rgba[i * 4 + 2] - bg[2];
    const a = Math.min(1, Math.max(0, (pr * dr + pg * dg + pb * db) / len2));
    const er = pr - a * dr, eg = pg - a * dg, eb = pb - a * db;
    if (Math.sqrt(er * er + eg * eg + eb * eb) <= RESIDUAL) alpha[i] = a;
  }
  return alpha;
}

/** 4-connected components of the mask by iterative flood fill. */
function components(alpha, width, height) {
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const found = [];
  for (let start = 0; start < alpha.length; start++) {
    if (seen[start] || alpha[start] < 0.5) continue;
    let sp = 0;
    stack[sp++] = start;
    seen[start] = 1;
    let area = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    let minX = width, minY = height, maxX = -1, maxY = -1;
    while (sp > 0) {
      const i = stack[--sp];
      const x = i % width, y = (i - x) / width;
      const px = x + 0.5, py = y + 0.5;
      area++; sx += px; sy += py; sxx += px * px; syy += py * py; sxy += px * py;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && !seen[i - 1] && alpha[i - 1] >= 0.5) { seen[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < width - 1 && !seen[i + 1] && alpha[i + 1] >= 0.5) { seen[i + 1] = 1; stack[sp++] = i + 1; }
      if (y > 0 && !seen[i - width] && alpha[i - width] >= 0.5) { seen[i - width] = 1; stack[sp++] = i - width; }
      if (y < height - 1 && !seen[i + width] && alpha[i + width] >= 0.5) { seen[i + width] = 1; stack[sp++] = i + width; }
    }
    if (area < MIN_AREA) continue;
    const cx = sx / area, cy = sy / area;
    const m20 = sxx / area - cx * cx, m02 = syy / area - cy * cy, m11 = sxy / area - cx * cy;
    let orientation = (0.5 * Math.atan2(2 * m11, m20 - m02) * 180) / Math.PI;
    if (orientation <= -90) orientation += 180;
    found.push({ area, cx, cy, box: { minX, minY, maxX: maxX + 1, maxY: maxY + 1 }, orientation });
  }
  return found;
}

/**
 * @param {Uint8ClampedArray} rgba composited, alpha 255 everywhere
 * @param {number} width
 * @param {number} height
 * @param {{ background: RGB, colours: Record<string, RGB>,
 *   regions?: { name: string, colour: string, box: Box }[],
 *   points?: { name: string, at: [number, number] }[] }} spec
 */
export function extractFeatures(rgba, width, height, spec) {
  const n = width * height;
  const bg = spec.background;
  const colours = {};
  const alphas = {};
  for (const [name, c] of Object.entries(spec.colours)) {
    const alpha = coverage(rgba, n, bg, c);
    alphas[name] = alpha;
    let ink = 0;
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let i = 0; i < n; i++) {
      ink += alpha[i];
      if (alpha[i] >= 0.5) {
        const x = i % width, y = (i - x) / width;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    colours[name] = {
      ink,
      box: maxX < 0 ? null : { minX, minY, maxX: maxX + 1, maxY: maxY + 1 },
      components: components(alpha, width, height),
    };
  }

  const regions = {};
  for (const r of spec.regions ?? []) {
    const alpha = alphas[r.colour];
    let sum = 0, count = 0;
    for (let y = Math.max(0, r.box.minY); y < Math.min(height, r.box.maxY); y++) {
      for (let x = Math.max(0, r.box.minX); x < Math.min(width, r.box.maxX); x++) {
        sum += alpha[y * width + x];
        count++;
      }
    }
    regions[r.name] = count === 0 ? 0 : sum / count;
  }

  const points = {};
  for (const p of spec.points ?? []) {
    const i = (p.at[1] * width + p.at[0]) * 4;
    points[p.name] = [rgba[i], rgba[i + 1], rgba[i + 2]];
  }

  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let i = 0; i < n; i++) {
    if (
      Math.abs(rgba[i * 4] - bg[0]) > RESIDUAL ||
      Math.abs(rgba[i * 4 + 1] - bg[1]) > RESIDUAL ||
      Math.abs(rgba[i * 4 + 2] - bg[2]) > RESIDUAL
    ) {
      const x = i % width, y = (i - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const nonBgBox = maxX < 0 ? null : { minX, minY, maxX: maxX + 1, maxY: maxY + 1 };

  return { colours, regions, points, nonBgBox };
}
