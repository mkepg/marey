export type RGB = [number, number, number];

/** `maxX` and `maxY` are exclusive, so width is `maxX - minX`. */
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Component {
  area: number;
  cx: number;
  cy: number;
  box: Box;
  /** Degrees in (-90, 90], y down, clockwise positive. */
  orientation: number;
}

export interface FeatureSpec {
  background: RGB;
  colours: Record<string, RGB>;
  regions?: { name: string; colour: string; box: Box }[];
  points?: { name: string; at: [number, number] }[];
}

export interface FrameFeatures {
  colours: Record<string, { ink: number; box: Box | null; components: Component[] }>;
  regions: Record<string, number>;
  points: Record<string, RGB>;
  nonBgBox: Box | null;
  /** RGBA of the four corner points (`bg_tl`, `bg_tr`, `bg_bl`, `bg_br`, one
   *  pixel in) as lottie-web drew them, before compositing over the
   *  background. Recorded by the render stage; `extractFeatures` does not
   *  compute it. */
  cornersRaw?: Record<string, [number, number, number, number]>;
}

export interface FileReport {
  brief: string;
  source: "marey" | "json";
  valid: boolean;
  error: string | null;
  fr: number | null;
  ip: number | null;
  op: number | null;
  /** Size of the authored file (the `.marey` source or the JSON), in bytes. */
  bytes: number;
  /** Keyed by the sample time printed with `toFixed(3)`. Empty when invalid. */
  frames: Record<string, FrameFeatures>;
}

/** `eval/report-lottie-authoring/index.json`; each listed name has a
 *  `<name>.json` beside it holding that file's `FileReport`. */
export interface Report {
  command: string;
  generated: string;
  /** Source file base names, extension included (e.g. `C2-ok.marey`). */
  files: string[];
}
