import React, { FC, useState, useMemo, useRef, useEffect } from 'react';
import {
  Copy,
  Check,
  ExternalLink,
  Share2,
  ArrowRight,
  ArrowUpRight,
  Lock,
  RefreshCw,
} from 'lucide-react';
import heroSculpture from '../assets/images/aiqx_hero_sculpture_1798226207224.jpg';
import { AppConfig, formatAddress, getExplorerUrl } from '../lib/solana';
import { UserRecord, EarningsRecord } from '../lib/referral-engine';
import { GROWTH_TIERS } from '../lib/tiers';

interface AiqxDashboardProps {
  config: AppConfig;
  user: UserRecord;
  earnings: {
    l1Earnings: number;
    l2Earnings: number;
    l3Earnings: number;
    crossoverEarnings?: number;
    crossoverCount?: number;
    uplineRecycleEarnings?: number;
    downlineRewardEarnings?: number;
    contributionEarnings?: number;
    totalEarnings: number;
    categoryCounts?: {
      l1Count: number;
      l2Count: number;
      l3Count: number;
      crossoverCount: number;
      recycleCount: number;
      leaderCount: number;
      grantCount: number;
    };
    latestByCategory?: {
      direct?: EarningsRecord | null;
      l2?: EarningsRecord | null;
      l3?: EarningsRecord | null;
      crossover?: EarningsRecord | null;
      recycle?: EarningsRecord | null;
      leader?: EarningsRecord | null;
      grant?: EarningsRecord | null;
      any?: EarningsRecord | null;
    };
    history: EarningsRecord[];
  };
  referrals: {
    l1Count: number;
    l2Count: number;
    l3Count: number;
    totalNetworkCount: number;
    tree: {
      l1: UserRecord[];
      l2: UserRecord[];
      l3: UserRecord[];
    };
  };
  aiqxBalance: number;
  solBalance: number;
  baseTokenPriceUsd: number;
  isPreviewMode?: boolean;
  isReadOnly?: boolean;
  isRefreshing?: boolean;
  onExitPreview?: () => void;
  onPreviewMemberId?: (id: number) => void;
  onNavigateToDocs?: () => void;
  onNavigateToTeamPicture?: () => void;
  onNavigateToJoin?: () => void;
  onInspectTierLevel?: (level: number) => void;
  onRefreshData?: () => void;
}

const formatPctWidth = (pct: number) => `${pct}%`;

interface DonutSegment {
  value: number;
  color: string;
}

