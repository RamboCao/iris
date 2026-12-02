import type {
  AdaptiveMode,
  CurveChannelId,
  CurvePoints,
  HistogramData,
  HslColorId,
  IrisMask,
  IrisRecipe,
  IrisRecipePatch,
  RecipeDiffItem,
} from './types.ts';

export const HSL_COLOR_IDS: HslColorId[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'aqua',
  'blue',
  'purple',
  'magenta',
];

export const DEFAULT_CURVE: CurvePoints = [0, 0.25, 0.5, 0.75, 1.0];

export function createDefaultMask(
  type: IrisMask['type'],
  index = 1,
  overrides?: Partial<IrisMask>,
): IrisMask {
  const defaultNames: Record<IrisMask['type'], string> = {
    control_point: `控制点 ${index}`,
    linear_gradient: `线性渐变 ${index}`,
    radial_gradient: `径向渐变 ${index}`,
    brush: `画笔 ${index}`,
  };
  return {
    id: overrides?.id ?? `msk_${Date.now()}_${index}`,
    name: overrides?.name ?? defaultNames[type],
    type,
    enabled: overrides?.enabled ?? true,
    invert: overrides?.invert ?? false,
    geometry: {
      x: 0.5,
      y: type === 'linear_gradient' ? 0.44 : 0.35,
      rx: type === 'control_point' ? 0.26 : 0.3,
      ry: type === 'control_point' ? 0.26 : 0.2,
      angle: 0,
      feather: 0.55,
      ...overrides?.geometry,
    },
    sensitivity: {
      chromaTolerance: 0.36,
      lumaTolerance: 0.42,
      ...overrides?.sensitivity,
    },
    adjustments: {
      dehaze: 0,
      exposure: 0,
      contrast: 0,
      highlights: 0,
      shadows: 0,
      tempShift: 0,
      saturation: 0,
      ...overrides?.adjustments,
    },
  };
}

export function createDefaultRecipe(id = 'rcp_default'): IrisRecipe {
  return {
    schemaVersion: 1,
    id,
    name: '默认原片',
    source: 'manual',
    basic: {
      exposure: 0,
      contrast: 0,
      highlights: 0,
      shadows: 0,
      whites: 0,
      blacks: 0,
      toneRollOff: 'sigmoid',
    },
    whiteBalance: {
      tempShift: 0,
      tintShift: 0,
    },
    color: {
      vibrance: 0,
      saturation: 0,
      hsl: {
        red: { h: 0, s: 0, l: 0 },
        orange: { h: 0, s: 0, l: 0 },
        yellow: { h: 0, s: 0, l: 0 },
        green: { h: 0, s: 0, l: 0 },
        aqua: { h: 0, s: 0, l: 0 },
        blue: { h: 0, s: 0, l: 0 },
        purple: { h: 0, s: 0, l: 0 },
        magenta: { h: 0, s: 0, l: 0 },
      },
      colorCleanup: {
        suppressChannels: [],
        complementarySeparation: 0,
      },
      calibration: {
        shadowTint: 0,
        redPrimary: { h: 0, s: 0 },
        greenPrimary: { h: 0, s: 0 },
        bluePrimary: { h: 0, s: 0 },
      },
      toneCurve: {
        rgb: [...DEFAULT_CURVE] as CurvePoints,
        r: [...DEFAULT_CURVE] as CurvePoints,
        g: [...DEFAULT_CURVE] as CurvePoints,
        b: [...DEFAULT_CURVE] as CurvePoints,
      },
    },
    presence: {
      dehaze: 0,
      clarity: 0,
      texture: 0,
      vignette: 0,
      grain: { amount: 0, size: 25 },
      detail: { sharpening: 0, lumaDenoise: 0, colorDenoise: 0 },
    },
    masks: [],
    geometry: {
      straighten: 0,
      aspectRatio: 'original',
      crop: [0, 0, 1, 1],
    },
  };
}

export function cloneRecipe(recipe: IrisRecipe): IrisRecipe {
  return structuredClone(recipe);
}

const clamp = (val: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(val) ? val : 0));

