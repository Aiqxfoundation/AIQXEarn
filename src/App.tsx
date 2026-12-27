import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useWallet, useConnection } from '@solana/wallet-adapter-react';
import { WalletProvider, useWalletNotice } from './context/WalletProvider';
import { Header, NavigationTab } from './components/Header';
import { AiqxDashboard } from './components/AiqxDashboard';
import { NetworkGrowthPage } from './components/NetworkGrowthPage';
import { DocsSection } from './components/DocsSection';
import { DexTerminalPage } from './components/DexTerminalPage';
import { JoinSection } from './components/JoinSection';
import { TokenGuideModal } from './components/TokenGuideModal';
import { TotalTeamPicture } from './components/matrix/TotalTeamPicture';

import { PublicKey } from '@solana/web3.js';
import {
  DEFAULT_CONFIG,
  AppConfig,
  getDefaultRpcProxyUrl,
  fetchWalletBalancesViaApi,
  prepareAtomicLevelUpgradeTransaction,
  confirmTransactionHttp,
} from './lib/solana';
import { dedupedFetchJson, isWithinCooldown } from './lib/fetchGuard';
import {
  PoolMetrics,
  EMPTY_POOL_METRICS,
  VERIFIED_POOL_ADDRESS,
} from './lib/marketData';
import { UserRecord, EarningsRecord } from './lib/referral-engine';
import { AlertTriangle, X } from 'lucide-react';