// SVG Donut Ring reflecting real earned distribution across reward streams
const SplitDonut: FC<{ totalEarned: number; segments: DonutSegment[] }> = ({
  totalEarned,
  segments,
}) => {
  const r = 52;
  const c = 2 * Math.PI * r;
  const activeSegments = segments.filter((s) => s.value > 0);
  const sum = activeSegments.reduce((acc, s) => acc + s.value, 0);

  let offset = 0;
  return (
    <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
      <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90" aria-hidden="true">
        {sum > 0 ? (
          activeSegments.map((seg, i) => {
            const pct = seg.value / sum;
            const gap = activeSegments.length > 1 ? 3 : 0;
            const dash = c * pct - gap;
            const currentOffset = offset;
            offset += c * pct;
            return (
              <circle
                key={i}
                cx="64"
                cy="64"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth="12"
                strokeDasharray={`${Math.max(dash, 2)} ${c}`}
                strokeDashoffset={-currentOffset}
                strokeLinecap="butt"
              />
            );
          })
        ) : (
          <circle
            cx="64"
            cy="64"
            r={r}
            fill="none"
            stroke="#1E2533"
            strokeWidth="12"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-lg font-mono font-bold tabular-nums text-white leading-none">
          {totalEarned.toLocaleString(undefined, { maximumFractionDigits: 0 })}
        </span>
        <span className="text-[11px] font-medium text-[#8B949E] mt-1">AIQX</span>
      </div>
    </div>
  );
};

export const AiqxDashboard: FC<AiqxDashboardProps> = ({
  config,
  user,
  earnings,
  referrals,
  baseTokenPriceUsd,
  isPreviewMode = false,
  isReadOnly = isPreviewMode,
  isRefreshing = false,
  onExitPreview,
  onPreviewMemberId,
  onNavigateToTeamPicture,
  onNavigateToJoin,
  onInspectTierLevel,
  onRefreshData,
}) => {
  const [copiedKey, setCopiedKey] = useState<'wallet' | 'link' | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const memberId = user.id || 1;
  const inviteHost =
    typeof window !== 'undefined' && window.location.host
      ? window.location.host
      : 'aiqxnetwork.xyz';
  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${memberId}`
      : `https://aiqxnetwork.xyz/?ref=${memberId}`;
  const inviteLinkLabel = `${inviteHost}/?ref=${memberId}`;

  const activeLevels = useMemo(() => {
    const arr = Array.isArray(user.activeLevels) ? user.activeLevels : [1];
    return Array.from(new Set(arr)).sort((a, b) => a - b);
  }, [user.activeLevels]);

  const unlockedCount = GROWTH_TIERS.filter((t) => activeLevels.includes(t.level)).length;
  const nextLockedTier = GROWTH_TIERS.find((t) => !activeLevels.includes(t.level)) || null;

  const totalEarned = Number(earnings.totalEarnings) || 0;
  const totalEarnedUsd = baseTokenPriceUsd > 0 ? totalEarned * baseTokenPriceUsd : null;

  const formatShortTime = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const diffMs = Date.now() - d.getTime();
    if (diffMs >= 0 && diffMs < 60 * 60 * 1000) {
      const mins = Math.max(1, Math.floor(diffMs / 60000));
      return `${mins}m ago`;
    }
    if (diffMs >= 0 && diffMs < 24 * 60 * 60 * 1000) {
      return `${Math.floor(diffMs / (60 * 60 * 1000))}h ago`;
    }
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  const incomeRows = useMemo(() => {
    const history = earnings.history || [];
    const sorted = [...history].sort(
      (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
    );

    const findLatest = (predicate: (e: EarningsRecord) => boolean) =>
      sorted.find(predicate) || null;

    const sumCategory = (predicate: (e: EarningsRecord) => boolean, fallback: number) =>
      history.length > 0
        ? history.filter(predicate).reduce((acc, e) => acc + (Number(e.amount) || 0), 0)
        : fallback;

    const isCrossover = (e: EarningsRecord) => e.category === 'crossover_split';
    const isUplineRecycle = (e: EarningsRecord) => e.category === 'upline_recycle';
    const isLeaderReward = (e: EarningsRecord) => e.category === 'downline_leader_reward';
    const isContribution = (e: EarningsRecord) => e.category === 'contribution_grant';

    const serverCounts = earnings.categoryCounts;
    const serverLatest = earnings.latestByCategory;

    const directTotal = Number(earnings.l1Earnings) || 0;
    const l2Total = Number(earnings.l2Earnings) || 0;
    const l3Total = Number(earnings.l3Earnings) || 0;
    const crossoverTotal =
      serverCounts !== undefined
        ? Number(earnings.crossoverEarnings) || 0
        : sumCategory(isCrossover, Number(earnings.crossoverEarnings) || 0);
    const recycleTotal =
      serverCounts !== undefined
        ? Number(earnings.uplineRecycleEarnings) || 0
        : sumCategory(isUplineRecycle, Number(earnings.uplineRecycleEarnings) || 0);
    const leaderTotal =
      serverCounts !== undefined
        ? Number(earnings.downlineRewardEarnings) || 0
        : sumCategory(isLeaderReward, Number(earnings.downlineRewardEarnings) || 0);
    const grantTotal =
      serverCounts !== undefined
        ? Number(earnings.contributionEarnings) || 0
        : sumCategory(isContribution, Number(earnings.contributionEarnings) || 0);

    const earnedSum =
      directTotal + l2Total + l3Total + crossoverTotal + recycleTotal + leaderTotal + grantTotal;
    const pctOfEarned = (val: number) => (earnedSum > 0 ? Math.min((val / earnedSum) * 100, 100) : 0);

    const isDirect = (e: EarningsRecord) =>
      e.category === 'l1_reward' || (!e.category && e.level === 1);
    const isL2 = (e: EarningsRecord) =>
      e.category === 'l2_reward' || (!e.category && e.level === 2);
    const isL3 = (e: EarningsRecord) =>
      e.category === 'l3_reward' || (!e.category && e.level === 3);

    const countBy = (predicate: (e: EarningsRecord) => boolean) =>
      history.filter(
        (e) => e.category !== 'system_fixed' && e.category !== 'slot_fee_treasury' && predicate(e)
      ).length;

    const latestDirect =
      serverLatest?.direct !== undefined
        ? serverLatest.direct
        : findLatest(
            (e) => e.category !== 'system_fixed' && e.category !== 'slot_fee_treasury' && isDirect(e)
          );
    const latestL2 =
      serverLatest?.l2 !== undefined
        ? serverLatest.l2
        : findLatest(
            (e) => e.category !== 'system_fixed' && e.category !== 'slot_fee_treasury' && isL2(e)
          );
    const latestL3 =
      serverLatest?.l3 !== undefined
        ? serverLatest.l3
        : findLatest(
            (e) => e.category !== 'system_fixed' && e.category !== 'slot_fee_treasury' && isL3(e)
          );
    const latestCrossover =
      serverLatest?.crossover !== undefined ? serverLatest.crossover : findLatest(isCrossover);
    const latestRecycle =
      serverLatest?.recycle !== undefined ? serverLatest.recycle : findLatest(isUplineRecycle);
    const latestLeader =
      serverLatest?.leader !== undefined ? serverLatest.leader : findLatest(isLeaderReward);
    const latestGrant =
      serverLatest?.grant !== undefined ? serverLatest.grant : findLatest(isContribution);
    const latestAny =
      serverLatest?.any !== undefined
        ? serverLatest.any
        : findLatest(
            (e) => e.category !== 'system_fixed' && e.category !== 'slot_fee_treasury'
          );

    const coreRows = [
      {
        key: 'direct',
        label: 'Direct',
        shareLabel: '50%',
        count: serverCounts ? serverCounts.l1Count : countBy(isDirect),
        barPct: 50,
        color: 'bg-[#F5A623]',
        hex: '#F5A623',
        latest: latestDirect,
        total: directTotal,
      },
      {
        key: 'l2',
        label: '2nd Circle',
        shareLabel: '30%',
        count: serverCounts ? serverCounts.l2Count : countBy(isL2),
        barPct: 30,
        color: 'bg-[#10B981]',
        hex: '#10B981',
        latest: latestL2,
        total: l2Total,
      },
      {
        key: 'l3',
        label: '3rd Circle',
        shareLabel: '5%',
        count: serverCounts ? serverCounts.l3Count : countBy(isL3),
        barPct: 5,
        color: 'bg-[#60A5FA]',
        hex: '#60A5FA',
        latest: latestL3,
        total: l3Total,
      },
    ];

    const bonusRows = [
      {
        key: 'crossover',
        label: 'Pass-up',
        shareLabel: 'Skip',
        count: serverCounts ? serverCounts.crossoverCount : countBy(isCrossover),
        barPct: pctOfEarned(crossoverTotal),
        color: 'bg-[#A78BFA]',
        hex: '#A78BFA',
        latest: latestCrossover,
        total: crossoverTotal,
      },
      {
        key: 'recycle',
        label: 'Recycle',
        shareLabel: '50 AIQX',
        count: serverCounts ? serverCounts.recycleCount : countBy(isUplineRecycle),
        barPct: pctOfEarned(recycleTotal),
        color: 'bg-[#2DD4BF]',
        hex: '#2DD4BF',
        latest: latestRecycle,
        total: recycleTotal,
      },
      {
        key: 'leader',
        label: 'Leader',
        shareLabel: '20/12/8',
        count: serverCounts ? serverCounts.leaderCount : countBy(isLeaderReward),
        barPct: pctOfEarned(leaderTotal),
        color: 'bg-[#FB7185]',
        hex: '#FB7185',
        latest: latestLeader,
        total: leaderTotal,
      },
      {
        key: 'grant',
        label: 'Grants',
        shareLabel: 'Grant',
        count: serverCounts ? serverCounts.grantCount : countBy(isContribution),
        barPct: pctOfEarned(grantTotal),
        color: 'bg-[#94A3B8]',
        hex: '#94A3B8',
        latest: latestGrant,
        total: grantTotal,
      },
    ];

    const totalCount = [...coreRows, ...bonusRows].reduce((acc, r) => acc + r.count, 0);

    const donutSegments: DonutSegment[] = [...coreRows, ...bonusRows].map((r) => ({
      value: r.total,
      color: r.hex,
    }));

    return { coreRows, bonusRows, latestAny, earnedSum, totalCount, donutSegments };
  }, [
    earnings.history,
    earnings.categoryCounts,
    earnings.latestByCategory,
    earnings.l1Earnings,
    earnings.l2Earnings,
    earnings.l3Earnings,
    earnings.crossoverEarnings,
    earnings.uplineRecycleEarnings,
    earnings.downlineRewardEarnings,
    earnings.contributionEarnings,
  ]);

  const handleCopy = async (text: string, key: 'wallet' | 'link') => {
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
      // Ignore clipboard permission errors
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: 'AIQX Network', url: inviteUrl });
        return;
      } catch {
        // Fallback to copy
      }
    }
    handleCopy(inviteUrl, 'link');
  };

  const barHeights = ['28%', '42%', '56%', '70%', '84%'];

  return (
    <div className="py-2 space-y-5 sm:space-y-6">
      {/* 1. STANDALONE HERO STAGE */}
      <section className="relative rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_12px_40px_rgba(0,0,0,0.32)] overflow-hidden">
        {/* Optional Integrated Preview Strip (overlaid so height never shifts) */}
        {isPreviewMode && (
          <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-5 sm:px-8 py-2.5 bg-[#0B0E11]/90 backdrop-blur-md border-b border-white/[0.08] text-xs">
            <span className="font-mono text-[#F5A623] font-semibold">Previewing ID {memberId}</span>
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="px-3 py-1 rounded-lg bg-[#171D27] hover:bg-[#1E2635] border border-white/[0.08] text-[#E6EDF3] hover:text-white font-semibold cursor-pointer transition-colors"
              >
                Close
              </button>
            )}
          </div>
        )}

        {/* Row 1: Visual Hero Stage */}
        <div className="relative min-h-[300px] sm:min-h-[310px] flex items-stretch overflow-hidden">
          {/* Background Sculptural Render */}
          <img
            src={heroSculpture}
            alt="AIQX Network geometric gold and obsidian rings"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-right opacity-90 pointer-events-none select-none"
          />
          {/* Measured Contrast Scrim */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#0B0E11] via-[#0B0E11]/90 sm:via-[#0B0E11]/75 to-[#0B0E11]/15"
          />

          <div
            className={`relative z-10 w-full p-5 sm:p-9 flex flex-col justify-between gap-5 sm:gap-7 max-w-2xl ${
              isPreviewMode ? 'pt-12 sm:pt-14' : ''
            }`}
          >
            {/* Top Identity Line */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#8B949E]">
              <span className="font-mono font-bold text-white tabular-nums">ID {memberId}</span>
              {user.wallet && (
                <>
                  <span aria-hidden="true" className="text-[#363E4D]">·</span>
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <span>{formatAddress(user.wallet, 5)}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(user.wallet, 'wallet')}
                      aria-label="Copy wallet"
                      className="hover:text-white transition-colors cursor-pointer"
                    >
                      {copiedKey === 'wallet' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <a
                      href={getExplorerUrl(user.wallet, 'address', config.network)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Solana Explorer"
                      className="hover:text-[#F5A623] transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </span>
                </>
              )}
              {user.sponsorId && (
                <>
                  <span aria-hidden="true" className="text-[#363E4D]">·</span>
                  <button
                    type="button"
                    onClick={() => onPreviewMemberId?.(user.sponsorId!)}
                    className="font-mono hover:text-[#F5A623] transition-colors cursor-pointer"
                  >
                    Sponsor {user.sponsorId}
                  </button>
                </>
              )}
              {onRefreshData && (
                <button
                  type="button"
                  onClick={onRefreshData}
                  disabled={isRefreshing}
                  aria-label="Refresh"
                  className="ml-auto sm:ml-1 hover:text-[#F5A623] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#F5A623]' : ''}`} />
                </button>
              )}
            </div>

            {/* Focal Metric */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#8B949E]">Total Earned</div>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-4xl sm:text-6xl font-mono font-bold tabular-nums tracking-tight text-white">
                  {totalEarned.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
                <span className="text-lg sm:text-2xl font-semibold text-[#F5A623]">AIQX</span>
              </div>
              {totalEarnedUsd !== null && (
                <div className="text-sm font-mono tabular-nums text-[#8B949E]">
                  ${totalEarnedUsd.toFixed(totalEarnedUsd >= 1 ? 2 : 4)}
                </div>
              )}
            </div>

            {/* Actions & Readable Invite Link */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3">
                {!isReadOnly && nextLockedTier ? (
                  <button
                    type="button"
                    onClick={() => onInspectTierLevel?.(nextLockedTier.level)}
                    className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>{nextLockedTier.name} · {nextLockedTier.entryFee.toLocaleString()}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onInspectTierLevel?.(1)}
                    className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Grow</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                )}

                {onNavigateToJoin && isReadOnly && (
                  <button
                    type="button"
                    onClick={onNavigateToJoin}
                    className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-[#11161E]/90 hover:bg-[#171D27] border border-[#1E2533] text-white text-xs font-semibold inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Join
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 p-1 pl-3 rounded-xl bg-[#0B0E11]/90 border border-white/[0.08] w-full sm:w-auto sm:max-w-[290px] min-w-0">
                <span
                  title={inviteUrl}
                  className="font-mono text-xs text-[#C9D1D9] truncate flex-1 min-w-0"
                >
                  {inviteLinkLabel}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(inviteUrl, 'link')}
                  aria-label="Copy invite link"
                  title="Copy invite link"
                  className="p-2 rounded-lg bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.06] text-[#C9D1D9] hover:text-white transition-colors cursor-pointer shrink-0 active:scale-[0.97]"
                >
                  {copiedKey === 'link' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  aria-label="Share invite link"
                  title="Share invite link"
                  className="p-2 rounded-lg bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.06] text-[#C9D1D9] hover:text-white transition-colors cursor-pointer shrink-0 active:scale-[0.97]"
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. STANDALONE 4-COLUMN KPI CARDS (Zero spreadsheet crossbars; clear button cues) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={onNavigateToTeamPicture}
          className="group rounded-2xl bg-[#11161E] hover:bg-[#171E29] border border-white/[0.06] hover:border-[#F5A623]/45 p-5 sm:p-6 text-left shadow-[0_6px_24px_rgba(0,0,0,0.22)] transition-all duration-150 cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8B949E] group-hover:text-[#C9D1D9] transition-colors">
              Direct
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#5C6678] group-hover:text-[#F5A623] transition-colors shrink-0" />
          </div>
          <div className="mt-2.5 text-2xl sm:text-3xl font-mono font-bold tabular-nums text-white leading-none">
            {referrals.l1Count}
          </div>
        </button>

        <button
          type="button"
          onClick={onNavigateToTeamPicture}
          className="group rounded-2xl bg-[#11161E] hover:bg-[#171E29] border border-white/[0.06] hover:border-[#F5A623]/45 p-5 sm:p-6 text-left shadow-[0_6px_24px_rgba(0,0,0,0.22)] transition-all duration-150 cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8B949E] group-hover:text-[#C9D1D9] transition-colors">
              Community
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#5C6678] group-hover:text-[#F5A623] transition-colors shrink-0" />
          </div>
          <div className="mt-2.5 text-2xl sm:text-3xl font-mono font-bold tabular-nums text-white leading-none">
            {referrals.totalNetworkCount}
          </div>
        </button>

        <div className="rounded-2xl bg-[#0F141B] border border-white/[0.04] p-5 sm:p-6">
          <div className="text-xs font-medium text-[#8B949E]">Total Income</div>
          <div className="mt-2.5 text-2xl sm:text-3xl font-mono font-bold tabular-nums text-emerald-400 leading-none">
            {totalEarned.toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onInspectTierLevel?.(nextLockedTier ? nextLockedTier.level : 1)}
          className="group rounded-2xl bg-[#11161E] hover:bg-[#171E29] border border-white/[0.06] hover:border-[#F5A623]/45 p-5 sm:p-6 text-left shadow-[0_6px_24px_rgba(0,0,0,0.22)] transition-all duration-150 cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8B949E] group-hover:text-[#C9D1D9] transition-colors">
              Tiers
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#5C6678] group-hover:text-[#F5A623] transition-colors shrink-0" />
          </div>
          <div className="mt-2.5 text-2xl sm:text-3xl font-mono font-bold tabular-nums text-[#F5A623] leading-none">
            {unlockedCount}
            <span className="text-lg text-[#6E7681]">/{GROWTH_TIERS.length}</span>
          </div>
        </button>
      </div>

      {/* 3. TWO SEPARATE BREATHING PANELS (Growth Staircase & Income Breakdown) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch">
        {/* Left: Visual Ascending Growth Staircase */}
        <section className="lg:col-span-7 rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_10px_32px_rgba(0,0,0,0.26)] p-6 sm:p-8 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-3 mb-6">
            <h2 className="text-base font-semibold tracking-tight text-white">Growth</h2>
            <button
              type="button"
              onClick={() => onInspectTierLevel?.(nextLockedTier ? nextLockedTier.level : 1)}
              className="px-3 py-1.5 rounded-lg bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-xs font-semibold text-[#C9D1D9] hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <span>Open Tiers</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-2.5 sm:gap-4 h-52 sm:h-60">
            {GROWTH_TIERS.map((tier, idx) => {
              const isUnlocked = activeLevels.includes(tier.level);
              const isNext = nextLockedTier?.level === tier.level;

              return (
                <button
                  key={tier.level}
                  type="button"
                  onClick={() => onInspectTierLevel?.(tier.level)}
                  aria-label={`${tier.name} tier, ${isUnlocked ? 'active' : 'locked'}`}
                  className="group h-full min-w-0 flex flex-col items-stretch gap-2.5 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
                >
                  <div className="flex-1 min-h-0 flex flex-col justify-end gap-2">
                    <div className="shrink-0 text-center font-mono text-[11px] sm:text-xs tabular-nums text-[#8B949E] group-hover:text-white transition-colors">
                      {tier.entryFee.toLocaleString()}
                    </div>

                    <div
                      className={`relative w-full rounded-xl transition-all duration-200 group-hover:-translate-y-1 flex flex-col justify-between p-2 sm:p-3 overflow-hidden border ${
                        isUnlocked
                          ? 'bg-gradient-to-t from-[#B9770E]/35 via-[#F5A623]/22 to-[#F5A623]/42 border-[#F5A623]/55 group-hover:border-[#F5A623]'
                          : isNext
                          ? 'bg-gradient-to-t from-[#171E2B] to-[#212B3D] border-[#F5A623]/40 group-hover:border-[#F5A623]/75'
                          : 'bg-[#0B0E11]/90 border-white/[0.06] group-hover:border-white/[0.18] group-hover:bg-[#141A24]'
                      }`}
                      style={{ height: barHeights[idx] }}
                    >
                      <div className="flex items-center justify-end">
                        {isUnlocked ? (
                          <Check className="w-3.5 h-3.5 text-[#F5A623]" />
                        ) : (
                          <Lock className="w-3 h-3 text-[#5C6678] group-hover:text-[#C9D1D9] transition-colors" />
                        )}
                      </div>
                      <div className="hidden sm:block text-left font-mono text-[11px] tabular-nums text-emerald-400">
                        +{tier.directReward}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`shrink-0 h-5 leading-5 text-center text-[11px] sm:text-xs font-medium truncate transition-colors ${
                      isUnlocked || isNext ? 'text-white' : 'text-[#7D8590] group-hover:text-white'
                    }`}
                  >
                    {tier.name}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Clean Visual Income Breakdown */}
        <section className="lg:col-span-5 rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_10px_32px_rgba(0,0,0,0.26)] p-6 sm:p-7 flex flex-col justify-between gap-6">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <h2 className="text-base font-semibold tracking-tight text-white">Income</h2>
              <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                <span className="text-2xl font-bold tracking-tight text-white leading-none">
                  {incomeRows.earnedSum.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] font-medium text-[#7D8590]">AIQX</span>
              </div>
            </div>
            <div className="scale-[0.72] origin-right -my-5 shrink-0">
              <SplitDonut
                totalEarned={incomeRows.earnedSum}
                segments={incomeRows.donutSegments}
              />
            </div>
          </div>

          {/* Core Tiers: clean label + share + total + hairline bar */}
          <div className="space-y-4">
            {incomeRows.coreRows.map((row) => (
              <div
                key={row.key}
                title={
                  row.latest
                    ? `${row.label} · ${row.count} tx · Latest +${(Number(row.latest.amount) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`
                    : `${row.label} (${row.shareLabel}) · ${row.count} tx`
                }
                className="space-y-2"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${row.color}`} />
                    <span className="text-[13px] font-medium text-white truncate">
                      {row.label}
                    </span>
                    <span className="font-mono text-[11px] text-[#6E7681] shrink-0">
                      {row.shareLabel}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2 font-mono tabular-nums shrink-0">
                    {row.latest && (
                      <span className="text-[10px] font-medium text-emerald-400">
                        +{(Number(row.latest.amount) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-[#E6EDF3]">
                      {row.total.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#0B0E11] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${row.color}`}
                    style={{ width: formatPctWidth(row.barPct) }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Bonus Rewards: open tonal list (no nested bordered boxes) */}
          <div className="grid grid-cols-2 gap-x-5 gap-y-4 pt-5 border-t border-white/[0.06]">
            {incomeRows.bonusRows.map((row) => (
              <div
                key={row.key}
                title={
                  row.latest
                    ? `${row.label} (${row.shareLabel}) · ${row.count} tx · Latest +${(Number(row.latest.amount) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} AIQX`
                    : `${row.label} (${row.shareLabel}) · ${row.count} tx`
                }
                className="flex flex-col gap-1 min-w-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${row.color}`} />
                  <span className="text-[11px] font-medium text-[#8B949E] truncate">
                    {row.label}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                  <span
                    className={`text-sm font-semibold leading-none ${
                      row.total > 0 ? 'text-white' : 'text-[#5C6678]'
                    }`}
                  >
                    {row.total.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </span>
                  {row.latest && (
                    <span className="text-[10px] font-medium text-emerald-400">
                      +{(Number(row.latest.amount) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