/** Safety clamp guardrails to prevent extreme AI values from destroying highlights/colors */
export function clampRecipe(recipe: IrisRecipe): IrisRecipe {
  const r = cloneRecipe(recipe);
  r.basic.exposure = clamp(r.basic.exposure, -2.5, 2.5);
  r.basic.contrast = clamp(r.basic.contrast, -100, 100);
  r.basic.highlights = clamp(r.basic.highlights, -100, 100);
  r.basic.shadows = clamp(r.basic.shadows, -100, 100);
  r.basic.whites = clamp(r.basic.whites, -100, 100);
  r.basic.blacks = clamp(r.basic.blacks, -100, 100);

  r.whiteBalance.tempShift = clamp(r.whiteBalance.tempShift, -50, 50);
  r.whiteBalance.tintShift = clamp(r.whiteBalance.tintShift, -50, 50);

  r.color.vibrance = clamp(r.color.vibrance, -100, 100);
  r.color.saturation = clamp(r.color.saturation, -100, 100);
  for (const id of HSL_COLOR_IDS) {
    r.color.hsl[id].h = clamp(r.color.hsl[id].h, -100, 100);
    r.color.hsl[id].s = clamp(r.color.hsl[id].s, -100, 100);
    r.color.hsl[id].l = clamp(r.color.hsl[id].l, -100, 100);
  }
  r.color.colorCleanup.complementarySeparation = clamp(
    r.color.colorCleanup.complementarySeparation,
    0,
    100,
  );
  r.color.calibration.shadowTint = clamp(r.color.calibration.shadowTint, -50, 50);
  r.color.calibration.redPrimary.h = clamp(r.color.calibration.redPrimary.h, -50, 50);
  r.color.calibration.redPrimary.s = clamp(r.color.calibration.redPrimary.s, -50, 50);
  r.color.calibration.greenPrimary.h = clamp(r.color.calibration.greenPrimary.h, -50, 50);
  r.color.calibration.greenPrimary.s = clamp(r.color.calibration.greenPrimary.s, -50, 50);
  r.color.calibration.bluePrimary.h = clamp(r.color.calibration.bluePrimary.h, -50, 50);
  r.color.calibration.bluePrimary.s = clamp(r.color.calibration.bluePrimary.s, -50, 50);

  for (const ch of ['rgb', 'r', 'g', 'b'] as CurveChannelId[]) {
    r.color.toneCurve[ch] = r.color.toneCurve[ch].map((v) => clamp(v, 0, 1)) as CurvePoints;
  }

  r.presence.dehaze = clamp(r.presence.dehaze, 0, 100);
  r.presence.clarity = clamp(r.presence.clarity, -100, 100);
  r.presence.texture = clamp(r.presence.texture, -100, 100);
  r.presence.vignette = clamp(r.presence.vignette, 0, 100);
  r.presence.grain.amount = clamp(r.presence.grain.amount, 0, 100);
  r.presence.grain.size = clamp(r.presence.grain.size, 0, 100);
  r.presence.detail.sharpening = clamp(r.presence.detail.sharpening, 0, 100);
  r.presence.detail.lumaDenoise = clamp(r.presence.detail.lumaDenoise, 0, 100);
  r.presence.detail.colorDenoise = clamp(r.presence.detail.colorDenoise, 0, 100);

  r.masks = r.masks.slice(0, 8).map((m) => ({
    ...m,
    geometry: {
      x: clamp(m.geometry.x, 0, 1),
      y: clamp(m.geometry.y, 0, 1),
      rx: clamp(m.geometry.rx, 0.05, 0.8),
      ry: clamp(m.geometry.ry, 0.05, 0.8),
      angle: clamp(m.geometry.angle, -180, 180),
      feather: clamp(m.geometry.feather, 0.1, 0.95),
    },
    sensitivity: {
      chromaTolerance: clamp(m.sensitivity.chromaTolerance, 0.05, 1),
      lumaTolerance: clamp(m.sensitivity.lumaTolerance, 0.05, 1),
    },
    adjustments: {
      dehaze: clamp(m.adjustments.dehaze, 0, 100),
      exposure: clamp(m.adjustments.exposure, -2, 2),
      contrast: clamp(m.adjustments.contrast, -100, 100),
      highlights: clamp(m.adjustments.highlights, -100, 100),
      shadows: clamp(m.adjustments.shadows, -100, 100),
      tempShift: clamp(m.adjustments.tempShift, -50, 50),
      saturation: clamp(m.adjustments.saturation, -100, 100),
    },
  }));

  r.geometry.straighten = clamp(r.geometry.straighten, -15, 15);
  return r;
}

