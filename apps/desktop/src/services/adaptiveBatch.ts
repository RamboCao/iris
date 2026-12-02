import {
  clampRecipe,
  cloneRecipe,
  type AdaptiveMode,
  type IrisRecipe,
} from '@iris/color-engine';

export interface ImageToneStats {
  p5: number;
  p50: number;
  p95: number;
  meanLuma: number;
  meanR: number;
  meanG: number;
  meanB: number;
}

const statsCache = new Map<string, ImageToneStats>();

/** Fast local luminance percentile & RGB channel analyzer on a 192px offscreen canvas (0 AI tokens) */
export function analyzeImageTone(src: string): Promise<ImageToneStats> {
  const cached = statsCache.get(src);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      const size = 192;
      const scale = Math.min(1, size / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        resolve({ p5: 0.08, p50: 0.45, p95: 0.88, meanLuma: 0.46, meanR: 0.46, meanG: 0.46, meanB: 0.46 });
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      const bins = new Uint32Array(256);
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumL = 0;
      const n = w * h;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i] / 255;
        const g = data[i + 1] / 255;
        const b = data[i + 2] / 255;
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        bins[Math.min(255, Math.max(0, Math.round(l * 255)))]++;
        sumR += r;
        sumG += g;
        sumB += b;
        sumL += l;
      }

      const pct = (q: number) => {
        const target = n * q;
        let acc = 0;
        for (let i = 0; i < 256; i++) {
          acc += bins[i];
          if (acc >= target) return i / 255;
        }
        return 1;
      };

      const stats: ImageToneStats = {
        p5: pct(0.05),
        p50: pct(0.5),
        p95: pct(0.95),
        meanLuma: sumL / n,
        meanR: sumR / n,
        meanG: sumG / n,
        meanB: sumB / n,
      };
      statsCache.set(src, stats);
      resolve(stats);
    };
    img.onerror = () => {
      resolve({ p5: 0.08, p50: 0.45, p95: 0.88, meanLuma: 0.46, meanR: 0.46, meanG: 0.46, meanB: 0.46 });
    };
    img.src = src;
  });
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Computes an adaptive synced recipe for a target photo based on real luminance percentiles.
 * - strict: exact copy of style layer
 * - smart: gentle ±0.7 EV compensation with P95 highlight-clipping protection, preserves ambient WB
 * - normalize: stronger ±1.5 EV equalization + mild WB neutral drift correction
 */
export function computeAdaptiveSyncedRecipe(
  sourceRecipe: IrisRecipe,
  sourceStats: ImageToneStats,
  targetRecipe: IrisRecipe,
  targetStats: ImageToneStats,
  mode: AdaptiveMode,
  syncGeometry: boolean,
): { recipe: IrisRecipe; evDelta: number; wbDelta: number } {
  const next = cloneRecipe(sourceRecipe);
  next.id = targetRecipe.id;
  if (!syncGeometry) {
    next.geometry = { ...targetRecipe.geometry };
  }

  if (mode === 'strict') {
    return { recipe: clampRecipe(next), evDelta: 0, wbDelta: 0 };
  }

  // Convert sRGB median luminance roughly to linear (~gamma 2.2) to compute true EV difference
  const srcLin = Math.pow(Math.max(0.03, sourceStats.p50), 2.2);
  const dstLin = Math.pow(Math.max(0.03, targetStats.p50), 2.2);
  const rawEvDiff = Math.log2(srcLin / dstLin);

  let evDelta = 0;
  let wbDelta = 0;

  if (mode === 'smart') {
    evDelta = clamp(rawEvDiff * 0.72, -0.7, 0.7);
    // Highlight clipping protection: pull back positive boost if target already has bright sky/snow
    if (evDelta > 0 && targetStats.p95 > 0.86) {
      const headroomFactor = clamp((0.98 - targetStats.p95) / 0.12, 0.15, 1);
      evDelta *= headroomFactor;
    }
  } else if (mode === 'normalize') {
    evDelta = clamp(rawEvDiff * 0.92, -1.5, 1.5);
    const srcWarmth = (sourceStats.meanR - sourceStats.meanB) / Math.max(0.08, sourceStats.meanG);
    const dstWarmth = (targetStats.meanR - targetStats.meanB) / Math.max(0.08, targetStats.meanG);
    wbDelta = clamp((srcWarmth - dstWarmth) * 18, -14, 14);
  }

  evDelta = Math.round(evDelta * 20) / 20;
  wbDelta = Math.round(wbDelta);

  next.basic.exposure = next.basic.exposure + evDelta;
  next.whiteBalance.tempShift = next.whiteBalance.tempShift + wbDelta;

  return {
    recipe: clampRecipe(next),
    evDelta,
    wbDelta,
  };
}
