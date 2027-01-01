import type { LucideIcon } from 'lucide-react';
import { ChevronRight } from 'lucide-react';
import React from 'react';

/** One line of a list: a picture or icon, what it is, and where it stands. Put inside `<List>`. */
export function ListRow({
  icon: Icon,
  lead,
  highlight = false,
  title,
  detail,
  side,
  sideTone = 'neutral',
  onClick,
}: {
  icon?: LucideIcon;
  /** Shown in place of an icon, such as a student's picture. */
  lead?: React.ReactNode;
  highlight?: boolean;
  title: React.ReactNode;
  detail?: React.ReactNode;
  side?: React.ReactNode;
  sideTone?: 'neutral' | 'good' | 'warn' | 'bad';
  onClick?: () => void;
}) {
  const tone = { neutral: 'text-slate-600', good: 'text-emerald-700', warn: 'text-amber-700', bad: 'text-red-700' }[sideTone];
  const body = (
    <>
      {lead}
      {Icon && (
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
            highlight ? 'bg-accent text-on-accent' : 'bg-slate-100 text-brand'
          }`}
        >
          <Icon className="h-5 w-5" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold [overflow-wrap:anywhere]">{title}</span>
        {detail && <span className="block text-sm text-slate-600 [overflow-wrap:anywhere]">{detail}</span>}
      </span>
      {side && <span className={`max-w-[45%] shrink-0 text-right text-sm font-bold ${tone}`}>{side}</span>}
      {onClick && <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />}
    </>
  );
  const look = 'flex min-h-[68px] w-full items-center gap-3.5 py-3 text-left';
  return (
    <li>
      {onClick ? (
        <button type="button" onClick={onClick} className={`${look} hover:bg-slate-50`}>
          {body}
        </button>
      ) : (
        <div className={look}>{body}</div>
      )}
    </li>
  );
}

/** Lines with thin dividers. `columns` sets them two across on computers. */
export function List({ children, columns = false }: { children: React.ReactNode; columns?: boolean }) {
  return (
    <ul
      className={`divide-y divide-slate-200 ${
        columns ? 'lg:grid lg:grid-cols-2 lg:gap-x-12 lg:divide-y-0 lg:[&>li]:border-b lg:[&>li]:border-slate-200' : ''
      }`}
    >
      {children}
    </ul>
  );
}
