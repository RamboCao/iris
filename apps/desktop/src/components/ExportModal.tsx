import { useEffect, useRef, useState } from 'react';
import { exportCubeLut, exportLightroomXmp } from '@iris/color-engine';
import {
  CheckCircle2,
  Download,
  FileCode2,
  Frame,
  Pause,
  Play,
  Shield,
  Square,
  X,
} from 'lucide-react';
import {
  exportPhotoToBlob,
  renderPhotoForExport,
  triggerBlobDownload,
  type ExportColorSpace,
  type ExportFormat,
  type ExportOptions,
} from '../services/exporter';
import type { PhotoItem } from '../types/app';

interface ExportModalProps {
  activePhoto: PhotoItem;
  groupPhotos: PhotoItem[];
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function ExportModal({
  activePhoto,
  groupPhotos,
  onClose,
  onNotify,
}: ExportModalProps) {
  const validGroupPhotos = groupPhotos.filter((p) => p.flag !== 'reject');
  const [scope, setScope] = useState<'single' | 'group'>('single');
  const [format, setFormat] = useState<ExportFormat>('jpeg');
  const [quality, setQuality] = useState(95);
  const [colorSpace, setColorSpace] = useState<ExportColorSpace>('srgb');
  const [maxLongEdge, setMaxLongEdge] = useState<0 | 4096 | 2048>(0);
  const [exifWatermark, setExifWatermark] = useState(false);
  const [stripGps, setStripGps] = useState(true);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, currentName: '' });
  const [completed, setCompleted] = useState(false);

  const pausedRef = useRef(false);
  const cancelledRef = useRef(false);

  // Live preview (including live EXIF white-border watermark!)
  useEffect(() => {
    let alive = true;
    const renderPreview = async () => {
      try {
        const canvas = await renderPhotoForExport(activePhoto, {
          format: 'jpeg',
          quality: 0.9,
          colorSpace,
          maxLongEdge: 2048,
          exifWatermark,
          stripGps,
        });
        if (!alive) return;
        setPreviewUrl(canvas.toDataURL('image/jpeg', 0.88));
      } catch {
        // ignore preview error
      }
    };
    void renderPreview();
    return () => {
      alive = false;
    };
  }, [activePhoto, colorSpace, exifWatermark, stripGps]);

  const targetList = scope === 'single' ? [activePhoto] : validGroupPhotos;

  const handleStartExport = async () => {
    if (targetList.length === 0) return;
    setRunning(true);
    setPaused(false);
    setCompleted(false);
    pausedRef.current = false;
    cancelledRef.current = false;
    setProgress({ done: 0, total: targetList.length, currentName: targetList[0].name });

    const options: ExportOptions = {
      format,
      quality: quality / 100,
      colorSpace,
      maxLongEdge,
      exifWatermark,
      stripGps,
    };

    let exportedCount = 0;
    for (let i = 0; i < targetList.length; i++) {
      while (pausedRef.current && !cancelledRef.current) {
        await new Promise((r) => window.setTimeout(r, 150));
      }
      if (cancelledRef.current) break;

      const photo = targetList[i];
      setProgress({ done: i, total: targetList.length, currentName: photo.name });
      try {
        const result = await exportPhotoToBlob(photo, options);
        triggerBlobDownload(result.blob, result.filename);
        exportedCount++;
        // Small gap so browsers don't coalesce multiple downloads
        if (targetList.length > 1) {
          await new Promise((r) => window.setTimeout(r, 180));
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : `导出 ${photo.name} 失败`);
      }
      setProgress({ done: i + 1, total: targetList.length, currentName: photo.name });
    }

    setRunning(false);
    setPaused(false);
    if (!cancelledRef.current) {
      setCompleted(true);
      onNotify(
        `已完成导出 ${exportedCount} 张成片（${format.toUpperCase()} · ${
          colorSpace === 'display-p3' ? 'Display P3' : 'sRGB'
        }${exifWatermark ? ' · 含 EXIF 白边' : ''}）`,
      );
    } else {
      onNotify(`已取消导出（已完成 ${exportedCount} 张）`);
    }
  };

  const togglePause = () => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };

  const handleCancelQueue = () => {
    cancelledRef.current = true;
    pausedRef.current = false;
    setPaused(false);
  };

  const downloadPresetText = (ext: string, content: string, label: string) => {
    const base = activePhoto.name.replace(/\.[^.]+$/, '');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `${base}.${ext}`);
    onNotify(`已导出 ${label}`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl rounded-xl bg-[#1C1C1F] border border-[#3F3F47] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-4 py-3 border-b border-[#2E2E34] bg-[#232327] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-[#38BDF8]" />
            <span className="font-semibold text-[13px] text-[#ECECEF]">导出成片与预设</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#6E6E78] hover:text-[#ECECEF] p-0.5 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-12">
          {/* Left: Live Export Preview (shows real EXIF white border!) */}
          <div className="md:col-span-6 p-4 bg-[#141416] border-b md:border-b-0 md:border-r border-[#2E2E34] flex flex-col items-center justify-center gap-3">
            <div className="w-full aspect-[4/3] rounded-lg bg-[#0E0E10] border border-[#26262C] flex items-center justify-center p-3 overflow-hidden">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Export Preview"
                  className="max-w-full max-h-full object-contain shadow-xl"
                />
              ) : (
                <span className="text-xs text-[#6E6E78]">渲染导出预览中...</span>
              )}
            </div>
            <div className="w-full flex items-center justify-between text-[10px] text-[#A0A0AA]">
              <span className="mono-num truncate">{activePhoto.name}</span>
              <span className="mono-num shrink-0">
                {colorSpace === 'display-p3' ? 'Display P3 ICC' : 'sRGB IEC61966-2.1'}
              </span>
            </div>

            {/* Preset Interop Section */}
            <div className="w-full pt-2 border-t border-[#26262C] space-y-1.5">
              <div className="text-[10px] text-[#6E6E78] flex items-center gap-1">
                <FileCode2 className="w-3 h-3" />
                <span>导出跨软件调色预设（当前配方）</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadPresetText(
                      'iris.json',
                      JSON.stringify(activePhoto.recipe, null, 2),
                      'Iris 完整配方 (.iris.json)',
                    )
                  }
                  className="py-1.5 rounded bg-[#232327] hover:bg-[#2E2E34] border border-[#34343C] text-[10px] text-[#ECECEF]"
                >
                  .iris.json
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadPresetText(
                      'cube',
                      exportCubeLut(activePhoto.recipe, 33),
                      '33点 3D LUT (.cube)',
                    )
                  }
                  className="py-1.5 rounded bg-[#232327] hover:bg-[#2E2E34] border border-[#34343C] text-[10px] text-[#ECECEF]"
                >
                  .cube LUT
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadPresetText(
                      'xmp',
                      exportLightroomXmp(activePhoto.recipe),
                      'Lightroom 预设 (.xmp)',
                    )
                  }
                  className="py-1.5 rounded bg-[#232327] hover:bg-[#2E2E34] border border-[#34343C] text-[10px] text-[#ECECEF]"
                >
                  .xmp 预设
                </button>
              </div>
            </div>
          </div>

          {/* Right: Export Parameters */}
          <div className="md:col-span-6 p-4 space-y-3.5 text-xs">
            {/* Scope */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-[#A0A0AA]">导出范围（自动跳过 X 废片）</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScope('single')}
                  className={`py-2 px-2.5 rounded-lg border text-left ${
                    scope === 'single'
                      ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#ECECEF]'
                      : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA]'
                  }`}
                >
                  <div className="font-medium">当前照片</div>
                  <div className="text-[10px] text-[#6E6E78] truncate">{activePhoto.name}</div>
                </button>
                <button
                  type="button"
                  onClick={() => setScope('group')}
                  className={`py-2 px-2.5 rounded-lg border text-left ${
                    scope === 'group'
                      ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#ECECEF]'
                      : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA]'
                  }`}
                >
                  <div className="font-medium">本组全部保留</div>
                  <div className="text-[10px] text-[#6E6E78] mono-num">
                    {validGroupPhotos.length} 张有效成片
                  </div>
                </button>
              </div>
            </div>

            {/* Format */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-[#A0A0AA]">输出格式</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'jpeg', label: 'JPEG', sub: '社交 / 通用' },
                    { id: 'png', label: 'PNG', sub: '无损 8-bit' },
                    { id: 'tiff16', label: '16-bit TIFF', sub: '48-bit 后期母版' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFormat(f.id)}
                    className={`py-1.5 px-2 rounded-lg border text-left ${
                      format === f.id
                        ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#ECECEF]'
                        : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA]'
                    }`}
                  >
                    <div className="font-medium text-[11px]">{f.label}</div>
                    <div className="text-[9px] text-[#6E6E78]">{f.sub}</div>
                  </button>
                ))}
              </div>
              {format === 'jpeg' && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[#A0A0AA]">JPEG 画质</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={80}
                      max={100}
                      value={quality}
                      onChange={(e) => setQuality(Number(e.target.value))}
                      className="w-28 accent-[#38BDF8]"
                    />
                    <span className="mono-num text-[11px] text-[#ECECEF] w-8 text-right">{quality}%</span>
                  </div>
                </div>
              )}
            </div>

            {/* Color Space & Resolution */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] text-[#A0A0AA]">色彩空间 ICC</label>
                <select
                  value={colorSpace}
                  onChange={(e) => setColorSpace(e.target.value as ExportColorSpace)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#141416] border border-[#2E2E34] text-[#ECECEF] text-[11px] outline-none"
                >
                  <option value="srgb">sRGB（默认 · 全平台一致）</option>
                  <option value="display-p3">Display P3（Apple 广色域）</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[#A0A0AA]">分辨率长边</label>
                <select
                  value={maxLongEdge}
                  onChange={(e) => setMaxLongEdge(Number(e.target.value) as 0 | 4096 | 2048)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#141416] border border-[#2E2E34] text-[#ECECEF] text-[11px] outline-none"
                >
                  <option value={0}>原始分辨率</option>
                  <option value={4096}>4096 px（4K 高清）</option>
                  <option value={2048}>2048 px（社媒直发）</option>
                </select>
              </div>
            </div>

            {/* EXIF White-Border Watermark + Privacy */}
            <div className="space-y-2 pt-1">
              <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-[#141416] border border-[#2E2E34] cursor-pointer">
                <input
                  type="checkbox"
                  checked={exifWatermark}
                  onChange={(e) => setExifWatermark(e.target.checked)}
                  className="mt-0.5 accent-[#38BDF8]"
                />
                <div className="flex-1">
                  <div className="font-medium text-[#ECECEF] flex items-center gap-1.5">
                    <Frame className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>极简 EXIF 白边画框水印</span>
                  </div>
                  <div className="text-[10px] text-[#6E6E78]">
                    默认关闭；开启后自动排版机身、镜头与曝光参数（左侧可实时预览）
                  </div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-[#141416] border border-[#2E2E34] cursor-pointer">
                <input
                  type="checkbox"
                  checked={stripGps}
                  onChange={(e) => setStripGps(e.target.checked)}
                  className="accent-[#38BDF8]"
                />
                <Shield className="w-3.5 h-3.5 text-[#22C55E]" />
                <span className="text-[11px] text-[#A0A0AA]">导出时自动剥离 GPS 经纬度隐私信息</span>
              </label>
            </div>

            {/* Export Queue Progress */}
            {(running || completed) && (
              <div className="p-2.5 rounded-lg bg-[#141416] border border-[#2E2E34] space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#ECECEF] flex items-center gap-1.5 truncate">
                    {completed && <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />}
                    <span>
                      {completed
                        ? '导出队列已全部完成'
                        : paused
                          ? `已暂停 · ${progress.currentName}`
                          : `正在渲染导出 ${progress.currentName}`}
                    </span>
                  </span>
                  <span className="mono-num text-[#38BDF8] shrink-0">
                    {progress.done}/{progress.total}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#232327] overflow-hidden">
                  <div
                    className="h-full bg-[#38BDF8] transition-all"
                    style={{
                      width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                    }}
                  />
                </div>
                {running && (
                  <div className="flex items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={togglePause}
                      className="px-2 py-1 rounded bg-[#232327] hover:bg-[#2E2E34] text-[10px] text-[#ECECEF] flex items-center gap-1"
                    >
                      {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                      <span>{paused ? '继续' : '暂停'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelQueue}
                      className="px-2 py-1 rounded bg-[#EF4444]/15 hover:bg-[#EF4444]/25 text-[10px] text-[#F87171] flex items-center gap-1"
                    >
                      <Square className="w-3 h-3" />
                      <span>取消</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-3 border-t border-[#2E2E34] bg-[#232327] flex items-center justify-between">
          <span className="text-[10px] text-[#6E6E78]">
            零拷贝保护：所有导出均另存为新文件，绝不覆盖原始素材
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-[#3F3F47] text-[#A0A0AA] hover:text-[#ECECEF] text-xs"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={running || targetList.length === 0}
              onClick={() => void handleStartExport()}
              className="px-4 py-1.5 rounded bg-[#38BDF8] hover:bg-[#0EA5E9] disabled:opacity-50 text-[#09090B] font-medium text-xs flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>开始导出 ({targetList.length} 张)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
