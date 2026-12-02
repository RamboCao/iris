import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRecipePatch,
  buildCurveLutTextureData,
  clampRecipe,
  createDefaultMask,
  createDefaultRecipe,
  diffRecipes,
  evaluateCurveAt,
  exportCubeLut,
  exportLightroomXmp,
  interpolateRecipes,
} from '../index.ts';

test('clampRecipe enforces safety guardrails on extreme AI values', () => {
  const r = createDefaultRecipe();
  r.basic.exposure = 9.9;
  r.color.calibration.bluePrimary.h = -180;
  r.presence.dehaze = 250;
  const clamped = clampRecipe(r);
  assert.equal(clamped.basic.exposure, 2.5);
  assert.equal(clamped.color.calibration.bluePrimary.h, -50);
  assert.equal(clamped.presence.dehaze, 100);
});

test('applyRecipePatch preserves untouched fields and diffRecipes reports deltas', () => {
  const base = createDefaultRecipe();
  const next = applyRecipePatch(base, {
    basic: { highlights: -40 },
    color: {
      calibration: { bluePrimary: { h: -24, s: 18 } },
      toneCurve: { rgb: [0, 0.2, 0.51, 0.81, 1] },
    },
    masks: [
      createDefaultMask('control_point', 1, {
        geometry: { x: 0.52, y: 0.31, rx: 0.24, ry: 0.24, angle: 0, feather: 0.55 },
        adjustments: { dehaze: 45, exposure: -0.1, contrast: 8, highlights: 0, shadows: 0, tempShift: 0, saturation: 0 },
      }),
    ],
  });

  const diffs = diffRecipes(base, next);
  const paths = diffs.map((d) => d.path);
  assert.ok(paths.includes('basic.highlights'));
  assert.ok(paths.includes('color.calibration.bluePrimary.h'));
  assert.ok(paths.includes('color.toneCurve.rgb'));
  assert.ok(paths.includes('masks'));
});

test('curve LUT evaluation stays bounded [0, 1] and packs 256 RGBA texels', () => {
  const sCurve: [number, number, number, number, number] = [0, 0.18, 0.5, 0.82, 1];
  assert.equal(evaluateCurveAt(sCurve, 0), 0);
  assert.equal(evaluateCurveAt(sCurve, 0.5), 0.5);
  assert.equal(evaluateCurveAt(sCurve, 1), 1);

  const r = createDefaultRecipe();
  r.color.toneCurve.rgb = sCurve;
  const tex = buildCurveLutTextureData(r.color.toneCurve);
  assert.equal(tex.length, 256 * 4);
  assert.equal(tex[0 * 4 + 3], 0);
  assert.equal(tex[255 * 4 + 3], 255);
});

test('interpolateRecipes smoothly blends timelapse keyframes', () => {
  const day = createDefaultRecipe('day');
  day.basic.exposure = 0.0;
  day.whiteBalance.tempShift = -10;
  const dusk = createDefaultRecipe('dusk');
  dusk.basic.exposure = 0.8;
  dusk.whiteBalance.tempShift = 20;

  const mid = interpolateRecipes(day, dusk, 0.5);
  assert.ok(Math.abs(mid.basic.exposure - 0.4) < 1e-6);
  assert.ok(Math.abs(mid.whiteBalance.tempShift - 5) < 1e-6);
});

test('exportCubeLut and exportLightroomXmp generate valid headers', () => {
  const r = createDefaultRecipe();
  r.name = 'Sony Landscape Clean';
  r.presence.dehaze = 22;
  const cube = exportCubeLut(r, 5);
  assert.ok(cube.includes('LUT_3D_SIZE 5'));
  assert.equal(cube.trim().split('\n').length, 5 + 5 * 5 * 5);

  const xmp = exportLightroomXmp(r);
  assert.ok(xmp.includes('crs:Dehaze="22"'));
});
