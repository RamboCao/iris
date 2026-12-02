import { useEffect, useMemo, useRef, useState } from 'react';
import type { AIModelInfo } from '@iris/ai-orchestrator';
import { Check, ChevronDown, RefreshCw, Search } from 'lucide-react';

interface ModelSelectorPopoverProps {
  value: string;
  models: AIModelInfo[];
  accent?: 'cyan' | 'violet';
  placeholder?: string;
  disabled?: boolean;
  refreshing?: boolean;
  placement?: 'up' | 'down';
  align?: 'left' | 'right';
  fullWidth?: boolean;
  onChange: (modelId: string) => void;
  onRefresh?: () => void;
}

export function ModelSelectorPopover({
  value,
  models,
  accent = 'cyan',
  placeholder = '选择模型',
  disabled = false,
  refreshing = false,
  placement = 'down',
  align = 'left',
  fullWidth = false,
  onChange,
  onRefresh,
}: ModelSelectorPopoverProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? models.filter(
          (m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q),
        )
      : models;
    const recommended = list.filter((m) => m.recommended);
    const others = list.filter((m) => !m.recommended);
    return { recommended, others, total: list.length };
  }, [models, query]);

  const dotColor = accent === 'violet' ? 'bg-[#C084FC]' : 'bg-[#38BDF8]';
  const activeText = accent === 'violet' ? 'text-[#C084FC]' : 'text-[#38BDF8]';
  const activeBg = accent === 'violet' ? 'bg-[#C084FC]/12' : 'bg-[#38BDF8]/12';
  const focusBorder = open
    ? accent === 'violet'
      ? 'border-[#C084FC]/60'
      : 'border-[#38BDF8]/60'
    : 'border-[#2D303B] hover:border-[#3F4352]';

  const displayLabel = value || placeholder;

  return (
    <div ref={rootRef} className={`relative ${fullWidth ? 'w-full' : 'inline-block min-w-0'}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setOpen((v) => !v);
          setQuery('');
        }}
        title={displayLabel}
        className={`${fullWidth ? 'w-full justify-between px-3 py-2 text-[12px]' : 'max-w-[148px] px-2 py-1 text-[10px]'} rounded-md bg-[#1C1E25] hover:bg-[#232630] border ${focusBorder} text-[#ECECEF] flex items-center gap-1.5 transition disabled:opacity-45 disabled:cursor-not-allowed`}
      >
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
        <span className="mono-num truncate flex-1 text-left">{displayLabel}</span>
        <ChevronDown
          className={`w-3 h-3 text-[#6E6E78] shrink-0 transition-transform ${open ? 'rotate-180 text-[#A0A0AA]' : ''}`}
        />
      </button>

      {open && (
        <div
          className={`absolute z-50 ${placement === 'up' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${fullWidth ? 'w-full' : 'w-[248px]'} rounded-xl bg-[#18191F]/98 border border-[#323542] shadow-[0_14px_40px_rgba(0,0,0,0.72)] backdrop-blur-md overflow-hidden`}
        >
          {/* Search + Refresh Header */}
          <div className="px-2 py-1.5 border-b border-[#252730] flex items-center gap-1.5 bg-[#14151A]">
            <Search className="w-3 h-3 text-[#6E6E78] shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索模型..."
              className="flex-1 min-w-0 bg-transparent text-[11px] text-[#ECECEF] placeholder-[#5A5D6A] outline-none"
            />
            {onRefresh && (
              <button
                type="button"
                disabled={refreshing}
                onClick={(e) => {
                  e.stopPropagation();
                  onRefresh();
                }}
                title="刷新可用模型列表 (/models)"
                className="p-1 rounded text-[#6E6E78] hover:text-[#38BDF8] hover:bg-[#232630] transition disabled:opacity-40"
              >
                <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin text-[#38BDF8]' : ''}`} />
              </button>
            )}
          </div>

          {/* Scrollable Model Options */}
          <div className="max-h-56 overflow-y-auto p-1 space-y-1">
            {filtered.total === 0 ? (
              <div className="px-2.5 py-4 text-center text-[11px] text-[#6E6E78] space-y-1.5">
                <div>{models.length === 0 ? '尚未拉取模型列表' : '无匹配模型'}</div>
                {models.length === 0 && onRefresh && (
                  <button
                    type="button"
                    onClick={() => onRefresh()}
                    className="px-2 py-1 rounded bg-[#232630] hover:bg-[#2D313F] text-[#38BDF8] text-[10px]"
                  >
                    立即拉取 (/models)
                  </button>
                )}
              </div>
            ) : (
              <>
                {filtered.recommended.length > 0 && (
                  <div>
                    <div className="px-2 py-1 text-[9px] uppercase tracking-wider text-[#6E6E78]">
                      推荐模型
                    </div>
                    {filtered.recommended.map((m) => {
                      const selected = m.id === value;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onChange(m.id);
                            setOpen(false);
                          }}
                          className={`w-full px-2 py-1.5 rounded-lg text-left text-[11px] flex items-center justify-between gap-2 transition ${
                            selected
                              ? `${activeBg} ${activeText} font-medium`
                              : 'text-[#D4D4DC] hover:bg-[#23252E] hover:text-[#ECECEF]'
                          }`}
                        >
                          <span className="mono-num truncate">{m.id}</span>
                          {selected && <Check className="w-3 h-3 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {filtered.others.length > 0 && (
                  <div>
                    {filtered.recommended.length > 0 && (
                      <div className="px-2 py-1 text-[9px] uppercase tracking-wider text-[#6E6E78] border-t border-[#23252E] mt-1 pt-1.5">
                        其他可用 ({filtered.others.length})
                      </div>
                    )}
                    {filtered.others.map((m) => {
                      const selected = m.id === value;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onChange(m.id);
                            setOpen(false);
                          }}
                          className={`w-full px-2 py-1.5 rounded-lg text-left text-[11px] flex items-center justify-between gap-2 transition ${
                            selected
                              ? `${activeBg} ${activeText} font-medium`
                              : 'text-[#A0A0AA] hover:bg-[#23252E] hover:text-[#ECECEF]'
                          }`}
                        >
                          <span className="mono-num truncate">{m.id}</span>
                          {selected && <Check className="w-3 h-3 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
