/**
 * The pixel metric of Phase 10D spec §5.3, fixed before any comparison was
 * made: a frame passes when at least 99% of its pixels are within 16/255 of
 * the reference on every channel. It must not move. A frame that fails is
 * reported with its numbers and its cause is found, never absorbed by a
 * looser metric.
 */

/** A channel is within tolerance when it differs by at most this many levels of 255. */
export const TOLERANCE = 16;
/** The fraction of a frame's pixels that must be within tolerance on every channel. */
export const PASS_FRACTION = 0.99;

/**
 * Compares two RGBA images of the same size. Returns the number of pixels
 * within tolerance on all four channels, the total, their fraction, the
 * largest difference on any channel of any pixel, and whether the frame
 * passes.
 */
export function comparePixels(reference, candidate) {
  if (reference.width !== candidate.width || reference.height !== candidate.height) {
    throw new Error(`sizes differ: ${reference.width}x${reference.height} and ${candidate.width}x${candidate.height}`);
  }
  const total = reference.width * reference.height;
  const a = reference.rgba;
  const b = candidate.rgba;
  let within = 0;
  let maxDiff = 0;
  for (let i = 0; i < total; i++) {
    let worst = 0;
    for (let ch = 0; ch < 4; ch++) {
      const d = Math.abs(a[i * 4 + ch] - b[i * 4 + ch]);
      if (d > worst) worst = d;
    }
    if (worst <= TOLERANCE) within++;
    if (worst > maxDiff) maxDiff = worst;
  }
  const fraction = within / total;
  return { within, total, fraction, maxDiff, pass: fraction >= PASS_FRACTION };
}

/**
 * Reported beside the metric, never part of it: how many of the reference's
 * pixels are not the background (its "ink"), and how many of those are
 * within tolerance. The metric counts every pixel, so a frame whose objects
 * cover less than 1% of it would pass with nothing drawn at all; this shows,
 * per frame, whether what was drawn matched.
 */
export function inkAgreement(reference, candidate, background) {
  const total = reference.width * reference.height;
  const br = (background >> 16) & 0xff;
  const bg = (background >> 8) & 0xff;
  const bb = background & 0xff;
  let ink = 0;
  let inkWithin = 0;
  for (let i = 0; i < total; i++) {
    const r = reference.rgba;
    if (r[i * 4] === br && r[i * 4 + 1] === bg && r[i * 4 + 2] === bb) continue;
    ink++;
    let worst = 0;
    for (let ch = 0; ch < 4; ch++) {
      const d = Math.abs(r[i * 4 + ch] - candidate.rgba[i * 4 + ch]);
      if (d > worst) worst = d;
    }
    if (worst <= TOLERANCE) inkWithin++;
  }
  return { ink, inkWithin, inkFraction: ink === 0 ? null : inkWithin / ink };
}

/**
 * A diff image: pixels outside tolerance in red, brighter the larger the
 * difference; the rest the reference, dimmed to a quarter, so the scene
 * stays recognisable.
 */
export function diffImage(reference, candidate) {
  const total = reference.width * reference.height;
  const out = Buffer.alloc(total * 4);
  for (let i = 0; i < total; i++) {
    let worst = 0;
    for (let ch = 0; ch < 4; ch++) {
      const d = Math.abs(reference.rgba[i * 4 + ch] - candidate.rgba[i * 4 + ch]);
      if (d > worst) worst = d;
    }
    if (worst > TOLERANCE) {
      out[i * 4] = 128 + Math.min(127, worst);
      out[i * 4 + 1] = 0;
      out[i * 4 + 2] = 0;
    } else {
      out[i * 4] = reference.rgba[i * 4] >> 2;
      out[i * 4 + 1] = reference.rgba[i * 4 + 1] >> 2;
      out[i * 4 + 2] = reference.rgba[i * 4 + 2] >> 2;
    }
    out[i * 4 + 3] = 255;
  }
  return { width: reference.width, height: reference.height, rgba: out };
}
