import React, { FC } from 'react';

const TERMS_SECTIONS = [
  {
    number: '01',
    title: 'Network Purpose',
    body: 'The sole purpose of this platform is to coordinate a decentralized community network so participants can build teams and grow together. AIQX is a completely decentralized, non-profit peer-to-peer system—not a company, investment fund, financial institution, or managed business model.',
  },
  {
    number: '02',
    title: 'Asset Volatility & Market Valuation',
    body: 'AIQX is a highly volatile digital asset. Like all cryptocurrencies and altcoins, its market price can fluctuate sharply in either direction—including dropping to zero. All token value depends strictly on ecosystem growth, open-market demand, token valuation, community marketing, and overall price performance. No future value, price floor, or liquidity is guaranteed.',
  },
  {
    number: '03',
    title: 'Not a Pyramid Scheme or Get-Rich-Quick Plan',
    body: 'This platform is not a pyramid scheme, Ponzi scheme, "get rich quick" program, overnight success plan, or promised-income business model. It offers no passive interest, fixed yield, or guaranteed financial return of any kind.',
  },
  {
    number: '04',
    title: 'No Guaranteed Returns or Share Value',
    body: 'Any AIQX tokens earned through network activity, purchased on the open market, held in your wallet, or representing any share of the AIQX token supply carry zero guarantee of future worth or purchasing power. Participation involves real financial risk, including the possible loss of all value committed.',
  },
];

const LIABILITY_ROWS = [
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
];

export const TermsPage: FC = () => {
  return (
    <div className="max-w-3xl mx-auto py-4 sm:py-8 space-y-6 sm:space-y-8">
      {/* Clean Standalone Header (No Back button, independent from Guide) */}
      <header className="space-y-3 pb-6 border-b border-white/[0.06]">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
          Terms of Service
        </h1>
        <p className="text-sm sm:text-[15px] text-[#8B949E] leading-relaxed max-w-2xl">
          Risk disclosure, non-guaranteed value notice, and participation terms for the AIQX
          decentralized network.
        </p>
      </header>

      {/* Primary Acceptance Notice */}
      <div className="rounded-2xl bg-[#F5A623]/[0.06] border border-[#F5A623]/30 px-5 sm:px-6 py-4 sm:py-5 text-sm text-[#E6EDF3] leading-7">
        By connecting a wallet, buying, selling, holding, trading, joining, building, earning, or
        otherwise interacting with AIQX tokens or this platform, you confirm that you have read,
        understood, and voluntarily accepted these terms and all risks involved in digital assets.
      </div>

      {/* Sections 1–4 */}
      <div className="space-y-4">
        {TERMS_SECTIONS.map((section) => (
          <section
            key={section.number}
            className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5 sm:p-7 space-y-2.5"
          >
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-semibold tabular-nums text-[#F5A623] shrink-0">
                {section.number}
              </span>
              <h2 className="text-base sm:text-lg font-semibold text-white tracking-tight">
                {section.title}
              </h2>
            </div>
            <p className="text-sm text-[#C9D1D9] leading-7 sm:pl-7">
              {section.number === '03' ? (
                <>
                  This platform is <strong className="text-white">not</strong> a pyramid scheme,
                  Ponzi scheme, &ldquo;get rich quick&rdquo; program, overnight success plan, or
                  promised-income business model. It offers no passive interest, fixed yield, or
                  guaranteed financial return of any kind.
                </>
              ) : (
                section.body
              )}
            </p>
          </section>
        ))}

        {/* Section 5: Limitation of Liability */}
        <section className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5 sm:p-7 space-y-4">
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-xs font-semibold tabular-nums text-[#F5A623] shrink-0">
              05
            </span>
            <h2 className="text-base sm:text-lg font-semibold text-white tracking-tight">
              Limitation of Liability
            </h2>
          </div>

          <div className="sm:pl-7 divide-y divide-white/[0.06] text-sm">
            {LIABILITY_ROWS.map((row) => (
              <div
                key={row.k}
                className="py-3.5 first:pt-0 last:pb-0 grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-1 sm:gap-4"
              >
                <span className="font-semibold text-white">{row.k}</span>
                <span className="text-[#8B949E] leading-relaxed">{row.v}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Section 6: Your Choice, Your Risk */}
        <section className="rounded-2xl bg-[#11161E] border border-white/[0.06] p-5 sm:p-7 space-y-2.5">
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-xs font-semibold tabular-nums text-[#F5A623] shrink-0">
              06
            </span>
            <h2 className="text-base sm:text-lg font-semibold text-white tracking-tight">
              Your Choice, Your Risk
            </h2>
          </div>
          <p className="text-sm text-[#C9D1D9] leading-7 sm:pl-7">
            Whether you choose to buy, sell, hold, trade, join, build a team, earn, or take any
            other action with AIQX tokens is strictly your independent decision. The profit is
            yours, and the loss is yours. Nobody else carries any risk on your behalf—participate
            only with what you fully understand and can afford to lose.
          </p>
        </section>
      </div>
    </div>
  );
};
