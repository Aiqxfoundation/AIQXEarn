/**
 * Shared frontend fetch rules to prevent duplicate public RPC / API calls,
 * stale state overwrites, and double-submitted wallet actions.
 */

const inFlightJsonRequests = new Map<string, Promise<any>>();

/**
 * Deduplicates concurrent identical GET requests so rapid clicks, tab switches,
 * or React StrictMode double-effects share a single network round-trip.
 */
export function dedupedFetchJson<T = any>(
  url: string,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const key = `GET:${url}`;
  const existing = inFlightJsonRequests.get(key);
  if (existing && !options?.signal) {
    return existing;
  }

  const run = (async () => {
    const controller = new AbortController();
    const timeoutMs = options?.timeoutMs ?? 12_000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (options?.signal) {
      if (options.signal.aborted) {
        controller.abort();
      } else {
        options.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      const res = await fetch(url, { signal: controller.signal });
      const data = (await res.json().catch(() => null)) as T | null;
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: null };
    } finally {
      clearTimeout(timer);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  })();

  if (!options?.signal) {
    const tracked = run.finally(() => {
      inFlightJsonRequests.delete(key);
    });
    inFlightJsonRequests.set(key, tracked);
    return tracked;
  }

  return run;
}

/**
 * Simple cooldown gate for manual refresh actions so users cannot spam public RPCs.
 */
export function isWithinCooldown(lastRunAt: number, cooldownMs: number): boolean {
  return Date.now() - lastRunAt < cooldownMs;
}
