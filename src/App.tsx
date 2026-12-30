import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useWallet, useConnection } from '@solana/wallet-adapter-react';
import { WalletProvider, useWalletNotice } from './context/WalletProvider';
import { Header, NavigationTab } from './components/Header';
import { AiqxDashboard } from './components/AiqxDashboard';
import { NetworkGrowthPage } from './components/NetworkGrowthPage';
import { DocsSection } from './components/DocsSection';
import { TermsPage } from './components/TermsPage';
import { DexTerminalPage } from './components/DexTerminalPage';
import { JoinSection } from './components/JoinSection';
import { TokenGuideModal } from './components/TokenGuideModal';
import { TotalTeamPicture } from './components/matrix/TotalTeamPicture';
import { LandingHero } from './components/LandingHero';
import { GuestStartView } from './components/GuestStartView';
import { ToastProvider, useToast } from './components/AppToastProvider';

import { PublicKey } from '@solana/web3.js';
import {
  DEFAULT_CONFIG,
  AppConfig,
  getDefaultRpcProxyUrl,
  fetchWalletBalancesViaApi,
  prepareAtomicLevelUpgradeTransaction,
  confirmTransactionHttp,
} from './lib/solana';
import { sendAndWatch } from './lib/send';
import { getGrowthTier, getMissingPrerequisiteTier } from './lib/tiers';
import { dedupedFetchJson, isWithinCooldown } from './lib/fetchGuard';
import {
  getFastCache,
  setFastCache,
  clearFastCacheByPrefix,
  prefetchJson,
} from './lib/fastCache';
import {
  PoolMetrics,
  EMPTY_POOL_METRICS,
  VERIFIED_POOL_ADDRESS,
  OFFICIAL_AIQX_MINT,
} from './lib/marketData';
import { UserRecord, EarningsRecord } from './lib/referral-engine';
import { X } from 'lucide-react';

interface EarningsPayload {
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
}

const EMPTY_EARNINGS: EarningsPayload = {
  l1Earnings: 0,
  l2Earnings: 0,
  l3Earnings: 0,
  crossoverEarnings: 0,
  crossoverCount: 0,
  uplineRecycleEarnings: 0,
  downlineRewardEarnings: 0,
  contributionEarnings: 0,
  totalEarnings: 0,
  history: [] as EarningsRecord[],
};

const EMPTY_REFERRALS = {
  l1Count: 0,
  l2Count: 0,
  l3Count: 0,
  totalNetworkCount: 0,
  tree: { l1: [] as UserRecord[], l2: [] as UserRecord[], l3: [] as UserRecord[] },
};

