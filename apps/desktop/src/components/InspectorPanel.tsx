import { useRef, useState } from 'react';
import type { AIConfig, AIEditMode, AIModelInfo } from '@iris/ai-orchestrator';
import {
  DEFAULT_CURVE,
  HSL_COLOR_IDS,
  createDefaultRecipe,
  diffRecipes,
  type CurveChannelId,
  type CurvePoints,
  type HistogramData,
  type HslColorId,
  type IrisMask,
  type IrisRecipe,
} from '@iris/color-engine';
import { ImagePlus, KeyRound, Loader2, RefreshCw, RotateCcw, Sparkles, X } from 'lucide-react';
import { imageSourceToDataUrl } from '../services/aiConfig';
import type { AIEditRecord, EditSubTab, RightTab } from '../types/app';
import { HistogramView } from './HistogramView';
import { SliderControl } from './SliderControl';
import { ToneCurveEditor } from './ToneCurveEditor';

const HSL_META: Record<HslColorId, { name: string; short: string; color: string }> = {
  red: { name: '红色 (Red)', short: '红', color: '#EF4444' },
  orange: { name: '橙色 (Orange)', short: '橙', color: '#F97316' },
  yellow: { name: '黄色 (Yellow)', short: '黄', color: '#EAB308' },
  green: { name: '绿色 (Green)', short: '绿', color: '#22C55E' },
  aqua: { name: '青色 (Aqua)', short: '青', color: '#06B6D4' },
  blue: { name: '蓝色 (Blue)', short: '蓝', color: '#3B82F6' },
  purple: { name: '紫色 (Purple)', short: '紫', color: '#A855F7' },
  magenta: { name: '品红 (Magenta)', short: '品', color: '#EC4899' },
};

interface InspectorPanelProps {
  recipe: IrisRecipe;
  aiHistory: AIEditRecord[];
  aiConfig: AIConfig;
  cachedModels: AIModelInfo[];
  refreshingModels: boolean;
  aiEditMode: AIEditMode;
  hasPixelEdit: boolean;
  aiLoading: boolean;
  aiError: string | null;
  histogram: HistogramData | null;
  rightTab: RightTab;
  editSub: EditSubTab;
  selectedMaskId: string | null;
  showMaskHeatmap: boolean;
  showMaskHandle: boolean;
  onChangeRightTab: (tab: RightTab) => void;
  onChangeEditSub: (sub: EditSubTab) => void;
  onChangeAIEditMode: (mode: AIEditMode) => void;
  onQuickChangeModel: (kind: 'chat' | 'image', modelId: string) => void;
  onRefreshModels: () => void;
  onResetPixelEdit: () => void;
  onUpdateRecipe: (updater: (prev: IrisRecipe) => IrisRecipe) => void;
  onRunAI: (prompt: string, referenceDataUrl?: string) => void;
  onOpenAISettings: () => void;
  onUndoAI: (index: number) => void;
  onPeekAIRound: (recipe: IrisRecipe | null) => void;
  onAddMask: (type: IrisMask['type']) => void;
  onSelectMask: (id: string | null) => void;
  onToggleMaskHeatmap: (on: boolean) => void;
  onToggleMaskHandle: (on: boolean) => void;
}

