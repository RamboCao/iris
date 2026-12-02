import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRecipePatch, createDefaultRecipe } from '@iris/color-engine';
import {
  buildGeminiPayload,
  buildOpenAIChatPayload,
  filterAndSortGeminiModels,
  filterAndSortOpenAIModels,
  parseAndSanitizeAIResponse,
} from '../index.ts';

test('filterAndSortOpenAIModels filters non-chat endpoints and prioritizes vision chat models', () => {
  const models = filterAndSortOpenAIModels([
    'whisper-1',
    'text-embedding-3-large',
    'gpt-4o-mini',
    'gpt-4.1',
    'dall-e-3',
    'gpt-4o',
  ]);
  assert.deepEqual(
    models.map((m) => m.id),
    ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini'],
  );
  assert.equal(models[0].recommended, true);
});

test('filterAndSortGeminiModels keeps generateContent gemini models sorted by capability', () => {
  const models = filterAndSortGeminiModels([
    { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.0-flash', displayName: 'Gemini 2.0 Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
  ]);
  assert.deepEqual(
    models.map((m) => m.id),
    ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  );
});

test('parseAndSanitizeAIResponse extracts fenced JSON, creates U Point mask, and applies safely', () => {
  const current = createDefaultRecipe('rcp_test');
  const raw = `\`\`\`json
  {
    "summary": "远山控制点去雾 +45 · 蓝原色偏青",
    "explanation": "用控制点吸附远山并保留前景层次",
    "patch": {
      "basic": { "highlights": -42, "shadows": 28, "exposure": 9.9 },
      "color": {
        "calibration": { "bluePrimary": { "h": -22, "s": 18 } },
        "toneCurve": { "rgb": [0, 0.21, 0.51, 0.80, 1] }
      }
    },
    "masks": [
      {
        "action": "add",
        "type": "control_point",
        "name": "AI · 远山控制点",
        "x": 0.52,
        "y": 0.30,
        "rx": 0.26,
        "ry": 0.20,
        "adjustments": { "dehaze": 45, "exposure": -0.15 }
      }
    ]
  }
  \`\`\``;

  const res = parseAndSanitizeAIResponse(raw, current, 'ai_prompt');
  assert.equal(res.summary, '远山控制点去雾 +45 · 蓝原色偏青');
  assert.equal(res.patch.masks?.length, 1);
  assert.equal(res.patch.masks?.[0].type, 'control_point');

  const applied = applyRecipePatch(current, res.patch);
  assert.equal(applied.basic.exposure, 2.5); // safety guardrail clamped 9.9 -> 2.5
  assert.equal(applied.basic.highlights, -42);
  assert.equal(applied.color.calibration.bluePrimary.h, -22);
  assert.equal(applied.masks[0].adjustments.dehaze, 45);
});

test('buildOpenAIChatPayload and buildGeminiPayload include preview & reference images', () => {
  const current = createDefaultRecipe('rcp_ref');
  const dataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const openaiPayload = buildOpenAIChatPayload(
    { provider: 'openai', apiKey: 'test', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    { prompt: '仿照参考图色调', currentRecipe: current, previewDataUrl: dataUrl, referenceDataUrl: dataUrl },
  );
  assert.equal(openaiPayload.model, 'gpt-4o-mini');
  const msgs = openaiPayload.messages as Array<{ content: unknown }>;
  assert.equal(Array.isArray(msgs[1].content), true);
  assert.equal((msgs[1].content as unknown[]).length, 3);

  const geminiPayload = buildGeminiPayload({
    prompt: '仿照参考图色调',
    currentRecipe: current,
    previewDataUrl: dataUrl,
    referenceDataUrl: dataUrl,
  });
  const contents = geminiPayload.contents as Array<{ parts: unknown[] }>;
  assert.equal(contents[0].parts.length, 3);
});
