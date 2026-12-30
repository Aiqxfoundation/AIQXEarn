import { LAMPORTS_PER_SOL } from '@solana/web3.js';

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: unknown[];
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: any;
  error?: { code: number; message: string; data?: any };
}

export interface WalletBalancesResult {
  wallet: string;
  solBalance: number;
  aiqxBalance: number;
  cached: boolean;
  updatedAt: number;
}

export const ALLOWED_RPC_METHODS = new Set<string>([
  'getBalance',
  'getTokenAccountBalance',
  'getLatestBlockhash',
  'getAccountInfo',
  'getMultipleAccounts',
  'getSignatureStatuses',
  'getSignaturesForAddress',
  'getTransaction',
  'getParsedTransaction',
  'sendTransaction',
  'simulateTransaction',
  'getFeeForMessage',
  'getMinimumBalanceForRentExemption',
  'getEpochInfo',
  'getSlot',
  'getBlockHeight',
  'getHealth',
  'getRecentPrioritizationFees',
  'getTokenSupply',
]);

// Methods whose responses are safe to cache briefly to absorb spikes and avoid 429s
const CACHE_TTL_MS: Record<string, number> = {
  getBalance: 12_000,
  getTokenAccountBalance: 12_000,
  getTokenAccountsByOwner: 12_000,
  getMultipleAccounts: 10_000,
  getAccountInfo: 10_000,
  getLatestBlockhash: 4_000,
  getTokenSupply: 600_000, // 10 min
  getMinimumBalanceForRentExemption: 600_000, // 10 min
  getEpochInfo: 30_000,
  getSlot: 2_000,
  getBlockHeight: 2_000,
  getRecentPrioritizationFees: 10_000,
  getHealth: 15_000,
};

// Internal server-only RPC methods (not exposed via public POST /api/rpc)
const INTERNAL_RPC_METHODS = new Set<string>(['getTokenAccountsByOwner']);

const NEVER_RETRY_METHODS = new Set<string>(['sendTransaction', 'simulateTransaction']);
const MAX_CACHE_ENTRIES = 500;
const MAX_BATCH_SIZE = 10;
const UPSTREAM_TIMEOUT_MS = 10_000;

// Rate limiter: 60 RPC method calls per 10 seconds per IP
const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX_REQUESTS = 60;

const rpcCache = new Map<string, { response: JsonRpcResponse; expiresAt: number }>();
const inFlightRequests = new Map<string, Promise<JsonRpcResponse>>();
const endpointCooldownUntil = new Map<string, number>();
const rateLimitBuckets = new Map<string, { count: number; windowStart: number }>();
const balanceCache = new Map<string, { data: WalletBalancesResult; expiresAt: number }>();
const balanceInFlight = new Map<string, Promise<WalletBalancesResult>>();

function getConfiguredEndpoints(): string[] {
  const primary =
    process.env.RPC_URL ||
    process.env.NEXT_PUBLIC_RPC_URL ||
    'https://api.mainnet-beta.solana.com';
  const fallbacks = (process.env.RPC_FALLBACK_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('http://') || s.startsWith('https://'));

  const unique: string[] = [];
  for (const url of [primary, ...fallbacks]) {
    if (url && !unique.includes(url)) unique.push(url);
  }
  return unique;
}

export function getPrimaryRpcUrl(): string {
  return getConfiguredEndpoints()[0];
}

export function getSolanaNetwork(): 'mainnet-beta' | 'devnet' {
  const primary = getPrimaryRpcUrl().toLowerCase();
  if (primary.includes('devnet')) return 'devnet';
  return 'mainnet-beta';
}

export function checkRpcRateLimit(ipKey: string, cost = 1): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(ipKey);

  // Opportunistic cleanup to keep memory bounded
  if (rateLimitBuckets.size > 1000) {
    for (const [k, v] of rateLimitBuckets.entries()) {
      if (now - v.windowStart > RATE_LIMIT_WINDOW_MS * 2) {
        rateLimitBuckets.delete(k);
      }
    }
  }

  if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    rateLimitBuckets.set(ipKey, { count: cost, windowStart: now });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (bucket.count + cost > RATE_LIMIT_MAX_REQUESTS) {
    const remainingMs = Math.max(1000, RATE_LIMIT_WINDOW_MS - (now - bucket.windowStart));
    return { allowed: false, retryAfterSec: Math.ceil(remainingMs / 1000) };
  }

  bucket.count += cost;
  return { allowed: true, retryAfterSec: 0 };
}

function makeCacheKey(method: string, params: unknown[]): string {
  try {
    return `${method}:${JSON.stringify(params)}`;
  } catch {
    return `${method}:${String(Date.now())}`;
  }
}

