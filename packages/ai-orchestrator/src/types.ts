import type { IrisMask, IrisRecipe, IrisRecipePatch } from '@iris/color-engine';

export type AIProvider = 'openai' | 'gemini';
export type AIEditMode = 'auto' | 'color_grade' | 'pixel_edit';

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

export interface AIImageEditHttpRequest {
  url: string;
  apiKey: string;
  model: string;
  prompt: string;
  imageBase64: string;
  imageMimeType: string;
  size: string;
  quality: 'low' | 'medium' | 'high';
  signal?: AbortSignal;
}

/** Optional pluggable multipart transport for OpenAI /images/edits (used in Tauri Rust proxy) */
export type AIImageEditTransport = (req: AIImageEditHttpRequest) => Promise<AIHttpResponse>;

export interface AIConfig {
  provider: AIProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
  /** Optional model ID for pixel-level AI image editing (e.g. gpt-image-2 / gpt-image-1 / gemini-2.5-flash-image) */
  imageModel?: string;
}

export interface AIModelInfo {
  id: string;
  label: string;
  provider: AIProvider;
  kind?: 'chat' | 'image';
  recommended?: boolean;
}

export interface AIImageEditRequest {
  prompt: string;
  /** Data URL (data:image/jpeg;base64,... or png) of current photo */
  imageDataUrl: string;
  quality?: 'low' | 'medium' | 'high';
  signal?: AbortSignal;
}

export interface AIImageEditResult {
  editedDataUrl: string;
  mimeType: string;
  modelUsed: string;
  provider: AIProvider;
  summary: string;
  usage?: {
    totalTokens?: number;
  };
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
