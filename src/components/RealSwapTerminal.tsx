import React, { FC, useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import {
  ArrowDownUp,
  ExternalLink,
  SlidersHorizontal,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { SolanaLogo } from './SolanaLogo';
import { PoolMetrics } from '../lib/marketData';
import {
  AIQX_DECIMALS,
  SOL_DECIMALS,
  SwapQuote,
  assertSimulates,
  buildSwapTransactions,
  fetchSwapQuote,
  floorTo,
  toBaseUnits,
  waitForSignature,
} from '../lib/swap';
import { sendAndWatch } from '../lib/send';
import { OFFICIAL_AIQX_MINT, getExplorerUrl } from '../lib/solana';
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
  const { connected, publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const { setVisible } = useWalletModal();
  const { showError, showWarning, showSuccess } = useToast();

  const [mode, setMode] = useState<'buy' | 'sell'>('buy');
  const [inputAmount, setInputAmount] = useState<string>('0.05');
  const [slippage, setSlippage] = useState<number>(1.0);
  const [customSlippage, setCustomSlippage] = useState<string>('');
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [invertRate, setInvertRate] = useState<boolean>(false);
  const [stage, setStage] = useState<'idle' | 'preparing' | 'signing' | 'confirming'>('idle');
  const [swapError, setSwapError] = useState<string | null>(null);
  const [lastTrade, setLastTrade] = useState<{ signature: string; status: string } | null>(null);
  const [liveQuote, setLiveQuote] = useState<SwapQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteTick, setQuoteTick] = useState(0);
  const [impactAccepted, setImpactAccepted] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  const parsedInput = parseFloat(inputAmount) || 0;
  const rawInput = toBaseUnits(inputAmount, mode === 'buy' ? SOL_DECIMALS : AIQX_DECIMALS);
  const slippageBps = Math.round(slippage * 100);
  const quoteKey = `${mode}:${rawInput}:${slippageBps}`;
  const hasRealRate = poolMetrics.loaded && poolMetrics.aiqxPerSol > 0;
  const aiqxPerSol = hasRealRate ? poolMetrics.aiqxPerSol : 0;
  const solPerAiqx = hasRealRate ? 1 / aiqxPerSol : 0;

  // Only show a quote that matches what is currently typed
  const quote =
    liveQuote && `${liveQuote.side}:${liveQuote.inputAmount}:${slippageBps}` === quoteKey ? liveQuote : null;
  const isBusy = stage !== 'idle';

  useEffect(() => {
    if (rawInput === '0') {
      setQuoteError(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchSwapQuote(mode, rawInput, slippageBps, controller.signal)
        .then((next) => {
          setLiveQuote(next);
          setQuoteError(null);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setLiveQuote(null);
          setQuoteError(err?.message || 'Unable to get a price right now.');
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [mode, rawInput, slippageBps, quoteTick]);

  // Keep the price live while the trade page is on screen
  useEffect(() => {
    const interval = setInterval(() => {
      if (!document.hidden && rootRef.current?.offsetParent && !busyRef.current) {
        setQuoteTick((t) => t + 1);
      }
    }, 10_000);
    return () => clearInterval(interval);
  }, []);

  const inputUsdValue = useMemo(() => {
    if (!poolMetrics.loaded || parsedInput <= 0) return 0;
    return mode === 'buy'
      ? parsedInput * poolMetrics.solPriceUsd
      : parsedInput * poolMetrics.baseTokenPriceUsd;
  }, [poolMetrics.loaded, parsedInput, mode, poolMetrics.solPriceUsd, poolMetrics.baseTokenPriceUsd]);

  const outputUsdValue = useMemo(() => {
    if (!poolMetrics.loaded || !quote) return 0;
    return mode === 'buy'
      ? quote.amountOut * poolMetrics.baseTokenPriceUsd
      : quote.amountOut * poolMetrics.solPriceUsd;
  }, [poolMetrics.loaded, quote, mode, poolMetrics.baseTokenPriceUsd, poolMetrics.solPriceUsd]);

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
      setInputAmount(floorTo((maxAvailable * pct) / 100, 6));
    } else {
      setInputAmount(floorTo((aiqxBalance * pct) / 100, AIQX_DECIMALS));
    }
  };

  const handleSwitchMode = () => {
    setSwapError(null);
    setMode((prev) => (prev === 'buy' ? 'sell' : 'buy'));
    if (quote) {
      setInputAmount(floorTo(quote.amountOut, mode === 'buy' ? 0 : 6));
    }
  };

  const handleCustomSlippage = (raw: string) => {
    setCustomSlippage(raw);
    const num = parseFloat(raw);
    if (Number.isFinite(num) && num >= 0.1 && num <= 50) {
      setSlippage(num);
    }
  };


  const impact = quote?.priceImpactPct ?? 0;
  const needsImpactConfirm = impact >= 10 && impactAccepted !== quoteKey;

  const handleExecuteSwap = useCallback(async () => {
    setSwapError(null);
    if (!connected || !publicKey) {
      setVisible(true);
      return;
    }
    if (busyRef.current) return;
    if (!quote) {
      showWarning('Enter an amount and wait for the live price.', { title: 'Price Unavailable' });
      return;
    }

    const insufficient =
      mode === 'buy'
        ? parsedInput > solBalance && `Insufficient SOL balance (${solBalance.toFixed(4)} SOL available).`
        : parsedInput > aiqxBalance && `Insufficient AIQX balance (${aiqxBalance.toFixed(2)} AIQX available).`;
    if (insufficient) {
      setSwapError(insufficient);
      showError(insufficient, { title: 'Insufficient Balance' });
      return;
    }

    if (needsImpactConfirm) {
      setImpactAccepted(quoteKey);
      setSwapError(
        `This trade moves the price by ${impact.toFixed(1)}% because the pool is small. Press again to trade anyway, or enter a smaller amount.`
      );
      return;
    }

    busyRef.current = true;
    setLastTrade(null);
    let sent: string | null = null;
    try {
      setStage('preparing');
      const transactions = await buildSwapTransactions(quote, publicKey);
      for (const tx of transactions) {
        const { blockhash } = await connection.getLatestBlockhash('confirmed');
        tx.message.recentBlockhash = blockhash;
        await assertSimulates(connection, tx);

        setStage('signing');
        sent = await sendAndWatch({
          send: () => sendTransaction(tx, connection, { preflightCommitment: 'confirmed' }),
          connection,
          wallet: publicKey,
          mint: OFFICIAL_AIQX_MINT,
          direction: mode === 'buy' ? 'in' : 'out',
        });

        setStage('confirming');
        setLastTrade({ signature: sent, status: 'Submitted' });
        const result = await waitForSignature(connection, sent);
        if (result === 'failed') {
          setLastTrade({ signature: sent, status: 'Failed' });
          throw new Error('The transaction failed on-chain. No tokens were swapped.');
        }
        if (result === 'unknown') {
          setLastTrade({ signature: sent, status: 'Unconfirmed' });
          setSwapError('Not confirmed yet. Check the transaction before trading again.');
          return;
        }
      }
      if (sent) setLastTrade({ signature: sent, status: 'Confirmed' });
      setInputAmount('');
      showSuccess(mode === 'buy' ? 'AIQX bought.' : 'AIQX sold.', { title: 'Trade Confirmed' });
    } catch (err: any) {
      console.warn('[Swap] Trade failed:', err);
      const rejected = /reject|declin|cancel/i.test(err?.message || '');
      const message = rejected ? 'You cancelled the request in your wallet.' : err?.message || 'Trade failed.';
      setSwapError(message);
      if (!rejected) showError(message, { title: 'Trade Failed' });
    } finally {
      busyRef.current = false;
      setStage('idle');
      setImpactAccepted(null);
      setQuoteTick((t) => t + 1);
      onRefreshBalances?.();
    }
  }, [connected, publicKey, quote, mode, parsedInput, solBalance, aiqxBalance, needsImpactConfirm, quoteKey, impact, connection, sendTransaction, setVisible, showWarning, showError, showSuccess, onRefreshBalances]);

  const impactLabel = impact >= 5 ? 'High' : impact >= 2 ? 'Moderate' : 'Low';
  const impactColor =
    impact >= 5 ? 'text-rose-400' : impact >= 2 ? 'text-amber-400' : 'text-emerald-400';

  const displayedRate = !hasRealRate
    ? '—'
    : invertRate
    ? `1 AIQX ≈ ${solPerAiqx.toFixed(8)} SOL`
    : `1 SOL ≈ ${aiqxPerSol.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`;

  const payBalanceText =
    mode === 'buy' ? `${solBalance.toFixed(4)} SOL` : `${aiqxBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`;
  const receiveBalanceText =
    mode === 'buy' ? `${aiqxBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX` : `${solBalance.toFixed(4)} SOL`;

  const feePercentLabel = quote ? `${quote.feeRatePct.toFixed(2)}%` : null;
  const shownError = swapError || quoteError;

  return (
    <div ref={rootRef} className="relative h-full min-h-[500px] lg:min-h-0 rounded-xl bg-[#11161E] border border-[#1E2533] p-5 flex flex-col justify-between gap-4">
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
                {!quote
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
              {quote && hasRealRate ? `≈ $${outputUsdValue.toFixed(2)}` : '—'}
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
              {!quote
                ? '—'
                : mode === 'buy'
                ? `${quote.minReceived.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`
                : `${quote.minReceived.toFixed(6)} SOL`}
            </dd>
          </div>
          <div className="py-2 flex items-center justify-between gap-2">
            <dt className="text-[#8B949E]">Price impact</dt>
            <dd className={`font-mono tabular-nums font-medium ${quote ? impactColor : 'text-[#8B949E]'}`}>
              {!quote ? '—' : `${impact.toFixed(2)}% · ${impactLabel}`}
            </dd>
          </div>
          {quote && feePercentLabel && (
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="text-[#8B949E]">Pool fee ({feePercentLabel})</dt>
              <dd className="font-mono tabular-nums text-[#E6EDF3]">
                {mode === 'buy'
                  ? `${quote.feeAmount.toFixed(5)} SOL`
                  : `${quote.feeAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`}
              </dd>
            </div>
          )}
        </dl>

        {lastTrade && (
          <a
            href={getExplorerUrl(lastTrade.signature, 'tx')}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-2 text-xs text-[#8B949E] hover:text-[#F5A623] transition-colors"
          >
            <span>Last trade: {lastTrade.status}</span>
            <span className="inline-flex items-center gap-1 font-mono">
              Receipt <ExternalLink className="w-3 h-3" />
            </span>
          </a>
        )}
      </div>

      {/* Action Footer (error overlays above button so height never shifts) */}
      <div className="relative pt-1">
        {shownError && (
          <div
            role="alert"
            className="aiqx-popup-in absolute left-0 right-0 bottom-full mb-2.5 z-20 overflow-hidden flex items-center gap-3 p-3 rounded-2xl bg-[#0F131A]/95 backdrop-blur-2xl border border-rose-500/25 shadow-[0_20px_48px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.05)]"
          >
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />
            <span className="w-8 h-8 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-rose-400" />
            </span>
            <span className="flex-1 text-xs text-[#E6EDF3] leading-relaxed">{shownError}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleExecuteSwap}
          disabled={isBusy || (connected && !quote)}
          className="w-full h-12 px-4 rounded-xl bg-[#F5A623] hover:bg-[#e59917] disabled:opacity-50 disabled:cursor-not-allowed text-[#0B0E11] font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
        >
          {isBusy ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>
                {stage === 'preparing' ? 'Preparing…' : stage === 'signing' ? 'Approve in wallet…' : 'Confirming…'}
              </span>
            </>
          ) : !connected ? (
            <span>Connect wallet to swap</span>
          ) : (
            <span>
              {impactAccepted === quoteKey && impact >= 10
                ? 'Trade anyway'
                : mode === 'buy'
                ? 'Swap SOL for AIQX'
                : 'Swap AIQX for SOL'}
            </span>
          )}
        </button>
      </div>
    </div>
  );
};
