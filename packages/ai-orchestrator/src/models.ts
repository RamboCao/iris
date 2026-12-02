import {
  DEFAULT_BASE_URLS,
  type AIConfig,
  type AIHttpTransport,
  type AIModelInfo,
  type AIProvider,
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

function normalizeBaseUrl(provider: AIProvider, baseUrl?: string): string {
  const raw = (baseUrl || DEFAULT_BASE_URLS[provider]).trim();
  return raw.replace(/\/+$/, '');
}

const OPENAI_EXCLUDED_PATTERNS = [
  /^text-embedding/i,
  /^embedding/i,
  /^whisper/i,
  /^tts/i,
  /^dall-e/i,
  /^gpt-image/i,
  /^omni-moderation/i,
  /^moderation/i,
  /^babbage/i,
  /^davinci/i,
  /^sora/i,
  /realtime/i,
  /audio/i,
  /transcribe/i,
  /search-preview/i,
];

function scoreOpenAIModel(id: string): number {
  const low = id.toLowerCase();
  if (low === 'gpt-4.1') return 100;
  if (low === 'gpt-4o') return 98;
  if (low === 'gpt-4.1-mini') return 96;
  if (low === 'gpt-4o-mini') return 95;
  if (low.startsWith('gpt-5') && !low.includes('nano')) return 94;
  if (low.startsWith('gpt-5')) return 90;
  if (low.startsWith('gpt-4.1')) return 88;
  if (low.startsWith('gpt-4o')) return 86;
  if (low.startsWith('o4-mini')) return 82;
  if (low.startsWith('o3')) return 80;
  if (low.startsWith('gpt-4')) return 70;
  return 10;
}

export function filterAndSortOpenAIModels(ids: string[]): AIModelInfo[] {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const filtered = unique.filter((id) => !OPENAI_EXCLUDED_PATTERNS.some((re) => re.test(id)));
  const list = filtered.length > 0 ? filtered : unique;

  return list
    .sort((a, b) => scoreOpenAIModel(b) - scoreOpenAIModel(a) || a.localeCompare(b))
    .map((id) => ({
      id,
      label: id,
      provider: 'openai' as const,
      recommended: scoreOpenAIModel(id) >= 90,
    }));
}

function scoreGeminiModel(id: string): number {
  const low = id.toLowerCase();
  if (low.includes('gemini-2.5-pro')) return 100;
  if (low.includes('gemini-2.5-flash') && !low.includes('lite')) return 98;
  if (low.includes('gemini-2.5-flash-lite')) return 92;
  if (low.includes('gemini-2.0-flash')) return 88;
  if (low.includes('gemini-1.5-pro')) return 82;
  if (low.includes('gemini-1.5-flash')) return 78;
  return 20;
}

export function filterAndSortGeminiModels(
  models: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>,
): AIModelInfo[] {
  const filtered = models
    .filter((m) => {
      if (!m.name) return false;
      const methods = m.supportedGenerationMethods ?? [];
      if (methods.length > 0 && !methods.includes('generateContent')) return false;
      const id = m.name.replace(/^models\//, '');
      return /gemini/i.test(id) && !/embedding|imagen|veo|aqa/i.test(id);
    })
    .map((m) => {
      const id = (m.name || '').replace(/^models\//, '');
      return {
        id,
        label: m.displayName ? `${m.displayName} (${id})` : id,
        provider: 'gemini' as const,
        recommended: scoreGeminiModel(id) >= 90,
      };
    });

  return filtered.sort((a, b) => scoreGeminiModel(b.id) - scoreGeminiModel(a.id) || a.id.localeCompare(b.id));
}

function scoreOpenAIImageModel(id: string): number {
  const low = id.toLowerCase();
  if (low === 'gpt-image-2') return 100;
  if (low === 'gpt-image-1.5') return 98;
  if (low === 'gpt-image-1') return 96;
  if (low.startsWith('gpt-image-2')) return 92;
  if (low.startsWith('gpt-image-1')) return 90;
  if (low.startsWith('gpt-image')) return 85;
  return 10;
}

export function filterAndSortOpenAIImageModels(ids: string[]): AIModelInfo[] {
  const unique = Array.from(new Set(ids.filter((id) => /^gpt-image/i.test(id))));
  return unique
    .sort((a, b) => scoreOpenAIImageModel(b) - scoreOpenAIImageModel(a) || a.localeCompare(b))
    .map((id) => ({
      id,
      label: id,
      provider: 'openai' as const,
      kind: 'image' as const,
      recommended: scoreOpenAIImageModel(id) >= 95,
    }));
}

export async function fetchAvailableImageModels(
  config: Pick<AIConfig, 'provider' | 'apiKey' | 'baseUrl'>,
  signal?: AbortSignal,
  transport: AIHttpTransport = defaultHttpTransport,
): Promise<AIModelInfo[]> {
  const apiKey = config.apiKey.trim();
  if (!apiKey) return [];
  const baseUrl = normalizeBaseUrl(config.provider, config.baseUrl);

  if (config.provider === 'openai') {
    const res = await transport({
      url: `${baseUrl}/models`,
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal,
    });
    if (!res.ok) return [];
    const json = JSON.parse(res.text) as { data?: Array<{ id?: string }> };
    const ids = (json.data ?? []).map((item) => item.id || '').filter(Boolean);
    return filterAndSortOpenAIImageModels(ids);
  }

  const url = `${baseUrl}/models?key=${encodeURIComponent(apiKey)}&pageSize=100`;
  const res = await transport({ url, method: 'GET', headers: {}, signal });
  if (!res.ok) return [];
  const json = JSON.parse(res.text) as {
    models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
  };
  return (json.models ?? [])
    .filter((m) => m.name && /image/i.test(m.name) && (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => {
      const id = (m.name || '').replace(/^models\//, '');
      return {
        id,
        label: m.displayName ? `${m.displayName} (${id})` : id,
        provider: 'gemini' as const,
        kind: 'image' as const,
        recommended: true,
      };
    });
}

export async function fetchAvailableModels(
  config: Pick<AIConfig, 'provider' | 'apiKey' | 'baseUrl'>,
  signal?: AbortSignal,
  transport: AIHttpTransport = defaultHttpTransport,
): Promise<AIModelInfo[]> {
  const apiKey = config.apiKey.trim();
  if (!apiKey) {
    throw new Error('请先输入 API Key');
  }
  const baseUrl = normalizeBaseUrl(config.provider, config.baseUrl);

  if (config.provider === 'openai') {
    const res = await transport({
      url: `${baseUrl}/models`,
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal,
    });
    if (!res.ok) {
      throw new Error(`OpenAI /models 请求失败 (${res.status}): ${res.text.slice(0, 180)}`);
    }
    const json = JSON.parse(res.text) as { data?: Array<{ id?: string }> };
    const ids = (json.data ?? []).map((item) => item.id || '').filter(Boolean);
    if (ids.length === 0) {
      throw new Error('接口返回的模型列表为空');
    }
    return filterAndSortOpenAIModels(ids);
  }

  // Google Gemini v1beta/models
  const url = `${baseUrl}/models?key=${encodeURIComponent(apiKey)}&pageSize=100`;
  const res = await transport({ url, method: 'GET', headers: {}, signal });
  if (!res.ok) {
    throw new Error(`Gemini /models 请求失败 (${res.status}): ${res.text.slice(0, 180)}`);
  }
  const json = JSON.parse(res.text) as {
    models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
  };
  const models = filterAndSortGeminiModels(json.models ?? []);
  if (models.length === 0) {
    throw new Error('未检测到支持 generateContent 的 Gemini 模型');
  }
  return models;
}