function AppContent() {
  const { publicKey, connected, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const { notice, clearNotice } = useWalletNotice();
  const { showError, showWarning, showSuccess } = useToast();

  useEffect(() => {
    if (!notice) return;
    showWarning(notice, { title: 'Wallet Notice', durationMs: 8000 });
    clearNotice();
  }, [notice, clearNotice, showWarning]);

  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [activeTab, setActiveTabState] = useState<NavigationTab>(tabFromHash);
  const [visitedTabs, setVisitedTabs] = useState<Set<NavigationTab>>(
    () => new Set<NavigationTab>(['landing', tabFromHash()])
  );
  const setActiveTab = useCallback((tab: NavigationTab) => {
    setVisitedTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
    setActiveTabState(tab);
    // Remember the page in the URL so a reload stays on it
    const hash = tab === 'landing' ? '' : `#${tab}`;
    window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
    if (tab === 'terminal' && typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
    }
  }, []);
  const [selectedTierLevel, setSelectedTierLevel] = useState<number>(1);
  const [isActivatingTier, setIsActivatingTier] = useState<boolean>(false);
  const [isJoinModalOpen, setIsJoinModalOpen] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Real On-Chain Pool Metrics (Raydium v3 + Solana RPC)
  const [poolMetrics, setPoolMetrics] = useState<PoolMetrics>(
    () => getFastCache<PoolMetrics>('poolMetrics', 300_000) || EMPTY_POOL_METRICS
  );
  const [isPoolLoading, setIsPoolLoading] = useState<boolean>(false);
  const [poolError, setPoolError] = useState<string | null>(null);
  const [platformStats, setPlatformStats] = useState<{
    totalRegisteredUsers: number;
    totalAiqxDistributed: number;
    totalSupply?: number;
    network?: string;
  } | null>(() => getFastCache<any>('platform:stats', 60_000)?.stats || null);

  // Connected User State
  const [isRegistered, setIsRegistered] = useState<boolean>(false);
  const [userData, setUserData] = useState<UserRecord | null>(null);
  const [earningsData, setEarningsData] = useState<EarningsPayload>(EMPTY_EARNINGS);
  const [referralsData, setReferralsData] = useState<{
    l1Count: number;
    l2Count: number;
    l3Count: number;
    totalNetworkCount: number;
    tree: {
      l1: UserRecord[];
      l2: UserRecord[];
      l3: UserRecord[];
    };
  }>(EMPTY_REFERRALS);

  // Member Lookup State
  const [previewIdInput, setPreviewIdInput] = useState<string>('');
  const [isPreviewMode, setIsPreviewMode] = useState<boolean>(false);
  const [previewUserData, setPreviewUserData] = useState<UserRecord | null>(null);
  const [previewEarningsData, setPreviewEarningsData] = useState<EarningsPayload | null>(null);
  const [previewReferralsData, setPreviewReferralsData] = useState<typeof EMPTY_REFERRALS | null>(
    null
  );

  const [aiqxBalance, setAiqxBalance] = useState<number>(0);
  const [solBalance, setSolBalance] = useState<number>(0);
  const [referralParam, setReferralParam] = useState<string>('');

  // Concurrency guards to prevent stale state overwrites and duplicate RPC/action calls
  const userLoadSeqRef = useRef<number>(0);
  const previewLoadSeqRef = useRef<number>(0);
  const activatingTierRef = useRef<boolean>(false);
  const lastManualRefreshRef = useRef<number>(0);
  const lastPoolFetchRef = useRef<number>(0);
  const hasWarmedAppRef = useRef<boolean>(false);

  // Extract ?ref= from URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get('ref');
      if (ref) setReferralParam(ref);
    }
  }, []);

  // Close Join modal on Escape key
  useEffect(() => {
    if (!isJoinModalOpen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsJoinModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isJoinModalOpen]);

  // Fetch strictly real pool metrics from server (single-flight deduplicated)
  const loadPoolMetrics = useCallback(async () => {
    setIsPoolLoading(true);
    try {
      const { ok, data } = await dedupedFetchJson<any>('/api/market/pool');
      if (ok && data && data.success) {
        lastPoolFetchRef.current = Date.now();
        const nextMetrics: PoolMetrics = {
          address: data.poolAddress || VERIFIED_POOL_ADDRESS,
          name: data.name || 'AIQX / SOL',
          baseTokenPriceUsd: Number(data.baseTokenPriceUsd) || 0,
          baseTokenPriceSol: Number(data.baseTokenPriceSol) || 0,
          solPriceUsd: Number(data.solPriceUsd) || 0,
          aiqxPerSol: Number(data.aiqxPerSol) || 0,
          fdvUsd: data.fdvUsd !== null && data.fdvUsd !== undefined ? Number(data.fdvUsd) : null,
          reserveUsd: Number(data.reserveUsd) || 0,
          priceChange24h:
            data.priceChange24h !== null && data.priceChange24h !== undefined
              ? Number(data.priceChange24h)
              : null,
          volume24hUsd: Number(data.volume24hUsd) || 0,
          mintAmountSol:
            data.mintAmountSol !== null && data.mintAmountSol !== undefined
              ? Number(data.mintAmountSol)
              : null,
          mintAmountAiqx:
            data.mintAmountAiqx !== null && data.mintAmountAiqx !== undefined
              ? Number(data.mintAmountAiqx)
              : null,
          feeRate:
            data.feeRate !== null && data.feeRate !== undefined ? Number(data.feeRate) : null,
          burnPercent:
            data.burnPercent !== null && data.burnPercent !== undefined
              ? Number(data.burnPercent)
              : null,
          totalSupply:
            data.totalSupply !== null && data.totalSupply !== undefined
              ? Number(data.totalSupply)
              : null,
          source: data.source,
          loaded: true,
          updatedAt: Date.now(),
        };
        setPoolMetrics(nextMetrics);
        setFastCache('poolMetrics', nextMetrics, { persist: true });
        setPoolError(null);
      } else {
        setPoolError(data?.error || 'Live market data is temporarily unavailable.');
      }
    } catch (err) {
      console.warn('Failed to load pool metrics:', err);
      setPoolError('Unable to reach live market data endpoint.');
    } finally {
      setIsPoolLoading(false);
    }
  }, []);

  // Fetch Public Config & Live Network Stats (single-flight deduplicated)
  const loadPlatformData = useCallback(async () => {
    try {
      const [configRes, statsRes] = await Promise.allSettled([
        dedupedFetchJson<AppConfig>('/api/config'),
        dedupedFetchJson<any>('/api/stats'),
      ]);
      if (configRes.status === 'fulfilled' && configRes.value.ok && configRes.value.data) {
        setConfig(configRes.value.data);
      }
      if (
        statsRes.status === 'fulfilled' &&
        statsRes.value.ok &&
        statsRes.value.data?.success &&
        statsRes.value.data?.stats
      ) {
        setFastCache('platform:stats', statsRes.value.data, { persist: false });
        setPlatformStats(statsRes.value.data.stats);
      }
    } catch (err) {
      console.warn('Could not load config:', err);
    }
  }, []);

  // Load Member Data for Preview/Inspection (sequence-guarded against stale overwrites)
  const loadPreviewMember = useCallback(
    async (
      idOrWallet: string | number,
      enterPreviewMode = true,
      navigateToDashboard = enterPreviewMode
    ): Promise<boolean> => {
      const trimmed = String(idOrWallet ?? '').trim();
      if (!trimmed) {
        showWarning('Enter a valid member ID or wallet address.', { title: 'Invalid Input' });
        return false;
      }

      const seq = ++previewLoadSeqRef.current;
      const cacheKey = `user:${trimmed}`;
      const cached = getFastCache<any>(cacheKey, 300_000);
      if (cached && cached.user) {
        setPreviewUserData(cached.user);
        setPreviewEarningsData(cached.earnings || EMPTY_EARNINGS);
        setPreviewReferralsData(cached.referrals || EMPTY_REFERRALS);
        if (enterPreviewMode) {
          setIsPreviewMode(true);
          if (navigateToDashboard) {
            setActiveTab('dashboard');
          }
        }
      }

      try {
        const { ok, data } = await dedupedFetchJson<any>(
          `/api/user/${encodeURIComponent(trimmed)}?compact=1`
        );
        if (seq !== previewLoadSeqRef.current) return false;

        if (ok && data && data.success && data.user) {
          setFastCache(cacheKey, data, { persist: true });
          setPreviewUserData(data.user);
          setPreviewEarningsData(data.earnings || EMPTY_EARNINGS);
          setPreviewReferralsData(data.referrals || EMPTY_REFERRALS);
          if (enterPreviewMode) {
            setIsPreviewMode(true);
            if (navigateToDashboard) {
              setActiveTab('dashboard');
            }
          }
          return true;
        }

        if (cached && cached.user) {
          return true;
        }

        if (enterPreviewMode) {
          showError(data?.error || `No member found for "${trimmed}".`, {
            title: 'Member Not Found',
          });
          return false;
        }

        // Initial default boot call only: surface an error if root cannot be loaded
        showError(data?.error || 'Unable to load network member data.', {
          title: 'Failed to Load Member',
          onRetry: () => loadPreviewMember(trimmed, enterPreviewMode, navigateToDashboard),
        });
        return false;
      } catch (err) {
        if (seq !== previewLoadSeqRef.current) return false;
        console.warn('Failed to load member:', err);
        if (!cached?.user) {
          showError(err, {
            title: 'Connection Issue',
            fallback: 'Unable to reach the server. Please try again.',
            onRetry: () => loadPreviewMember(trimmed, enterPreviewMode, navigateToDashboard),
          });
        }
        return Boolean(cached?.user);
      }
    },
    [setActiveTab, showError, showWarning]
  );

  // Boot config immediately; defer stats/member/secondary prefetches until leaving landing page
  useEffect(() => {
    loadPlatformData();
  }, [loadPlatformData]);

  // Warm non-personal secondary caches after leaving landing page (never silently load ID 1 for guests)
  useEffect(() => {
    if (activeTab === 'landing') return;
    if (hasWarmedAppRef.current) return;
    hasWarmedAppRef.current = true;

    const prefetchTimer = window.setTimeout(() => {
      if (activeTab === 'terminal') {
        prefetchJson(
          `/api/market/ohlcv?pool=${encodeURIComponent(VERIFIED_POOL_ADDRESS)}&token=${encodeURIComponent(OFFICIAL_AIQX_MINT)}&timeframe=day&aggregate=1&limit=300&currency=usd`,
          `ohlcv:${VERIFIED_POOL_ADDRESS}:1D`,
          false
        );
      }
      prefetchJson('/api/token/details', 'token:details', true);
    }, 600);

    return () => {
      window.clearTimeout(prefetchTimer);
    };
  }, [activeTab]);

  // Visibility-aware 60s pool polling ONLY on tabs that actually display market prices
  useEffect(() => {
    const isPriceTab =
      activeTab === 'dashboard' || activeTab === 'terminal' || activeTab === 'token-info';
    if (!isPriceTab) return;

    if (Date.now() - lastPoolFetchRef.current >= 45_000) {
      loadPoolMetrics();
    }

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadPoolMetrics();
    }, 60_000);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        if (Date.now() - lastPoolFetchRef.current >= 60_000) {
          loadPoolMetrics();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeTab, loadPoolMetrics]);

  // Fetch Balances & User Status ONLY on connect, explicit manual refresh, or post-confirmed action
  const loadUserData = useCallback(async (forceFreshBalance = false) => {
    const seq = ++userLoadSeqRef.current;

    if (!publicKey) {
      setIsRegistered(false);
      setUserData(null);
      setEarningsData(EMPTY_EARNINGS);
      setReferralsData(EMPTY_REFERRALS);
      setAiqxBalance(0);
      setSolBalance(0);
      return;
    }

    const walletAddress = publicKey.toBase58();
    const walletCacheKey = `user:${walletAddress}`;
    const cachedWallet = getFastCache<any>(walletCacheKey, 300_000);
    if (cachedWallet && cachedWallet.registered && cachedWallet.user) {
      setIsRegistered(true);
      setUserData(cachedWallet.user);
      setEarningsData(cachedWallet.earnings || EMPTY_EARNINGS);
      setReferralsData(cachedWallet.referrals || EMPTY_REFERRALS);
    }

    try {
      const [balanceRes, userRes] = await Promise.allSettled([
        fetchWalletBalancesViaApi(walletAddress, { force: forceFreshBalance }),
        dedupedFetchJson<any>(`/api/user/${encodeURIComponent(walletAddress)}?compact=1`),
      ]);
      if (seq !== userLoadSeqRef.current) return;

      if (balanceRes.status === 'fulfilled') {
        setSolBalance(balanceRes.value.solBalance);
        setAiqxBalance(balanceRes.value.aiqxBalance);
      } else {
        console.warn('Error fetching wallet balances:', balanceRes.reason);
      }

      if (userRes.status === 'fulfilled') {
        const { ok, data } = userRes.value;
        if (ok && data && data.success && data.registered && data.user) {
          setFastCache(walletCacheKey, data, { persist: true });
          setIsRegistered(true);
          setUserData(data.user);
          setEarningsData(data.earnings || EMPTY_EARNINGS);
          setReferralsData(data.referrals || EMPTY_REFERRALS);
        } else if (ok && data && data.success && data.registered === false) {
          setIsRegistered(false);
          setUserData(null);
          setEarningsData(EMPTY_EARNINGS);
          setReferralsData(EMPTY_REFERRALS);
        }
      } else {
        throw userRes.reason;
      }
    } catch (err) {
      if (seq !== userLoadSeqRef.current) return;
      console.warn('Error fetching user data:', err);
      showError(err, {
        title: 'Account Sync Failed',
        fallback: 'Unable to refresh wallet account data.',
        onRetry: () => loadUserData(true),
      });
    }
  }, [publicKey, showError]);

  // Always sync on both connect and disconnect so stale wallet state is cleared
  useEffect(() => {
    loadUserData(false);
  }, [connected, publicKey, loadUserData]);

  const handlePreviewSubmit = (idOrWallet: string) => {
    const trimmed = idOrWallet.trim();
    if (!trimmed) {
      showWarning('Enter a valid member ID or wallet address.', { title: 'Invalid Input' });
      return;
    }
    setPreviewIdInput(trimmed);
    loadPreviewMember(trimmed, true, true);
  };

  const handleClearPreview = () => {
    setIsPreviewMode(false);
    setPreviewIdInput('');
    setPreviewUserData(null);
    setPreviewEarningsData(null);
    setPreviewReferralsData(null);
  };

  // Guests never silently fall back to ID 1 — they only view a member account when explicitly previewing or connected
  const displayUser = isPreviewMode ? previewUserData : userData;
  const displayEarnings = isPreviewMode
    ? previewEarningsData || EMPTY_EARNINGS
    : userData
    ? earningsData
    : EMPTY_EARNINGS;
  const displayReferrals = isPreviewMode
    ? previewReferralsData || EMPTY_REFERRALS
    : userData
    ? referralsData
    : EMPTY_REFERRALS;

  const isReadOnlyAccount = Boolean(
    isPreviewMode ||
      !connected ||
      !userData ||
      !displayUser ||
      userData.id !== displayUser.id
  );

  // Builds, signs, confirms (HTTP blockheight polling), and verifies an on-chain SPL transaction
  const handleActivateTier = async (tierConfig: { level: number; entryFee: number }) => {
    if (activatingTierRef.current) return;
    if (isReadOnlyAccount || !userData || !publicKey) {
      showWarning('Connect this member wallet to unlock tiers.', { title: 'Wallet Required' });
      return;
    }
    if (userData.wallet !== publicKey.toBase58()) {
      showWarning('Your connected wallet changed. Please wait for your account to refresh and try again.', {
        title: 'Wallet Account Changed',
      });
      return;
    }

    const missingPrereq = getMissingPrerequisiteTier(userData.activeLevels, tierConfig.level);
    if (missingPrereq) {
      setSelectedTierLevel(missingPrereq.level);
      showWarning(
        `Unlock ${missingPrereq.name} first before unlocking ${getGrowthTier(tierConfig.level).name}.`,
        { title: 'Previous Tier Required' }
      );
      return;
    }

    activatingTierRef.current = true;
    try {
      setIsActivatingTier(true);

      // 1. Fetch exact crossover/Treasury distribution from server
      const distRes = await fetch(
        `/api/matrix/crossover-check?wallet=${encodeURIComponent(userData.wallet)}&level=${tierConfig.level}`
      );
      const distData = await distRes.json().catch(() => null);
      if (!distRes.ok || !distData?.success || !distData?.distribution) {
        showError(distData?.error || 'Could not compute tier payout split.', {
          title: 'Tier Check Failed',
        });
        return;
      }

      // 2. Build & send atomic SPL transaction (15% Treasury fee + 85% commission pool)
      const prepared = await prepareAtomicLevelUpgradeTransaction({
        connection,
        payerWallet: publicKey,
        tokenMint: new PublicKey(config.tokenMint),
        distribution: distData.distribution,
        decimals: config.decimals,
      });

      const signature = await sendAndWatch({
        send: () =>
          sendTransaction(prepared.transaction, connection, {
            skipPreflight: false,
            preflightCommitment: 'confirmed',
          }),
        connection,
        wallet: publicKey,
        mint: config.tokenMint,
        direction: 'out',
      });
      await confirmTransactionHttp({
        connection,
        signature,
        lastValidBlockHeight: prepared.lastValidBlockHeight,
      });

      // 3. Submit confirmed signature to strict backend verifier
      const res = await fetch('/api/matrix/activate-level', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signature,
          wallet: userData.wallet,
          level: tierConfig.level,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.success) {
        clearFastCacheByPrefix('user:');
        clearFastCacheByPrefix('slot:');
        await Promise.all([loadUserData(true), loadPlatformData(), loadPoolMetrics()]);
        setActiveTab('tiers');
        showSuccess(`Tier ${tierConfig.level} is now active on your account.`, {
          title: 'Tier Unlocked',
        });
      } else {
        showError(data?.error || 'Unable to verify this tier unlock on-chain.', {
          title: 'Verification Failed',
        });
      }
    } catch (err: any) {
      console.warn('Error activating tier:', err);
      showError(err, {
        fallback: 'Transaction cancelled or network error while unlocking tier.',
      });
    } finally {
      activatingTierRef.current = false;
      setIsActivatingTier(false);
    }
  };

  const handleRefreshAll = async () => {
    if (isRefreshing || isWithinCooldown(lastManualRefreshRef.current, 3_000)) {
      return;
    }
    lastManualRefreshRef.current = Date.now();
    setIsRefreshing(true);
    try {
      clearFastCacheByPrefix('user:');
      clearFastCacheByPrefix('slot:');
      clearFastCacheByPrefix('platform:');
      const tasks: Promise<unknown>[] = [loadPlatformData(), loadPoolMetrics(), loadUserData(true)];
      if (displayUser?.id && (isPreviewMode || !userData)) {
        tasks.push(loadPreviewMember(String(displayUser.id), isPreviewMode, false));
      }
      await Promise.all(tasks);
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0E11] text-[#E6EDF3]">
      <Header
        config={config}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isRegistered={isRegistered}
        userWallet={userData?.wallet}
        userId={userData?.id}
        baseTokenPriceUsd={poolMetrics.baseTokenPriceUsd}
        aiqxBalance={aiqxBalance}
        solBalance={solBalance}
        onOpenTokenGuide={() => setActiveTab('token-info')}
        onOpenTerms={() => {
          setActiveTab('terms');
          if (typeof window !== 'undefined') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
        previewIdInput={previewIdInput}
        setPreviewIdInput={setPreviewIdInput}
        onPreviewSubmit={handlePreviewSubmit}
        isPreviewMode={isPreviewMode}
        onClearPreview={handleClearPreview}
        accountKey={userData?.wallet || 'guest'}
        payoutHistory={userData ? earningsData.history : []}
        poolMetrics={poolMetrics}
        onRefreshPool={loadPoolMetrics}
      />

      {/* Clean Full-Width Main Viewport */}
      <main
        className={
          activeTab === 'landing'
            ? 'flex-1 w-full min-w-0'
            : 'flex-1 max-w-7xl w-full min-w-0 mx-auto px-4 sm:px-6 lg:px-8 py-6'
        }
      >

        {visitedTabs.has('landing') && (
          <div className={activeTab === 'landing' ? '' : 'hidden'}>
            <LandingHero
              config={config}
              isActive={activeTab === 'landing'}
              onExploreClick={() => setActiveTab('dashboard')}
              onDashboardClick={() => setActiveTab('dashboard')}
              onDexClick={() => setActiveTab('terminal')}
              onDocsClick={() => setActiveTab('docs')}
              onTokenInfoClick={() => setActiveTab('token-info')}
              onTierClick={(level) => {
                setSelectedTierLevel(level);
                setActiveTab('tiers');
              }}
            />
          </div>
        )}

        {visitedTabs.has('dashboard') && (
          <div className={activeTab === 'dashboard' ? '' : 'hidden'}>
            {isPreviewMode || (isRegistered && userData) ? (
              displayUser && (
                <AiqxDashboard
                  config={config}
                  user={displayUser}
                  earnings={displayEarnings}
                  referrals={displayReferrals}
                  aiqxBalance={aiqxBalance}
                  solBalance={solBalance}
                  baseTokenPriceUsd={poolMetrics.baseTokenPriceUsd}
                  isPreviewMode={isPreviewMode}
                  isReadOnly={isReadOnlyAccount}
                  isRefreshing={isRefreshing}
                  onExitPreview={handleClearPreview}
                  onPreviewMemberId={(id) => {
                    setPreviewIdInput(String(id));
                    loadPreviewMember(String(id), true, true);
                  }}
                  onNavigateToDocs={() => setActiveTab('docs')}
                  onNavigateToTeamPicture={() => setActiveTab('team-picture')}
                  onNavigateToJoin={isRegistered ? undefined : () => setIsJoinModalOpen(true)}
                  onInspectTierLevel={(level) => {
                    setSelectedTierLevel(level);
                    setActiveTab('tiers');
                  }}
                  onRefreshData={handleRefreshAll}
                />
              )
            ) : (
              <GuestStartView
                platformStats={platformStats}
                referralParam={referralParam}
                isRefreshing={isRefreshing}
                onOpenJoin={() => setIsJoinModalOpen(true)}
                onExploreTiers={(level = 1) => {
                  setSelectedTierLevel(level);
                  setActiveTab('tiers');
                }}
                onExploreCommunity={() => setActiveTab('team-picture')}
                onPreviewMemberId={(id) => {
                  setPreviewIdInput(String(id));
                  loadPreviewMember(String(id), true, true);
                }}
                onRefreshStats={handleRefreshAll}
              />
            )}
          </div>
        )}

        {visitedTabs.has('tiers') && (
          <div className={activeTab === 'tiers' ? '' : 'hidden'}>
            <NetworkGrowthPage
              config={config}
              user={displayUser}
              selectedLevel={selectedTierLevel}
              onSelectLevel={setSelectedTierLevel}
              onActivateTier={handleActivateTier}
              onOpenJoin={() => setIsJoinModalOpen(true)}
              onPreviewMemberId={(id) => {
                setPreviewIdInput(String(id));
                loadPreviewMember(String(id), true, true);
              }}
              onBack={() => setActiveTab('dashboard')}
              isActivating={isActivatingTier}
              isReadOnly={isReadOnlyAccount}
              baseTokenPriceUsd={poolMetrics.baseTokenPriceUsd}
            />
          </div>
        )}

        {visitedTabs.has('team-picture') && (
          <div className={activeTab === 'team-picture' ? '' : 'hidden'}>
            <TotalTeamPicture
              config={config}
              currentUser={displayUser}
              referrals={displayReferrals}
              onPreviewMemberId={(id) => {
                setPreviewIdInput(String(id));
                loadPreviewMember(String(id), true, true);
              }}
              onBack={() => setActiveTab('dashboard')}
            />
          </div>
        )}

        {visitedTabs.has('terminal') && (
          <div className={activeTab === 'terminal' ? '' : 'hidden'}>
            <DexTerminalPage
              poolMetrics={poolMetrics}
              poolError={poolError}
              isPoolLoading={isPoolLoading}
              solBalance={solBalance}
              aiqxBalance={aiqxBalance}
              onRefreshPool={loadPoolMetrics}
              onRefreshBalances={() => loadUserData(true)}
              onBack={() => setActiveTab('dashboard')}
            />
          </div>
        )}

        {visitedTabs.has('docs') && (
          <div className={activeTab === 'docs' ? '' : 'hidden'}>
            <DocsSection
              config={config}
              onNavigateToGrowth={() => setActiveTab('tiers')}
              onNavigateToJoin={() => setIsJoinModalOpen(true)}
            />
          </div>
        )}

        {visitedTabs.has('terms') && (
          <div className={activeTab === 'terms' ? '' : 'hidden'}>
            <TermsPage />
          </div>
        )}

        {visitedTabs.has('token-info') && (
          <div className={activeTab === 'token-info' ? '' : 'hidden'}>
            <TokenGuideModal
              config={config}
              poolMetrics={poolMetrics}
              tokenPriceUsd={poolMetrics.baseTokenPriceUsd}
              onNavigateToTrade={() => setActiveTab('terminal')}
            />
          </div>
        )}
      </main>

      {/* Join AIQX Network Modal */}
      {isJoinModalOpen && (
        <div
          className="aiqx-backdrop-in fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#05070A]/80 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsJoinModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="join-modal-title"
            className="aiqx-modal-in relative w-full max-w-[440px] bg-[#0F131A]/98 backdrop-blur-2xl border border-white/[0.09] shadow-[0_28px_72px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.07)] rounded-3xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#F5A623]/45 to-transparent"
            />
            <div className="p-5 sm:p-6 overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-white/[0.06]">
              <h3 id="join-modal-title" className="text-base font-bold tracking-tight text-white">
                Join Network
              </h3>
              <button
                type="button"
                onClick={() => setIsJoinModalOpen(false)}
                aria-label="Close join modal"
                className="w-8 h-8 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-[#C9D1D9] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-[0.96]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="pt-5">
              <JoinSection
                config={config}
                initialReferral={
                  referralParam ||
                  (isPreviewMode && previewUserData?.id ? String(previewUserData.id) : '')
                }
                aiqxBalance={aiqxBalance}
                solBalance={solBalance}
                isRegistered={isRegistered}
                onJoinSuccess={() => {
                  clearFastCacheByPrefix('user:');
                  clearFastCacheByPrefix('slot:');
                  clearFastCacheByPrefix('team:');
                  loadUserData(true);
                  loadPlatformData();
                  setIsJoinModalOpen(false);
                }}
                onRefreshBalances={() => loadUserData(true)}
                onGoToDex={() => {
                  setIsJoinModalOpen(false);
                  setActiveTab('terminal');
                }}
                onGoToDashboard={() => {
                  setIsJoinModalOpen(false);
                  setActiveTab('dashboard');
                }}
              />
            </div>
            </div>
          </div>
        </div>
      )}

      {/* Monumental Institutional Footer */}
      <footer
        className={`bg-[#0B0E11] py-14 sm:py-20 mt-auto ${
          activeTab === 'landing' ? '' : 'border-t border-[#1E2533]'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center justify-center text-center gap-5">
          <p className="text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-[-0.03em] leading-none text-white select-none">
            AIQX <span className="text-[#F5A623]">FOUNDATION</span>
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveTab('terms');
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            className="text-xs font-medium text-[#6E7681] hover:text-[#F5A623] transition-colors cursor-pointer"
          >
            Terms of Service
          </button>
        </div>
      </footer>
    </div>
  );
}

const NAVIGATION_TABS: NavigationTab[] = [
  'landing', 'dashboard', 'tiers', 'team-picture', 'terminal', 'docs', 'token-info', 'terms',
];

function tabFromHash(): NavigationTab {
  const tab = window.location.hash.slice(1) as NavigationTab;
  return NAVIGATION_TABS.includes(tab) ? tab : 'landing';
}

export default function App() {
  return (
    <ToastProvider>
      <WalletProvider rpcUrl={getDefaultRpcProxyUrl()}>
        <AppContent />
      </WalletProvider>
    </ToastProvider>
  );
}
