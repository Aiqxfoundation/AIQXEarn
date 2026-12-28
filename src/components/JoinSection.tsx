import React, { FC, useState, useEffect, useRef } from 'react';
import { useWallet, useConnection } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import {
  CheckCircle,
  AlertCircle,
  Loader2,
  ExternalLink,
  ArrowRight,
} from 'lucide-react';
import {
  AppConfig,
  formatAddress,
  getExplorerUrl,
  prepareAtomicJoiningTransaction,
  confirmTransactionHttp,
  OFFICIAL_TREASURY_WALLET,
} from '../lib/solana';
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
  const { connection } = useConnection();
  const { showError, showSuccess } = useToast();

  const [referralInput, setReferralInput] = useState<string>(initialReferral || '1');
  const [resolvedSponsorUser, setResolvedSponsorUser] = useState<any | null>(null);
  const [distribution, setDistribution] = useState<ReferralDistribution | null>(null);
  const [isResolving, setIsResolving] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);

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

    if (!trimmed || !isIdOrAddress) {
      setResolvedSponsorUser(null);
      setDistribution(null);
      setValidationError(trimmed.length > 0 ? 'Invalid sponsor ID or wallet' : null);
      return;
    }

    if (publicKey && trimmed === publicKey.toBase58()) {
      setValidationError('Cannot self-refer');
      setResolvedSponsorUser(null);
      setDistribution(null);
      return;
    }

    let isMounted = true;
    setIsResolving(true);
    setValidationError(null);

    const resolveHierarchy = async () => {
      try {
        const queryParams = new URLSearchParams({
          referral: trimmed,
          ...(publicKey ? { joining: publicKey.toBase58() } : {}),
        });
        const res = await fetch(`/api/referral/resolve?${queryParams}`);
        const data = await res.json();
        if (!isMounted) return;

        if (!res.ok || !data.success) {
          setValidationError(data.error || 'Sponsor not found');
          setResolvedSponsorUser(null);
          setDistribution(null);
        } else {
          setValidationError(null);
          setResolvedSponsorUser(data.referralUser);
          setDistribution(data.distribution);
        }
      } catch {
        if (!isMounted) return;
        setValidationError('Network error');
      } finally {
        if (isMounted) setIsResolving(false);
      }
    };

    const timer = setTimeout(resolveHierarchy, 300);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [referralInput, publicKey]);

  const handleJoinNetwork = async () => {
    if (isSubmittingRef.current) return;
    if (!publicKey || !distribution) return;

    if (aiqxBalance < 100) {
      setValidationError('Need 100 AIQX');
      showError('Need 100 AIQX to activate Starter tier.', { title: 'Insufficient AIQX' });
      return;
    }
    if (solBalance < 0.005) {
      setValidationError('Need ~0.005 SOL');
      showError('Need ~0.005 SOL for network fees.', { title: 'Insufficient SOL' });
      return;
    }

    isSubmittingRef.current = true;
    try {
      setIsSubmitting(true);
      setValidationError(null);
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
      const signature = await sendTransaction(prepared.transaction, connection, {
        skipPreflight: false,
        preflightCommitment: 'confirmed',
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
      setValidationError(friendly.message);
      showError(err, { fallback: 'Transaction cancelled or failed.' });
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Fee Banner */}
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium text-[#8B949E]">Starter Tier</span>
        <span className="text-3xl font-mono font-bold tabular-nums text-[#F5A623]">
          100 <span className="text-sm font-sans font-semibold">AIQX</span>
        </span>
      </div>

      {/* Already Registered */}
      {isRegistered && (
        <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-2 text-emerald-400 font-medium">
            <CheckCircle className="w-4 h-4" />
            <span>Active member</span>
          </span>
          {onGoToDashboard && (
            <button
              type="button"
              onClick={onGoToDashboard}
              className="text-white font-semibold hover:underline cursor-pointer"
            >
              Home →
            </button>
          )}
        </div>
      )}

      {/* Wallet Balances */}
      <div className="px-4 py-3 rounded-xl bg-[#0B0E11] border border-[#1E2533] flex items-center justify-between text-xs font-mono">
        <span className="text-[#8B949E] truncate">
          {publicKey ? formatAddress(publicKey.toBase58(), 5) : 'No wallet'}
        </span>
        <div className="flex items-center gap-4 tabular-nums shrink-0">
          <span className={aiqxBalance >= 100 ? 'text-emerald-400 font-semibold' : 'text-white'}>
            {aiqxBalance.toFixed(1)} AIQX
          </span>
          <span className="text-[#8B949E]">{solBalance.toFixed(3)} SOL</span>
          {aiqxBalance < 100 && onGoToDex && (
            <button
              type="button"
              onClick={onGoToDex}
              className="text-[#F5A623] font-sans font-semibold hover:underline cursor-pointer"
            >
              Buy
            </button>
          )}
        </div>
      </div>

      {/* Sponsor Input */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <label className="font-medium text-white">Sponsor</label>
          <button
            type="button"
            onClick={() => setReferralInput('1')}
            className="font-mono text-[#F5A623] hover:underline cursor-pointer"
          >
            ID 1
          </button>
        </div>
        <div className="relative">
          <input
            type="text"
            value={referralInput}
            onChange={(e) => setReferralInput(e.target.value.trim())}
            placeholder="ID or wallet"
            className="w-full px-4 py-3 bg-[#0B0E11] border border-[#1E2533] rounded-xl text-sm font-mono text-white placeholder-[#4E5766] focus:outline-none focus:border-[#F5A623] transition-colors"
          />
          {isResolving && (
            <Loader2 className="w-4 h-4 text-[#F5A623] animate-spin absolute right-3.5 top-3.5" />
          )}
        </div>
        <div className="h-[18px] flex items-center justify-between text-[11px] font-mono text-[#8B949E] px-1">
          {resolvedSponsorUser ? (
            <>
              <span>
                ID <span className="text-[#F5A623] font-semibold">{resolvedSponsorUser.id || 1}</span>
              </span>
              {resolvedSponsorUser.wallet && (
                <span>{formatAddress(resolvedSponsorUser.wallet, 4)}</span>
              )}
            </>
          ) : null}
        </div>
      </div>

      {/* Visual Split Preview */}
      <div className="h-[104px] p-4 rounded-xl bg-[#0B0E11] border border-[#1E2533] flex flex-col justify-center overflow-hidden">
        {distribution ? (
          <div className="space-y-3.5">
            <div className="flex h-2.5 w-full rounded-full overflow-hidden gap-0.5">
              <div className="bg-[#F5A623]" style={{ width: '50%' }} />
              <div className="bg-[#10B981]" style={{ width: '30%' }} />
              <div className="bg-[#60A5FA]" style={{ width: '5%' }} />
              <div className="bg-[#2E384D]" style={{ width: '15%' }} />
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#F5A623]">50%</span>
                <span className="text-white">50 AIQX</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-400">30%</span>
                <span className="text-white">30 AIQX</span>
              </div>
              <div className="flex justify-between">
                <span className="text-blue-400">5%</span>
                <span className="text-white">5 AIQX</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8B949E]">15%</span>
                <span className="text-[#C9D1D9]">15 AIQX</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center text-xs text-[#4E5766]">Enter a valid sponsor to preview split</div>
        )}
      </div>

      <div className="min-h-[40px] flex flex-col justify-center">
        {validationError ? (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{validationError}</span>
          </div>
        ) : successTx ? (
          <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs flex items-center justify-between">
            <span className="font-mono font-bold text-emerald-400">
              {registeredMemberId ? `ID ${registeredMemberId}` : 'Confirmed'}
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
          <div className="px-3.5 py-2.5 rounded-xl bg-[#0B0E11] border border-[#1E2533] text-xs text-white flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 text-[#F5A623] animate-spin shrink-0" />
            <span className="truncate">{statusStep}</span>
          </div>
        ) : null}
      </div>

      <button
        type="button"
        onClick={handleJoinNetwork}
        disabled={!publicKey || !distribution || isSubmitting || Boolean(validationError)}
        className="w-full h-12 rounded-xl bg-[#F5A623] hover:bg-[#e59917] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0E11] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
      >
        {isSubmitting ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : !publicKey ? (
          <span>Connect Wallet</span>
        ) : (
          <>
            <span>Join · 100 AIQX</span>
            <ArrowRight className="w-4 h-4" />
          </>
        )}
      </button>
    </div>
  );
};
