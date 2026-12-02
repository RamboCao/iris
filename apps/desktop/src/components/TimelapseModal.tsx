import { useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  cloneRecipe,
  createDefaultRecipe,
  interpolateRecipes,
  type IrisRecipe,
} from '@iris/color-engine';
import { CheckCircle2, Film, Loader2, Sparkles, X } from 'lucide-react';
import { analyzeImageTone } from '../services/adaptiveBatch';
import { renderPhotoForExport, triggerBlobDownload } from '../services/exporter';
import { isTauriRuntime } from '../services/photoImport';
import type { PhotoItem } from '../types/app';

interface TimelapseModalProps {
  groupName: string;
  photos: PhotoItem[];
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type TimelapseMode = 'graded' | 'direct';
type TimelapseResolution = '1080p' | '4k';
type TimelapseCodec = 'h264_mp4' | 'h265_mp4' | 'prores_mov';

export function TimelapseModal({
  groupName,
  photos,
  onClose,
  onNotify,
}: TimelapseModalProps) {
  const frames = useMemo(
    () =>
      photos
        .filter((p) => p.flag !== 'reject')
        .sort((a, b) => a.capturedAtMs - b.capturedAtMs || a.name.localeCompare(b.name)),
    [photos],
  );

  const [mode, setMode] = useState<TimelapseMode>('graded');
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [resolution, setResolution] = useState<TimelapseResolution>('1080p');
  const [codec, setCodec] = useState<TimelapseCodec>('h264_mp4');
  const [deflickerEnabled, setDeflickerEnabled] = useState(true);
  const [deflickerStrength, setDeflickerStrength] = useState(0.75);
  const [repeatPreviewFrames, setRepeatPreviewFrames] = useState(frames.length < 10);

  const [synthesizing, setSynthesizing] = useState(false);
  const [stageText, setStageText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneFile, setDoneFile] = useState<string | null>(null);

  const keyframeIndices = useMemo(() => {
    if (frames.length === 0) return [];
    const marked = frames
      .map((f, idx) => (f.isKeyframe ? idx : -1))
      .filter((idx) => idx >= 0);
    if (marked.length > 0) return marked;
    return frames.length > 1 ? [0, frames.length - 1] : [0];
  }, [frames]);

  const computeInterpolatedRecipe = (frameIndex: number): IrisRecipe => {
    if (mode === 'direct') return createDefaultRecipe(`direct_${frameIndex}`);
    if (keyframeIndices.length === 1) return cloneRecipe(frames[keyframeIndices[0]].recipe);

    // Find bounding keyframes for smooth interpolation
    if (frameIndex <= keyframeIndices[0]) return cloneRecipe(frames[keyframeIndices[0]].recipe);
    const lastKf = keyframeIndices[keyframeIndices.length - 1];
    if (frameIndex >= lastKf) return cloneRecipe(frames[lastKf].recipe);

    for (let k = 0; k < keyframeIndices.length - 1; k++) {
      const a = keyframeIndices[k];
      const b = keyframeIndices[k + 1];
      if (frameIndex >= a && frameIndex <= b) {
        const t = b === a ? 0 : (frameIndex - a) / (b - a);
        // Smoothstep easing for cinematic daylight-to-dusk ramp
        const eased = t * t * (3 - 2 * t);
        return interpolateRecipes(frames[a].recipe, frames[b].recipe, eased);
      }
    }
    return cloneRecipe(frames[frameIndex].recipe);
  };

  const handleSynthesize = async () => {
    if (frames.length === 0) return;
    setSynthesizing(true);
    setErrorMsg(null);
    setDoneFile(null);
    setProgressPct(5);

    try {
      // Expand short demo groups cleanly if requested so user gets a playable ~2s clip
      const timeline =
        repeatPreviewFrames && frames.length < 15
          ? Array.from({ length: Math.min(24, frames.length * 10) }, (_, i) => {
              const srcIdx = Math.min(frames.length - 1, Math.floor((i / Math.max(1, frames.length * 10 - 1)) * frames.length));
              return { photo: frames[srcIdx], virtualIdx: i, total: Math.min(24, frames.length * 10) };
            })
          : frames.map((photo, idx) => ({ photo, virtualIdx: idx, total: frames.length }));

      // 1. Optional sliding-window luminance Deflicker analysis
      const lumaCurve: number[] = [];
      if (deflickerEnabled) {
        setStageText('分析逐帧亮度曲线并计算去闪烁平滑偏移...');
        for (let i = 0; i < timeline.length; i++) {
          const stats = await analyzeImageTone(timeline[i].photo.src);
          lumaCurve.push(stats.meanLuma);
        }
      }

      const smoothedEvOffsets: number[] = timeline.map((_, i) => {
        if (!deflickerEnabled || lumaCurve.length < 3) return 0;
        const halfWin = 3;
        let sum = 0;
        let cnt = 0;
        for (let j = Math.max(0, i - halfWin); j <= Math.min(lumaCurve.length - 1, i + halfWin); j++) {
          sum += lumaCurve[j];
          cnt++;
        }
        const avg = sum / Math.max(1, cnt);
        const cur = Math.max(0.02, lumaCurve[i]);
        const deltaEv = Math.log2(Math.max(0.02, avg) / cur) * deflickerStrength;
        return Math.max(-0.45, Math.min(0.45, deltaEv));
      });

      // 2. Render each frame via shared WebGL2 color engine
      const encodedFrames: string[] = [];
      const maxEdge = resolution === '4k' ? 4096 : 2048;

      for (let i = 0; i < timeline.length; i++) {
        const item = timeline[i];
        setStageText(`WebGL2 逐帧渲染与关键帧插值 (${i + 1}/${timeline.length})...`);
        setProgressPct(10 + Math.round(((i + 1) / timeline.length) * 65));

        let recipe: IrisRecipe;
        if (mode === 'direct') {
          recipe = createDefaultRecipe(`tl_d_${i}`);
        } else if (repeatPreviewFrames && frames.length >= 2 && frames.length < 15) {
          const t = timeline.length > 1 ? i / (timeline.length - 1) : 0;
          recipe = interpolateRecipes(frames[0].recipe, frames[frames.length - 1].recipe, t * t * (3 - 2 * t));
        } else {
          recipe = computeInterpolatedRecipe(i);
        }

        if (deflickerEnabled && smoothedEvOffsets[i] !== 0) {
          recipe = cloneRecipe(recipe);
          recipe.basic.exposure = Math.max(-2.5, Math.min(2.5, recipe.basic.exposure + smoothedEvOffsets[i]));
        }

        const canvas = await renderPhotoForExport(
          item.photo,
          {
            format: 'jpeg',
            quality: 0.92,
            colorSpace: 'srgb',
            maxLongEdge: maxEdge,
            exifWatermark: false,
            stripGps: true,
          },
          recipe,
        );
        encodedFrames.push(canvas.toDataURL('image/jpeg', 0.9));
      }

      // 3. Call native Tauri Rust FFmpeg command (in packaged .app) or local Vite dev middleware
      setStageText(`调用本机 FFmpeg 编码 ${resolution.toUpperCase()} · ${fps}fps 视频...`);
      setProgressPct(82);

      let blob: Blob;
      if (isTauriRuntime()) {
        const res = await invoke<{ videoBase64: string; mimeType: string; bytes: number }>(
          'synthesize_timelapse_frames',
          {
            req: {
              frames: encodedFrames,
              fps,
              resolution,
              codec,
            },
          },
        );
        const binStr = atob(res.videoBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        blob = new Blob([bytes], { type: res.mimeType });
      } else {
        const res = await fetch('/api/dev-timelapse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: groupName,
            fps,
            resolution,
            codec,
            frames: encodedFrames,
          }),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(text || `FFmpeg 合成失败 (${res.status})`);
        }
        blob = await res.blob();
      }
      const ext = codec === 'prores_mov' ? 'mov' : 'mp4';
      const safeName = groupName.replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
      const filename = `${safeName}_timelapse_${resolution}_${fps}fps.${ext}`;
      triggerBlobDownload(blob, filename);

      setProgressPct(100);
      setStageText('延时视频合成完成');
      setDoneFile(filename);
      onNotify(`FFmpeg 延时视频已合成并下载：${filename}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '延时合成失败');
    } finally {
      setSynthesizing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-xl bg-[#1C1C1F] border border-[#3F3F47] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2E2E34] bg-[#232327] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[#38BDF8]" />
            <span className="font-semibold text-[13px] text-[#ECECEF]">延时摄影合成（FFmpeg）</span>
          </div>
          <button type="button" onClick={onClose} className="text-[#6E6E78] hover:text-[#ECECEF]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          <div className="p-2.5 rounded-lg bg-[#141416] border border-[#2E2E34] flex items-center justify-between">
            <div>
              <div className="font-medium text-[#ECECEF]">{groupName}</div>
              <div className="text-[10px] text-[#6E6E78]">
                按 EXIF 拍摄时间升序 · 自动跳过 X 废片 · 检测到 {keyframeIndices.length} 个关键帧
              </div>
            </div>
            <span className="mono-num px-2 py-0.5 rounded bg-[#232327] text-[#38BDF8]">
              {frames.length} 帧素材
            </span>
          </div>

          {/* Mode */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('graded')}
              className={`p-2.5 rounded-lg border text-left ${
                mode === 'graded'
                  ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#ECECEF]'
                  : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA]'
              }`}
            >
              <div className="font-medium flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>修完再合成（推荐）</span>
              </div>
              <div className="text-[10px] text-[#6E6E78] mt-0.5">
                首尾/多关键帧平滑插值，自然过渡日落光影变化
              </div>
            </button>
            <button
              type="button"
              onClick={() => setMode('direct')}
              className={`p-2.5 rounded-lg border text-left ${
                mode === 'direct'
                  ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#ECECEF]'
                  : 'border-[#2E2E34] bg-[#141416] text-[#A0A0AA]'
              }`}
            >
              <div className="font-medium">原图直出合成</div>
              <div className="text-[10px] text-[#6E6E78] mt-0.5">
                不做调色改动，快速检验云海/车流动态节奏
              </div>
            </button>
          </div>

          {/* Deflicker */}
          <div className="p-2.5 rounded-lg bg-[#141416] border border-[#2E2E34] space-y-2">
            <label className="flex items-center justify-between cursor-pointer">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={deflickerEnabled}
                  onChange={(e) => setDeflickerEnabled(e.target.checked)}
                  className="accent-[#38BDF8]"
                />
                <span className="font-medium text-[#ECECEF]">滑动窗口亮度去闪烁（Deflicker）</span>
              </div>
              <span className="mono-num text-[11px] text-[#38BDF8]">
                {Math.round(deflickerStrength * 100)}%
              </span>
            </label>
            {deflickerEnabled && (
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={deflickerStrength}
                onChange={(e) => setDeflickerStrength(Number(e.target.value))}
                className="w-full accent-[#38BDF8]"
              />
            )}
          </div>

          {/* Output Specs */}
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label className="text-[10px] text-[#A0A0AA]">帧率</label>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value) as 24 | 30 | 60)}
                className="w-full px-2 py-1.5 rounded bg-[#141416] border border-[#2E2E34] text-[#ECECEF] mono-num"
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-[#A0A0AA]">分辨率</label>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as TimelapseResolution)}
                className="w-full px-2 py-1.5 rounded bg-[#141416] border border-[#2E2E34] text-[#ECECEF]"
              >
                <option value="1080p">1080p (1920×1080)</option>
                <option value="4k">4K UHD (3840×2160)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-[#A0A0AA]">封装与编码</label>
              <select
                value={codec}
                onChange={(e) => setCodec(e.target.value as TimelapseCodec)}
                className="w-full px-2 py-1.5 rounded bg-[#141416] border border-[#2E2E34] text-[#ECECEF]"
              >
                <option value="h264_mp4">H.264 MP4</option>
                <option value="h265_mp4">H.265 HEVC MP4</option>
                <option value="prores_mov">ProRes 422 MOV</option>
              </select>
            </div>
          </div>

          {frames.length < 10 && (
            <label className="flex items-center gap-2 text-[11px] text-[#A0A0AA]">
              <input
                type="checkbox"
                checked={repeatPreviewFrames}
                onChange={(e) => setRepeatPreviewFrames(e.target.checked)}
                className="accent-[#38BDF8]"
              />
              <span>当前样片帧数较少，自动插值扩展为平滑演示片段（便于体验首尾关键帧过渡）</span>
            </label>
          )}

          {(synthesizing || doneFile) && (
            <div className="p-2.5 rounded-lg bg-[#141416] border border-[#2E2E34] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#ECECEF] flex items-center gap-1.5">
                  {synthesizing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38BDF8]" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
                  )}
                  <span>{stageText}</span>
                </span>
                <span className="mono-num text-[#38BDF8]">{progressPct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-[#232327] overflow-hidden">
                <div
                  className="h-full bg-[#38BDF8] transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 text-[11px] text-[#F87171]">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-[#2E2E34] bg-[#232327] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded border border-[#3F3F47] text-[#A0A0AA] hover:text-[#ECECEF] text-xs"
          >
            关闭
          </button>
          <button
            type="button"
            disabled={synthesizing || frames.length === 0}
            onClick={() => void handleSynthesize()}
            className="px-4 py-1.5 rounded bg-[#38BDF8] hover:bg-[#0EA5E9] disabled:opacity-50 text-[#09090B] font-medium text-xs flex items-center gap-1.5"
          >
            <Film className="w-3.5 h-3.5" />
            <span>{synthesizing ? '合成中...' : '开始 FFmpeg 合成'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
