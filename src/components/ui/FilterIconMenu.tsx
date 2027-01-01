import React, { useEffect, useRef, useState } from 'react';
import { Check, Filter } from 'lucide-react';

export interface FilterOption<T extends string> {
  value: T;
  label: string;
  /** Optional count shown at the right of the option. */
  count?: number;
}

/**
 * A single filter icon that opens a short menu. A dot on the icon shows that a filter
 * other than the default is applied, so the toolbar stays quiet until it matters.
 */
export function FilterIconMenu<T extends string>({
  label,
  value,
  defaultValue,
  options,
  onChange,
}: {
  label: string;
  value: T;
  defaultValue: T;
  options: FilterOption<T>[];
  onChange: (next: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const active = value !== defaultValue;
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={active && current ? `${label}: ${current.label}` : label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`relative flex h-[42px] w-[42px] items-center justify-center rounded-lg border transition ${
          active
            ? 'border-brand/40 bg-slate-100 text-brand'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
        }`}
      >
        <Filter className="h-4 w-4" />
        {active && (
          <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label={label}
          className="absolute right-0 z-40 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          {options.map((o) => {
            const selected = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 text-left text-xs font-semibold hover:bg-slate-50 ${
                  selected ? 'text-brand' : 'text-slate-700'
                }`}
              >
                <span>{o.label}</span>
                <span className="flex items-center gap-2">
                  {typeof o.count === 'number' && <span className="font-medium text-slate-400 tabular-nums">{o.count}</span>}
                  {selected && <Check className="h-4 w-4" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
