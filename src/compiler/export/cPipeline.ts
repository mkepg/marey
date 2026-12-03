import type { MotionMode } from "../compileSource";
import type { FrameSnapshot } from "../renderer/frameSampler";
import { cHeaderCounts, layoutCScene, renderCHeader, type CHeaderCounts } from "./cHeader";
import { withRasterExport } from "./rasterExport";

/** Optional observation points, as `LottieExportObserver` has. */
export interface CExportObserver {
  /** Called once with the sampler's own output, in the sampler's order. */
  readonly onSampled?: (frames: ReadonlyArray<FrameSnapshot>) => void;
}

export interface RunCExportOptions {
  readonly source: string;
  /** String and colour `let` values set from outside the source. */
  readonly values?: Readonly<Record<string, string>>;
  /** `reduced` exports the reduced-motion variant; omitted, the scene as written. */
  readonly motion?: MotionMode;
  readonly fps: number;
  /** Explicit export bound in seconds. Overrides the scene's own duration. */
  readonly durationSeconds?: number;
  /** The header's scene identifier, from the output file's name (`cIdentifier`). */
  readonly identifier: string;
  readonly observer?: CExportObserver;
}

export interface CExport {
  /** The header's text. */
  readonly text: string;
  readonly counts: CHeaderCounts;
  readonly fps: number;
  readonly frameCount: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Compile, plan, build, sample, write the C header: the whole `--format c`
 * path (Phase 10D spec §2), on `withRasterExport`'s prefix like every other
 * format, so the frames hash the CLI prints and the tracks the header holds
 * come from one simulation. A scene without physics needs no frames, but is
 * sampled all the same, so its export reports the hash the C runtime is
 * checked against.
 */
export async function runCExport(opts: RunCExportOptions): Promise<CExport> {
  const observer = opts.observer ?? {};
  return withRasterExport(
    {
      source: opts.source,
      values: opts.values,
      motion: opts.motion,
      fps: opts.fps,
      durationSeconds: opts.durationSeconds,
    },
    async ({ ir, plan, frames }) => {
      observer.onSampled?.(frames);
      const layout = layoutCScene(ir, plan, frames);
      return {
        text: renderCHeader(layout, opts.identifier),
        counts: cHeaderCounts(layout),
        fps: plan.fps,
        frameCount: plan.frameCount,
        width: ir.width,
        height: ir.height,
      };
    },
  );
}
