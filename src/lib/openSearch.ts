export const OPEN_SEARCH_EVENT = 'edubridge:open-search';

/** Opens the search window from anywhere in the app. */
export function openSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}
