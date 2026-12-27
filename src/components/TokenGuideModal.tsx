import React, { FC, useState, useEffect } from 'react';
import { X, Copy, Check, ExternalLink, ArrowRight } from 'lucide-react';
import { AppConfig, getExplorerUrl, formatAddress } from '../lib/solana';
import { PoolMetrics, OFFICIAL_AIQX_MINT, VERIFIED_POOL_ADDRESS } from '../lib/marketData';
import { SolanaLogo } from './SolanaLogo';

interface TokenGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AppConfig;
  poolMetrics?: PoolMetrics;
  tokenPriceUsd?: number;
  onNavigateToTrade?: () => void;
}

const formatPrice = (price: number): string => {
  if (!price || price <= 0) return '—';
  if (price < 0.001) return `$${price.toFixed(6)}`;
  if (price < 1) return `$${price.toFixed(4)}`;
  return `$${price.toFixed(2)}`;
};

const formatUsdCompact = (value: number): string => {
  if (!value || value <= 0) return '—';
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
};

export const TokenGuideModal: FC<TokenGuideModalProps> = ({
  isOpen,
  onClose,
  config,
  poolMetrics,
  tokenPriceUsd = 0,
  onNavigateToTrade,
}) => {
  const [copiedKey, setCopiedKey] = useState<'mint' | 'pool' | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const livePrice = poolMetrics?.baseTokenPriceUsd || tokenPriceUsd || 0;
  const supply =
    poolMetrics?.totalSupply && poolMetrics.totalSupply > 0
      ? Math.round(poolMetrics.totalSupply).toLocaleString()
      : '—';
  const liquidity =
    poolMetrics?.reserveUsd && poolMetrics.reserveUsd > 0
      ? formatUsdCompact(poolMetrics.reserveUsd)
      : '—';
  const burnPct =
    poolMetrics?.burnPercent !== null && poolMetrics?.burnPercent !== undefined
      ? `${poolMetrics.burnPercent.toFixed(1)}%`
      : '—';

  const handleCopy = async (text: string, key: 'mint' | 'pool') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="AIQX Token Info"
    >
      <div className="fixed inset-0" onClick={onClose} />

      <div className="relative z-10 w-full max-w-xl bg-[#11161E] border border-[#1E2533] rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Top Bar */}
        <div className="px-6 py-4 border-b border-[#1E2533] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/aiqx-logo.png"
              alt="AIQX"
              className="w-7 h-7 rounded-full object-cover shrink-0"
            />
            <h2 className="text-base font-bold text-white tracking-tight">Token Info</h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg bg-[#0B0E11] hover:bg-[#171D27] text-[#8B949E] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto divide-y divide-[#1E2533]">
          {/* Hero Price & Action */}
          <div className="p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-[#8B949E]">
                <SolanaLogo className="w-3.5 h-3.5" />
                <span>Solana · SPL</span>
              </div>
              <div className="text-3xl font-mono font-bold tabular-nums text-white tracking-tight">
                {formatPrice(livePrice)}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onNavigateToTrade && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToTrade();
                  }}
                  className="px-4 py-2 rounded-lg bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Trade AIQX</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <a
                href={`https://raydium.io/swap/?inputMint=sol&outputMint=${OFFICIAL_AIQX_MINT}`}
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2 rounded-lg bg-[#0B0E11] hover:bg-[#171D27] border border-[#1E2533] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <span>Raydium</span>
                <ExternalLink className="w-3 h-3 text-[#8B949E]" />
              </a>
            </div>
          </div>

          {/* 4-Metric Hairline Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-[#1E2533] bg-[#0B0E11]/40">
            <div className="p-4 sm:px-5">
              <div className="text-[11px] text-[#8B949E]">Supply</div>
              <div className="mt-1 text-sm font-mono font-bold tabular-nums text-white">
                {supply}
              </div>
            </div>
            <div className="p-4 sm:px-5">
              <div className="text-[11px] text-[#8B949E]">Liquidity</div>
              <div className="mt-1 text-sm font-mono font-bold tabular-nums text-white">
                {liquidity}
              </div>
            </div>
            <div className="p-4 sm:px-5">
              <div className="text-[11px] text-[#8B949E]">LP Burned</div>
              <div className="mt-1 text-sm font-mono font-bold tabular-nums text-emerald-400">
                {burnPct}
              </div>
            </div>
            <div className="p-4 sm:px-5">
              <div className="text-[11px] text-[#8B949E]">Decimals</div>
              <div className="mt-1 text-sm font-mono font-bold tabular-nums text-white">
                {config.decimals}
              </div>
            </div>
          </div>

          {/* Reward Split Bar (Matches Home / Grow / Guide) */}
          <div className="p-6 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">Join Distribution</span>
              <span className="font-mono text-[#F5A623] tabular-nums">100 AIQX</span>
            </div>
            <div className="flex h-2.5 w-full rounded-full overflow-hidden gap-0.5">
              <div className="bg-[#F5A623]" style={{ width: '50%' }} />
              <div className="bg-[#10B981]" style={{ width: '30%' }} />
              <div className="bg-[#60A5FA]" style={{ width: '5%' }} />
              <div className="bg-[#2E384D]" style={{ width: '15%' }} />
            </div>
            <div className="grid grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <span className="text-[#F5A623]">50% Direct</span>
              <span className="text-emerald-400">30% 2nd</span>
              <span className="text-blue-400">5% 3rd</span>
              <span className="text-[#8B949E] text-right">15% Pool</span>
            </div>
          </div>

          {/* Security Ledger */}
          <div className="divide-y divide-[#1E2533] text-xs">
            <div className="px-6 py-3 flex items-center justify-between">
              <span className="text-[#8B949E]">Mint Authority</span>
              <span className="font-mono font-semibold text-emerald-400">Revoked</span>
            </div>
            <div className="px-6 py-3 flex items-center justify-between">
              <span className="text-[#8B949E]">Freeze Authority</span>
              <span className="font-mono font-semibold text-emerald-400">Revoked</span>
            </div>
            <div className="px-6 py-3 flex items-center justify-between">
              <span className="text-[#8B949E]">Primary Pair</span>
              <span className="font-mono font-semibold text-white">AIQX / SOL</span>
            </div>
          </div>

          {/* Verified Addresses */}
          <div className="divide-y divide-[#1E2533] text-xs">
            <div className="px-6 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E] shrink-0">Token Mint</span>
              <div className="flex items-center gap-2.5 font-mono text-white min-w-0">
                <span className="truncate">{formatAddress(OFFICIAL_AIQX_MINT, 6)}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(OFFICIAL_AIQX_MINT, 'mint')}
                  aria-label="Copy token mint"
                  className="text-[#6E7681] hover:text-white transition-colors cursor-pointer shrink-0"
                >
                  {copiedKey === 'mint' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
                <a
                  href={getExplorerUrl(OFFICIAL_AIQX_MINT, 'address', 'mainnet-beta')}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="View mint on Explorer"
                  className="text-[#6E7681] hover:text-[#F5A623] transition-colors shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div className="px-6 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E] shrink-0">Liquidity Pool</span>
              <div className="flex items-center gap-2.5 font-mono text-white min-w-0">
                <span className="truncate">{formatAddress(VERIFIED_POOL_ADDRESS, 6)}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(VERIFIED_POOL_ADDRESS, 'pool')}
                  aria-label="Copy pool address"
                  className="text-[#6E7681] hover:text-white transition-colors cursor-pointer shrink-0"
                >
                  {copiedKey === 'pool' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
                <a
                  href={getExplorerUrl(VERIFIED_POOL_ADDRESS, 'address', 'mainnet-beta')}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="View pool on Explorer"
                  className="text-[#6E7681] hover:text-[#F5A623] transition-colors shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
