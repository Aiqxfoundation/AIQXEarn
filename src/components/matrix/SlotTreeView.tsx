import React, { FC, useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Users,
  Repeat,
  Loader2,
  ArrowUpRight,
  Lock,
  AlertCircle,
} from 'lucide-react';
import {
  MatrixSlotConfig,
  MATRIX_SLOTS_CONFIG,
  UserRecord,
} from '../../lib/referral-engine';
import { AppConfig } from '../../lib/solana';

interface SlotSummary {
  level: number;
  totalPackageFee: number;
  capacity: number;
  isUnlocked: boolean;
  completedCycles: number;
  partnersCount: number;
  totalEarned: number;
}

interface SlotDetail {
  level: number;
  isUnlocked: boolean;
  completedCycles: number;
  currentCycle: number;
  capacity: number;
  filledCount: number;
  partnersCount: number;
  totalEarned: number;
}

interface SlotTreeViewProps {
  config: AppConfig;
  user: UserRecord;
  slotLevel: number;
  onSelectSlotLevel: (level: number) => void;
  onBackToDashboard: () => void;
  onActivateSlot?: (slotConfig: MatrixSlotConfig) => void;
  onPreviewMemberId?: (id: number) => void;
  isActivating?: boolean;
  baseTokenPriceUsd?: number;
  totalEarnings?: number;
}

/**
 * Clean 3-position visual cycle nodes connected by a subtle hairline track.
 * Strictly zero text or badges inside/over the circles.
 */
