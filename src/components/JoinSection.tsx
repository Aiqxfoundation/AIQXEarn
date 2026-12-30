import React, { FC, useState, useEffect, useRef } from 'react';
import { useWallet, useConnection } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { PublicKey } from '@solana/web3.js';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  ArrowRight,
  Wallet,
} from 'lucide-react';
import {
  AppConfig,
  formatAddress,
  getExplorerUrl,
  prepareAtomicJoiningTransaction,
  confirmTransactionHttp,
  OFFICIAL_TREASURY_WALLET,
} from '../lib/solana';
import { sendAndWatch } from '../lib/send';
import { ReferralDistribution, isValidSolanaAddress } from '../lib/referral-engine';
import { useToast, formatFriendlyError } from './AppToastProvider';

interface JoinSectionProps {
  config: AppConfig;
  initialReferral?: string;
  aiqxBalance: number;
  solBalance: number;
  isRegistered?: boolean;
  onJoinSuccess: () => void;
  onRefreshBalances: () => void;
  onGoToDex?: () => void;
  onGoToDashboard?: () => void;
}

const getShortSponsorError = (raw?: string): string => {
  const msg = (raw || '').toLowerCase();
  if (msg.includes('self')) return 'Cannot use own wallet';
  if (msg.includes('invalid')) return 'Invalid ID or wallet';
  if (msg.includes('network') || msg.includes('reach')) return 'Unable to verify';
  return 'Sponsor not found';
};

