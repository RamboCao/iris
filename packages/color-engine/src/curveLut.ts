import type { CurveChannelId, CurvePoints } from './types.ts';

/**
 * Evaluates a smooth Catmull-Rom monotone-clamped spline across 5 control points
 * evenly distributed at x = [0, 0.25, 0.5, 0.75, 1.0].
 */
export function evaluateCurveAt(pts: CurvePoints, x: number): number {
  const t = Math.max(0, Math.min(1, x));
  const scaled = t * 4;
  const seg = Math.min(3, Math.floor(scaled));
  const lt = scaled - seg;
  const p0 = pts[Math.max(0, seg - 1)];
  const p1 = pts[seg];
  const p2 = pts[Math.min(4, seg + 1)];
  const p3 = pts[Math.min(4, seg + 2)];
  const lt2 = lt * lt;
  const lt3 = lt2 * lt;
  const y =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * lt +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * lt2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * lt3);
  return Math.max(0, Math.min(1, y));
}

/**
 * Packs 4 tone curves (R, G, B individual + Master RGB in Alpha channel)
 * into a 256x1 RGBA Uint8Array texture for zero-overhead WebGL2 GPU lookup.
 */
export function buildCurveLutTextureData(
  curves: Record<CurveChannelId, CurvePoints>,
): Uint8Array {
  const data = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    const master = evaluateCurveAt(curves.rgb, x);
    data[i * 4 + 0] = Math.round(evaluateCurveAt(curves.r, x) * 255);
    data[i * 4 + 1] = Math.round(evaluateCurveAt(curves.g, x) * 255);
    data[i * 4 + 2] = Math.round(evaluateCurveAt(curves.b, x) * 255);
    data[i * 4 + 3] = Math.round(master * 255);
  }
  return data;
}
