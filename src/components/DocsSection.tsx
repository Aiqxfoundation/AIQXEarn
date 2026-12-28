import React, { FC, useState, useEffect } from 'react';
import {
  Copy,
  Check,
  ExternalLink,
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  Download,
} from 'lucide-react';
import { AppConfig, getExplorerUrl, formatAddress } from '../lib/solana';
import { OFFICIAL_AIQX_MINT, VERIFIED_POOL_ADDRESS } from '../lib/marketData';
import { GROWTH_TIERS } from '../lib/tiers';
import { downloadGuideBookPdf } from '../lib/guidePdfGenerator';

interface DocsSectionProps {
  config: AppConfig;
  onNavigateToGrowth?: () => void;
  onNavigateToJoin?: () => void;
  onBack?: () => void;
  openTermsNonce?: number;
}

type DocId =
  | 'introduction'
  | 'quickstart'
  | 'tiers'
  | 'rewards'
  | 'renewals'
  | 'treasury'
  | 'token'
  | 'terms';

interface DocItem {
  id: DocId;
  group: string;
  title: string;
  toc: string[];
}

const DOC_NAV: DocItem[] = [
  {
    id: 'introduction',
    group: 'Overview',
    title: 'Introduction',
    toc: ['Core Principle', 'At a Glance', 'Key Properties'],
  },
  {
    id: 'quickstart',
    group: 'Overview',
    title: 'Quick Start',
    toc: ['Prerequisites', 'Join in 3 Steps'],
  },
  {
    id: 'tiers',
    group: 'Economics',
    title: 'Growth Tiers',
    toc: ['Progression Scale', 'Tier Schedule'],
  },
  {
    id: 'rewards',
    group: 'Economics',
    title: 'Reward Split',
    toc: ['Join Distribution', 'Renewal Distribution'],
  },
  {
    id: 'renewals',
    group: 'Economics',
    title: 'Renewals & Pass-Up',
    toc: ['Auto Renewal', 'Upward Pass-Up', 'Top 3 Leaders'],
  },
  {
    id: 'treasury',
    group: 'Protocol',
    title: 'Treasury Policy',
    toc: ['Allocation Rule'],
  },
  {
    id: 'token',
    group: 'Protocol',
    title: 'Token & Pool',
    toc: ['SPL Specifications', 'Contract Addresses'],
  },
  {
    id: 'terms',
    group: 'Protocol',
    title: 'Terms of Service',
    toc: [
      'Network Purpose',
      'Asset Volatility & Valuation',
      'No Pyramid or Get-Rich Scheme',
      'No Guaranteed Returns',
      'Limitation of Liability',
      'Your Choice, Your Risk',
    ],
  },
];

const NAV_GROUPS = ['Overview', 'Economics', 'Protocol'];

const CopyButton: FC<{ value: string; label?: string }> = ({ value, label }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={label || 'Copy'}
      className={`inline-flex items-center gap-1.5 text-xs font-mono text-[#8B949E] hover:text-white transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
        label ? 'min-w-[66px] justify-end' : ''
      }`}
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-emerald-400">Copied</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" />
          {label && <span>{label}</span>}
        </>
      )}
    </button>
  );
};

