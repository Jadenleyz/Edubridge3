import React, { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  HelpCircle,
  Info,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { BandContext, useIsDesktop } from '../layout/Band';
import { initialsOf } from '../../lib/greeting';
import { btnPlain } from './buttons';
import { cachedPhotoLink, photoLink, studentPhotoPath } from '../../lib/studentPhotos';

export function openHelpArticle(helpId?: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('edubridge:open-help', { detail: { helpId: helpId || null } }));
}

export function PageHeader({
  title,
  subtitle,
  helpId,
  actions,
  barActions,
}: {
  title: string;
  subtitle?: string;
  helpId?: string;
  actions?: React.ReactNode;
  /** Icon buttons for the phone's top bar. When given, `actions` show on computers only. */
  barActions?: React.ReactNode;
}) {
  const slots = useContext(BandContext);
  const desktop = useIsDesktop();
  // A short line fits under the title in the bar; a longer one goes at the top of the page.
  const inBar = !subtitle || desktop || subtitle.length <= 40;
  const heading = (
    <div className="min-w-0">
      <h1 className="truncate text-xl font-bold leading-tight tracking-tight lg:whitespace-normal lg:text-[32px]">{title}</h1>
      {subtitle && inBar && <p className="truncate text-sm text-white/80 lg:mt-0.5 lg:whitespace-normal lg:text-slate-600">{subtitle}</p>}
    </div>
  );
  const help = helpId && (
    <button
      type="button"
      onClick={() => openHelpArticle(helpId)}
      className="-ml-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-brand hover:bg-slate-50"
    >
      <HelpCircle className="h-4 w-4" />
      <span>How this works</span>
    </button>
  );

  if (!slots?.title) {
    return (
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
          {help}
        </div>
        {actions && <div className="flex min-w-0 flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
      </div>
    );
  }

  const longLine = !inBar;
  const inPage = barActions === undefined && !desktop ? actions : null;
  return (
    <>
      {createPortal(heading, slots.title)}
      {actions && desktop && slots.actions && createPortal(actions, slots.actions)}
      {barActions && !desktop && slots.bar && createPortal(barActions, slots.bar)}
      {(longLine || help || inPage) && (
        <div className="mb-5">
          {longLine && <p className="text-sm text-slate-600">{subtitle}</p>}
          {help}
          {inPage && <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2 first:mt-0">{inPage}</div>}
        </div>
      )}
    </>
  );
}

export function StatCard({
  label,
  value,
  meta,
  icon: Icon,
  tone = 'blue',
  onClick,
}: {
  label: string;
  value: string | number;
  meta?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'blue' | 'emerald' | 'amber' | 'red' | 'slate';
  onClick?: () => void;
}) {
  const inner = (
    <>
      <span className="flex items-center gap-2 text-sm font-medium text-slate-600">
        <Icon className="h-5 w-5 shrink-0 text-brand" />
        <span className="min-w-0">{label}</span>
      </span>
      <span
        className={`mt-2 block break-words font-display text-2xl font-bold leading-tight tracking-tight ${
          tone === 'red' ? 'text-red-700' : 'text-slate-900'
        }`}
      >
        {value}
      </span>
      {meta && <span className="mt-1 block text-sm text-slate-600">{meta}</span>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="flex w-full flex-col items-start rounded-2xl bg-slate-100 p-4 text-left transition-colors hover:bg-slate-200"
      >
        {inner}
      </button>
    );
  }

  return <div className="rounded-2xl bg-slate-100 p-4">{inner}</div>;
}

export function StatusText({
  tone,
  label,
}: {
  tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info';
  label: string;
}) {
  const styles: Record<string, { text: string; Icon: React.ComponentType<{ className?: string }> }> = {
    success: { text: 'text-emerald-700', Icon: CheckCircle2 },
    warning: { text: 'text-amber-700', Icon: Clock },
    danger: { text: 'text-red-700', Icon: XCircle },
    neutral: { text: 'text-slate-600', Icon: Info },
    info: { text: 'text-slate-900', Icon: Info },
  };
  const { text, Icon } = styles[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${text}`}>
      <Icon className="h-4 w-4 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

/** Student photos are private, so swap their stored address for a temporary link. */
function useImageSource(src?: string | null): string | null {
  const path = studentPhotoPath(src);
  const [link, setLink] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    let active = true;
    void photoLink(path).then((url) => {
      if (active) setLink({ path, url });
    });
    return () => {
      active = false;
    };
  }, [path]);
  if (!path) return src || null;
  return link?.path === path ? link.url : cachedPhotoLink(path);
}

export function Avatar({
  name,
  src,
  size = 'md',
  tone = 'grey',
}: {
  name: string;
  src?: string | null;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'grey' | 'accent';
}) {
  const imageSrc = useImageSource(src);
  const [imgError, setImgError] = React.useState(false);
  const sizeClass =
    size === 'sm' ? 'h-9 w-9 text-xs' : size === 'lg' ? 'h-16 w-16 text-xl' : 'h-11 w-11 text-sm';

  const initials = initialsOf(name) || 'EB';

  if (imageSrc && !imgError) {
    return (
      <img
        src={imageSrc}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} shrink-0 rounded-full bg-slate-100 object-cover`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full font-bold ${
        tone === 'accent' ? 'bg-accent text-on-accent' : 'bg-slate-100 text-brand'
      }`}
      aria-label={name}
    >
      {initials}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  steps,
  helpId,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  steps?: string[];
  helpId?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl bg-slate-100 px-5 py-9 text-center sm:px-6 sm:py-11">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-brand">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="mt-4 text-lg font-bold text-slate-900">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-600">{description}</p>
      {steps && steps.length > 0 && (
        <ol className="mt-4 w-full max-w-md space-y-2 rounded-xl bg-white p-4 text-left text-sm text-slate-700">
          {steps.map((step, i) => (
            <li key={i} className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-slate-700 ring-1 ring-slate-200">
                {i + 1}
              </span>
              <span className="pt-0.5 leading-relaxed">{step}</span>
            </li>
          ))}
        </ol>
      )}
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
      {helpId && (
        <button
          type="button"
          onClick={() => openHelpArticle(helpId)}
          className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-bold text-brand underline underline-offset-4"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span>Show me how</span>
        </button>
      )}
    </div>
  );
}

export function ErrorState({
  message = 'Check your network and try again.',
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start justify-between gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-900 sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
        <div className="min-w-0">
          <p className="font-semibold">Something went wrong</p>
          <p className="mt-0.5 text-red-800">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="btn-plain btn-small btn-red shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Try again</span>
        </button>
      )}
    </div>
  );
}

export function SkeletonRows({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="overflow-hidden" aria-busy="true" aria-label="Loading">
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="grid gap-3 px-4 py-3.5"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, cIdx) => (
              <div key={cIdx} className="h-4 animate-pulse rounded bg-slate-200/80" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="rounded-2xl bg-slate-100 p-4">
          <div className="h-3 w-20 animate-pulse rounded bg-slate-200/80" />
          <div className="mt-3 h-7 w-16 animate-pulse rounded bg-slate-200/80" />
          <div className="mt-3 h-3 w-28 animate-pulse rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search',
  wide = false,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  wide?: boolean;
}) {
  return (
    <div className={`relative w-full ${wide ? '' : 'sm:max-w-xs'}`}>
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-700" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-h-[50px] w-full rounded-xl border border-slate-200 bg-white pl-12 pr-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
      />
    </div>
  );
}

export interface ResponsiveTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  className?: string;
  headerClassName?: string;
  /** Controls card placement below 768px:
   * - 'primary': bold title line on the collapsed card
   * - 'secondary': subtle line under title on collapsed card
   * - 'meta': right-aligned key figure/status on collapsed card
   * - 'detail': shown inside the tap-to-expand details section (default)
   * - 'actions': rendered at the bottom of the expanded or card row
   */
  mobileRole?: 'primary' | 'secondary' | 'meta' | 'detail' | 'actions' | 'hidden';
  /** Optional custom label shown inside the expanded mobile card detail grid. */
  mobileLabel?: string;
  render: (row: T, index: number) => React.ReactNode;
}

/**
 * Renders a standard data table on screens >= 768px (md:) and compact stacked
 * cards below 768px. Each mobile card surfaces 2–3 key fields with remaining
 * details tucked behind a 44px tap-to-expand toggle so columns never clip.
 */
export function ResponsiveTable<T>({
  rows,
  columns,
  rowKey,
  empty,
  className = '',
  alwaysShowActionsOnMobile = true,
  defaultExpandAll = false,
  onRowClick,
}: {
  rows: T[];
  columns: ResponsiveTableColumn<T>[];
  rowKey: (row: T, index: number) => string;
  empty?: React.ReactNode;
  className?: string;
  alwaysShowActionsOnMobile?: boolean;
  defaultExpandAll?: boolean;
  onRowClick?: (row: T) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (rows.length === 0 && empty) {
    return <>{empty}</>;
  }

  const primaryCol = columns.find((c) => c.mobileRole === 'primary') || columns[0];
  const secondaryCol = columns.find((c) => c.mobileRole === 'secondary');
  const metaCols = columns.filter((c) => c.mobileRole === 'meta');
  const detailCols = columns.filter(
    (c) =>
      c !== primaryCol &&
      c !== secondaryCol &&
      c.mobileRole !== 'meta' &&
      c.mobileRole !== 'actions' &&
      c.mobileRole !== 'hidden'
  );
  const actionCols = columns.filter((c) => c.mobileRole === 'actions');

  return (
    <div className={className}>
      {/* Desktop / Tablet Table (>= 768px) */}
      <div className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b-2 border-brand text-sm font-semibold text-slate-600">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`px-4 py-3 ${
                      col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                    } ${col.headerClassName || ''}`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 border-b border-slate-200">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="px-4 py-10 text-center text-slate-600">
                    No records found.
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr
                    key={rowKey(row, idx)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`${onRowClick ? 'cursor-pointer' : ''} hover:bg-slate-50/70`}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-3 ${
                          col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                        } ${col.className || ''}`}
                      >
                        {col.render(row, idx)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Stacked Cards (< 768px) */}
      <div className="divide-y divide-slate-200 border-b border-slate-200 md:hidden">
        {rows.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-600">
            No records found.
          </div>
        ) : (
          rows.map((row, idx) => {
            const id = rowKey(row, idx);
            const isOpen = defaultExpandAll || expanded.has(id);
            const hasDetails = detailCols.length > 0 || (!alwaysShowActionsOnMobile && actionCols.length > 0);
            if (onRowClick && !hasDetails && actionCols.length === 0) {
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onRowClick(row)}
                  className="flex min-h-[68px] w-full items-center gap-3 py-3 text-left hover:bg-slate-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-bold text-slate-900">{primaryCol.render(row, idx)}</span>
                    {secondaryCol && <span className="block text-sm text-slate-600">{secondaryCol.render(row, idx)}</span>}
                  </span>
                  {metaCols.map((m) => (
                    <span key={m.key} className="shrink-0 text-right text-sm">
                      {m.render(row, idx)}
                    </span>
                  ))}
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
                </button>
              );
            }
            return (
              <div key={id} className="py-1">
                <div className="flex items-start justify-between gap-3 py-2.5">
                  <div
                    className={`min-w-0 flex-1 ${onRowClick ? 'cursor-pointer' : ''}`}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                  >
                    <div className="text-base font-bold text-slate-900">{primaryCol.render(row, idx)}</div>
                    {secondaryCol && (
                      <div className="mt-0.5 text-sm text-slate-600">{secondaryCol.render(row, idx)}</div>
                    )}
                  </div>
                  {metaCols.length > 0 && (
                    <div className="flex shrink-0 flex-col items-end gap-1 text-right text-sm">
                      {metaCols.map((m) => (
                        <div key={m.key}>{m.render(row, idx)}</div>
                      ))}
                    </div>
                  )}
                </div>

                {hasDetails && isOpen && (
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-3 rounded-xl bg-slate-100 px-4 py-3 text-sm">
                    {detailCols.map((col) => (
                      <div key={col.key} className="min-w-0">
                        <dt className="text-xs font-medium text-slate-600">{col.mobileLabel || col.header}</dt>
                        <dd className="mt-0.5 break-words text-slate-900">{col.render(row, idx)}</dd>
                      </div>
                    ))}
                  </dl>
                )}

                {(alwaysShowActionsOnMobile && actionCols.length > 0) || hasDetails ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                    {hasDetails && !defaultExpandAll ? (
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => toggle(id)}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-lg text-sm font-semibold text-brand hover:bg-slate-50"
                      >
                        <span>{isOpen ? 'Hide details' : 'Details'}</span>
                        {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>
                    ) : (
                      <span />
                    )}
                    {actionCols.length > 0 && (alwaysShowActionsOnMobile || isOpen) && (
                      <div className="flex flex-wrap items-center justify-end gap-1.5 py-1">
                        {actionCols.map((col) => (
                          <div key={col.key}>{col.render(row, idx)}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (next: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-1 text-slate-600">
      <span className="text-sm tabular-nums">
        Page {page} of {totalPages}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className={`${btnPlain} btn-small disabled:opacity-40`}
        >
          <ChevronLeft className="h-4 w-4" />
          Previous
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className={`${btnPlain} btn-small disabled:opacity-40`}
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

// Tracks open modals so only the top-most one reacts to Escape / Tab,
// and so page scrolling stays locked until the last modal closes.
const modalStack: string[] = [];
let scrollLocks = 0;

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  size = 'md',
  printable = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  printable?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const dirtyRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();

  // Closing by Escape, backdrop tap or the X asks first if a form has been edited.
  const requestClose = useCallback(() => {
    if (dirtyRef.current && !window.confirm('Discard your unsaved changes?')) return;
    dirtyRef.current = false;
    onCloseRef.current();
  }, []);

  useEffect(() => {
    if (!open) return;
    dirtyRef.current = false;
    const token = `${Date.now()}-${Math.random()}`;
    modalStack.push(token);
    const previouslyFocused = document.activeElement as HTMLElement | null;

    scrollLocks += 1;
    if (scrollLocks === 1) document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== token) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null
      );
      if (items.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const idx = modalStack.indexOf(token);
      if (idx >= 0) modalStack.splice(idx, 1);
      scrollLocks = Math.max(0, scrollLocks - 1);
      if (scrollLocks === 0) document.body.style.overflow = '';
      previouslyFocused?.focus?.();
    };
  }, [open, requestClose]);

  if (!open) return null;

  const widthClass =
    size === 'sm'
      ? 'max-w-md'
      : size === 'lg'
      ? 'max-w-2xl'
      : size === 'xl'
      ? 'max-w-4xl'
      : 'max-w-lg';

  const modalNode = (
    <div
      {...(printable ? { 'data-print-root': '' } : {})}
      className={`${printable ? '' : 'no-print '}fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-print-panel={printable ? '' : undefined}
        onInput={(e) => {
          if ((e.target as HTMLElement).closest('form')) dirtyRef.current = true;
        }}
        className={`flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] shadow-xl outline-none sm:rounded-2xl sm:pb-0 ${widthClass}`}
      >
        <div
          className="no-print mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-300 sm:hidden"
          aria-hidden="true"
        />
        <div className="no-print sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3 sm:rounded-t-2xl sm:py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-xl font-bold leading-tight text-slate-900">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-600">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div data-print-body={printable ? '' : undefined} className="overflow-y-auto px-5 py-5">
          {children}
        </div>
      </div>
    </div>
  );

  if (printable && typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
}) {
  if (!open) return null;

  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <div className="flex items-start gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
            destructive ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'
          }`}
        >
          <AlertTriangle className="h-5 w-5" />
        </div>
        <p className="text-sm leading-relaxed text-slate-600">{message}</p>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className={btnPlain}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={`min-h-[48px] rounded-xl px-4 text-sm font-bold disabled:opacity-60 ${
            destructive ? 'bg-red-700 text-white hover:bg-red-800' : 'bg-accent text-on-accent hover:bg-accent-hover'
          }`}
        >
          {loading ? 'Processing...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function ActionMenuItem({
  onClick,
  disabled = false,
  icon: Icon,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50"
    >
      {Icon && <Icon className="h-4 w-4 shrink-0 text-slate-500" />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

/**
 * Viewport-clamped popover menu rendered in a portal on >= 640px screens,
 * and a bottom sheet on phones (< 640px).
 */
export function ActionMenu({
  label,
  title,
  ariaLabel,
  align = 'right',
  triggerClassName = '',
  panelClassName = '',
  children,
}: {
  label: React.ReactNode;
  title?: string;
  ariaLabel?: string;
  align?: 'left' | 'right';
  triggerClassName?: string;
  panelClassName?: string;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640
  );
  const [coords, setCoords] = useState<{ top: number; left: number; maxHeight: number }>({
    top: 8,
    left: 8,
    maxHeight: 360,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const titleId = useId();

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current || isMobile) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const panel = panelRef.current;
    const margin = 8;
    const gap = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const estWidth = panel?.offsetWidth || 240;
    const estHeight = panel?.offsetHeight || 220;

    let left = align === 'right' ? rect.right - estWidth : rect.left;
    left = Math.max(margin, Math.min(left, vw - estWidth - margin));

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const flipUp = spaceBelow < estHeight && spaceAbove > spaceBelow;

    let top: number;
    let maxHeight: number;
    if (flipUp) {
      maxHeight = Math.max(120, spaceAbove);
      top = Math.max(margin, rect.top - gap - Math.min(estHeight, maxHeight));
    } else {
      maxHeight = Math.max(120, spaceBelow);
      top = Math.min(vh - margin - Math.min(estHeight, maxHeight), rect.bottom + gap);
    }

    setCoords({ top, left, maxHeight });
  }, [align, isMobile]);

  useLayoutEffect(() => {
    if (!open || isMobile) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, isMobile, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        close();
      }
    };
    const onRouteChange = () => close();
    const onScrollOrResize = () => {
      if (!isMobile) updatePosition();
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('hashchange', onRouteChange);
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('hashchange', onRouteChange);
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [close, isMobile, open, updatePosition]);

  useEffect(() => {
    if (!open || !isMobile) return;
    scrollLocks += 1;
    if (scrollLocks === 1) document.body.style.overflow = 'hidden';
    return () => {
      scrollLocks = Math.max(0, scrollLocks - 1);
      if (scrollLocks === 0) document.body.style.overflow = '';
    };
  }, [isMobile, open]);

  const content = typeof children === 'function' ? children(close) : children;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={
          triggerClassName ||
          btnPlain
        }
      >
        {label}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          isMobile ? (
            <div
              className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) close();
              }}
            >
              <div
                ref={panelRef}
                id={menuId}
                role="menu"
                aria-labelledby={title ? titleId : undefined}
                className={`flex max-h-[85dvh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-xl ${panelClassName}`}
              >
                <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-300" aria-hidden="true" />
                {title && (
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <h3 id={titleId} className="text-lg font-bold text-slate-900">
                      {title}
                    </h3>
                    <button
                      type="button"
                      onClick={close}
                      aria-label="Close menu"
                      className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                )}
                <div className="overflow-y-auto p-3 space-y-1">{content}</div>
              </div>
            </div>
          ) : (
            <div
              ref={panelRef}
              id={menuId}
              role="menu"
              style={{
                top: coords.top,
                left: coords.left,
                maxHeight: coords.maxHeight,
                maxWidth: 'calc(100vw - 16px)',
              }}
              className={`no-print fixed z-50 min-w-[220px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl space-y-1 ${panelClassName}`}
            >
              {content}
            </div>
          ),
          document.body
        )}
    </>
  );
}

