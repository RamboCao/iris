import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_CURVE,
  evaluateCurveAt,
  type CurveChannelId,
  type CurvePoints,
} from '@iris/color-engine';

interface ToneCurveEditorProps {
  curves: Record<CurveChannelId, CurvePoints>;
  beforeCurves?: Record<CurveChannelId, CurvePoints> | null;
  onChangeCurve: (channel: CurveChannelId, points: CurvePoints) => void;
}

const CHANNEL_COLORS: Record<CurveChannelId, string> = {
  rgb: '#ECECEF',
  r: '#EF4444',
  g: '#22C55E',
  b: '#38BDF8',
};

export function ToneCurveEditor({
  curves,
  beforeCurves,
  onChangeCurve,
}: ToneCurveEditorProps) {
  const [channel, setChannel] = useState<CurveChannelId>('rgb');
  const [dragIdx, setDragIdx] = useState<number>(-1);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const pts = curves[channel];
  const prevPts = beforeCurves?.[channel] ?? null;
  const changedByAI =
    prevPts !== null && prevPts.some((v, i) => Math.abs(v - pts[i]) > 0.005);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const pad = 12;
    const iw = w - pad * 2;
    const ih = h - pad * 2;
    ctx.clearRect(0, 0, w, h);

    // 4x4 grid + diagonal reference
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const gx = pad + (iw * i) / 4;
      const gy = pad + (ih * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, pad);
      ctx.lineTo(gx, h - pad);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pad, gy);
      ctx.lineTo(w - pad, gy);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pad, h - pad);
    ctx.lineTo(w - pad, pad);
    ctx.stroke();
    ctx.setLineDash([]);

    const drawSpline = (arr: CurvePoints, color: string, lw: number, dash: number[]) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.setLineDash(dash);
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const x = i / 64;
        const y = evaluateCurveAt(arr, x);
        const cx = pad + x * iw;
        const cy = h - pad - y * ih;
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };

    if (changedByAI && prevPts) {
      drawSpline(prevPts, 'rgba(245, 158, 11, 0.8)', 1.5, [4, 3]);
    }

    const stroke = changedByAI && channel === 'rgb' ? '#38BDF8' : CHANNEL_COLORS[channel];
    drawSpline(pts, stroke, 2, []);

    pts.forEach((y, i) => {
      const cx = pad + (i / 4) * iw;
      const cy = h - pad - y * ih;
      ctx.beginPath();
      ctx.arc(cx, cy, i === dragIdx ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#141416';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    });
  }, [pts, prevPts, changedByAI, channel, dragIdx]);

  useEffect(() => {
    if (dragIdx === -1) return;
    const onMove = (e: MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const my = ((e.clientY - rect.top) / rect.height) * canvas.height;
      const pad = 12;
      const val = Math.max(0, Math.min(1, 1 - (my - pad) / (canvas.height - pad * 2)));
      const next = [...pts] as CurvePoints;
      next[dragIdx] = Number(val.toFixed(3));
      onChangeCurve(channel, next);
    };
    const onUp = () => setDragIdx(-1);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragIdx, pts, channel, onChangeCurve]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const my = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const pad = 12;
    const iw = canvas.width - pad * 2;
    const ih = canvas.height - pad * 2;
    let best = -1;
    let bestDist = 26;
    pts.forEach((y, i) => {
      const d = Math.hypot(mx - (pad + (i / 4) * iw), my - (canvas.height - pad - y * ih));
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    if (best !== -1) setDragIdx(best);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-[#ECECEF]">四通道色调曲线</span>
        <button
          type="button"
          onClick={() => onChangeCurve(channel, [...DEFAULT_CURVE] as CurvePoints)}
          className="text-[10px] text-[#6E6E78] hover:text-[#ECECEF]"
        >
          重置当前通道
        </button>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          {(['rgb', 'r', 'g', 'b'] as CurveChannelId[]).map((ch) => {
            const labels: Record<CurveChannelId, string> = { rgb: 'RGB', r: '红 R', g: '绿 G', b: '蓝 B' };
            const active = ch === channel;
            return (
              <button
                key={ch}
                type="button"
                onClick={() => setChannel(ch)}
                className={`px-2 py-1 rounded text-[10px] font-medium transition border ${
                  active
                    ? 'bg-[#2E2E34] border-[#52525B] text-[#ECECEF]'
                    : 'bg-[#141416] border-[#2E2E34] text-[#A0A0AA] hover:text-[#ECECEF]'
                }`}
                style={active ? { borderColor: CHANNEL_COLORS[ch], color: CHANNEL_COLORS[ch] } : undefined}
              >
                {labels[ch]}
              </button>
            );
          })}
        </div>
        <div className="flex gap-1 text-[10px]">
          <button
            type="button"
            onClick={() => onChangeCurve('rgb', [0, 0.2, 0.51, 0.81, 1])}
            className="px-2 py-1 rounded bg-[#232327] hover:bg-[#2E2E34] text-[#A0A0AA] hover:text-[#ECECEF]"
          >
            S 曲线
          </button>
          <button
            type="button"
            onClick={() => onChangeCurve('rgb', [0.06, 0.24, 0.5, 0.77, 0.96])}
            className="px-2 py-1 rounded bg-[#232327] hover:bg-[#2E2E34] text-[#A0A0AA] hover:text-[#ECECEF]"
          >
            抬黑
          </button>
        </div>
      </div>

      <div className="relative rounded-lg bg-[#141416] border border-[#2E2E34] overflow-hidden">
        <canvas
          ref={canvasRef}
          width={296}
          height={208}
          onMouseDown={handleMouseDown}
          onDoubleClick={() => onChangeCurve(channel, [...DEFAULT_CURVE] as CurvePoints)}
          className="w-full h-[208px] block cursor-crosshair"
        />
        {changedByAI && (
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#1C1C1F]/90 border border-[#2E2E34] text-[10px] flex items-center gap-2 pointer-events-none">
            <span className="text-[#F59E0B]">- - 改前</span>
            <span className="text-[#38BDF8]">── AI 改后</span>
          </div>
        )}
        <div className="absolute bottom-1.5 right-2 text-[10px] text-[#6E6E78] pointer-events-none">
          拖拽 5 个锚点 · 双击重置
        </div>
      </div>
    </div>
  );
}
