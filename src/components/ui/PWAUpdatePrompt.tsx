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
        <p className="font-bold">The app has an update</p>
        
      </div>
      <button
        type="button"
        onClick={() => void updateSWRef.current?.(true)}
        className="min-h-[44px] shrink-0 rounded-xl bg-white px-4 text-sm font-bold text-slate-900 hover:bg-slate-100"
      >
        Update
      </button>
      <button
        type="button"
        aria-label="Dismiss update notice"
        onClick={() => setNeedRefresh(false)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
