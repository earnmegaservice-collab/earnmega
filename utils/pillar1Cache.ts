// Lightweight in-memory SWR cache + in-flight promise deduplication for Pillar 1 tabs
// Prevents duplicate API fetches and instant blank flashes when switching Explore / Find / Chats / Status.

interface CacheEntry<T> {
  value: T;
  updatedAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inflightRequests = new Map<string, Promise<any>>();

export const DEFAULT_CACHE_TTL_MS = 45_000;

export function getCached<T>(key: string, maxAgeMs = DEFAULT_CACHE_TTL_MS): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > maxAgeMs) return null;
  return entry.value as T;
}

export function getStaleCached<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  return entry ? (entry.value as T) : null;
}

export function setCached<T>(key: string, value: T): void {
  memoryCache.set(key, { value, updatedAt: Date.now() });
}

export function clearCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
}

export function fetchDeduplicated<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = DEFAULT_CACHE_TTL_MS
): Promise<T> {
  const fresh = getCached<T>(key, ttlMs);
  if (fresh !== null) {
    return Promise.resolve(fresh);
  }

  const existing = inflightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const promise = fetcher()
    .then((result) => {
      setCached(key, result);
      return result;
    })
    .finally(() => {
      inflightRequests.delete(key);
    });

  inflightRequests.set(key, promise);
  return promise;
}
