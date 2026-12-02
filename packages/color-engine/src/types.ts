export type HslColorId =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'aqua'
  | 'blue'
  | 'purple'
  | 'magenta';

export interface HslChannel {
  h: number; // -100 ~ 100
  s: number; // -100 ~ 100
  l: number; // -100 ~ 100
}

export interface PrimaryCalibration {
  h: number; // -50 ~ 50
  s: number; // -50 ~ 50
}

export type CurveChannelId = 'rgb' | 'r' | 'g' | 'b';

/** 5 evenly-spaced anchor Y values at X = [0, 0.25, 0.5, 0.75, 1.0] */
export type CurvePoints = [number, number, number, number, number];

export type MaskType = 'control_point' | 'linear_gradient' | 'radial_gradient' | 'brush';

export interface MaskAdjustments {
  dehaze: number;     // 0 ~ 100
  exposure: number;   // -2.0 ~ 2.0 EV
  contrast: number;   // -100 ~ 100
  highlights: number; // -100 ~ 100
  shadows: number;    // -100 ~ 100
  tempShift: number;  // -50 ~ 50
  saturation: number; // -100 ~ 100
}

export interface IrisMask {
  id: string;
  name: string;
  type: MaskType;
  enabled: boolean;
  invert: boolean;
  geometry: {
    x: number;       // 0 ~ 1 normalized center X (or gradient anchor)
    y: number;       // 0 ~ 1 normalized center Y (or gradient end Y)
    rx: number;      // 0.05 ~ 0.8 radius X (or control_point radius)
    ry: number;      // 0.05 ~ 0.8 radius Y
    angle: number;   // degrees (for linear gradient)
    feather: number; // 0.1 ~ 0.95
  };
  /** Used by control_point (U Point) for color + luminance contour snapping */
  sensitivity: {
    chromaTolerance: number; // 0.05 ~ 1.0
    lumaTolerance: number;   // 0.05 ~ 1.0
  };
  adjustments: MaskAdjustments;
}

export interface IrisRecipe {
  schemaVersion: 1;
  id: string;
  name: string;
  source: 'manual' | 'ai_prompt' | 'ai_reference' | 'preset';
  basic: {
    exposure: number;   // -3.0 ~ 3.0 EV
    contrast: number;   // -100 ~ 100
    highlights: number; // -100 ~ 100
    shadows: number;    // -100 ~ 100
    whites: number;     // -100 ~ 100
    blacks: number;     // -100 ~ 100
    toneRollOff: 'sigmoid' | 'linear';
  };
  whiteBalance: {
    tempShift: number; // -50 ~ 50
    tintShift: number; // -50 ~ 50
  };
  color: {
    vibrance: number;   // -100 ~ 100
    saturation: number; // -100 ~ 100
    hsl: Record<HslColorId, HslChannel>;
    colorCleanup: {
      suppressChannels: HslColorId[];
      complementarySeparation: number; // 0 ~ 100
    };
    calibration: {
      shadowTint: number; // -50 ~ 50
      redPrimary: PrimaryCalibration;
      greenPrimary: PrimaryCalibration;
      bluePrimary: PrimaryCalibration;
    };
    toneCurve: Record<CurveChannelId, CurvePoints>;
  };
  presence: {
    dehaze: number;   // 0 ~ 100
    clarity: number;  // -100 ~ 100
    texture: number;  // -100 ~ 100
    vignette: number; // 0 ~ 100
    grain: {
      amount: number; // 0 ~ 100
      size: number;   // 0 ~ 100
    };
    detail: {
      sharpening: number;   // 0 ~ 100
      lumaDenoise: number;  // 0 ~ 100
      colorDenoise: number; // 0 ~ 100
    };
  };
  masks: IrisMask[];
  geometry: {
    straighten: number; // -15 ~ 15 degrees
    aspectRatio: 'original' | '16:9' | '4:3' | '3:2' | '9:16';
    crop: [number, number, number, number];
  };
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends Record<string, unknown>
      ? DeepPartial<T[K]>
      : T[K];
};

export type IrisRecipePatch = DeepPartial<IrisRecipe>;

export type AdaptiveMode = 'strict' | 'smart' | 'normalize';

export interface HistogramData {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  pixelCount: number;
  p05: number;
  p50: number;
  p95: number;
  shadowClipped: boolean;
  highlightClipped: boolean;
}

export interface RecipeDiffItem {
  path: string;
  label: string;
  tab: 'edit' | 'mask' | 'crop';
  sub?: 'light' | 'curve' | 'color' | 'cal';
  beforeText: string;
  afterText: string;
}