const AddressBlock: FC<{ label: string; address: string; explorerUrl: string }> = ({
  label,
  address,
  explorerUrl,
}) => (
  <div className="rounded-xl bg-[#0D1117] border border-[#1E2533] overflow-hidden">
    <div className="px-4 py-2 border-b border-[#1E2533] flex items-center justify-between text-[11px]">
      <span className="font-medium text-[#8B949E]">{label}</span>
      <div className="flex items-center gap-3">
        <CopyButton value={address} label="Copy" />
        <a
          href={explorerUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-mono text-[#8B949E] hover:text-[#F5A623] transition-colors"
        >
          <span>Explorer</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
    <div className="px-4 py-3 font-mono text-xs text-[#E6EDF3] break-all select-all">
      {address}
    </div>
  </div>
);

export const DocsSection: FC<DocsSectionProps> = ({
  config,
  onNavigateToGrowth,
  onNavigateToJoin,
  onBack,
  openTermsNonce = 0,
}) => {
  const [activeId, setActiveId] = useState<DocId>(openTermsNonce > 0 ? 'terms' : 'introduction');

  useEffect(() => {
    if (openTermsNonce > 0) {
      setActiveId('terms');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [openTermsNonce]);

  const activeIndex = DOC_NAV.findIndex((d) => d.id === activeId);
  const currentDoc = DOC_NAV[activeIndex] || DOC_NAV[0];
  const prevDoc = activeIndex > 0 ? DOC_NAV[activeIndex - 1] : null;
  const nextDoc = activeIndex < DOC_NAV.length - 1 ? DOC_NAV[activeIndex + 1] : null;

  const selectDoc = (id: DocId) => {
    setActiveId(id);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="py-4 lg:py-6 space-y-5">
      {onBack && (
        <div>
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="w-8 h-8 rounded-lg bg-[#11161E] hover:bg-[#171D27] border border-[#1E2533] text-[#8B949E] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Classic 3-Column Crypto Docs Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_190px] gap-10 xl:gap-12 items-start">
        {/* Column 1: Sticky Left Sidebar */}
        <aside className="hidden lg:block sticky top-24 space-y-7 text-[13px]">
          {NAV_GROUPS.map((group) => {
            const items = DOC_NAV.filter((d) => d.group === group);
            return (
              <div key={group} className="space-y-2">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-[#6E7681] px-2.5">
                  {group}
                </div>
                <nav className="space-y-0.5" aria-label={group}>
                  {items.map((item) => {
                    const isActive = item.id === activeId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectDoc(item.id)}
                        className={`relative w-full text-left px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          isActive
                            ? 'text-[#F5A623] bg-[#F5A623]/[0.07]'
                            : 'text-[#8B949E] hover:text-white hover:bg-[#11161E]'
                        }`}
                      >
                        {item.title}
                      </button>
                    );
                  })}
                </nav>
              </div>
            );
          })}

          <div className="pt-5 border-t border-[#1E2533] space-y-2 px-2.5">
            <button
              type="button"
              onClick={downloadGuideBookPdf}
              className="w-full py-2 px-3 rounded-lg bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF Book</span>
            </button>
            {onNavigateToJoin && (
              <button
                type="button"
                onClick={onNavigateToJoin}
                className="w-full py-2 px-3 rounded-lg bg-[#11161E] hover:bg-[#171D27] border border-[#1E2533] text-white text-xs font-medium text-center transition-colors cursor-pointer"
              >
                Join Network
              </button>
            )}
            {onNavigateToGrowth && (
              <button
                type="button"
                onClick={onNavigateToGrowth}
                className="w-full py-2 px-3 rounded-lg bg-[#11161E] hover:bg-[#171D27] border border-[#1E2533] text-white text-xs font-medium text-center transition-colors cursor-pointer"
              >
                Open Growth
              </button>
            )}
          </div>
        </aside>

        {/* Column 2: Main Editorial Article */}
        <article className="min-w-0 max-w-3xl min-h-[680px] flex flex-col justify-between gap-10">
          <div className="space-y-10">
          {/* ── 1. INTRODUCTION ── */}
          {activeId === 'introduction' && (
            <div className="space-y-9">
              <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-7 border-b border-[#1E2533]">
                <div className="space-y-3">
                  <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                    AIQX Network Documentation
                  </h1>
                  <p className="text-[15px] text-[#8B949E] leading-relaxed max-w-2xl">
                    Decentralized peer-to-peer value distribution with zero intermediaries or third-party control.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadGuideBookPdf}
                  className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-xs font-bold transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download PDF Book</span>
                </button>
              </header>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">Core Principle</h2>
                <p className="text-sm text-[#C9D1D9] leading-7">
                  Members receive a permanent sequential ID upon joining with <span className="font-mono text-white">100 AIQX</span>.
                  Every contribution splits atomically across upline wallets inside the same Solana transaction—with zero
                  centralized custody of referral commissions.
                </p>
              </section>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">At a Glance</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 rounded-xl bg-[#11161E] border border-[#1E2533] divide-y sm:divide-y-0 sm:divide-x divide-[#1E2533]">
                  <div className="p-5">
                    <div className="text-xs text-[#8B949E]">Settlement</div>
                    <div className="mt-1.5 text-lg font-bold text-white">Solana</div>
                    <div className="text-[11px] font-mono text-[#6E7681] mt-0.5">SPL · 6 decimals</div>
                  </div>
                  <div className="p-5">
                    <div className="text-xs text-[#8B949E]">Entry Fee</div>
                    <div className="mt-1.5 text-lg font-mono font-bold tabular-nums text-[#F5A623]">100 AIQX</div>
                    <div className="text-[11px] text-[#6E7681] mt-0.5">Starter tier</div>
                  </div>
                  <div className="p-5">
                    <div className="text-xs text-[#8B949E]">Growth Path</div>
                    <div className="mt-1.5 text-lg font-mono font-bold tabular-nums text-emerald-400">5 Tiers</div>
                    <div className="text-[11px] text-[#6E7681] mt-0.5">100 to 1,600 AIQX</div>
                  </div>
                </div>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">Key Properties</h2>
                <div className="rounded-xl border border-[#1E2533] divide-y divide-[#1E2533] text-sm">
                  {[
                    { k: 'Non-custodial', v: 'Payouts route directly to member wallets in real time.' },
                    { k: 'Immutable IDs', v: 'Sequential Member IDs and sponsor links never change.' },
                    { k: 'Zero Treasury on Join', v: 'Treasury receives 0 AIQX from new member onboarding splits.' },
                    { k: 'Auto Renewal', v: 'Completed tier cycles renew automatically to continue earning.' },
                  ].map((row) => (
                    <div key={row.k} className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1 sm:gap-4">
                      <span className="font-medium text-white">{row.k}</span>
                      <span className="text-[#8B949E]">{row.v}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* ── 2. QUICK START ── */}
          {activeId === 'quickstart' && (
            <div className="space-y-9">
              <header className="space-y-3 pb-7 border-b border-[#1E2533]">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                  Quick Start
                </h1>
                <p className="text-[15px] text-[#8B949E] leading-relaxed">
                  Join AIQX Network and activate your permanent Member ID in three steps.
                </p>
              </header>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">Prerequisites</h2>
                <div className="rounded-xl bg-[#11161E] border border-[#1E2533] divide-y divide-[#1E2533] text-sm font-mono">
                  <div className="px-5 py-3 flex items-center justify-between">
                    <span className="font-sans text-[#C9D1D9]">Solana wallet (Phantom / Solflare)</span>
                    <span className="text-emerald-400 text-xs">Mainnet</span>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between">
                    <span className="font-sans text-[#C9D1D9]">Starter tier balance</span>
                    <span className="text-[#F5A623] text-xs font-bold">100 AIQX</span>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between">
                    <span className="font-sans text-[#C9D1D9]">Estimated network fee</span>
                    <span className="text-[#8B949E] text-xs">~0.005 SOL</span>
                  </div>
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">Join in 3 Steps</h2>
                <ol className="space-y-5">
                  {[
                    {
                      n: '01',
                      title: 'Connect wallet',
                      desc: 'Use the wallet button in the top bar to connect on Solana Mainnet.',
                    },
                    {
                      n: '02',
                      title: 'Verify sponsor ID',
                      desc: 'Open Join and enter your sponsor ID or Solana address (defaults to ID 1).',
                    },
                    {
                      n: '03',
                      title: 'Confirm atomic transfer',
                      desc: 'Approve the 100 AIQX transaction to mint your permanent Member ID.',
                    },
                  ].map((step) => (
                    <li key={step.n} className="flex items-start gap-4">
                      <span className="w-8 h-8 rounded-lg bg-[#11161E] border border-[#1E2533] font-mono text-xs font-bold text-[#F5A623] flex items-center justify-center shrink-0 mt-0.5">
                        {step.n}
                      </span>
                      <div className="space-y-1">
                        <div className="text-sm font-semibold text-white">{step.title}</div>
                        <div className="text-sm text-[#8B949E]">{step.desc}</div>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          )}

          {/* ── 3. GROWTH TIERS ── */}
          {activeId === 'tiers' && (
            <div className="space-y-9">
              <header className="space-y-3 pb-7 border-b border-[#1E2533]">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                  Growth Tiers
                </h1>
                <p className="text-[15px] text-[#8B949E] leading-relaxed">
                  Five independent community tiers with doubling entry values and proportional rewards.
                </p>
              </header>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">Progression Scale</h2>
                <div className="rounded-xl bg-[#11161E] border border-[#1E2533] p-6">
                  <div className="grid grid-cols-5 gap-3 sm:gap-5 items-end h-40">
                    {GROWTH_TIERS.map((t, i) => {
                      const heights = ['34%', '50%', '66%', '83%', '100%'];
                      return (
                        <div key={t.level} className="h-full flex flex-col justify-end gap-2">
                          <span className="text-center font-mono text-[11px] tabular-nums text-[#F5A623] font-semibold">
                            {t.entryFee.toLocaleString()}
                          </span>
                          <div
                            className="w-full rounded-lg bg-gradient-to-t from-[#F5A623]/15 to-[#F5A623]/40 border border-[#F5A623]/45"
                            style={{ height: heights[i] }}
                          />
                          <span className="text-center text-[11px] font-medium text-[#C9D1D9] truncate">
                            {t.name}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">Tier Schedule</h2>
                <div className="rounded-xl border border-[#1E2533] overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#11161E] border-b border-[#1E2533] text-[#8B949E] font-medium">
                        <th className="py-3 px-4">Tier</th>
                        <th className="py-3 px-4 text-right">Entry</th>
                        <th className="py-3 px-4 text-right">Direct 50%</th>
                        <th className="py-3 px-4 text-right">2nd 30%</th>
                        <th className="py-3 px-4 text-right">3rd 5%</th>
                        <th className="py-3 px-4 text-right">Pool 15%</th>
                        <th className="py-3 px-4 text-right">Cycle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2533] font-mono tabular-nums">
                      {GROWTH_TIERS.map((t) => (
                        <tr key={t.level} className="hover:bg-[#11161E]/70 transition-colors">
                          <td className="py-3 px-4 font-sans font-semibold text-white">{t.name}</td>
                          <td className="py-3 px-4 text-right text-[#F5A623] font-semibold">
                            {t.entryFee.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-emerald-400">
                            +{t.directReward.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-[#E6EDF3]">
                            +{t.secondCircleReward.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-[#C9D1D9]">
                            +{t.thirdCircleReward.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-[#8B949E]">
                            {t.tierPoolFee.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-[#8B949E] font-sans">
                            {t.cycleSize} members
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-[#6E7681]">
                  All values denominated in AIQX. Each cycle pays {GROWTH_TIERS[0].directMembersBeforeRenewal}–{GROWTH_TIERS[4].directMembersBeforeRenewal} direct rewards plus 1 automatic renewal.
                </p>
              </section>
            </div>
          )}

          {/* ── 4. REWARD SPLIT ── */}
          {activeId === 'rewards' && (
            <div className="space-y-9">
              <header className="space-y-3 pb-7 border-b border-[#1E2533]">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                  Reward Split
                </h1>
                <p className="text-[15px] text-[#8B949E] leading-relaxed">
                  Exact token allocation formulas for new member onboarding and cycle renewals.
                </p>
              </header>

              {/* Join Distribution */}
              <section className="space-y-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-lg font-semibold text-white tracking-tight">Join Distribution</h2>
                  <span className="font-mono text-sm font-bold text-[#F5A623]">100 AIQX base</span>
                </div>

                <div className="flex h-3 w-full rounded-full overflow-hidden gap-0.5">
                  <div className="bg-[#F5A623]" style={{ width: '50%' }} />
                  <div className="bg-[#10B981]" style={{ width: '30%' }} />
                  <div className="bg-[#60A5FA]" style={{ width: '5%' }} />
                  <div className="bg-[#2E384D]" style={{ width: '15%' }} />
                </div>

                <div className="rounded-xl border border-[#1E2533] overflow-hidden">
                  <table className="w-full text-left text-xs border-collapse">
                    <tbody className="divide-y divide-[#1E2533]">
                      <tr className="bg-[#11161E]/60">
                        <td className="py-3 px-4 font-medium text-white">Direct sponsor (Line 1)</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#F5A623] text-right">50%</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-white font-semibold text-right">50 AIQX</td>
                      </tr>
                      <tr>
                        <td className="py-3 px-4 font-medium text-white">Second circle (Line 2)</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-emerald-400 text-right">30%</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-white font-semibold text-right">30 AIQX</td>
                      </tr>
                      <tr className="bg-[#11161E]/60">
                        <td className="py-3 px-4 font-medium text-white">Third circle (Line 3)</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-blue-400 text-right">5%</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-white font-semibold text-right">5 AIQX</td>
                      </tr>
                      <tr>
                        <td className="py-3 px-4 font-medium text-white">Tier activation pool</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#8B949E] text-right">15%</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#C9D1D9] font-semibold text-right">15 AIQX</td>
                      </tr>
                      <tr className="bg-[#11161E]/60">
                        <td className="py-3 px-4 font-medium text-[#8B949E]">Protocol treasury</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#6E7681] text-right">0%</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-emerald-400 font-semibold text-right">0 AIQX</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Renewal Distribution */}
              <section className="space-y-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-lg font-semibold text-white tracking-tight">Renewal Distribution</h2>
                  <span className="font-mono text-sm font-bold text-[#F5A623]">100 AIQX base</span>
                </div>

                <div className="flex h-3 w-full rounded-full overflow-hidden gap-0.5">
                  <div className="bg-[#10B981]" style={{ width: '50%' }} />
                  <div className="bg-[#F5A623]" style={{ width: '40%' }} />
                  <div className="bg-[#2E384D]" style={{ width: '10%' }} />
                </div>

                <div className="rounded-xl border border-[#1E2533] overflow-hidden">
                  <table className="w-full text-left text-xs border-collapse">
                    <tbody className="divide-y divide-[#1E2533]">
                      <tr className="bg-[#11161E]/60">
                        <td className="py-3 px-4 font-medium text-white">Qualified upline (pass-up eligible)</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-emerald-400 text-right">50%</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-white font-semibold text-right">50 AIQX</td>
                      </tr>
                      <tr>
                        <td className="py-3 px-4 font-medium text-white">Top 3 community leaders (20 / 12 / 8)</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#F5A623] text-right">40%</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-white font-semibold text-right">40 AIQX</td>
                      </tr>
                      <tr className="bg-[#11161E]/60">
                        <td className="py-3 px-4 font-medium text-white">Protocol treasury</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#8B949E] text-right">10%</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#C9D1D9] font-semibold text-right">10 AIQX</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* ── 5. RENEWALS & PASS-UP ── */}
          {activeId === 'renewals' && (
            <div className="space-y-9">
              <header className="space-y-3 pb-7 border-b border-[#1E2533]">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                  Renewals &amp; Pass-Up
                </h1>
                <p className="text-[15px] text-[#8B949E] leading-relaxed">
                  Automatic cycle reopening, upward reward routing, and downline leader incentives.
                </p>
              </header>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">Auto Renewal</h2>
                <p className="text-sm text-[#C9D1D9] leading-7">
                  When a tier fills its final member position, a fresh cycle at the same tier opens immediately
                  without changing tiers or requiring manual reactivation.
                </p>
              </section>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">Upward Pass-Up</h2>
                <p className="text-sm text-[#8B949E] leading-7">
                  If a member activates a higher tier than their direct sponsor holds, the reward routes upward
                  to the nearest qualified upline who has that tier unlocked.
                </p>

                <div className="rounded-xl bg-[#11161E] border border-[#1E2533] p-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
                  <div className="px-4 py-2.5 rounded-lg bg-[#0B0E11] border border-[#1E2533] text-center w-full sm:w-auto">
                    <div className="text-[#8B949E] text-[11px]">Member</div>
                    <div className="font-semibold text-white mt-0.5">Unlocks Tier 3</div>
                  </div>
                  <ArrowDown className="w-4 h-4 text-[#6E7681] sm:-rotate-90 shrink-0" />
                  <div className="px-4 py-2.5 rounded-lg bg-[#0B0E11] border border-[#1E2533] text-center w-full sm:w-auto opacity-70">
                    <div className="text-[#8B949E] text-[11px]">Direct Sponsor</div>
                    <div className="font-medium text-[#C9D1D9] mt-0.5">Tier 3 Locked</div>
                  </div>
                  <ArrowDown className="w-4 h-4 text-[#F5A623] sm:-rotate-90 shrink-0" />
                  <div className="px-4 py-2.5 rounded-lg bg-[#F5A623]/10 border border-[#F5A623]/40 text-center w-full sm:w-auto">
                    <div className="text-[#F5A623] text-[11px]">Active Upline</div>
                    <div className="font-semibold text-white mt-0.5">Receives Reward</div>
                  </div>
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">Top 3 Leaders (40%)</h2>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { rank: 'Rank 1', share: '50%', amount: '20 AIQX' },
                    { rank: 'Rank 2', share: '30%', amount: '12 AIQX' },
                    { rank: 'Rank 3', share: '20%', amount: '8 AIQX' },
                  ].map((r) => (
                    <div key={r.rank} className="rounded-xl bg-[#11161E] border border-[#1E2533] p-4 text-center">
                      <div className="text-xs text-[#8B949E]">{r.rank}</div>
                      <div className="mt-1.5 text-xl font-mono font-bold tabular-nums text-[#F5A623]">
                        {r.amount}
                      </div>
                      <div className="text-[11px] font-mono text-[#6E7681] mt-0.5">{r.share} of pool</div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* ── 6. TREASURY POLICY ── */}
          {activeId === 'treasury' && (
            <div className="space-y-9">
              <header className="space-y-3 pb-7 border-b border-[#1E2533]">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                  Treasury Policy
                </h1>
                <p className="text-[15px] text-[#8B949E] leading-relaxed">
                  Strict separation between member commissions and protocol operational reserve.
                </p>
              </header>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">Allocation Rule</h2>
                <div className="rounded-xl border border-[#1E2533] divide-y divide-[#1E2533] text-sm">
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-[#C9D1D9]">Base join split allocation</span>
                    <span className="font-mono font-bold text-emerald-400">0 AIQX (0%)</span>
                  </div>
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-[#C9D1D9]">Cycle renewal allocation</span>
                    <span className="font-mono font-bold text-[#F5A623]">10%</span>
                  </div>
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-[#C9D1D9]">Admin custody of payouts</span>
                    <span className="font-mono font-bold text-white">None</span>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ── 7. TOKEN & POOL ── */}
          {activeId === 'token' && (
            <div className="space-y-9">
              <header className="space-y-3 pb-7 border-b border-[#1E2533]">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                  Token &amp; Pool
                </h1>
                <p className="text-[15px] text-[#8B949E] leading-relaxed">
                  Canonical SPL token specifications and verified Raydium liquidity pool on Solana.
                </p>
              </header>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">SPL Specifications</h2>
                <div className="rounded-xl border border-[#1E2533] divide-y divide-[#1E2533] text-sm">
                  {[
                    { k: 'Standard', v: 'SPL Token (Solana)' },
                    { k: 'Decimals', v: '6' },
                    { k: 'Primary Pair', v: 'AIQX / SOL (Raydium)' },
                    { k: 'Mint Authority', v: 'Revoked', accent: 'text-emerald-400' },
                    { k: 'Freeze Authority', v: 'Revoked', accent: 'text-emerald-400' },
                  ].map((row) => (
                    <div key={row.k} className="px-5 py-3 flex items-center justify-between">
                      <span className="text-[#8B949E]">{row.k}</span>
                      <span className={`font-mono font-semibold ${row.accent || 'text-white'}`}>
                        {row.v}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="text-lg font-semibold text-white tracking-tight">Contract Addresses</h2>
                <AddressBlock
                  label="AIQX Token Mint"
                  address={OFFICIAL_AIQX_MINT}
                  explorerUrl={getExplorerUrl(OFFICIAL_AIQX_MINT, 'address', 'mainnet-beta')}
                />
                <AddressBlock
                  label="Raydium Liquidity Pool (AIQX / SOL)"
                  address={VERIFIED_POOL_ADDRESS}
                  explorerUrl={getExplorerUrl(VERIFIED_POOL_ADDRESS, 'address', 'mainnet-beta')}
                />
              </section>
            </div>
          )}

          {/* ── 8. TERMS OF SERVICE ── */}
          {activeId === 'terms' && (
            <div className="space-y-9">
              <header className="space-y-3 pb-7 border-b border-[#1E2533]">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                  Terms of Service
                </h1>
                <p className="text-[15px] text-[#8B949E] leading-relaxed max-w-2xl">
                  Risk disclosure, non-guaranteed value notice, and participation terms for the
                  AIQX decentralized network.
                </p>
              </header>

              <div className="rounded-xl bg-[#F5A623]/[0.06] border border-[#F5A623]/30 px-5 py-4 text-sm text-[#E6EDF3] leading-7">
                By connecting a wallet, buying, selling, holding, trading, joining, building,
                earning, or otherwise interacting with AIQX tokens or this platform, you confirm
                that you have read, understood, and voluntarily accepted these terms and all risks
                involved in digital assets.
              </div>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">1. Network Purpose</h2>
                <p className="text-sm text-[#C9D1D9] leading-7">
                  The sole purpose of this platform is to coordinate a decentralized community
                  network so participants can build teams and grow together. AIQX is a completely
                  decentralized, non-profit peer-to-peer system—not a company, investment fund,
                  financial institution, or managed business model.
                </p>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">
                  2. Asset Volatility &amp; Market Valuation
                </h2>
                <p className="text-sm text-[#C9D1D9] leading-7">
                  AIQX is a highly volatile digital asset. Like all cryptocurrencies and altcoins,
                  its market price can fluctuate sharply in either direction—including dropping to
                  zero. All token value depends strictly on ecosystem growth, open-market demand,
                  token valuation, community marketing, and overall price performance. No future
                  value, price floor, or liquidity is guaranteed.
                </p>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">
                  3. Not a Pyramid Scheme or Get-Rich-Quick Plan
                </h2>
                <p className="text-sm text-[#C9D1D9] leading-7">
                  This platform is <strong className="text-white">not</strong> a pyramid scheme,
                  Ponzi scheme, &ldquo;get rich quick&rdquo; program, overnight success plan, or
                  promised-income business model. It offers no passive interest, fixed yield, or
                  guaranteed financial return of any kind.
                </p>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">
                  4. No Guaranteed Returns or Share Value
                </h2>
                <p className="text-sm text-[#C9D1D9] leading-7">
                  Any AIQX tokens earned through network activity, purchased on the open market,
                  held in your wallet, or representing any share of the AIQX token supply carry
                  zero guarantee of future worth or purchasing power. Participation involves real
                  financial risk, including the possible loss of all value committed.
                </p>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">
                  5. Limitation of Liability
                </h2>
                <div className="rounded-xl border border-[#1E2533] divide-y divide-[#1E2533] text-sm">
                  {[
                    {
                      k: 'Zero Liability',
                      v: 'No owner, developer, contributor, leader, marketer, member, upline, or downline is responsible for any financial loss, price drop, or missed outcome.',
                    },
                    {
                      k: 'No Custody',
                      v: 'All interactions settle directly peer-to-peer between wallets. Nobody holds, insures, or guarantees your tokens.',
                    },
                    {
                      k: 'No Advice',
                      v: 'Nothing on this platform constitutes financial, investment, legal, or tax advice.',
                    },
                  ].map((row) => (
                    <div key={row.k} className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-1 sm:gap-4">
                      <span className="font-medium text-white">{row.k}</span>
                      <span className="text-[#8B949E] leading-relaxed">{row.v}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-white tracking-tight">
                  6. Your Choice, Your Risk
                </h2>
                <p className="text-sm text-[#C9D1D9] leading-7">
                  Whether you choose to buy, sell, hold, trade, join, build a team, earn, or take
                  any other action with AIQX tokens is strictly your independent decision. The
                  profit is yours, and the loss is yours. Nobody else carries any risk on your
                  behalf—participate only with what you fully understand and can afford to lose.
                </p>
              </section>
            </div>
          )}

          </div>

          {/* Previous / Next Pagination */}
          <nav
            aria-label="Documentation pagination"
            className="pt-8 border-t border-[#1E2533] grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            {prevDoc ? (
              <button
                type="button"
                onClick={() => selectDoc(prevDoc.id)}
                className="p-4 min-h-[76px] rounded-xl bg-[#11161E] hover:bg-[#171D27] border border-[#1E2533] text-left transition-colors cursor-pointer group"
              >
                <div className="text-[11px] text-[#6E7681] inline-flex items-center gap-1">
                  <ArrowLeft className="w-3 h-3" />
                  <span>Previous</span>
                </div>
                <div className="text-sm font-semibold text-white group-hover:text-[#F5A623] mt-1 transition-colors truncate">
                  {prevDoc.title}
                </div>
              </button>
            ) : (
              <div className="hidden sm:block" />
            )}

            {nextDoc && (
              <button
                type="button"
                onClick={() => selectDoc(nextDoc.id)}
                className="p-4 min-h-[76px] rounded-xl bg-[#11161E] hover:bg-[#171D27] border border-[#1E2533] text-right transition-colors cursor-pointer group"
              >
                <div className="text-[11px] text-[#6E7681] inline-flex items-center justify-end gap-1">
                  <span>Next</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
                <div className="text-sm font-semibold text-white group-hover:text-[#F5A623] mt-1 transition-colors truncate">
                  {nextDoc.title}
                </div>
              </button>
            )}
          </nav>
        </article>

        {/* Column 3: Sticky Right "On this page" TOC */}
        <aside className="hidden xl:block sticky top-24 space-y-6 text-xs">
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6E7681]">
              On this page
            </div>
            <ul className="space-y-2 border-l border-[#1E2533] pl-3.5">
              {currentDoc.toc.map((heading, idx) => (
                <li
                  key={heading}
                  className={idx === 0 ? 'text-[#F5A623] font-medium' : 'text-[#8B949E]'}
                >
                  {heading}
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-5 border-t border-[#1E2533] space-y-2">
            <div className="text-[11px] text-[#6E7681]">Token Mint</div>
            <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#C9D1D9]">
              <span>{formatAddress(OFFICIAL_AIQX_MINT, 4)}</span>
              <CopyButton value={OFFICIAL_AIQX_MINT} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
