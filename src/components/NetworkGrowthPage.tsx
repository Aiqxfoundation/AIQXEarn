import React, { FC, useEffect, useState, useCallback, useRef } from 'react';
import {
  Check,
  Lock,
  RefreshCw,
  ArrowUpRight,
  ExternalLink,
  Copy,
  Loader2,
  Repeat,
  ChevronDown,
  ArrowLeft,
} from 'lucide-react';
import tiersWave from '../assets/images/aiqx_tiers_wave_1798226207406.jpg';
import { AppConfig, formatAddress, getExplorerUrl, isLikelySolanaSignature } from '../lib/solana';
import { UserRecord } from '../lib/referral-engine';
import { GROWTH_TIERS, getGrowthTier } from '../lib/tiers';
import { getFastCache, setFastCache } from '../lib/fastCache';
import { useToast } from './AppToastProvider';

interface PayoutTraceLeg {
  recipientId: number | null;
  recipientWallet: string | null;
  recipientType: 'member' | 'treasury' | 'pool';
  role: string;
  amount: number;
  percentage: number;
}

interface TraceEvent {
  id: string;
  txSignature: string;
  eventType: 'join' | 'recycle' | 'crossover';
  sourceUserId: number | null;
  sourceWallet: string;
  sourceActiveLevels?: number[];
  timestamp: string;
  userReceived: number;
  userRole?: string | null;
  totalAmount: number;
  legs: PayoutTraceLeg[];
}

interface TierOccupant {
  position: number;
  userId: number;
  wallet: string;
  sponsorId: number | null;
  matrixParentId: number | null;
  placementType: 'direct' | 'spillover_above' | 'spillover_below' | 'reinvest' | 'crossover';
  isRenewalSpot?: boolean;
  rewardEarned: number;
  timestamp: string;
  txSignature?: string;
  activeLevels?: number[];
  payoutTrace?: PayoutTraceLeg[];
  payoutTraceTotal?: number;
}

interface UplineRef {
  id: number | null;
  wallet: string;
}

interface TierBreakdown {
  l1Earned: number;
  l2Earned: number;
  l3Earned: number;
  crossoverEarned: number;
  crossoverCount: number;
  recycleEarned: number;
  recyclePayoutCount: number;
  leaderEarned: number;
  leaderCount: number;
  payoutCount: number;
}

interface TierDetailResponse {
  success: boolean;
  slot?: {
    level: number;
    isUnlocked: boolean;
    totalEarned: number;
    partnersCount: number;
    directPartnersCount?: number;
    spilloverCount?: number;
    overflowCount?: number;
    completedCycles: number;
    currentCycle: number;
    filledCount: number;
    capacity: number;
    breakdown?: TierBreakdown;
    occupants: TierOccupant[];
  };
  traceEvents?: TraceEvent[];
  tracePagination?: {
    offset: number;
    limit: number;
    total: number;
    hasMore: boolean;
  };
  uplines?: {
    upline1: UplineRef | null;
    upline2: UplineRef | null;
  };
}

interface NetworkGrowthPageProps {
  config: AppConfig;
  user: UserRecord;
  selectedLevel: number;
  onSelectLevel: (level: number) => void;
  onActivateTier: (tierConfig: { level: number; entryFee: number }) => Promise<void> | void;
  onPreviewMemberId?: (id: number) => void;
  onBack?: () => void;
  isActivating?: boolean;
  isReadOnly?: boolean;
  baseTokenPriceUsd: number;
}

// Restrained Obsidian & Gold palette for trace legs (no clashing traffic-light colors)
const getLegVisual = (leg: PayoutTraceLeg): { bar: string; amountText: string } => {
  if (leg.recipientType === 'pool') {
    return { bar: 'bg-[#2B3445]', amountText: 'text-[#8B949E]' };
  }
  if (leg.recipientType === 'treasury') {
    return { bar: 'bg-[#4E5A6E]', amountText: 'text-[#C9D1D9]' };
  }
  if (leg.role === 'Direct' || leg.role === 'Upline' || leg.role === 'Pass-up') {
    return { bar: 'bg-[#F5A623]', amountText: 'text-[#F5A623]' };
  }
  if (leg.role.startsWith('Rank') || leg.role === 'Leader') {
    return { bar: 'bg-[#C98B24]', amountText: 'text-[#E6C07B]' };
  }
  return { bar: 'bg-[#7A633A]', amountText: 'text-[#E6EDF3]' };
};

