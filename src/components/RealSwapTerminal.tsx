import React, { FC, useState, useMemo } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import {
  ArrowDownUp,
  ExternalLink,
  SlidersHorizontal,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { SolanaLogo } from './SolanaLogo';
import {
  PoolMetrics,
  calculateSwapQuote,
  OFFICIAL_AIQX_MINT,
} from '../lib/marketData';
import { useToast } from './AppToastProvider';

interface RealSwapTerminalProps {
  poolMetrics: PoolMetrics;
  solBalance: number;
  aiqxBalance: number;
  onRefreshBalances?: () => void;
}

export const RealSwapTerminal: FC<RealSwapTerminalProps> = ({
  poolMetrics,
  solBalance,
  aiqxBalance,
  onRefreshBalances,
}) => {
  const { connected } = useWallet();
  const { setVisible } = useWalletModal();
  const { showError, showWarning } = useToast();

  const [mode, setMode] = useState<'buy' | 'sell'>('buy');
  const [inputAmount, setInputAmount] = useState<string>('0.5');
  const [slippage, setSlippage] = useState<number>(1.0);
  const [customSlippage, setCustomSlippage] = useState<string>('');
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [invertRate, setInvertRate] = useState<boolean>(false);
  const [isRouting, setIsRouting] = useState<boolean>(false);
  const [swapError, setSwapError] = useState<string | null>(null);

  const parsedInput = parseFloat(inputAmount) || 0;
  const hasRealRate = poolMetrics.loaded && poolMetrics.aiqxPerSol > 0;
  const aiqxPerSol = hasRealRate ? poolMetrics.aiqxPerSol : 0;
  const solPerAiqx = hasRealRate ? 1 / aiqxPerSol : 0;

  const quote = useMemo(() => {
    return calculateSwapQuote({
      amountIn: parsedInput,
      mode,
      aiqxPerSol,
      slippagePct: slippage,
      reserveSol: poolMetrics.mintAmountSol,
      reserveAiqx: poolMetrics.mintAmountAiqx,
      feeRate: poolMetrics.feeRate,
    });
  }, [parsedInput, mode, aiqxPerSol, slippage, poolMetrics.mintAmountSol, poolMetrics.mintAmountAiqx, poolMetrics.feeRate]);

  const inputUsdValue = useMemo(() => {
    if (!poolMetrics.loaded || parsedInput <= 0) return 0;
    return mode === 'buy'
      ? parsedInput * poolMetrics.solPriceUsd
      : parsedInput * poolMetrics.baseTokenPriceUsd;
  }, [poolMetrics.loaded, parsedInput, mode, poolMetrics.solPriceUsd, poolMetrics.baseTokenPriceUsd]);

  const outputUsdValue = useMemo(() => {
    if (!poolMetrics.loaded || quote.amountOut <= 0) return 0;
    return mode === 'buy'
      ? quote.amountOut * poolMetrics.baseTokenPriceUsd
      : quote.amountOut * poolMetrics.solPriceUsd;
  }, [poolMetrics.loaded, quote.amountOut, mode, poolMetrics.baseTokenPriceUsd, poolMetrics.solPriceUsd]);

  const handleAmountChange = (raw: string) => {
    setSwapError(null);
    if (raw === '' || /^\d*\.?\d*$/.test(raw)) {
      setInputAmount(raw);
    }
  };

  const handlePercent = (pct: number) => {
    setSwapError(null);
    if (mode === 'buy') {
      const maxAvailable = Math.max(0, solBalance - 0.008);
      const target = (maxAvailable * pct) / 100;
      setInputAmount(target > 0 ? target.toFixed(4) : '0');
    } else {
      const target = (aiqxBalance * pct) / 100;
      setInputAmount(target > 0 ? target.toFixed(2) : '0');
    }
  };

  const handleSwitchMode = () => {
    setSwapError(null);
    setMode((prev) => (prev === 'buy' ? 'sell' : 'buy'));
    if (quote.amountOut > 0) {
      setInputAmount(
        mode === 'buy'
          ? Math.floor(quote.amountOut).toString()
          : quote.amountOut.toFixed(4)
      );
    }
  };

  const handleCustomSlippage = (raw: string) => {
    setCustomSlippage(raw);
    const num = parseFloat(raw);
    if (Number.isFinite(num) && num >= 0.1 && num <= 50) {
      setSlippage(num);
    }
  };


  const raydiumUrl = useMemo(() => {
    return mode === 'buy'
      ? `https://raydium.io/swap/?inputMint=sol&outputMint=${OFFICIAL_AIQX_MINT}`
      : `https://raydium.io/swap/?inputMint=${OFFICIAL_AIQX_MINT}&outputMint=sol`;
  }, [mode]);

  const handleExecuteSwap = () => {
    setSwapError(null);
    if (!connected) {
      setVisible(true);
      return;
    }

    if (!hasRealRate) {
      setSwapError('Waiting for live Raydium pool rate.');
      showWarning('Waiting for live pool rate. Please try again in a moment.', {
        title: 'Rate Unavailable',
      });
      return;
    }

    if (parsedInput <= 0) {
      setSwapError('Enter an amount to swap.');
      showWarning('Enter a valid amount greater than zero.', { title: 'Invalid Amount' });
      return;
    }

    if (mode === 'buy' && parsedInput > solBalance) {
      const msg = `Insufficient SOL balance (${solBalance.toFixed(4)} SOL available).`;
      setSwapError(msg);
      showError(msg, { title: 'Insufficient Balance' });
      return;
    }

    if (mode === 'sell' && parsedInput > aiqxBalance) {
      const msg = `Insufficient AIQX balance (${aiqxBalance.toFixed(2)} AIQX available).`;
      setSwapError(msg);
      showError(msg, { title: 'Insufficient Balance' });
      return;
    }

    setIsRouting(true);
    setTimeout(() => {
      setIsRouting(false);
      try {
        const opened = window.open(raydiumUrl, '_blank', 'noopener,noreferrer');
        if (!opened) {
          showWarning('Popup was blocked by your browser. Allow popups to continue to the swap.', {
            title: 'Redirect Blocked',
          });
        }
      } catch (e) {
        console.warn('Could not open swap link:', e);
        showError(e, {
          title: 'Redirect Failed',
          fallback: 'Could not open the external swap page.',
        });
      }
    }, 300);
  };

  const impactLabel =
    quote.estimatedPriceImpactPct >= 5
      ? 'High'
      : quote.estimatedPriceImpactPct >= 2
      ? 'Moderate'
      : 'Low';

  const impactColor =
    quote.estimatedPriceImpactPct >= 5
      ? 'text-rose-400'
      : quote.estimatedPriceImpactPct >= 2
      ? 'text-amber-400'
      : 'text-emerald-400';

  const displayedRate = !hasRealRate
    ? '—'
    : invertRate
    ? `1 AIQX ≈ ${solPerAiqx.toFixed(8)} SOL`
    : `1 SOL ≈ ${aiqxPerSol.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`;

  const payBalanceText =
    mode === 'buy' ? `${solBalance.toFixed(4)} SOL` : `${aiqxBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`;
  const receiveBalanceText =
    mode === 'buy' ? `${aiqxBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX` : `${solBalance.toFixed(4)} SOL`;

  const feePercentLabel =
    poolMetrics.feeRate !== null ? `${(poolMetrics.feeRate * 100).toFixed(2)}%` : null;

  return (
    <div className="relative h-full min-h-[500px] lg:min-h-0 rounded-xl bg-[#11161E] border border-[#1E2533] p-5 flex flex-col justify-between gap-4">
      <div className="space-y-4">
        {/* Header: Segmented Buy/Sell & Utilities */}
        <div className="relative flex items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-[#0B0E11] p-0.5 border border-[#1E2533]">
            <button
              type="button"
              onClick={() => {
                setSwapError(null);
                setMode('buy');
              }}
              className={`w-[68px] text-center py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'buy'
                  ? 'bg-[#1D2533] text-emerald-400'
                  : 'text-[#8B949E] hover:text-white'
              }`}
            >
              Buy
            </button>
            <button
              type="button"
              onClick={() => {
                setSwapError(null);
                setMode('sell');
              }}
              className={`w-[68px] text-center py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'sell'
                  ? 'bg-[#1D2533] text-rose-400'
                  : 'text-[#8B949E] hover:text-white'
              }`}
            >
              Sell
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              title="Slippage settings"
              aria-label="Slippage settings"
              className={`p-2 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                showSettings
                  ? 'bg-[#1D2533] text-[#F5A623] border-[#F5A623]/40'
                  : 'bg-[#0B0E11] text-[#8B949E] border-[#1E2533] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
            {onRefreshBalances && (
              <button
                type="button"
                onClick={onRefreshBalances}
                title="Refresh balances"
                aria-label="Refresh balances"
                className="p-2 rounded-lg bg-[#0B0E11] text-[#8B949E] border border-[#1E2533] hover:text-[#F5A623] transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Overlaid Slippage Settings Popover (zero card or chart resize) */}
          {showSettings && (
            <div className="absolute right-0 top-full mt-2 w-72 z-30 p-3 rounded-xl bg-[#0D1117] border border-[#263042] shadow-2xl space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-[#8B949E]">
                <span>Max slippage</span>
                <span className="font-mono tabular-nums text-[#F5A623] font-semibold">
                  {slippage.toFixed(1)}%
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5 font-mono tabular-nums">
                {[0.5, 1.0, 2.5, 5.0].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setSlippage(val);
                      setCustomSlippage('');
                    }}
                    className={`py-1.5 rounded-md text-center text-[11px] font-semibold transition-colors cursor-pointer ${
                      slippage === val && customSlippage === ''
                        ? 'bg-[#F5A623] text-[#0B0E11]'
                        : 'bg-[#171D27] text-[#C9D1D9] hover:text-white'
                    }`}
                  >
                    {val}%
                  </button>
                ))}
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Custom"
                  value={customSlippage}
                  onChange={(e) => handleCustomSlippage(e.target.value)}
                  aria-label="Custom slippage percentage"
                  className="px-1.5 py-1.5 rounded-md bg-[#171D27] text-white text-[11px] text-center focus:outline-none focus:ring-1 focus:ring-[#F5A623]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Swap Amount Inputs */}
        <div className="space-y-1">
          {/* Pay Panel */}
          <div className="p-4 rounded-xl bg-[#0B0E11] space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#8B949E]">
              <span>You pay</span>
              <span className="font-mono tabular-nums">
                Bal: <span className="text-[#E6EDF3]">{payBalanceText}</span>
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <input
                type="text"
                inputMode="decimal"
                value={inputAmount}
                onChange={(e) => handleAmountChange(e.target.value)}
                placeholder="0.00"
                aria-label={mode === 'buy' ? 'SOL amount to pay' : 'AIQX amount to sell'}
                className="w-full min-w-0 bg-transparent text-2xl font-mono tabular-nums font-semibold text-white placeholder:text-[#484F58] focus:outline-none"
              />

              <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#171D27] shrink-0">
                {mode === 'buy' ? (
                  <>
                    <SolanaLogo variant="badge" className="w-6 h-6" />
                    <span className="font-semibold text-white text-sm">SOL</span>
                  </>
                ) : (
                  <>
                    <img
                      src="/aiqx-logo.png"
                      alt="AIQX"
                      className="w-6 h-6 rounded-full object-cover shrink-0"
                    />
                    <span className="font-semibold text-white text-sm">AIQX</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#6E7681]">
              <span>{hasRealRate ? `≈ $${inputUsdValue.toFixed(2)}` : '—'}</span>
              <div className="flex items-center gap-1">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => handlePercent(pct)}
                    className="px-1.5 py-0.5 rounded bg-[#171D27] text-[#8B949E] hover:text-[#F5A623] transition-colors cursor-pointer"
                  >
                    {pct === 100 ? 'MAX' : `${pct}%`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Direction Toggle */}
          <div className="flex justify-center -my-3 relative z-10">
            <button
              type="button"
              onClick={handleSwitchMode}
              title="Switch swap direction"
              aria-label="Switch swap direction"
              className="w-8 h-8 rounded-full bg-[#171D27] border-2 border-[#11161E] text-[#C9D1D9] hover:text-[#F5A623] flex items-center justify-center transition-transform hover:rotate-180 duration-200 cursor-pointer"
            >
              <ArrowDownUp className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Receive Panel */}
          <div className="p-4 rounded-xl bg-[#0B0E11] space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#8B949E]">
              <span>You receive</span>
              <span className="font-mono tabular-nums">
                Bal: <span className="text-[#E6EDF3]">{receiveBalanceText}</span>
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="text-2xl font-mono tabular-nums font-semibold text-[#E6EDF3] truncate">
                {!hasRealRate
                  ? '—'
                  : mode === 'buy'
                  ? quote.amountOut.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                  : quote.amountOut.toFixed(6)}
              </div>

              <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#171D27] shrink-0">
                {mode === 'buy' ? (
                  <>
                    <img
                      src="/aiqx-logo.png"
                      alt="AIQX"
                      className="w-6 h-6 rounded-full object-cover shrink-0"
                    />
                    <span className="font-semibold text-white text-sm">AIQX</span>
                  </>
                ) : (
                  <>
                    <SolanaLogo variant="badge" className="w-6 h-6" />
                    <span className="font-semibold text-white text-sm">SOL</span>
                  </>
                )}
              </div>
            </div>

            <div className="text-[11px] font-mono tabular-nums text-[#6E7681]">
              {hasRealRate ? `≈ $${outputUsdValue.toFixed(2)}` : '—'}
            </div>
          </div>
        </div>

        {/* Hairline Order Summary */}
        <dl className="divide-y divide-[#1E2533]/80 text-xs pt-1">
          <div className="py-2 flex items-center justify-between gap-2">
            <dt className="text-[#8B949E]">Rate</dt>
            <dd className="min-w-0 text-right">
              <button
                type="button"
                disabled={!hasRealRate}
                onClick={() => setInvertRate((prev) => !prev)}
                className="font-mono tabular-nums text-[#E6EDF3] hover:text-[#F5A623] disabled:hover:text-[#E6EDF3] transition-colors cursor-pointer whitespace-nowrap truncate max-w-full"
                title="Click to invert rate"
              >
                {displayedRate}
              </button>
            </dd>
          </div>
          <div className="py-2 flex items-center justify-between gap-2">
            <dt className="text-[#8B949E]">Min received</dt>
            <dd className="font-mono tabular-nums text-[#E6EDF3]">
              {!hasRealRate
                ? '—'
                : mode === 'buy'
                ? `${quote.minReceived.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`
                : `${quote.minReceived.toFixed(6)} SOL`}
            </dd>
          </div>
          <div className="py-2 flex items-center justify-between gap-2">
            <dt className="text-[#8B949E]">Price impact</dt>
            <dd className={`font-mono tabular-nums font-medium ${hasRealRate ? impactColor : 'text-[#8B949E]'}`}>
              {!hasRealRate ? '—' : `${quote.estimatedPriceImpactPct}% · ${impactLabel}`}
            </dd>
          </div>
          {feePercentLabel && (
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="text-[#8B949E]">Pool fee ({feePercentLabel})</dt>
              <dd className="font-mono tabular-nums text-[#E6EDF3]">
                {mode === 'buy'
                  ? `${quote.feePaid.toFixed(5)} SOL`
                  : `${quote.feePaid.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`}
              </dd>
            </div>
          )}
        </dl>
      </div>

      {/* Action Footer (error overlays above button so height never shifts) */}
      <div className="relative pt-1">
        {swapError && (
          <div
            role="alert"
            className="aiqx-popup-in absolute left-0 right-0 bottom-full mb-2.5 z-20 overflow-hidden flex items-center gap-3 p-3 rounded-2xl bg-[#0F131A]/95 backdrop-blur-2xl border border-rose-500/25 shadow-[0_20px_48px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.05)]"
          >
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />
            <span className="w-8 h-8 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-rose-400" />
            </span>
            <span className="flex-1 text-xs text-[#E6EDF3] leading-relaxed">{swapError}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleExecuteSwap}
          disabled={isRouting || (connected && (!hasRealRate || parsedInput <= 0))}
          className="w-full h-12 px-4 rounded-xl bg-[#F5A623] hover:bg-[#e59917] disabled:opacity-50 disabled:cursor-not-allowed text-[#0B0E11] font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
        >
          {isRouting ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Opening Raydium…</span>
            </>
          ) : !connected ? (
            <span>Connect wallet to swap</span>
          ) : (
            <>
              <span>{mode === 'buy' ? 'Swap SOL for AIQX' : 'Swap AIQX for SOL'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>
    </div>
  );
};
