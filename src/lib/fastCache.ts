/**
 * Lightweight in-memory + safe sessionStorage stale-while-revalidate cache.
 * Keeps page switches instantaneous with zero loading flashes while always
 * refreshing real data from the server in the background.
 */

interface CacheEntry<T = any> {
  data: T;
  ts: number;
}

const MEMORY_CACHE = new Map<string, CacheEntry>();
const MAX_MEMORY_ENTRIES = 120;
const STORAGE_PREFIX = 'aiqx_fast_v2:';

export function getFastCache<T = any>(key: string, maxAgeMs?: number): T | null {
  const now = Date.now();
  const mem = MEMORY_CACHE.get(key);
  if (mem) {
    if (maxAgeMs === undefined || now - mem.ts <= maxAgeMs) {
      return mem.data as T;
    }
  }

  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEntry<T>;
        if (parsed && typeof parsed.ts === 'number' && parsed.data !== undefined) {
          MEMORY_CACHE.set(key, parsed);
          if (maxAgeMs === undefined || now - parsed.ts <= maxAgeMs) {
            return parsed.data;
          }
        }
      }
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }

  return null;
}

export function setFastCache<T = any>(
  key: string,
  data: T,
  options?: { persist?: boolean }
): void {
  const entry: CacheEntry<T> = { data, ts: Date.now() };
  if (MEMORY_CACHE.size >= MAX_MEMORY_ENTRIES) {
    const oldest = MEMORY_CACHE.keys().next().value;
    if (oldest) MEMORY_CACHE.delete(oldest);
  }
  MEMORY_CACHE.set(key, entry);

  if (options?.persist) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
}

export function clearFastCacheByPrefix(prefix: string): void {
  for (const key of Array.from(MEMORY_CACHE.keys())) {
    if (key.startsWith(prefix)) {
      MEMORY_CACHE.delete(key);
    }
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const fullPrefix = STORAGE_PREFIX + prefix;
      const toRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(fullPrefix)) toRemove.push(k);
      }
      for (const k of toRemove) window.sessionStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

export function prefetchJson(url: string, cacheKey: string, persist = false): void {
  if (getFastCache(cacheKey, 60_000) !== null) return;
  fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .then((json) => {
      if (json && json.success !== false) {
        setFastCache(cacheKey, json, { persist });
      }
    })
    .catch(() => {
      // Silent background prefetch failure — never surface errors
    });
}
