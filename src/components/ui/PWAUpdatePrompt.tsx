import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

/**
 * Registers the service worker in prompt mode and shows a compact banner when a
 * newer version of the portal is ready so users never lose unsaved scores or forms.
 */
export function PWAUpdatePrompt() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    updateSWRef.current = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
    });
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-slate-200 bg-slate-900 px-4 py-3 text-white shadow-xl"
    >
      <RefreshCw className="h-4 w-4 shrink-0 text-accent" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold">Update available</p>
        <p className="text-[11px] text-slate-300">Refresh to load the latest version.</p>
      </div>
      <button
        type="button"
        onClick={() => void updateSWRef.current?.(true)}
        className="min-h-[34px] shrink-0 rounded-lg bg-white px-3 text-xs font-semibold text-slate-900 hover:bg-slate-100"
      >
        Refresh
      </button>
      <button
        type="button"
        aria-label="Dismiss update notice"
        onClick={() => setNeedRefresh(false)}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
