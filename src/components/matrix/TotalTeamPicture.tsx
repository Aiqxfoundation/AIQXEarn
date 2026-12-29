import React, { FC, useState, useEffect, useCallback, useRef } from 'react';
import {
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  Search,
  X,
  ArrowUpRight,
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
  GitBranch,
  AlertCircle,
} from 'lucide-react';
import { UserRecord } from '../../lib/referral-engine';
import { AppConfig, formatAddress, getExplorerUrl } from '../../lib/solana';
import { GROWTH_TIERS } from '../../lib/tiers';
import { useToast } from '../AppToastProvider';

interface TeamNode {
  id: number;
  wallet: string;
  sponsorId: number | null;
  joinTime: string;
  activeLevels: number[];
  maxActiveSlot: number;
  directSubCount?: number;
  totalSubCount?: number;
}

interface TeamMetrics {
  totalTeamCount: number;
  allDepthTotalCount?: number;
  deeperCount?: number;
  directCount: number;
  secondGenCount: number;
  thirdGenCount: number;
}

interface TeamSummaryData {
  rootUser: TeamNode & {
    totalTeamCount: number;
    allDepthTotalCount?: number;
    directPartnersCount: number;
  };
  metrics: TeamMetrics;
}

interface ChildPageState {
  items: TeamNode[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
}

interface MemberRow {
  id: number;
  wallet: string;
  line: 'L1' | 'L2' | 'L3';
  lineShare: string;
  activeLevels: number[];
  joinTime: string;
  sponsorId: number | null;
  directSubCount?: number;
}

interface TotalTeamPictureProps {
  config: AppConfig;
  currentUser: UserRecord | null;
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
  onPreviewMemberId?: (id: number) => void;
  onNavigateToSlots?: () => void;
  onBack?: () => void;
}

const TREE_PAGE_SIZE = 30;
const MEMBERS_PAGE_SIZE = 50;

const EMPTY_CHILD_PAGE: ChildPageState = {
  items: [],
  total: 0,
  hasMore: false,
  loading: false,
  loadingMore: false,
  error: null,
};

const formatJoinDate = (iso?: string): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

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

interface ExplorerColumnProps {
  title: string;
  share: string;
  accentClass: string;
  totalCount: number;
  state: ChildPageState;
  parentSelected: boolean;
  emptyPrompt: string;
  emptyMessage: string;
  selectedId: number | null;
  onSelect: (node: TeamNode) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

const ExplorerColumn: FC<ExplorerColumnProps> = ({
  title,
  share,
  accentClass,
  totalCount,
  state,
  parentSelected,
  emptyPrompt,
  emptyMessage,
  selectedId,
  onSelect,
  onLoadMore,
  onRetry,
}) => {
  const effectiveTotal = parentSelected ? Math.max(totalCount, state.total) : 0;

  return (
    <div className="flex flex-col h-[320px] md:h-full min-h-0 rounded-2xl bg-[#0D1117] border border-white/[0.06] overflow-hidden">
      {/* Column Header */}
      <div className="shrink-0 h-11 px-4 border-b border-white/[0.06] bg-[#121821] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`text-xs font-semibold ${accentClass}`}>{title}</span>
          <span className="text-[11px] font-mono text-[#6E7681]">{share}</span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#8B949E]">
          {parentSelected ? effectiveTotal.toLocaleString() : '—'}
        </span>
      </div>

      {/* Scrollable Node List */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#171D27]">
        {!parentSelected ? (
          <div className="h-full flex items-center justify-center px-5 text-center text-xs text-[#5C6678]">
            {emptyPrompt}
          </div>
        ) : state.loading ? (
          <div className="p-3 space-y-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-[58px] rounded-xl bg-[#11161E] border border-[#1E2533] animate-pulse"
              />
            ))}
          </div>
        ) : state.error ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 px-5 text-center">
            <span className="text-xs text-rose-300">{state.error}</span>
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1.5 rounded-lg bg-[#171D28] hover:bg-[#1E2533] text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : state.items.length === 0 ? (
          <div className="h-full flex items-center justify-center px-5 text-center text-xs text-[#5C6678]">
            {emptyMessage}
          </div>
        ) : (
          <>
            {state.items.map((node) => {
              const isSelected = selectedId === node.id;
              const childCount = node.directSubCount ?? 0;
              const teamCount = node.totalSubCount ?? 0;

              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelect(node)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-[#F5A623]/[0.12] ring-1 ring-inset ring-[#F5A623]/30'
                      : 'hover:bg-[#151C28]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${
                          isSelected ? 'text-[#F5A623]' : 'text-white'
                        }`}
                      >
                        ID {node.id}
                      </span>
                      {node.wallet && (
                        <span className="font-mono text-[11px] text-[#6E7681] truncate">
                          {formatAddress(node.wallet, 4)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <TierBars activeLevels={node.activeLevels || []} showCount />
                      {teamCount > childCount && (
                        <span className="font-mono text-[10px] tabular-nums text-[#7D8590]">
                          {teamCount.toLocaleString()} team
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center gap-1.5">
                    {childCount > 0 ? (
                      <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-[#11161E] border border-[#1E2533] font-mono text-[11px] tabular-nums text-[#C9D1D9]">
                        {childCount.toLocaleString()}
                        <ChevronRight className="w-3 h-3 text-[#6E7681]" />
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] text-[#4E5766]">0</span>
                    )}
                  </div>
                </button>
              );
            })}

            {state.hasMore && (
              <div className="p-3 bg-[#0B0E11]/60">
                <button
                  type="button"
                  onClick={onLoadMore}
                  disabled={state.loadingMore}
                  className="w-full py-2 rounded-lg bg-[#11161E] hover:bg-[#171D28] border border-[#1E2533] text-xs font-medium text-[#C9D1D9] hover:text-white transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  {state.loadingMore && <RefreshCw className="w-3 h-3 animate-spin" />}
                  <span>
                    {state.loadingMore
                      ? 'Loading…'
                      : `Load more (${(state.total - state.items.length).toLocaleString()} left)`}
                  </span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export const TotalTeamPicture: FC<TotalTeamPictureProps> = ({
  config,
  currentUser,
  referrals,
  onPreviewMemberId,
  onBack,
}) => {
  const { showError, showWarning } = useToast();
  const [viewMode, setViewMode] = useState<'tree' | 'members'>('tree');
  const [viewedTarget, setViewedTarget] = useState<string | null>(null);
  const [jumpInput, setJumpInput] = useState<string>('');
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);

  // Summary state (tiny ~2 KB response)
  const [summaryLoading, setSummaryLoading] = useState<boolean>(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryData, setSummaryData] = useState<TeamSummaryData | null>(null);

  // Selected branch path inside 3-Column Progressive Explorer
  const [selectedL1, setSelectedL1] = useState<TeamNode | null>(null);
  const [selectedL2, setSelectedL2] = useState<TeamNode | null>(null);
  const [selectedMember, setSelectedMember] = useState<{
    id: number;
    wallet: string;
    line: string;
    activeLevels: number[];
    joinTime: string;
    directSubCount?: number;
  } | null>(null);

  // Progressive child pages for L1 / L2 / L3 columns
  const [l1State, setL1State] = useState<ChildPageState>(EMPTY_CHILD_PAGE);
  const [l2State, setL2State] = useState<ChildPageState>(EMPTY_CHILD_PAGE);
  const [l3State, setL3State] = useState<ChildPageState>(EMPTY_CHILD_PAGE);

  // Client-side cache for fetched child lists keyed by `${parentId}`
  const childCacheRef = useRef<Map<number, { items: TeamNode[]; total: number; hasMore: boolean }>>(
    new Map()
  );
  const summarySeqRef = useRef<number>(0);
  const colSeqRef = useRef<{ l1: number; l2: number; l3: number }>({ l1: 0, l2: 0, l3: 0 });

  // Server-side paginated Members table state
  const [lineFilter, setLineFilter] = useState<'all' | 'L1' | 'L2' | 'L3'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedQuery, setDebouncedQuery] = useState<string>('');
  const [membersPage, setMembersPage] = useState<number>(0);
  const [membersState, setMembersState] = useState<{
    rows: MemberRow[];
    totalFiltered: number;
    loading: boolean;
    error: string | null;
  }>({ rows: [], totalFiltered: 0, loading: false, error: null });
  const membersSeqRef = useRef<number>(0);

  const activeRootTarget = viewedTarget || (currentUser?.id ? String(currentUser.id) : currentUser?.wallet || '1');

  // Debounce member search input so typing never hammers the API
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setMembersPage(0);
    }, 200);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  const fetchChildrenPage = useCallback(
    async (
      parentId: number,
      column: 'l1' | 'l2' | 'l3',
      offset: number,
      append: boolean,
      forceFresh = false
    ) => {
      const setColState = column === 'l1' ? setL1State : column === 'l2' ? setL2State : setL3State;

      // Return instant cached first page when switching back to a previously opened node
      if (!append && offset === 0 && !forceFresh && childCacheRef.current.has(parentId)) {
        const cached = childCacheRef.current.get(parentId)!;
        setColState({
          items: cached.items,
          total: cached.total,
          hasMore: cached.hasMore,
          loading: false,
          loadingMore: false,
          error: null,
        });
        return;
      }

      const seq = ++colSeqRef.current[column];
      setColState((prev) => ({
        ...prev,
        loading: !append,
        loadingMore: append,
        error: null,
        ...(append ? {} : { items: [], hasMore: false }),
      }));

      try {
        const res = await fetch(
          `/api/team/children/${encodeURIComponent(String(parentId))}?offset=${offset}&limit=${TREE_PAGE_SIZE}`
        );
        const json = await res.json();
        if (seq !== colSeqRef.current[column]) return;

        if (!res.ok || !json?.success) {
          const msg = json?.error || 'Could not load members.';
          setColState((prev) => ({
            ...prev,
            loading: false,
            loadingMore: false,
            error: msg,
          }));
          if (append || forceFresh) {
            showError(msg, { title: 'Community Load Failed' });
          }
          return;
        }

        const newItems: TeamNode[] = Array.isArray(json.children) ? json.children : [];
        const total = Number(json.total) || 0;
        const hasMore = Boolean(json.hasMore);

        setColState((prev) => {
          const merged = append ? [...prev.items, ...newItems] : newItems;
          childCacheRef.current.set(parentId, { items: merged, total, hasMore });
          return {
            items: merged,
            total,
            hasMore,
            loading: false,
            loadingMore: false,
            error: null,
          };
        });
      } catch (err: any) {
        if (seq !== colSeqRef.current[column]) return;
        const msg = err?.message || 'Unable to load branch.';
        setColState((prev) => ({
          ...prev,
          loading: false,
          loadingMore: false,
          error: msg,
        }));
        if (append || forceFresh) {
          showError(err || msg, { title: 'Connection Issue' });
        }
      }
    },
    [showError]
  );

  // Load lightweight summary (?summary=1) + first page of L1 children
  const loadRootSummary = useCallback(
    async (targetOverride?: string, forceFresh = false) => {
      const target = targetOverride ?? activeRootTarget;
      const seq = ++summarySeqRef.current;
      setSummaryLoading(true);
      setSummaryError(null);

      if (forceFresh) {
        childCacheRef.current.clear();
      }

      try {
        const res = await fetch(`/api/team/picture/${encodeURIComponent(target)}?summary=1`);
        const json = await res.json();
        if (seq !== summarySeqRef.current) return;

        if (!res.ok || !json?.success) {
          const msg = json?.error || 'Member not found.';
          setSummaryError(msg);
          setSummaryLoading(false);
          showError(msg, {
            title: res.status === 404 ? 'Member Not Found' : 'Community Load Failed',
            onRetry:
              res.status === 404
                ? undefined
                : () => {
                    void loadRootSummary(target, true);
                  },
          });
          return;
        }

        const nextSummary: TeamSummaryData = {
          rootUser: json.rootUser,
          metrics: json.metrics,
        };
        setSummaryData(nextSummary);
        setSummaryLoading(false);

        setSelectedL1(null);
        setSelectedL2(null);
        setL2State(EMPTY_CHILD_PAGE);
        setL3State(EMPTY_CHILD_PAGE);
        setSelectedMember({
          id: nextSummary.rootUser.id,
          wallet: nextSummary.rootUser.wallet,
          line: 'Root',
          activeLevels: nextSummary.rootUser.activeLevels || [],
          joinTime: nextSummary.rootUser.joinTime || '',
          directSubCount: nextSummary.metrics.directCount,
        });

        // Kick off lazy load of ONLY the first 30 L1 members
        if (nextSummary.rootUser.id != null) {
          fetchChildrenPage(nextSummary.rootUser.id, 'l1', 0, false, forceFresh);
        }
      } catch (err: any) {
        if (seq !== summarySeqRef.current) return;
        const msg = err?.message || 'Unable to load community summary.';
        setSummaryError(msg);
        setSummaryLoading(false);
        showError(err || msg, {
          title: 'Connection Issue',
          onRetry: () => {
            void loadRootSummary(target, true);
          },
        });
      }
    },
    [activeRootTarget, fetchChildrenPage, showError]
  );

  useEffect(() => {
    loadRootSummary();
  }, [loadRootSummary]);

  // Fetch one server-side paginated slice whenever Members tab is active
  const fetchMembersPage = useCallback(async () => {
    if (viewMode !== 'members') return;
    const seq = ++membersSeqRef.current;
    setMembersState((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const offset = membersPage * MEMBERS_PAGE_SIZE;
      const params = new URLSearchParams({
        line: lineFilter,
        q: debouncedQuery,
        offset: String(offset),
        limit: String(MEMBERS_PAGE_SIZE),
      });
      const res = await fetch(
        `/api/team/members/${encodeURIComponent(activeRootTarget)}?${params.toString()}`
      );
      const json = await res.json();
      if (seq !== membersSeqRef.current) return;

      if (!res.ok || !json?.success) {
        const msg = json?.error || 'Could not load members.';
        setMembersState({
          rows: [],
          totalFiltered: 0,
          loading: false,
          error: msg,
        });
        showError(msg, {
          title: 'Members Load Failed',
          onRetry: () => {
            void fetchMembersPage();
          },
        });
        return;
      }

      if (json.rootUser && json.metrics) {
        setSummaryData({ rootUser: json.rootUser, metrics: json.metrics });
      }

      setMembersState({
        rows: Array.isArray(json.rows) ? json.rows : [],
        totalFiltered: Number(json.totalFiltered) || 0,
        loading: false,
        error: null,
      });
    } catch (err: any) {
      if (seq !== membersSeqRef.current) return;
      const msg = err?.message || 'Unable to load members.';
      setMembersState({
        rows: [],
        totalFiltered: 0,
        loading: false,
        error: msg,
      });
      showError(err || msg, {
        title: 'Connection Issue',
        onRetry: () => {
          void fetchMembersPage();
        },
      });
    }
  }, [viewMode, activeRootTarget, lineFilter, debouncedQuery, membersPage, showError]);

  useEffect(() => {
    fetchMembersPage();
  }, [fetchMembersPage]);

  const handleSelectL1 = useCallback(
    (node: TeamNode) => {
      setSelectedL1(node);
      setSelectedL2(null);
      setL3State(EMPTY_CHILD_PAGE);
      setSelectedMember({
        id: node.id,
        wallet: node.wallet,
        line: 'Direct / 50%',
        activeLevels: node.activeLevels || [],
        joinTime: node.joinTime || '',
        directSubCount: node.directSubCount,
      });
      fetchChildrenPage(node.id, 'l2', 0, false);
    },
    [fetchChildrenPage]
  );

  const handleSelectL2 = useCallback(
    (node: TeamNode) => {
      setSelectedL2(node);
      setSelectedMember({
        id: node.id,
        wallet: node.wallet,
        line: '2nd Line / 30%',
        activeLevels: node.activeLevels || [],
        joinTime: node.joinTime || '',
        directSubCount: node.directSubCount,
      });
      fetchChildrenPage(node.id, 'l3', 0, false);
    },
    [fetchChildrenPage]
  );

  const handleSelectL3 = useCallback((node: TeamNode) => {
    setSelectedMember({
      id: node.id,
      wallet: node.wallet,
      line: '3rd Line / 5%',
      activeLevels: node.activeLevels || [],
      joinTime: node.joinTime || '',
      directSubCount: node.directSubCount,
    });
  }, []);

  const handleViewCommunity = useCallback((idOrWallet: string | number) => {
    setViewedTarget(String(idOrWallet));
    setMembersPage(0);
    setSearchQuery('');
    setDebouncedQuery('');
    setLineFilter('all');
  }, []);

  const handleResetToDefault = useCallback(() => {
    setViewedTarget(null);
    setMembersPage(0);
    setSearchQuery('');
    setDebouncedQuery('');
    setLineFilter('all');
  }, []);

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = jumpInput.trim();
    if (!cleaned) return;
    handleViewCommunity(cleaned);
    setJumpInput('');
  };

  const copyAddress = async (addr: string) => {
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedWallet(addr);
      window.setTimeout(() => setCopiedWallet(null), 1600);
    } catch {
      showWarning('Unable to copy to clipboard. Please copy the address manually.', {
        title: 'Copy Blocked',
      });
    }
  };

  const metrics: TeamMetrics = summaryData?.metrics ?? {
    totalTeamCount: viewedTarget ? 0 : referrals.totalNetworkCount,
    directCount: viewedTarget ? 0 : referrals.l1Count,
    secondGenCount: viewedTarget ? 0 : referrals.l2Count,
    thirdGenCount: viewedTarget ? 0 : referrals.l3Count,
    deeperCount: 0,
  };

  const rootUser =
    summaryData?.rootUser ??
    (!viewedTarget && currentUser
      ? {
          id: currentUser.id || 0,
          wallet: currentUser.wallet,
          sponsorId: currentUser.sponsorId ?? null,
          joinTime: currentUser.joinTime || '',
          activeLevels: currentUser.activeLevels || [],
          maxActiveSlot: currentUser.activeLevels?.length ? Math.max(...currentUser.activeLevels) : 0,
          totalTeamCount: referrals.totalNetworkCount,
          directPartnersCount: referrals.l1Count,
        }
      : null);

  const isInitialLoad = summaryLoading && !summaryData;
  const totalPages = Math.max(1, Math.ceil(membersState.totalFiltered / MEMBERS_PAGE_SIZE));
  const rangeStart = membersState.totalFiltered === 0 ? 0 : membersPage * MEMBERS_PAGE_SIZE + 1;
  const rangeEnd = Math.min(
    membersState.totalFiltered,
    membersPage * MEMBERS_PAGE_SIZE + membersState.rows.length
  );

  return (
    <div className="py-2 sm:py-3 w-full space-y-5 sm:space-y-6">
      {/* 1. STANDALONE RESPONSIVE HEADER */}
      <header className="w-full rounded-2xl bg-[#11161E] border border-white/[0.06] shadow-[0_8px_28px_rgba(0,0,0,0.24)] px-4 sm:px-7 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
        <div className="flex items-center justify-between gap-3 min-w-0 flex-1">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Home"
                className="w-9 h-9 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-[#C9D1D9] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
              <div className="space-y-1 min-w-0 flex-1">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-none truncate">
                  Community
                </h1>
                <div className="text-xs text-[#7D8590] font-mono tabular-nums whitespace-nowrap truncate">
                  {rootUser ? `ID ${rootUser.id}` : '—'}
                  <span aria-hidden="true" className="mx-2 text-[#364152]">/</span>
                  <span>
                    {metrics.totalTeamCount.toLocaleString()} member
                    {metrics.totalTeamCount === 1 ? '' : 's'}
                  </span>
                  {(metrics.deeperCount ?? 0) > 0 && (
                    <>
                      <span aria-hidden="true" className="mx-2 text-[#364152]">/</span>
                      <span className="text-[#E6C07B]">
                        +{(metrics.deeperCount ?? 0).toLocaleString()} beyond L3
                      </span>
                    </>
                  )}
                  {viewedTarget && currentUser?.id && rootUser?.id !== currentUser.id && (
                    <>
                      <span aria-hidden="true" className="mx-2 text-[#364152]">/</span>
                      <button
                        type="button"
                        onClick={handleResetToDefault}
                        className="text-[#F5A623] hover:text-amber-300 transition-colors cursor-pointer"
                      >
                        Back to ID {currentUser.id}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (viewMode === 'tree') {
                  loadRootSummary(activeRootTarget, true);
                } else {
                  loadRootSummary(activeRootTarget, true);
                  fetchMembersPage();
                }
              }}
              aria-label="Refresh community"
              className="sm:hidden w-9 h-9 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-[#C9D1D9] hover:text-[#F5A623] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${summaryLoading ? 'animate-spin text-[#F5A623]' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                if (viewMode === 'tree') {
                  loadRootSummary(activeRootTarget, true);
                } else {
                  loadRootSummary(activeRootTarget, true);
                  fetchMembersPage();
                }
              }}
              aria-label="Refresh community"
              className="hidden sm:inline-flex w-9 h-9 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-[#C9D1D9] hover:text-[#F5A623] items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${summaryLoading ? 'animate-spin text-[#F5A623]' : ''}`} />
            </button>

            <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-[#0B0E11] border border-white/[0.08] w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`sm:w-[88px] text-center py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 ${
                  viewMode === 'tree'
                    ? 'bg-[#F5A623] text-[#0B0E11]'
                    : 'text-[#8B949E] hover:text-white'
                }`}
              >
                Explorer
              </button>
              <button
                type="button"
                onClick={() => setViewMode('members')}
                className={`sm:w-[88px] text-center py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 ${
                  viewMode === 'members'
                    ? 'bg-[#F5A623] text-[#0B0E11]'
                    : 'text-[#8B949E] hover:text-white'
                }`}
              >
                Members
              </button>
            </div>
          </div>
      </header>

      {summaryError && (
        <div
          role="alert"
          className="aiqx-popover-in relative overflow-hidden rounded-2xl px-4 py-3 bg-[#0F131A]/95 backdrop-blur-xl border border-rose-500/25 shadow-[0_16px_40px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.05)] flex items-center justify-between gap-3 text-xs"
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-rose-500/12 border border-rose-500/25 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-rose-400" />
            </span>
            <span className="text-[#E6EDF3] truncate">{summaryError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadRootSummary(activeRootTarget, true)}
              className="h-8 px-3.5 rounded-xl bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] font-bold transition-colors cursor-pointer active:scale-[0.97]"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setSummaryError(null)}
              aria-label="Dismiss error"
              className="w-8 h-8 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[#9AA4B2] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 2. STANDALONE 4-COLUMN KPI CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Total</div>
          <div className="mt-2 text-2xl font-mono tabular-nums font-bold text-white leading-none">
            {isInitialLoad ? '—' : metrics.totalTeamCount.toLocaleString()}
          </div>
        </div>

        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">Direct / 50%</div>
          <div className="mt-2 text-2xl font-mono tabular-nums font-bold text-[#F5A623] leading-none">
            {isInitialLoad ? '—' : metrics.directCount.toLocaleString()}
          </div>
        </div>

        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">2nd Line / 30%</div>
          <div className="mt-2 text-2xl font-mono tabular-nums font-bold text-[#E6C07B] leading-none">
            {isInitialLoad ? '—' : metrics.secondGenCount.toLocaleString()}
          </div>
        </div>

        <div className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5">
          <div className="text-xs font-medium text-[#8B949E]">3rd Line / 5%</div>
          <div className="mt-2 text-2xl font-mono tabular-nums font-bold text-[#C9D1D9] leading-none">
            {isInitialLoad ? '—' : metrics.thirdGenCount.toLocaleString()}
          </div>
        </div>
      </div>

      {/* 3. STANDALONE WORKSPACE PANEL */}
      <section className="w-full rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_10px_32px_rgba(0,0,0,0.26)] overflow-hidden">
          {/* ══════════════════════════════════════════════════════════════════
              VIEW 1: PROGRESSIVE 3-COLUMN BRANCH EXPLORER (ZERO HANG AT ANY SCALE)
             ══════════════════════════════════════════════════════════════════ */}
          {viewMode === 'tree' && (
            <div className="w-full">
              {/* Path Breadcrumb & Jump-to-ID Toolbar */}
              <div className="min-h-[56px] px-5 sm:px-7 py-3 border-b border-white/[0.06] flex items-center justify-between gap-3">
                <nav
                  aria-label="Selected branch path"
                  className="flex items-center gap-1.5 text-xs font-mono min-w-0 overflow-x-auto whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedL1(null);
                      setSelectedL2(null);
                      setL2State(EMPTY_CHILD_PAGE);
                      setL3State(EMPTY_CHILD_PAGE);
                      if (rootUser) {
                        setSelectedMember({
                          id: rootUser.id,
                          wallet: rootUser.wallet,
                          line: 'Root',
                          activeLevels: rootUser.activeLevels || [],
                          joinTime: rootUser.joinTime || '',
                          directSubCount: metrics.directCount,
                        });
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer ${
                      !selectedL1
                        ? 'bg-[#171D28] text-[#F5A623] font-bold'
                        : 'text-[#8B949E] hover:text-white'
                    }`}
                  >
                    <GitBranch className="w-3 h-3" />
                    <span>ID {rootUser?.id ?? '—'}</span>
                  </button>

                  {selectedL1 && (
                    <>
                      <ChevronRight className="w-3.5 h-3.5 text-[#364152] shrink-0" />
                      <button
                        type="button"
                        onClick={() => handleSelectL1(selectedL1)}
                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                          selectedL1 && !selectedL2
                            ? 'bg-[#171D28] text-[#F5A623] font-bold'
                            : 'text-[#E6C07B] hover:text-white'
                        }`}
                      >
                        ID {selectedL1.id}
                      </button>
                    </>
                  )}

                  {selectedL2 && (
                    <>
                      <ChevronRight className="w-3.5 h-3.5 text-[#364152] shrink-0" />
                      <button
                        type="button"
                        onClick={() => handleSelectL2(selectedL2)}
                        className="px-2 py-1 rounded-md bg-[#171D28] text-white font-bold transition-colors cursor-pointer"
                      >
                        ID {selectedL2.id}
                      </button>
                    </>
                  )}
                </nav>

                <form
                  onSubmit={handleJumpSubmit}
                  className="relative w-36 sm:w-52 shrink-0"
                >
                  <Search className="w-3.5 h-3.5 text-[#5C6678] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={jumpInput}
                    onChange={(e) => setJumpInput(e.target.value)}
                    placeholder="Jump to ID…"
                    aria-label="Jump to member ID or wallet"
                    className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#0B0E11] border border-[#1E2533] text-xs font-mono text-white placeholder:text-[#4C5566] focus:outline-none focus:border-[#F5A623]/60"
                  />
                </form>
              </div>

              {/* 3 Breathing Synchronized Columns */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 sm:p-5 md:h-[480px] lg:h-[520px] bg-[#0B0E11]/40">
                <ExplorerColumn
                  title="Direct"
                  share="L1 · 50%"
                  accentClass="text-[#F5A623]"
                  totalCount={metrics.directCount}
                  state={l1State}
                  parentSelected={Boolean(rootUser)}
                  emptyPrompt="Loading root…"
                  emptyMessage="No direct referrals yet."
                  selectedId={selectedL1?.id ?? null}
                  onSelect={handleSelectL1}
                  onLoadMore={() => {
                    if (rootUser?.id != null && !l1State.loadingMore) {
                      fetchChildrenPage(rootUser.id, 'l1', l1State.items.length, true);
                    }
                  }}
                  onRetry={() => {
                    if (rootUser?.id != null) {
                      fetchChildrenPage(rootUser.id, 'l1', 0, false, true);
                    }
                  }}
                />

                <ExplorerColumn
                  title="2nd Line"
                  share="L2 · 30%"
                  accentClass="text-[#E6C07B]"
                  totalCount={selectedL1?.directSubCount ?? 0}
                  state={l2State}
                  parentSelected={Boolean(selectedL1)}
                  emptyPrompt="Select a Direct member to expand their team."
                  emptyMessage="No members under this branch yet."
                  selectedId={selectedL2?.id ?? null}
                  onSelect={handleSelectL2}
                  onLoadMore={() => {
                    if (selectedL1 && !l2State.loadingMore) {
                      fetchChildrenPage(selectedL1.id, 'l2', l2State.items.length, true);
                    }
                  }}
                  onRetry={() => {
                    if (selectedL1) {
                      fetchChildrenPage(selectedL1.id, 'l2', 0, false, true);
                    }
                  }}
                />

                <ExplorerColumn
                  title="3rd Line"
                  share="L3 · 5%"
                  accentClass="text-[#C9D1D9]"
                  totalCount={selectedL2?.directSubCount ?? 0}
                  state={l3State}
                  parentSelected={Boolean(selectedL2)}
                  emptyPrompt="Select a 2nd Line member to expand their team."
                  emptyMessage="No members under this branch yet."
                  selectedId={selectedMember?.id ?? null}
                  onSelect={handleSelectL3}
                  onLoadMore={() => {
                    if (selectedL2 && !l3State.loadingMore) {
                      fetchChildrenPage(selectedL2.id, 'l3', l3State.items.length, true);
                    }
                  }}
                  onRetry={() => {
                    if (selectedL2) {
                      fetchChildrenPage(selectedL2.id, 'l3', 0, false, true);
                    }
                  }}
                />
              </div>

              {/* Persistent Bottom Inspector Strip */}
              {selectedMember && (
                <div className="px-5 sm:px-8 py-3 border-t border-[#1E2533] bg-[#131822]/90 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs min-w-0">
                    <span className="font-mono font-bold text-white tabular-nums">
                      ID {selectedMember.id}
                    </span>
                    <span aria-hidden="true" className="text-[#364152]">/</span>
                    <span className="text-[#F5A623] font-medium">{selectedMember.line}</span>
                    {selectedMember.wallet && (
                      <>
                        <span aria-hidden="true" className="text-[#364152]">/</span>
                        <div className="inline-flex items-center gap-1.5 font-mono text-[#8B949E]">
                          <span>{formatAddress(selectedMember.wallet)}</span>
                          <button
                            type="button"
                            onClick={() => copyAddress(selectedMember.wallet)}
                            aria-label="Copy wallet"
                            className="hover:text-white transition-colors cursor-pointer"
                          >
                            {copiedWallet === selectedMember.wallet ? (
                              <Check className="w-3.5 h-3.5 text-[#F5A623]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <a
                            href={getExplorerUrl(selectedMember.wallet, 'address', config.network)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="View on Explorer"
                            className="hover:text-[#F5A623] transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </>
                    )}
                    {selectedMember.joinTime && (
                      <>
                        <span aria-hidden="true" className="text-[#364152] hidden sm:inline">/</span>
                        <span className="text-[#7D8590] hidden sm:inline">
                          {formatJoinDate(selectedMember.joinTime)}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {rootUser && selectedMember.id !== rootUser.id && (
                      <button
                        type="button"
                        onClick={() => handleViewCommunity(selectedMember.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#1C2331] hover:bg-[#263042] border border-[#2D3648] text-white font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Set as Root
                      </button>
                    )}
                    {onPreviewMemberId && (
                      <button
                        type="button"
                        onClick={() => onPreviewMemberId(selectedMember.id)}
                        className="px-3.5 py-1.5 rounded-lg bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] font-bold text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Inspect</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              VIEW 2: SERVER-SIDE PAGINATED MEMBERS TABLE (MAX 50 ROWS IN DOM)
             ══════════════════════════════════════════════════════════════════ */}
          {viewMode === 'members' && (
            <div className="w-full">
              {/* Filter & Search Bar */}
              <div className="min-h-[56px] px-5 sm:px-7 py-3 border-b border-white/[0.06] flex items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0B0E11] border border-white/[0.08] shrink-0 overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: 'All', count: metrics.totalTeamCount },
                      { id: 'L1', label: 'L1', count: metrics.directCount },
                      { id: 'L2', label: 'L2', count: metrics.secondGenCount },
                      { id: 'L3', label: 'L3', count: metrics.thirdGenCount },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setLineFilter(tab.id);
                        setMembersPage(0);
                      }}
                      className={`px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                        lineFilter === tab.id
                          ? 'bg-[#171D28] text-white'
                          : 'text-[#7D8590] hover:text-white'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className="hidden sm:inline font-mono text-[10px] tabular-nums text-[#6E7681]">
                        {tab.count.toLocaleString()}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 max-w-[160px] sm:flex-none sm:w-60 sm:max-w-none min-w-0">
                  <Search className="w-3.5 h-3.5 text-[#5C6678] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ID or wallet"
                    aria-label="Search members by ID or wallet"
                    className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#0B0E11] border border-[#1E2533] text-xs font-mono text-white placeholder:text-[#4C5566] focus:outline-none focus:border-[#F5A623]/60"
                  />
                </div>
              </div>

              <div className="w-full h-[460px] sm:h-[500px] overflow-auto">
                {membersState.loading ? (
                  <div className="h-full divide-y divide-[#1E2533]">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="h-12 px-5 sm:px-8 flex items-center justify-between">
                        <div className="h-3 w-48 rounded bg-[#1A2130] animate-pulse" />
                        <div className="h-3 w-20 rounded bg-[#1A2130] animate-pulse" />
                      </div>
                    ))}
                  </div>
                ) : membersState.error ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-6 text-center text-xs text-rose-300">
                    <span>{membersState.error}</span>
                    <button
                      type="button"
                      onClick={fetchMembersPage}
                      className="px-3 py-1.5 rounded-lg bg-[#171D28] text-white font-semibold hover:bg-[#1E2533] transition-colors cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                ) : membersState.rows.length === 0 ? (
                  <div className="w-full h-full flex items-center justify-center px-6 text-center text-xs text-[#7D8590]">
                    {metrics.totalTeamCount === 0
                      ? 'No community members yet.'
                      : 'No members match your filter.'}
                  </div>
                ) : (
                  <table className="w-full min-w-[780px] table-fixed text-left border-collapse">
                    <colgroup>
                      <col className="w-[10%]" />
                      <col className="w-[13%]" />
                      <col className="w-[24%]" />
                      <col className="w-[13%]" />
                      <col className="w-[9%]" />
                      <col className="w-[13%]" />
                      <col className="w-[18%]" />
                    </colgroup>
                    <thead className="sticky top-0 z-10 bg-[#0D1117]">
                      <tr className="border-b border-[#1E2533] text-[11px] font-medium text-[#7D8590]">
                        <th className="py-3 px-5 sm:px-8">ID</th>
                        <th className="py-3 px-4">Line</th>
                        <th className="py-3 px-4">Wallet</th>
                        <th className="py-3 px-4">Tiers</th>
                        <th className="py-3 px-3 text-right">Direct</th>
                        <th className="py-3 px-4 text-right">Joined</th>
                        <th className="py-3 px-5 sm:px-8 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2533] text-xs">
                      {membersState.rows.map((row) => (
                        <tr key={row.id} className="h-12 hover:bg-[#131822] transition-colors">
                          <td className="py-3 px-5 sm:px-8 font-mono font-semibold text-white tabular-nums">
                            <button
                              type="button"
                              onClick={() => {
                                handleViewCommunity(row.id);
                                setViewMode('tree');
                              }}
                              title={`Explore ID ${row.id}'s team`}
                              className="hover:text-[#F5A623] transition-colors cursor-pointer"
                            >
                              {row.id}
                            </button>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`font-medium ${
                                row.line === 'L1'
                                  ? 'text-[#F5A623]'
                                  : row.line === 'L2'
                                  ? 'text-[#E6C07B]'
                                  : 'text-[#8B949E]'
                              }`}
                            >
                              {row.line}
                            </span>
                            <span aria-hidden="true" className="mx-1.5 text-[#364152]">/</span>
                            <span className="font-mono text-[#7D8590] tabular-nums">
                              {row.lineShare}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-[#8B949E] whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {row.wallet ? (
                                <>
                                  <span>{formatAddress(row.wallet)}</span>
                                  <button
                                    type="button"
                                    onClick={() => copyAddress(row.wallet)}
                                    aria-label="Copy wallet"
                                    className="text-[#5C6678] hover:text-white transition-colors cursor-pointer"
                                  >
                                    {copiedWallet === row.wallet ? (
                                      <Check className="w-3.5 h-3.5 text-[#F5A623]" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <a
                                    href={getExplorerUrl(row.wallet, 'address', config.network)}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label="View on Explorer"
                                    className="text-[#5C6678] hover:text-[#F5A623] transition-colors"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                </>
                              ) : (
                                <span className="text-[#6E7681]">—</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <TierBars activeLevels={row.activeLevels} showCount />
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[#C9D1D9] whitespace-nowrap">
                            {(row.directSubCount ?? 0).toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-[#7D8590] tabular-nums whitespace-nowrap">
                            {formatJoinDate(row.joinTime)}
                          </td>
                          <td className="py-3 px-5 sm:px-8 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  handleViewCommunity(row.id);
                                  setViewMode('tree');
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-xs font-semibold text-[#E6EDF3] hover:text-white transition-colors cursor-pointer"
                              >
                                Team
                              </button>
                              {onPreviewMemberId && (
                                <button
                                  type="button"
                                  onClick={() => onPreviewMemberId(row.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#F5A623]/15 hover:bg-[#F5A623]/25 border border-[#F5A623]/35 inline-flex items-center gap-1 text-xs font-semibold text-[#F5A623] hover:text-amber-300 transition-colors cursor-pointer"
                                >
                                  <span>Inspect</span>
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Pagination Footer */}
              <div className="px-5 sm:px-8 py-3 border-t border-[#1E2533] bg-[#0D1117]/80 flex items-center justify-between gap-3 text-xs">
                <span className="font-mono tabular-nums text-[#7D8590]">
                  {membersState.totalFiltered === 0
                    ? '0 results'
                    : `Showing ${rangeStart.toLocaleString()}–${rangeEnd.toLocaleString()} of ${membersState.totalFiltered.toLocaleString()}`}
                </span>

                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMembersPage((p) => Math.max(0, p - 1))}
                    disabled={membersPage <= 0 || membersState.loading}
                    aria-label="Previous page"
                    className="px-2.5 py-1.5 rounded-lg bg-[#0B0E11] hover:bg-[#171D28] border border-[#1E2533] text-[#C9D1D9] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Prev</span>
                  </button>
                  <span className="px-2.5 font-mono tabular-nums text-[#8B949E]">
                    {membersPage + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMembersPage((p) => Math.min(totalPages - 1, p + 1))}
                    disabled={membersPage + 1 >= totalPages || membersState.loading}
                    aria-label="Next page"
                    className="px-2.5 py-1.5 rounded-lg bg-[#0B0E11] hover:bg-[#171D28] border border-[#1E2533] text-[#C9D1D9] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer inline-flex items-center gap-1"
                  >
                    <span className="hidden sm:inline">Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
      </section>
    </div>
  );
};
