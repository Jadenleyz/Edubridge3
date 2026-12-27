/**
 * Scoped stale-while-revalidate client cache keyed by school + resource key.
 * Enables instant tab switching across dashboards while refreshing silently in the background.
 */
interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

const memoryStore = new Map<string, CacheEntry<unknown>>();
const DEFAULT_TTL_MS = 90_000;

export function cacheKey(schoolId: string | undefined | null, resource: string): string {
  return `${schoolId || 'anon'}:${resource}`;
}

export function getCached<T>(key: string, maxAgeMs = DEFAULT_TTL_MS): { hit: boolean; stale: boolean; data?: T } {
  const entry = memoryStore.get(key) as CacheEntry<T> | undefined;
  if (!entry) return { hit: false, stale: true };
  const age = Date.now() - entry.updatedAt;
  return {
    hit: true,
    stale: age > maxAgeMs,
    data: entry.data,
  };
}

export function setCached<T>(key: string, data: T): void {
  memoryStore.set(key, { data, updatedAt: Date.now() });
}

export function invalidateCachePrefix(prefix: string): void {
  for (const k of memoryStore.keys()) {
    if (k.startsWith(prefix)) {
      memoryStore.delete(k);
    }
  }
}

export function clearAllCache(): void {
  memoryStore.clear();
}
