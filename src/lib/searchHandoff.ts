/** Lets the global search hand a query to the page it navigates to. */
const KEY = 'edubridge:search-handoff';

export interface SearchHandoff {
  tab: string;
  query: string;
  view?: string;
}

export function setSearchHandoff(h: SearchHandoff) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(h));
  } catch {
    /* storage unavailable: navigation still works, just without a prefilled search */
  }
}

/** Reads and clears a pending handoff meant for the given page. */
export function takeSearchHandoff(tab: string): SearchHandoff | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SearchHandoff;
    if (parsed.tab !== tab) return null;
    sessionStorage.removeItem(KEY);
    return parsed;
  } catch {
    return null;
  }
}
