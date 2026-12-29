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
  AlertCircle,
} from 'lucide-react';
import tiersWave from '../assets/images/aiqx_tiers_wave_1798226207406.jpg';
import { AppConfig, formatAddress, getExplorerUrl, isLikelySolanaSignature } from '../lib/solana';
import { UserRecord } from '../lib/referral-engine';
import { GROWTH_TIERS, getGrowthTier, getMissingPrerequisiteTier } from '../lib/tiers';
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
  user: UserRecord | null;
  selectedLevel: number;
  onSelectLevel: (level: number) => void;
  onActivateTier: (tierConfig: { level: number; entryFee: number }) => Promise<void> | void;
  onOpenJoin?: () => void;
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
  onSelectLevel,
  onActivateTier,
  onOpenJoin,
  onPreviewMemberId,
  onBack,
  isActivating = false,
  isReadOnly = false,
}) => {
  const isGuestMode = !user;
  const memberId = user?.id ?? null;
  const slotCacheKey = memberId ? `slot:${memberId}:${selectedLevel}` : '';
  const [detail, setDetail] = useState<TierDetailResponse | null>(() =>
    user?.id ? getFastCache<TierDetailResponse>(`slot:${user.id}:${selectedLevel}`, 180_000) : null
  );
  const [loading, setLoading] = useState(false);
  const [loadingMoreTraces, setLoadingMoreTraces] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showError, showWarning } = useToast();
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const prevLevelRef = useRef<number>(selectedLevel);
  const [slideDir, setSlideDir] = useState<'next' | 'prev' | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    lockedAxis: 'x' | 'y' | null;
  }>({ active: false, pointerId: null, startX: 0, startY: 0, lockedAxis: null });

  const currentTierIndex = Math.max(
    0,
    GROWTH_TIERS.findIndex((t) => t.level === selectedLevel)
  );
  const prevTier = currentTierIndex > 0 ? GROWTH_TIERS[currentTierIndex - 1] : null;
  const nextTier =
    currentTierIndex < GROWTH_TIERS.length - 1 ? GROWTH_TIERS[currentTierIndex + 1] : null;
  const userActiveLevels = user && Array.isArray(user.activeLevels) ? user.activeLevels : [];

  useEffect(() => {
    if (prevLevelRef.current !== selectedLevel) {
      setSlideDir(selectedLevel > prevLevelRef.current ? 'next' : 'prev');
      prevLevelRef.current = selectedLevel;
    }
  }, [selectedLevel]);

  const goToTierLevel = useCallback(
    (level: number) => {
      if (level === selectedLevel) return;
      if (level < 1 || level > GROWTH_TIERS.length) return;
      setSlideDir(level > selectedLevel ? 'next' : 'prev');
      prevLevelRef.current = level;
      onSelectLevel(level);
    },
    [onSelectLevel, selectedLevel]
  );

  const handleBannerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    pointerStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lockedAxis: null,
    };
  };

  const handleBannerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;

    if (!state.lockedAxis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        state.active = false;
        state.pointerId = null;
        return;
      }
      state.lockedAxis = 'x';
      setIsDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic pointers
      }
    }

    const atStart = currentTierIndex === 0 && dx > 0;
    const atEnd = currentTierIndex === GROWTH_TIERS.length - 1 && dx < 0;
    const dampened = atStart || atEnd ? dx * 0.22 : Math.max(-110, Math.min(110, dx * 0.85));
    setDragOffsetX(dampened);
  };

  const finishBannerPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const rawDx = e.clientX - state.startX;
    const wasHorizontal = state.lockedAxis === 'x';

    pointerStateRef.current = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      lockedAxis: null,
    };
    setIsDragging(false);
    setDragOffsetX(0);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (wasHorizontal && Math.abs(rawDx) >= 48) {
      if (rawDx < 0 && nextTier) {
        goToTierLevel(nextTier.level);
      } else if (rawDx > 0 && prevTier) {
        goToTierLevel(prevTier.level);
      }
    }
  };

  const handleBannerKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    if (e.key === 'ArrowRight' && nextTier) {
      e.preventDefault();
      goToTierLevel(nextTier.level);
    } else if (e.key === 'ArrowLeft' && prevTier) {
      e.preventDefault();
      goToTierLevel(prevTier.level);
    }
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const activeTier = getGrowthTier(selectedLevel);
  const localUnlocked = !isGuestMode && userActiveLevels.includes(selectedLevel);

  const fetchTierDetail = useCallback(async () => {
    if (!memberId || !slotCacheKey) {
      setDetail(null);
      setLoading(false);
      setError(null);
      return;
    }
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
    if (!memberId || loadingMoreTraces || !detail?.tracePagination?.hasMore) return;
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

  const tierData = !isGuestMode && detail?.slot?.level === selectedLevel ? detail.slot : undefined;
  const isUnlocked = !isGuestMode && (tierData?.isUnlocked ?? localUnlocked);
  const missingPrereqTier = !isGuestMode && !isUnlocked
    ? getMissingPrerequisiteTier(userActiveLevels, selectedLevel)
    : null;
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

  const slideAnimClass =
    !isDragging && slideDir === 'next'
      ? 'aiqx-slide-from-right'
      : !isDragging && slideDir === 'prev'
      ? 'aiqx-slide-from-left'
      : '';
  const bgPanPercent = 18 + currentTierIndex * 16;

  return (
    <div className="py-2 sm:py-3 space-y-5 sm:space-y-6">
      {/* 1. STANDALONE SCULPTURAL HEADER (Swipeable carousel + integrated 5-tier slide bar) */}
      <section
        tabIndex={0}
        onKeyDown={handleBannerKeyDown}
        aria-label={`${activeTier.name} tier overview. Swipe or use arrow keys to change tiers.`}
        className="relative rounded-3xl bg-[#0B0E11] border border-white/[0.08] shadow-[0_14px_44px_rgba(0,0,0,0.42)] overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
      >
        <div
          onPointerDown={handleBannerPointerDown}
          onPointerMove={handleBannerPointerMove}
          onPointerUp={finishBannerPointer}
          onPointerCancel={finishBannerPointer}
          className={`relative h-[196px] sm:h-[224px] flex flex-col justify-between p-5 sm:p-8 touch-pan-y select-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <img
            src={tiersWave}
            alt="AIQX growth architecture"
            referrerPolicy="no-referrer"
            style={{
              objectPosition: `${bgPanPercent}% center`,
            }}
            className="absolute inset-0 w-full h-full object-cover opacity-100 pointer-events-none select-none transition-[object-position] duration-500 ease-out"
          />
          {/* Subtle left-only gradient so the 5 gold-edged pillars stay vivid and unobstructed */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#0B0E11]/88 via-[#0B0E11]/38 to-transparent"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0B0E11]/85 to-transparent"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#0B0E11]/60 to-transparent"
          />

          {/* Top Row: Back Icon (left) | Prev/Next Slide Chevrons + Small Reload Icon (right) */}
          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back to Dashboard"
                  title="Back"
                  className="w-9 h-9 rounded-xl bg-[#0B0E11]/70 hover:bg-[#171D27] backdrop-blur-md border border-white/[0.12] hover:border-white/[0.24] text-[#E6EDF3] hover:text-white inline-flex items-center justify-center transition-all duration-150 cursor-pointer shrink-0 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                </button>
              )}
              {!isGuestMode && upline1?.id && (
                <button
                  type="button"
                  onClick={() => onPreviewMemberId?.(upline1.id!)}
                  className="text-xs font-mono text-[#C9D1D9]/90 hover:text-[#F5A623] transition-colors cursor-pointer whitespace-nowrap truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 rounded"
                >
                  Upline ID {upline1.id}
                </button>
              )}
            </div>
          </div>

          {/* Bottom Row: Sliding Active/Locked + Tier Title | Sequential Action */}
          <div className="relative z-10 flex items-end justify-between gap-4">
            <div
              key={selectedLevel}
              style={{
                transform: isDragging ? `translate3d(${dragOffsetX}px, 0, 0)` : undefined,
              }}
              className={`min-w-0 flex flex-col gap-1.5 ${slideAnimClass}`}
            >
              <span
                className={
                  isGuestMode
                    ? selectedLevel === 1
                      ? 'text-xs font-semibold tracking-wide text-[#F5A623] leading-none'
                      : 'text-xs font-medium tracking-wide text-[#9AA4B2] leading-none'
                    : isUnlocked
                    ? 'text-xs font-semibold tracking-wide text-[#F5A623] leading-none'
                    : 'text-xs font-medium tracking-wide text-[#9AA4B2] leading-none'
                }
              >
                {isGuestMode
                  ? selectedLevel === 1
                    ? 'Start'
                    : prevTier
                    ? `Unlock ${prevTier.name} first`
                    : 'Locked'
                  : isUnlocked
                  ? 'Active'
                  : missingPrereqTier
                  ? `Unlock ${missingPrereqTier.name} first`
                  : 'Locked'}
              </span>
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-white leading-none truncate">
                {activeTier.name}
              </h1>
            </div>

            {isGuestMode ? (
              selectedLevel === 1 ? (
                onOpenJoin && (
                  <button
                    type="button"
                    onClick={onOpenJoin}
                    className="h-10 sm:h-11 px-4 sm:px-6 rounded-xl bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] text-xs font-bold shadow-[0_8px_24px_rgba(245,166,35,0.28)] inline-flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0E11]"
                  >
                    <span>Start · {activeTier.entryFee.toLocaleString()} AIQX</span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => goToTierLevel(1)}
                  className="h-10 sm:h-11 px-4 sm:px-5 rounded-xl bg-[#171D27]/90 hover:bg-[#222B3B] border border-white/[0.14] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
                >
                  <Lock className="w-3.5 h-3.5 text-[#F5A623] shrink-0" />
                  <span>Start with Starter</span>
                </button>
              )
            ) : !isUnlocked && !isReadOnly ? (
              missingPrereqTier ? (
                <button
                  type="button"
                  onClick={() => goToTierLevel(missingPrereqTier.level)}
                  className="h-10 sm:h-11 px-4 sm:px-5 rounded-xl bg-[#171D27]/90 hover:bg-[#222B3B] border border-white/[0.14] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
                >
                  <Lock className="w-3.5 h-3.5 text-[#F5A623] shrink-0" />
                  <span className="sm:hidden">{missingPrereqTier.name} first</span>
                  <span className="hidden sm:inline">
                    Unlock {missingPrereqTier.name} first
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isActivating}
                  onClick={() =>
                    onActivateTier({ level: activeTier.level, entryFee: activeTier.entryFee })
                  }
                  className="h-10 sm:h-11 px-4 sm:px-6 rounded-xl bg-[#F5A623] hover:bg-[#E59917] disabled:opacity-50 text-[#0B0E11] text-xs font-bold shadow-[0_8px_24px_rgba(245,166,35,0.28)] inline-flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0E11]"
                >
                  {isActivating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span className="sm:hidden">Unlock</span>
                      <span className="hidden sm:inline">
                        Unlock {activeTier.entryFee.toLocaleString()} AIQX
                      </span>
                    </>
                  )}
                </button>
              )
            ) : null}
          </div>
        </div>

        {/* Integrated Sliding 5-Tier Switcher Bar (Tap or slide between Starter → Founder) */}
        <div
          role="tablist"
          aria-label="Growth tiers"
          className="relative grid grid-cols-5 bg-[#0D1118] border-t border-white/[0.06]"
        >
          {/* Smooth sliding gold active indicator */}
          <span
            aria-hidden="true"
            style={{
              width: `${100 / GROWTH_TIERS.length}%`,
              transform: `translate3d(${currentTierIndex * 100}%, 0, 0)`,
            }}
            className="pointer-events-none absolute top-0 left-0 h-[2px] bg-[#F5A623] shadow-[0_0_12px_rgba(245,166,35,0.65)] transition-transform duration-300 ease-out"
          />

          {GROWTH_TIERS.map((tier) => {
            const isSelected = tier.level === selectedLevel;
            const tierUnlocked = userActiveLevels.includes(tier.level);

            return (
              <button
                key={tier.level}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => goToTierLevel(tier.level)}
                className={`relative h-11 px-1.5 sm:px-3 inline-flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F5A623]/60 ${
                  isSelected
                    ? 'bg-[#F5A623]/[0.08] text-white'
                    : tierUnlocked
                    ? 'text-[#C9D1D9] hover:text-white hover:bg-white/[0.03]'
                    : 'text-[#6E7681] hover:text-[#C9D1D9] hover:bg-white/[0.03]'
                }`}
              >
                <span className="truncate">{tier.name}</span>
                {tierUnlocked ? (
                  <Check
                    className={`hidden sm:inline w-3 h-3 shrink-0 ${
                      isSelected ? 'text-[#F5A623]' : 'text-[#F5A623]/70'
                    }`}
                    strokeWidth={2.6}
                  />
                ) : (
                  <Lock
                    className="hidden sm:inline w-2.5 h-2.5 shrink-0 opacity-60"
                    strokeWidth={2.2}
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {isGuestMode ? (
        <>
          {/* GUEST START VIEW: Public tier specs only — never displays ID 1 or private member data */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
              <div className="text-xs font-medium text-[#8B949E]">Entry</div>
              <div className="mt-2 flex items-center gap-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-white leading-none">
                <img src="/aiqx-logo.png" alt="AIQX" className="w-5 h-5 object-contain shrink-0" />
                <span>{activeTier.entryFee.toLocaleString()}</span>
              </div>
            </div>
            <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
              <div className="text-xs font-medium text-[#8B949E]">Direct</div>
              <div className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-emerald-400 leading-none">
                +{activeTier.directReward.toLocaleString()}
              </div>
            </div>
            <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
              <div className="text-xs font-medium text-[#8B949E]">2nd Circle</div>
              <div className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-white leading-none">
                +{activeTier.secondCircleReward.toLocaleString()}
              </div>
            </div>
            <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
              <div className="text-xs font-medium text-[#8B949E]">3rd Circle</div>
              <div className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-[#C9D1D9] leading-none">
                +{activeTier.thirdCircleReward.toLocaleString()}
              </div>
            </div>
          </div>

          <section className="rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_10px_32px_rgba(0,0,0,0.24)] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="space-y-1.5 max-w-lg">
              <h2 className="text-base font-bold text-white">
                {selectedLevel === 1
                  ? 'Begin with Starter'
                  : `Unlock ${prevTier?.name || 'Starter'} first`}
              </h2>
              <p className="text-xs sm:text-sm text-[#8B949E] leading-relaxed">
                Tiers unlock strictly in order —{' '}
                <span className="text-[#C9D1D9] font-medium">
                  Starter → Builder → Leader → Partner → Founder
                </span>
                . Join to activate your personal account and track live spots and payouts.
              </p>
            </div>

            {onOpenJoin && (
              <button
                type="button"
                onClick={onOpenJoin}
                className="h-11 px-6 rounded-xl bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] text-xs font-bold shadow-[0_8px_24px_rgba(245,166,35,0.24)] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98]"
              >
                <span>Join Starter · 100 AIQX</span>
              </button>
            )}
          </section>
        </>
      ) : (
        <>
          {/* Error Banner */}
          {error && (
        <div
          role="alert"
          className="aiqx-popover-in relative overflow-hidden rounded-2xl px-4 py-3 bg-[#0F131A]/95 backdrop-blur-xl border border-rose-500/25 shadow-[0_16px_40px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.05)] flex items-center justify-between gap-3 text-xs"
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-rose-400" />
            </span>
            <span className="text-[#E6EDF3] truncate">{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchTierDetail}
            className="h-8 px-3.5 rounded-xl bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] font-bold transition-colors cursor-pointer shrink-0 active:scale-[0.97]"
          >
            Retry
          </button>
        </div>
      )}

      {/* 2. STANDALONE 4-COLUMN KPI CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Direct</div>
          <div className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-white leading-none">
            {isInitialLoad ? '—' : directPartnersCount.toLocaleString()}
          </div>
        </div>
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Recycles</div>
          <div className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-white leading-none">
            {isInitialLoad ? '—' : completedCycles.toLocaleString()}
          </div>
        </div>
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Pass-ups</div>
          <div className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-white leading-none">
            {isInitialLoad ? '—' : passupCount.toLocaleString()}
          </div>
        </div>
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Earned</div>
          <div className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-[#F5A623] leading-none truncate">
            {isInitialLoad
              ? '—'
              : `${totalEarned.toLocaleString(undefined, { maximumFractionDigits: 1 })}`}
            {!isInitialLoad && (
              <span className="ml-1 text-xs font-normal text-[#8B949E]">AIQX</span>
            )}
          </div>
        </div>
      </div>

      {/* 3. STANDALONE CYCLE POSITIONS PANEL */}
      <section className="rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_10px_32px_rgba(0,0,0,0.24)] px-5 sm:px-8 py-6 sm:py-8 min-h-[144px] flex flex-col items-center justify-center gap-4">
        <div className={`w-full mx-auto ${getPositionMaxWidth(capacity)}`}>
          <div className={`grid ${getPositionGridClass(capacity)} gap-2.5 sm:gap-3`}>
            {isInitialLoad
              ? Array.from({ length: capacity }, (_, i) => (
                  <div
                    key={i}
                    className="h-[80px] rounded-xl bg-[#171E29] animate-pulse"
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
                        className={`group h-[80px] rounded-xl px-3 py-2.5 flex flex-col justify-between text-left transition-all duration-150 ${
                          isRenewal
                            ? 'bg-[#1D180F] border border-[#F5A623]/45 hover:border-[#F5A623] hover:bg-[#241D11]'
                            : 'bg-[#171F2C] border border-white/[0.08] hover:border-[#F5A623]/55 hover:bg-[#1D2737]'
                        } ${clickable ? 'cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60' : 'cursor-default'}`}
                      >
                        <div className="flex items-center justify-between gap-1 font-mono text-[10px] leading-none">
                          <span className={isRenewal ? 'text-[#F5A623] font-medium' : 'text-[#7D8590]'}>
                            {isRenewal ? 'Renew' : ''}
                          </span>
                          <span className={`font-semibold tabular-nums ${Number(occ.rewardEarned || 0) > 0 ? 'text-[#F5A623]' : 'text-[#7D8590]'}`}>
                            +{Number(occ.rewardEarned || 0).toLocaleString()}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-sm font-bold tracking-tight text-white tabular-nums leading-none group-hover:text-[#F5A623] transition-colors">
                            ID {occ.userId}
                          </span>
                          {clickable && (
                            <ArrowUpRight className="w-3.5 h-3.5 text-[#5C6678] group-hover:text-[#F5A623] transition-colors shrink-0" />
                          )}
                        </div>

                        <TierBars activeLevels={activeLevels} showCount />
                      </button>
                    );
                  }

                  return (
                    <div
                      key={pos}
                      className={`h-[80px] rounded-xl px-3 py-2.5 flex flex-col items-center justify-center gap-1 select-none ${
                        isRenewal
                          ? 'bg-[#15120C] border border-[#3D311D] text-[#A98648]'
                          : 'bg-[#0C1016] border border-white/[0.04] text-[#566073]'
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
      </section>

      {/* 4. STANDALONE MEMBERS & PAYOUTS LEDGER */}
      <section className="rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_10px_32px_rgba(0,0,0,0.24)] overflow-hidden flex flex-col">
        <div className="px-5 sm:px-8 py-4 flex items-center justify-between border-b border-white/[0.06]">
          <h2 className="text-sm font-semibold text-white">Members &amp; Payouts</h2>
          <span className="font-mono text-xs tabular-nums text-[#8B949E]">
            {isInitialLoad
              ? '—'
              : (tracePagination?.total ?? traceEvents.length).toLocaleString()}
          </span>
        </div>

        <div className="h-[340px] overflow-y-auto">
          {isInitialLoad ? (
            <div className="divide-y divide-white/[0.05]">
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
      </section>
        </>
      )}
    </div>
  );
};
