import { fetchAvailableImageModels } from './models.ts';
import {
  DEFAULT_BASE_URLS,
  type AIConfig,
  type AIHttpRequest,
  type AIHttpResponse,
  type AIHttpTransport,
  type AIImageEditHttpRequest,
  type AIImageEditRequest,
  type AIImageEditResult,
  type AIImageEditTransport,
} from './types.ts';

function splitDataUrl(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('无法解析当前图像数据');
  }
  return { mimeType: match[1], base64: match[2] };
}

function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function defaultHttpTransport(req: AIHttpRequest): Promise<AIHttpResponse> {
  const res = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    signal: req.signal,
  });
  const text = await res.text().catch(() => '');
  return { ok: res.ok, status: res.status, text };
}

async function defaultImageEditTransport(req: AIImageEditHttpRequest): Promise<AIHttpResponse> {
  const form = new FormData();
  form.append('model', req.model);
  form.append('prompt', req.prompt);
  form.append('size', req.size);
  form.append('quality', req.quality);
  const bytes = base64ToUint8Array(req.imageBase64);
  const ext = req.imageMimeType.includes('png') ? 'png' : 'jpg';
  const blob = new Blob([bytes as unknown as BlobPart], { type: req.imageMimeType });
  form.append('image', blob, `source.${ext}`);

  const res = await fetch(req.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${req.apiKey}`,
    },
    body: form,
    signal: req.signal,
  });
  const text = await res.text().catch(() => '');
  return { ok: res.ok, status: res.status, text };
}

export async function requestAIImageEdit(
  config: AIConfig,
  req: AIImageEditRequest,
  imageTransport: AIImageEditTransport = defaultImageEditTransport,
  httpTransport: AIHttpTransport = defaultHttpTransport,
): Promise<AIImageEditResult> {
  const apiKey = config.apiKey.trim();
  if (!apiKey) {
    throw new Error('请先在 API 设置中填写 OpenAI 或 Gemini API Key');
  }
  const baseUrl = (config.baseUrl || DEFAULT_BASE_URLS[config.provider]).trim().replace(/\/+$/, '');
  const { mimeType, base64 } = splitDataUrl(req.imageDataUrl);
  const quality = req.quality ?? 'medium';

  const enhancedPrompt = `${req.prompt.trim()}\n要求：保持原照片未提及区域的构图、透视、景物与自然光线高度一致，过渡真实自然，摄影级质感。`;

  if (config.provider === 'openai') {
    let imageModel = config.imageModel?.trim() || '';
    if (!imageModel) {
      // Auto-discover the best available gpt-image-* model on the user's account (e.g. gpt-image-2 / gpt-image-1)
      const detected = await fetchAvailableImageModels(config, req.signal, httpTransport).catch(() => []);
      imageModel = detected[0]?.id || 'gpt-image-1';
    }

    const res = await imageTransport({
      url: `${baseUrl}/images/edits`,
      apiKey,
      model: imageModel,
      prompt: enhancedPrompt,
      imageBase64: base64,
      imageMimeType: mimeType,
      size: 'auto',
      quality,
      signal: req.signal,
    });

    if (!res.ok) {
      throw new Error(`OpenAI 图像编辑失败 (${res.status}): ${res.text.slice(0, 220)}`);
    }

    const json = JSON.parse(res.text) as {
      output_format?: string;
      data?: Array<{ b64_json?: string; url?: string }>;
      usage?: { total_tokens?: number };
    };
    const first = json.data?.[0];
    if (!first?.b64_json && !first?.url) {
      throw new Error('图像编辑接口未返回生成的图片数据');
    }

    const outMime =
      json.output_format === 'jpeg'
        ? 'image/jpeg'
        : json.output_format === 'webp'
          ? 'image/webp'
          : 'image/png';
    const editedDataUrl = first.b64_json
      ? `data:${outMime};base64,${first.b64_json}`
      : (first.url as string);

    return {
      editedDataUrl,
      mimeType: outMime,
      modelUsed: imageModel,
      provider: 'openai',
      summary: `AI 像素改图完成（${imageModel}）`,
      usage: json.usage?.total_tokens ? { totalTokens: json.usage.total_tokens } : undefined,
    };
  }

  // Google Gemini native multimodal image editing
  const geminiImageModel = config.imageModel?.trim() || 'gemini-2.5-flash-image-preview';
  const url = `${baseUrl}/models/${encodeURIComponent(geminiImageModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: enhancedPrompt },
          { inline_data: { mime_type: mimeType, data: base64 } },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ['IMAGE', 'TEXT'],
    },
  };

  const res = await httpTransport({
    url,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: req.signal,
  });

  if (!res.ok) {
    throw new Error(`Gemini 图像编辑失败 (${res.status}): ${res.text.slice(0, 220)}`);
  }

  const json = JSON.parse(res.text) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { mimeType?: string; data?: string };
          inline_data?: { mime_type?: string; data?: string };
        }>;
      };
    }>;
  };
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const imgPart = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
  const outB64 = imgPart?.inlineData?.data || imgPart?.inline_data?.data;
  const outMime = imgPart?.inlineData?.mimeType || imgPart?.inline_data?.mime_type || 'image/png';
  if (!outB64) {
    throw new Error('Gemini 未返回编辑后的图像数据');
  }

  return {
    editedDataUrl: `data:${outMime};base64,${outB64}`,
    mimeType: outMime,
    modelUsed: geminiImageModel,
    provider: 'gemini',
    summary: `AI 像素改图完成（${geminiImageModel}）`,
  };
}
