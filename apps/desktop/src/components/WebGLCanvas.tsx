import { useEffect, useRef, useState } from 'react';
import {
  IrisWebGLRenderer,
  type HistogramData,
  type IrisMask,
  type IrisRecipe,
} from '@iris/color-engine';

interface WebGLCanvasProps {
  src: string;
  recipe: IrisRecipe;
  splitMode?: boolean;
  showOriginal?: boolean;
  selectedMaskId: string | null;
  showMaskHandle: boolean;
  showMaskHeatmap: boolean;
  onUpdateMaskGeometry?: (maskId: string, geom: Partial<IrisMask['geometry']>) => void;
  onHistogram?: (hist: HistogramData) => void;
}

export function WebGLCanvas({
  src,
  recipe,
  splitMode = false,
  showOriginal = false,
  selectedMaskId,
  showMaskHandle,
  showMaskHeatmap,
  onUpdateMaskGeometry,
  onHistogram,
}: WebGLCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<IrisWebGLRenderer | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [aspect, setAspect] = useState(1.5);
  const [splitX, setSplitX] = useState(0.5);
  const [draggingSplit, setDraggingSplit] = useState(false);

  // Initialize WebGL2 renderer once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new IrisWebGLRenderer(canvas);
    rendererRef.current = renderer;
    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Load image into GPU texture when src changes
  useEffect(() => {
    let cancelled = false;
    setImageReady(false);
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (cancelled || !rendererRef.current || !canvasRef.current) return;
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      canvasRef.current.width = w;
      canvasRef.current.height = h;
      setAspect(img.naturalWidth / Math.max(1, img.naturalHeight));
      rendererRef.current.setImage(img);
      setImageReady(true);
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  // Render on GPU at 60fps whenever recipe or view flags change
  useEffect(() => {
    if (!imageReady || !rendererRef.current) return;
    const selectedIdx = selectedMaskId
      ? recipe.masks.findIndex((m) => m.id === selectedMaskId && m.enabled)
      : -1;
    rendererRef.current.render(recipe, {
      splitX: splitMode ? splitX : -1,
      showOriginal,
      heatmapMaskIndex: showMaskHeatmap ? selectedIdx : -1,
    });
    if (onHistogram) {
      onHistogram(rendererRef.current.computeHistogram());
    }
  }, [imageReady, recipe, splitMode, splitX, showOriginal, selectedMaskId, showMaskHeatmap, onHistogram]);

  // Drag split divider
  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: MouseEvent) => {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect) return;
      setSplitX(Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width)));
    };
    const onUp = () => setDraggingSplit(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [draggingSplit]);

  const activeMask =
    showMaskHandle && !splitMode && !showOriginal
      ? recipe.masks.find((m) => m.id === selectedMaskId && m.enabled)
      : undefined;

  const startMaskDrag = (e: React.MouseEvent, mode: 'move' | 'resize') => {
    if (!activeMask || !onUpdateMaskGeometry) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...activeMask.geometry };
    const onMove = (ev: MouseEvent) => {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect) return;
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      if (mode === 'move') {
        onUpdateMaskGeometry(activeMask.id, {
          x: Math.max(0.05, Math.min(0.95, orig.x + dx)),
          y: Math.max(0.05, Math.min(0.95, orig.y + dy)),
        });
      } else {
        const nextRx = Math.max(0.08, Math.min(0.55, orig.rx + dx * 0.75));
        const nextRy =
          activeMask.type === 'control_point'
            ? nextRx
            : Math.max(0.08, Math.min(0.55, orig.ry + dy * 0.75));
        onUpdateMaskGeometry(activeMask.id, { rx: nextRx, ry: nextRy });
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      ref={frameRef}
      className="relative rounded-[2px] overflow-hidden shadow-[0_12px_40px_rgba(0,0,0,0.65)] bg-[#111113]"
      style={{
        aspectRatio: `${aspect}`,
        width: `min(100%, calc((100vh - 200px) * ${aspect}))`,
      }}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Interactive U Point Control Point / Radial Mask Handle */}
      {activeMask && (activeMask.type === 'control_point' || activeMask.type === 'radial_gradient') && (
        <div
          onMouseDown={(e) => startMaskDrag(e, 'move')}
          className="absolute z-10 border border-dashed border-[#38BDF8] rounded-full cursor-move shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
          style={{
            left: `${(activeMask.geometry.x - activeMask.geometry.rx) * 100}%`,
            top: `${(activeMask.geometry.y - activeMask.geometry.ry) * 100}%`,
            width: `${activeMask.geometry.rx * 200}%`,
            height: `${activeMask.geometry.ry * 200}%`,
          }}
        >
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#38BDF8] border-2 border-[#141416] shadow" />
          <div className="absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#141416]/90 border border-[#38BDF8]/50 text-[9px] text-[#38BDF8] whitespace-nowrap pointer-events-none">
            {activeMask.name}
            {activeMask.type === 'control_point' ? ' · 智能吸附点' : ''}
          </div>
          <div
            onMouseDown={(e) => startMaskDrag(e, 'resize')}
            title="拖动调整影响半径"
            className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#38BDF8] cursor-nwse-resize shadow"
          />
        </div>
      )}

      {/* Linear Gradient Handle */}
      {activeMask && activeMask.type === 'linear_gradient' && (
        <div
          onMouseDown={(e) => startMaskDrag(e, 'move')}
          className="absolute inset-x-0 z-10 h-6 -translate-y-1/2 cursor-ns-resize flex items-center justify-center"
          style={{ top: `${activeMask.geometry.y * 100}%` }}
        >
          <div className="w-full border-t border-dashed border-[#38BDF8]/80" />
          <span className="absolute px-2 py-0.5 rounded bg-[#141416]/90 border border-[#38BDF8]/60 text-[9px] text-[#38BDF8]">
            {activeMask.name} · 上下拖动渐变线
          </span>
        </div>
      )}

      {/* Split Before/After Divider */}
      {splitMode && (
        <>
          <span className="absolute top-3 left-3 px-2 py-0.5 rounded text-[11px] bg-black/75 text-[#ECECEF] pointer-events-none">
            原片 RAW
          </span>
          <span className="absolute top-3 right-3 px-2 py-0.5 rounded text-[11px] bg-[#38BDF8]/90 text-[#09090B] font-medium pointer-events-none">
            调色后
          </span>
          <div
            onMouseDown={() => setDraggingSplit(true)}
            className="absolute inset-y-0 w-0.5 bg-white/85 cursor-ew-resize z-20"
            style={{ left: `${splitX * 100}%` }}
          >
            <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-[#1C1C1F] border border-white/80 flex items-center justify-center shadow-lg text-[10px] text-white">
              ⇄
            </div>
          </div>
        </>
      )}
    </div>
  );
}
