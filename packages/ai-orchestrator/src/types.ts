import type { IrisMask, IrisRecipe, IrisRecipePatch } from '@iris/color-engine';

export type AIProvider = 'openai' | 'gemini';

export interface AIHttpRequest {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export interface AIHttpResponse {
  ok: boolean;
  status: number;
  text: string;
}

/** Optional pluggable HTTP transport (used in Tauri macOS .app to bypass WKWebView CORS) */
export type AIHttpTransport = (req: AIHttpRequest) => Promise<AIHttpResponse>;

export interface AIConfig {
  provider: AIProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface AIModelInfo {
  id: string;
  label: string;
  provider: AIProvider;
  recommended?: boolean;
}

export interface HistogramSummary {
  p5: number;
  p50: number;
  p95: number;
  highlightClipPct: number;
  shadowClipPct: number;
}

export interface AIConversationTurn {
  prompt: string;
  summary: string;
}

export interface AIGradeRequest {
  prompt: string;
  currentRecipe: IrisRecipe;
  /** Optional JPEG data URL (data:image/jpeg;base64,...) of current photo preview */
  previewDataUrl?: string;
  /** Optional JPEG data URL of a reference style photo */
  referenceDataUrl?: string;
  histogram?: HistogramSummary;
  history?: AIConversationTurn[];
  signal?: AbortSignal;
}

export interface AIGradeResult {
  patch: IrisRecipePatch;
  summary: string;
  explanation: string;
  modelUsed: string;
  provider: AIProvider;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface AIRawMaskInstruction {
  action?: 'add' | 'replace_all';
  type: IrisMask['type'];
  name?: string;
  x?: number;
  y?: number;
  rx?: number;
  ry?: number;
  angle?: number;
  feather?: number;
  chromaTolerance?: number;
  lumaTolerance?: number;
  invert?: boolean;
  adjustments?: Partial<IrisMask['adjustments']>;
}

export const DEFAULT_BASE_URLS: Record<AIProvider, string> = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
};

export const DEFAULT_MODELS: Record<AIProvider, string> = {
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
};
