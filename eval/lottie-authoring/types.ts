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
}