export const JoinSection: FC<JoinSectionProps> = ({
  config,
  initialReferral = '',
  aiqxBalance,
  solBalance,
  isRegistered = false,
  onJoinSuccess,
  onRefreshBalances,
  onGoToDex,
  onGoToDashboard,
}) => {
  const { publicKey, sendTransaction } = useWallet();
  const { setVisible: setWalletModalVisible } = useWalletModal();
  const { connection } = useConnection();
  const { showError, showSuccess } = useToast();

  const [referralInput, setReferralInput] = useState<string>(initialReferral || '1');
  const [resolvedSponsorUser, setResolvedSponsorUser] = useState<any | null>(null);
  const [distribution, setDistribution] = useState<ReferralDistribution | null>(null);
  const [isResolving, setIsResolving] = useState<boolean>(false);
  const [sponsorError, setSponsorError] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [statusStep, setStatusStep] = useState<string>('');
  const [successTx, setSuccessTx] = useState<string | null>(null);
  const [registeredMemberId, setRegisteredMemberId] = useState<number | null>(null);
  const isSubmittingRef = useRef<boolean>(false);

  useEffect(() => {
    if (initialReferral) setReferralInput(initialReferral);
  }, [initialReferral]);

  useEffect(() => {
    const trimmed = referralInput.trim();
    const isIdOrAddress = /^\d+$/.test(trimmed) || isValidSolanaAddress(trimmed);

    setTxError(null);

    if (!trimmed) {
      setResolvedSponsorUser(null);
      setDistribution(null);
      setSponsorError(null);
      setIsResolving(false);
      return;
    }

    if (!isIdOrAddress) {
      setResolvedSponsorUser(null);
      setDistribution(null);
      setSponsorError('Invalid ID or wallet');
      setIsResolving(false);
      return;
    }

    if (publicKey && trimmed === publicKey.toBase58()) {
      setSponsorError('Cannot use own wallet');
      setResolvedSponsorUser(null);
      setDistribution(null);
      setIsResolving(false);
      return;
    }

    let isMounted = true;
    setIsResolving(true);
    setSponsorError(null);

    const resolveHierarchy = async () => {
      try {
        const queryParams = new URLSearchParams({
          referral: trimmed,
          ...(publicKey ? { joining: publicKey.toBase58() } : {}),
        });
        const res = await fetch(`/api/referral/resolve?${queryParams}`);
        const data = await res.json().catch(() => null);
        if (!isMounted) return;

        if (!res.ok || !data?.success) {
          setSponsorError(getShortSponsorError(data?.error));
          setResolvedSponsorUser(null);
          setDistribution(null);
        } else {
          setSponsorError(null);
          setResolvedSponsorUser(data.referralUser);
          setDistribution(data.distribution);
        }
      } catch {
        if (!isMounted) return;
        setSponsorError('Unable to verify');
        setResolvedSponsorUser(null);
        setDistribution(null);
      } finally {
        if (isMounted) setIsResolving(false);
      }
    };

    const timer = setTimeout(resolveHierarchy, 280);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [referralInput, publicKey]);

  const handleJoinNetwork = async () => {
    if (isSubmittingRef.current) return;
    if (!publicKey || !distribution) return;

    if (aiqxBalance < 100) {
      setTxError('Need 100 AIQX');
      showError('Need 100 AIQX to activate Starter tier.', { title: 'Insufficient AIQX' });
      return;
    }
    if (solBalance < 0.005) {
      setTxError('Need ~0.005 SOL');
      showError('Need ~0.005 SOL for network fees.', { title: 'Insufficient SOL' });
      return;
    }

    isSubmittingRef.current = true;
    try {
      setIsSubmitting(true);
      setTxError(null);
      setStatusStep('Preparing...');

      const tokenMintPubkey = new PublicKey(config.tokenMint);
      const prepared = await prepareAtomicJoiningTransaction({
        connection,
        joiningWallet: publicKey,
        tokenMint: tokenMintPubkey,
        distribution,
        treasuryWallet: OFFICIAL_TREASURY_WALLET,
        decimals: config.decimals,
      });

      setStatusStep('Confirm in wallet...');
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

      setStatusStep('Finalizing...');
      await confirmTransactionHttp({
        connection,
        signature,
        lastValidBlockHeight: prepared.lastValidBlockHeight,
      });

      setStatusStep('Registering...');
      const verifyRes = await fetch('/api/join/verify-and-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signature,
          joiningWallet: publicKey.toBase58(),
          referralWallet: referralInput.trim(),
        }),
      });

      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.success) {
        throw new Error(verifyData.error || 'Registration failed');
      }

      setSuccessTx(signature);
      if (verifyData.user?.id) setRegisteredMemberId(verifyData.user.id);
      setStatusStep('Joined');
      showSuccess(
        verifyData.user?.id
          ? `Welcome! Your Member ID is #${verifyData.user.id}.`
          : 'Welcome to the AIQX Network.',
        { title: 'Registration Complete' }
      );
      onRefreshBalances();

      setTimeout(() => onJoinSuccess(), 1400);
    } catch (err: any) {
      setStatusStep('');
      const friendly = formatFriendlyError(err, 'Transaction cancelled or failed.');
      setTxError(friendly.message);
      showError(err, { fallback: 'Transaction cancelled or failed.' });
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Token Entry Focal Block (AIQX Logo + Crisp Amount) */}
      <div className="rounded-2xl bg-[#0B0E11] px-5 py-4 flex items-center justify-between gap-4 border border-white/[0.06]">
        <div className="flex items-center gap-3.5 min-w-0">
          {!logoFailed ? (
            <img
              src="/aiqx-logo.png"
              alt="AIQX"
              onError={() => setLogoFailed(true)}
              className="w-11 h-11 object-contain shrink-0"
            />
          ) : (
            <span className="w-11 h-11 flex items-center justify-center text-lg font-bold text-[#F5A623] shrink-0">
              A
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5 leading-none">
              <span className="text-2xl font-mono font-bold tabular-nums text-white">100</span>
              <span className="text-sm font-bold tracking-wide text-[#F5A623]">AIQX</span>
            </div>
            <div className="mt-1.5 text-xs text-[#8B949E] leading-none">Starter Tier</div>
          </div>
        </div>

        <span className="text-[11px] font-medium text-[#7D8590] whitespace-nowrap shrink-0">
          One-time entry
        </span>
      </div>

      {/* Already Registered Notice */}
      {isRegistered && (
        <div className="px-4 py-3 rounded-xl bg-emerald-500/[0.08] border border-emerald-500/25 flex items-center justify-between gap-3 text-xs">
          <span className="inline-flex items-center gap-2 text-emerald-400 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Already active</span>
          </span>
          {onGoToDashboard && (
            <button
              type="button"
              onClick={onGoToDashboard}
              className="px-3 py-1 rounded-lg bg-[#171D27] hover:bg-[#222B3B] text-white font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Dashboard →
            </button>
          )}
        </div>
      )}

      {/* 2. Sponsor Input + Short Crisp Status */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="join-sponsor-input" className="font-semibold text-white">
            Sponsor ID
          </label>
          <button
            type="button"
            onClick={() => setReferralInput('1')}
            className="text-[11px] font-mono font-semibold text-[#F5A623] hover:text-amber-300 transition-colors cursor-pointer"
          >
            Use ID 1
          </button>
        </div>

        <div className="relative">
          <input
            id="join-sponsor-input"
            type="text"
            value={referralInput}
            onChange={(e) => setReferralInput(e.target.value.trim())}
            placeholder="ID or wallet address"
            autoComplete="off"
            spellCheck={false}
            className={`w-full h-12 pl-4 pr-11 bg-[#0B0E11] border rounded-xl text-sm font-mono text-white placeholder-[#5C6678] focus:outline-none transition-colors ${
              sponsorError
                ? 'border-rose-500/50 focus:border-rose-400'
                : resolvedSponsorUser
                ? 'border-emerald-500/35 focus:border-[#F5A623]/70'
                : 'border-white/[0.08] focus:border-[#F5A623]/70'
            }`}
          />
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
            {isResolving ? (
              <Loader2 className="w-4 h-4 text-[#F5A623] animate-spin" />
            ) : sponsorError ? (
              <AlertCircle className="w-4 h-4 text-rose-400" />
            ) : resolvedSponsorUser ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : null}
          </div>
        </div>

        {/* Fixed single-line status (never shifts height) */}
        <div className="h-4 flex items-center justify-between text-[11px] px-0.5">
          {sponsorError ? (
            <span className="font-medium text-rose-400">{sponsorError}</span>
          ) : resolvedSponsorUser ? (
            <>
              <span className="font-mono text-[#8B949E]">
                ID <span className="text-white font-semibold">{resolvedSponsorUser.id || 1}</span>
              </span>
              {resolvedSponsorUser.wallet && (
                <span className="font-mono text-[#6E7681]">
                  {formatAddress(resolvedSponsorUser.wallet, 4)}
                </span>
              )}
            </>
          ) : (
            <span className="text-[#6E7681]">Enter sponsor ID</span>
          )}
        </div>
      </div>

      {/* 3. Instant Payout Split (Clean bar + unboxed tabular legend) */}
      <div className="space-y-3 pt-1">
        <div className="flex h-1.5 w-full rounded-full overflow-hidden gap-0.5 bg-[#171D27]">
          {distribution ? (
            <>
              <div className="bg-[#F5A623]" style={{ width: '50%' }} />
              <div className="bg-[#10B981]" style={{ width: '30%' }} />
              <div className="bg-[#60A5FA]" style={{ width: '5%' }} />
              <div className="bg-[#4E5A6E]" style={{ width: '15%' }} />
            </>
          ) : null}
        </div>

        <div className="grid grid-cols-4 gap-2 text-center">
          <div>
            <div className="font-mono text-xs font-semibold tabular-nums text-[#F5A623]">50%</div>
            <div className="text-[11px] text-[#7D8590] mt-0.5">Direct</div>
          </div>
          <div>
            <div className="font-mono text-xs font-semibold tabular-nums text-emerald-400">30%</div>
            <div className="text-[11px] text-[#7D8590] mt-0.5">2nd</div>
          </div>
          <div>
            <div className="font-mono text-xs font-semibold tabular-nums text-blue-400">5%</div>
            <div className="text-[11px] text-[#7D8590] mt-0.5">3rd</div>
          </div>
          <div>
            <div className="font-mono text-xs font-semibold tabular-nums text-[#C9D1D9]">15%</div>
            <div className="text-[11px] text-[#7D8590] mt-0.5">Pool</div>
          </div>
        </div>
      </div>

      {/* 4. Connected Wallet Balance Line (shown only when connected) */}
      {publicKey && (
        <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between gap-3 text-xs font-mono">
          <span className="text-[#8B949E] truncate">{formatAddress(publicKey.toBase58(), 4)}</span>
          <div className="flex items-center gap-3 tabular-nums shrink-0">
            <span className={aiqxBalance >= 100 ? 'text-emerald-400 font-semibold' : 'text-white'}>
              {aiqxBalance.toFixed(1)} AIQX
            </span>
            <span className="text-[#6E7681]">{solBalance.toFixed(3)} SOL</span>
            {aiqxBalance < 100 && onGoToDex && (
              <button
                type="button"
                onClick={onGoToDex}
                className="font-sans font-semibold text-[#F5A623] hover:text-amber-300 transition-colors cursor-pointer"
              >
                Swap
              </button>
            )}
          </div>
        </div>
      )}

      {/* Transaction Feedback */}
      {(txError || successTx || statusStep) && (
        <div className="flex flex-col justify-center">
          {txError ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{txError}</span>
            </div>
          ) : successTx ? (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs flex items-center justify-between">
              <span className="font-mono font-bold text-emerald-400">
                {registeredMemberId ? `Member ID ${registeredMemberId}` : 'Joined'}
              </span>
              <a
                href={getExplorerUrl(successTx, 'tx', config.network)}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-400 hover:underline inline-flex items-center gap-1 font-mono"
              >
                <span>Tx</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          ) : statusStep ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#0B0E11] border border-white/[0.08] text-xs text-white flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 text-[#F5A623] animate-spin shrink-0" />
              <span className="truncate">{statusStep}</span>
            </div>
          ) : null}
        </div>
      )}

      {/* 5. Commanding Single Primary Action */}
      {!publicKey ? (
        <button
          type="button"
          onClick={() => setWalletModalVisible(true)}
          className="w-full h-12 rounded-xl bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] font-bold text-sm shadow-[0_10px_28px_rgba(245,166,35,0.28)] inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/70"
        >
          <Wallet className="w-4 h-4 shrink-0" strokeWidth={2.25} />
          <span>Connect Wallet</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleJoinNetwork}
          disabled={!distribution || isSubmitting || Boolean(sponsorError)}
          className="w-full h-12 rounded-xl bg-[#F5A623] hover:bg-[#E59917] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0E11] font-bold text-sm shadow-[0_10px_28px_rgba(245,166,35,0.24)] inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/70"
        >
          {isSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <>
              <span>Join Network</span>
              <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={2.25} />
            </>
          )}
        </button>
      )}
    </div>
  );
};