const EMPTY_EARNINGS = {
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

  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [activeTab, setActiveTab] = useState<NavigationTab>('dashboard');
  const [selectedTierLevel, setSelectedTierLevel] = useState<number>(1);
  const [isActivatingTier, setIsActivatingTier] = useState<boolean>(false);
  const [isTokenGuideOpen, setIsTokenGuideOpen] = useState<boolean>(false);
  const [isJoinModalOpen, setIsJoinModalOpen] = useState<boolean>(false);
  const [appError, setAppError] = useState<string | null>(null);
  const [isLoadingMember, setIsLoadingMember] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Real On-Chain Pool Metrics (Raydium v3 + Solana RPC)
  const [poolMetrics, setPoolMetrics] = useState<PoolMetrics>(EMPTY_POOL_METRICS);
  const [isPoolLoading, setIsPoolLoading] = useState<boolean>(false);
  const [poolError, setPoolError] = useState<string | null>(null);

  // Connected User State
  const [isRegistered, setIsRegistered] = useState<boolean>(false);
  const [userData, setUserData] = useState<UserRecord | null>(null);
  const [earningsData, setEarningsData] = useState<{
    l1Earnings: number;
    l2Earnings: number;
    l3Earnings: number;
    crossoverEarnings?: number;
    crossoverCount?: number;
    contributionEarnings?: number;
    totalEarnings: number;
    uplineRecycleEarnings?: number;
    downlineRewardEarnings?: number;
    history: EarningsRecord[];
  }>(EMPTY_EARNINGS);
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
  const [previewEarningsData, setPreviewEarningsData] = useState<typeof EMPTY_EARNINGS | null>(null);
  const [previewReferralsData, setPreviewReferralsData] = useState<typeof EMPTY_REFERRALS | null>(null);

  const [aiqxBalance, setAiqxBalance] = useState<number>(0);
  const [solBalance, setSolBalance] = useState<number>(0);
  const [referralParam, setReferralParam] = useState<string>('');

  // Concurrency guards to prevent stale state overwrites and duplicate RPC/action calls
  const userLoadSeqRef = useRef<number>(0);
  const previewLoadSeqRef = useRef<number>(0);
  const activatingTierRef = useRef<boolean>(false);
  const lastManualRefreshRef = useRef<number>(0);
  const lastPoolFetchRef = useRef<number>(0);

  // Extract ?ref= from URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get('ref');
      if (ref) setReferralParam(ref);
    }
  }, []);

  // Fetch strictly real pool metrics from server (single-flight deduplicated)
  const loadPoolMetrics = useCallback(async () => {
    setIsPoolLoading(true);
    try {
      const { ok, data } = await dedupedFetchJson<any>('/api/market/pool');
      if (ok && data && data.success) {
        lastPoolFetchRef.current = Date.now();
        setPoolMetrics({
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
        });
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

  // Fetch Public Config (single-flight deduplicated)
  const loadPlatformData = useCallback(async () => {
    try {
      const { ok, data: configRes } = await dedupedFetchJson<AppConfig>('/api/config');
      if (ok && configRes) setConfig(configRes);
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
        setAppError('Enter a valid member ID or wallet address.');
        return false;
      }

      const seq = ++previewLoadSeqRef.current;
      setIsLoadingMember(true);
      try {
        const { ok, data } = await dedupedFetchJson<any>(`/api/user/${encodeURIComponent(trimmed)}`);
        if (seq !== previewLoadSeqRef.current) return false;

        if (ok && data && data.success && data.user) {
          setPreviewUserData(data.user);
          setPreviewEarningsData(data.earnings || EMPTY_EARNINGS);
          setPreviewReferralsData(data.referrals || EMPTY_REFERRALS);
          setAppError(null);
          if (enterPreviewMode) {
            setIsPreviewMode(true);
            if (navigateToDashboard) {
              setActiveTab('dashboard');
            }
          }
          return true;
        }

        if (enterPreviewMode) {
          setAppError(data?.error || `No member found for "${trimmed}".`);
          return false;
        }

        // Initial default boot call only: surface an error if root cannot be loaded
        setAppError(data?.error || 'Unable to load network member data.');
        return false;
      } catch (err) {
        if (seq !== previewLoadSeqRef.current) return false;
        console.warn('Failed to load member:', err);
        setAppError('Unable to reach the server. Please try again.');
        return false;
      } finally {
        if (seq === previewLoadSeqRef.current) {
          setIsLoadingMember(false);
        }
      }
    },
    []
  );

  // Initial load + visibility-aware pool polling (NO background wallet balance polling)
  useEffect(() => {
    loadPlatformData();
    loadPoolMetrics();
    loadPreviewMember('1', false, false);

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadPoolMetrics();
    }, 30_000);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        if (Date.now() - lastPoolFetchRef.current >= 30_000) {
          loadPoolMetrics();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loadPlatformData, loadPoolMetrics, loadPreviewMember]);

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
    try {
      const [balanceRes, userRes] = await Promise.allSettled([
        fetchWalletBalancesViaApi(walletAddress, { force: forceFreshBalance }),
        dedupedFetchJson<any>(`/api/user/${encodeURIComponent(walletAddress)}`),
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
          setIsRegistered(true);
          setUserData(data.user);
          setEarningsData(data.earnings || EMPTY_EARNINGS);
          setReferralsData(data.referrals || EMPTY_REFERRALS);
        } else {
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
      setAppError('Unable to refresh wallet account data.');
    }
  }, [publicKey]);

  // Always sync on both connect and disconnect so stale wallet state is cleared
  useEffect(() => {
    loadUserData(false);
  }, [connected, publicKey, loadUserData]);

  const handlePreviewSubmit = (idOrWallet: string) => {
    const trimmed = idOrWallet.trim();
    if (!trimmed) {
      setAppError('Enter a valid member ID or wallet address.');
      return;
    }
    setPreviewIdInput(trimmed);
    loadPreviewMember(trimmed, true, true);
  };

  const handleClearPreview = () => {
    setIsPreviewMode(false);
    setPreviewIdInput('');
    setAppError(null);
    if (userData) {
      setPreviewUserData(null);
      setPreviewEarningsData(null);
      setPreviewReferralsData(null);
    } else {
      loadPreviewMember('1', false, false);
    }
  };

  const displayUser = isPreviewMode ? previewUserData : userData || previewUserData;
  const displayEarnings = isPreviewMode
    ? previewEarningsData || EMPTY_EARNINGS
    : userData
    ? earningsData
    : previewEarningsData || EMPTY_EARNINGS;
  const displayReferrals = isPreviewMode
    ? previewReferralsData || EMPTY_REFERRALS
    : userData
    ? referralsData
    : previewReferralsData || EMPTY_REFERRALS;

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
      setAppError('Connect this member wallet to unlock tiers.');
      return;
    }

    activatingTierRef.current = true;
    try {
      setIsActivatingTier(true);
      setAppError(null);

      // 1. Fetch exact crossover/Treasury distribution from server
      const distRes = await fetch(
        `/api/matrix/crossover-check?wallet=${encodeURIComponent(userData.wallet)}&level=${tierConfig.level}`
      );
      const distData = await distRes.json().catch(() => null);
      if (!distRes.ok || !distData?.success || !distData?.distribution) {
        setAppError(distData?.error || 'Could not compute tier payout split.');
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

      const signature = await sendTransaction(prepared.transaction, connection, {
        skipPreflight: false,
        preflightCommitment: 'confirmed',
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
        await Promise.all([loadUserData(true), loadPlatformData(), loadPoolMetrics()]);
        setActiveTab('tiers');
      } else {
        setAppError(data?.error || 'Unable to verify this tier unlock on-chain.');
      }
    } catch (err: any) {
      console.warn('Error activating tier:', err);
      setAppError(err?.message || 'Transaction cancelled or network error while unlocking tier.');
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
        onOpenTokenGuide={() => setIsTokenGuideOpen(true)}
        previewIdInput={previewIdInput}
        setPreviewIdInput={setPreviewIdInput}
        onPreviewSubmit={handlePreviewSubmit}
        isPreviewMode={isPreviewMode}
        onClearPreview={handleClearPreview}
        accountKey={userData?.wallet || 'guest'}
        payoutHistory={userData ? earningsData.history : []}
      />

      {(notice || appError) && (
        <div className="fixed top-16 inset-x-0 z-30 pointer-events-none flex flex-col">
          {notice && (
            <div className="pointer-events-auto bg-[#11161E]/95 backdrop-blur-md border-b border-[#F5A623]/30 px-4 py-2.5 text-xs text-[#E6EDF3] flex items-center justify-between shadow-lg">
              <div className="flex items-center gap-2 max-w-4xl min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#F5A623] shrink-0" />
                <span className="leading-relaxed truncate">{notice}</span>
              </div>
              <button
                type="button"
                onClick={clearNotice}
                className="ml-4 px-2.5 py-0.5 rounded bg-[#1E2533] hover:bg-[#2A3448] text-white font-mono cursor-pointer transition-colors text-[11px] shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {appError && (
            <div
              role="alert"
              className="pointer-events-auto bg-[#1F1417]/95 backdrop-blur-md border-b border-[#3D2229] px-4 py-2.5 text-xs text-rose-200 flex items-center justify-between shadow-lg"
            >
              <div className="flex items-center gap-2 max-w-4xl min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span className="leading-relaxed truncate">{appError}</span>
              </div>
              <button
                type="button"
                onClick={() => setAppError(null)}
                className="ml-4 px-2.5 py-0.5 rounded bg-[#2D1D22] hover:bg-[#3D272E] text-white font-mono cursor-pointer transition-colors text-[11px] shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      {/* Clean Full-Width Main Viewport */}
      <main className="flex-1 max-w-7xl w-full min-w-0 mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {(activeTab === 'dashboard' || activeTab === 'tiers') && !displayUser && (
          <div className="rounded-2xl bg-[#11161E] border border-[#1E2533] p-10 min-h-[520px] flex items-center justify-center text-center">
            {isLoadingMember ? (
              <div className="space-y-2">
                <div className="w-8 h-8 mx-auto rounded-full border-2 border-[#1E2533] border-t-[#F5A623] animate-spin" />
                <p className="text-xs text-[#8B949E]">Loading member data...</p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm font-medium text-white">Unable to load member profile</p>
                <p className="text-xs text-[#8B949E]">
                  Check your connection and retry loading the network overview.
                </p>
                <button
                  type="button"
                  onClick={() => loadPreviewMember('1', false, false)}
                  className="px-4 py-2 rounded-lg bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] text-xs font-bold cursor-pointer transition-colors"
                >
                  Retry
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'dashboard' && displayUser && (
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
            onNavigateToJoin={() => setIsJoinModalOpen(true)}
            onInspectTierLevel={(level) => {
              setSelectedTierLevel(level);
              setActiveTab('tiers');
            }}
            onRefreshData={handleRefreshAll}
          />
        )}

        {activeTab === 'tiers' && displayUser && (
          <NetworkGrowthPage
            config={config}
            user={displayUser}
            selectedLevel={selectedTierLevel}
            onSelectLevel={setSelectedTierLevel}
            onActivateTier={handleActivateTier}
            onPreviewMemberId={(id) => {
              setPreviewIdInput(String(id));
              loadPreviewMember(String(id), true, true);
            }}
            onBack={() => setActiveTab('dashboard')}
            isActivating={isActivatingTier}
            isReadOnly={isReadOnlyAccount}
            baseTokenPriceUsd={poolMetrics.baseTokenPriceUsd}
          />
        )}

        {activeTab === 'team-picture' && (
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
        )}

        {activeTab === 'terminal' && (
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
        )}

        {activeTab === 'docs' && (
          <DocsSection
            config={config}
            onNavigateToGrowth={() => setActiveTab('tiers')}
            onNavigateToJoin={() => setIsJoinModalOpen(true)}
            onBack={() => setActiveTab('dashboard')}
          />
        )}
      </main>

      {/* Join AIQX Network Modal */}
      {isJoinModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="relative w-full max-w-2xl bg-[#11161E] border border-[#1E2533] rounded-2xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-[#1E2533]">
              <h3 className="text-base font-bold text-white">Join AIQX Network</h3>
              <button
                type="button"
                onClick={() => setIsJoinModalOpen(false)}
                aria-label="Close join modal"
                className="p-1.5 rounded-lg bg-[#0B0E11] hover:bg-[#171D27] text-[#8B949E] hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="pt-4">
              <JoinSection
                config={config}
                initialReferral={referralParam || String(displayUser?.id || 1)}
                aiqxBalance={aiqxBalance}
                solBalance={solBalance}
                isRegistered={isRegistered}
                onJoinSuccess={() => {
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
      )}

      {/* Monumental Institutional Footer */}
      <footer className="border-t border-[#1E2533] bg-[#0B0E11] py-12 sm:py-16 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center justify-center text-center">
          <p className="text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-[-0.03em] leading-none text-white select-none">
            AIQX <span className="text-[#F5A623]">FOUNDATION</span>
          </p>
        </div>
      </footer>

      <TokenGuideModal
        isOpen={isTokenGuideOpen}
        onClose={() => setIsTokenGuideOpen(false)}
        config={config}
        poolMetrics={poolMetrics}
        tokenPriceUsd={poolMetrics.baseTokenPriceUsd}
        onNavigateToTrade={() => setActiveTab('terminal')}
      />
    </div>
  );
}

export default function App() {
  return (
    <WalletProvider rpcUrl={getDefaultRpcProxyUrl()}>
      <AppContent />
    </WalletProvider>
  );
}
