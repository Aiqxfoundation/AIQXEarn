export interface OhlcvCandle {
  timestamp: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isUp: boolean;
}

export interface LiquidityPoint {
  time: number; // Unix seconds
  liquidity: number; // USD TVL
}

export interface PoolMetrics {
  address: string;
  name: string;
  baseTokenPriceUsd: number;
  baseTokenPriceSol: number;
  solPriceUsd: number;
  aiqxPerSol: number;
  fdvUsd: number | null;
  reserveUsd: number;
  priceChange24h: number | null;
  volume24hUsd: number;
  mintAmountSol: number | null;
  mintAmountAiqx: number | null;
  feeRate: number | null;
  burnPercent: number | null;
  totalSupply: number | null;
  source?: string;
  loaded: boolean;
  updatedAt: number;
}

export const VERIFIED_POOL_ADDRESS = 'tgebkH9eawFvAuajburyZUYfDVRgfpfLEkEa6ze3rwu';
export const OFFICIAL_AIQX_MINT = 'AiqxkvBcvugexLRRxFXBYxT5ekcrSb9noosq3VqBTRFD';
export const SOL_MINT = 'So11111111111111111111111111111111111111112';

// Empty loading state — zero fake/hardcoded market numbers are ever displayed
export const EMPTY_POOL_METRICS: PoolMetrics = {
  address: VERIFIED_POOL_ADDRESS,
  name: 'AIQX / SOL',
  baseTokenPriceUsd: 0,
  baseTokenPriceSol: 0,
  solPriceUsd: 0,
  aiqxPerSol: 0,
  fdvUsd: null,
  reserveUsd: 0,
  priceChange24h: null,
  volume24hUsd: 0,
  mintAmountSol: null,
  mintAmountAiqx: null,
  feeRate: null,
  burnPercent: null,
  totalSupply: null,
  loaded: false,
  updatedAt: 0,
};

/**
 * Parses raw GeckoTerminal OHLCV array [[time, o, h, l, c, v], ...]
 */
export function parseGeckoOhlcv(rawList: number[][]): OhlcvCandle[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];

  const sorted = [...rawList].sort((a, b) => a[0] - b[0]);

  return sorted.map((item) => {
    const timestamp = Number(item[0]);
    const open = Number(item[1]);
    const high = Number(item[2]);
    const low = Number(item[3]);
    const close = Number(item[4]);
    const volume = Number(item[5] || 0);
    return {
      timestamp,
      open,
      high,
      low,
      close,
      volume,
      isUp: close >= open,
    };
  });
}

/**
 * Calculates price bounds and volume scale for candlestick rendering
 */
export function calculateChartBounds(
  candles: OhlcvCandle[],
  paddingPct: number = 0.04
): { minPrice: number; maxPrice: number; maxVolume: number; priceRange: number } {
  if (candles.length === 0) {
    return { minPrice: 0, maxPrice: 0, maxVolume: 1, priceRange: 1 };
  }

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  let maxVolume = 0;

  for (const c of candles) {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
    if (c.volume > maxVolume) maxVolume = c.volume;
  }

  if (minPrice === maxPrice) {
    minPrice = minPrice * 0.95;
    maxPrice = maxPrice * 1.05;
  }

  const range = maxPrice - minPrice;
  const padding = range * paddingPct;
  const paddedMin = Math.max(0, minPrice - padding);
  const paddedMax = maxPrice + padding;

  return {
    minPrice: paddedMin,
    maxPrice: paddedMax,
    maxVolume: Math.max(1, maxVolume),
    priceRange: paddedMax - paddedMin || 1,
  };
}

/**
 * Calculates swap output using real Raydium CPMM constant-product reserves (x * y = k) when provided,
 * falling back to spot rate arithmetic only when reserves are omitted (e.g. unit tests).
 */
export function calculateSwapQuote(params: {
  amountIn: number;
  mode: 'buy' | 'sell';
  aiqxPerSol: number;
  slippagePct: number;
  reserveSol?: number | null;
  reserveAiqx?: number | null;
  feeRate?: number | null;
}): {
  amountOut: number;
  minReceived: number;
  feePaid: number;
  estimatedPriceImpactPct: number;
  rateLabel: string;
} {
  const { amountIn, mode, aiqxPerSol, slippagePct, reserveSol, reserveAiqx, feeRate } = params;
  if (amountIn <= 0 || aiqxPerSol <= 0) {
    return {
      amountOut: 0,
      minReceived: 0,
      feePaid: 0,
      estimatedPriceImpactPct: 0,
      rateLabel: aiqxPerSol > 0 ? `1 SOL ≈ ${aiqxPerSol.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX` : '—',
    };
  }

  const hasReserves =
    typeof reserveSol === 'number' &&
    reserveSol > 0 &&
    typeof reserveAiqx === 'number' &&
    reserveAiqx > 0;

  let rawOut = 0;
  let impactPct = 0;
  let feePaid = 0;

  if (hasReserves) {
    const fee = typeof feeRate === 'number' && feeRate >= 0 && feeRate < 1 ? feeRate : 0;
    feePaid = amountIn * fee;
    const amountInAfterFee = amountIn - feePaid;

    const reserveIn = mode === 'buy' ? reserveSol : reserveAiqx;
    const reserveOut = mode === 'buy' ? reserveAiqx : reserveSol;
    const spotPrice = reserveOut / reserveIn;

    // Constant-product CPMM formula: Δy = (y * Δx_net) / (x + Δx_net)
    rawOut = (reserveOut * amountInAfterFee) / (reserveIn + amountInAfterFee);
    const effectivePrice = rawOut / amountInAfterFee;
    impactPct = spotPrice > 0 ? Math.max(0, ((spotPrice - effectivePrice) / spotPrice) * 100) : 0;
  } else {
    rawOut = mode === 'buy' ? amountIn * aiqxPerSol : amountIn / aiqxPerSol;
    const solEquivalent = mode === 'buy' ? amountIn : amountIn / aiqxPerSol;
    impactPct = Math.min(15, Math.max(0.05, (solEquivalent / 25) * 100 * 0.08));
  }

  const minReceived = Math.max(0, rawOut * (1 - slippagePct / 100));

  return {
    amountOut: rawOut,
    minReceived,
    feePaid,
    estimatedPriceImpactPct: Number(impactPct.toFixed(2)),
    rateLabel: `1 SOL ≈ ${aiqxPerSol.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`,
  };
}
