import {
  applyRecipePatch,
  createDefaultMask,
  diffRecipes,
  HSL_COLOR_IDS,
  type CurvePoints,
  type HslColorId,
  type IrisMask,
  type IrisRecipe,
  type IrisRecipePatch,
} from '@iris/color-engine';
import { buildUserInstructionText, SYSTEM_COLORIST_PROMPT } from './promptBuilder.ts';
import {
  DEFAULT_BASE_URLS,
  DEFAULT_MODELS,
  type AIConfig,
  type AIGradeRequest,
  type AIGradeResult,
  type AIHttpTransport,
  type AIRawMaskInstruction,
} from './types.ts';

async function defaultHttpTransport(req: {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; status: number; text: string }> {
  const res = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    signal: req.signal,
  });
  const text = await res.text().catch(() => '');
  return { ok: res.ok, status: res.status, text };
}

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function asCurvePoints(value: unknown): CurvePoints | undefined {
  if (!Array.isArray(value) || value.length !== 5) return undefined;
  const nums = value.map(asFiniteNumber);
  if (nums.some((n) => n === undefined)) return undefined;
  return nums.map((n) => Math.max(0, Math.min(1, n!))) as CurvePoints;
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型未返回有效的 JSON 对象');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
}

function sanitizeMaskInstruction(
  inst: AIRawMaskInstruction,
  indexSeed: number,
): IrisMask | null {
  const validTypes: IrisMask['type'][] = ['control_point', 'linear_gradient', 'radial_gradient', 'brush'];
  const type = validTypes.includes(inst.type) ? inst.type : 'control_point';
  const base = createDefaultMask(type, indexSeed);
  const adj = inst.adjustments ?? {};

  return {
    ...base,
    name: typeof inst.name === 'string' && inst.name.trim() ? inst.name.trim().slice(0, 24) : `AI · ${base.name}`,
    enabled: true,
    invert: Boolean(inst.invert),
    geometry: {
      x: asFiniteNumber(inst.x) ?? base.geometry.x,
      y: asFiniteNumber(inst.y) ?? base.geometry.y,
      rx: asFiniteNumber(inst.rx) ?? base.geometry.rx,
      ry: asFiniteNumber(inst.ry) ?? base.geometry.ry,
      angle: asFiniteNumber(inst.angle) ?? base.geometry.angle,
      feather: asFiniteNumber(inst.feather) ?? base.geometry.feather,
    },
    sensitivity: {
      chromaTolerance: asFiniteNumber(inst.chromaTolerance) ?? base.sensitivity.chromaTolerance,
      lumaTolerance: asFiniteNumber(inst.lumaTolerance) ?? base.sensitivity.lumaTolerance,
    },
    adjustments: {
      dehaze: asFiniteNumber(adj.dehaze) ?? 0,
      exposure: asFiniteNumber(adj.exposure) ?? 0,
      contrast: asFiniteNumber(adj.contrast) ?? 0,
      highlights: asFiniteNumber(adj.highlights) ?? 0,
      shadows: asFiniteNumber(adj.shadows) ?? 0,
      tempShift: asFiniteNumber(adj.tempShift) ?? 0,
      saturation: asFiniteNumber(adj.saturation) ?? 0,
    },
  };
}

/**
 * Parses and sanitizes raw model JSON text into a safe, guardrail-compatible IrisRecipePatch.
 */