function setBoundedCache(key: string, response: JsonRpcResponse, ttlMs: number) {
  if (rpcCache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, entry] of rpcCache.entries()) {
      if (entry.expiresAt <= now) rpcCache.delete(k);
    }
    if (rpcCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = rpcCache.keys().next().value;
      if (oldestKey) rpcCache.delete(oldestKey);
    }
  }
  rpcCache.set(key, { response, expiresAt: Date.now() + ttlMs });
}

function parseRetryAfterMs(headerValue: string | null, attempt: number): number {
  if (headerValue) {
    const seconds = Number(headerValue);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(30_000, Math.round(seconds * 1000));
    }
  }
  const base = Math.min(12_000, 800 * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 400);
  return base + jitter;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchUpstreamRpc(
  endpoint: string,
  payload: JsonRpcRequest
): Promise<{ status: number; retryAfter: string | null; json: JsonRpcResponse | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: payload.id ?? 1,
        method: payload.method,
        params: Array.isArray(payload.params) ? payload.params : [],
      }),
      signal: controller.signal,
    });

    const retryAfter = res.headers.get('retry-after');
    if (!res.ok) {
      return { status: res.status, retryAfter, json: null };
    }
    const json = (await res.json()) as JsonRpcResponse;
    return { status: res.status, retryAfter, json };
  } finally {
    clearTimeout(timer);
  }
}

export async function callRpcMethod(
  method: string,
  params: unknown[] = [],
  id: string | number | null = 1,
  options?: { allowInternal?: boolean }
): Promise<JsonRpcResponse> {
  const isAllowed =
    ALLOWED_RPC_METHODS.has(method) ||
    Boolean(options?.allowInternal && INTERNAL_RPC_METHODS.has(method));
  if (!isAllowed) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `RPC method "${method}" is not allowed on this proxy.` },
    };
  }

  const normalizedParams = Array.isArray(params) ? params : [];
  const ttlMs = CACHE_TTL_MS[method] || 0;
  const cacheKey = makeCacheKey(method, normalizedParams);

  // 1. Serve fresh cache when applicable
  if (ttlMs > 0) {
    const cached = rpcCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.response, id };
    }
  }

  // 2. Single-flight deduplication for identical in-flight read requests
  const canDeduplicate = ttlMs > 0 || method === 'getSignatureStatuses';
  if (canDeduplicate) {
    const pending = inFlightRequests.get(cacheKey);
    if (pending) {
      const shared = await pending;
      return { ...shared, id };
    }
  }

  const execute = async (): Promise<JsonRpcResponse> => {
    const endpoints = getConfiguredEndpoints();
    const maxAttempts = NEVER_RETRY_METHODS.has(method) ? 1 : 3;
    let lastError = 'Solana RPC upstream unavailable.';
    let sawRateLimit = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const now = Date.now();
      const readyEndpoints = endpoints.filter((ep) => (endpointCooldownUntil.get(ep) || 0) <= now);
      const candidates = readyEndpoints.length > 0 ? readyEndpoints : endpoints;

      // Wait briefly if every endpoint is currently in a 429 cooldown window
      if (readyEndpoints.length === 0 && attempt > 0) {
        const soonest = Math.min(...endpoints.map((ep) => endpointCooldownUntil.get(ep) || now));
        const waitMs = Math.min(4_000, Math.max(250, soonest - now));
        await sleep(waitMs);
      }

      for (const endpoint of candidates) {
        try {
          const { status, retryAfter, json } = await fetchUpstreamRpc(endpoint, {
            method,
            params: normalizedParams,
            id,
          });

          if (status === 429) {
            sawRateLimit = true;
            const cooldownMs = parseRetryAfterMs(retryAfter, attempt);
            endpointCooldownUntil.set(endpoint, Date.now() + cooldownMs);
            lastError = 'Solana public RPC rate limit reached (429). Please retry shortly.';
            continue;
          }

          if (status >= 500 || !json) {
            lastError = `Solana RPC upstream returned HTTP ${status}.`;
            continue;
          }

          // Cache successful responses only (never cache transient errors)
          if (ttlMs > 0 && !json.error) {
            setBoundedCache(cacheKey, json, ttlMs);
          }

          return json;
        } catch (err: any) {
          lastError =
            err?.name === 'AbortError'
              ? 'Solana RPC request timed out.'
              : err?.message || 'Unable to reach Solana RPC.';
        }
      }

      if (attempt < maxAttempts - 1) {
        const backoffMs = parseRetryAfterMs(null, attempt);
        await sleep(backoffMs);
      }
    }

    // If upstream is rate-limited/down, serve stale read cache only when explicitly cached before
    if (ttlMs > 0) {
      const stale = rpcCache.get(cacheKey);
      if (stale && !stale.response.error) {
        return { ...stale.response, id };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: sawRateLimit ? -32005 : -32603,
        message: lastError,
      },
    };
  };

  if (canDeduplicate) {
    const promise = execute().finally(() => {
      inFlightRequests.delete(cacheKey);
    });
    inFlightRequests.set(cacheKey, promise);
    const result = await promise;
    return { ...result, id };
  }

  return execute();
}