const formatEventLabel = (eventType: TraceEvent['eventType']): string => {
  switch (eventType) {
    case 'recycle':
      return 'Recycle';
    case 'crossover':
      return 'Pass-up';
    default:
      return 'Join';
  }
};

// Minimal ascending 5-bar tier indicator echoing the Dashboard Growth staircase
const TierBars: FC<{ activeLevels: number[]; showCount?: boolean }> = ({
  activeLevels,
  showCount = true,
}) => {
  const levels = Array.isArray(activeLevels) ? activeLevels : [];
  const count = levels.filter((l) => l >= 1 && l <= 5).length;
  const barHeights = ['h-[4px]', 'h-[6px]', 'h-[8px]', 'h-[10px]', 'h-[12px]'];
  const unlockedNames = GROWTH_TIERS.filter((t) => levels.includes(t.level))
    .map((t) => t.name)
    .join(', ');

  return (
    <div
      className="inline-flex items-end gap-1.5"
      title={unlockedNames ? `Active tiers: ${unlockedNames}` : 'No tiers active'}
    >
      <div className="inline-flex items-end gap-[2px]" aria-hidden="true">
        {GROWTH_TIERS.map((tier, idx) => (
          <span
            key={tier.level}
            className={`w-[3px] rounded-[1px] ${barHeights[idx]} ${
              levels.includes(tier.level) ? 'bg-[#F5A623]' : 'bg-[#232B3A]'
            }`}
          />
        ))}
      </div>
      {showCount && (
        <span className="font-mono text-[10px] leading-none tabular-nums text-[#7D8590]">
          {count}/5
        </span>
      )}
    </div>
  );
};

// Uniform, refined tile proportions across every tier (Starter never stretches wide)
const getPositionGridClass = (capacity: number): string => {
  switch (capacity) {
    case 3:
      return 'grid-cols-3';
    case 4:
      return 'grid-cols-2 sm:grid-cols-4';
    case 5:
      return 'grid-cols-3 sm:grid-cols-5';
    case 6:
      return 'grid-cols-3 sm:grid-cols-6';
    case 7:
      return 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-7';
    default:
      return 'grid-cols-2 sm:grid-cols-4';
  }
};

const getPositionMaxWidth = (capacity: number): string => {
  switch (capacity) {
    case 3:
      return 'max-w-[360px]';
    case 4:
      return 'max-w-[480px]';
    case 5:
      return 'max-w-[600px]';
    case 6:
      return 'max-w-[720px]';
    default:
      return 'max-w-[840px]';
  }
};

