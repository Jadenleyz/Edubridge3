/** One row of choices that scrolls sideways. `onBand` is for use on the school's colour. */
export function Chips<T extends string>({
  label,
  value,
  options,
  onChange,
  onBand = false,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (next: T) => void;
  onBand?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0">
      {options.map((o) => {
        const on = o.id === value;
        const look = onBand
          ? on
            ? 'border-white bg-white text-brand'
            : 'border-white/60 text-white hover:bg-white/10'
          : on
          ? 'border-brand bg-brand text-white'
          : 'border-slate-400 bg-white text-slate-900 hover:bg-slate-50';
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.id)}
            className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-xl border px-4 text-sm font-bold ${look}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
