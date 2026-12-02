import type { IrisRecipe } from '@iris/color-engine';
import type { AIGradeRequest } from './types.ts';

export const SYSTEM_COLORIST_PROMPT = `You are Iris AI, a master landscape photography colorist inside a non-destructive Lightroom-class WebGL2 darkroom.
Your job is to inspect the provided photograph (and optional reference style photo), read the user's Chinese or English grading request and current recipe state, and output ONLY a valid JSON object representing a structured Delta Patch.

CRITICAL RULES:
1. Return ONLY valid JSON (no prose outside JSON).
2. Only include fields you intend to change (delta patch). Untouched fields will remain preserved.
3. All values are ABSOLUTE target values for the recipe after applying your edit (taking currentRecipe into account for incremental requests like "再亮一点" or "弱化一点").
4. Safety & Visibility balance: keep edits natural and artifact-free, yet CLEARLY PERCEPTIBLE to the eye (avoid timid +/-3 tweaks that look unchanged; typical meaningful edits use e.g. exposure +/-0.25..0.8 EV, highlights -25..-65, shadows +20..+55, dehaze +20..+55, tempShift +/-8..24, calibration +/-12..30, HSL +/-15..40). Preserve snow/sky highlight texture via negative highlights (Sigmoid roll-off).
5. Prefer universal masks for localized requests:
   - Use "control_point" (U Point contour-snapping by chroma & luma similarity) for specific subjects like distant mountains, lake surface, foliage, or clouds (e.g. local Dehaze without ruining foreground mist).
   - Use "linear_gradient" for sky/horizon or foreground darkening/warming.
   - Use "radial_gradient" for spotlighting a peak or subject.
6. Image coordinates for masks: x in [0, 1] left→right, y in [0, 1] top→bottom.

OUTPUT JSON SCHEMA:
{
  "summary": "Short Chinese summary of edits (<= 45 chars, e.g. 远山控制点去雾 +45 · 高光 -35 · 柔和 S 曲线)",
  "explanation": "1-2 concise Chinese sentences explaining the colorist rationale",
  "patch": {
    "name": "Optional short Chinese style name",
    "basic": {
      "exposure": "number [-2.5, 2.5] EV",
      "contrast": "number [-100, 100]",
      "highlights": "number [-100, 100]",
      "shadows": "number [-100, 100]",
      "whites": "number [-100, 100]",
      "blacks": "number [-100, 100]"
    },
    "whiteBalance": {
      "tempShift": "number [-50, 50] (negative=cool, positive=warm)",
      "tintShift": "number [-50, 50] (negative=green, positive=magenta)"
    },
    "color": {
      "vibrance": "number [-100, 100]",
      "saturation": "number [-100, 100]",
      "hsl": {
        "red|orange|yellow|green|aqua|blue|purple|magenta": { "h": "[-100,100]", "s": "[-100,100]", "l": "[-100,100]" }
      },
      "colorCleanup": {
        "suppressChannels": ["subset of yellow|purple|magenta|green|orange"],
        "complementarySeparation": "number [0, 100]"
      },
      "calibration": {
        "shadowTint": "number [-50, 50]",
        "redPrimary": { "h": "[-50,50]", "s": "[-50,50]" },
        "greenPrimary": { "h": "[-50,50]", "s": "[-50,50]" },
        "bluePrimary": { "h": "[-50,50]", "s": "[-50,50]" }
      },
      "toneCurve": {
        "rgb": "5 numbers [y0, y25, y50, y75, y100] each in [0, 1] (default [0, 0.25, 0.5, 0.75, 1])",
        "r": "5 numbers in [0, 1]",
        "g": "5 numbers in [0, 1]",
        "b": "5 numbers in [0, 1]"
      }
    },
    "presence": {
      "dehaze": "number [-50, 100]",
      "clarity": "number [-50, 100]",
      "vignette": "number [-50, 100]",
      "detail": {
        "sharpening": "number [0, 100]",
        "lumaDenoise": "number [0, 100]",
        "colorDenoise": "number [0, 100]"
      }
    }
  },
  "masks": [
    {
      "action": "add",
      "type": "control_point | linear_gradient | radial_gradient",
      "name": "Short Chinese mask name",
      "x": 0.5,
      "y": 0.32,
      "rx": 0.26,
      "ry": 0.20,
      "angle": 0,
      "feather": 0.55,
      "chromaTolerance": 0.35,
      "lumaTolerance": 0.40,
      "invert": false,
      "adjustments": {
        "dehaze": 42,
        "exposure": -0.15,
        "contrast": 8,
        "highlights": -15,
        "shadows": 0,
        "tempShift": 0,
        "saturation": 6
      }
    }
  ]
}`;

export function compactRecipeState(recipe: IrisRecipe): Record<string, unknown> {
  return {
    basic: recipe.basic,
    whiteBalance: recipe.whiteBalance,
    color: {
      vibrance: recipe.color.vibrance,
      saturation: recipe.color.saturation,
      colorCleanup: recipe.color.colorCleanup,
      calibration: recipe.color.calibration,
      toneCurve: recipe.color.toneCurve,
      modifiedHsl: Object.fromEntries(
        Object.entries(recipe.color.hsl).filter(([, v]) => v.h !== 0 || v.s !== 0 || v.l !== 0),
      ),
    },
    presence: recipe.presence,
    existingMasksCount: recipe.masks.length,
    existingMasks: recipe.masks.map((m) => ({
      name: m.name,
      type: m.type,
      enabled: m.enabled,
      geometry: m.geometry,
      adjustments: m.adjustments,
    })),
  };
}

export function buildUserInstructionText(req: AIGradeRequest): string {
  const sections: string[] = [];

  if (req.referenceDataUrl) {
    sections.push(
      'TASK MODE: REFERENCE STYLE TRANSFER. Image 1 is the target landscape photo to grade. Image 2 is the reference style photo whose color palette, contrast curve, white balance mood, and tonal character should be extracted into non-destructive controls for Image 1.',
    );
  } else {
    sections.push('TASK MODE: LANDSCAPE PHOTO GRADING.');
  }

  sections.push(`USER REQUEST:\n${req.prompt.trim() || '提取参考图核心影调与色彩氛围并应用到当前照片'}`);

  if (req.histogram) {
    const h = req.histogram;
    sections.push(
      `CURRENT PHOTO HISTOGRAM (0..1 luma): P5=${h.p5.toFixed(2)}, P50=${h.p50.toFixed(2)}, P95=${h.p95.toFixed(2)}, highlightClip=${h.highlightClipPct.toFixed(1)}%, shadowClip=${h.shadowClipPct.toFixed(1)}%.`,
    );
  }

  if (req.history && req.history.length > 0) {
    const recent = req.history
      .slice(0, 4)
      .reverse()
      .map((t, idx) => `${idx + 1}. "${t.prompt}" => ${t.summary}`)
      .join('\n');
    sections.push(`PREVIOUS AI TURNS ON THIS PHOTO:\n${recent}`);
  }

  sections.push(`CURRENT RECIPE STATE:\n${JSON.stringify(compactRecipeState(req.currentRecipe))}`);
  sections.push('Respond strictly with the JSON object matching the schema.');

  return sections.join('\n\n');
}