export const NetworkGrowthPage: FC<NetworkGrowthPageProps> = ({
  config,
  user,
  selectedLevel,
  onActivateTier,
  onPreviewMemberId,
  onBack,
  isActivating = false,
  isReadOnly = false,
}) => {
  const memberId = user.id || 1;
  const slotCacheKey = `slot:${memberId}:${selectedLevel}`;
  const [detail, setDetail] = useState<TierDetailResponse | null>(
    () => getFastCache<TierDetailResponse>(`slot:${user.id || 1}:${selectedLevel}`, 180_000)
  );
  const [loading, setLoading] = useState(false);
  const [loadingMoreTraces, setLoadingMoreTraces] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showError, showWarning } = useToast();
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const activeTier = getGrowthTier(selectedLevel);
  const localUnlocked = Array.isArray(user.activeLevels)
    ? user.activeLevels.includes(selectedLevel)
    : selectedLevel === 1;

  const fetchTierDetail = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    const cached = getFastCache<TierDetailResponse>(slotCacheKey, 180_000);
    if (cached && cached.success && cached.slot) {
      setDetail(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch(
        `/api/matrix/slot-detail?id=${encodeURIComponent(String(memberId))}&level=${selectedLevel}&traceOffset=0&traceLimit=50`
      );
      const data = await res.json().catch(() => null);
      if (seq !== requestSeqRef.current) return;
      if (res.ok && data?.success) {
        setFastCache(slotCacheKey, data, { persist: true });
        setDetail(data);
      } else if (!cached?.slot) {
        const msg = data?.error || 'Unable to load tier data.';
        setError(msg);
        showError(msg, {
          title: 'Tier Load Failed',
          onRetry: () => {
            void fetchTierDetail();
          },
        });
      }
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      if (!cached?.slot) {
        setError('Connection error');
        showError(err || 'Unable to load tier data.', {
          title: 'Connection Issue',
          onRetry: () => {
            void fetchTierDetail();
          },
        });
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [memberId, selectedLevel, slotCacheKey, showError]);

  const handleLoadMoreTraces = useCallback(async () => {
    if (loadingMoreTraces || !detail?.tracePagination?.hasMore) return;
    const seq = requestSeqRef.current;
    const nextOffset = detail.traceEvents?.length ?? 0;
    setLoadingMoreTraces(true);
    try {
      const res = await fetch(
        `/api/matrix/slot-detail?id=${encodeURIComponent(String(memberId))}&level=${selectedLevel}&traceOffset=${nextOffset}&traceLimit=50`
      );
      const data = await res.json().catch(() => null);
      if (seq !== requestSeqRef.current) return;
      if (res.ok && data?.success) {
        setDetail((prev) => {
          if (!prev) return data;
          const existing = prev.traceEvents || [];
          const incoming = Array.isArray(data.traceEvents) ? data.traceEvents : [];
          return {
            ...prev,
            traceEvents: [...existing, ...incoming],
            tracePagination: data.tracePagination,
          };
        });
      } else {
        showError(data?.error || 'Unable to load more activity events.', {
          title: 'History Load Failed',
        });
      }
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      showError(err || 'Unable to load more activity events.', {
        title: 'Connection Issue',
      });
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingMoreTraces(false);
      }
    }
  }, [detail, loadingMoreTraces, memberId, selectedLevel, showError]);

  useEffect(() => {
    setExpandedTraceId(null);
    fetchTierDetail();
  }, [fetchTierDetail]);

  const handleCopy = async (wallet: string) => {
    try {
      await navigator.clipboard.writeText(wallet);
      setCopiedWallet(wallet);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedWallet(null);
        copyTimerRef.current = null;
      }, 1600);
    } catch {
      showWarning('Unable to copy to clipboard. Please select and copy the address manually.', {
        title: 'Copy Blocked',
      });
    }
  };

  const tierData = detail?.slot?.level === selectedLevel ? detail.slot : undefined;
  const isUnlocked = tierData?.isUnlocked ?? localUnlocked;
  const completedCycles = Number(tierData?.completedCycles ?? 0);
  const directPartnersCount = Number(tierData?.directPartnersCount ?? tierData?.partnersCount ?? 0);
  const totalEarned = Number(tierData?.totalEarned ?? 0);
  const capacity = Number(tierData?.capacity ?? activeTier.cycleSize);
  const breakdown = tierData?.breakdown;
  const passupCount = Number(breakdown?.crossoverCount ?? 0);
  const occupants = Array.isArray(tierData?.occupants) ? tierData.occupants : [];
  const upline1 = detail?.uplines?.upline1 || null;
  const tracePagination = detail?.slot?.level === selectedLevel ? detail.tracePagination : undefined;

  const rawTraceEvents =
    detail?.slot?.level === selectedLevel && Array.isArray(detail.traceEvents)
      ? detail.traceEvents
      : [];
  const traceEvents: TraceEvent[] =
    rawTraceEvents.length > 0
      ? rawTraceEvents
      : occupants.map((occ) => ({
          id: `${occ.position}-${occ.userId}`,
          txSignature: occ.txSignature || '',
          eventType:
            occ.placementType === 'reinvest'
              ? 'recycle'
              : occ.placementType === 'crossover'
              ? 'crossover'
              : 'join',
          sourceUserId: occ.userId,
          sourceWallet: occ.wallet,
          sourceActiveLevels: occ.activeLevels || [],
          timestamp: occ.timestamp,
          userReceived: Number(occ.rewardEarned || 0),
          totalAmount: Number(occ.payoutTraceTotal || occ.rewardEarned || 0),
          legs: Array.isArray(occ.payoutTrace) ? occ.payoutTrace : [],
        }));

  const positionSlots = Array.from({ length: capacity }, (_, idx) => {
    const pos = idx + 1;
    const isRenewal = pos === capacity;
    const occ = occupants.find((o) => o.position === pos) || occupants[idx] || null;
    return { pos, isRenewal, occ };
  });

  const isInitialLoad = loading && !tierData;

  return (
    <div className="py-2 sm:py-3">
      {/* SINGLE ARCHITECTURAL CANVAS */}
      <section className="rounded-2xl bg-[#0F131A] border border-[#1E2533] overflow-hidden">
        {/* Band 1: Sculptural Header */}
        <div className="relative h-[152px] sm:h-[164px] border-b border-[#1E2533]">
          <img
            src={tiersWave}
            alt="AIQX growth architecture"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-40 pointer-events-none select-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#0F131A] via-[#0F131A]/75 to-[#0B0E11]/35"
          />

          <div className="relative z-10 w-full h-full px-5 sm:px-8 py-5 flex flex-col justify-between">
            {/* Top-left Back + Status Text (unboxed, zero dots) */}
            <div className="flex items-center gap-2.5 text-xs whitespace-nowrap">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back to Home"
                  className="w-8 h-8 rounded-lg bg-[#0B0E11]/75 hover:bg-[#171D27] border border-[#1E2533] text-[#8B949E] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <span className={isUnlocked ? 'font-semibold text-[#F5A623]' : 'font-medium text-[#7D8590]'}>
                {isUnlocked ? 'Active' : 'Locked'}
              </span>
              {upline1?.id && (
                <>
                  <span aria-hidden="true" className="text-[#364152]">/</span>
                  <button
                    type="button"
                    onClick={() => onPreviewMemberId?.(upline1.id!)}
                    className="font-mono text-[#8B949E] hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 rounded"
                  >
                    Upline ID {upline1.id}
                  </button>
                </>
              )}
            </div>

            {/* Bottom Row: Tier Name | Primary Action + Refresh */}
            <div className="flex flex-nowrap items-end justify-between gap-4">
              <h1 className="min-w-0 text-3xl sm:text-4xl font-bold tracking-tight text-white leading-none truncate">
                {activeTier.name}
              </h1>

              <div className="flex items-center gap-2 shrink-0">
                {!isUnlocked && !isReadOnly && (
                  <button
                    type="button"
                    disabled={isActivating}
                    onClick={() =>
                      onActivateTier({ level: activeTier.level, entryFee: activeTier.entryFee })
                    }
                    className="h-10 min-w-[92px] sm:min-w-[164px] px-4 sm:px-5 rounded-lg bg-[#F5A623] hover:bg-[#E59917] disabled:opacity-50 text-[#0B0E11] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F131A]"
                  >
                    {isActivating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5 sm:hidden shrink-0" />
                        <span className="sm:hidden">Unlock</span>
                        <span className="hidden sm:inline">
                          Unlock {activeTier.entryFee.toLocaleString()} AIQX
                        </span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={fetchTierDetail}
                  disabled={loading}
                  aria-label="Refresh tier data"
                  className="w-10 h-10 rounded-lg bg-[#0B0E11]/80 border border-[#232B3A] text-[#8B949E] hover:text-white hover:border-[#364152] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#F5A623]' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="relative">
          {/* Error Strip (overlaid to prevent height shift) */}
          {error && (
            <div
              role="alert"
              className="absolute top-0 inset-x-0 z-20 px-5 sm:px-8 py-2.5 bg-[#1F1417]/95 backdrop-blur-sm border-b border-[#3D2229] flex items-center justify-between text-xs text-rose-300"
            >
              <span className="truncate pr-3">{error}</span>
              <button
                type="button"
                onClick={fetchTierDetail}
                className="font-semibold text-white hover:text-[#F5A623] transition-colors cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Band 2: Clean 4-Column Exact Metric Hairline Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-[#1E2533] border-b border-[#1E2533] bg-[#0D1117]/60">
          <div className="px-4 sm:px-8 py-4">
            <div className="text-[11px] font-medium text-[#7D8590]">Direct</div>
            <div className="mt-1 font-mono text-lg sm:text-xl font-semibold tabular-nums text-white leading-none">
              {isInitialLoad ? '—' : directPartnersCount.toLocaleString()}
            </div>
          </div>
          <div className="px-4 sm:px-8 py-4">
            <div className="text-[11px] font-medium text-[#7D8590]">Recycles</div>
            <div className="mt-1 font-mono text-lg sm:text-xl font-semibold tabular-nums text-white leading-none">
              {isInitialLoad ? '—' : completedCycles.toLocaleString()}
            </div>
          </div>
          <div className="px-4 sm:px-8 py-4">
            <div className="text-[11px] font-medium text-[#7D8590]">Pass-ups</div>
            <div className="mt-1 font-mono text-lg sm:text-xl font-semibold tabular-nums text-white leading-none">
              {isInitialLoad ? '—' : passupCount.toLocaleString()}
            </div>
          </div>
          <div className="px-4 sm:px-8 py-4">
            <div className="text-[11px] font-medium text-[#7D8590]">Earned</div>
            <div className="mt-1 font-mono text-lg sm:text-xl font-semibold tabular-nums text-[#F5A623] leading-none truncate">
              {isInitialLoad
                ? '—'
                : `${totalEarned.toLocaleString(undefined, { maximumFractionDigits: 1 })}`}
              {!isInitialLoad && (
                <span className="ml-1 text-[11px] font-normal text-[#7D8590]">AIQX</span>
              )}
            </div>
          </div>
        </div>

        {/* Band 3: Refined Position Grid (Exact slot positions + overflow note when > capacity) */}
        <div className="px-5 sm:px-8 py-7 sm:py-8 min-h-[144px] flex flex-col items-center justify-center gap-4 border-b border-[#1E2533] bg-[#0B0E11]/40">
          <div className={`w-full mx-auto ${getPositionMaxWidth(capacity)}`}>
            <div className={`grid ${getPositionGridClass(capacity)} gap-2.5 sm:gap-3`}>
              {isInitialLoad
                ? Array.from({ length: capacity }, (_, i) => (
                    <div
                      key={i}
                      className="h-[78px] rounded-xl bg-[#131822] border border-[#1E2533] animate-pulse"
                    />
                  ))
                : positionSlots.map(({ pos, isRenewal, occ }) => {
                    const clickable = Boolean(occ && onPreviewMemberId);
                    const activeLevels = occ?.activeLevels || [];

                    if (occ) {
                      return (
                        <button
                          key={pos}
                          type="button"
                          disabled={!clickable}
                          onClick={() => onPreviewMemberId?.(occ.userId)}
                          title={`ID ${occ.userId}${occ.sponsorId ? ` · Sponsor ID ${occ.sponsorId}` : ''} · +${Number(occ.rewardEarned || 0).toLocaleString()} AIQX · ${activeLevels.length}/5 tiers`}
                          className={`group h-[78px] rounded-xl px-3 py-2.5 flex flex-col justify-between text-left transition-colors duration-150 ${
                            isRenewal
                              ? 'bg-[#171510] border border-[#F5A623]/45 hover:border-[#F5A623]'
                              : 'bg-[#141923] border border-[#252E3F] hover:border-[#F5A623]/55 hover:bg-[#181F2B]'
                          } ${clickable ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60' : 'cursor-default'}`}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono text-[10px] leading-none">
                            <span className={isRenewal ? 'text-[#F5A623] font-medium' : 'text-[#7D8590]'}>
                              {isRenewal ? 'Renew' : ''}
                            </span>
                            <span className={`font-semibold tabular-nums ${Number(occ.rewardEarned || 0) > 0 ? 'text-[#F5A623]' : 'text-[#7D8590]'}`}>
                              +{Number(occ.rewardEarned || 0).toLocaleString()}
                            </span>
                          </div>

                          <div className="font-mono text-sm font-bold tracking-tight text-white tabular-nums leading-none group-hover:text-[#F5A623] transition-colors">
                            ID {occ.userId}
                          </div>

                          <TierBars activeLevels={activeLevels} showCount />
                        </button>
                      );
                    }

                    return (
                      <div
                        key={pos}
                        className={`h-[78px] rounded-xl px-3 py-2.5 flex flex-col items-center justify-center gap-1 select-none ${
                          isRenewal
                            ? 'bg-[#12110E] border border-[#362C1B] text-[#9E7E44]'
                            : 'bg-[#0C1016] border border-[#1B2230] text-[#4C5566]'
                        }`}
                      >
                        {isRenewal && <Repeat className="w-3.5 h-3.5" aria-hidden="true" />}
                        <span className="text-[11px] font-medium tracking-wide">
                          {isRenewal ? 'Renew' : 'Open'}
                        </span>
                      </div>
                    );
                  })}
            </div>
          </div>
        </div>

        {/* Band 4: Clean Tap-to-Trace Members Ledger (Paginated for thousands of records) */}
        <div className="flex flex-col">
          <div className="px-5 sm:px-8 py-3.5 flex items-center justify-between border-b border-[#1E2533]">
            <h2 className="text-xs font-semibold text-white">Members &amp; Payouts</h2>
            <span className="font-mono text-[11px] tabular-nums text-[#7D8590]">
              {isInitialLoad
                ? '—'
                : (tracePagination?.total ?? traceEvents.length).toLocaleString()}
            </span>
          </div>

          <div className="h-[340px] overflow-y-auto">
            {isInitialLoad ? (
              <div className="divide-y divide-[#1E2533]">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-12 px-5 sm:px-8 flex items-center justify-between">
                    <div className="h-3 w-36 rounded bg-[#1A2130] animate-pulse" />
                    <div className="h-3 w-14 rounded bg-[#1A2130] animate-pulse" />
                  </div>
                ))}
              </div>
            ) : traceEvents.length === 0 ? (
              <div className="h-full flex items-center justify-center px-5 text-center text-xs text-[#7D8590]">
                No member activity recorded for this tier yet.
              </div>
            ) : (
              <div className="divide-y divide-[#1E2533]">
              {traceEvents.map((ev) => {
                const isOpen = expandedTraceId === ev.id;
                const hasTx = isLikelySolanaSignature(ev.txSignature);
                const totalDenom = Math.max(ev.totalAmount, 1);

                return (
                  <div key={ev.id}>
                    {/* Row Header (Tap to Trace) */}
                    <button
                      type="button"
                      onClick={() => setExpandedTraceId(isOpen ? null : ev.id)}
                      aria-expanded={isOpen}
                      className={`w-full h-12 px-5 sm:px-8 flex items-center justify-between gap-3 text-left transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F5A623]/60 ${
                        isOpen ? 'bg-[#141923]' : 'hover:bg-[#131822]'
                      }`}
                    >
                      <div className="flex items-center gap-3 sm:gap-5 min-w-0">
                        <span className="font-mono text-xs font-semibold text-white tabular-nums shrink-0 w-16">
                          {ev.sourceUserId ? `ID ${ev.sourceUserId}` : formatAddress(ev.sourceWallet, 4)}
                        </span>

                        <span
                          className={`text-xs font-medium shrink-0 w-24 truncate ${
                            ev.eventType === 'recycle' ? 'text-[#F5A623]' : 'text-[#8B949E]'
                          }`}
                        >
                          {ev.userRole || formatEventLabel(ev.eventType)}
                        </span>

                        {ev.sourceActiveLevels && ev.sourceActiveLevels.length > 0 && (
                          <span className="hidden sm:inline-flex">
                            <TierBars activeLevels={ev.sourceActiveLevels} showCount />
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            ev.userReceived > 0 ? 'text-[#F5A623]' : 'text-[#8B949E]'
                          }`}
                        >
                          {ev.userReceived > 0
                            ? `+${ev.userReceived.toLocaleString()}`
                            : ev.totalAmount.toLocaleString()}
                          <span className="hidden sm:inline ml-1 text-[10px] font-normal text-[#6E7681]">
                            AIQX
                          </span>
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-150 ${
                            isOpen ? 'rotate-180 text-[#F5A623]' : 'text-[#5C6678]'
                          }`}
                        />
                      </div>
                    </button>

                    {/* Expanded Distribution Trace */}
                    {isOpen && (
                      <div className="bg-[#0B0E11] border-t border-[#1A202D] px-5 sm:px-8 py-4 space-y-3.5">
                        {/* Disciplined Hairline Distribution Bar */}
                        {ev.legs.length > 0 && (
                          <div className="h-[3px] w-full rounded-full overflow-hidden flex gap-[2px] bg-[#161C27]">
                            {ev.legs.map((leg, i) => (
                              <span
                                key={`${leg.role}-${leg.recipientId ?? leg.recipientType}-${i}`}
                                style={{ width: `${Math.max((leg.amount / totalDenom) * 100, 3)}%` }}
                                title={`${leg.role}: ${leg.amount.toLocaleString()} AIQX`}
                                className={`h-full rounded-full ${getLegVisual(leg).bar}`}
                              />
                            ))}
                          </div>
                        )}

                        {/* Recipient Breakdown (clean tabular rows, zero dots) */}
                        {ev.legs.length === 0 ? (
                          <div className="text-[11px] text-[#7D8590]">
                            No distribution records available for this transaction.
                          </div>
                        ) : (
                          <div className="divide-y divide-[#171D28]">
                            {ev.legs.map((leg, i) => {
                              const visual = getLegVisual(leg);
                              const canInspect =
                                leg.recipientType === 'member' &&
                                Boolean(leg.recipientId && onPreviewMemberId);

                              return (
                                <div
                                  key={`${leg.role}-${leg.recipientId ?? leg.recipientType}-${i}`}
                                  className="py-2 flex items-center justify-between gap-4 text-[11px]"
                                >
                                  <div className="flex items-center gap-4 min-w-0">
                                    <div className="w-28 sm:w-32 shrink-0 truncate">
                                      {canInspect ? (
                                        <button
                                          type="button"
                                          onClick={() => onPreviewMemberId?.(leg.recipientId!)}
                                          className="font-mono font-semibold text-white hover:text-[#F5A623] transition-colors cursor-pointer tabular-nums"
                                        >
                                          ID {leg.recipientId}
                                        </button>
                                      ) : (
                                        <span className="font-mono font-medium text-[#C9D1D9]">
                                          {leg.recipientType === 'treasury'
                                            ? 'Treasury'
                                            : leg.recipientType === 'pool'
                                            ? leg.role
                                            : leg.recipientWallet
                                            ? formatAddress(leg.recipientWallet, 4)
                                            : 'Reserve'}
                                        </span>
                                      )}
                                    </div>

                                    {leg.recipientType !== 'pool' && (
                                      <span className="text-[#7D8590] truncate">{leg.role}</span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                                    <span className={`font-semibold ${visual.amountText}`}>
                                      +{leg.amount.toLocaleString()}
                                    </span>
                                    <span className="text-[#6E7681] w-9 text-right">
                                      {leg.percentage}%
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Trace Footer */}
                        <div className="pt-2.5 border-t border-[#171D28] flex flex-wrap items-center justify-between gap-3 text-[11px]">
                          <div className="font-mono tabular-nums text-[#7D8590]">
                            Total{' '}
                            <span className="text-white font-semibold">
                              {ev.totalAmount.toLocaleString()} AIQX
                            </span>
                          </div>

                          <div className="flex items-center gap-4 text-[#8B949E]">
                            <button
                              type="button"
                              onClick={() => handleCopy(ev.sourceWallet)}
                              className="inline-flex items-center gap-1 min-w-[66px] whitespace-nowrap hover:text-white transition-colors cursor-pointer"
                            >
                              {copiedWallet === ev.sourceWallet ? (
                                <>
                                  <Check className="w-3 h-3 text-[#F5A623]" />
                                  <span className="text-[#F5A623]">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Wallet</span>
                                </>
                              )}
                            </button>

                            {hasTx && (
                              <a
                                href={getExplorerUrl(ev.txSignature, 'tx', config.network)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 hover:text-white transition-colors"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Explorer</span>
                              </a>
                            )}

                            {ev.sourceUserId && onPreviewMemberId && (
                              <button
                                type="button"
                                onClick={() => onPreviewMemberId(ev.sourceUserId!)}
                                className="inline-flex items-center gap-0.5 text-[#F5A623] hover:text-amber-300 transition-colors cursor-pointer font-medium"
                              >
                                <span>View ID {ev.sourceUserId}</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {tracePagination?.hasMore && (
                <div className="px-5 sm:px-8 py-3 bg-[#0B0E11]/60">
                  <button
                    type="button"
                    onClick={handleLoadMoreTraces}
                    disabled={loadingMoreTraces}
                    className="w-full py-2 rounded-lg bg-[#11161E] hover:bg-[#171D28] border border-[#1E2533] text-xs font-medium text-[#C9D1D9] hover:text-white transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  >
                    {loadingMoreTraces && <RefreshCw className="w-3 h-3 animate-spin" />}
                    <span>
                      {loadingMoreTraces
                        ? 'Loading…'
                        : `Load more (${(tracePagination.total - traceEvents.length).toLocaleString()} remaining)`}
                    </span>
                  </button>
                </div>
              )}
              </div>
            )}
          </div>
        </div>
        </div>
      </section>
    </div>
  );
};