const MatrixCycleNodes: FC<{
  filledCount: number;
  isUnlocked: boolean;
  compact?: boolean;
}> = ({ filledCount, isUnlocked, compact = false }) => {
  const safeFilled = Math.max(0, Math.min(3, filledCount));
  const nodeSize = compact ? 'w-8 h-8' : 'w-16 h-16 sm:w-[74px] sm:h-[74px]';
  const gap = compact ? 'gap-3.5' : 'gap-8 sm:gap-12';

  return (
    <div className="relative flex items-center justify-center py-4 sm:py-6">
      {/* Subtle connecting rail behind nodes */}
      <div
        aria-hidden="true"
        className={`absolute left-1/2 -translate-x-1/2 h-px ${
          compact ? 'w-[104px]' : 'w-[196px] sm:w-[248px]'
        } ${isUnlocked ? 'bg-[#2B3548]' : 'bg-[#1A2230]'}`}
      />

      <div className={`relative z-10 flex items-center justify-center ${gap}`}>
        {[1, 2, 3].map((idx) => {
          const isFilled = isUnlocked && idx <= safeFilled;
          return (
            <div
              key={idx}
              className={`${nodeSize} rounded-full transition-all duration-200 flex items-center justify-center ${
                isFilled
                  ? 'bg-[#F5A623] ring-4 ring-[#F5A623]/15'
                  : isUnlocked
                  ? 'bg-[#0B0E11] border border-[#2B3548]'
                  : 'bg-[#0B0E11] border border-[#1A2230]'
              }`}
            >
              {isFilled && (
                <div
                  className={`${
                    compact ? 'w-2.5 h-2.5' : 'w-4 h-4'
                  } rounded-full bg-[#0B0E11]/25`}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const SlotTreeView: FC<SlotTreeViewProps> = ({
  user,
  slotLevel,
  onSelectSlotLevel,
  onBackToDashboard,
  onActivateSlot,
  onPreviewMemberId,
  isActivating = false,
  baseTokenPriceUsd = 0,
}) => {
  const [viewMode, setViewMode] = useState<'detail' | 'grid'>('detail');
  const [allSlotsSummary, setAllSlotsSummary] = useState<SlotSummary[]>([]);
  const [slotData, setSlotData] = useState<SlotDetail | null>(null);
  const [uplineId, setUplineId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const activeLevels = user.activeLevels || [];
  const slotConfig: MatrixSlotConfig =
    MATRIX_SLOTS_CONFIG.find((s) => s.level === slotLevel) || MATRIX_SLOTS_CONFIG[0];
  const isUnlocked = activeLevels.includes(slotConfig.level);
  const isNextInLine =
    !isUnlocked &&
    (slotConfig.level === 1 || activeLevels.includes(slotConfig.level - 1));

  const fetchSlotData = useCallback(async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const rootIdOrWallet = user.id ? String(user.id) : user.wallet;
      if (!rootIdOrWallet) {
        setSlotData(null);
        setAllSlotsSummary([]);
        setIsLoading(false);
        return;
      }
      const res = await fetch(
        `/api/matrix/slot-detail?id=${encodeURIComponent(rootIdOrWallet)}&level=${slotLevel}`
      );
      const data = await res.json();
      if (res.ok && data?.success) {
        if (Array.isArray(data.allSlotsSummary)) setAllSlotsSummary(data.allSlotsSummary);
        if (data.slot) setSlotData(data.slot);
        setUplineId(data.uplines?.upline1?.id ?? user.sponsorId ?? null);
      } else {
        setFetchError(data?.error || 'Unable to load slot data.');
      }
    } catch {
      setFetchError('Unable to reach server.');
    } finally {
      setIsLoading(false);
    }
  }, [user.id, user.wallet, user.sponsorId, slotLevel]);

  useEffect(() => {
    fetchSlotData();
  }, [fetchSlotData]);

  // Keyboard navigation for levels (ArrowLeft / ArrowRight)
  useEffect(() => {
    if (viewMode !== 'detail') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && slotLevel > 1) onSelectSlotLevel(slotLevel - 1);
      if (e.key === 'ArrowRight' && slotLevel < 5) onSelectSlotLevel(slotLevel + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, slotLevel, onSelectSlotLevel]);

  // Strictly real server figures (zero fabricated defaults)
  const summary = allSlotsSummary.find((s) => s.level === slotLevel);
  const partnersCount = slotData?.level === slotLevel ? slotData.partnersCount : summary?.partnersCount ?? 0;
  const completedCycles = slotData?.level === slotLevel ? slotData.completedCycles : summary?.completedCycles ?? 0;
  const currentCycle =
    slotData?.level === slotLevel && slotData.currentCycle
      ? slotData.currentCycle
      : completedCycles + 1;
  const totalEarnedAiqx = slotData?.level === slotLevel ? slotData.totalEarned : summary?.totalEarned ?? 0;
  const filledCount =
    slotData?.level === slotLevel
      ? Math.min(3, Math.max(0, slotData.filledCount))
      : 0;
  const hasUsdPrice = Number.isFinite(baseTokenPriceUsd) && baseTokenPriceUsd > 0;
  const totalEarnedUsd = hasUsdPrice && totalEarnedAiqx > 0
    ? (totalEarnedAiqx * baseTokenPriceUsd).toFixed(2)
    : null;

  return (
    <div className="max-w-6xl mx-auto py-2 space-y-6 select-none">
      {/* Top Toolbar: Back · Level Selector · View Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#8B949E] hover:text-white hover:bg-[#11161E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Dashboard</span>
        </button>

        {/* Segmented 5-Level Selector */}
        <div
          role="tablist"
          aria-label="Matrix Levels"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#11161E] border border-[#1E2533]"
        >
          {MATRIX_SLOTS_CONFIG.map((sc) => {
            const active = sc.level === slotLevel;
            const unlocked = activeLevels.includes(sc.level);
            return (
              <button
                key={sc.level}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  onSelectSlotLevel(sc.level);
                  setViewMode('detail');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-mono tabular-nums font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#F5A623] text-[#0B0E11]'
                    : unlocked
                    ? 'text-[#E6EDF3] hover:bg-[#1A2230]'
                    : 'text-[#6E7681] hover:text-[#C9D1D9] hover:bg-[#1A2230]/60'
                }`}
              >
                L{sc.level}
              </button>
            );
          })}
        </div>

        {/* View Toggle */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#11161E] border border-[#1E2533] shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('detail')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'detail'
                ? 'bg-[#1D2533] text-white'
                : 'text-[#8B949E] hover:text-white'
            }`}
          >
            Slot
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'grid'
                ? 'bg-[#1D2533] text-white'
                : 'text-[#8B949E] hover:text-white'
            }`}
          >
            All 5
          </button>
        </div>
      </div>

      {/* Inline error notice only if request fails */}
      {fetchError && (
        <div
          role="alert"
          className="aiqx-popover-in relative overflow-hidden max-w-xl mx-auto px-4 py-3 rounded-2xl bg-[#0F131A]/95 backdrop-blur-xl border border-rose-500/25 shadow-[0_16px_40px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.05)] flex items-center justify-between gap-3 text-xs"
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-rose-400" />
            </span>
            <span className="text-[#E6EDF3] truncate">{fetchError}</span>
          </div>
          <button
            type="button"
            onClick={fetchSlotData}
            className="h-8 px-3.5 rounded-xl bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] font-bold transition-colors cursor-pointer shrink-0 active:scale-[0.97]"
          >
            Retry
          </button>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════
          DETAIL VIEW: Focused Single Slot Stage
         ══════════════════════════════════════════════════════════════════ */}
      {viewMode === 'detail' && (
        <div className="max-w-2xl mx-auto pt-2 sm:pt-4 space-y-5">
          {/* Quiet unboxed upline line above card (ID never printed on card) */}
          <div className="flex items-center justify-center min-h-[20px] text-xs font-mono text-[#8B949E]">
            {uplineId !== null ? (
              <button
                type="button"
                onClick={() => onPreviewMemberId?.(uplineId)}
                className="inline-flex items-center gap-1.5 hover:text-[#F5A623] transition-colors cursor-pointer"
              >
                <span>Upline</span>
                <span aria-hidden="true" className="text-[#484F58]">·</span>
                <span className="text-[#E6EDF3] font-semibold tabular-nums">ID {uplineId}</span>
              </button>
            ) : (
              <span className="text-[#6E7681]">Genesis Root</span>
            )}
          </div>

          {/* Center Stage: Prev Arrow · Slot Card · Next Arrow */}
          <div className="flex items-center justify-center gap-3 sm:gap-5">
            <button
              type="button"
              onClick={() => slotLevel > 1 && onSelectSlotLevel(slotLevel - 1)}
              disabled={slotLevel <= 1}
              aria-label="Previous level"
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                slotLevel > 1
                  ? 'bg-[#11161E] border-[#1E2533] text-[#E6EDF3] hover:border-[#F5A623]/60 hover:text-[#F5A623] cursor-pointer'
                  : 'border-transparent text-transparent pointer-events-none'
              }`}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            {/* Primary Slot Card — AIQX Obsidian & Gold Theme */}
            <div
              className={`w-full max-w-[460px] rounded-2xl p-6 sm:p-8 flex flex-col justify-between min-h-[340px] sm:min-h-[360px] transition-colors border relative overflow-hidden ${
                isUnlocked
                  ? 'bg-[#11161E] border-[#F5A623]/35'
                  : 'bg-[#0D1117] border-[#1E2533]'
              }`}
            >
              {/* Subtle top gold hairline sheen for unlocked levels */}
              {isUnlocked && (
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F5A623]/70 to-transparent"
                />
              )}

              {/* Card Header: Level | Package Fee */}
              <div className="flex items-center justify-between gap-4">
                <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Lvl {slotConfig.level}
                </span>

                <div className="inline-flex items-center gap-2">
                  <img
                    src="/aiqx-logo.png"
                    alt="AIQX"
                    className={`w-6 h-6 rounded-full object-cover shrink-0 ${
                      isUnlocked ? '' : 'opacity-50 grayscale'
                    }`}
                  />
                  <span
                    className={`text-xl sm:text-2xl font-mono tabular-nums font-bold ${
                      isUnlocked ? 'text-[#F5A623]' : 'text-[#6E7681]'
                    }`}
                  >
                    {slotConfig.totalPackageFee.toLocaleString()} AIQX
                  </span>
                </div>
              </div>

              {/* Center: 3 Clean Matrix Nodes (Zero Text Inside/Over Nodes) */}
              <div className="my-auto py-4">
                {isLoading && !slotData ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader2 className="w-6 h-6 animate-spin text-[#F5A623]" />
                  </div>
                ) : (
                  <MatrixCycleNodes filledCount={filledCount} isUnlocked={isUnlocked} />
                )}
              </div>

              {/* Bottom Corner Strip: Network Members · Recycles · Earned Amount */}
              <div className="grid grid-cols-3 items-center pt-5 border-t border-[#1E2533]">
                <div
                  className="inline-flex items-center gap-2 font-mono tabular-nums"
                  title="Network members"
                >
                  <Users className={`w-4 h-4 ${isUnlocked ? 'text-[#8B949E]' : 'text-[#484F58]'}`} />
                  <span
                    className={`text-lg sm:text-xl font-bold ${
                      isUnlocked ? 'text-white' : 'text-[#6E7681]'
                    }`}
                  >
                    {partnersCount}
                  </span>
                </div>

                <div
                  className="inline-flex items-center justify-center gap-2 font-mono tabular-nums border-x border-[#1E2533]"
                  title="Recycles"
                >
                  <Repeat className={`w-4 h-4 ${isUnlocked ? 'text-[#8B949E]' : 'text-[#484F58]'}`} />
                  <span
                    className={`text-lg sm:text-xl font-bold ${
                      isUnlocked ? 'text-white' : 'text-[#6E7681]'
                    }`}
                  >
                    {completedCycles}
                  </span>
                </div>

                <div className="text-right font-mono tabular-nums">
                  <div
                    className={`text-base sm:text-lg font-bold leading-tight ${
                      isUnlocked ? 'text-emerald-400' : 'text-[#6E7681]'
                    }`}
                  >
                    +{totalEarnedAiqx.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-[#6E7681] mt-0.5">
                    {totalEarnedUsd ? `≈ $${totalEarnedUsd}` : 'AIQX'}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => slotLevel < 5 && onSelectSlotLevel(slotLevel + 1)}
              disabled={slotLevel >= 5}
              aria-label="Next level"
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                slotLevel < 5
                  ? 'bg-[#11161E] border-[#1E2533] text-[#E6EDF3] hover:border-[#F5A623]/60 hover:text-[#F5A623] cursor-pointer'
                  : 'border-transparent text-transparent pointer-events-none'
              }`}
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Quiet Cycle Indicator & Contextual Upgrade Action */}
          <div className="flex flex-col items-center gap-3 pt-1">
            {isUnlocked ? (
              <div className="text-xs font-mono tabular-nums text-[#8B949E]">
                Cycle <span className="text-white font-semibold">#{currentCycle}</span>
              </div>
            ) : isNextInLine && onActivateSlot ? (
              <div className="w-full max-w-[460px]">
                <button
                  type="button"
                  onClick={() => onActivateSlot(slotConfig)}
                  disabled={isActivating}
                  className="w-full py-3.5 px-6 rounded-xl bg-[#F5A623] hover:bg-[#e59917] disabled:opacity-60 text-[#0B0E11] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {isActivating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Activating Level {slotConfig.level}…</span>
                    </>
                  ) : (
                    <>
                      <span>Upgrade · {slotConfig.totalPackageFee.toLocaleString()} AIQX</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-xs text-[#6E7681]">
                <Lock className="w-3.5 h-3.5" />
                <span>Locked</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════
          GRID VIEW: Clean 5-Level Overview
         ══════════════════════════════════════════════════════════════════ */}
      {viewMode === 'grid' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between px-0.5 text-xs font-mono text-[#8B949E]">
            <span className="font-sans text-sm font-semibold text-white">5 Levels</span>
            <span className="tabular-nums">
              <span className="text-[#F5A623] font-semibold">{activeLevels.length}</span> / 5 active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {MATRIX_SLOTS_CONFIG.map((sc) => {
              const lvlUnlocked = activeLevels.includes(sc.level);
              const smry = allSlotsSummary.find((s) => s.level === sc.level);
              const members = smry?.partnersCount ?? 0;
              const recycles = smry?.completedCycles ?? 0;
              const earned = smry?.totalEarned ?? 0;
              const spotsFilled = lvlUnlocked
                ? slotData?.level === sc.level
                  ? Math.min(3, Math.max(0, slotData.filledCount))
                  : Math.min(3, members % 3)
                : 0;

              return (
                <button
                  key={sc.level}
                  type="button"
                  onClick={() => {
                    onSelectSlotLevel(sc.level);
                    setViewMode('detail');
                  }}
                  className={`text-left rounded-2xl p-5 flex flex-col justify-between min-h-[228px] border transition-colors cursor-pointer relative overflow-hidden ${
                    lvlUnlocked
                      ? 'bg-[#11161E] border-[#F5A623]/30 hover:border-[#F5A623]/70'
                      : 'bg-[#0D1117] border-[#1E2533] hover:border-[#2B3548]'
                  }`}
                >
                  {lvlUnlocked && (
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F5A623]/60 to-transparent"
                    />
                  )}

                  {/* Top Row */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-base font-bold tracking-tight ${
                        lvlUnlocked ? 'text-white' : 'text-[#8B949E]'
                      }`}
                    >
                      Lvl {sc.level}
                    </span>

                    <span
                      className={`text-xs font-mono tabular-nums font-bold ${
                        lvlUnlocked ? 'text-[#F5A623]' : 'text-[#6E7681]'
                      }`}
                    >
                      {sc.totalPackageFee.toLocaleString()}
                    </span>
                  </div>

                  {/* Center: 3 Clean Nodes */}
                  <div className="my-auto">
                    <MatrixCycleNodes
                      filledCount={spotsFilled}
                      isUnlocked={lvlUnlocked}
                      compact
                    />
                  </div>

                  {/* Bottom Row: Members · Recycles · Earned */}
                  <div
                    className={`flex items-center justify-between pt-3 border-t border-[#1E2533] text-xs font-mono tabular-nums ${
                      lvlUnlocked ? 'text-[#C9D1D9]' : 'text-[#6E7681]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-[#6E7681]" />
                      <span className="font-semibold">{members}</span>
                    </span>

                    <span className="inline-flex items-center gap-1">
                      <Repeat className="w-3.5 h-3.5 text-[#6E7681]" />
                      <span className="font-semibold">{recycles}</span>
                    </span>

                    <span
                      className={`font-semibold truncate max-w-[72px] ${
                        lvlUnlocked ? 'text-emerald-400' : 'text-[#6E7681]'
                      }`}
                    >
                      +{earned.toLocaleString()}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
