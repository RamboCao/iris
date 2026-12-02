import { useEffect, useRef } from 'react';
import type { HistogramData } from '@iris/color-engine';

interface HistogramViewProps {
  histogram: HistogramData | null;
}

export function HistogramView({ histogram }: HistogramViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle zone guides
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (const ratio of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(w * ratio, 0);
      ctx.lineTo(w * ratio, h);
      ctx.stroke();
    }

    if (!histogram || histogram.pixelCount === 0) return;

    // Find robust peak (ignore extreme bins 0 and 255 to keep midtones legible)
    let maxBin = 1;
    for (let i = 2; i < 254; i++) {
      maxBin = Math.max(maxBin, histogram.r[i], histogram.g[i], histogram.b[i]);
    }

    const drawChannel = (bins: Uint32Array, fill: string) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < 256; i++) {
        const x = (i / 255) * w;
        const norm = Math.min(1, bins[i] / (maxBin * 1.08));
        ctx.lineTo(x, h - norm * (h - 4));
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    ctx.globalCompositeOperation = 'screen';
    drawChannel(histogram.r, 'rgba(239, 68, 68, 0.52)');
    drawChannel(histogram.g, 'rgba(34, 197, 94, 0.48)');
    drawChannel(histogram.b, 'rgba(56, 189, 248, 0.56)');
    ctx.globalCompositeOperation = 'source-over';
  }, [histogram]);

  return (
    <div className="px-3 pt-2.5 pb-2 border-b border-[#2E2E34] shrink-0">
      <div className="flex items-center justify-between mb-1 text-[10px]">
        <span className="text-[#A0A0AA] font-medium">实时 RGB 直方图</span>
        <span className="mono-num text-[#6E6E78]">WebGL2 Linear → sRGB</span>
      </div>
      <div className="relative h-[48px] rounded bg-[#141416] border border-[#2A2A30] overflow-hidden">
        <canvas ref={canvasRef} width={296} height={48} className="w-full h-full block" />
        {histogram?.shadowClipped && (
          <span
            className="absolute top-1 left-1 w-2 h-2 rounded-full bg-[#38BDF8]"
            title="暗部溢出警示 (>2.5%)"
          />
        )}
        {histogram?.highlightClipped && (
          <span
            className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#EF4444]"
            title="高光溢出警示 (>2.5%)"
          />
        )}
      </div>
    </div>
  );
}
