import { useState } from 'react';
import {
  DEFAULT_BASE_URLS,
  DEFAULT_MODELS,
  fetchAvailableImageModels,
  fetchAvailableModels,
  type AIConfig,
  type AIModelInfo,
  type AIProvider,
} from '@iris/ai-orchestrator';
import { CheckCircle2, KeyRound, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { irisHttpTransport } from '../services/aiConfig';

interface AISettingsModalProps {
  config: AIConfig;
  cachedModels: AIModelInfo[];
  onSave: (config: AIConfig, models: AIModelInfo[]) => void;
  onClose: () => void;
}

export function AISettingsModal({
  config,
  cachedModels,
  onSave,
  onClose,
}: AISettingsModalProps) {
  const [provider, setProvider] = useState<AIProvider>(config.provider);
  const [apiKey, setApiKey] = useState(config.apiKey);
  const [baseUrl, setBaseUrl] = useState(config.baseUrl || DEFAULT_BASE_URLS[config.provider]);
  const [model, setModel] = useState(config.model || DEFAULT_MODELS[config.provider]);
  const [imageModel, setImageModel] = useState(config.imageModel || '');
  const [models, setModels] = useState<AIModelInfo[]>(
    cachedModels.filter((m) => m.provider === config.provider && m.kind !== 'image'),
  );
  const [imageModels, setImageModels] = useState<AIModelInfo[]>(
    cachedModels.filter((m) => m.provider === config.provider && m.kind === 'image'),
  );
  const [loadingModels, setLoadingModels] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleSwitchProvider = (next: AIProvider) => {
    setProvider(next);
    setBaseUrl(DEFAULT_BASE_URLS[next]);
    const filteredChat = cachedModels.filter((m) => m.provider === next && m.kind !== 'image');
    const filteredImg = cachedModels.filter((m) => m.provider === next && m.kind === 'image');
    setModels(filteredChat);
    setImageModels(filteredImg);
    setModel(filteredChat[0]?.id || DEFAULT_MODELS[next]);
    setImageModel(filteredImg[0]?.id || '');
    setStatusMsg(null);
  };

  const handleFetchModels = async () => {
    if (!apiKey.trim()) {
      setStatusMsg({ kind: 'err', text: '请先输入 API Key 再拉取模型列表' });
      return;
    }
    setLoadingModels(true);
    setStatusMsg(null);
    const t0 = performance.now();
    try {
      const cfg = { provider, apiKey: apiKey.trim(), baseUrl: baseUrl.trim() };
      const [chatList, imgList] = await Promise.all([
        fetchAvailableModels(cfg, undefined, irisHttpTransport),
        fetchAvailableImageModels(cfg, undefined, irisHttpTransport).catch(() => []),
      ]);
      const ms = Math.round(performance.now() - t0);
      setModels(chatList);
      setImageModels(imgList);
      if (chatList.length > 0 && !chatList.some((m) => m.id === model)) {
        setModel(chatList[0].id);
      }
      if (imgList.length > 0 && !imgList.some((m) => m.id === imageModel)) {
        setImageModel(imgList[0].id);
      }
      setStatusMsg({
        kind: 'ok',
        text: `连接成功 (${ms}ms) · 已拉取 ${chatList.length} 个调色模型${imgList.length ? ` + ${imgList.length} 个创意改图模型` : ''}`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : '拉取模型列表失败',
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleConfirm = () => {
    const nextConfig: AIConfig = {
      provider,
      apiKey: apiKey.trim(),
      baseUrl: baseUrl.trim() || DEFAULT_BASE_URLS[provider],
      model: model.trim() || DEFAULT_MODELS[provider],
      imageModel: imageModel.trim(),
    };
    const mergedCache = [
      ...cachedModels.filter((m) => m.provider !== provider),
      ...models,
      ...imageModels,
    ];
    onSave(nextConfig, mergedCache);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#1C1C1F] border border-[#3F3F47] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2E2E34] flex items-center justify-between bg-[#232327]">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#38BDF8]" />
            <span className="font-semibold text-[13px] text-[#ECECEF]">AI 引擎配置（BYOK 直连）</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#6E6E78] hover:text-[#ECECEF] p-0.5 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          {/* Provider Switch */}
          <div className="space-y-1.5">
            <label className="text-[11px] text-[#A0A0AA]">模型服务商</label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'openai', title: 'OpenAI（含兼容网关）', sub: '支持 GPT-4.1 / GPT-4o / 自定义 Base URL' },
                  { id: 'gemini', title: 'Google Gemini', sub: '支持 Gemini 2.5 Pro / Flash 多模态视觉' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSwitchProvider(p.id)}
                  className={`p-2.5 rounded-lg border text-left transition ${
                    provider === p.id
                      ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#ECECEF]'
                      : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA] hover:border-[#484852]'
                  }`}
                >
                  <div className="font-medium text-[12px]">{p.title}</div>
                  <div className="text-[10px] text-[#6E6E78] mt-0.5">{p.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* API Key */}
          <div className="space-y-1.5">
            <label className="text-[11px] text-[#A0A0AA]">API Key</label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={provider === 'openai' ? 'sk-proj-...' : 'AIzaSy...'}
              className="w-full px-3 py-2 rounded-lg bg-[#141416] border border-[#343844] focus:border-[#38BDF8] outline-none text-[#ECECEF] mono-num text-[12px]"
            />
          </div>

          {/* Base URL */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] text-[#A0A0AA]">Base URL</label>
              <button
                type="button"
                onClick={() => setBaseUrl(DEFAULT_BASE_URLS[provider])}
                className="text-[10px] text-[#6E6E78] hover:text-[#38BDF8]"
              >
                恢复默认
              </button>
            </div>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={DEFAULT_BASE_URLS[provider]}
              className="w-full px-3 py-2 rounded-lg bg-[#141416] border border-[#343844] focus:border-[#38BDF8] outline-none text-[#ECECEF] mono-num text-[12px]"
            />
          </div>

          {/* Dynamic /models Loader + Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] text-[#A0A0AA]">视觉调色模型</label>
              <button
                type="button"
                disabled={loadingModels}
                onClick={() => void handleFetchModels()}
                className="px-2.5 py-1 rounded bg-[#2A2A32] hover:bg-[#34343E] border border-[#3F3F47] text-[11px] text-[#38BDF8] flex items-center gap-1.5 transition disabled:opacity-50"
              >
                {loadingModels ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                <span>拉取模型列表 (/models)</span>
              </button>
            </div>

            {models.length > 0 ? (
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#141416] border border-[#343844] focus:border-[#38BDF8] outline-none text-[#ECECEF] mono-num text-[12px]"
              >
                {!models.some((m) => m.id === model) && model && (
                  <option value={model}>{model}（当前）</option>
                )}
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.recommended ? '★ ' : ''}
                    {m.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={DEFAULT_MODELS[provider]}
                className="w-full px-3 py-2 rounded-lg bg-[#141416] border border-[#343844] focus:border-[#38BDF8] outline-none text-[#ECECEF] mono-num text-[12px]"
              />
            )}

            {statusMsg && (
              <div
                className={`px-2.5 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 ${
                  statusMsg.kind === 'ok'
                    ? 'bg-[#22C55E]/10 border border-[#22C55E]/30 text-[#4ADE80]'
                    : 'bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#F87171]'
                }`}
              >
                {statusMsg.kind === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                <span className="break-all">{statusMsg.text}</span>
              </div>
            )}
          </div>

          {/* Image Edit Model Selector (gpt-image-2 / gpt-image-1 / Gemini Image) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] text-[#A0A0AA]">创意改图模型（像素级添加/消除物体）</label>
              <span className="text-[10px] text-[#6E6E78]">留空则自动探测可用 gpt-image 模型</span>
            </div>
            {imageModels.length > 0 ? (
              <select
                value={imageModel}
                onChange={(e) => setImageModel(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#141416] border border-[#343844] focus:border-[#38BDF8] outline-none text-[#ECECEF] mono-num text-[12px]"
              >
                {!imageModels.some((m) => m.id === imageModel) && imageModel && (
                  <option value={imageModel}>{imageModel}（当前）</option>
                )}
                {imageModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.recommended ? '★ ' : ''}
                    {m.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={imageModel}
                onChange={(e) => setImageModel(e.target.value)}
                placeholder={provider === 'openai' ? '自动选择（如 gpt-image-2 / gpt-image-1）' : 'gemini-2.5-flash-image-preview'}
                className="w-full px-3 py-2 rounded-lg bg-[#141416] border border-[#343844] focus:border-[#38BDF8] outline-none text-[#ECECEF] mono-num text-[12px]"
              />
            )}
          </div>

          <div className="p-2.5 rounded-lg bg-[#141416] border border-[#2A2A30] flex items-start gap-2 text-[10px] text-[#A0A0AA]">
            <ShieldCheck className="w-4 h-4 text-[#22C55E] shrink-0 mt-0.5" />
            <div>
              API Key 仅保存在本机浏览器 / 应用本地存储中，调图时仅将当前样片低清预览图（≤768px）直接发往你配置的接口，批量同步整组 100% 本地完成、零 Token 消耗。
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-[#2E2E34] bg-[#232327] flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setApiKey('');
              setStatusMsg(null);
            }}
            className="text-[11px] text-[#6E6E78] hover:text-[#EF4444]"
          >
            清除 Key
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-[#3F3F47] text-[#A0A0AA] hover:text-[#ECECEF] text-xs"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="px-4 py-1.5 rounded bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#09090B] font-medium text-xs"
            >
              保存配置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
