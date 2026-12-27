import React, { useState, useEffect, useCallback } from 'react';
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

import {
  DEFAULT_CONFIG,
  AppConfig,
  fetchSolBalance,
  fetchTokenBalance,
} from './lib/solana';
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
  const { publicKey, connected } = useWallet();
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

  // Extract ?ref= from URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get('ref');
      if (ref) setReferralParam(ref);
    }
  }, []);

  // Fetch strictly real pool metrics from server (Raydium v3 + Solana RPC)
  const loadPoolMetrics = useCallback(async () => {
    setIsPoolLoading(true);
    try {
      const res = await fetch('/api/market/pool');
      const data = await res.json();
      if (res.ok && data && data.success) {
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

  // Fetch Public Config
  const loadPlatformData = useCallback(async () => {
    try {
      const res = await fetch('/api/config');
      if (!res.ok) return;
      const configRes = await res.json();
      if (configRes) setConfig(configRes);
    } catch (err) {
      console.warn('Could not load config:', err);
    }
  }, []);

  // Load Member Data for Preview/Inspection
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

      setIsLoadingMember(true);
      try {
        const res = await fetch(`/api/user/${encodeURIComponent(trimmed)}`);
        const data = await res.json().catch(() => null);

        if (res.ok && data && data.success && data.user) {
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
        console.warn('Failed to load member:', err);
        setAppError('Unable to reach the server. Please try again.');
        return false;
      } finally {
        setIsLoadingMember(false);
      }
    },
    []
  );

  // Initial load (quietly displays ID 1 without forcing preview banner)
  useEffect(() => {
    loadPlatformData();
    loadPoolMetrics();
    loadPreviewMember('1', false, false);
    const interval = setInterval(loadPoolMetrics, 30000);
    return () => clearInterval(interval);
  }, [loadPlatformData, loadPoolMetrics, loadPreviewMember]);

  // Fetch Balances & User Status for connected wallet
  const loadUserData = useCallback(async () => {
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
      const [solBal, tokenBal] = await Promise.all([
        fetchSolBalance(connection, walletAddress),
        fetchTokenBalance(connection, walletAddress, config.tokenMint, config.decimals),
      ]);
      setSolBalance(solBal);
      setAiqxBalance(tokenBal);

      const res = await fetch(`/api/user/${encodeURIComponent(walletAddress)}`);
      const data = await res.json().catch(() => null);

      if (res.ok && data && data.success && data.registered && data.user) {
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
    } catch (err) {
      console.warn('Error fetching user data:', err);
      setAppError('Unable to refresh wallet account data.');
    }
  }, [publicKey, connection, config.tokenMint, config.decimals]);

  // Always sync on both connect and disconnect so stale wallet state is cleared
  useEffect(() => {
    loadUserData();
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
      userData.wallet !== displayUser.wallet
  );

  // Calls existing backend tier-upgrade route strictly for the connected member's own wallet
  const handleActivateTier = async (tierConfig: { level: number; entryFee: number }) => {
    if (isReadOnlyAccount || !userData) {
      setAppError('Connect this member wallet to unlock tiers.');
      return;
    }

    try {
      setIsActivatingTier(true);
      setAppError(null);
      const res = await fetch('/api/matrix/upgrade-level', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wallet: userData.wallet,
          level: tierConfig.level,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.success) {
        await Promise.all([loadUserData(), loadPlatformData(), loadPoolMetrics()]);
        setActiveTab('tiers');
      } else {
        setAppError(data?.error || 'Unable to unlock this tier. Please try again.');
      }
    } catch (err) {
      console.warn('Error activating tier:', err);
      setAppError('Network error while unlocking tier. Please try again.');
    } finally {
      setIsActivatingTier(false);
    }
  };

  const handleRefreshAll = async () => {
    setIsRefreshing(true);
    try {
      const tasks: Promise<unknown>[] = [loadPlatformData(), loadPoolMetrics(), loadUserData()];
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

      {notice && (
        <div className="bg-[#11161E] border-b border-[#F5A623]/30 px-4 py-2.5 text-xs text-[#E6EDF3] flex items-center justify-between">
          <div className="flex items-center gap-2 max-w-4xl">
            <AlertTriangle className="w-4 h-4 text-[#F5A623] shrink-0" />
            <span className="leading-relaxed">{notice}</span>
          </div>
          <button
            type="button"
            onClick={clearNotice}
            className="ml-4 px-2.5 py-0.5 rounded bg-[#1E2533] hover:bg-[#2A3448] text-white font-mono cursor-pointer transition-colors text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {appError && (
        <div
          role="alert"
          className="bg-[#1F1417] border-b border-[#3D2229] px-4 py-2.5 text-xs text-rose-200 flex items-center justify-between"
        >
          <div className="flex items-center gap-2 max-w-4xl">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="leading-relaxed">{appError}</span>
          </div>
          <button
            type="button"
            onClick={() => setAppError(null)}
            className="ml-4 px-2.5 py-0.5 rounded bg-[#2D1D22] hover:bg-[#3D272E] text-white font-mono cursor-pointer transition-colors text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Clean Full-Width Main Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {(activeTab === 'dashboard' || activeTab === 'tiers') && !displayUser && (
          <div className="rounded-2xl bg-[#11161E] border border-[#1E2533] p-10 text-center space-y-4">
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
            currentUser={userData}
            referrals={referralsData}
            onPreviewMemberId={(id) => {
              setPreviewIdInput(String(id));
              loadPreviewMember(String(id), true, true);
            }}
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
            onRefreshBalances={loadUserData}
          />
        )}

        {activeTab === 'docs' && (
          <DocsSection
            config={config}
            onNavigateToGrowth={() => setActiveTab('tiers')}
            onNavigateToJoin={() => setIsJoinModalOpen(true)}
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
                  loadUserData();
                  loadPlatformData();
                  setIsJoinModalOpen(false);
                }}
                onRefreshBalances={loadUserData}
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
    <WalletProvider>
      <AppContent />
    </WalletProvider>
  );
}
