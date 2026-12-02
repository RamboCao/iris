import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  detectAIEditIntent,
  fetchAvailableImageModels,
  fetchAvailableModels,
  requestAIGrade,
  requestAIImageEdit,
  type AIConfig,
  type AIEditMode,
  type AIModelInfo,
} from '@iris/ai-orchestrator';
import {
  applyRecipePatch,
  cloneRecipe,
  createDefaultMask,
  createDefaultRecipe,
  exportCubeLut,
  exportLightroomXmp,
  isRecipeModified,
  type AdaptiveMode,
  type HistogramData,
  type IrisMask,
  type IrisRecipe,
} from '@iris/color-engine';
import {
  Aperture,
  Columns2,
  Download,
  Eye,
  Film,
  FolderOpen,
  Grid2x2,
  KeyRound,
  LayoutPanelLeft,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquareSplitHorizontal,
} from 'lucide-react';
import { AISettingsModal } from './components/AISettingsModal';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { TimelapseModal } from './components/TimelapseModal';
import { WebGLCanvas } from './components/WebGLCanvas';
import { analyzeImageTone, computeAdaptiveSyncedRecipe } from './services/adaptiveBatch';
import {
  imageSourceToDataUrl,
  irisHttpTransport,
  irisImageEditTransport,
  loadAIConfig,
  loadCachedModels,
  saveAIConfig,
  saveCachedModels,
  summarizeHistogramData,
} from './services/aiConfig';
import {
  createBuiltinDemoWorkspace,
  importBrowserFiles,
  importTauriFolder,
  isTauriRuntime,
  loadTauriHiResPreview,
} from './services/photoImport';
import { persistPhotoEdit } from './services/storage';
import type { EditSubTab, FlagState, PhotoGroup, PhotoItem, RightTab, SavedPreset, ViewMode } from './types/app';

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const initial = useMemo(() => createBuiltinDemoWorkspace(), []);
  const [projectName, setProjectName] = useState(initial.projectName);
  const [groups, setGroups] = useState<PhotoGroup[]>(initial.groups);
  const [photos, setPhotos] = useState<PhotoItem[]>(initial.photos);
  const [activeGroupId, setActiveGroupId] = useState<string>(initial.groups[1]?.id ?? 'all');
  const [activePhotoId, setActivePhotoId] = useState<string>(initial.photos[0]?.id ?? '');
  const [filterMode, setFilterMode] = useState<'all' | 'pick' | 'hideX'>('all');

  const [viewMode, setViewMode] = useState<ViewMode>('single');
  const [rightTab, setRightTab] = useState<RightTab>('ai');
  const [editSub, setEditSub] = useState<EditSubTab>('light');
  const [zenMode, setZenMode] = useState(false);

  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(null);
  const [showMaskHeatmap, setShowMaskHeatmap] = useState(false);
  const [showMaskHandle, setShowMaskHandle] = useState(true);

  const [isPeekingOriginal, setIsPeekingOriginal] = useState(false);
  const [peekRoundRecipe, setPeekRoundRecipe] = useState<IrisRecipe | null>(null);
  const [sideCompareBase, setSideCompareBase] = useState<'raw' | 'lastAI'>('raw');

  const [histogram, setHistogram] = useState<HistogramData | null>(null);
  const [quickAIOpen, setQuickAIOpen] = useState(false);
  const [quickAIText, setQuickAIText] = useState('');
  const [saveBadge, setSaveBadge] = useState<'saved' | 'saving'>('saved');
  const [toast, setToast] = useState<string | null>(null);

  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchMode, setBatchMode] = useState<AdaptiveMode>('smart');
  const [batchSyncGeometry, setBatchSyncGeometry] = useState(false);
  const [batchSyncing, setBatchSyncing] = useState(false);

  const [aiConfig, setAiConfig] = useState<AIConfig>(() => loadAIConfig());
  const [aiEditMode, setAiEditMode] = useState<AIEditMode>('auto');
  const [cachedModels, setCachedModels] = useState<AIModelInfo[]>(() => loadCachedModels());
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStatusText, setAiStatusText] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [timelapseModalOpen, setTimelapseModalOpen] = useState(false);

  const [presetDrawerOpen, setPresetDrawerOpen] = useState(false);
  const [presets, setPresets] = useState<SavedPreset[]>(() => [
    {
      id: 'pre_snow',
      name: '冷白雪山 + 远山控制点去雾',
      tag: '内置风光预设',
      recipe: applyRecipePatch(createDefaultRecipe('pre_snow'), {
        name: '冷白雪山',
        basic: { highlights: -38, shadows: 24 },
        whiteBalance: { tempShift: -6 },
        color: {
          colorCleanup: { suppressChannels: ['yellow', 'purple', 'magenta'], complementarySeparation: 20 },
          toneCurve: { rgb: [0, 0.21, 0.51, 0.8, 1] },
        },
        masks: [
          createDefaultMask('control_point', 1, {
            name: '远山控制点去雾',
            geometry: { x: 0.5, y: 0.32, rx: 0.28, ry: 0.22, angle: 0, feather: 0.55 },
            adjustments: { dehaze: 46, exposure: -0.1, contrast: 8, highlights: 0, shadows: 0, tempShift: 0, saturation: 4 },
          }),
        ],
      }),
    },
    {
      id: 'pre_teal_orange',
      name: 'Sony 三原色青橙电影',
      tag: 'Calibration',
      recipe: applyRecipePatch(createDefaultRecipe('pre_teal_orange'), {
        name: '三原色青橙',
        basic: { contrast: 14, highlights: -28, shadows: 30 },
        whiteBalance: { tempShift: 14 },
        color: {
          calibration: {
            redPrimary: { h: 14, s: 12 },
            bluePrimary: { h: -28, s: 24 },
          },
          toneCurve: { rgb: [0.04, 0.24, 0.5, 0.78, 0.97] },
        },
        presence: { vignette: 18 },
      }),
    },
  ]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const visiblePhotos = useMemo(
    () =>
      photos.filter((p) => {
        if (activeGroupId !== 'all' && p.groupId !== activeGroupId) return false;
        if (filterMode === 'pick' && p.flag !== 'pick') return false;
        if (filterMode === 'hideX' && p.flag === 'reject') return false;
        return true;
      }),
    [photos, activeGroupId, filterMode],
  );

  const activePhoto = useMemo(
    () => photos.find((p) => p.id === activePhotoId) ?? visiblePhotos[0] ?? photos[0],
    [photos, activePhotoId, visiblePhotos],
  );

  // 500ms debounced auto-save to local SQLite / storage whenever active photo changes
  const scheduleAutoSave = useCallback(
    (item: PhotoItem) => {
      setSaveBadge('saving');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void persistPhotoEdit({
          photoId: item.id,
          folderPath: projectName,
          recipe: item.recipe,
          flag: item.flag,
          stars: item.stars,
          groupId: item.groupId,
        }).then(() => setSaveBadge('saved'));
      }, 500);
    },
    [projectName],
  );

  const updateActivePhoto = useCallback(
    (updater: (prev: PhotoItem) => PhotoItem) => {
      setPhotos((prevList) =>
        prevList.map((p) => {
          if (p.id !== activePhoto.id) return p;
          const updated = updater(p);
          scheduleAutoSave(updated);
          return updated;
        }),
      );
    },
    [activePhoto?.id, scheduleAutoSave],
  );

  const handleUpdateRecipe = useCallback(
    (updater: (prev: IrisRecipe) => IrisRecipe) => {
      updateActivePhoto((p) => ({ ...p, recipe: updater(p.recipe) }));
    },
    [updateActivePhoto],
  );

  const handleSaveAIConfig = useCallback(
    (next: AIConfig, models: AIModelInfo[]) => {
      setAiConfig(next);
      setCachedModels(models);
      saveAIConfig(next);
      saveCachedModels(models);
      setAiError(null);
      showToast(
        next.apiKey
          ? `已保存 ${next.provider === 'gemini' ? 'Gemini' : 'OpenAI'} (${next.model}) BYOK 配置`
          : '已清除 API Key',
      );
    },
    [showToast],
  );

  const handleQuickChangeModel = useCallback(
    (kind: 'chat' | 'image', modelId: string) => {
      setAiConfig((prev) => {
        const next: AIConfig =
          kind === 'image' ? { ...prev, imageModel: modelId } : { ...prev, model: modelId };
        saveAIConfig(next);
        return next;
      });
      showToast(`已切换${kind === 'image' ? '改图' : '调色'}模型：${modelId || '自动探测'}`);
    },
    [showToast],
  );

  const handleRefreshModels = useCallback(async () => {
    if (!aiConfig.apiKey.trim()) {
      setAiSettingsOpen(true);
      return;
    }
    setRefreshingModels(true);
    try {
      const cfg = {
        provider: aiConfig.provider,
        apiKey: aiConfig.apiKey.trim(),
        baseUrl: aiConfig.baseUrl,
      };
      const [chatList, imgList] = await Promise.all([
        fetchAvailableModels(cfg, undefined, irisHttpTransport),
        fetchAvailableImageModels(cfg, undefined, irisHttpTransport).catch(() => []),
      ]);
      setCachedModels((prev) => {
        const merged = [
          ...prev.filter((m) => m.provider !== aiConfig.provider),
          ...chatList,
          ...imgList,
        ];
        saveCachedModels(merged);
        return merged;
      });
      if (imgList.length > 0 && !aiConfig.imageModel) {
        setAiConfig((prev) => {
          const next = { ...prev, imageModel: imgList[0].id };
          saveAIConfig(next);
          return next;
        });
      }
      showToast(`已刷新 ${chatList.length} 个调色模型 + ${imgList.length} 个创意改图模型`);
    } catch (err) {
      showToast(err instanceof Error ? `拉取模型失败：${err.message.slice(0, 60)}` : '拉取模型失败');
    } finally {
      setRefreshingModels(false);
    }
  }, [aiConfig, showToast]);

  // Automatically populate model dropdown once on startup when an API Key is already saved
  useEffect(() => {
    if (!aiConfig.apiKey.trim()) return;
    const hasProviderChat = cachedModels.some(
      (m) => m.provider === aiConfig.provider && m.kind !== 'image',
    );
    const hasProviderImg = cachedModels.some(
      (m) => m.provider === aiConfig.provider && m.kind === 'image',
    );
    if (!hasProviderChat || !hasProviderImg) {
      void handleRefreshModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiConfig.provider, aiConfig.apiKey]);

  const handleRunAI = useCallback(
    async (prompt: string, referenceDataUrl?: string) => {
      const targetPhoto = activePhoto;
      if (!targetPhoto) return;

      setAiError(null);

      // Require a real BYOK API Key so AI prompts never silently fake-run offline
      if (!aiConfig.apiKey.trim()) {
        setAiError('尚未配置 OpenAI / Gemini API Key，请先在弹窗中填写并保存你的 Key。');
        setAiSettingsOpen(true);
        showToast('请先配置 OpenAI / Gemini API Key 后再执行 AI 调图');
        return;
      }

      const resolvedMode =
        aiEditMode === 'auto'
          ? detectAIEditIntent(prompt, Boolean(referenceDataUrl))
          : aiEditMode;

      setAiLoading(true);
      try {
        if (resolvedMode === 'pixel_edit') {
          setAiStatusText(
            `正在调用 ${aiConfig.imageModel || 'gpt-image'} 进行创意像素改图（通常需 15~30 秒）...`,
          );
          const imageDataUrl = await imageSourceToDataUrl(targetPhoto.src, 1536, 0.9);
          const editRes = await requestAIImageEdit(
            aiConfig,
            {
              prompt,
              imageDataUrl,
              quality: 'medium',
            },
            irisImageEditTransport,
            irisHttpTransport,
          );

          setPhotos((prevList) =>
            prevList.map((p) => {
              if (p.id !== targetPhoto.id) return p;
              const beforeRecipe = cloneRecipe(p.recipe);
              const beforeSrc = p.src;
              const updated: PhotoItem = {
                ...p,
                originalSrc: p.originalSrc ?? p.src,
                src: editRes.editedDataUrl,
                aiHistory: [
                  {
                    id: `ai_${Date.now()}`,
                    mode: 'pixel_edit',
                    prompt,
                    summary: editRes.summary,
                    explanation: '已生成无损像素改图图层（按住空格可对比原片，随时可撤回或叠加调色滑块）',
                    modelUsed: editRes.modelUsed,
                    tokensUsed: editRes.usage?.totalTokens,
                    beforeRecipe,
                    beforeSrc,
                    createdAt: Date.now(),
                  },
                  ...p.aiHistory,
                ],
              };
              return updated;
            }),
          );
          showToast(`${editRes.modelUsed} 创意改图完成（按住空格可对比原片）`);
          return;
        }

        setAiStatusText(`正在调用 ${aiConfig.model} 分析画面并生成结构化调色配方...`);
        let previewDataUrl: string | undefined;
        try {
          previewDataUrl = await imageSourceToDataUrl(targetPhoto.src, 768, 0.82);
        } catch {
          previewDataUrl = undefined;
        }

        const result = await requestAIGrade(
          aiConfig,
          {
            prompt,
            currentRecipe: targetPhoto.recipe,
            previewDataUrl,
            referenceDataUrl,
            histogram: summarizeHistogramData(histogram),
            history: targetPhoto.aiHistory.slice(0, 4).map((h) => ({
              prompt: h.prompt,
              summary: h.summary,
            })),
          },
          irisHttpTransport,
        );

        setPhotos((prevList) =>
          prevList.map((p) => {
            if (p.id !== targetPhoto.id) return p;
            const before = cloneRecipe(p.recipe);
            const nextRecipe = applyRecipePatch(p.recipe, result.patch);
            if (nextRecipe.masks.length > p.recipe.masks.length && nextRecipe.masks[0]?.id) {
              setSelectedMaskId(nextRecipe.masks[0].id);
            }
            const updated: PhotoItem = {
              ...p,
              recipe: nextRecipe,
              aiHistory: [
                {
                  id: `ai_${Date.now()}`,
                  mode: 'color_grade',
                  prompt,
                  summary: result.summary,
                  explanation: result.explanation,
                  modelUsed: result.modelUsed,
                  tokensUsed: result.usage?.totalTokens,
                  referenceUsed: Boolean(referenceDataUrl),
                  beforeRecipe: before,
                  createdAt: Date.now(),
                },
                ...p.aiHistory,
              ],
            };
            scheduleAutoSave(updated);
            return updated;
          }),
        );
        showToast(`${result.modelUsed} 调色完成：${result.summary}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'AI 调色请求失败';
        setAiError(msg);
        showToast(`AI 调用失败：${msg.slice(0, 80)}`);
      } finally {
        setAiLoading(false);
        setAiStatusText('');
      }
    },
    [activePhoto, aiConfig, aiEditMode, histogram, scheduleAutoSave, showToast],
  );

  const handleResetPixelEdit = useCallback(() => {
    updateActivePhoto((p) => {
      if (!p.originalSrc) return p;
      return { ...p, src: p.originalSrc, originalSrc: undefined };
    });
    showToast('已还原为原始底片像素（保留当前无损调色参数）');
  }, [updateActivePhoto, showToast]);

  const handleUndoAI = useCallback(
    (idx: number) => {
      updateActivePhoto((p) => {
        const rec = p.aiHistory[idx];
        if (!rec) return p;
        const nextSrc = rec.beforeSrc ?? p.src;
        return {
          ...p,
          src: nextSrc,
          originalSrc: p.originalSrc && nextSrc === p.originalSrc ? undefined : p.originalSrc,
          recipe: cloneRecipe(rec.beforeRecipe),
          aiHistory: p.aiHistory.slice(idx + 1),
        };
      });
      showToast('已撤回该轮 AI 调整');
    },
    [updateActivePhoto, showToast],
  );

  const handleAddMask = useCallback(
    (type: IrisMask['type']) => {
      const mask = createDefaultMask(type, activePhoto.recipe.masks.length + 1, {
        adjustments: {
          dehaze: type === 'control_point' ? 35 : 0,
          exposure: type === 'linear_gradient' ? -0.45 : 0,
          contrast: 0,
          highlights: 0,
          shadows: 0,
          tempShift: 0,
          saturation: 0,
        },
      });
      handleUpdateRecipe((r) => ({ ...r, masks: [mask, ...r.masks] }));
      setSelectedMaskId(mask.id);
      setRightTab('mask');
      showToast(`已新建「${mask.name}」，可直接在画布拖拽位置与半径`);
    },
    [activePhoto?.recipe.masks.length, handleUpdateRecipe, showToast],
  );

  const handleUpdateMaskGeometry = useCallback(
    (maskId: string, geom: Partial<IrisMask['geometry']>) => {
      handleUpdateRecipe((r) => ({
        ...r,
        masks: r.masks.map((m) =>
          m.id === maskId ? { ...m, geometry: { ...m.geometry, ...geom } } : m,
        ),
      }));
    },
    [handleUpdateRecipe],
  );

  const handleOpenImport = async () => {
    if (isTauriRuntime()) {
      try {
        showToast('正在零拷贝扫描文件夹并解码缩略图...');
        const res = await importTauriFolder();
        if (!res) return;
        if (res.photos.length === 0) {
          showToast('该文件夹下未检测到支持的 RAW / HEIC / JPG 照片');
          return;
        }
        setProjectName(res.folderPath);
        setGroups(res.groups);
        setPhotos(res.photos);
        setActiveGroupId(res.groups[1]?.id ?? 'all');
        setActivePhotoId(res.photos[0].id);
        showToast(`已零拷贝导入 ${res.photos.length} 张照片（${res.groups.length - 1} 个场景组）`);
      } catch (err) {
        showToast(err instanceof Error ? `导入失败：${err.message}` : '文件夹导入失败');
      }
      return;
    }
    fileInputRef.current?.click();
  };

  // In native Tauri app, automatically upgrade selected photo from 320px thumb to 2048px cached preview
  useEffect(() => {
    if (!isTauriRuntime() || !activePhoto?.path || activePhoto.path.startsWith('demo/')) return;
    let alive = true;
    void loadTauriHiResPreview(activePhoto.path).then((hiRes) => {
      if (!alive || !hiRes || hiRes === activePhoto.src) return;
      setPhotos((list) => list.map((p) => (p.id === activePhoto.id ? { ...p, src: hiRes } : p)));
    });
    return () => {
      alive = false;
    };
  }, [activePhoto?.id, activePhoto?.path]);

  const handleImportFiles = async (files: FileList | File[]) => {
    const res = await importBrowserFiles(files);
    if (res.photos.length === 0) {
      if (res.skippedRawCount > 0) {
        showToast(
          `检测到 ${res.skippedRawCount} 个 RAW/HEIC 文件：请在安装 Rust 后通过 Tauri 桌面端 (npm run tauri:dev) 原生解码`,
        );
      } else {
        showToast('未检测到可导入的图片文件');
      }
      return;
    }
    setProjectName(res.projectName);
    setGroups(res.groups);
    setPhotos(res.photos);
    setActiveGroupId(res.groups[1]?.id ?? 'all');
    setActivePhotoId(res.photos[0].id);
    showToast(
      `已零拷贝导入 ${res.photos.length} 张照片并自动划分为 ${res.groups.length - 1} 个场景组` +
        (res.skippedRawCount ? `（浏览器模式跳过 ${res.skippedRawCount} 张 RAW）` : ''),
    );
  };

  const executeBatchSync = async () => {
    setBatchSyncing(true);
    try {
      const srcPhoto = activePhoto;
      const srcRecipe = srcPhoto.recipe;
      const targets = photos.filter(
        (p) => p.flag !== 'reject' && (activeGroupId === 'all' || p.groupId === activeGroupId),
      );

      // Compute real local luminance percentiles (P5/P50/P95) & RGB stats for source and targets
      const srcStats = await analyzeImageTone(srcPhoto.src);
      const statsById = new Map<string, Awaited<ReturnType<typeof analyzeImageTone>>>();
      await Promise.all(
        targets.map(async (p) => {
          statsById.set(p.id, p.id === srcPhoto.id ? srcStats : await analyzeImageTone(p.src));
        }),
      );

      const syncedCount = targets.length;
      setPhotos((list) =>
        list.map((p) => {
          if (p.flag === 'reject') return p;
          if (activeGroupId !== 'all' && p.groupId !== activeGroupId) return p;

          const targetStats = statsById.get(p.id) ?? srcStats;
          const { recipe: next } =
            p.id === srcPhoto.id
              ? { recipe: cloneRecipe(srcRecipe) }
              : computeAdaptiveSyncedRecipe(
                  srcRecipe,
                  srcStats,
                  p.recipe,
                  targetStats,
                  batchMode,
                  batchSyncGeometry,
                );

          const updated = { ...p, recipe: next };
          void persistPhotoEdit({
            photoId: updated.id,
            folderPath: projectName,
            recipe: updated.recipe,
            flag: updated.flag,
            stars: updated.stars,
            groupId: updated.groupId,
          });
          return updated;
        }),
      );
      setBatchModalOpen(false);
      showToast(`已完成本地直方图自适应批量同步（${syncedCount} 张 · 自动跳过 X 废片，零 Token 消耗）`);
    } finally {
      setBatchSyncing(false);
    }
  };

  // Lightroom muscle-memory keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuickAIOpen(false);
        setBatchModalOpen(false);
        setAiSettingsOpen(false);
        setExportModalOpen(false);
        setTimelapseModalOpen(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickAIOpen((v) => !v);
        return;
      }
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPeekingOriginal(true);
        return;
      }
      const idx = visiblePhotos.findIndex((p) => p.id === activePhoto.id);
      if (e.key === 'ArrowRight' && idx < visiblePhotos.length - 1) {
        setActivePhotoId(visiblePhotos[idx + 1].id);
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        setActivePhotoId(visiblePhotos[idx - 1].id);
      } else if (e.key.toLowerCase() === 'g') setViewMode('grid');
      else if (e.key.toLowerCase() === 'e') setViewMode('single');
      else if (e.key === '\\') setViewMode((v) => (v === 'split' ? 'single' : 'split'));
      else if (e.key.toLowerCase() === 'y') setViewMode((v) => (v === 'side' ? 'single' : 'side'));
      else if (e.key.toLowerCase() === 'c') setViewMode('multi');
      else if (e.key.toLowerCase() === 'p') {
        updateActivePhoto((p) => ({ ...p, flag: 'pick' as FlagState }));
        showToast('已标记保留 (P)');
      } else if (e.key.toLowerCase() === 'x') {
        updateActivePhoto((p) => ({ ...p, flag: 'reject' as FlagState }));
        showToast('已标记剔除 (X) · 批量同步与导出将自动跳过');
      } else if (e.key.toLowerCase() === 'u') {
        updateActivePhoto((p) => ({ ...p, flag: 'none' as FlagState }));
      } else if (e.key.toLowerCase() === 'o') {
        setShowMaskHeatmap((v) => {
          showToast(!v ? '已显示蒙版红色热区 (O)' : '已隐藏蒙版热区');
          return !v;
        });
      } else if (['0', '1', '2', '3', '4', '5'].includes(e.key)) {
        updateActivePhoto((p) => ({ ...p, stars: Number(e.key) }));
      } else if (e.key === 'Tab') {
        e.preventDefault();
        setZenMode((v) => !v);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setIsPeekingOriginal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [visiblePhotos, activePhoto?.id, updateActivePhoto, showToast]);

  const effectiveRecipe = peekRoundRecipe ?? activePhoto.recipe;

  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden bg-[#141416] text-[#ECECEF]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files?.length) void handleImportFiles(e.dataTransfer.files);
      }}
    >
      {/* Hidden Folder/Multi-File Picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.arw,.dng,.cr3,.nef,.heic"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* ==================== TOP BAR (40px) ==================== */}
      <header className="h-10 shrink-0 px-3 flex items-center justify-between border-b border-[#2E2E34] bg-[#232327]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <Aperture className="w-4 h-4 text-[#38BDF8]" />
            <span className="font-semibold text-[13px] tracking-tight">Iris</span>
          </div>
          <span className="text-[#3F3F47]">|</span>
          <button
            type="button"
            onClick={() => void handleOpenImport()}
            className="px-2 py-0.5 rounded bg-[#2A2A30] hover:bg-[#34343C] border border-[#3F3F47] text-[11px] flex items-center gap-1.5 text-[#ECECEF] shrink-0 transition"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>导入照片</span>
          </button>
          <span className="text-[#ECECEF] font-medium truncate">{projectName}</span>
          <span className="mono-num text-[10px] text-[#6E6E78] shrink-0">
            {saveBadge === 'saving' ? '自动保存中...' : '● 已自动落盘'}
          </span>

          <div className="hidden lg:flex items-center gap-1 ml-1 pl-2 border-l border-[#2E2E34]">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'pick', label: '仅保留 P' },
                { id: 'hideX', label: '隐藏 X' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`px-2 py-0.5 rounded text-[11px] transition ${
                  filterMode === f.id ? 'bg-[#2E2E34] text-[#ECECEF]' : 'text-[#A0A0AA] hover:text-[#ECECEF]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Center View Mode Switcher */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#18181B] border border-[#2E2E34]">
          {(
            [
              { id: 'grid', label: '网格', icon: Grid2x2, title: '网格 (G)' },
              { id: 'single', label: '精修', icon: Square, title: '单图精修 (E)' },
              { id: 'split', label: '分屏', icon: SquareSplitHorizontal, title: '左右分屏 (\)' },
              { id: 'side', label: '并排', icon: Columns2, title: '双图并排 (Y)' },
              { id: 'multi', label: '代表图', icon: LayoutPanelLeft, title: '代表图对比 (C)' },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                title={m.title}
                onClick={() => setViewMode(m.id)}
                className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 transition ${
                  viewMode === m.id
                    ? 'bg-[#2E2E34] text-[#ECECEF] font-medium'
                    : 'text-[#A0A0AA] hover:text-[#ECECEF]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right Peek + API Settings + Export */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAiSettingsOpen(true)}
            title="AI API Key 与模型设置"
            className={`px-2 py-1 rounded text-[11px] border flex items-center gap-1 transition ${
              aiConfig.apiKey
                ? 'border-[#38BDF8]/40 bg-[#38BDF8]/10 text-[#38BDF8] hover:bg-[#38BDF8]/20'
                : 'border-[#3F3F47] text-[#A0A0AA] hover:text-[#ECECEF] hover:bg-[#2A2A30]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{aiConfig.apiKey ? aiConfig.model : 'API 设置'}</span>
          </button>
          <button
            type="button"
            onMouseDown={() => setIsPeekingOriginal(true)}
            onMouseUp={() => setIsPeekingOriginal(false)}
            onMouseLeave={() => setIsPeekingOriginal(false)}
            className="px-2.5 py-1 rounded text-[11px] border border-[#3F3F47] text-[#A0A0AA] hover:text-[#ECECEF] hover:bg-[#2A2A30] flex items-center gap-1.5 transition"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>按住对比原片</span>
          </button>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="px-2.5 py-1 rounded text-[11px] font-medium bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#09090B] flex items-center gap-1 transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出</span>
          </button>
        </div>
      </header>

      {/* ==================== MIDDLE WORKSPACE ==================== */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!zenMode && (
          <aside className="w-11 shrink-0 border-r border-[#2E2E34] bg-[#1C1C1F] flex flex-col items-center justify-between py-2.5">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                title="图库网格 (G)"
                onClick={() => setViewMode('grid')}
                className="w-8 h-8 rounded flex items-center justify-center text-[#A0A0AA] hover:text-[#ECECEF] hover:bg-[#2A2A30]"
              >
                <Grid2x2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="个人风格预设库"
                onClick={() => setPresetDrawerOpen((v) => !v)}
                className={`w-8 h-8 rounded flex items-center justify-center transition ${
                  presetDrawerOpen ? 'bg-[#2E2E34] text-[#38BDF8]' : 'text-[#A0A0AA] hover:text-[#ECECEF] hover:bg-[#2A2A30]'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="快捷 AI 指令条 (Cmd/Ctrl+K)"
                onClick={() => setQuickAIOpen((v) => !v)}
                className="w-8 h-8 rounded flex items-center justify-center text-[#38BDF8] hover:bg-[#2A2A30]"
              >
                <Sparkles className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="延时摄影合成 (FFmpeg)"
                onClick={() => setTimelapseModalOpen(true)}
                className="w-8 h-8 rounded flex items-center justify-center text-[#A0A0AA] hover:text-[#ECECEF] hover:bg-[#2A2A30]"
              >
                <Film className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              title="AI API 设置 (OpenAI / Gemini)"
              onClick={() => setAiSettingsOpen(true)}
              className={`w-8 h-8 rounded flex items-center justify-center transition ${
                aiConfig.apiKey ? 'text-[#38BDF8] hover:bg-[#2A2A30]' : 'text-[#A0A0AA] hover:text-[#ECECEF] hover:bg-[#2A2A30]'
              }`}
            >
              <KeyRound className="w-4 h-4" />
            </button>
          </aside>
        )}

        {/* Presets Drawer */}
        {presetDrawerOpen && !zenMode && (
          <aside className="w-56 shrink-0 border-r border-[#2E2E34] bg-[#1A1A1D] flex flex-col overflow-hidden">
            <div className="px-3 py-2.5 border-b border-[#2E2E34] flex items-center justify-between">
              <span className="font-semibold text-[#ECECEF]">风格预设库</span>
              <button type="button" onClick={() => setPresetDrawerOpen(false)} className="text-[#6E6E78] hover:text-[#ECECEF]">
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
              {presets.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => {
                    handleUpdateRecipe(() => cloneRecipe(pr.recipe));
                    setSelectedMaskId(pr.recipe.masks[0]?.id ?? null);
                    showToast(`已套用预设「${pr.name}」`);
                  }}
                  className="w-full text-left p-2 rounded-lg bg-[#232327] hover:bg-[#2A2A30] border border-[#2E2E34] hover:border-[#38BDF8]/50 transition space-y-0.5"
                >
                  <div className="font-medium text-[#ECECEF]">{pr.name}</div>
                  <div className="text-[10px] text-[#6E6E78]">{pr.tag}</div>
                </button>
              ))}
            </div>
            <div className="p-2.5 border-t border-[#2E2E34] space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  const nextPreset: SavedPreset = {
                    id: `pre_${Date.now()}`,
                    name: `自定义风光 #${presets.length + 1}`,
                    tag: '含曲线与蒙版',
                    recipe: cloneRecipe(activePhoto.recipe),
                  };
                  setPresets((list) => [nextPreset, ...list]);
                  showToast('已保存当前调色为个人预设');
                }}
                className="w-full py-1.5 rounded bg-[#2A2A30] hover:bg-[#34343C] border border-[#3F3F47] text-[11px] font-medium"
              >
                + 保存当前调色为预设
              </button>
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => downloadTextFile('iris_recipe.iris.json', JSON.stringify(activePhoto.recipe, null, 2), 'application/json')}
                  className="py-1 rounded bg-[#141416] hover:bg-[#232327] border border-[#2E2E34] text-[#38BDF8]"
                >
                  .iris.json
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('iris_lut.cube', exportCubeLut(activePhoto.recipe, 17))}
                  className="py-1 rounded bg-[#141416] hover:bg-[#232327] border border-[#2E2E34] text-[#A0A0AA]"
                >
                  .cube
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('iris_preset.xmp', exportLightroomXmp(activePhoto.recipe))}
                  className="py-1 rounded bg-[#141416] hover:bg-[#232327] border border-[#2E2E34] text-[#A0A0AA]"
                >
                  .xmp
                </button>
              </div>
            </div>
          </aside>
        )}

        {/* CENTER NEUTRAL DARKROOM CANVAS */}
        <main className="flex-1 min-w-0 relative flex flex-col items-center justify-center overflow-hidden p-4 bg-[#141416]">
          {aiLoading && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-full bg-[#1C1E26]/95 border border-[#38BDF8]/60 text-[11px] text-[#38BDF8] shadow-xl backdrop-blur-md flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 animate-pulse" />
              <span>{aiStatusText || `正在调用 ${aiConfig.model} 处理中...`}</span>
            </div>
          )}
          {(viewMode === 'single' || viewMode === 'split') && activePhoto && (
            <div className="relative w-full h-full flex items-center justify-center">
              <WebGLCanvas
                src={
                  isPeekingOriginal && activePhoto.originalSrc
                    ? activePhoto.originalSrc
                    : activePhoto.src
                }
                recipe={effectiveRecipe}
                splitMode={viewMode === 'split'}
                showOriginal={isPeekingOriginal}
                selectedMaskId={selectedMaskId}
                showMaskHandle={showMaskHandle && rightTab === 'mask'}
                showMaskHeatmap={showMaskHeatmap}
                onUpdateMaskGeometry={handleUpdateMaskGeometry}
                onHistogram={setHistogram}
              />

              {(isPeekingOriginal || peekRoundRecipe) && (
                <div className="absolute top-3 right-3 px-2.5 py-1 rounded text-[11px] font-medium bg-black/80 text-[#F59E0B] border border-[#F59E0B]/40">
                  {peekRoundRecipe ? '本轮 AI 改前 (松开恢复)' : '原片 RAW (Before · 松开恢复)'}
                </div>
              )}

              <div className="absolute bottom-2.5 left-3 flex items-center gap-2 px-2.5 py-1 rounded bg-[#1C1C1F]/90 border border-[#2E2E34] text-[11px]">
                {activePhoto.flag === 'pick' && <span className="w-2 h-2 rounded-full bg-[#22C55E]" />}
                {activePhoto.flag === 'reject' && <span className="w-2 h-2 rounded-full bg-[#EF4444]" />}
                <span className="mono-num text-[#A0A0AA]">
                  {activePhoto.name} · {activePhoto.camera} · {activePhoto.settings}
                </span>
                <span className="text-[#3F3F47]">·</span>
                <span className="text-[#F59E0B] tracking-wider">
                  {activePhoto.stars ? '★'.repeat(activePhoto.stars) : '未评级'}
                </span>
              </div>
            </div>
          )}

          {viewMode === 'side' && activePhoto && (
            <div className="w-full h-full flex flex-col justify-center gap-3 px-2">
              <div className="flex items-center justify-between text-xs px-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">双图并排对比 (Before | After)</span>
                  <div className="inline-flex p-0.5 rounded bg-[#1C1C1F] border border-[#2E2E34] text-[10px]">
                    <button
                      type="button"
                      onClick={() => setSideCompareBase('raw')}
                      className={`px-2 py-0.5 rounded ${sideCompareBase === 'raw' ? 'bg-[#2E2E34] text-[#ECECEF]' : 'text-[#A0A0AA]'}`}
                    >
                      对比原始 RAW
                    </button>
                    <button
                      type="button"
                      onClick={() => setSideCompareBase('lastAI')}
                      className={`px-2 py-0.5 rounded ${sideCompareBase === 'lastAI' ? 'bg-[#2E2E34] text-[#ECECEF]' : 'text-[#A0A0AA]'}`}
                    >
                      对比本轮 AI 改前
                    </button>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 items-center">
                <div className="relative rounded-lg overflow-hidden border border-[#2E2E34] bg-[#1C1C1F] flex items-center justify-center p-1">
                  <WebGLCanvas
                    src={
                      sideCompareBase === 'lastAI' && activePhoto.aiHistory[0]?.beforeSrc
                        ? activePhoto.aiHistory[0].beforeSrc
                        : sideCompareBase === 'raw' && activePhoto.originalSrc
                          ? activePhoto.originalSrc
                          : activePhoto.src
                    }
                    recipe={
                      sideCompareBase === 'lastAI' && activePhoto.aiHistory[0]
                        ? activePhoto.aiHistory[0].beforeRecipe
                        : createDefaultRecipe()
                    }
                    showOriginal={sideCompareBase === 'raw'}
                    selectedMaskId={null}
                    showMaskHandle={false}
                    showMaskHeatmap={false}
                  />
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded text-[11px] bg-black/75 text-[#F59E0B]">
                    {sideCompareBase === 'lastAI' && activePhoto.aiHistory[0] ? '本轮 AI 改前' : '原片 RAW'}
                  </span>
                </div>
                <div className="relative rounded-lg overflow-hidden border border-[#38BDF8]/60 bg-[#1C1C1F] flex items-center justify-center p-1">
                  <WebGLCanvas
                    src={activePhoto.src}
                    recipe={activePhoto.recipe}
                    selectedMaskId={selectedMaskId}
                    showMaskHandle={false}
                    showMaskHeatmap={false}
                    onHistogram={setHistogram}
                  />
                  <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded text-[11px] bg-[#38BDF8] text-[#09090B] font-medium">
                    当前成片
                  </span>
                </div>
              </div>
            </div>
          )}

          {viewMode === 'multi' && (
            <div className="w-full h-full flex flex-col justify-center gap-3 px-2">
              <div className="flex items-center justify-between text-xs px-1">
                <span className="font-semibold">代表图并排预览（实时共享当前调色配方）</span>
                <span className="text-[11px] text-[#38BDF8]">满意后点右下角「批量同步本组」</span>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {visiblePhotos.slice(0, 3).map((rep) => (
                  <div key={rep.id} className="rounded-lg overflow-hidden border border-[#2E2E34] bg-[#1C1C1F] p-1 space-y-1">
                    <WebGLCanvas
                      src={rep.src}
                      recipe={activePhoto.recipe}
                      selectedMaskId={null}
                      showMaskHandle={false}
                      showMaskHeatmap={false}
                    />
                    <div className="px-1.5 py-0.5 text-[11px] mono-num text-[#A0A0AA] truncate">
                      {rep.name} · {rep.camera}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {viewMode === 'grid' && (
            <div className="w-full h-full overflow-y-auto p-2">
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                {visiblePhotos.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setActivePhotoId(p.id);
                      setViewMode('single');
                    }}
                    className={`rounded-lg overflow-hidden border cursor-pointer bg-[#1C1C1F] transition ${
                      p.id === activePhoto.id ? 'border-[#38BDF8]' : 'border-[#2E2E34] hover:border-[#52525B]'
                    } ${p.flag === 'reject' ? 'opacity-45' : ''}`}
                  >
                    <div className="aspect-[3/2] relative overflow-hidden bg-[#111113]">
                      <img src={p.src} alt={p.name} className="w-full h-full object-cover" />
                      {p.flag === 'pick' && (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded text-[10px] bg-[#22C55E] text-[#09090B] font-semibold">
                          保留 P
                        </span>
                      )}
                      {p.flag === 'reject' && (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded text-[10px] bg-[#EF4444] text-white font-semibold">
                          剔除 X
                        </span>
                      )}
                    </div>
                    <div className="px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                      <span className="mono-num truncate">{p.name}</span>
                      <span className="text-[#F59E0B] text-[10px]">{p.stars ? '★'.repeat(p.stars) : ''}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Global Cmd/Ctrl+K Floating Quick AI Bar */}
          {quickAIOpen && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-full max-w-2xl px-3">
              <div className="p-2 rounded-xl bg-[#1C1E26]/95 border border-[#38BDF8] shadow-2xl backdrop-blur-md flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#38BDF8] shrink-0" />
                <select
                  value={aiEditMode === 'pixel_edit' ? aiConfig.imageModel || '' : aiConfig.model}
                  onChange={(e) =>
                    handleQuickChangeModel(
                      aiEditMode === 'pixel_edit' ? 'image' : 'chat',
                      e.target.value,
                    )
                  }
                  className="max-w-[132px] px-1.5 py-1 rounded bg-[#14161D] border border-[#2E3340] text-[10px] text-[#ECECEF] mono-num outline-none shrink-0"
                >
                  {(() => {
                    const isImg = aiEditMode === 'pixel_edit';
                    const opts = cachedModels.filter(
                      (m) => m.provider === aiConfig.provider && (isImg ? m.kind === 'image' : m.kind !== 'image'),
                    );
                    const cur = isImg ? aiConfig.imageModel || '' : aiConfig.model;
                    return (
                      <>
                        {cur && !opts.some((m) => m.id === cur) && <option value={cur}>{cur}</option>}
                        {isImg && !cur && <option value="">auto gpt-image</option>}
                        {opts.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                      </>
                    );
                  })()}
                </select>
                <input
                  autoFocus
                  value={quickAIText}
                  onChange={(e) => setQuickAIText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && quickAIText.trim()) {
                      void handleRunAI(quickAIText.trim());
                      setQuickAIText('');
                      setQuickAIOpen(false);
                    }
                  }}
                  placeholder="任意页面快捷 AI（如：远山控制点去雾 / 前景放只小猫 / 蓝原色青橙）..."
                  className="flex-1 min-w-0 bg-transparent text-xs text-[#ECECEF] placeholder-[#6E6E78] outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!quickAIText.trim()) return;
                    void handleRunAI(quickAIText.trim());
                    setQuickAIText('');
                    setQuickAIOpen(false);
                  }}
                  className="px-2.5 py-1 rounded bg-[#38BDF8] text-[#09090B] text-[11px] font-medium shrink-0"
                >
                  执行 ↵
                </button>
              </div>
            </div>
          )}
        </main>

        {!zenMode && activePhoto && (
          <InspectorPanel
            recipe={effectiveRecipe}
            aiHistory={activePhoto.aiHistory}
            aiConfig={aiConfig}
            cachedModels={cachedModels}
            refreshingModels={refreshingModels}
            aiEditMode={aiEditMode}
            hasPixelEdit={Boolean(activePhoto.originalSrc && activePhoto.originalSrc !== activePhoto.src)}
            aiLoading={aiLoading}
            aiError={aiError}
            histogram={histogram}
            rightTab={rightTab}
            editSub={editSub}
            selectedMaskId={selectedMaskId}
            showMaskHeatmap={showMaskHeatmap}
            showMaskHandle={showMaskHandle}
            onChangeRightTab={setRightTab}
            onChangeEditSub={setEditSub}
            onChangeAIEditMode={setAiEditMode}
            onQuickChangeModel={handleQuickChangeModel}
            onRefreshModels={() => void handleRefreshModels()}
            onResetPixelEdit={handleResetPixelEdit}
            onUpdateRecipe={handleUpdateRecipe}
            onRunAI={(p, ref) => void handleRunAI(p, ref)}
            onOpenAISettings={() => setAiSettingsOpen(true)}
            onUndoAI={handleUndoAI}
            onPeekAIRound={setPeekRoundRecipe}
            onAddMask={handleAddMask}
            onSelectMask={setSelectedMaskId}
            onToggleMaskHeatmap={setShowMaskHeatmap}
            onToggleMaskHandle={setShowMaskHandle}
          />
        )}
      </div>

      {/* ==================== BOTTOM GROUP BAR & FILMSTRIP ==================== */}
      <footer className="shrink-0 border-t border-[#2E2E34] bg-[#232327] flex flex-col">
        <div className="h-[34px] px-3 flex items-center justify-between border-b border-[#2E2E34] gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {groups.map((g) => {
              const cnt = g.id === 'all' ? photos.length : photos.filter((p) => p.groupId === g.id).length;
              const active = g.id === activeGroupId;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setActiveGroupId(g.id);
                    const nextVis = photos.filter((p) => g.id === 'all' || p.groupId === g.id);
                    if (nextVis.length && !nextVis.some((p) => p.id === activePhoto.id)) {
                      setActivePhotoId(nextVis[0].id);
                    }
                  }}
                  className={`px-2.5 py-1 rounded text-[11px] whitespace-nowrap transition ${
                    active ? 'bg-[#32323A] text-[#ECECEF] font-medium' : 'text-[#A0A0AA] hover:text-[#ECECEF] hover:bg-[#2A2A30]'
                  }`}
                >
                  {g.name} <span className="mono-num opacity-60">({cnt})</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setTimelapseModalOpen(true)}
              className="px-2.5 py-1 rounded text-[11px] font-medium bg-[#2A2A32] hover:bg-[#34343E] border border-[#3F3F47] text-[#ECECEF] flex items-center gap-1.5 transition"
            >
              <Film className="w-3 h-3 text-[#38BDF8]" />
              <span>延时合成</span>
            </button>
            <button
              type="button"
              onClick={() => setBatchModalOpen(true)}
              className="px-3 py-1 rounded text-[11px] font-medium bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#09090B] flex items-center gap-1.5 transition"
            >
              <RefreshCw className="w-3 h-3" />
              <span>批量同步本组 ({visiblePhotos.filter((p) => p.flag !== 'reject').length})</span>
            </button>
          </div>
        </div>

        <div className="h-[78px] px-3 py-1.5 flex items-center gap-2 overflow-x-auto bg-[#1A1A1D]">
          {visiblePhotos.map((p) => {
            const active = p.id === activePhoto.id;
            const edited = isRecipeModified(p.recipe);
            return (
              <div
                key={p.id}
                onClick={() => {
                  setActivePhotoId(p.id);
                  setSelectedMaskId(p.recipe.masks[0]?.id ?? null);
                }}
                className={`relative w-24 h-16 shrink-0 rounded overflow-hidden cursor-pointer border-2 transition ${
                  active ? 'border-[#38BDF8]' : 'border-transparent hover:border-[#484852]'
                } ${p.flag === 'reject' ? 'opacity-40' : ''}`}
              >
                <img src={p.src} alt={p.name} className="w-full h-full object-cover" />
                {p.flag === 'pick' && <span className="absolute top-1 left-1 w-2 h-2 rounded-full bg-[#22C55E]" />}
                {p.flag === 'reject' && (
                  <span className="absolute top-1 left-1 px-1 rounded text-[9px] bg-[#EF4444] text-white font-bold">X</span>
                )}
                {edited && <span className="absolute bottom-1 right-1 w-2 h-2 rounded-full bg-[#38BDF8]" />}
                <div className="absolute bottom-0 inset-x-0 px-1 py-0.5 bg-gradient-to-t from-black/80 to-transparent text-[9px] mono-num truncate">
                  {p.name}
                </div>
              </div>
            );
          })}
        </div>
      </footer>

      {/* Batch Sync Modal */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#1C1C1F] border border-[#3F3F47] shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#2E2E34] flex items-center justify-between">
              <span className="font-semibold text-[13px]">批量自适应同步到本组</span>
              <button type="button" onClick={() => setBatchModalOpen(false)} className="text-[#6E6E78] hover:text-[#ECECEF]">
                ✕
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="text-xs text-[#A0A0AA]">
                锁定当前样片风格层（光影、四通道曲线、HSL、三原色与通用蒙版），自动跳过标记 X 的废片。
              </div>
              <div className="space-y-1.5">
                {(
                  [
                    { id: 'strict', title: '严格同参', desc: '原样复制全部参数，适合同光线连拍' },
                    { id: 'smart', title: '智能微调 ±0.7 EV（推荐）', desc: '保护高光不削波、温和对齐明暗，保留日落原色温' },
                    { id: 'normalize', title: '强力对齐 ±1.5 EV', desc: '大幅拉平不同光线间的明暗差异' },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer ${
                      batchMode === opt.id ? 'border-[#38BDF8] bg-[#38BDF8]/10' : 'border-[#2E2E34] bg-[#141416]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="adaptiveMode"
                      checked={batchMode === opt.id}
                      onChange={() => setBatchMode(opt.id)}
                      className="mt-0.5 accent-[#38BDF8]"
                    />
                    <div>
                      <div className="font-medium text-[#ECECEF]">{opt.title}</div>
                      <div className="text-[10px] text-[#A0A0AA]">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-[#A0A0AA]">
                <input
                  type="checkbox"
                  checked={batchSyncGeometry}
                  onChange={(e) => setBatchSyncGeometry(e.target.checked)}
                  className="accent-[#38BDF8]"
                />
                <span>同时同步裁剪与地平线拉直（默认关闭）</span>
              </label>
            </div>
            <div className="px-4 py-3 border-t border-[#2E2E34] bg-[#232327] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="px-3 py-1.5 rounded border border-[#3F3F47] text-[#A0A0AA]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={batchSyncing}
                onClick={() => void executeBatchSync()}
                className="px-4 py-1.5 rounded bg-[#38BDF8] hover:bg-[#0EA5E9] disabled:opacity-50 text-[#09090B] font-medium"
              >
                {batchSyncing ? '分析直方图同步中...' : '立即同步'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI BYOK Settings Modal */}
      {aiSettingsOpen && (
        <AISettingsModal
          config={aiConfig}
          cachedModels={cachedModels}
          onSave={handleSaveAIConfig}
          onClose={() => setAiSettingsOpen(false)}
        />
      )}

      {/* Full Export Modal (JPEG / PNG / 16-bit TIFF / ICC / EXIF White Border / Presets) */}
      {exportModalOpen && activePhoto && (
        <ExportModal
          activePhoto={activePhoto}
          groupPhotos={visiblePhotos}
          onClose={() => setExportModalOpen(false)}
          onNotify={showToast}
        />
      )}

      {/* FFmpeg Timelapse Synthesis Modal */}
      {timelapseModalOpen && (
        <TimelapseModal
          groupName={groups.find((g) => g.id === activeGroupId)?.name ?? projectName}
          photos={visiblePhotos}
          onClose={() => setTimelapseModalOpen(false)}
          onNotify={showToast}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-32 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-lg bg-[#2A2A30] border border-[#38BDF8]/50 text-[#ECECEF] text-xs shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