export async function handleRpcProxyPayload(
  body: unknown
): Promise<{ status: number; payload: JsonRpcResponse | JsonRpcResponse[] }> {
  if (Array.isArray(body)) {
    if (body.length === 0) {
      return {
        status: 400,
        payload: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Empty RPC batch.' } },
      };
    }
    if (body.length > MAX_BATCH_SIZE) {
      return {
        status: 400,
        payload: {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: `RPC batch exceeds max size (${MAX_BATCH_SIZE}).` },
        },
      };
    }

    const responses = await Promise.all(
      body.map((item) => {
        if (!item || typeof item !== 'object' || typeof (item as any).method !== 'string') {
          return Promise.resolve<JsonRpcResponse>({
            jsonrpc: '2.0',
            id: (item as any)?.id ?? null,
            error: { code: -32600, message: 'Invalid JSON-RPC request item.' },
          });
        }
        return callRpcMethod((item as any).method, (item as any).params, (item as any).id ?? null);
      })
    );
    return { status: 200, payload: responses };
  }

  if (!body || typeof body !== 'object' || typeof (body as any).method !== 'string') {
    return {
      status: 400,
      payload: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC request.' } },
    };
  }

  const req = body as JsonRpcRequest;
  if (!ALLOWED_RPC_METHODS.has(req.method)) {
    return {
      status: 403,
      payload: {
        jsonrpc: '2.0',
        id: req.id ?? null,
        error: { code: -32601, message: `RPC method "${req.method}" is not allowed on this proxy.` },
      },
    };
  }

  const response = await callRpcMethod(req.method, req.params, req.id ?? 1);
  return { status: 200, payload: response };
}

/**
 * Fetches SOL and AIQX balances for a wallet through the unified cache & single-flight proxy.
 */
export async function fetchWalletBalances(
  walletAddress: string,
  tokenMintAddress: string
): Promise<WalletBalancesResult> {
  const cacheKey = `${walletAddress}:${tokenMintAddress}`;
  const now = Date.now();
  const cached = balanceCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { ...cached.data, cached: true };
  }

  const pending = balanceInFlight.get(cacheKey);
  if (pending) {
    return pending;
  }

  const task = (async (): Promise<WalletBalancesResult> => {
    const [solRes, tokenRes] = await Promise.all([
      callRpcMethod('getBalance', [walletAddress, { commitment: 'confirmed' }], 1),
      callRpcMethod(
        'getTokenAccountsByOwner',
        [walletAddress, { mint: tokenMintAddress }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
        2,
        { allowInternal: true }
      ),
    ]);

    if (solRes.error) {
      if (cached) {
        return { ...cached.data, cached: true };
      }
      throw new Error(solRes.error.message || 'Failed to fetch SOL balance.');
    }

    const lamports = Number(solRes.result?.value ?? 0);
    const solBalance = Number.isFinite(lamports) ? lamports / LAMPORTS_PER_SOL : 0;

    let aiqxBalance = 0;
    if (!tokenRes.error && Array.isArray(tokenRes.result?.value)) {
      for (const acct of tokenRes.result.value) {
        const uiAmount = Number(acct?.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0);
        if (Number.isFinite(uiAmount)) aiqxBalance += uiAmount;
      }
    } else if (tokenRes.error && cached) {
      aiqxBalance = cached.data.aiqxBalance;
    }

    const result: WalletBalancesResult = {
      wallet: walletAddress,
      solBalance,
      aiqxBalance,
      cached: false,
      updatedAt: Date.now(),
    };

    if (balanceCache.size >= 300) {
      const oldestKey = balanceCache.keys().next().value;
      if (oldestKey) balanceCache.delete(oldestKey);
    }
    balanceCache.set(cacheKey, { data: result, expiresAt: Date.now() + 12_000 });
    return result;
  })().finally(() => {
    balanceInFlight.delete(cacheKey);
  });

  balanceInFlight.set(cacheKey, task);
  return task;
}

export function invalidateWalletBalanceCache(walletAddress: string, tokenMintAddress?: string) {
  for (const key of balanceCache.keys()) {
    if (key.startsWith(`${walletAddress}:`) && (!tokenMintAddress || key === `${walletAddress}:${tokenMintAddress}`)) {
      balanceCache.delete(key);
    }
  }
}