export function InspectorPanel({
  recipe,
  aiHistory,
  aiConfig,
  cachedModels,
  refreshingModels,
  aiEditMode,
  hasPixelEdit,
  aiLoading,
  aiError,
  histogram,
  rightTab,
  editSub,
  selectedMaskId,
  showMaskHeatmap,
  showMaskHandle,
  onChangeRightTab,
  onChangeEditSub,
  onChangeAIEditMode,
  onQuickChangeModel,
  onRefreshModels,
  onResetPixelEdit,
  onUpdateRecipe,
  onRunAI,
  onOpenAISettings,
  onUndoAI,
  onPeekAIRound,
  onAddMask,
  onSelectMask,
  onToggleMaskHeatmap,
  onToggleMaskHandle,
}: InspectorPanelProps) {
  const [aiInput, setAiInput] = useState('');
  const [refImage, setRefImage] = useState<{ name: string; dataUrl: string } | null>(null);
  const [hslChannel, setHslChannel] = useState<HslColorId>('blue');
  const refInputRef = useRef<HTMLInputElement>(null);

  const chatModelOptions = cachedModels.filter(
    (m) => m.provider === aiConfig.provider && m.kind !== 'image',
  );
  const imageModelOptions = cachedModels.filter(
    (m) => m.provider === aiConfig.provider && m.kind === 'image',
  );
  const isImageSelectMode = aiEditMode === 'pixel_edit';
  const activeSelectModels = isImageSelectMode ? imageModelOptions : chatModelOptions;
  const activeSelectedModelId = isImageSelectMode
    ? aiConfig.imageModel || imageModelOptions[0]?.id || ''
    : aiConfig.model;

  const beforeAI = aiHistory[0]?.beforeRecipe ?? null;
  const latestDiffs = beforeAI ? diffRecipes(beforeAI, recipe) : [];

  const lightMod =
    recipe.basic.exposure !== 0 ||
    recipe.basic.contrast !== 0 ||
    recipe.basic.highlights !== 0 ||
    recipe.basic.shadows !== 0 ||
    recipe.presence.dehaze !== 0 ||
    recipe.presence.vignette !== 0 ||
    recipe.presence.detail.sharpening !== 0 ||
    recipe.presence.detail.lumaDenoise !== 0;

  const curveMod = (['rgb', 'r', 'g', 'b'] as CurveChannelId[]).some((ch) =>
    recipe.color.toneCurve[ch].some((v, i) => Math.abs(v - DEFAULT_CURVE[i]) > 0.005),
  );

  const colorMod =
    recipe.whiteBalance.tempShift !== 0 ||
    recipe.whiteBalance.tintShift !== 0 ||
    recipe.color.vibrance !== 0 ||
    recipe.color.colorCleanup.suppressChannels.length > 0 ||
    HSL_COLOR_IDS.some(
      (id) =>
        recipe.color.hsl[id].h !== 0 ||
        recipe.color.hsl[id].s !== 0 ||
        recipe.color.hsl[id].l !== 0,
    );

  const cal = recipe.color.calibration;
  const calMod =
    cal.shadowTint !== 0 ||
    cal.redPrimary.h !== 0 ||
    cal.redPrimary.s !== 0 ||
    cal.greenPrimary.h !== 0 ||
    cal.greenPrimary.s !== 0 ||
    cal.bluePrimary.h !== 0 ||
    cal.bluePrimary.s !== 0;

  const selectedMask =
    recipe.masks.find((m) => m.id === selectedMaskId) ?? recipe.masks[0] ?? null;

  const submitAI = () => {
    if (aiLoading) return;
    const trimmed = aiInput.trim();
    if (!trimmed && !refImage) return;
    onRunAI(trimmed || '提取参考图的影调与色彩氛围并应用到当前照片', refImage?.dataUrl);
    setAiInput('');
  };

  const handlePickRefImage = async (file: File) => {
    try {
      const dataUrl = await imageSourceToDataUrl(file, 768, 0.82);
      setRefImage({ name: file.name, dataUrl });
    } catch {
      // ignore invalid reference file
    }
  };

  const revertPath = (path: string) => {
    if (!beforeAI) return;
    onUpdateRecipe((cur) => {
      const next = structuredClone(cur);
      if (path === 'basic.exposure') next.basic.exposure = beforeAI.basic.exposure;
      if (path === 'basic.contrast') next.basic.contrast = beforeAI.basic.contrast;
      if (path === 'basic.highlights') next.basic.highlights = beforeAI.basic.highlights;
      if (path === 'basic.shadows') next.basic.shadows = beforeAI.basic.shadows;
      if (path === 'basic.whites') next.basic.whites = beforeAI.basic.whites;
      if (path === 'basic.blacks') next.basic.blacks = beforeAI.basic.blacks;
      if (path === 'presence.dehaze') next.presence.dehaze = beforeAI.presence.dehaze;
      if (path === 'presence.clarity') next.presence.clarity = beforeAI.presence.clarity;
      if (path === 'presence.vignette') next.presence.vignette = beforeAI.presence.vignette;
      if (path === 'presence.detail.sharpening') next.presence.detail.sharpening = beforeAI.presence.detail.sharpening;
      if (path === 'presence.detail.lumaDenoise') next.presence.detail.lumaDenoise = beforeAI.presence.detail.lumaDenoise;
      if (path === 'presence.detail.colorDenoise') next.presence.detail.colorDenoise = beforeAI.presence.detail.colorDenoise;
      if (path === 'whiteBalance.tempShift') next.whiteBalance.tempShift = beforeAI.whiteBalance.tempShift;
      if (path === 'whiteBalance.tintShift') next.whiteBalance.tintShift = beforeAI.whiteBalance.tintShift;
      if (path === 'color.vibrance') next.color.vibrance = beforeAI.color.vibrance;
      if (path === 'color.saturation') next.color.saturation = beforeAI.color.saturation;
      if (path.startsWith('color.hsl.')) {
        const ch = path.split('.')[2] as HslColorId;
        if (next.color.hsl[ch] && beforeAI.color.hsl[ch]) {
          next.color.hsl[ch] = { ...beforeAI.color.hsl[ch] };
        }
      }
      if (path === 'color.calibration.shadowTint') next.color.calibration.shadowTint = beforeAI.color.calibration.shadowTint;
      if (path === 'color.calibration.redPrimary.h') next.color.calibration.redPrimary.h = beforeAI.color.calibration.redPrimary.h;
      if (path === 'color.calibration.redPrimary.s') next.color.calibration.redPrimary.s = beforeAI.color.calibration.redPrimary.s;
      if (path === 'color.calibration.greenPrimary.h') next.color.calibration.greenPrimary.h = beforeAI.color.calibration.greenPrimary.h;
      if (path === 'color.calibration.greenPrimary.s') next.color.calibration.greenPrimary.s = beforeAI.color.calibration.greenPrimary.s;
      if (path === 'color.calibration.bluePrimary.h') next.color.calibration.bluePrimary.h = beforeAI.color.calibration.bluePrimary.h;
      if (path === 'color.calibration.bluePrimary.s') next.color.calibration.bluePrimary.s = beforeAI.color.calibration.bluePrimary.s;
      if (path.startsWith('color.toneCurve.')) {
        const ch = path.split('.')[2] as CurveChannelId;
        next.color.toneCurve[ch] = [...beforeAI.color.toneCurve[ch]] as CurvePoints;
      }
      if (path === 'color.colorCleanup.suppressChannels') {
        next.color.colorCleanup.suppressChannels = [...beforeAI.color.colorCleanup.suppressChannels];
      }
      if (path === 'masks') {
        next.masks = structuredClone(beforeAI.masks);
      }
      return next;
    });
  };

  const updateSelectedMask = (updater: (m: IrisMask) => IrisMask) => {
    if (!selectedMask) return;
    onUpdateRecipe((cur) => ({
      ...cur,
      masks: cur.masks.map((m) => (m.id === selectedMask.id ? updater(structuredClone(m)) : m)),
    }));
  };

  return (
    <aside className="w-[324px] shrink-0 border-l border-[#2E2E34] bg-[#1C1C1F] flex flex-col min-h-0 overflow-hidden">
      <HistogramView histogram={histogram} />

      {/* 4 Primary Workspace Tabs */}
      <div className="px-2.5 py-2 border-b border-[#2E2E34] bg-[#19191C] shrink-0">
        <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-[#141416] border border-[#2A2A30]">
          {(
            [
              { id: 'ai', label: 'AI', dot: false },
              { id: 'edit', label: '调色', dot: lightMod || curveMod || colorMod || calMod },
              { id: 'mask', label: '蒙版', dot: recipe.masks.length > 0 },
              { id: 'crop', label: '裁剪', dot: recipe.geometry.straighten !== 0 },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeRightTab(t.id)}
              className={`py-1.5 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition ${
                rightTab === t.id
                  ? 'bg-[#2A2A32] text-[#38BDF8]'
                  : 'text-[#A0A0AA] hover:text-[#ECECEF]'
              }`}
            >
              <span>{t.label}</span>
              {t.dot && <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8]" />}
            </button>
          ))}
        </div>
      </div>

      {/* Active Workspace Content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* ================= TAB 1: AI ================= */}
        {rightTab === 'ai' && (
          <div className="p-3 space-y-3">
            <input
              ref={refInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handlePickRefImage(file);
                e.target.value = '';
              }}
            />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[#ECECEF]">
                <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>自然语言与参考图调色</span>
              </div>
              <button
                type="button"
                onClick={onOpenAISettings}
                title="配置 OpenAI / Gemini BYOK API Key 与模型"
                className={`mono-num text-[10px] px-1.5 py-0.5 rounded border flex items-center gap-1 transition max-w-[148px] truncate ${
                  aiConfig.apiKey
                    ? 'bg-[#38BDF8]/10 text-[#38BDF8] border-[#38BDF8]/40 hover:bg-[#38BDF8]/20'
                    : 'bg-[#23262E] text-[#A0A0AA] border-[#2E3340] hover:text-[#ECECEF]'
                }`}
              >
                <KeyRound className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">
                  {aiConfig.apiKey
                    ? `${aiConfig.provider === 'gemini' ? 'Gemini' : 'OpenAI'} · ${aiConfig.model}`
                    : '配置 API Key'}
                </span>
              </button>
            </div>

            {!aiConfig.apiKey && (
              <button
                type="button"
                onClick={onOpenAISettings}
                className="w-full px-2.5 py-2 rounded-lg bg-[#F59E0B]/10 hover:bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-left text-[11px] text-[#FBBF24] flex items-center justify-between gap-2 transition"
              >
                <span>尚未配置 API Key，点击此处填写 OpenAI / Gemini Key</span>
                <span className="shrink-0 underline">去配置 →</span>
              </button>
            )}

            {/* AI Mode Switcher: Auto Intent / Non-Destructive Color Grade / Generative Pixel Edit */}
            <div className="space-y-1">
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#141416] border border-[#2A2A30] text-[10px]">
                {(
                  [
                    { id: 'auto', label: '智能识别' },
                    { id: 'color_grade', label: '无损调色' },
                    { id: 'pixel_edit', label: '像素改图' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => onChangeAIEditMode(m.id)}
                    className={`py-1 rounded-md font-medium transition ${
                      aiEditMode === m.id
                        ? m.id === 'pixel_edit'
                          ? 'bg-[#2E253B] text-[#C084FC]'
                          : 'bg-[#2A2A32] text-[#38BDF8]'
                        : 'text-[#A0A0AA] hover:text-[#ECECEF]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between text-[10px] text-[#6E6E78] px-0.5">
                <span>
                  {aiEditMode === 'auto'
                    ? '自动区分调色滑块与增删物体改图'
                    : aiEditMode === 'pixel_edit'
                      ? `调用 ${aiConfig.imageModel || 'gpt-image'} 生成像素改图图层`
                      : '仅改无损调色参数，零像素重绘'}
                </span>
                {hasPixelEdit && (
                  <button
                    type="button"
                    onClick={onResetPixelEdit}
                    className="text-[#C084FC] hover:text-white underline shrink-0 ml-1"
                  >
                    还原原片像素
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-[#343844] focus-within:border-[#38BDF8] bg-[#141519] transition">
              {refImage && (
                <div className="px-2.5 pt-2 flex items-center gap-2">
                  <div className="relative w-10 h-10 rounded overflow-hidden border border-[#38BDF8]/50 shrink-0">
                    <img src={refImage.dataUrl} alt={refImage.name} className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] text-[#38BDF8]">参考图提色模式已挂载</div>
                    <div className="text-[10px] text-[#A0A0AA] truncate mono-num">{refImage.name}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRefImage(null)}
                    className="p-1 rounded text-[#6E6E78] hover:text-[#ECECEF] hover:bg-[#23262E]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              <textarea
                rows={3}
                value={aiInput}
                disabled={aiLoading}
                onChange={(e) => setAiInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault();
                    submitAI();
                  }
                }}
                placeholder={
                  aiConfig.apiKey
                    ? aiEditMode === 'pixel_edit'
                      ? '描述你想增删或替换的内容，如：在前景草地上放一只可爱的橘色小猫、消除右下角路人...'
                      : '描述你想调的效果或改图内容，如：远山控制点去雾、放一只小猫、蓝原色偏青...'
                    : '请先点击上方「配置 API Key」填入你的 OpenAI / Gemini Key...'
                }
                className="w-full bg-transparent px-2.5 pt-2 pb-1 text-[12px] text-[#ECECEF] placeholder-[#6E6E78] resize-none outline-none leading-relaxed disabled:opacity-60"
              />

              {/* Inline Model Picker Bar inside AI Prompt Box */}
              <div className="px-2 py-1.5 border-t border-[#22252E] flex items-center gap-1.5">
                <span className="text-[10px] text-[#6E6E78] shrink-0">
                  {isImageSelectMode ? '改图模型' : '调色模型'}
                </span>
                <select
                  value={activeSelectedModelId}
                  disabled={aiLoading || !aiConfig.apiKey}
                  onChange={(e) =>
                    onQuickChangeModel(isImageSelectMode ? 'image' : 'chat', e.target.value)
                  }
                  className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-[#1D2028] hover:bg-[#242834] border border-[#2E3340] text-[10px] text-[#ECECEF] mono-num outline-none focus:border-[#38BDF8] disabled:opacity-50"
                >
                  {isImageSelectMode && !activeSelectedModelId && (
                    <option value="">自动探测 gpt-image 模型</option>
                  )}
                  {activeSelectedModelId &&
                    !activeSelectModels.some((m) => m.id === activeSelectedModelId) && (
                      <option value={activeSelectedModelId}>{activeSelectedModelId}</option>
                    )}
                  {activeSelectModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.recommended ? '★ ' : ''}
                      {m.id}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={refreshingModels || !aiConfig.apiKey}
                  onClick={onRefreshModels}
                  title="立即刷新可用模型列表 (/models)"
                  className="p-1 rounded bg-[#1D2028] hover:bg-[#2A2E3A] border border-[#2E3340] text-[#A0A0AA] hover:text-[#38BDF8] disabled:opacity-40 transition shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${refreshingModels ? 'animate-spin text-[#38BDF8]' : ''}`} />
                </button>
              </div>

              <div className="flex items-center justify-between px-2 pb-2 pt-1 border-t border-[#1E2028]">
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => refInputRef.current?.click()}
                  className="px-2 py-1 rounded bg-[#23262E] hover:bg-[#2D313B] text-[10px] text-[#A0A0AA] hover:text-[#ECECEF] flex items-center gap-1 transition"
                >
                  <ImagePlus className="w-3 h-3 text-[#38BDF8]" />
                  <span>{refImage ? '更换参考图' : '参考图提色'}</span>
                </button>
                <button
                  type="button"
                  disabled={aiLoading || (!aiInput.trim() && !refImage)}
                  onClick={submitAI}
                  className={`px-3 py-1 rounded disabled:opacity-50 text-[#09090B] text-[11px] font-medium flex items-center gap-1 transition ${
                    aiEditMode === 'pixel_edit'
                      ? 'bg-[#C084FC] hover:bg-[#A855F7]'
                      : 'bg-[#38BDF8] hover:bg-[#0EA5E9]'
                  }`}
                >
                  {aiLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>
                    {aiLoading
                      ? '处理中...'
                      : aiEditMode === 'pixel_edit'
                        ? '执行改图 ↵'
                        : '执行调图 ↵'}
                  </span>
                </button>
              </div>
            </div>

            {aiError && (
              <div className="px-2.5 py-2 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 text-[11px] text-[#F87171] break-words">
                {aiError}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[10px] text-[#6E6E78]">
                {aiEditMode === 'pixel_edit' ? '创意改图快捷指令：' : '快捷指令（调色与改图）：'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(aiEditMode === 'pixel_edit'
                  ? [
                      { label: '前景放只小猫', prompt: '在前景湖边草地上自然地放一只可爱的橘色小猫' },
                      { label: '天空加极光', prompt: '在夜空与雪山上方自然融入淡淡的绿色极光' },
                      { label: '消除杂物路人', prompt: '自然消除画面边缘的杂物和路人，保持风光纯净' },
                      { label: '加几只飞鸟', prompt: '在远山天空中自然点缀几只展翅高飞的飞鸟' },
                    ]
                  : [
                      { label: '控制点去雾', prompt: '在远山位置放一个控制点局部去雾，保留前景雾气' },
                      { label: '剔除黄紫杂色', prompt: '去掉画面发脏的黄紫杂色，让色彩更干净' },
                      { label: '柔和 S 曲线', prompt: '拉一条柔和 S 曲线，高光压回来出细节' },
                      { label: '三原色青橙', prompt: '三原色蓝原色偏青、红原色微暖，做电影青橙' },
                      ...(aiEditMode === 'auto'
                        ? [{ label: '✨ 放只小猫', prompt: '在前景草地上自然地放一只可爱的橘色小猫' }]
                        : []),
                    ]
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => onRunAI(item.prompt, refImage?.dataUrl)}
                    className="px-2 py-1 rounded bg-[#23262E] hover:bg-[#2D313B] disabled:opacity-50 text-[11px] text-[#A0A0AA] hover:text-[#ECECEF] transition"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {latestDiffs.length > 0 && beforeAI && (
              <div className="rounded-lg bg-[#141416] border border-[#2E2E34] overflow-hidden">
                <div className="px-2.5 py-2 border-b border-[#232327] flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#ECECEF]">
                    本轮 AI 改动明细（{latestDiffs.length} 项）
                  </span>
                  <button
                    type="button"
                    onMouseDown={() => onPeekAIRound(beforeAI)}
                    onMouseUp={() => onPeekAIRound(null)}
                    onMouseLeave={() => onPeekAIRound(null)}
                    className="px-2 py-0.5 rounded text-[10px] text-[#F59E0B] bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 border border-[#F59E0B]/30"
                  >
                    按住对比本轮
                  </button>
                </div>
                <div className="p-2.5 space-y-1.5 text-[11px]">
                  {latestDiffs.map((d) => (
                    <div key={d.path} className="flex items-center justify-between gap-2 py-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          onChangeRightTab(d.tab);
                          if (d.tab === 'edit' && d.sub) onChangeEditSub(d.sub);
                        }}
                        className="text-[#A0A0AA] hover:text-[#38BDF8] truncate text-left"
                      >
                        {d.label} →
                      </button>
                      <div className="flex items-center gap-1.5 mono-num text-[10px] shrink-0">
                        <span className="text-[#F59E0B]">{d.beforeText}</span>
                        <span className="text-[#6E6E78]">→</span>
                        <span className="text-[#38BDF8]">{d.afterText}</span>
                        <button
                          type="button"
                          onClick={() => revertPath(d.path)}
                          title="还原此单项"
                          className="text-[#6E6E78] hover:text-white px-1 rounded hover:bg-[#2E2E34]"
                        >
                          ↺
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {aiHistory.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] text-[#6E6E78]">多轮调整记录</div>
                {aiHistory.slice(0, 5).map((rec, idx) => (
                  <div
                    key={rec.id}
                    className="px-2.5 py-1.5 rounded-lg bg-[#141519] border border-[#2A2D36] flex items-center justify-between gap-2 text-[10px]"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[#ECECEF] truncate flex items-center gap-1">
                        {rec.mode === 'pixel_edit' && (
                          <span className="px-1 rounded bg-[#C084FC]/15 text-[#C084FC] text-[9px] shrink-0">
                            像素改图
                          </span>
                        )}
                        {rec.referenceUsed && (
                          <span className="px-1 rounded bg-[#38BDF8]/15 text-[#38BDF8] text-[9px] shrink-0">
                            参考图
                          </span>
                        )}
                        <span className="truncate">“{rec.prompt}”</span>
                      </div>
                      <div className="text-[#A0A0AA] truncate mono-num">{rec.summary}</div>
                      {rec.explanation && rec.explanation !== rec.summary && (
                        <div className="text-[#6E6E78] line-clamp-2 leading-snug">{rec.explanation}</div>
                      )}
                      {rec.modelUsed && (
                        <div className="text-[9px] text-[#6E6E78] mono-num">
                          {rec.modelUsed}
                          {rec.tokensUsed ? ` · ${rec.tokensUsed} tok` : ''}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onUndoAI(idx)}
                      className="shrink-0 text-[#A0A0AA] hover:text-[#ECECEF] px-1.5 py-0.5 rounded hover:bg-[#23262E]"
                    >
                      撤回
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: GLOBAL EDIT ================= */}
        {rightTab === 'edit' && (
          <div className="p-3 space-y-3.5">
            <div className="grid grid-cols-4 gap-1 text-[11px]">
              {(
                [
                  { id: 'light', label: '光影', dot: lightMod },
                  { id: 'curve', label: '曲线', dot: curveMod },
                  { id: 'color', label: '色彩', dot: colorMod },
                  { id: 'cal', label: '校准', dot: calMod },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onChangeEditSub(s.id)}
                  className={`py-1 rounded border transition flex items-center justify-center gap-1 ${
                    editSub === s.id
                      ? 'border-[#38BDF8] bg-[#38BDF8]/12 text-[#ECECEF] font-medium'
                      : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA] hover:text-[#ECECEF]'
                  }`}
                >
                  <span>{s.label}</span>
                  {s.dot && <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8]" />}
                </button>
              ))}
            </div>

            {editSub === 'light' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#ECECEF]">全局光影与细节</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRecipe((r) => {
                        const def = createDefaultRecipe();
                        return { ...r, basic: def.basic, presence: def.presence };
                      })
                    }
                    className="text-[10px] text-[#6E6E78] hover:text-[#ECECEF]"
                  >
                    重置本页
                  </button>
                </div>

                <SliderControl
                  label="曝光度"
                  value={recipe.basic.exposure}
                  min={-2.5}
                  max={2.5}
                  step={0.05}
                  beforeValue={beforeAI?.basic.exposure}
                  formatValue={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} EV`}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, basic: { ...r.basic, exposure: v } }))}
                  onRevertSingle={() => revertPath('basic.exposure')}
                />
                <SliderControl
                  label="对比度"
                  value={recipe.basic.contrast}
                  min={-100}
                  max={100}
                  beforeValue={beforeAI?.basic.contrast}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, basic: { ...r.basic, contrast: v } }))}
                  onRevertSingle={() => revertPath('basic.contrast')}
                />
                <SliderControl
                  label="高光 (Sigmoid 滚落)"
                  value={recipe.basic.highlights}
                  min={-100}
                  max={100}
                  beforeValue={beforeAI?.basic.highlights}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, basic: { ...r.basic, highlights: v } }))}
                  onRevertSingle={() => revertPath('basic.highlights')}
                />
                <SliderControl
                  label="阴影"
                  value={recipe.basic.shadows}
                  min={-100}
                  max={100}
                  beforeValue={beforeAI?.basic.shadows}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, basic: { ...r.basic, shadows: v } }))}
                  onRevertSingle={() => revertPath('basic.shadows')}
                />
                <SliderControl
                  label="白色色阶"
                  value={recipe.basic.whites}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, basic: { ...r.basic, whites: v } }))}
                />
                <SliderControl
                  label="黑色色阶"
                  value={recipe.basic.blacks}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, basic: { ...r.basic, blacks: v } }))}
                />

                <div className="pt-2.5 border-t border-[#26262C] space-y-2.5">
                  <SliderControl
                    label="去雾 (Dehaze)"
                    value={recipe.presence.dehaze}
                    min={0}
                    max={100}
                    beforeValue={beforeAI?.presence.dehaze}
                    onChange={(v) => onUpdateRecipe((r) => ({ ...r, presence: { ...r.presence, dehaze: v } }))}
                    onRevertSingle={() => revertPath('presence.dehaze')}
                  />
                  <SliderControl
                    label="清晰度 (Clarity)"
                    value={recipe.presence.clarity}
                    min={-100}
                    max={100}
                    onChange={(v) => onUpdateRecipe((r) => ({ ...r, presence: { ...r.presence, clarity: v } }))}
                  />
                  <SliderControl
                    label="暗角"
                    value={recipe.presence.vignette}
                    min={0}
                    max={100}
                    beforeValue={beforeAI?.presence.vignette}
                    formatValue={(v) => `${Math.round(v)}`}
                    onChange={(v) => onUpdateRecipe((r) => ({ ...r, presence: { ...r.presence, vignette: v } }))}
                    onRevertSingle={() => revertPath('presence.vignette')}
                  />
                </div>

                <div className="pt-2.5 border-t border-[#26262C] space-y-2.5">
                  <div className="text-[10px] text-[#6E6E78]">细节 · 锐化与物理降噪</div>
                  <SliderControl
                    label="锐化 (Sharpening)"
                    value={recipe.presence.detail.sharpening}
                    min={0}
                    max={100}
                    formatValue={(v) => `${Math.round(v)}`}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        presence: { ...r.presence, detail: { ...r.presence.detail, sharpening: v } },
                      }))
                    }
                  />
                  <SliderControl
                    label="亮度降噪 (Luma Denoise)"
                    value={recipe.presence.detail.lumaDenoise}
                    min={0}
                    max={100}
                    formatValue={(v) => `${Math.round(v)}`}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        presence: { ...r.presence, detail: { ...r.presence.detail, lumaDenoise: v } },
                      }))
                    }
                  />
                  <SliderControl
                    label="色彩降噪 (Color Denoise)"
                    value={recipe.presence.detail.colorDenoise}
                    min={0}
                    max={100}
                    formatValue={(v) => `${Math.round(v)}`}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        presence: { ...r.presence, detail: { ...r.presence.detail, colorDenoise: v } },
                      }))
                    }
                  />
                </div>
              </div>
            )}

            {editSub === 'curve' && (
              <ToneCurveEditor
                curves={recipe.color.toneCurve}
                beforeCurves={beforeAI?.color.toneCurve ?? null}
                onChangeCurve={(ch, pts) =>
                  onUpdateRecipe((r) => ({
                    ...r,
                    color: { ...r.color, toneCurve: { ...r.color.toneCurve, [ch]: pts } },
                  }))
                }
              />
            )}

            {editSub === 'color' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#ECECEF]">白平衡与色彩</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRecipe((r) => {
                        const def = createDefaultRecipe();
                        return {
                          ...r,
                          whiteBalance: def.whiteBalance,
                          color: {
                            ...r.color,
                            vibrance: 0,
                            saturation: 0,
                            hsl: def.color.hsl,
                            colorCleanup: def.color.colorCleanup,
                          },
                        };
                      })
                    }
                    className="text-[10px] text-[#6E6E78] hover:text-[#ECECEF]"
                  >
                    重置本页
                  </button>
                </div>

                <SliderControl
                  label="色温"
                  value={recipe.whiteBalance.tempShift}
                  min={-50}
                  max={50}
                  trackClassName="track-temp"
                  beforeValue={beforeAI?.whiteBalance.tempShift}
                  formatValue={(v) => `${Math.round(5500 + v * 45)} K`}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, whiteBalance: { ...r.whiteBalance, tempShift: v } }))}
                  onRevertSingle={() => revertPath('whiteBalance.tempShift')}
                />
                <SliderControl
                  label="色调"
                  value={recipe.whiteBalance.tintShift}
                  min={-50}
                  max={50}
                  trackClassName="track-tint"
                  beforeValue={beforeAI?.whiteBalance.tintShift}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, whiteBalance: { ...r.whiteBalance, tintShift: v } }))}
                  onRevertSingle={() => revertPath('whiteBalance.tintShift')}
                />
                <SliderControl
                  label="自然饱和度"
                  value={recipe.color.vibrance}
                  min={-100}
                  max={100}
                  beforeValue={beforeAI?.color.vibrance}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, color: { ...r.color, vibrance: v } }))}
                  onRevertSingle={() => revertPath('color.vibrance')}
                />
                <SliderControl
                  label="全局饱和度"
                  value={recipe.color.saturation}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdateRecipe((r) => ({ ...r, color: { ...r.color, saturation: v } }))}
                />

                {/* 8-Color HSL Mixer */}
                <div className="pt-2.5 border-t border-[#26262C] space-y-2.5">
                  <div className="text-[11px] font-medium text-[#ECECEF]">
                    HSL · {HSL_META[hslChannel].name}
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    {HSL_COLOR_IDS.map((cid) => {
                      const active = cid === hslChannel;
                      const ch = recipe.color.hsl[cid];
                      const mod = ch.h !== 0 || ch.s !== 0 || ch.l !== 0;
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => setHslChannel(cid)}
                          title={HSL_META[cid].name}
                          className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition relative ${
                            active ? 'border-white scale-110' : 'border-transparent hover:border-[#52525B]'
                          }`}
                        >
                          <span className="w-4 h-4 rounded-full" style={{ background: HSL_META[cid].color }} />
                          {mod && <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8] absolute -bottom-0.5" />}
                        </button>
                      );
                    })}
                  </div>
                  <SliderControl
                    label="色相 (Hue)"
                    value={recipe.color.hsl[hslChannel].h}
                    min={-100}
                    max={100}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, hsl: { ...r.color.hsl, [hslChannel]: { ...r.color.hsl[hslChannel], h: v } } },
                      }))
                    }
                  />
                  <SliderControl
                    label="饱和度 (Saturation)"
                    value={recipe.color.hsl[hslChannel].s}
                    min={-100}
                    max={100}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, hsl: { ...r.color.hsl, [hslChannel]: { ...r.color.hsl[hslChannel], s: v } } },
                      }))
                    }
                  />
                  <SliderControl
                    label="明度 (Luminance)"
                    value={recipe.color.hsl[hslChannel].l}
                    min={-100}
                    max={100}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, hsl: { ...r.color.hsl, [hslChannel]: { ...r.color.hsl[hslChannel], l: v } } },
                      }))
                    }
                  />
                </div>

                {/* Pure Muddy Color Suppress */}
                <div className="pt-2.5 border-t border-[#26262C] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#A0A0AA]">快速压制干扰杂色通道（纯色彩）</span>
                    <span className="mono-num text-[10px] text-[#38BDF8]">
                      {recipe.color.colorCleanup.suppressChannels.length} 项
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    {HSL_COLOR_IDS.map((cid) => {
                      const on = recipe.color.colorCleanup.suppressChannels.includes(cid);
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() =>
                            onUpdateRecipe((r) => {
                              const cur = r.color.colorCleanup.suppressChannels;
                              const next = on ? cur.filter((x) => x !== cid) : [...cur, cid];
                              return {
                                ...r,
                                color: {
                                  ...r.color,
                                  colorCleanup: { ...r.color.colorCleanup, suppressChannels: next },
                                },
                              };
                            })
                          }
                          className={`flex-1 py-1 rounded border text-[10px] flex flex-col items-center gap-0.5 transition ${
                            on
                              ? 'border-[#EF4444] bg-[#EF4444]/15 text-[#ECECEF]'
                              : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA] hover:border-[#52525B]'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ background: HSL_META[cid].color, opacity: on ? 0.3 : 0.95 }}
                          />
                          <span className={on ? 'line-through text-[#EF4444]' : ''}>{HSL_META[cid].short}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {editSub === 'cal' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#ECECEF]">三原色校准 (Calibration)</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, calibration: createDefaultRecipe().color.calibration },
                      }))
                    }
                    className="text-[10px] text-[#6E6E78] hover:text-[#ECECEF]"
                  >
                    重置本页
                  </button>
                </div>

                <SliderControl
                  label="阴影色调 (Shadow Tint)"
                  value={cal.shadowTint}
                  min={-50}
                  max={50}
                  trackClassName="track-tint"
                  beforeValue={beforeAI?.color.calibration.shadowTint}
                  onChange={(v) =>
                    onUpdateRecipe((r) => ({
                      ...r,
                      color: { ...r.color, calibration: { ...r.color.calibration, shadowTint: v } },
                    }))
                  }
                  onRevertSingle={() => revertPath('color.calibration.shadowTint')}
                />

                <div className="pt-2 border-t border-[#26262C] space-y-2">
                  <div className="text-[11px] font-medium text-[#EF4444]">红原色 (Red Primary)</div>
                  <SliderControl
                    label="色相"
                    value={cal.redPrimary.h}
                    min={-50}
                    max={50}
                    trackClassName="track-cal-r"
                    beforeValue={beforeAI?.color.calibration.redPrimary.h}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, calibration: { ...r.color.calibration, redPrimary: { ...r.color.calibration.redPrimary, h: v } } },
                      }))
                    }
                    onRevertSingle={() => revertPath('color.calibration.redPrimary.h')}
                  />
                  <SliderControl
                    label="饱和度"
                    value={cal.redPrimary.s}
                    min={-50}
                    max={50}
                    beforeValue={beforeAI?.color.calibration.redPrimary.s}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, calibration: { ...r.color.calibration, redPrimary: { ...r.color.calibration.redPrimary, s: v } } },
                      }))
                    }
                    onRevertSingle={() => revertPath('color.calibration.redPrimary.s')}
                  />
                </div>

                <div className="pt-2 border-t border-[#26262C] space-y-2">
                  <div className="text-[11px] font-medium text-[#22C55E]">绿原色 (Green Primary)</div>
                  <SliderControl
                    label="色相"
                    value={cal.greenPrimary.h}
                    min={-50}
                    max={50}
                    trackClassName="track-cal-g"
                    beforeValue={beforeAI?.color.calibration.greenPrimary.h}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, calibration: { ...r.color.calibration, greenPrimary: { ...r.color.calibration.greenPrimary, h: v } } },
                      }))
                    }
                    onRevertSingle={() => revertPath('color.calibration.greenPrimary.h')}
                  />
                  <SliderControl
                    label="饱和度"
                    value={cal.greenPrimary.s}
                    min={-50}
                    max={50}
                    beforeValue={beforeAI?.color.calibration.greenPrimary.s}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, calibration: { ...r.color.calibration, greenPrimary: { ...r.color.calibration.greenPrimary, s: v } } },
                      }))
                    }
                    onRevertSingle={() => revertPath('color.calibration.greenPrimary.s')}
                  />
                </div>

                <div className="pt-2 border-t border-[#26262C] space-y-2">
                  <div className="text-[11px] font-medium text-[#38BDF8]">蓝原色 (Blue Primary)</div>
                  <SliderControl
                    label="色相"
                    value={cal.bluePrimary.h}
                    min={-50}
                    max={50}
                    trackClassName="track-cal-b"
                    beforeValue={beforeAI?.color.calibration.bluePrimary.h}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, calibration: { ...r.color.calibration, bluePrimary: { ...r.color.calibration.bluePrimary, h: v } } },
                      }))
                    }
                    onRevertSingle={() => revertPath('color.calibration.bluePrimary.h')}
                  />
                  <SliderControl
                    label="饱和度"
                    value={cal.bluePrimary.s}
                    min={-50}
                    max={50}
                    beforeValue={beforeAI?.color.calibration.bluePrimary.s}
                    onChange={(v) =>
                      onUpdateRecipe((r) => ({
                        ...r,
                        color: { ...r.color, calibration: { ...r.color.calibration, bluePrimary: { ...r.color.calibration.bluePrimary, s: v } } },
                      }))
                    }
                    onRevertSingle={() => revertPath('color.calibration.bluePrimary.s')}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 3: UNIVERSAL MULTI-LAYER MASKING ================= */}
        {rightTab === 'mask' && (
          <div className="p-3 space-y-3.5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#ECECEF]">通用蒙版图层</span>
                <div className="flex items-center gap-2 text-[10px] text-[#A0A0AA]">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showMaskHeatmap}
                      onChange={(e) => onToggleMaskHeatmap(e.target.checked)}
                      className="accent-[#EF4444]"
                    />
                    <span>热区 (O)</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showMaskHandle}
                      onChange={(e) => onToggleMaskHandle(e.target.checked)}
                      className="accent-[#38BDF8]"
                    />
                    <span>控制柄</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => onAddMask('control_point')}
                  className="py-1.5 rounded-md border border-[#38BDF8]/60 bg-[#38BDF8]/12 hover:bg-[#38BDF8]/20 text-[#38BDF8] font-medium transition"
                >
                  + 控制点
                </button>
                <button
                  type="button"
                  onClick={() => onAddMask('linear_gradient')}
                  className="py-1.5 rounded-md border border-[#3F3F47] bg-[#232327] hover:border-[#38BDF8] text-[#ECECEF] transition"
                >
                  + 线性渐变
                </button>
                <button
                  type="button"
                  onClick={() => onAddMask('radial_gradient')}
                  className="py-1.5 rounded-md border border-[#3F3F47] bg-[#232327] hover:border-[#38BDF8] text-[#ECECEF] transition"
                >
                  + 径向渐变
                </button>
              </div>
            </div>

            {recipe.masks.length === 0 ? (
              <div className="p-4 rounded-lg bg-[#141416] border border-dashed border-[#2E2E34] text-center space-y-1.5 text-[11px] text-[#6E6E78]">
                <div>尚未创建蒙版图层</div>
                <div>
                  推荐先点「+ 控制点 (U Point)」：拖动到远山、天空或树林上，GPU 会自动按颜色与亮度吸附轮廓，再自由拉动下方去雾/曝光/色彩滑块。
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  {recipe.masks.map((m) => {
                    const isSel = selectedMask?.id === m.id;
                    const parts = [
                      m.adjustments.dehaze ? `去雾+${Math.round(m.adjustments.dehaze)}` : '',
                      m.adjustments.exposure ? `曝光${m.adjustments.exposure > 0 ? '+' : ''}${m.adjustments.exposure.toFixed(1)}` : '',
                      m.adjustments.contrast ? `对比${m.adjustments.contrast > 0 ? '+' : ''}${Math.round(m.adjustments.contrast)}` : '',
                    ].filter(Boolean);
                    return (
                      <div
                        key={m.id}
                        onClick={() => onSelectMask(m.id)}
                        className={`px-2.5 py-2 rounded-lg border cursor-pointer flex items-center justify-between gap-2 transition ${
                          isSel
                            ? 'border-[#38BDF8] bg-[#38BDF8]/10'
                            : 'border-[#2E2E34] bg-[#141416] hover:border-[#484852]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className={`text-[11px] font-medium truncate ${m.enabled ? 'text-[#ECECEF]' : 'text-[#6E6E78] line-through'}`}>
                            {m.name}
                            {m.invert ? ' (反选)' : ''}
                          </div>
                          <div className="text-[10px] mono-num text-[#6E6E78] truncate">
                            {parts.length ? parts.join(' · ') : '未调参数'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateRecipe((r) => ({
                                ...r,
                                masks: r.masks.map((x) => (x.id === m.id ? { ...x, enabled: !x.enabled } : x)),
                              }));
                            }}
                            className={`px-1.5 py-0.5 rounded text-[10px] border border-[#2E2E34] ${m.enabled ? 'text-[#22C55E]' : 'text-[#6E6E78]'}`}
                          >
                            {m.enabled ? '开' : '关'}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateRecipe((r) => ({ ...r, masks: r.masks.filter((x) => x.id !== m.id) }));
                              if (selectedMask?.id === m.id) onSelectMask(null);
                            }}
                            className="px-1 py-0.5 text-[10px] text-[#6E6E78] hover:text-[#EF4444]"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {selectedMask && (
                  <div className="pt-3 border-t border-[#2E2E34] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#38BDF8] truncate">
                        局部调整 · {selectedMask.name}
                      </span>
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => updateSelectedMask((m) => ({ ...m, invert: !m.invert }))}
                          className={`px-1.5 py-0.5 rounded border ${
                            selectedMask.invert
                              ? 'border-[#38BDF8] bg-[#38BDF8]/15 text-[#38BDF8]'
                              : 'border-[#2E2E34] text-[#A0A0AA]'
                          }`}
                        >
                          反选
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedMask((m) => ({
                              ...m,
                              adjustments: { dehaze: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, tempShift: 0, saturation: 0 },
                            }))
                          }
                          className="text-[#6E6E78] hover:text-[#ECECEF] p-0.5"
                          title="归零局部参数"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <SliderControl
                      label="去雾 (Dehaze)"
                      value={selectedMask.adjustments.dehaze}
                      min={0}
                      max={100}
                      onChange={(v) => updateSelectedMask((m) => ({ ...m, adjustments: { ...m.adjustments, dehaze: v } }))}
                    />
                    <SliderControl
                      label="曝光"
                      value={selectedMask.adjustments.exposure}
                      min={-2}
                      max={2}
                      step={0.05}
                      formatValue={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} EV`}
                      onChange={(v) => updateSelectedMask((m) => ({ ...m, adjustments: { ...m.adjustments, exposure: v } }))}
                    />
                    <SliderControl
                      label="对比度"
                      value={selectedMask.adjustments.contrast}
                      min={-80}
                      max={80}
                      onChange={(v) => updateSelectedMask((m) => ({ ...m, adjustments: { ...m.adjustments, contrast: v } }))}
                    />
                    <SliderControl
                      label="色温"
                      value={selectedMask.adjustments.tempShift}
                      min={-50}
                      max={50}
                      trackClassName="track-temp"
                      onChange={(v) => updateSelectedMask((m) => ({ ...m, adjustments: { ...m.adjustments, tempShift: v } }))}
                    />
                    <SliderControl
                      label="饱和度"
                      value={selectedMask.adjustments.saturation}
                      min={-80}
                      max={80}
                      onChange={(v) => updateSelectedMask((m) => ({ ...m, adjustments: { ...m.adjustments, saturation: v } }))}
                    />

                    <div className="pt-2 border-t border-[#26262C] space-y-2">
                      <SliderControl
                        label="边缘羽化 (Feather)"
                        value={Math.round(selectedMask.geometry.feather * 100)}
                        min={15}
                        max={95}
                        defaultValue={55}
                        formatValue={(v) => `${Math.round(v)}%`}
                        onChange={(v) => updateSelectedMask((m) => ({ ...m, geometry: { ...m.geometry, feather: v / 100 } }))}
                      />
                      {selectedMask.type === 'control_point' && (
                        <>
                          <SliderControl
                            label="色彩吸附容差 (U Point)"
                            value={Math.round(selectedMask.sensitivity.chromaTolerance * 100)}
                            min={10}
                            max={100}
                            defaultValue={36}
                            formatValue={(v) => `${Math.round(v)}%`}
                            onChange={(v) =>
                              updateSelectedMask((m) => ({
                                ...m,
                                sensitivity: { ...m.sensitivity, chromaTolerance: v / 100 },
                              }))
                            }
                          />
                          <SliderControl
                            label="亮度吸附容差 (U Point)"
                            value={Math.round(selectedMask.sensitivity.lumaTolerance * 100)}
                            min={10}
                            max={100}
                            defaultValue={42}
                            formatValue={(v) => `${Math.round(v)}%`}
                            onChange={(v) =>
                              updateSelectedMask((m) => ({
                                ...m,
                                sensitivity: { ...m.sensitivity, lumaTolerance: v / 100 },
                              }))
                            }
                          />
                        </>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ================= TAB 4: CROP & STRAIGHTEN ================= */}
        {rightTab === 'crop' && (
          <div className="p-3 space-y-4">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#ECECEF]">裁剪与地平线拉直</span>
              <button
                type="button"
                onClick={() => onUpdateRecipe((r) => ({ ...r, geometry: { ...r.geometry, straighten: 0, aspectRatio: 'original' } }))}
                className="text-[10px] text-[#6E6E78] hover:text-[#ECECEF]"
              >
                重置
              </button>
            </div>
            <SliderControl
              label="地平线拉直角度"
              value={recipe.geometry.straighten}
              min={-15}
              max={15}
              step={0.1}
              formatValue={(v) => `${v.toFixed(1)}°`}
              onChange={(v) => onUpdateRecipe((r) => ({ ...r, geometry: { ...r.geometry, straighten: v } }))}
            />
            <div className="space-y-2">
              <div className="text-[11px] text-[#A0A0AA]">画幅比例</div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {(
                  [
                    { id: 'original', label: '原比例 3:2' },
                    { id: '16:9', label: '16:9 延时宽屏' },
                    { id: '4:3', label: '4:3 传统画幅' },
                    { id: '9:16', label: '9:16 竖屏' },
                  ] as const
                ).map((ratio) => (
                  <button
                    key={ratio.id}
                    type="button"
                    onClick={() => onUpdateRecipe((r) => ({ ...r, geometry: { ...r.geometry, aspectRatio: ratio.id } }))}
                    className={`py-1.5 rounded border transition ${
                      recipe.geometry.aspectRatio === ratio.id
                        ? 'border-[#38BDF8] bg-[#38BDF8]/12 text-[#ECECEF]'
                        : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA] hover:text-[#ECECEF]'
                    }`}
                  >
                    {ratio.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#141416] border border-[#2E2E34] text-[10px] text-[#6E6E78] leading-relaxed">
              批量同步默认不同步裁剪与旋转（防止裁歪旅行构图）；延时组可在批量同步弹窗中按需勾选。
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