export function parseAndSanitizeAIResponse(
  rawText: string,
  currentRecipe: IrisRecipe,
  source: IrisRecipe['source'] = 'ai_prompt',
): { patch: IrisRecipePatch; summary: string; explanation: string } {
  const root = extractJsonObject(rawText);
  const rawPatch =
    root.patch && typeof root.patch === 'object' ? (root.patch as Record<string, unknown>) : root;

  const patch: IrisRecipePatch = { source };
  if (typeof rawPatch.name === 'string' && rawPatch.name.trim()) {
    patch.name = rawPatch.name.trim().slice(0, 32);
  }

  // 1. Basic light
  if (rawPatch.basic && typeof rawPatch.basic === 'object') {
    const b = rawPatch.basic as Record<string, unknown>;
    const nextBasic: NonNullable<IrisRecipePatch['basic']> = {};
    const exp = asFiniteNumber(b.exposure);
    const con = asFiniteNumber(b.contrast);
    const hi = asFiniteNumber(b.highlights);
    const sh = asFiniteNumber(b.shadows);
    const wh = asFiniteNumber(b.whites);
    const bl = asFiniteNumber(b.blacks);
    if (exp !== undefined) nextBasic.exposure = exp;
    if (con !== undefined) nextBasic.contrast = con;
    if (hi !== undefined) nextBasic.highlights = hi;
    if (sh !== undefined) nextBasic.shadows = sh;
    if (wh !== undefined) nextBasic.whites = wh;
    if (bl !== undefined) nextBasic.blacks = bl;
    if (Object.keys(nextBasic).length > 0) patch.basic = nextBasic;
  }

  // 2. White balance
  if (rawPatch.whiteBalance && typeof rawPatch.whiteBalance === 'object') {
    const wb = rawPatch.whiteBalance as Record<string, unknown>;
    const nextWb: NonNullable<IrisRecipePatch['whiteBalance']> = {};
    const temp = asFiniteNumber(wb.tempShift);
    const tint = asFiniteNumber(wb.tintShift);
    if (temp !== undefined) nextWb.tempShift = temp;
    if (tint !== undefined) nextWb.tintShift = tint;
    if (Object.keys(nextWb).length > 0) patch.whiteBalance = nextWb;
  }

  // 3. Color (vibrance, saturation, hsl, cleanup, calibration, toneCurve)
  if (rawPatch.color && typeof rawPatch.color === 'object') {
    const c = rawPatch.color as Record<string, unknown>;
    const nextColor: NonNullable<IrisRecipePatch['color']> = {};

    const vib = asFiniteNumber(c.vibrance);
    const sat = asFiniteNumber(c.saturation);
    if (vib !== undefined) nextColor.vibrance = vib;
    if (sat !== undefined) nextColor.saturation = sat;

    if (c.hsl && typeof c.hsl === 'object') {
      const hslIn = c.hsl as Record<string, unknown>;
      const hslOut: NonNullable<NonNullable<IrisRecipePatch['color']>['hsl']> = {};
      for (const ch of HSL_COLOR_IDS) {
        const entry = hslIn[ch];
        if (entry && typeof entry === 'object') {
          const e = entry as Record<string, unknown>;
          const h = asFiniteNumber(e.h);
          const s = asFiniteNumber(e.s);
          const l = asFiniteNumber(e.l);
          if (h !== undefined || s !== undefined || l !== undefined) {
            const curHsl = currentRecipe.color.hsl[ch];
            hslOut[ch] = {
              h: h ?? curHsl.h,
              s: s ?? curHsl.s,
              l: l ?? curHsl.l,
            };
          }
        }
      }
      if (Object.keys(hslOut).length > 0) nextColor.hsl = hslOut;
    }

    if (c.colorCleanup && typeof c.colorCleanup === 'object') {
      const cc = c.colorCleanup as Record<string, unknown>;
      const nextCc: NonNullable<NonNullable<IrisRecipePatch['color']>['colorCleanup']> = {};
      if (Array.isArray(cc.suppressChannels)) {
        const valid = cc.suppressChannels.filter(
          (item): item is HslColorId => typeof item === 'string' && (HSL_COLOR_IDS as string[]).includes(item),
        );
        nextCc.suppressChannels = Array.from(new Set(valid));
      }
      const sep = asFiniteNumber(cc.complementarySeparation);
      if (sep !== undefined) nextCc.complementarySeparation = sep;
      if (Object.keys(nextCc).length > 0) nextColor.colorCleanup = nextCc;
    }

    if (c.calibration && typeof c.calibration === 'object') {
      const cal = c.calibration as Record<string, unknown>;
      const nextCal: NonNullable<NonNullable<IrisRecipePatch['color']>['calibration']> = {};
      const st = asFiniteNumber(cal.shadowTint);
      if (st !== undefined) nextCal.shadowTint = st;

      for (const key of ['redPrimary', 'greenPrimary', 'bluePrimary'] as const) {
        const p = cal[key];
        if (p && typeof p === 'object') {
          const po = p as Record<string, unknown>;
          const h = asFiniteNumber(po.h);
          const s = asFiniteNumber(po.s);
          if (h !== undefined || s !== undefined) {
            const curPrim = currentRecipe.color.calibration[key];
            nextCal[key] = {
              h: h ?? curPrim.h,
              s: s ?? curPrim.s,
            };
          }
        }
      }
      if (Object.keys(nextCal).length > 0) nextColor.calibration = nextCal;
    }

    if (c.toneCurve && typeof c.toneCurve === 'object') {
      const tc = c.toneCurve as Record<string, unknown>;
      const nextTc: NonNullable<NonNullable<IrisRecipePatch['color']>['toneCurve']> = {};
      for (const ch of ['rgb', 'r', 'g', 'b'] as const) {
        const pts = asCurvePoints(tc[ch]);
        if (pts) nextTc[ch] = pts;
      }
      if (Object.keys(nextTc).length > 0) nextColor.toneCurve = nextTc;
    }

    if (Object.keys(nextColor).length > 0) patch.color = nextColor;
  }

  // 4. Presence & detail
  if (rawPatch.presence && typeof rawPatch.presence === 'object') {
    const p = rawPatch.presence as Record<string, unknown>;
    const nextPres: NonNullable<IrisRecipePatch['presence']> = {};
    const dehaze = asFiniteNumber(p.dehaze);
    const clarity = asFiniteNumber(p.clarity);
    const vignette = asFiniteNumber(p.vignette);
    if (dehaze !== undefined) nextPres.dehaze = dehaze;
    if (clarity !== undefined) nextPres.clarity = clarity;
    if (vignette !== undefined) nextPres.vignette = vignette;

    if (p.detail && typeof p.detail === 'object') {
      const d = p.detail as Record<string, unknown>;
      const nextDet: NonNullable<NonNullable<IrisRecipePatch['presence']>['detail']> = {};
      const sh = asFiniteNumber(d.sharpening);
      const ld = asFiniteNumber(d.lumaDenoise);
      const cd = asFiniteNumber(d.colorDenoise);
      if (sh !== undefined) nextDet.sharpening = sh;
      if (ld !== undefined) nextDet.lumaDenoise = ld;
      if (cd !== undefined) nextDet.colorDenoise = cd;
      if (Object.keys(nextDet).length > 0) nextPres.detail = nextDet;
    }
    if (Object.keys(nextPres).length > 0) patch.presence = nextPres;
  }

  // 5. Universal masks (top-level `masks` or `patch.masks`)
  const rawMasks = Array.isArray(root.masks)
    ? root.masks
    : Array.isArray(rawPatch.masks)
      ? rawPatch.masks
      : null;

  if (rawMasks && rawMasks.length > 0) {
    const replaceAll = rawMasks.some(
      (m) => m && typeof m === 'object' && (m as AIRawMaskInstruction).action === 'replace_all',
    );
    const created: IrisMask[] = [];
    for (let i = 0; i < rawMasks.length && created.length < 4; i++) {
      const item = rawMasks[i];
      if (!item || typeof item !== 'object') continue;
      const sanitized = sanitizeMaskInstruction(
        item as AIRawMaskInstruction,
        currentRecipe.masks.length + created.length + 1,
      );
      if (sanitized) created.push(sanitized);
    }
    if (created.length > 0) {
      patch.masks = replaceAll ? created : [...created, ...currentRecipe.masks].slice(0, 8);
    }
  }

  // Validate by preview-applying with guardrails so summary can fallback cleanly
  const previewResult = applyRecipePatch(currentRecipe, patch);
  const diffs = diffRecipes(currentRecipe, previewResult);

  const summary =
    typeof root.summary === 'string' && root.summary.trim()
      ? root.summary.trim().slice(0, 80)
      : diffs.length > 0
        ? diffs
            .slice(0, 4)
            .map((d) => `${d.label} ${d.afterText}`)
            .join(' · ')
        : '已完成微调';

  const explanation =
    typeof root.explanation === 'string' && root.explanation.trim()
      ? root.explanation.trim().slice(0, 240)
      : summary;

  return { patch, summary, explanation };
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

export function buildOpenAIChatPayload(config: AIConfig, req: AIGradeRequest): Record<string, unknown> {
  const model = config.model.trim() || DEFAULT_MODELS.openai;
  const userContent: Array<Record<string, unknown>> = [
    { type: 'text', text: buildUserInstructionText(req) },
  ];

  if (req.previewDataUrl) {
    userContent.push({
      type: 'image_url',
      image_url: { url: req.previewDataUrl, detail: 'low' },
    });
  }
  if (req.referenceDataUrl) {
    userContent.push({
      type: 'image_url',
      image_url: { url: req.referenceDataUrl, detail: 'low' },
    });
  }

  const isReasoningModel = /^(o1|o3|o4|gpt-5)/i.test(model);
  const payload: Record<string, unknown> = {
    model,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_COLORIST_PROMPT },
      { role: 'user', content: userContent },
    ],
  };

  if (!isReasoningModel) {
    payload.temperature = 0.25;
  }

  return payload;
}

