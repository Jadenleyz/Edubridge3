import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { friendlyWriteError } from '../../lib/subscriptions';

export type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

interface ToastContextValue {
  notify: (type: ToastType, title: string, description?: string, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (type: ToastType, title: string, description?: string, action?: ToastAction) => {
      const safeDescription =
        type === 'error' && description ? friendlyWriteError(description) : description;
      const safeTitle =
        type === 'error' && /row-level security|permission denied|42501/i.test(title)
          ? 'Read-only until renewed'
          : title;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), { id, type, title: safeTitle, description: safeDescription, action }]);
      // Errors stay longer so they can actually be read (and are never missed on slow phones).
      const duration = type === 'error' ? 10000 : action ? 9000 : safeDescription ? 6000 : 4000;
      setTimeout(() => dismiss(id), duration);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      {/* Positioned above the mobile bottom nav and any active sticky action bar (--sticky-bar-offset). */}
      <div
        aria-live="polite"
        className="no-print pointer-events-none fixed inset-x-3 bottom-[calc(78px+var(--sticky-bar-offset,0px)+env(safe-area-inset-bottom))] z-40 flex flex-col gap-2 sm:left-auto sm:right-4 sm:w-full sm:max-w-sm lg:bottom-5"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg"
          >
            {t.type === 'success' && <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />}
            {t.type === 'error' && <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />}
            {t.type === 'info' && <Info className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900">{t.title}</p>
              {t.description && <p className="mt-0.5 text-xs text-slate-600">{t.description}</p>}
              {t.action && (
                <button
                  type="button"
                  onClick={async () => {
                    dismiss(t.id);
                    await t.action?.onClick();
                  }}
                  className="mt-2 inline-flex min-h-[40px] items-center rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="-mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
