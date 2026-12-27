import React, { FC, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  createChart,
  AreaSeries,
  CandlestickSeries,
  HistogramSeries,
  ColorType,
  CrosshairMode,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
  type MouseEventParams,
} from 'lightweight-charts';
import {
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import {
  OhlcvCandle,
  PoolMetrics,
  parseGeckoOhlcv,
  OFFICIAL_AIQX_MINT,
  VERIFIED_POOL_ADDRESS,
} from '../lib/marketData';
import { getFastCache, setFastCache } from '../lib/fastCache';

interface RealCandlestickChartProps {
  poolMetrics: PoolMetrics;
  onRefreshPool?: () => void;
}

type TimeframeOption = '1m' | '5m' | '15m' | '1h' | '4h' | '1D' | '1W';
type ChartMode = 'candle' | 'line';

interface TimeframeConfig {
  tf: string;
  agg: string;
  limit: number;
  defaultBars: number;
  isIntraday?: boolean;
}

const TIMEFRAME_MAP: Record<TimeframeOption, TimeframeConfig> = {
  '1m': { tf: 'minute', agg: '1', limit: 300, defaultBars: 120, isIntraday: true },
  '5m': { tf: 'minute', agg: '5', limit: 300, defaultBars: 120, isIntraday: true },
  '15m': { tf: 'minute', agg: '15', limit: 300, defaultBars: 120, isIntraday: true },
  '1h': { tf: 'hour', agg: '1', limit: 300, defaultBars: 120, isIntraday: true },
  '4h': { tf: 'hour', agg: '4', limit: 300, defaultBars: 120, isIntraday: true },
  '1D': { tf: 'day', agg: '1', limit: 300, defaultBars: 145, isIntraday: false },
  '1W': { tf: 'week', agg: '1', limit: 100, defaultBars: 46, isIntraday: false },
};

const formatUsdPrice = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '$0.000000';
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(6)}`;
};

const formatCompactUsd = (value: number): string => {
  if (!Number.isFinite(value)) return '$0';
  return `$${value.toLocaleString(undefined, { maximumFractionDigits: value >= 100 ? 0 : 2 })}`;
};

const formatShortDate = (timestamp: number, isIntraday: boolean): string => {
  const d = new Date(timestamp * 1000);
  if (!isIntraday) {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' });
  }
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

// Ensure strictly ascending, deduplicated Unix timestamps required by lightweight-charts
const dedupeCandles = (list: OhlcvCandle[]): OhlcvCandle[] => {
  const byTime = new Map<number, OhlcvCandle>();
  for (const c of list) {
    if (Number.isFinite(c.timestamp) && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0) {
      byTime.set(Math.floor(c.timestamp), { ...c, timestamp: Math.floor(c.timestamp) });
    }
  }
  return Array.from(byTime.values()).sort((a, b) => a.timestamp - b.timestamp);
};

export const RealCandlestickChart: FC<RealCandlestickChartProps> = ({
  poolMetrics,
  onRefreshPool,
}) => {
  const [selectedTimeframe, setSelectedTimeframe] = useState<TimeframeOption>('1D');
  const [chartMode, setChartMode] = useState<ChartMode>('candle');

  const poolAddress = poolMetrics.address || VERIFIED_POOL_ADDRESS;
  const tfConfig = TIMEFRAME_MAP[selectedTimeframe];
  const ohlcvCacheKey = `ohlcv:${poolAddress}:${selectedTimeframe}`;

  const [candles, setCandles] = useState<OhlcvCandle[]>(() => {
    const cached = getFastCache<any>(`ohlcv:${poolMetrics.address || VERIFIED_POOL_ADDRESS}:1D`, 120_000);
    if (cached && cached.success && Array.isArray(cached.ohlcv) && cached.ohlcv.length > 0) {
      return dedupeCandles(parseGeckoOhlcv(cached.ohlcv));
    }
    return [];
  });
  const [dataSource, setDataSource] = useState<string>(() => {
    const cached = getFastCache<any>(`ohlcv:${poolMetrics.address || VERIFIED_POOL_ADDRESS}:1D`, 120_000);
    return typeof cached?.source === 'string' ? cached.source : '';
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const cached = getFastCache<any>(`ohlcv:${poolMetrics.address || VERIFIED_POOL_ADDRESS}:1D`, 120_000);
    return !(cached && cached.success && Array.isArray(cached.ohlcv) && cached.ohlcv.length > 0);
  });
  const [ohlcvError, setOhlcvError] = useState<string | null>(null);
  const [hoveredCandle, setHoveredCandle] = useState<OhlcvCandle | null>(null);

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Area'> | ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const candlesMapRef = useRef<Map<number, OhlcvCandle>>(new Map());
  const fetchSeqRef = useRef<number>(0);

  const fetchMarketHistory = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    const cached = getFastCache<any>(ohlcvCacheKey, 120_000);
    const hasCached = Boolean(
      cached && cached.success && Array.isArray(cached.ohlcv) && cached.ohlcv.length > 0
    );

    if (hasCached) {
      setCandles(dedupeCandles(parseGeckoOhlcv(cached.ohlcv)));
      setDataSource(typeof cached.source === 'string' ? cached.source : '');
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    setOhlcvError(null);
    const config = TIMEFRAME_MAP[selectedTimeframe];

    try {
      const res = await fetch(
        `/api/market/ohlcv?pool=${encodeURIComponent(poolAddress)}&token=${encodeURIComponent(OFFICIAL_AIQX_MINT)}&timeframe=${config.tf}&aggregate=${config.agg}&limit=${config.limit}&currency=usd`
      );
      const json = await res.json().catch(() => null);
      if (seq !== fetchSeqRef.current) return;

      if (json && json.success && Array.isArray(json.ohlcv) && json.ohlcv.length > 0) {
        setFastCache(ohlcvCacheKey, json, { persist: false });
        setCandles(dedupeCandles(parseGeckoOhlcv(json.ohlcv)));
        setDataSource(typeof json.source === 'string' ? json.source : '');
        setOhlcvError(null);
      } else if (!hasCached) {
        setCandles([]);
        setDataSource('');
        setOhlcvError(json?.error || 'Real candle history is currently unavailable.');
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      console.warn('Error fetching real market history:', err);
      if (!hasCached) {
        setCandles([]);
        setDataSource('');
        setOhlcvError('Unable to reach live OKX candle feed.');
      }
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [selectedTimeframe, poolAddress, ohlcvCacheKey]);

  useEffect(() => {
    setHoveredCandle(null);
    fetchMarketHistory();
  }, [fetchMarketHistory]);

  useEffect(() => {
    const map = new Map<number, OhlcvCandle>();
    for (const c of candles) map.set(c.timestamp, c);
    candlesMapRef.current = map;
  }, [candles]);

  // Build / update TradingView Lightweight Charts instance
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    if (candles.length === 0) {
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
        mainSeriesRef.current = null;
        volumeSeriesRef.current = null;
      }
      return;
    }

    const rect = container.getBoundingClientRect();
    const initWidth = Math.max(Math.floor(rect.width || container.clientWidth || 0), 300);
    const initHeight = Math.max(Math.floor(rect.height || container.clientHeight || 0), 380);

    if (!chartRef.current) {
      const chart = createChart(container, {
        width: initWidth,
        height: initHeight,
        layout: {
          background: { type: ColorType.Solid, color: '#0B0E11' },
          textColor: '#8B949E',
          fontSize: 11,
          fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: '#161C26' },
          horzLines: { color: '#161C26' },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: {
            color: '#485263',
            width: 1,
            style: 2,
            labelBackgroundColor: '#1E2533',
          },
          horzLine: {
            color: '#485263',
            width: 1,
            style: 2,
            labelBackgroundColor: '#F5A623',
          },
        },
        rightPriceScale: {
          borderColor: '#1E2533',
          scaleMargins: { top: 0.1, bottom: 0.24 },
          minimumWidth: 82,
        },
        timeScale: {
          borderColor: '#1E2533',
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 4,
          barSpacing: 9,
          minBarSpacing: 1.5,
        },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: false,
        },
        handleScale: {
          mouseWheel: true,
          pinch: true,
          axisPressedMouseMove: {
            time: true,
            price: true,
          },
          axisDoubleClickReset: {
            time: true,
            price: true,
          },
        },
      });
      chartRef.current = chart;
    }

    const chart = chartRef.current;

    if (mainSeriesRef.current) {
      try { chart.removeSeries(mainSeriesRef.current); } catch {}
      mainSeriesRef.current = null;
    }
    if (volumeSeriesRef.current) {
      try { chart.removeSeries(volumeSeriesRef.current); } catch {}
      volumeSeriesRef.current = null;
    }

    chart.applyOptions({
      timeScale: {
        timeVisible: Boolean(tfConfig.isIntraday),
        secondsVisible: false,
      },
      localization: {
        priceFormatter: (price: number) =>
          Number.isFinite(price) && price > 0 ? formatUsdPrice(price) : '0',
      },
    });

    chart.priceScale('right').applyOptions({
      autoScale: true,
      scaleMargins: { top: 0.1, bottom: 0.24 },
    });

    if (chartMode === 'candle') {
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#10B981',
        downColor: '#F43F5E',
        borderUpColor: '#10B981',
        borderDownColor: '#F43F5E',
        wickUpColor: '#10B981',
        wickDownColor: '#F43F5E',
        priceFormat: {
          type: 'price',
          precision: 6,
          minMove: 0.000001,
        },
        lastValueVisible: true,
        priceLineVisible: true,
      });
      candleSeries.setData(
        candles.map((c) => ({
          time: c.timestamp as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
      mainSeriesRef.current = candleSeries;
    } else {
      const firstClose = candles[0]?.close ?? 0;
      const lastClose = candles[candles.length - 1]?.close ?? 0;
      const isOverallUp = lastClose >= firstClose;
      const lineColor = isOverallUp ? '#10B981' : '#F43F5E';
      const topFill = isOverallUp ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.26)';
      const bottomFill = isOverallUp ? 'rgba(16, 185, 129, 0.0)' : 'rgba(244, 63, 94, 0.0)';

      const areaSeries = chart.addSeries(AreaSeries, {
        lineColor,
        topColor: topFill,
        bottomColor: bottomFill,
        lineWidth: 2,
        priceFormat: {
          type: 'price',
          precision: 6,
          minMove: 0.000001,
        },
        lastValueVisible: true,
        priceLineVisible: true,
        priceLineColor: lineColor,
      });
      areaSeries.setData(
        candles.map((c) => ({
          time: c.timestamp as UTCTimestamp,
          value: c.close,
        }))
      );
      mainSeriesRef.current = areaSeries;
    }

    const volSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });
    volSeries.setData(
      candles.map((c) => ({
        time: c.timestamp as UTCTimestamp,
        value: c.volume,
        color: c.isUp ? 'rgba(16, 185, 129, 0.35)' : 'rgba(244, 63, 94, 0.35)',
      }))
    );
    volumeSeriesRef.current = volSeries;

    const count = candles.length;
    if (count > tfConfig.defaultBars) {
      chart.timeScale().setVisibleLogicalRange({
        from: count - tfConfig.defaultBars,
        to: count + 4,
      });
    } else {
      chart.timeScale().fitContent();
    }

    chart.resize(initWidth, initHeight);
    const rafId = window.requestAnimationFrame(() => {
      if (!chartRef.current || !chartContainerRef.current) return;
      const r = chartContainerRef.current.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        chartRef.current.resize(Math.floor(r.width), Math.floor(r.height));
        if (candles.length > tfConfig.defaultBars) {
          chartRef.current.timeScale().setVisibleLogicalRange({
            from: candles.length - tfConfig.defaultBars,
            to: candles.length + 4,
          });
        } else {
          chartRef.current.timeScale().fitContent();
        }
      }
    });

    const handleCrosshairMove = (param: MouseEventParams) => {
      const t = param.time;
      if (typeof t !== 'number') {
        setHoveredCandle(null);
        return;
      }
      setHoveredCandle(candlesMapRef.current.get(t) || null);
    };

    chart.subscribeCrosshairMove(handleCrosshairMove);

    return () => {
      window.cancelAnimationFrame(rafId);
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
    };
  }, [candles, chartMode, tfConfig.isIntraday, tfConfig.defaultBars]);

  // Resize observer keeps chart crisp and responsive
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;
    const observer = new ResizeObserver((entries) => {
      const chart = chartRef.current;
      if (!chart) return;
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.resize(Math.floor(width), Math.floor(height));
        }
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
  }, []);

  const latestCandle = candles.length > 0 ? candles[candles.length - 1] : null;
  const activeCandle = hoveredCandle || latestCandle;

  const candleDeltaPct = useMemo(() => {
    if (!activeCandle || !activeCandle.open) return 0;
    return ((activeCandle.close - activeCandle.open) / activeCandle.open) * 100;
  }, [activeCandle]);

  const hasVisibleSeries = candles.length > 0;
  const sourceLabel =
    dataSource === 'okx_dex' ? 'OKX DEX' : dataSource === 'geckoterminal' ? 'GeckoTerminal' : '';

  return (
    <div className="min-w-0 min-h-[464px] lg:min-h-0 lg:h-full rounded-xl bg-[#11161E] border border-[#1E2533] overflow-hidden flex flex-col">
      {/* Toolbar */}
      <div className="min-h-[44px] py-1.5 sm:py-0 sm:h-[48px] shrink-0 px-3 sm:px-3.5 border-b border-[#1E2533] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
          {/* Timeframes */}
          <div className="inline-flex items-center rounded-lg bg-[#0B0E11] p-0.5 border border-[#1E2533]">
            {(['1m', '5m', '15m', '1h', '4h', '1D', '1W'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setSelectedTimeframe(tf)}
                className={`px-1.5 sm:px-2 sm:min-w-[36px] text-center py-1 rounded-md text-[11px] sm:text-xs font-mono font-semibold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                  selectedTimeframe === tf
                    ? 'bg-[#1D2533] text-[#F5A623]'
                    : 'text-[#8B949E] hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Line / Candle Switch */}
          <div className="inline-flex items-center rounded-lg bg-[#0B0E11] p-0.5 border border-[#1E2533] shrink-0">
            <button
              type="button"
              onClick={() => setChartMode('line')}
              className={`px-2 sm:px-2.5 sm:min-w-[60px] text-center py-1 rounded-md text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                chartMode === 'line'
                  ? 'bg-[#1D2533] text-white'
                  : 'text-[#8B949E] hover:text-white'
              }`}
            >
              Line
            </button>
            <button
              type="button"
              onClick={() => setChartMode('candle')}
              className={`px-2 sm:px-2.5 sm:min-w-[60px] text-center py-1 rounded-md text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                chartMode === 'candle'
                  ? 'bg-[#1D2533] text-[#F5A623]'
                  : 'text-[#8B949E] hover:text-white'
              }`}
            >
              Candle
            </button>
          </div>
        </div>
      </div>

      {/* Live OHLCV Readout Strip (wraps cleanly on small screens — zero horizontal scroll) */}
      <div className="shrink-0 px-3 sm:px-4 py-1.5 sm:py-0 sm:h-9 border-b border-[#1E2533]/80 bg-[#0D1117] text-[10px] sm:text-[11px] font-mono tabular-nums text-[#8B949E] flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-2.5 sm:gap-x-3.5 gap-y-0.5 min-w-0">
          {activeCandle ? (
            <>
              {chartMode === 'candle' ? (
                <>
                  <span className="whitespace-nowrap">
                    O <span className="text-[#E6EDF3]">{formatUsdPrice(activeCandle.open)}</span>
                  </span>
                  <span className="whitespace-nowrap">
                    H <span className="text-[#E6EDF3]">{formatUsdPrice(activeCandle.high)}</span>
                  </span>
                  <span className="whitespace-nowrap">
                    L <span className="text-[#E6EDF3]">{formatUsdPrice(activeCandle.low)}</span>
                  </span>
                  <span className="whitespace-nowrap">
                    C{' '}
                    <span className={`font-semibold ${activeCandle.isUp ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {formatUsdPrice(activeCandle.close)}
                    </span>
                  </span>
                </>
              ) : (
                <span className="whitespace-nowrap">
                  Price{' '}
                  <span className={`font-semibold ${activeCandle.isUp ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {formatUsdPrice(activeCandle.close)}
                  </span>
                </span>
              )}
              <span className={`whitespace-nowrap font-semibold ${candleDeltaPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {candleDeltaPct >= 0 ? '+' : ''}{candleDeltaPct.toFixed(2)}%
              </span>
              <span className="whitespace-nowrap">
                Vol <span className="text-[#E6EDF3] font-medium">{formatCompactUsd(activeCandle.volume)}</span>
              </span>
            </>
          ) : (
            <span>{ohlcvError || 'Loading live OKX data…'}</span>
          )}
        </div>

        <div className="hidden md:flex items-center gap-3 shrink-0 whitespace-nowrap text-[#6E7681]">
          {activeCandle && <span>{formatShortDate(activeCandle.timestamp, Boolean(tfConfig.isIntraday))}</span>}
          {sourceLabel && <span className="text-[#8B949E]">{sourceLabel}</span>}
        </div>
      </div>

      {/* Interactive Chart Canvas */}
      <div className="relative w-full bg-[#0B0E11] h-[380px] sm:h-[420px] min-h-[380px] lg:h-auto lg:min-h-0 lg:flex-1 overflow-hidden">
        <div
          ref={chartContainerRef}
          className="absolute inset-0 w-full h-full"
          style={{ visibility: hasVisibleSeries ? 'visible' : 'hidden' }}
        />

        {isLoading && !hasVisibleSeries && (
          <div className="absolute inset-0 flex items-center justify-center text-xs font-mono text-[#6E7681]">
            <RefreshCw className="w-4 h-4 animate-spin mr-2 text-[#F5A623]" />
            Fetching live OKX candles…
          </div>
        )}

        {!isLoading && candles.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center gap-3">
            <AlertCircle className="w-6 h-6 text-[#8B949E]" />
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-medium text-[#E6EDF3]">
                {ohlcvError || 'Real price candles are temporarily unavailable.'}
              </p>
              <p className="text-xs text-[#6E7681]">
                Live pool price remains active above.
              </p>
            </div>
            <button
              type="button"
              onClick={fetchMarketHistory}
              className="px-3.5 py-2 rounded-lg bg-[#171D27] hover:bg-[#1E2533] border border-[#263042] text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