export function buildGeminiPayload(req: AIGradeRequest): Record<string, unknown> {
  const parts: Array<Record<string, unknown>> = [
    { text: buildUserInstructionText(req) },
  ];

  for (const dataUrl of [req.previewDataUrl, req.referenceDataUrl]) {
    if (!dataUrl) continue;
    const parsed = parseDataUrl(dataUrl);
    if (parsed) {
      parts.push({
        inline_data: {
          mime_type: parsed.mimeType,
          data: parsed.base64,
        },
      });
    }
  }

  return {
    system_instruction: {
      parts: [{ text: SYSTEM_COLORIST_PROMPT }],
    },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.25,
      responseMimeType: 'application/json',
    },
  };
}

export async function requestAIGrade(
  config: AIConfig,
  req: AIGradeRequest,
  transport: AIHttpTransport = defaultHttpTransport,
): Promise<AIGradeResult> {
  const apiKey = config.apiKey.trim();
  if (!apiKey) {
    throw new Error('请先在 API 设置中填写 OpenAI 或 Gemini API Key');
  }
  const baseUrl = (config.baseUrl || DEFAULT_BASE_URLS[config.provider]).trim().replace(/\/+$/, '');
  const model = config.model.trim() || DEFAULT_MODELS[config.provider];
  const source: IrisRecipe['source'] = req.referenceDataUrl ? 'ai_reference' : 'ai_prompt';

  if (config.provider === 'openai') {
    const payload = buildOpenAIChatPayload({ ...config, model }, req);
    const res = await transport({
      url: `${baseUrl}/chat/completions`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: req.signal,
    });
    if (!res.ok) {
      throw new Error(`OpenAI 调色请求失败 (${res.status}): ${res.text.slice(0, 220)}`);
    }
    const json = JSON.parse(res.text) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('OpenAI 未返回调色内容');
    }
    const parsed = parseAndSanitizeAIResponse(content, req.currentRecipe, source);
    return {
      ...parsed,
      modelUsed: json.model || model,
      provider: 'openai',
      usage: json.usage
        ? {
            promptTokens: json.usage.prompt_tokens,
            completionTokens: json.usage.completion_tokens,
            totalTokens: json.usage.total_tokens,
          }
        : undefined,
    };
  }

  // Google Gemini generateContent
  const payload = buildGeminiPayload(req);
  const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await transport({
    url,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: req.signal,
  });
  if (!res.ok) {
    throw new Error(`Gemini 调色请求失败 (${res.status}): ${res.text.slice(0, 220)}`);
  }
  const json = JSON.parse(res.text) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };
  const content = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n');
  if (!content) {
    throw new Error('Gemini 未返回调色内容');
  }
  const parsed = parseAndSanitizeAIResponse(content, req.currentRecipe, source);
  return {
    ...parsed,
    modelUsed: model,
    provider: 'gemini',
    usage: json.usageMetadata
      ? {
          promptTokens: json.usageMetadata.promptTokenCount,
          completionTokens: json.usageMetadata.candidatesTokenCount,
          totalTokens: json.usageMetadata.totalTokenCount,
        }
      : undefined,
  };
}
