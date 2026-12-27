import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Keeps the active dashboard tab in the URL hash (e.g. `#/students`) so that
 * refreshing the page, re-opening the installed PWA, or pressing the browser
 * back button returns the user to the page they were on.
 *
 * Only hashes shaped like `#/<tab-id>` are read, so unrelated hashes (such as
 * Supabase auth links like `#access_token=...`) are never touched.
 */
const HASH_PATTERN = /^#\/([a-z0-9-]+)/i;

export function useHashTab(validTabs: readonly string[], fallback = 'overview') {
  const validRef = useRef(validTabs);
  validRef.current = validTabs;

  const read = useCallback(() => {
    const match = window.location.hash.match(HASH_PATTERN);
    return match && validRef.current.includes(match[1]) ? match[1] : fallback;
  }, [fallback]);

  const [tab, setTabState] = useState<string>(read);

  useEffect(() => {
    const sync = () => setTabState(read());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [read]);

  const setTab = useCallback((id: string) => {
    if (!validRef.current.includes(id)) return;
    setTabState(id);
    if (window.location.hash !== `#/${id}`) {
      // Assigning the hash adds a history entry, so Back returns to the previous page.
      window.location.hash = `/${id}`;
    }
  }, []);

  return [tab, setTab] as const;
}
