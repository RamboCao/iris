interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  beforeValue?: number;
  trackClassName?: string;
  formatValue?: (val: number) => string;
  onChange: (val: number) => void;
  onRevertSingle?: () => void;
}

export function SliderControl({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue = 0,
  beforeValue,
  trackClassName = '',
  formatValue = (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`,
  onChange,
  onRevertSingle,
}: SliderControlProps) {
  const changedByAI =
    beforeValue !== undefined && Math.abs(beforeValue - value) > (step >= 1 ? 0.5 : 0.005);
  const ghostPct =
    changedByAI && beforeValue !== undefined
      ? Math.max(2, Math.min(98, ((beforeValue - min) / (max - min)) * 100))
      : null;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] gap-2">
        <span
          className="text-[#A0A0AA] cursor-pointer hover:text-[#ECECEF] truncate"
          title="双击重置为默认值"
          onDoubleClick={() => onChange(defaultValue)}
        >
          {label}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {changedByAI && beforeValue !== undefined && (
            <span className="mono-num text-[10px] text-[#F59E0B] flex items-center gap-0.5">
              <span>{formatValue(beforeValue)}→</span>
              {onRevertSingle && (
                <button
                  type="button"
                  onClick={onRevertSingle}
                  title="还原此单项至 AI 改动前"
                  className="text-[#A0A0AA] hover:text-white px-0.5 rounded hover:bg-[#2E2E34]"
                >
                  ↺
                </button>
              )}
            </span>
          )}
          <span className="mono-num text-[#ECECEF]">{formatValue(value)}</span>
        </div>
      </div>
      <div className="relative flex items-center">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          onDoubleClick={() => onChange(defaultValue)}
          className={`iris-slider ${trackClassName}`}
        />
        {ghostPct !== null && (
          <div
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[2px] h-2.5 rounded-full bg-[#F59E0B] shadow"
            style={{ left: `${ghostPct}%` }}
            title="AI 改动前原位置"
          />
        )}
      </div>
    </div>
  );
}
