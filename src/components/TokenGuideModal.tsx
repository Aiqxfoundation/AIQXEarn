import React, { FC, useState, useEffect, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import heroSculpture from '../assets/images/aiqx_hero_sculpture_1798226207224.jpg';
import { AppConfig, getExplorerUrl, formatAddress } from '../lib/solana';
import { PoolMetrics, OFFICIAL_AIQX_MINT } from '../lib/marketData';
import { getFastCache, setFastCache } from '../lib/fastCache';
import { useToast } from './AppToastProvider';

interface HolderDistribution {
  top10: number;
  rank11To20: number;
  rank21To40: number;
  others: number;
}

interface TokenDetailsResponse {
  success: boolean;
  mint: string;
  name: string;
  symbol: string;
  description: string | null;
  logoUrl: string | null;
  network: string;
  tokenStandard: string;
  programId: string | null;
  decimals: number | null;
  totalSupply: number | null;
  rawSupply: string | null;
  isInitialized: boolean | null;
  accountSpace: number | null;
  mintAuthority: string | null | undefined;
  freezeAuthority: string | null | undefined;
  creatorAddress: string | null;
  holdersCount: number | null;
  holdersUpdatedAt: string | null;
  holderDistribution: HolderDistribution | null;
  websites: string[];
  twitterHandle: string | null;
  telegramHandle: string | null;
  discordUrl: string | null;
  updatedAt: number;
}

interface TokenGuideModalProps {
  config: AppConfig;
  poolMetrics?: PoolMetrics;
  tokenPriceUsd?: number;
  onNavigateToTrade?: () => void;
  onBack?: () => void;
}

const TOKEN_DETAILS_CACHE_KEY = 'token:details';

const formatPriceUsd = (price: number): string => {
  if (!Number.isFinite(price) || price <= 0) return '—';
  if (price < 0.001) return `$${price.toFixed(6)}`;
  if (price < 1) return `$${price.toFixed(4)}`;
  return `$${price.toFixed(2)}`;
};

const formatPriceSol = (priceSol: number): string => {
  if (!Number.isFinite(priceSol) || priceSol <= 0) return '';
  if (priceSol < 0.0001) return `${priceSol.toFixed(8)} SOL`;
  if (priceSol < 1) return `${priceSol.toFixed(6)} SOL`;
  return `${priceSol.toFixed(4)} SOL`;
};

const formatUsdCompact = (value: number | null | undefined): string => {
  if (!value || !Number.isFinite(value) || value <= 0) return '—';
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
};

const formatRawSupply = (raw: string | null | undefined): string => {
  if (!raw || !/^\d+$/.test(raw)) return '—';
  return raw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

export const TokenGuideModal: FC<TokenGuideModalProps> = ({
  config,
  poolMetrics,
  tokenPriceUsd = 0,
  onNavigateToTrade,
  onBack,
}) => {
  const { showError, showWarning } = useToast();
  const [details, setDetails] = useState<TokenDetailsResponse | null>(
    () => getFastCache<TokenDetailsResponse>(TOKEN_DETAILS_CACHE_KEY, 300_000)
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !getFastCache<TokenDetailsResponse>(TOKEN_DETAILS_CACHE_KEY, 300_000)
  );
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'mint' | 'mintAuth' | 'freezeAuth' | null>(null);
  const [logoFailed, setLogoFailed] = useState<boolean>(false);
  const copyTimerRef = useRef<number | null>(null);
  const reqSeqRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const fetchTokenDetails = useCallback(async (forceRefresh = false) => {
    const seq = ++reqSeqRef.current;
    const cached = !forceRefresh
      ? getFastCache<TokenDetailsResponse>(TOKEN_DETAILS_CACHE_KEY, 300_000)
      : null;

    if (forceRefresh) {
      setIsRefreshing(true);
    } else if (cached) {
      setDetails(cached);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const url = forceRefresh ? '/api/token/details?refresh=1' : '/api/token/details';
      const res = await fetch(url);
      const data = await res.json().catch(() => null);
      if (seq !== reqSeqRef.current) return;

      if (res.ok && data?.success) {
        setFastCache(TOKEN_DETAILS_CACHE_KEY, data, { persist: true });
        setDetails(data);
        setLogoFailed(false);
      } else if (!cached) {
        const msg = data?.error || 'Unable to load on-chain token details.';
        setError(msg);
        showError(msg, {
          title: 'Token Info Unavailable',
          onRetry: () => {
            void fetchTokenDetails(true);
          },
        });
      } else if (forceRefresh) {
        showError(data?.error || 'Unable to refresh token details right now.', {
          title: 'Refresh Failed',
          onRetry: () => {
            void fetchTokenDetails(true);
          },
        });
      }
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      if (!cached) {
        setError('Unable to reach token details service.');
        showError(err || 'Unable to reach token details service.', {
          title: 'Connection Issue',
          onRetry: () => {
            void fetchTokenDetails(true);
          },
        });
      } else if (forceRefresh) {
        showError(err || 'Unable to reach token details service.', {
          title: 'Refresh Failed',
          onRetry: () => {
            void fetchTokenDetails(true);
          },
        });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [showError]);

  useEffect(() => {
    fetchTokenDetails(false);
  }, [fetchTokenDetails]);

  const handleCopy = async (
    text: string,
    key: 'mint' | 'mintAuth' | 'freezeAuth'
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 1600);
    } catch {
      showWarning('Unable to copy to clipboard. Please copy the value manually.', {
        title: 'Copy Blocked',
      });
    }
  };

  const mintAddress = details?.mint || config.tokenMint || OFFICIAL_AIQX_MINT;
  const tokenName = details?.name || 'AIQX';
  const tokenSymbol = details?.symbol || 'AIQX';
  const tokenStandard = details?.tokenStandard || 'SPL Token';
  const networkName = details?.network || 'Solana Mainnet';

  const livePriceUsd = poolMetrics?.baseTokenPriceUsd || tokenPriceUsd || 0;
  const livePriceSol = poolMetrics?.baseTokenPriceSol || 0;

  const supplyNumber =
    details?.totalSupply && details.totalSupply > 0
      ? details.totalSupply
      : poolMetrics?.totalSupply && poolMetrics.totalSupply > 0
      ? poolMetrics.totalSupply
      : null;

  const supplyDisplay =
    supplyNumber !== null
      ? supplyNumber.toLocaleString(undefined, { maximumFractionDigits: 2 })
      : isLoading
      ? '—'
      : '—';

  const fdvValue =
    poolMetrics?.fdvUsd && poolMetrics.fdvUsd > 0
      ? poolMetrics.fdvUsd
      : supplyNumber !== null && livePriceUsd > 0
      ? supplyNumber * livePriceUsd
      : null;

  const decimalsDisplay =
    details?.decimals !== null && details?.decimals !== undefined
      ? String(details.decimals)
      : String(config.decimals);

  const holdersDisplay =
    details?.holdersCount !== null && details?.holdersCount !== undefined
      ? details.holdersCount.toLocaleString()
      : '—';

  const mintAuthRevoked = details?.mintAuthority === null;
  const freezeAuthRevoked = details?.freezeAuthority === null;

  const externalLinks = [
    ...(details?.websites || []).map((url, idx) => {
      let label = `Website ${idx + 1}`;
      try {
        label = new URL(url).hostname.replace(/^www\./, '');
      } catch {
        // Keep generic label
      }
      return { label, href: url };
    }),
    ...(details?.twitterHandle
      ? [{ label: 'X', href: `https://x.com/${details.twitterHandle.replace(/^@/, '')}` }]
      : []),
    ...(details?.telegramHandle
      ? [{ label: 'Telegram', href: `https://t.me/${details.telegramHandle.replace(/^@/, '')}` }]
      : []),
    ...(details?.discordUrl ? [{ label: 'Discord', href: details.discordUrl }] : []),
  ];

  const renderAddressValue = (
    address: string,
    key: 'mint' | 'mintAuth' | 'freezeAuth',
    label: string
  ) => (
    <div className="flex items-center gap-2.5 font-mono text-white min-w-0">
      <span className="truncate">{formatAddress(address, 6)}</span>
      <button
        type="button"
        onClick={() => handleCopy(address, key)}
        aria-label={`Copy ${label}`}
        className="text-[#6E7681] hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 rounded"
      >
        {copiedKey === key ? (
          <Check className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>
      <a
        href={getExplorerUrl(address, 'address', 'mainnet-beta')}
        target="_blank"
        rel="noreferrer"
        aria-label={`View ${label} on Solana Explorer`}
        className="text-[#6E7681] hover:text-[#F5A623] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 rounded"
      >
        <ExternalLink className="w-3.5 h-3.5" />
      </a>
    </div>
  );

  return (
    <div className="py-2 sm:py-3 space-y-5 sm:space-y-6">
      {/* 1. STANDALONE IDENTITY HEADER */}
      <section className="relative rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_12px_40px_rgba(0,0,0,0.3)] overflow-hidden">
        <div className="relative min-h-[168px] sm:min-h-[188px]">
          <img
            src={heroSculpture}
            alt="AIQX token architecture"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-35 pointer-events-none select-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#11161E] via-[#11161E]/75 to-[#0B0E11]/40"
          />

          <div className="relative z-10 w-full h-full px-5 sm:px-8 py-5 flex flex-col justify-between gap-6">
            {/* Top Controls Row */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-[#9AA4B2] whitespace-nowrap">
                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back to Home"
                    className="w-9 h-9 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-[#C9D1D9] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => fetchTokenDetails(true)}
                disabled={isRefreshing || isLoading}
                aria-label="Refresh token details"
                className="w-9 h-9 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-[#C9D1D9] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing || isLoading ? 'animate-spin text-[#F5A623]' : ''}`} />
              </button>
            </div>

            {/* Primary Identity & Live Reference Price */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                {!logoFailed ? (
                  <img
                    src={details?.logoUrl || '/aiqx-logo.png'}
                    alt={`${tokenName} emblem`}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="w-12 h-12 sm:w-14 sm:h-14 object-contain shrink-0"
                  />
                ) : (
                  <span className="w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center font-bold text-lg text-[#F5A623] shrink-0">
                    {tokenSymbol.slice(0, 1)}
                  </span>
                )}

                <div className="min-w-0">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-none">
                      {tokenName}
                    </h1>
                    <span className="font-mono text-sm text-[#8B949E] leading-none">
                      {tokenSymbol}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#7D8590] truncate max-w-[240px] sm:max-w-none">
                    {formatAddress(mintAddress, 8)}
                  </p>
                </div>
              </div>

              <div className="text-left sm:text-right shrink-0">
                <div className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#F5A623] leading-none">
                  {formatPriceUsd(livePriceUsd)}
                </div>
                {livePriceSol > 0 && (
                  <div className="mt-1.5 font-mono text-xs tabular-nums text-[#8B949E] leading-none">
                    {formatPriceSol(livePriceSol)}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Non-blocking Error Strip */}
      {error && (
        <div
          role="alert"
          className="rounded-2xl px-5 py-3 bg-[#1F1417] border border-[#3D2229] flex items-center justify-between gap-3 text-xs text-rose-300"
        >
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={() => fetchTokenDetails(true)}
            className="px-3 py-1 rounded-lg bg-[#2B1B1F] hover:bg-[#3A2429] font-semibold text-white hover:text-[#F5A623] transition-colors cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* 2. STANDALONE 4-METRIC CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Total Supply</div>
          <div className="mt-2 font-mono text-lg sm:text-xl font-bold tabular-nums text-white leading-none truncate">
            {supplyDisplay}
          </div>
        </div>
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">FDV</div>
          <div className="mt-2 font-mono text-lg sm:text-xl font-bold tabular-nums text-white leading-none truncate">
            {formatUsdCompact(fdvValue)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Holders</div>
          <div className="mt-2 font-mono text-lg sm:text-xl font-bold tabular-nums text-white leading-none truncate">
            {isLoading && !details ? '—' : holdersDisplay}
          </div>
        </div>
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Decimals</div>
          <div className="mt-2 font-mono text-lg sm:text-xl font-bold tabular-nums text-white leading-none">
            {decimalsDisplay}
          </div>
        </div>
      </div>

      {/* 3. ON-CHAIN OVERVIEW (rendered when verified description exists) */}
      {details?.description && (
        <section className="rounded-2xl bg-[#11161E] border border-white/[0.06] px-5 sm:px-8 py-6">
          <h2 className="text-xs font-semibold text-[#8B949E] mb-2.5">About {tokenName}</h2>
          <p className="text-sm leading-relaxed text-[#C9D1D9] max-w-3xl">
            {details.description}
          </p>
        </section>
      )}

      {/* 4. TOKEN SPECIFICATIONS PANEL */}
      <section className="rounded-2xl bg-[#11161E] border border-white/[0.06] shadow-[0_10px_32px_rgba(0,0,0,0.24)] overflow-hidden">
        <div className="px-5 sm:px-8 py-4 border-b border-white/[0.06]">
          <h2 className="text-sm font-semibold text-white">Token Specifications</h2>
        </div>

        <div className="divide-y divide-white/[0.05] text-xs">
            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E]">Token Name</span>
              <span className="font-medium text-white text-right">{tokenName}</span>
            </div>

            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E]">Symbol</span>
              <span className="font-mono font-semibold text-white text-right">{tokenSymbol}</span>
            </div>

            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E]">Network</span>
              <span className="font-medium text-white text-right">{networkName}</span>
            </div>

            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E]">Token Standard</span>
              <span className="font-mono text-white text-right">{tokenStandard}</span>
            </div>

            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E] shrink-0">Mint Authority</span>
              {details?.mintAuthority === undefined ? (
                <span className="font-mono text-[#6E7681]">—</span>
              ) : mintAuthRevoked ? (
                <span className="font-mono font-semibold text-emerald-400">Revoked</span>
              ) : (
                renderAddressValue(details.mintAuthority!, 'mintAuth', 'mint authority')
              )}
            </div>

            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E] shrink-0">Freeze Authority</span>
              {details?.freezeAuthority === undefined ? (
                <span className="font-mono text-[#6E7681]">—</span>
              ) : freezeAuthRevoked ? (
                <span className="font-mono font-semibold text-emerald-400">Revoked</span>
              ) : (
                renderAddressValue(details.freezeAuthority!, 'freezeAuth', 'freeze authority')
              )}
            </div>

            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E]">Initialized</span>
              <span className="font-mono text-white text-right">
                {details?.isInitialized === true
                  ? 'Yes'
                  : details?.isInitialized === false
                  ? 'No'
                  : '—'}
              </span>
            </div>

            {details?.accountSpace !== null && details?.accountSpace !== undefined && (
              <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
                <span className="text-[#8B949E]">Account Data</span>
                <span className="font-mono tabular-nums text-white text-right">
                  {details.accountSpace} bytes
                </span>
              </div>
            )}

            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E]">Raw Supply</span>
              <span className="font-mono tabular-nums text-white text-right truncate">
                {formatRawSupply(details?.rawSupply)}
              </span>
            </div>

            <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <span className="text-[#8B949E] shrink-0">Mint Address</span>
              {renderAddressValue(mintAddress, 'mint', 'mint address')}
            </div>

            {externalLinks.length > 0 && (
              <div className="px-5 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
                <span className="text-[#8B949E]">Links</span>
                <div className="flex flex-wrap items-center gap-4">
                  {externalLinks.map((item) => (
                    <a
                      key={item.href}
                      href={item.href}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#E6EDF3] hover:text-[#F5A623] transition-colors whitespace-nowrap"
                    >
                      <span>{item.label}</span>
                      <ExternalLink className="w-3 h-3 text-[#6E7681]" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 5. STANDALONE ACTION FOOTER */}
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={getExplorerUrl(mintAddress, 'address', 'mainnet-beta')}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2.5 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
            >
              <span>Solana Explorer</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#8B949E]" />
            </a>

            <button
              type="button"
              onClick={() => handleCopy(mintAddress, 'mint')}
              className="px-4 py-2.5 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-xs font-semibold text-[#E6EDF3] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
            >
              {copiedKey === 'mint' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#8B949E]" />
                  <span>Copy Mint</span>
                </>
              )}
            </button>
          </div>

          {onNavigateToTrade && (
            <button
              type="button"
              onClick={onNavigateToTrade}
              className="px-5 py-2.5 rounded-xl bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] text-xs font-bold shadow-[0_6px_20px_rgba(245,166,35,0.22)] inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/70"
            >
              <span>Trade {tokenSymbol}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
    </div>
  );
};
