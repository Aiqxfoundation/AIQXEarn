import React, { FC, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import {
  ArrowRight,
  ArrowUpRight,
  Search,
  Wallet,
  UserPlus,
} from 'lucide-react';
import heroSculpture from '../assets/images/aiqx_hero_sculpture_1798226207224.jpg';
import { GROWTH_TIERS } from '../lib/tiers';
import { formatAddress } from '../lib/solana';

interface GuestStartViewProps {
  platformStats: {
    totalRegisteredUsers: number;
    totalAiqxDistributed: number;
    totalSupply?: number;
    network?: string;
  } | null;
  referralParam?: string;
  isRefreshing?: boolean;
  onOpenJoin: () => void;
  onExploreTiers: (level?: number) => void;
  onExploreCommunity: () => void;
  onPreviewMemberId: (idOrWallet: string) => void;
  onRefreshStats?: () => void;
}

export const GuestStartView: FC<GuestStartViewProps> = ({
  platformStats,
  referralParam = '',
  onOpenJoin,
  onExploreTiers,
  onExploreCommunity,
  onPreviewMemberId,
}) => {
  const { connected, publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const [lookupValue, setLookupValue] = useState<string>('');

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = lookupValue.trim();
    if (!trimmed) return;
    onPreviewMemberId(trimmed);
  };

  const trimmedRef = referralParam.trim();
  const hasInviteRef = trimmedRef.length > 0;
  const formattedRef =
    trimmedRef.length > 14 ? formatAddress(trimmedRef, 4) : trimmedRef;

  const starterFee = GROWTH_TIERS[0]?.entryFee ?? 100;

  return (
    <div className="py-2 space-y-5 sm:space-y-6">
      {/* 1. STANDALONE ONBOARDING HERO */}
      <section className="relative rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_12px_40px_rgba(0,0,0,0.32)] overflow-hidden">
        <div className="relative min-h-[300px] sm:min-h-[320px] flex items-stretch overflow-hidden">
          <img
            src={heroSculpture}
            alt="AIQX Network geometric gold and obsidian rings"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-right opacity-85 pointer-events-none select-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#0B0E11] via-[#0B0E11]/92 sm:via-[#0B0E11]/80 to-[#0B0E11]/25"
          />

          <div className="relative z-10 w-full p-5 sm:p-9 flex flex-col justify-between gap-6 max-w-2xl">
            {/* Top Status Line */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#8B949E]">
              <span className="font-semibold text-white">AIQX Network</span>
              {connected && publicKey ? (
                <>
                  <span aria-hidden="true" className="text-[#363E4D]">·</span>
                  <span className="font-mono text-[#C9D1D9]">
                    {formatAddress(publicKey.toBase58(), 4)}
                  </span>
                  <span aria-hidden="true" className="text-[#363E4D]">·</span>
                  <span className="text-[#F5A623]">Not Registered</span>
                </>
              ) : (
                <>
                  <span aria-hidden="true" className="text-[#363E4D]">·</span>
                  <span>Guest Overview</span>
                </>
              )}
              {hasInviteRef && (
                <>
                  <span aria-hidden="true" className="text-[#363E4D]">·</span>
                  <button
                    type="button"
                    onClick={() => onPreviewMemberId(trimmedRef)}
                    className="font-mono text-emerald-400 hover:underline cursor-pointer"
                  >
                    Invited by {/^\d+$/.test(trimmedRef) ? `ID ${formattedRef}` : formattedRef}
                  </button>
                </>
              )}
            </div>

            {/* Main Copy */}
            <div className="space-y-2.5">
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.08]">
                {connected ? 'Activate Your Member ID' : 'Start on AIQX Network'}
              </h1>
              <p className="text-sm sm:text-base text-[#8B949E] max-w-lg leading-relaxed">
                {connected
                  ? `Your wallet is connected. Join with the ${starterFee} AIQX Starter tier to unlock your dashboard and personal invite link.`
                  : 'Connect your wallet to claim your Member ID and personal invite link, or explore live tiers and community stats first.'}
              </p>
            </div>

            {/* Unmistakable Primary & Secondary Buttons */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              {connected ? (
                <button
                  type="button"
                  onClick={onOpenJoin}
                  className="px-5 py-2.5 rounded-xl bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold shadow-[0_6px_22px_rgba(245,166,35,0.24)] inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap active:scale-[0.98]"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>Join Network · {starterFee} AIQX</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setVisible(true)}
                    className="px-5 py-2.5 rounded-xl bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold shadow-[0_6px_22px_rgba(245,166,35,0.24)] inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap active:scale-[0.98]"
                  >
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                    <span>Connect Wallet</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenJoin}
                    className="px-4 py-2.5 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.1] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap active:scale-[0.98]"
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Join</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2. STANDALONE GLOBAL NETWORK KPI CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={onExploreCommunity}
          className="group rounded-2xl bg-[#11161E] hover:bg-[#171E29] border border-white/[0.06] hover:border-[#F5A623]/45 p-5 sm:p-6 text-left shadow-[0_6px_24px_rgba(0,0,0,0.22)] transition-all duration-150 cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8B949E] group-hover:text-[#C9D1D9] transition-colors">
              Total Members
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#5C6678] group-hover:text-[#F5A623] transition-colors shrink-0" />
          </div>
          <div className="mt-2.5 text-2xl sm:text-3xl font-mono font-bold tabular-nums text-white leading-none">
            {platformStats ? platformStats.totalRegisteredUsers.toLocaleString() : '—'}
          </div>
        </button>

        <div className="rounded-2xl bg-[#0F141B] border border-white/[0.04] p-5 sm:p-6">
          <div className="text-xs font-medium text-[#8B949E]">Total Distributed</div>
          <div className="mt-2.5 text-2xl sm:text-3xl font-mono font-bold tabular-nums text-emerald-400 leading-none">
            {platformStats
              ? Math.round(platformStats.totalAiqxDistributed).toLocaleString()
              : '—'}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenJoin}
          className="group rounded-2xl bg-[#11161E] hover:bg-[#171E29] border border-white/[0.06] hover:border-[#F5A623]/45 p-5 sm:p-6 text-left shadow-[0_6px_24px_rgba(0,0,0,0.22)] transition-all duration-150 cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8B949E] group-hover:text-[#C9D1D9] transition-colors">
              Starter Entry
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#5C6678] group-hover:text-[#F5A623] transition-colors shrink-0" />
          </div>
          <div className="mt-2.5 text-2xl sm:text-3xl font-mono font-bold tabular-nums text-[#F5A623] leading-none">
            {starterFee} <span className="text-sm font-sans font-semibold">AIQX</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onExploreTiers(1)}
          className="group rounded-2xl bg-[#11161E] hover:bg-[#171E29] border border-white/[0.06] hover:border-[#F5A623]/45 p-5 sm:p-6 text-left shadow-[0_6px_24px_rgba(0,0,0,0.22)] transition-all duration-150 cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8B949E] group-hover:text-[#C9D1D9] transition-colors">
              Growth Tiers
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#5C6678] group-hover:text-[#F5A623] transition-colors shrink-0" />
          </div>
          <div className="mt-2.5 text-2xl sm:text-3xl font-mono font-bold tabular-nums text-white leading-none">
            {GROWTH_TIERS.length}
          </div>
        </button>
      </div>

      {/* 3. STANDALONE GROWTH TIERS (Ascending Architectural Staircase) */}
      <section className="rounded-3xl bg-[#11161E] border border-white/[0.06] shadow-[0_12px_36px_rgba(0,0,0,0.28)] p-5 sm:p-8 space-y-6">
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
              Growth Tiers
            </h2>
            <p className="text-xs text-[#8B949E]">
              Instant on-chain rewards across every unlocked tier.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onExploreTiers(1)}
            className="px-3.5 py-2 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-xs font-semibold text-[#E6EDF3] hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.98]"
          >
            <span>Explore</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Desktop: bottom-aligned ascending obsidian pillars; Mobile: crisp full-width rows */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 sm:gap-3.5 md:items-end">
          {GROWTH_TIERS.map((tier, idx) => {
            const isStarter = idx === 0;
            const isFounder = idx === GROWTH_TIERS.length - 1;
            const desktopHeights = [
              'md:min-h-[196px]',
              'md:min-h-[214px]',
              'md:min-h-[232px]',
              'md:min-h-[250px]',
              'md:min-h-[268px]',
            ];
            const accentTop = [
              'from-[#F5A623]/70 via-[#F5A623]/25 to-transparent',
              'from-[#F5A623]/60 via-[#F5A623]/20 to-transparent',
              'from-[#F5A623]/75 via-[#F5A623]/25 to-transparent',
              'from-[#F5A623]/85 via-[#F5A623]/30 to-transparent',
              'from-[#F5A623] via-[#F5A623]/40 to-transparent',
            ];
            const surfaceTone = isStarter
              ? 'bg-gradient-to-b from-[#1A1A14] via-[#131720] to-[#0D1117] border-[#F5A623]/30 hover:border-[#F5A623]/70'
              : isFounder
              ? 'bg-gradient-to-b from-[#1E1A12] via-[#141822] to-[#0D1117] border-[#F5A623]/35 hover:border-[#F5A623]/80'
              : 'bg-gradient-to-b from-[#161C27] via-[#121720] to-[#0D1117] border-white/[0.07] hover:border-[#F5A623]/55';

            return (
              <button
                key={tier.level}
                type="button"
                onClick={() => onExploreTiers(tier.level)}
                className={`group relative overflow-hidden rounded-2xl border p-4 sm:p-5 text-left transition-all duration-200 cursor-pointer flex flex-col justify-between gap-4 md:gap-5 hover:-translate-y-1 hover:shadow-[0_12px_30px_rgba(0,0,0,0.38)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60 ${surfaceTone} ${desktopHeights[idx] || ''}`}
              >
                {/* Brushed gold top bevel hairline */}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${accentTop[idx] || accentTop[0]} opacity-70 group-hover:opacity-100 transition-opacity`}
                />

                {/* Top: Tier Name & Action Cue */}
                <div className="flex items-start justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <div className="text-sm font-bold tracking-tight text-white group-hover:text-[#F5A623] transition-colors truncate">
                      {tier.name}
                    </div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-[#5C6678] group-hover:text-[#F5A623] transition-colors shrink-0 mt-0.5" />
                </div>

                {/* Middle: Entry Fee with ringless AIQX emblem */}
                <div className="flex items-center gap-2">
                  <img
                    src="/aiqx-logo.png"
                    alt="AIQX"
                    className="w-5 h-5 object-contain shrink-0"
                  />
                  <span className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-white leading-none">
                    {tier.entryFee.toLocaleString()}
                  </span>
                </div>

                {/* Bottom: Clean Aligned Reward Breakdown */}
                <div className="w-full pt-3 border-t border-white/[0.06] grid grid-cols-3 md:grid-cols-1 gap-2 md:gap-1.5 text-[11px]">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-0.5">
                    <span className="text-[#7D8590]">Direct</span>
                    <span className="font-mono font-semibold tabular-nums text-emerald-400">
                      +{tier.directReward.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-0.5">
                    <span className="text-[#7D8590]">2nd</span>
                    <span className="font-mono font-semibold tabular-nums text-[#C9D1D9]">
                      +{tier.secondCircleReward.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-0.5">
                    <span className="text-[#7D8590]">3rd</span>
                    <span className="font-mono font-semibold tabular-nums text-[#8B949E]">
                      +{tier.thirdCircleReward.toLocaleString()}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. STANDALONE MEMBER LOOKUP BAR */}
      <section className="rounded-2xl bg-[#11161E] border border-white/[0.06] shadow-[0_8px_28px_rgba(0,0,0,0.22)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-semibold text-white">Inspect a Member Account</h2>
          <p className="text-xs text-[#8B949E]">
            Enter any Member ID or wallet address to view their public network dashboard.
          </p>
        </div>

        <form
          onSubmit={handleLookupSubmit}
          className="flex items-center gap-2 w-full sm:w-auto shrink-0"
        >
          <div className="relative flex-1 sm:w-56 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#8B949E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={lookupValue}
              onChange={(e) => setLookupValue(e.target.value)}
              placeholder="Member ID or wallet..."
              aria-label="Inspect Member ID or wallet"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0B0E11] border border-white/[0.08] focus:border-[#F5A623]/60 text-xs font-mono text-white placeholder-[#6E7681] outline-none transition-colors"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98]"
          >
            View
          </button>
          <button
            type="button"
            onClick={() => onPreviewMemberId('1')}
            className="px-3.5 py-2.5 rounded-xl bg-[#171D27] hover:bg-[#222B3B] border border-white/[0.08] text-[#F5A623] text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98]"
            title="View founding member ID 1"
          >
            ID 1
          </button>
        </form>
      </section>
    </div>
  );
};
