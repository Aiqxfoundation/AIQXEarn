import React, { FC, useState, useEffect, useRef } from 'react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import {
  Home,
  TrendingUp,
  Users,
  ArrowDownUp,
  BookOpen,
  X,
  Search,
  Menu,
  Bell,
  Globe,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { AppConfig, formatAddress, getExplorerUrl, isLikelySolanaSignature } from '../lib/solana';
import { PoolMetrics } from '../lib/marketData';
import { getFastCache, setFastCache } from '../lib/fastCache';
import { SolanaLogo } from './SolanaLogo';
import { EarningsRecord } from '../lib/referral-engine';

interface NetworkActivityItem {
  id: string;
  type: 'join' | 'direct' | 'l2' | 'l3' | 'passup' | 'recycle' | 'leader' | 'grant';
  memberId: number | null;
  wallet: string;
  amount: number;
  signature: string;
  timestamp: string;
}

interface LivePlatformStats {
  totalRegisteredUsers: number;
  totalAiqxDistributed: number;
  totalRecycles: number;
  totalPassups: number;
  totalPayoutCount: number;
  totalTransactions: number;
  latestJoinAt: string | null;
  latestJoinMemberId?: number | null;
  joinsLast24h?: number;
  systemPool?: {
    fixedAdminAllocation: number;
    level2Reserve: number;
    level3Reserve: number;
    totalSystemPool: number;
    totalTreasurySlotFees: number;
  };
  totalSupply?: number;
  activeTiers?: Array<{ level: number; name: string; count: number }>;
  payoutBreakdown?: {
    direct: number;
    l2: number;
    l3: number;
    passup: number;
    recycle: number;
    leader: number;
    grant: number;
  };
  recentActivity?: NetworkActivityItem[];
  network: string;
  updatedAt: number;
}

const formatActivityLabel = (type: NetworkActivityItem['type']): string => {
  switch (type) {
    case 'join':
      return 'New Join';
    case 'direct':
      return 'Direct';
    case 'l2':
      return '2nd Circle';
    case 'l3':
      return '3rd Circle';
    case 'passup':
      return 'Pass-up';
    case 'recycle':
      return 'Recycle';
    case 'leader':
      return 'Leader';
    case 'grant':
      return 'Grant';
    default:
      return 'Activity';
  }
};