export function applyRecipePatch(base: IrisRecipe, patch: IrisRecipePatch): IrisRecipe {
  const next = cloneRecipe(base);
  if (patch.name) next.name = patch.name;
  if (patch.source) next.source = patch.source;
  if (patch.basic) Object.assign(next.basic, patch.basic);
  if (patch.whiteBalance) Object.assign(next.whiteBalance, patch.whiteBalance);
  if (patch.color) {
    if (patch.color.vibrance !== undefined) next.color.vibrance = patch.color.vibrance;
    if (patch.color.saturation !== undefined) next.color.saturation = patch.color.saturation;
    if (patch.color.hsl) {
      for (const id of HSL_COLOR_IDS) {
        if (patch.color.hsl[id]) Object.assign(next.color.hsl[id], patch.color.hsl[id]);
      }
    }
    if (patch.color.colorCleanup) {
      if (patch.color.colorCleanup.suppressChannels) {
        next.color.colorCleanup.suppressChannels = [...patch.color.colorCleanup.suppressChannels];
      }
      if (patch.color.colorCleanup.complementarySeparation !== undefined) {
        next.color.colorCleanup.complementarySeparation =
          patch.color.colorCleanup.complementarySeparation;
      }
    }
    if (patch.color.calibration) {
      if (patch.color.calibration.shadowTint !== undefined) {
        next.color.calibration.shadowTint = patch.color.calibration.shadowTint;
      }
      if (patch.color.calibration.redPrimary) {
        Object.assign(next.color.calibration.redPrimary, patch.color.calibration.redPrimary);
      }
      if (patch.color.calibration.greenPrimary) {
        Object.assign(next.color.calibration.greenPrimary, patch.color.calibration.greenPrimary);
      }
      if (patch.color.calibration.bluePrimary) {
        Object.assign(next.color.calibration.bluePrimary, patch.color.calibration.bluePrimary);
      }
    }
    if (patch.color.toneCurve) {
      for (const ch of ['rgb', 'r', 'g', 'b'] as CurveChannelId[]) {
        if (patch.color.toneCurve[ch]) {
          next.color.toneCurve[ch] = [...(patch.color.toneCurve[ch] as CurvePoints)] as CurvePoints;
        }
      }
    }
  }
  if (patch.presence) {
    if (patch.presence.dehaze !== undefined) next.presence.dehaze = patch.presence.dehaze;
    if (patch.presence.clarity !== undefined) next.presence.clarity = patch.presence.clarity;
    if (patch.presence.texture !== undefined) next.presence.texture = patch.presence.texture;
    if (patch.presence.vignette !== undefined) next.presence.vignette = patch.presence.vignette;
    if (patch.presence.grain) Object.assign(next.presence.grain, patch.presence.grain);
    if (patch.presence.detail) Object.assign(next.presence.detail, patch.presence.detail);
  }
  if (patch.masks) {
    next.masks = structuredClone(patch.masks) as IrisMask[];
  }
  if (patch.geometry) {
    Object.assign(next.geometry, patch.geometry);
  }
  return clampRecipe(next);
}

export function isRecipeModified(r: IrisRecipe): boolean {
  const b = r.basic;
  if (b.exposure || b.contrast || b.highlights || b.shadows || b.whites || b.blacks) return true;
  if (r.whiteBalance.tempShift || r.whiteBalance.tintShift) return true;
  if (r.color.vibrance || r.color.saturation || r.color.colorCleanup.suppressChannels.length) return true;
  if (HSL_COLOR_IDS.some((id) => r.color.hsl[id].h || r.color.hsl[id].s || r.color.hsl[id].l)) return true;
  const cal = r.color.calibration;
  if (
    cal.shadowTint ||
    cal.redPrimary.h || cal.redPrimary.s ||
    cal.greenPrimary.h || cal.greenPrimary.s ||
    cal.bluePrimary.h || cal.bluePrimary.s
  ) return true;
  if (
    (['rgb', 'r', 'g', 'b'] as CurveChannelId[]).some((ch) =>
      r.color.toneCurve[ch].some((v, i) => Math.abs(v - i * 0.25) > 0.004),
    )
  ) return true;
  const p = r.presence;
  if (
    p.dehaze || p.clarity || p.texture || p.vignette || p.grain.amount ||
    p.detail.sharpening || p.detail.lumaDenoise || p.detail.colorDenoise
  ) return true;
  if (r.masks.some((m) => m.enabled)) return true;
  if (r.geometry.straighten !== 0) return true;
  return false;
}

