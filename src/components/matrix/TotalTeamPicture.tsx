import React, { FC, useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import {
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Search,
  X,
  ArrowUpRight,
  ArrowLeft,
} from 'lucide-react';
import { UserRecord } from '../../lib/referral-engine';
import { AppConfig, formatAddress, getExplorerUrl } from '../../lib/solana';
import { GROWTH_TIERS } from '../../lib/tiers';

interface TeamMemberNode {
  id: number;
  wallet: string;
  sponsorId: number | null;
  joinTime: string;
  activeLevels: number[];
  maxActiveSlot: number;
  subDownlines?: TeamMemberNode[];
  directSubCount?: number;
}

interface TeamPictureData {
  rootUser: {
    id: number;
    wallet: string;
    sponsorId: number | null;
    joinTime: string;
    activeLevels: number[];
    maxActiveSlot: number;
    totalTeamCount: number;
    allDepthTotalCount?: number;
    directPartnersCount: number;
  };
  directPartners: TeamMemberNode[];
  thirdGenMembers?: TeamMemberNode[];
  metrics: {
    totalTeamCount: number;
    allDepthTotalCount?: number;
    deeperCount?: number;
    directCount: number;
    secondGenCount: number;
    thirdGenCount: number;
  };
}

interface MemberRow {
  id: number;
  wallet: string;
  line: 'L1' | 'L2' | 'L3';
  lineShare: string;
  activeLevels: number[];
  joinTime: string;
  sponsorId: number | null;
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

const formatJoinDate = (iso?: string): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

// Cohesive ascending 5-bar micro-signal matching Dashboard & Grow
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

export const TotalTeamPicture: FC<TotalTeamPictureProps> = ({
  config,
  currentUser,
  referrals,
  onPreviewMemberId,
  onBack,
}) => {
  const [viewMode, setViewMode] = useState<'tree' | 'members'>('tree');
  const [lineFilter, setLineFilter] = useState<'all' | 'L1' | 'L2' | 'L3'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewedTarget, setViewedTarget] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [teamData, setTeamData] = useState<TeamPictureData | null>(null);
  const [selectedMember, setSelectedMember] = useState<{
    id: number;
    wallet: string;
    line: string;
    activeLevels: number[];
    joinTime: string;
  } | null>(null);
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);

  // Interactive chart-style tree viewport state (focal-point zoom + pan + pinch)
  const MIN_ZOOM = 0.15;
  const MAX_ZOOM = 6;
  const [viewportTransform, setViewportTransform] = useState<{
    x: number;
    y: number;
    scale: number;
  }>({ x: 0, y: 0, scale: 1 });
  const [isSmoothZoom, setIsSmoothZoom] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [hasFitted, setHasFitted] = useState<boolean>(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const treeContentRef = useRef<HTMLDivElement | null>(null);
  const transformRef = useRef<{ x: number; y: number; scale: number }>({ x: 0, y: 0, scale: 1 });
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    captured: boolean;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef<boolean>(false);
  const smoothTimerRef = useRef<number | null>(null);

  const applyTransform = useCallback(
    (next: { x: number; y: number; scale: number }, smooth = false) => {
      transformRef.current = next;
      if (smoothTimerRef.current !== null) {
        window.clearTimeout(smoothTimerRef.current);
        smoothTimerRef.current = null;
      }
      if (smooth) {
        setIsSmoothZoom(true);
        smoothTimerRef.current = window.setTimeout(() => {
          setIsSmoothZoom(false);
          smoothTimerRef.current = null;
        }, 200);
      } else {
        setIsSmoothZoom(false);
      }
      setViewportTransform(next);
    },
    []
  );

  const zoomAtClientPoint = useCallback(
    (nextScaleRaw: number, clientX: number, clientY: number, smooth = false) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const current = transformRef.current;
      const nextScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextScaleRaw));
      if (Math.abs(nextScale - current.scale) < 0.0001) return;
      const ratio = nextScale / current.scale;
      applyTransform(
        {
          x: px - (px - current.x) * ratio,
          y: py - (py - current.y) * ratio,
          scale: nextScale,
        },
        smooth
      );
    },
    [applyTransform]
  );

  const zoomFromCenter = useCallback(
    (factor: number) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      zoomAtClientPoint(
        transformRef.current.scale * factor,
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
        true
      );
    },
    [zoomAtClientPoint]
  );

  const fitTreeToView = useCallback(
    (smooth = true) => {
      const vp = viewportRef.current;
      const content = treeContentRef.current;
      if (!vp || !content) return;
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      const cw = content.offsetWidth;
      const ch = content.offsetHeight;
      if (!vw || !vh || !cw || !ch) return;

      const padding = 48;
      const fitScaleX = (vw - padding * 2) / cw;
      const fitScaleY = (vh - padding * 2) / ch;
      const scale = Math.min(1, Math.max(MIN_ZOOM, Math.min(fitScaleX, fitScaleY)));
      const x = (vw - cw * scale) / 2;
      const y = (vh - ch * scale) / 2;
      applyTransform({ x, y, scale }, smooth);
      setHasFitted(true);
    },
    [applyTransform]
  );

  const defaultTarget = currentUser?.id ? String(currentUser.id) : currentUser?.wallet || '1';
  const activeTarget = viewedTarget || defaultTarget;

  // Keep in sync when user switches wallet or previews a member from the global header
  useEffect(() => {
    setViewedTarget(null);
  }, [currentUser?.id, currentUser?.wallet]);

  const loadTeamData = useCallback(async (targetOverride?: string) => {
    const target = (targetOverride ?? activeTarget).trim();
    if (!target) {
      setTeamData(null);
      setSelectedMember(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/team/picture/${encodeURIComponent(target)}`);
      const data = await res.json();
      if (res.ok && data?.success) {
        setTeamData(data);
        setSelectedMember(null);
      } else {
        setError(data?.error || `Member "${target}" not found.`);
      }
    } catch {
      setError('Unable to reach server.');
    } finally {
      setLoading(false);
    }
  }, [activeTarget]);

  useEffect(() => {
    setHasFitted(false);
    loadTeamData();
  }, [loadTeamData]);

  const handleViewCommunity = useCallback((idOrWallet: string | number) => {
    const trimmed = String(idOrWallet).trim();
    if (!trimmed) return;
    setViewedTarget(trimmed);
    setLineFilter('all');
    setSearchQuery('');
    setSelectedMember(null);
    setError(null);
  }, []);

  const handleResetToDefault = useCallback(() => {
    setViewedTarget(null);
    setLineFilter('all');
    setSearchQuery('');
    setSelectedMember(null);
    setError(null);
  }, []);

  useEffect(() => {
    return () => {
      if (smoothTimerRef.current !== null) {
        window.clearTimeout(smoothTimerRef.current);
      }
    };
  }, []);

  // Non-passive wheel listener for smooth focal-point zoom & trackpad pinch
  useEffect(() => {
    if (viewMode !== 'tree') return;
    const vp = viewportRef.current;
    if (!vp) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      let deltaY = e.deltaY;
      if (e.deltaMode === 1) deltaY *= 16;
      else if (e.deltaMode === 2) deltaY *= vp.clientHeight;

      const sensitivity = e.ctrlKey ? 0.01 : 0.002;
      const clampedDelta = Math.max(-240, Math.min(240, deltaY));
      const factor = Math.exp(-clampedDelta * sensitivity);
      zoomAtClientPoint(transformRef.current.scale * factor, e.clientX, e.clientY, false);
    };

    vp.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      vp.removeEventListener('wheel', handleWheel);
    };
  }, [viewMode, zoomAtClientPoint]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      dragStartRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: transformRef.current.x,
        originY: transformRef.current.y,
        captured: false,
        moved: false,
      };
    } else if (activePointersRef.current.size === 2) {
      if (dragStartRef.current) dragStartRef.current.moved = true;
      suppressClickRef.current = true;
      setIsDragging(true);
    }
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const pointers = activePointersRef.current;
      if (!pointers.has(e.pointerId)) return;

      const prevPoint = pointers.get(e.pointerId)!;
      const nextPoint = { x: e.clientX, y: e.clientY };

      if (pointers.size === 2) {
        const otherEntry = Array.from(pointers.entries()).find(([id]) => id !== e.pointerId);
        if (!otherEntry) return;
        const otherPoint = otherEntry[1];

        const prevDist = Math.hypot(prevPoint.x - otherPoint.x, prevPoint.y - otherPoint.y);
        const prevMidX = (prevPoint.x + otherPoint.x) / 2;
        const prevMidY = (prevPoint.y + otherPoint.y) / 2;

        const nextDist = Math.hypot(nextPoint.x - otherPoint.x, nextPoint.y - otherPoint.y);
        const nextMidX = (nextPoint.x + otherPoint.x) / 2;
        const nextMidY = (nextPoint.y + otherPoint.y) / 2;

        pointers.set(e.pointerId, nextPoint);

        const vp = viewportRef.current;
        if (!vp || prevDist < 8 || nextDist < 8) return;

        const rect = vp.getBoundingClientRect();
        const current = transformRef.current;
        const nextScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current.scale * (nextDist / prevDist)));
        const effectiveRatio = nextScale / current.scale;

        const localPrevMidX = prevMidX - rect.left;
        const localPrevMidY = prevMidY - rect.top;
        const localNextMidX = nextMidX - rect.left;
        const localNextMidY = nextMidY - rect.top;

        applyTransform(
          {
            x: localNextMidX - (localPrevMidX - current.x) * effectiveRatio,
            y: localNextMidY - (localPrevMidY - current.y) * effectiveRatio,
            scale: nextScale,
          },
          false
        );
        return;
      }

      pointers.set(e.pointerId, nextPoint);

      const drag = dragStartRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 5) {
        drag.moved = true;
        suppressClickRef.current = true;
        setIsDragging(true);
        if (!drag.captured && viewportRef.current) {
          try {
            viewportRef.current.setPointerCapture(e.pointerId);
            drag.captured = true;
          } catch {
            // Ignore capture errors
          }
        }
      }

      if (drag.moved) {
        applyTransform(
          {
            x: drag.originX + dx,
            y: drag.originY + dy,
            scale: transformRef.current.scale,
          },
          false
        );
      }
    },
    [applyTransform]
  );

  const handlePointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = activePointersRef.current;
    pointers.delete(e.pointerId);

    const drag = dragStartRef.current;
    if (drag && drag.captured && viewportRef.current) {
      try {
        viewportRef.current.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }

    if (pointers.size === 1) {
      const [remainingId, remainingPt] = Array.from(pointers.entries())[0];
      dragStartRef.current = {
        pointerId: remainingId,
        startX: remainingPt.x,
        startY: remainingPt.y,
        originX: transformRef.current.x,
        originY: transformRef.current.y,
        captured: false,
        moved: true,
      };
      return;
    }

    if (pointers.size === 0) {
      dragStartRef.current = null;
      setIsDragging(false);
      if (suppressClickRef.current) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    }
  }, []);

  const handleCanvasDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const current = transformRef.current;
      if (current.scale >= 2.2) {
        fitTreeToView(true);
      } else {
        zoomAtClientPoint(current.scale * 1.65, e.clientX, e.clientY, true);
      }
    },
    [fitTreeToView, zoomAtClientPoint]
  );

  const handleCanvasClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const copyAddress = async (wallet: string) => {
    try {
      await navigator.clipboard.writeText(wallet);
      setCopiedWallet(wallet);
      setTimeout(() => setCopiedWallet(null), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  // Real metrics (strictly from teamData when loaded so any user's community is exact)
  const isViewingPropUser = Boolean(
    !viewedTarget && teamData && currentUser && teamData.rootUser.id === currentUser.id
  );
  const totalCount = teamData
    ? teamData.metrics.totalTeamCount
    : viewedTarget
    ? 0
    : referrals.totalNetworkCount;
  const directCount = teamData
    ? teamData.metrics.directCount
    : viewedTarget
    ? 0
    : referrals.l1Count;
  const secondGenCount = teamData
    ? teamData.metrics.secondGenCount
    : viewedTarget
    ? 0
    : referrals.l2Count;
  const thirdGenCount = teamData
    ? teamData.metrics.thirdGenCount
    : viewedTarget
    ? 0
    : referrals.l3Count;
  const deeperCount = teamData?.metrics.deeperCount ?? 0;

  const rootUser =
    teamData?.rootUser ??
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

  const directPartners = teamData?.directPartners ?? [];
  const thirdGenMembers = teamData?.thirdGenMembers ?? [];

  const allRows = useMemo<MemberRow[]>(() => {
    const seen = new Set<number>();
    const rows: MemberRow[] = [];

    const pushMember = (
      m: { id?: number; wallet?: string; activeLevels?: number[]; joinTime?: string; sponsorId?: number | null },
      line: 'L1' | 'L2' | 'L3',
      share: string
    ) => {
      if (!m || typeof m.id !== 'number' || seen.has(m.id)) return;
      seen.add(m.id);
      rows.push({
        id: m.id,
        wallet: m.wallet || '',
        line,
        lineShare: share,
        activeLevels: Array.isArray(m.activeLevels) ? m.activeLevels : [],
        joinTime: m.joinTime || '',
        sponsorId: m.sponsorId ?? null,
      });
    };

    for (const d of directPartners) {
      pushMember(d, 'L1', '50%');
      if (Array.isArray(d.subDownlines)) {
        for (const sub of d.subDownlines) {
          pushMember(sub, 'L2', '30%');
          if (Array.isArray(sub.subDownlines)) {
            for (const l3 of sub.subDownlines) {
              pushMember(l3, 'L3', '5%');
            }
          }
        }
      }
    }

    for (const l3 of thirdGenMembers) {
      pushMember(l3, 'L3', '5%');
    }

    // Only merge prop referrals when viewing the active prop user (never pollute another user's view)
    if (isViewingPropUser || (!teamData && !viewedTarget)) {
      if (Array.isArray(referrals.tree?.l1)) {
        for (const m of referrals.tree.l1) pushMember(m, 'L1', '50%');
      }
      if (Array.isArray(referrals.tree?.l2)) {
        for (const m of referrals.tree.l2) pushMember(m, 'L2', '30%');
      }
      if (Array.isArray(referrals.tree?.l3)) {
        for (const m of referrals.tree.l3) pushMember(m, 'L3', '5%');
      }
    }

    return rows.sort((a, b) => a.id - b.id);
  }, [referrals.tree, directPartners, thirdGenMembers, isViewingPropUser, teamData, viewedTarget]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter((row) => {
      if (lineFilter !== 'all' && row.line !== lineFilter) return false;
      if (!q) return true;
      return String(row.id).includes(q) || row.wallet.toLowerCase().includes(q);
    });
  }, [allRows, lineFilter, searchQuery]);

  useLayoutEffect(() => {
    if (viewMode !== 'tree' || !rootUser) return;
    if (loading && !teamData) return;
    fitTreeToView(false);
  }, [viewMode, rootUser?.id, teamData, loading, fitTreeToView]);

  const isInitialLoad = loading && !teamData;

  return (
    <div className="py-2 sm:py-3 w-full">
      {/* SINGLE ARCHITECTURAL HAIRLINE CANVAS */}
      <section className="w-full rounded-2xl bg-[#0F131A] border border-[#1E2533] overflow-hidden">
        {/* Band 1: Unified Header */}
        <header className="px-5 sm:px-8 py-4 min-h-[76px] sm:h-[76px] border-b border-[#1E2533] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Home"
                className="w-8 h-8 rounded-lg bg-[#0B0E11] hover:bg-[#171D27] border border-[#1E2533] text-[#8B949E] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="space-y-1 min-w-0 flex-1">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-none">
                Community
              </h1>
              <div className="text-xs text-[#7D8590] font-mono tabular-nums whitespace-nowrap truncate">
                {rootUser ? `ID ${rootUser.id}` : '—'}
                <span aria-hidden="true" className="mx-2 text-[#364152]">/</span>
                <span>
                  {totalCount} member{totalCount === 1 ? '' : 's'}
                </span>
                {deeperCount > 0 && (
                  <>
                    <span aria-hidden="true" className="mx-2 text-[#364152]">/</span>
                    <span className="text-[#E6C07B]">+{deeperCount} beyond L3</span>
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

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-[#0B0E11] border border-[#1E2533]">
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`w-[84px] text-center py-1.5 rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 ${
                  viewMode === 'tree'
                    ? 'bg-[#171D28] text-white'
                    : 'text-[#7D8590] hover:text-white'
                }`}
              >
                Tree
              </button>
              <button
                type="button"
                onClick={() => setViewMode('members')}
                className={`w-[84px] text-center py-1.5 rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 ${
                  viewMode === 'members'
                    ? 'bg-[#171D28] text-white'
                    : 'text-[#7D8590] hover:text-white'
                }`}
              >
                Members
              </button>
            </div>
          </div>
        </header>

        <div className="relative">
          {/* Overlaid Error Strip (prevents KPI strip or viewport shift) */}
          {error && (
            <div
              role="alert"
              className="absolute top-0 inset-x-0 z-20 px-5 sm:px-8 py-2.5 bg-[#1F1417]/95 backdrop-blur-sm border-b border-[#3D2229] flex items-center justify-between gap-3 text-xs text-rose-300"
            >
              <span className="truncate">{error}</span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => loadTeamData()}
                  className="text-white font-semibold hover:text-[#F5A623] transition-colors cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="Dismiss error"
                  className="text-rose-300/70 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Band 2: Clean 4-Column Typographic KPI Strip (60-30-10 Obsidian & Gold) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-[#1E2533] border-b border-[#1E2533] bg-[#0D1117]/60">
          <div className="px-5 sm:px-8 py-4 sm:py-5">
            <div className="text-[11px] font-medium text-[#7D8590]">Total</div>
            <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-white leading-none">
              {isInitialLoad ? '—' : totalCount.toLocaleString()}
            </div>
          </div>

          <div className="px-5 sm:px-8 py-4 sm:py-5">
            <div className="text-[11px] font-medium text-[#7D8590]">Direct / 50%</div>
            <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-[#F5A623] leading-none">
              {isInitialLoad ? '—' : directCount.toLocaleString()}
            </div>
          </div>

          <div className="px-5 sm:px-8 py-4 sm:py-5">
            <div className="text-[11px] font-medium text-[#7D8590]">2nd Line / 30%</div>
            <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-[#E6C07B] leading-none">
              {isInitialLoad ? '—' : secondGenCount.toLocaleString()}
            </div>
          </div>

          <div className="px-5 sm:px-8 py-4 sm:py-5">
            <div className="text-[11px] font-medium text-[#7D8590]">3rd Line / 5%</div>
            <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-[#C9D1D9] leading-none">
              {isInitialLoad ? '—' : thirdGenCount.toLocaleString()}
            </div>
          </div>
        </div>

        {/* ══════════════════════════════════════════════════════════════════
            VIEW 1: INTERACTIVE NETWORK TREE (Chart-Style Zoom & Pan)
           ══════════════════════════════════════════════════════════════════ */}
        {viewMode === 'tree' && (
          <div className="w-full">
            {/* Minimal Zoom Controls Toolbar (strict shared height) */}
            <div className="h-[56px] px-5 sm:px-8 border-b border-[#1E2533] flex items-center justify-between gap-3 bg-[#0F131A]">
              <span className="text-[11px] text-[#6E7681] truncate min-w-0">
                <span className="hidden sm:inline">Scroll or pinch to zoom, drag to pan</span>
                <span className="sm:hidden">Pinch to zoom, drag to pan</span>
              </span>

              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0E11] border border-[#1E2533] shrink-0">
                <button
                  type="button"
                  onClick={() => zoomFromCenter(1 / 1.35)}
                  disabled={viewportTransform.scale <= MIN_ZOOM + 0.001}
                  aria-label="Zoom out"
                  className="p-1.5 rounded-md text-[#7D8590] hover:text-white hover:bg-[#171D28] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => fitTreeToView(true)}
                  aria-label="Fit tree to view"
                  className="px-2 py-1 rounded-md text-[11px] font-mono tabular-nums text-[#8B949E] hover:text-white hover:bg-[#171D28] min-w-[46px] text-center transition-colors cursor-pointer"
                >
                  {Math.round(viewportTransform.scale * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => zoomFromCenter(1.35)}
                  disabled={viewportTransform.scale >= MAX_ZOOM - 0.001}
                  aria-label="Zoom in"
                  className="p-1.5 rounded-md text-[#7D8590] hover:text-white hover:bg-[#171D28] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => fitTreeToView(true)}
                  aria-label="Reset view"
                  className="p-1.5 rounded-md text-[#7D8590] hover:text-[#F5A623] hover:bg-[#171D28] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Interactive Canvas (subtle architectural hairline grid — zero dots) */}
            <div
              ref={viewportRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse' && activePointersRef.current.has(e.pointerId)) {
                  if (!dragStartRef.current?.captured) {
                    handlePointerEnd(e);
                  }
                }
              }}
              onDoubleClick={handleCanvasDoubleClick}
              onClickCapture={handleCanvasClickCapture}
              className={`relative w-full bg-[#0B0E11] bg-[linear-gradient(to_right,#151B25_1px,transparent_1px),linear-gradient(to_bottom,#151B25_1px,transparent_1px)] bg-[size:48px_48px] overflow-hidden h-[460px] sm:h-[520px] select-none touch-none ${
                isDragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              {loading && !teamData ? (
                <div className="w-full h-full flex items-center justify-center gap-2 text-xs font-mono text-[#7D8590]">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#F5A623]" />
                  <span>Loading network</span>
                </div>
              ) : !rootUser ? (
                <div className="w-full h-full flex items-center justify-center px-6 text-center text-sm text-[#7D8590]">
                  Connect your wallet to view your tree.
                </div>
              ) : (
                <div
                  ref={treeContentRef}
                  className={`absolute top-0 left-0 w-max flex flex-col items-center will-change-transform ${
                    isSmoothZoom ? 'transition-transform duration-200 ease-out' : ''
                  } ${hasFitted ? 'opacity-100' : 'opacity-0'}`}
                  style={{
                    transformOrigin: '0 0',
                    transform: `translate3d(${viewportTransform.x}px, ${viewportTransform.y}px, 0) scale(${viewportTransform.scale})`,
                  }}
                >
                  {/* Root Node */}
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedMember({
                        id: rootUser.id,
                        wallet: rootUser.wallet,
                        line: 'Root',
                        activeLevels: rootUser.activeLevels || [],
                        joinTime: rootUser.joinTime || '',
                      })
                    }
                    className={`px-5 py-3.5 rounded-xl bg-[#15181E] border transition-colors text-left min-w-[196px] cursor-pointer ${
                      selectedMember?.id === rootUser.id
                        ? 'border-[#F5A623]'
                        : 'border-[#F5A623]/45 hover:border-[#F5A623]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-mono text-sm font-bold text-white tabular-nums">
                        ID {rootUser.id}
                      </span>
                      <span className="text-[11px] font-medium text-[#F5A623]">Root</span>
                    </div>
                    <div className="mt-1 text-xs font-mono text-[#7D8590]">
                      {rootUser.wallet ? formatAddress(rootUser.wallet) : 'Protected'}
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-[#232A38] flex items-center justify-between gap-3">
                      <TierBars activeLevels={rootUser.activeLevels || []} showCount />
                    </div>
                  </button>

                  {/* Direct Branches */}
                  {directPartners.length > 0 ? (
                    <>
                      <div aria-hidden="true" className="w-px h-8 bg-[#283142]" />

                      <div className="flex items-start justify-center gap-7 relative">
                        {directPartners.length > 1 && (
                          <div
                            aria-hidden="true"
                            className="absolute top-0 left-[94px] right-[94px] h-px bg-[#283142]"
                          />
                        )}

                        {directPartners.map((partner) => {
                          const subs = Array.isArray(partner.subDownlines) ? partner.subDownlines : [];
                          return (
                            <div key={partner.id} className="flex flex-col items-center relative">
                              {directPartners.length > 1 && (
                                <div aria-hidden="true" className="w-px h-6 bg-[#283142]" />
                              )}

                              {/* L1 Node */}
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedMember({
                                    id: partner.id,
                                    wallet: partner.wallet,
                                    line: 'Direct / 50%',
                                    activeLevels: partner.activeLevels || [],
                                    joinTime: partner.joinTime || '',
                                  })
                                }
                                className={`px-4 py-3 rounded-xl bg-[#12161F] border transition-colors text-left min-w-[180px] cursor-pointer ${
                                  selectedMember?.id === partner.id
                                    ? 'border-[#F5A623]'
                                    : 'border-[#252E3F] hover:border-[#F5A623]/60'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <span className="font-mono text-sm font-semibold text-white tabular-nums">
                                    ID {partner.id}
                                  </span>
                                  <span className="text-[11px] font-medium text-[#E6C07B]">L1</span>
                                </div>
                                <div className="mt-1 text-[11px] font-mono text-[#7D8590]">
                                  {formatAddress(partner.wallet)}
                                </div>
                                <div className="mt-2.5 pt-2 border-t border-[#1E2533]">
                                  <TierBars activeLevels={partner.activeLevels || []} showCount />
                                </div>
                              </button>

                              {/* L2 Sub-downlines */}
                              {subs.length > 0 && (
                                <>
                                  <div aria-hidden="true" className="w-px h-7 bg-[#283142]" />
                                  <div className="flex items-start justify-center gap-4 relative">
                                    {subs.length > 1 && (
                                      <div
                                        aria-hidden="true"
                                        className="absolute top-0 left-[80px] right-[80px] h-px bg-[#283142]"
                                      />
                                    )}
                                    {subs.map((sub) => (
                                      <div key={sub.id} className="flex flex-col items-center">
                                        {subs.length > 1 && (
                                          <div aria-hidden="true" className="w-px h-5 bg-[#283142]" />
                                        )}
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setSelectedMember({
                                              id: sub.id,
                                              wallet: sub.wallet,
                                              line: '2nd Line / 30%',
                                              activeLevels: sub.activeLevels || [],
                                              joinTime: sub.joinTime || '',
                                            })
                                          }
                                          className={`px-4 py-2.5 rounded-xl bg-[#0F131A] border transition-colors text-left min-w-[160px] cursor-pointer ${
                                            selectedMember?.id === sub.id
                                              ? 'border-[#F5A623]'
                                              : 'border-[#1E2533] hover:border-[#F5A623]/45'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-3">
                                            <span className="font-mono text-xs font-semibold text-white tabular-nums">
                                              ID {sub.id}
                                            </span>
                                            <span className="text-[11px] font-medium text-[#7D8590]">L2</span>
                                          </div>
                                          <div className="mt-1 text-[11px] font-mono text-[#6E7681]">
                                            {formatAddress(sub.wallet)}
                                          </div>
                                          <div className="mt-2 pt-2 border-t border-[#1A202D]">
                                            <TierBars activeLevels={sub.activeLevels || []} showCount />
                                          </div>
                                        </button>

                                        {/* L3 Sub-downlines */}
                                        {Array.isArray(sub.subDownlines) && sub.subDownlines.length > 0 && (
                                          <>
                                            <div aria-hidden="true" className="w-px h-6 bg-[#283142]" />
                                            <div className="flex items-start justify-center gap-3 relative">
                                              {sub.subDownlines.length > 1 && (
                                                <div
                                                  aria-hidden="true"
                                                  className="absolute top-0 left-[72px] right-[72px] h-px bg-[#283142]"
                                                />
                                              )}
                                              {sub.subDownlines.map((l3) => (
                                                <div key={l3.id} className="flex flex-col items-center">
                                                  {sub.subDownlines!.length > 1 && (
                                                    <div aria-hidden="true" className="w-px h-4 bg-[#283142]" />
                                                  )}
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setSelectedMember({
                                                        id: l3.id,
                                                        wallet: l3.wallet,
                                                        line: '3rd Line / 5%',
                                                        activeLevels: l3.activeLevels || [],
                                                        joinTime: l3.joinTime || '',
                                                      })
                                                    }
                                                    className={`px-3.5 py-2 rounded-xl bg-[#0D1117] border transition-colors text-left min-w-[144px] cursor-pointer ${
                                                      selectedMember?.id === l3.id
                                                        ? 'border-[#F5A623]'
                                                        : 'border-[#1A2130] hover:border-[#F5A623]/40'
                                                    }`}
                                                  >
                                                    <div className="flex items-center justify-between gap-2">
                                                      <span className="font-mono text-xs font-semibold text-white tabular-nums">
                                                        ID {l3.id}
                                                      </span>
                                                      <span className="text-[10px] font-medium text-[#6E7681]">L3</span>
                                                    </div>
                                                    <div className="mt-1 text-[10px] font-mono text-[#6E7681]">
                                                      {formatAddress(l3.wallet)}
                                                    </div>
                                                    <div className="mt-1.5 pt-1.5 border-t border-[#181E2B]">
                                                      <TierBars activeLevels={l3.activeLevels || []} showCount />
                                                    </div>
                                                  </button>
                                                </div>
                                              ))}
                                            </div>
                                          </>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <p className="mt-8 text-xs text-[#6E7681]">No direct referrals yet.</p>
                  )}
                </div>
              )}
              {/* Selected Member Hairline Inspector Bar (overlaid to prevent height shift) */}
              {selectedMember && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="absolute bottom-0 inset-x-0 z-10 px-5 sm:px-8 py-3 border-t border-[#1E2533] bg-[#131822]/95 backdrop-blur-sm flex flex-wrap items-center justify-between gap-3 cursor-default"
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs min-w-0">
                    <span className="font-mono font-bold text-white tabular-nums">
                      ID {selectedMember.id}
                    </span>
                    <span aria-hidden="true" className="text-[#364152]">/</span>
                    <span className="text-[#F5A623] font-medium">{selectedMember.line}</span>
                    <span aria-hidden="true" className="text-[#364152]">/</span>
                    <div className="inline-flex items-center gap-1.5 font-mono text-[#8B949E]">
                      {selectedMember.wallet ? (
                        <>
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
                        </>
                      ) : (
                        <span className="text-[#6E7681]">Protected</span>
                      )}
                    </div>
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
                        Community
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
                    <button
                      type="button"
                      onClick={() => setSelectedMember(null)}
                      aria-label="Close inspector"
                      className="p-1.5 rounded-lg text-[#7D8590] hover:text-white hover:bg-[#1C2331] transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            VIEW 2: HIGH-DENSITY MEMBERS TABLE
           ══════════════════════════════════════════════════════════════════ */}
        {viewMode === 'members' && (
          <div className="w-full">
            {/* Filter & Search Bar (strict shared height matching Tree toolbar) */}
            <div className="h-[56px] px-5 sm:px-8 border-b border-[#1E2533] flex items-center justify-between gap-3 bg-[#0F131A]">
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0E11] border border-[#1E2533] shrink-0">
                {(['all', 'L1', 'L2', 'L3'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setLineFilter(tab)}
                    className={`w-[44px] text-center py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      lineFilter === tab
                        ? 'bg-[#171D28] text-white'
                        : 'text-[#7D8590] hover:text-white'
                    }`}
                  >
                    {tab === 'all' ? 'All' : tab}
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

            <div className="w-full h-[460px] sm:h-[520px] overflow-auto bg-[#0F131A]">
              {isInitialLoad ? (
                <div className="h-full divide-y divide-[#1E2533]">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="h-12 px-5 sm:px-8 flex items-center justify-between">
                      <div className="h-3 w-48 rounded bg-[#1A2130] animate-pulse" />
                      <div className="h-3 w-20 rounded bg-[#1A2130] animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : filteredRows.length === 0 ? (
                <div className="w-full h-full flex items-center justify-center px-6 text-center text-xs text-[#7D8590]">
                  {allRows.length === 0 ? 'No community members yet.' : 'No members match your filter.'}
                </div>
              ) : (
                <table className="w-full min-w-[780px] table-fixed text-left border-collapse">
                  <colgroup>
                    <col className="w-[10%]" />
                    <col className="w-[14%]" />
                    <col className="w-[26%]" />
                    <col className="w-[14%]" />
                    <col className="w-[15%]" />
                    <col className="w-[21%]" />
                  </colgroup>
                  <thead className="sticky top-0 z-10 bg-[#0D1117]">
                    <tr className="border-b border-[#1E2533] text-[11px] font-medium text-[#7D8590]">
                      <th className="py-3 px-5 sm:px-8">ID</th>
                      <th className="py-3 px-4">Line</th>
                      <th className="py-3 px-4">Wallet</th>
                      <th className="py-3 px-4">Tiers</th>
                      <th className="py-3 px-4 text-right">Joined</th>
                      <th className="py-3 px-5 sm:px-8 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2533] text-xs">
                    {filteredRows.map((row) => (
                      <tr
                        key={row.id}
                        className="h-12 hover:bg-[#131822] transition-colors"
                      >
                        <td className="py-3 px-5 sm:px-8 font-mono font-semibold text-white tabular-nums">
                          <button
                            type="button"
                            onClick={() => handleViewCommunity(row.id)}
                            title={`View ID ${row.id}'s total community`}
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
                          <span className="font-mono text-[#7D8590] tabular-nums">{row.lineShare}</span>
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
                              <span className="text-[#6E7681]">Protected</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <TierBars activeLevels={row.activeLevels} showCount />
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-[#7D8590] tabular-nums whitespace-nowrap">
                          {formatJoinDate(row.joinTime)}
                        </td>
                        <td className="py-3 px-5 sm:px-8 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleViewCommunity(row.id)}
                              className="text-xs font-medium text-[#C9D1D9] hover:text-white transition-colors cursor-pointer"
                            >
                              Team
                            </button>
                            {onPreviewMemberId && (
                              <button
                                type="button"
                                onClick={() => onPreviewMemberId(row.id)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#F5A623] hover:text-amber-300 transition-colors cursor-pointer"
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
          </div>
        )}
        </div>
      </section>
    </div>
  );
};