const formatRelativeTime = (iso?: string): string => {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

export type NavigationTab = 'landing' | 'dashboard' | 'tiers' | 'team-picture' | 'terminal' | 'docs' | 'token-info';

interface HeaderProps {
  config: AppConfig;
  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  isRegistered: boolean;
  userWallet?: string;
  userId?: number;
  baseTokenPriceUsd?: number;
  aiqxBalance?: number;
  solBalance?: number;
  onOpenTokenGuide?: () => void;
  previewIdInput: string;
  setPreviewIdInput: (val: string) => void;
  onPreviewSubmit: (id: string) => void;
  isPreviewMode?: boolean;
  onClearPreview?: () => void;
  accountKey?: string;
  payoutHistory?: EarningsRecord[];
  poolMetrics?: PoolMetrics;
  onRefreshPool?: () => void;
}

const formatPayoutLabel = (category?: EarningsRecord['category']): string => {
  switch (category) {
    case 'l1_reward':
      return 'Direct';
    case 'l2_reward':
      return '2nd Circle';
    case 'l3_reward':
      return '3rd Circle';
    case 'upline_recycle':
      return 'Renewal';
    case 'downline_leader_reward':
      return 'Leader';
    case 'crossover_split':
      return 'Pass-up';
    case 'contribution_grant':
      return 'Grant';
    default:
      return 'Payout';
  }
};

const formatShortDate = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const formatLivePrice = (price: number): string => {
  if (!Number.isFinite(price) || price <= 0) return '—';
  if (price < 0.001) return `$${price.toFixed(6)}`;
  if (price < 1) return `$${price.toFixed(4)}`;
  return `$${price.toFixed(2)}`;
};

const formatCompactUsd = (value: number | null | undefined): string => {
  if (!value || !Number.isFinite(value) || value <= 0) return '—';
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
};

const NAV_ITEMS: { id: NavigationTab; label: string; icon: FC<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Home', icon: Home },
  { id: 'tiers', label: 'Grow', icon: TrendingUp },
  { id: 'team-picture', label: 'Community', icon: Users },
  { id: 'terminal', label: 'Trade', icon: ArrowDownUp },
  { id: 'docs', label: 'Guide', icon: BookOpen },
];

const MENU_NAV_ITEMS = NAV_ITEMS.filter(
  (item) => item.id !== 'tiers' && item.id !== 'team-picture'
);

export const Header: FC<HeaderProps> = ({
  config,
  activeTab,
  setActiveTab,
  solBalance = 0,
  previewIdInput,
  setPreviewIdInput,
  onPreviewSubmit,
  isPreviewMode = false,
  onOpenTokenGuide,
  accountKey = 'guest',
  payoutHistory = [],
  poolMetrics,
  onRefreshPool,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [showPayouts, setShowPayouts] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [statsTab, setStatsTab] = useState<'overview' | 'activity'>('overview');
  const [liveStats, setLiveStats] = useState<LivePlatformStats | null>(
    () => getFastCache<any>('platform:stats', 60_000)?.stats || null
  );
  const [statsLoading, setStatsLoading] = useState(false);
  const [seenCount, setSeenCount] = useState(0);
  const payoutsRef = useRef<HTMLDivElement>(null);
  const statsRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const prevAccountKeyRef = useRef<string>(accountKey);
  const statsSeqRef = useRef<number>(0);

  const fetchLiveStats = async (forceRefresh = false) => {
    const seq = ++statsSeqRef.current;
    if (forceRefresh) {
      setStatsLoading(true);
      onRefreshPool?.();
    } else if (!liveStats) {
      setStatsLoading(true);
    }
    try {
      const url = forceRefresh ? '/api/stats?refresh=1' : '/api/stats';
      const res = await fetch(url);
      const data = await res.json().catch(() => null);
      if (seq !== statsSeqRef.current) return;
      if (res.ok && data?.success && data?.stats) {
        setFastCache('platform:stats', data, { persist: false });
        setLiveStats(data.stats);
      }
    } catch {
      // Keep last known real stats silently on transient errors
    } finally {
      if (seq === statsSeqRef.current) {
        setStatsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!showStats) return;
    fetchLiveStats(false);
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchLiveStats(false);
    }, 15_000);
    return () => window.clearInterval(id);
  }, [showStats]);

  const isLanding = activeTab === 'landing';

  useEffect(() => {
    if (isLanding) {
      setIsMenuOpen(false);
      setShowSearchBar(false);
      setShowPayouts(false);
      setShowStats(false);
    }
  }, [isLanding]);

  useEffect(() => {
    if (prevAccountKeyRef.current !== accountKey) {
      setSeenCount(0);
      prevAccountKeyRef.current = accountKey;
    }
  }, [accountKey]);

  const unseenCount = Math.max(0, payoutHistory.length - seenCount);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
        setShowSearchBar(false);
        setShowPayouts(false);
        setShowStats(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (payoutsRef.current && !payoutsRef.current.contains(e.target as Node)) {
        setShowPayouts(false);
      }
      if (statsRef.current && !statsRef.current.contains(e.target as Node)) {
        setShowStats(false);
      }
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleNavClick = (tab: NavigationTab) => {
    setActiveTab(tab);
    setIsMenuOpen(false);
  };

  const handlePreviewFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (previewIdInput.trim()) {
      onPreviewSubmit(previewIdInput.trim());
      setShowSearchBar(false);
    }
  };

  return (
    <>
      <header
        className={`sticky top-0 z-40 w-full select-none ${
          isLanding
            ? 'bg-[#0B0E11]/95'
            : 'bg-[#0B0E11]/95 backdrop-blur-md border-b border-[#1E2533]'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Zone 1: Brand */}
          <button
            type="button"
            onClick={() => handleNavClick('landing')}
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 cursor-pointer shrink-0 whitespace-nowrap"
            aria-label="AIQX Network Home"
          >
            <img
              src="/aiqx-logo.png"
              alt="AIQX"
              className="w-8 h-8 rounded-full object-cover shrink-0"
            />
            <span className="font-bold text-base tracking-tight text-white">
              AIQX <span className="text-[#F5A623] font-medium">Network</span>
            </span>
          </button>

          {/* Zone 2: Clean Centered Navigation (hidden on landing page) */}
          {!isLanding && (
          <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`relative px-3.5 py-2 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-white'
                      : 'text-[#8B949E] hover:text-white'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-3.5 right-3.5 bottom-0 h-0.5 bg-[#F5A623] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>
          )}

          {/* Zone 3: Actions (hidden on landing page for clean minimal top bar) */}
          {!isLanding && (
          <div className="flex items-center gap-2 shrink-0">
            {/* Global Network Statistics & Activity Icon */}
            <div className="relative" ref={statsRef}>
              <button
                type="button"
                onClick={() => {
                  setShowPayouts(false);
                  setShowSearchBar(false);
                  setIsMenuOpen(false);
                  setShowStats((prev) => !prev);
                }}
                className={`relative p-2 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  showStats
                    ? 'bg-[#171D27] text-[#F5A623] border-[#F5A623]/40'
                    : 'bg-[#11161E] hover:bg-[#171D27] text-[#8B949E] hover:text-white border-[#1E2533]'
                }`}
                title="Global Activity"
                aria-label="Global network statistics and activity"
                aria-expanded={showStats}
              >
                <Globe className="w-4 h-4" />
              </button>

              {showStats && (
                <div className="fixed sm:absolute right-4 sm:right-0 left-4 sm:left-auto top-[72px] sm:top-full sm:mt-2 sm:w-[360px] h-[440px] max-h-[82vh] flex flex-col overflow-hidden rounded-2xl bg-[#11161E] border border-[#1E2533] shadow-2xl z-50">
                  {/* Fixed Header */}
                  <div className="shrink-0 h-[48px] px-4 border-b border-[#1E2533] flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="text-xs font-semibold text-white">Global</span>
                      <span className="text-[11px] text-[#6E7681]">
                        {liveStats?.network === 'Solana Devnet' ? 'Devnet' : 'Mainnet'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="grid grid-cols-2 w-[132px] p-0.5 rounded-lg bg-[#0B0E11] border border-[#1E2533]">
                        <button
                          type="button"
                          onClick={() => setStatsTab('overview')}
                          className={`py-0.5 rounded-md text-[11px] font-medium text-center transition-colors cursor-pointer whitespace-nowrap ${
                            statsTab === 'overview'
                              ? 'bg-[#1D2533] text-[#F5A623]'
                              : 'text-[#8B949E] hover:text-white'
                          }`}
                        >
                          Stats
                        </button>
                        <button
                          type="button"
                          onClick={() => setStatsTab('activity')}
                          className={`py-0.5 rounded-md text-[11px] font-medium text-center transition-colors cursor-pointer whitespace-nowrap ${
                            statsTab === 'activity'
                              ? 'bg-[#1D2533] text-[#F5A623]'
                              : 'text-[#8B949E] hover:text-white'
                          }`}
                        >
                          Activity
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => fetchLiveStats(true)}
                        disabled={statsLoading}
                        aria-label="Refresh global statistics"
                        className="p-1.5 rounded-lg text-[#8B949E] hover:text-white hover:bg-[#171D27] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${statsLoading ? 'animate-spin text-[#F5A623]' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {/* Strict Locked-Size Body Slot */}
                  <div className="flex-1 min-h-0 overflow-hidden">
                    {statsTab === 'overview' ? (
                      <div className="h-full flex flex-col divide-y divide-[#1E2533]">
                        {/* Primary 2x2 Entire Network Totals */}
                        <div className="shrink-0 h-[124px] grid grid-cols-2 grid-rows-2 divide-x divide-y divide-[#1E2533] bg-[#0B0E11]/40">
                          <div className="px-4 flex flex-col justify-center min-w-0">
                            <div className="text-[11px] text-[#7D8590]">Total Users</div>
                            <div className="mt-1 font-mono text-base font-bold tabular-nums text-white leading-none truncate">
                              {liveStats ? liveStats.totalRegisteredUsers.toLocaleString() : '—'}
                            </div>
                          </div>
                          <div className="px-4 flex flex-col justify-center min-w-0">
                            <div className="text-[11px] text-[#7D8590]">Joined (24h)</div>
                            <div className="mt-1 font-mono text-base font-bold tabular-nums text-white leading-none truncate">
                              {liveStats ? (liveStats.joinsLast24h ?? 0).toLocaleString() : '—'}
                            </div>
                          </div>
                          <div className="px-4 flex flex-col justify-center min-w-0">
                            <div className="text-[11px] text-[#7D8590]">Distributed</div>
                            <div className="mt-1 font-mono text-base font-bold tabular-nums text-[#F5A623] leading-none truncate">
                              {liveStats
                                ? `${liveStats.totalAiqxDistributed.toLocaleString(undefined, { maximumFractionDigits: 1 })}`
                                : '—'}
                              {liveStats && <span className="ml-1 text-[10px] font-normal text-[#7D8590]">AIQX</span>}
                            </div>
                          </div>
                          <div className="px-4 flex flex-col justify-center min-w-0">
                            <div className="text-[11px] text-[#7D8590]">Transactions</div>
                            <div className="mt-1 font-mono text-base font-bold tabular-nums text-white leading-none truncate">
                              {liveStats ? liveStats.totalTransactions.toLocaleString() : '—'}
                            </div>
                          </div>
                        </div>

                        {/* Live Market Snapshot */}
                        <div className="shrink-0 h-[58px] grid grid-cols-3 divide-x divide-[#1E2533] text-xs">
                          <div className="px-3.5 flex flex-col justify-center min-w-0">
                            <div className="text-[10px] text-[#7D8590]">Price</div>
                            <div className="mt-0.5 font-mono font-semibold tabular-nums text-white leading-tight truncate">
                              {formatLivePrice(poolMetrics?.baseTokenPriceUsd || 0)}
                            </div>
                            <div
                              className={`h-[13px] font-mono text-[10px] leading-[13px] tabular-nums ${
                                poolMetrics?.priceChange24h !== null && poolMetrics?.priceChange24h !== undefined
                                  ? poolMetrics.priceChange24h >= 0
                                    ? 'text-emerald-400'
                                    : 'text-rose-400'
                                  : 'text-transparent'
                              }`}
                            >
                              {poolMetrics?.priceChange24h !== null && poolMetrics?.priceChange24h !== undefined
                                ? `${poolMetrics.priceChange24h >= 0 ? '+' : ''}${poolMetrics.priceChange24h.toFixed(2)}%`
                                : '—'}
                            </div>
                          </div>
                          <div className="px-3.5 flex flex-col justify-center min-w-0">
                            <div className="text-[10px] text-[#7D8590]">24h Vol</div>
                            <div className="mt-0.5 font-mono font-semibold tabular-nums text-white leading-tight truncate">
                              {formatCompactUsd(poolMetrics?.volume24hUsd)}
                            </div>
                            <div className="h-[13px]" aria-hidden="true" />
                          </div>
                          <div className="px-3.5 flex flex-col justify-center min-w-0">
                            <div className="text-[10px] text-[#7D8590]">FDV</div>
                            <div className="mt-0.5 font-mono font-semibold tabular-nums text-white leading-tight truncate">
                              {formatCompactUsd(poolMetrics?.fdvUsd)}
                            </div>
                            <div className="h-[13px]" aria-hidden="true" />
                          </div>
                        </div>

                        {/* Entire Network Summary Rows */}
                        <div className="flex-1 min-h-0 grid grid-rows-4 divide-y divide-[#1E2533]/70 text-xs">
                          <div className="px-4 flex items-center justify-between gap-3">
                            <span className="text-[#8B949E]">Latest Join</span>
                            <span className="font-mono tabular-nums text-white font-medium truncate">
                              {liveStats?.latestJoinAt && (liveStats.totalRegisteredUsers || 0) > 1
                                ? `${liveStats.latestJoinMemberId ? `#${liveStats.latestJoinMemberId} · ` : ''}${formatRelativeTime(liveStats.latestJoinAt)}`
                                : 'No joins yet'}
                            </span>
                          </div>
                          <div className="px-4 flex items-center justify-between gap-3">
                            <span className="text-[#8B949E]">Payout Events</span>
                            <span className="font-mono tabular-nums text-white font-medium">
                              {liveStats ? liveStats.totalPayoutCount.toLocaleString() : '—'}
                            </span>
                          </div>
                          <div className="px-4 flex items-center justify-between gap-3">
                            <span className="text-[#8B949E]">Total Recycles</span>
                            <span className="font-mono tabular-nums text-white font-medium">
                              {liveStats ? liveStats.totalRecycles.toLocaleString() : '—'}
                            </span>
                          </div>
                          <div className="px-4 flex items-center justify-between gap-3">
                            <span className="text-[#8B949E]">Network</span>
                            <span className="font-mono text-[#C9D1D9] font-medium">
                              {liveStats?.network || 'Solana Mainnet'}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* Overall Network Activity Feed (scrolls inside exact same locked box) */
                      <div className="h-full overflow-y-auto divide-y divide-[#1E2533]/80 text-xs">
                        {!liveStats?.recentActivity || liveStats.recentActivity.length === 0 ? (
                          <div className="h-full flex flex-col items-center justify-center px-6 text-center gap-1">
                            <p className="text-xs font-medium text-[#8B949E]">No network activity yet</p>
                            <p className="text-[11px] text-[#6E7681]">
                              Live joins, recycles, and payouts will appear here.
                            </p>
                          </div>
                        ) : (
                          liveStats.recentActivity.map((item) => (
                            <div
                              key={item.id}
                              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#171D27]/50 transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`font-medium ${
                                      item.type === 'join'
                                        ? 'text-[#F5A623]'
                                        : item.type === 'recycle'
                                        ? 'text-teal-300'
                                        : 'text-white'
                                    }`}
                                  >
                                    {formatActivityLabel(item.type)}
                                  </span>
                                  {item.memberId && (
                                    <span className="font-mono text-[11px] text-[#8B949E]">
                                      #{item.memberId}
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[10px] text-[#6E7681] mt-0.5 truncate">
                                  {item.wallet ? formatAddress(item.wallet, 4) : 'Owner'}
                                  {item.timestamp && (
                                    <>
                                      <span aria-hidden="true" className="mx-1.5 text-[#363E4D]">·</span>
                                      <span>{formatRelativeTime(item.timestamp)}</span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`font-mono font-semibold tabular-nums ${
                                    item.type === 'join' ? 'text-white' : 'text-emerald-400'
                                  }`}
                                >
                                  {item.type === 'join' ? '' : '+'}
                                  {item.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                                  <span className="ml-1 text-[10px] font-normal text-[#6E7681]">AIQX</span>
                                </span>
                                {isLikelySolanaSignature(item.signature) && (
                                  <a
                                    href={getExplorerUrl(item.signature, 'tx', config.network)}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label="View transaction"
                                    className="text-[#6E7681] hover:text-[#F5A623] transition-colors"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* Fixed Footer Timestamp */}
                  <div className="shrink-0 h-[36px] px-4 border-t border-[#1E2533] flex items-center justify-between text-[10px] font-mono tabular-nums text-[#6E7681] bg-[#0B0E11]/40">
                    <span>
                      {liveStats?.latestJoinAt && (liveStats.totalRegisteredUsers || 0) > 1
                        ? `Last join ${formatShortDate(liveStats.latestJoinAt)}`
                        : 'No joins yet'}
                    </span>
                    <span>
                      {liveStats?.updatedAt
                        ? `Updated ${new Date(liveStats.updatedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}`
                        : 'Loading…'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Payouts Bell Notification */}
            <div className="relative" ref={payoutsRef}>
              <button
                type="button"
                onClick={() => {
                  setShowSearchBar(false);
                  setShowStats(false);
                  setShowPayouts((prev) => {
                    const next = !prev;
                    if (next) setSeenCount(payoutHistory.length);
                    return next;
                  });
                }}
                className={`relative p-2 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  showPayouts
                    ? 'bg-[#171D27] text-[#F5A623] border-[#F5A623]/40'
                    : 'bg-[#11161E] hover:bg-[#171D27] text-[#8B949E] hover:text-white border-[#1E2533]'
                }`}
                title="Payouts"
                aria-label="Payout notifications"
              >
                <Bell className="w-4 h-4" />
                {unseenCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#F5A623] text-[#0B0E11] font-mono text-[10px] font-bold flex items-center justify-center leading-none">
                    {unseenCount > 9 ? '9+' : unseenCount}
                  </span>
                )}
              </button>

              {showPayouts && (
                <div className="fixed sm:absolute right-4 sm:right-0 left-4 sm:left-auto top-[72px] sm:top-full sm:mt-2 sm:w-80 rounded-2xl bg-[#11161E] border border-[#1E2533] shadow-2xl overflow-hidden z-50">
                  <div className="px-4 py-3 border-b border-[#1E2533] flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Payouts</span>
                    <span className="text-[11px] font-mono tabular-nums text-[#6E7681]">
                      {payoutHistory.length}
                    </span>
                  </div>

                  {payoutHistory.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[#6E7681]">
                      No payouts yet
                    </div>
                  ) : (
                    <div className="max-h-80 overflow-y-auto divide-y divide-[#1E2533] text-xs">
                      {payoutHistory.slice(0, 20).map((item, idx) => (
                        <div
                          key={item.id || `${item.transactionSignature || idx}-${idx}`}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#171D27]/50 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-white">
                              {formatPayoutLabel(item.category)}
                            </div>
                            <div className="font-mono text-[11px] text-[#6E7681] mt-0.5 truncate">
                              {item.sourceWallet ? formatAddress(item.sourceWallet, 4) : '—'}
                              {item.timestamp && (
                                <>
                                  <span aria-hidden="true" className="mx-1.5 text-[#363E4D]">·</span>
                                  <span>{formatShortDate(item.timestamp)}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-bold tabular-nums text-emerald-400">
                              +{Number(item.amount || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                            </span>
                            {isLikelySolanaSignature(item.transactionSignature) && (
                              <a
                                href={getExplorerUrl(item.transactionSignature, 'tx', config.network)}
                                target="_blank"
                                rel="noreferrer"
                                aria-label="View transaction"
                                className="text-[#6E7681] hover:text-[#F5A623] transition-colors"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setShowPayouts(false);
                setShowStats(false);
                setShowSearchBar((prev) => !prev);
              }}
              className={`p-2 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                showSearchBar || isPreviewMode
                  ? 'bg-[#171D27] text-[#F5A623] border-[#F5A623]/40'
                  : 'bg-[#11161E] hover:bg-[#171D27] text-[#8B949E] hover:text-white border-[#1E2533]'
              }`}
              title="Look up member ID"
              aria-label="Look up member ID"
            >
              <Search className="w-4 h-4" />
            </button>

            <div
              title="SOL wallet balance"
              className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#11161E] border border-[#1E2533] text-xs font-mono tabular-nums text-white shrink-0 whitespace-nowrap"
            >
              <SolanaLogo className="w-3.5 h-3.5 shrink-0" />
              <span className="font-semibold">{solBalance.toFixed(3)}</span>
              <span className="text-[#8B949E] font-sans text-[11px]">SOL</span>
            </div>

            <div className="hidden lg:block wallet-btn-custom shrink-0">
              <WalletMultiButton className="!bg-[#F5A623] hover:!bg-[#e59917] !text-[#0B0E11] !font-bold !h-9 !px-4 !rounded-lg !text-xs !border-none cursor-pointer" />
            </div>

            <div className="relative lg:hidden" ref={menuRef}>
              <button
                type="button"
                onClick={() => {
                  setShowPayouts(false);
                  setShowStats(false);
                  setShowSearchBar(false);
                  setIsMenuOpen((prev) => !prev);
                }}
                className={`flex items-center justify-center w-9 h-9 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  isMenuOpen
                    ? 'bg-[#171D27] text-[#F5A623] border-[#F5A623]/40'
                    : 'bg-[#11161E] hover:bg-[#171D27] border-[#1E2533] text-white'
                }`}
                aria-label="Open menu"
                aria-expanded={isMenuOpen}
              >
                {isMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>

              {isMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-xl bg-[#11161E] border border-[#1E2533] shadow-2xl overflow-hidden z-50">
                  <nav className="p-1.5 space-y-0.5" aria-label="Menu navigation">
                    {MENU_NAV_ITEMS.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNavClick(item.id)}
                          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                            isActive
                              ? 'bg-[#171D27] text-[#F5A623]'
                              : 'text-[#C9D1D9] hover:text-white hover:bg-[#171D27]/60'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        if (onOpenTokenGuide) {
                          onOpenTokenGuide();
                        } else {
                          setActiveTab('token-info');
                        }
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                        activeTab === 'token-info'
                          ? 'bg-[#171D27] text-[#F5A623]'
                          : 'text-[#C9D1D9] hover:text-white hover:bg-[#171D27]/60'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>Token Info</span>
                    </button>
                  </nav>

                  <div className="p-2.5 border-t border-[#1E2533] space-y-2 bg-[#0D1117]/60">
                    <div className="flex items-center justify-between text-[11px] text-[#8B949E] px-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        <SolanaLogo className="w-3 h-3" />
                        <span>Balance</span>
                      </span>
                      <span className="font-mono tabular-nums text-white font-semibold">
                        {solBalance.toFixed(3)} SOL
                      </span>
                    </div>
                    <div className="wallet-btn-custom w-full flex justify-center">
                      <WalletMultiButton className="!w-full !justify-center !bg-[#F5A623] hover:!bg-[#e59917] !text-[#0B0E11] !font-bold !h-8 !px-3 !rounded-lg !text-xs !border-none cursor-pointer" />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          )}
        </div>

        {/* Overlaid Member Lookup Bar (zero layout shift when toggled) */}
        {!isLanding && showSearchBar && (
          <div className="absolute left-0 right-0 top-full border-b border-[#1E2533] bg-[#11161E]/95 backdrop-blur-md py-2.5 px-4 shadow-2xl z-50">
            <div className="max-w-xl mx-auto flex items-center gap-2">
              <form
                onSubmit={handlePreviewFormSubmit}
                className="flex-1 flex items-center gap-2 bg-[#0B0E11] px-3 py-1.5 rounded-lg border border-[#1E2533] focus-within:border-[#F5A623]/50"
              >
                <Search className="w-3.5 h-3.5 text-[#8B949E] shrink-0" />
                <input
                  type="text"
                  value={previewIdInput}
                  onChange={(e) => setPreviewIdInput(e.target.value)}
                  placeholder="Enter member ID or wallet address"
                  autoFocus
                  className="bg-transparent text-white font-mono text-xs flex-1 min-w-0 focus:outline-none placeholder:text-[#4E5766]"
                />
                <button
                  type="submit"
                  className="px-3 py-1 rounded-md bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] font-semibold text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
                >
                  View
                </button>
              </form>
              <button
                type="button"
                onClick={() => setShowSearchBar(false)}
                aria-label="Close search"
                className="p-1.5 rounded-lg text-[#8B949E] hover:text-white hover:bg-[#171D27] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </header>
    </>
  );
};
