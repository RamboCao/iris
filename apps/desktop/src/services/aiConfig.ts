import { invoke } from '@tauri-apps/api/core';
import {
  DEFAULT_BASE_URLS,
  DEFAULT_MODELS,
  type AIConfig,
  type AIHttpRequest,
  type AIHttpResponse,
  type AIHttpTransport,
  type AIModelInfo,
  type HistogramSummary,
} from '@iris/ai-orchestrator';
import type { HistogramData } from '@iris/color-engine';
import { isTauriRuntime } from './photoImport';

const AI_CONFIG_KEY = 'iris_byok_ai_config_v1';
const AI_MODELS_CACHE_KEY = 'iris_byok_models_cache_v1';

/**
 * Unified HTTP transport for OpenAI / Gemini API calls:
 * - Inside native Tauri Iris.app: routes via Rust `ai_http_request` (bypasses WKWebView CORS & honors macOS proxy)
 * - In browser dev mode: uses standard fetch()
 */
export const irisHttpTransport: AIHttpTransport = async (
  req: AIHttpRequest,
): Promise<AIHttpResponse> => {
  if (isTauriRuntime()) {
    return invoke<AIHttpResponse>('ai_http_request', {
      req: {
        url: req.url,
        method: req.method,
        headers: req.headers,
        body: req.body ?? null,
      },
    });
  }

  const res = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    signal: req.signal,
  });
  const text = await res.text().catch(() => '');
  return { ok: res.ok, status: res.status, text };
};

export function loadAIConfig(): AIConfig {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AIConfig>;
      const provider = parsed.provider === 'gemini' ? 'gemini' : 'openai';
      return {
        provider,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
        baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl
          : DEFAULT_BASE_URLS[provider],
        model: typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model
          : DEFAULT_MODELS[provider],
      };
    }
  } catch {
    // Ignore corrupt localStorage
  }
  return {
    provider: 'openai',
    apiKey: '',
    baseUrl: DEFAULT_BASE_URLS.openai,
    model: DEFAULT_MODELS.openai,
  };
}

export function saveAIConfig(config: AIConfig): void {
  localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(config));
}

export function loadCachedModels(): AIModelInfo[] {
  try {
    const raw = localStorage.getItem(AI_MODELS_CACHE_KEY);
    if (raw) return JSON.parse(raw) as AIModelInfo[];
  } catch {
    // ignore
  }
  return [];
}

export function saveCachedModels(models: AIModelInfo[]): void {
  localStorage.setItem(AI_MODELS_CACHE_KEY, JSON.stringify(models));
}

/** Downscales any image URL or File to a lightweight JPEG data URL for vision model analysis */
export function imageSourceToDataUrl(
  source: string | File,
  maxEdge = 768,
  quality = 0.82,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = source instanceof File ? URL.createObjectURL(source) : null;
    const finalSrc = objectUrl ?? (source as string);
    // Only set crossOrigin for external http(s) URLs; setting it on tauri://localhost in WKWebView can fail
    if (/^https?:\/\//i.test(finalSrc)) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      try {
        const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('2D canvas unavailable');
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      } catch (err) {
        reject(err);
      } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('无法读取图片预览以供 AI 分析'));
    };
    img.src = finalSrc;
  });
}

export function summarizeHistogramData(hist: HistogramData | null): HistogramSummary | undefined {
  if (!hist || hist.luma.length !== 256) return undefined;
  let total = 0;
  for (let i = 0; i < 256; i++) total += hist.luma[i];
  if (total <= 0) return undefined;

  const percentile = (q: number): number => {
    const target = total * q;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist.luma[i];
      if (acc >= target) return i / 255;
    }
    return 1;
  };

  let shadowClip = 0;
  let highlightClip = 0;
  for (let i = 0; i <= 4; i++) shadowClip += hist.luma[i];
  for (let i = 250; i <= 255; i++) highlightClip += hist.luma[i];

  return {
    p5: percentile(0.05),
    p50: percentile(0.5),
    p95: percentile(0.95),
    shadowClipPct: (shadowClip / total) * 100,
    highlightClipPct: (highlightClip / total) * 100,
  };
}
