import React, { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/** A heading that opens to show more, for things most people can leave alone. */
export function Fold({
  title,
  detail,
  startOpen = false,
  children,
}: {
  title: string;
  detail?: React.ReactNode;
  startOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  return (
    <div className="border-y border-slate-200 [&+&]:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[60px] w-full items-center justify-between gap-3 py-3 text-left"
      >
        <span className="min-w-0">
          <span className="block text-base font-bold">{title}</span>
          {detail && <span className="block text-sm text-slate-600">{detail}</span>}
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-slate-600 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={id} className="space-y-4 pb-5">
          {children}
        </div>
      )}
    </div>
  );
}
