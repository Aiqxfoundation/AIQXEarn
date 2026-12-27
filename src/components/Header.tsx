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
  ExternalLink,
} from 'lucide-react';
import { AppConfig, formatAddress, getExplorerUrl, isLikelySolanaSignature } from '../lib/solana';
import { SolanaLogo } from './SolanaLogo';
import { EarningsRecord } from '../lib/referral-engine';

export type NavigationTab = 'dashboard' | 'tiers' | 'team-picture' | 'terminal' | 'docs' | 'token-info';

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
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [showPayouts, setShowPayouts] = useState(false);
  const [seenCount, setSeenCount] = useState(0);
  const payoutsRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const prevAccountKeyRef = useRef<string>(accountKey);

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
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (payoutsRef.current && !payoutsRef.current.contains(e.target as Node)) {
        setShowPayouts(false);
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
      <header className="sticky top-0 z-40 w-full bg-[#0B0E11]/95 backdrop-blur-md border-b border-[#1E2533] select-none">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Zone 1: Brand */}
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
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

          {/* Zone 2: Clean Centered Navigation */}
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

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Payouts Bell Notification */}
            <div className="relative" ref={payoutsRef}>
              <button
                type="button"
                onClick={() => {
                  setShowSearchBar(false);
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
        </div>

        {/* Overlaid Member Lookup Bar (zero layout shift when toggled) */}
        {showSearchBar && (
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