const fmtSigned = (v: number, digits = 0, suffix = '') =>
  `${v > 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;

/** Produces a structured list of changes between two recipes for UI visual diff */
export function diffRecipes(before: IrisRecipe, after: IrisRecipe): RecipeDiffItem[] {
  const items: RecipeDiffItem[] = [];
  const check = (
    path: string,
    label: string,
    tab: RecipeDiffItem['tab'],
    sub: RecipeDiffItem['sub'],
    a: number,
    b: number,
    fmt: (v: number) => string,
  ) => {
    if (Math.abs(a - b) > 0.004) {
      items.push({ path, label, tab, sub, beforeText: fmt(a), afterText: fmt(b) });
    }
  };

  check('basic.exposure', '曝光度', 'edit', 'light', before.basic.exposure, after.basic.exposure, (v) => fmtSigned(v, 2, ' EV'));
  check('basic.contrast', '对比度', 'edit', 'light', before.basic.contrast, after.basic.contrast, (v) => fmtSigned(v));
  check('basic.highlights', '高光', 'edit', 'light', before.basic.highlights, after.basic.highlights, (v) => fmtSigned(v));
  check('basic.shadows', '阴影', 'edit', 'light', before.basic.shadows, after.basic.shadows, (v) => fmtSigned(v));
  check('basic.whites', '白色色阶', 'edit', 'light', before.basic.whites, after.basic.whites, (v) => fmtSigned(v));
  check('basic.blacks', '黑色色阶', 'edit', 'light', before.basic.blacks, after.basic.blacks, (v) => fmtSigned(v));
  check('presence.dehaze', '全局去雾', 'edit', 'light', before.presence.dehaze, after.presence.dehaze, (v) => fmtSigned(v));
  check('presence.clarity', '清晰度', 'edit', 'light', before.presence.clarity, after.presence.clarity, (v) => fmtSigned(v));
  check('presence.vignette', '暗角', 'edit', 'light', before.presence.vignette, after.presence.vignette, (v) => `${Math.round(v)}`);
  check('presence.detail.sharpening', '锐化', 'edit', 'light', before.presence.detail.sharpening, after.presence.detail.sharpening, (v) => `${Math.round(v)}`);
  check('presence.detail.lumaDenoise', '亮度降噪', 'edit', 'light', before.presence.detail.lumaDenoise, after.presence.detail.lumaDenoise, (v) => `${Math.round(v)}`);
  check('presence.detail.colorDenoise', '色彩降噪', 'edit', 'light', before.presence.detail.colorDenoise, after.presence.detail.colorDenoise, (v) => `${Math.round(v)}`);

  check('whiteBalance.tempShift', '色温', 'edit', 'color', before.whiteBalance.tempShift, after.whiteBalance.tempShift, (v) => `${Math.round(5500 + v * 45)}K`);
  check('whiteBalance.tintShift', '色调', 'edit', 'color', before.whiteBalance.tintShift, after.whiteBalance.tintShift, (v) => fmtSigned(v));
  check('color.vibrance', '自然饱和度', 'edit', 'color', before.color.vibrance, after.color.vibrance, (v) => fmtSigned(v));
  check('color.saturation', '饱和度', 'edit', 'color', before.color.saturation, after.color.saturation, (v) => fmtSigned(v));

  const hslNames: Record<HslColorId, string> = {
    red: '红',
    orange: '橙',
    yellow: '黄',
    green: '绿',
    aqua: '青',
    blue: '蓝',
    purple: '紫',
    magenta: '品红',
  };
  for (const ch of HSL_COLOR_IDS) {
    const a = before.color.hsl[ch];
    const b = after.color.hsl[ch];
    if (Math.abs(a.h - b.h) > 0.5 || Math.abs(a.s - b.s) > 0.5 || Math.abs(a.l - b.l) > 0.5) {
      items.push({
        path: `color.hsl.${ch}`,
        label: `HSL ${hslNames[ch]}色`,
        tab: 'edit',
        sub: 'color',
        beforeText: `${Math.round(a.h)}/${Math.round(a.s)}/${Math.round(a.l)}`,
        afterText: `${Math.round(b.h)}/${Math.round(b.s)}/${Math.round(b.l)}`,
      });
    }
  }

  check('color.calibration.shadowTint', '阴影色调', 'edit', 'cal', before.color.calibration.shadowTint, after.color.calibration.shadowTint, (v) => fmtSigned(v));
  check('color.calibration.redPrimary.h', '红原色色相', 'edit', 'cal', before.color.calibration.redPrimary.h, after.color.calibration.redPrimary.h, (v) => fmtSigned(v));
  check('color.calibration.redPrimary.s', '红原色饱和', 'edit', 'cal', before.color.calibration.redPrimary.s, after.color.calibration.redPrimary.s, (v) => fmtSigned(v));
  check('color.calibration.greenPrimary.h', '绿原色色相', 'edit', 'cal', before.color.calibration.greenPrimary.h, after.color.calibration.greenPrimary.h, (v) => fmtSigned(v));
  check('color.calibration.greenPrimary.s', '绿原色饱和', 'edit', 'cal', before.color.calibration.greenPrimary.s, after.color.calibration.greenPrimary.s, (v) => fmtSigned(v));
  check('color.calibration.bluePrimary.h', '蓝原色色相', 'edit', 'cal', before.color.calibration.bluePrimary.h, after.color.calibration.bluePrimary.h, (v) => fmtSigned(v));
  check('color.calibration.bluePrimary.s', '蓝原色饱和', 'edit', 'cal', before.color.calibration.bluePrimary.s, after.color.calibration.bluePrimary.s, (v) => fmtSigned(v));

  for (const ch of ['rgb', 'r', 'g', 'b'] as CurveChannelId[]) {
    if (before.color.toneCurve[ch].some((v, i) => Math.abs(v - after.color.toneCurve[ch][i]) > 0.005)) {
      items.push({
        path: `color.toneCurve.${ch}`,
        label: `${ch.toUpperCase()} 色调曲线`,
        tab: 'edit',
        sub: 'curve',
        beforeText: '原曲线',
        afterText: '已更新（虚线对照）',
      });
    }
  }

  if (
    before.color.colorCleanup.suppressChannels.join(',') !==
    after.color.colorCleanup.suppressChannels.join(',')
  ) {
    items.push({
      path: 'color.colorCleanup.suppressChannels',
      label: '杂色通道压制',
      tab: 'edit',
      sub: 'color',
      beforeText: `${before.color.colorCleanup.suppressChannels.length} 项`,
      afterText: `${after.color.colorCleanup.suppressChannels.length} 项`,
    });
  }

  if (after.masks.length !== before.masks.length) {
    items.push({
      path: 'masks',
      label: '局部蒙版图层',
      tab: 'mask',
      beforeText: `${before.masks.length} 层`,
      afterText: `${after.masks.length} 层`,
    });
  }

  return items;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smooth linear interpolation between two keyframe recipes (for Holy Grail Timelapse) */
export function interpolateRecipes(a: IrisRecipe, b: IrisRecipe, t: number): IrisRecipe {
  const clampedT = clamp(t, 0, 1);
  const out = cloneRecipe(a);
  out.basic.exposure = lerp(a.basic.exposure, b.basic.exposure, clampedT);
  out.basic.contrast = lerp(a.basic.contrast, b.basic.contrast, clampedT);
  out.basic.highlights = lerp(a.basic.highlights, b.basic.highlights, clampedT);
  out.basic.shadows = lerp(a.basic.shadows, b.basic.shadows, clampedT);
  out.basic.whites = lerp(a.basic.whites, b.basic.whites, clampedT);
  out.basic.blacks = lerp(a.basic.blacks, b.basic.blacks, clampedT);
  out.whiteBalance.tempShift = lerp(a.whiteBalance.tempShift, b.whiteBalance.tempShift, clampedT);
  out.whiteBalance.tintShift = lerp(a.whiteBalance.tintShift, b.whiteBalance.tintShift, clampedT);
  out.color.vibrance = lerp(a.color.vibrance, b.color.vibrance, clampedT);
  out.color.saturation = lerp(a.color.saturation, b.color.saturation, clampedT);
  out.presence.dehaze = lerp(a.presence.dehaze, b.presence.dehaze, clampedT);
  out.presence.vignette = lerp(a.presence.vignette, b.presence.vignette, clampedT);

  for (const ch of ['rgb', 'r', 'g', 'b'] as CurveChannelId[]) {
    out.color.toneCurve[ch] = a.color.toneCurve[ch].map((v, i) =>
      lerp(v, b.color.toneCurve[ch][i], clampedT),
    ) as CurvePoints;
  }
  return clampRecipe(out);
}

/** Computes adaptive per-photo exposure delta based on reference vs target luminance histograms */
export function computeAdaptiveExposure(
  anchorHist: HistogramData | null,
  targetHist: HistogramData | null,
  mode: AdaptiveMode,
): number {
  if (mode === 'strict' || !anchorHist || !targetHist) return 0;
  const anchorMid = Math.max(0.05, anchorHist.p50);
  const targetMid = Math.max(0.05, targetHist.p50);
  const rawEvDelta = Math.log2(anchorMid / targetMid);
  // Protect bright highlights from clipping
  const highlightHeadroom = targetHist.p95 > 0.88 ? Math.min(0, 0.88 - targetHist.p95) * 2.0 : 0;
  const limit = mode === 'smart' ? 0.7 : 1.5;
  return clamp(rawEvDelta * 0.75 + highlightHeadroom, -limit, limit);
}
