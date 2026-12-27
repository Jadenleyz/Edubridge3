import { useEffect, useRef } from 'react';

/** Re-runs a quiet reload after any save, when the app is reopened, and every 45s while visible. */
export function useLiveRefresh(reload: () => unknown) {
  const ref = useRef(reload);
  ref.current = reload;
  useEffect(() => {
    let timer: number | undefined;
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void ref.current(), 400);
    };
    const events = ['edubridge:data-changed', 'focus', 'online'];
    events.forEach((e) => window.addEventListener(e, run));
    document.addEventListener('visibilitychange', run);
    const every = window.setInterval(run, 45000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(every);
      events.forEach((e) => window.removeEventListener(e, run));
      document.removeEventListener('visibilitychange', run);
    };
  }, []);
}
