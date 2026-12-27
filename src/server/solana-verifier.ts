import { Connection, PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import {
  ReferralDistribution,
  LevelUpgradeDistribution,
  SlotRecycleDistribution,
} from '../lib/referral-engine';

export interface VerificationResult {
  success: boolean;
  error?: string;
  txDetails?: {
    slot: number;
    blockTime: number | null | undefined;
    fee: number;
  };
}

const DEFAULT_DECIMALS = 6;

function isValidTxSignature(sig: string): boolean {
  if (!sig || typeof sig !== 'string') return false;
  try {
    const decoded = bs58.decode(sig);
    return decoded.length === 64;
  } catch {
    return false;
  }
}

function isValidPubkey(addr: string): boolean {
  if (!addr || typeof addr !== 'string') return false;
  try {
    new PublicKey(addr);
    return true;
  } catch {
    return false;
  }
}

function toAtomicUnits(amount: number, decimals = DEFAULT_DECIMALS): bigint {
  return BigInt(Math.round(amount * 10 ** decimals));
}

function aggregateExpectedAmounts(
  legs: Array<{ wallet: string; amount: number }>,
  decimals = DEFAULT_DECIMALS
): Map<string, bigint> {
  const totals = new Map<string, bigint>();
  for (const leg of legs) {
    if (!leg.wallet || leg.amount <= 0) continue;
    const raw = toAtomicUnits(leg.amount, decimals);
    totals.set(leg.wallet, (totals.get(leg.wallet) ?? 0n) + raw);
  }
  return totals;
}

export class SolanaVerifier {
  private connection: Connection;
  private tokenMint: string;
  private systemWallet: string;

  constructor(rpcUrl: string, tokenMint: string, systemWallet: string) {
    this.connection = new Connection(rpcUrl, 'confirmed');
    this.tokenMint = tokenMint;
    this.systemWallet = systemWallet;
  }

  /**
   * Core strict on-chain verifier for SPL token multi-recipient atomic transactions.
   * Rejects any missing, failed, unconfirmed, wrong-mint, wrong-signer, underpaid,
   * or misdirected transaction. Zero hardcoded signature bypasses.
   */
  private async inspectConfirmedTokenTx(params: {
    signature: string;
    expectedSigner: string;
    expectedTotalAmount: number;
    expectedRecipients: Array<{ wallet: string; amount: number }>;
    actionLabel: string;
  }): Promise<VerificationResult> {
    const { signature, expectedSigner, expectedTotalAmount, expectedRecipients, actionLabel } = params;

    if (!isValidTxSignature(signature)) {
      return { success: false, error: 'Invalid Solana transaction signature format.' };
    }
    if (!isValidPubkey(expectedSigner)) {
      return { success: false, error: 'Invalid signer wallet address.' };
    }
    if (!isValidPubkey(this.tokenMint)) {
      return { success: false, error: 'Server token mint configuration is invalid.' };
    }

    for (const r of expectedRecipients) {
      if (!isValidPubkey(r.wallet)) {
        return { success: false, error: `Invalid expected recipient address for ${actionLabel}.` };
      }
    }

    try {
      const tx = await this.connection.getParsedTransaction(signature, {
        maxSupportedTransactionVersion: 0,
        commitment: 'confirmed',
      });

      if (!tx) {
        return {
          success: false,
          error: `${actionLabel} transaction not found or not yet confirmed on Solana. Please wait a few seconds and try again.`,
        };
      }

      if (tx.meta?.err) {
        return {
          success: false,
          error: `Transaction failed on-chain: ${JSON.stringify(tx.meta.err)}`,
        };
      }

      // 1. Verify exact signer matches expected wallet
      const accountKeys = tx.transaction.message.accountKeys;
      const signers = accountKeys
        .filter((k: any) => Boolean(k.signer))
        .map((k: any) => k.pubkey.toString());

      if (!signers.includes(expectedSigner)) {
        return {
          success: false,
          error: `Transaction signer does not match expected wallet (${expectedSigner}).`,
        };
      }

      // 2. Compute exact atomic net balance changes strictly for official AIQX token mint
      const preBalances = tx.meta?.preTokenBalances || [];
      const postBalances = tx.meta?.postTokenBalances || [];

      const relevantEntries = [...preBalances, ...postBalances].filter(
        (b) => b.mint === this.tokenMint
      );
      if (relevantEntries.length === 0) {
        return {
          success: false,
          error: `Transaction does not contain verified transfers for the official AIQX mint (${this.tokenMint}).`,
        };
      }

      const detectedDecimals =
        relevantEntries[0]?.uiTokenAmount?.decimals ?? DEFAULT_DECIMALS;

      const netChanges = new Map<string, bigint>();
      for (const pre of preBalances) {
        if (pre.mint !== this.tokenMint || !pre.owner) continue;
        const raw = BigInt(pre.uiTokenAmount.amount || '0');
        netChanges.set(pre.owner, (netChanges.get(pre.owner) ?? 0n) - raw);
      }
      for (const post of postBalances) {
        if (post.mint !== this.tokenMint || !post.owner) continue;
        const raw = BigInt(post.uiTokenAmount.amount || '0');
        netChanges.set(post.owner, (netChanges.get(post.owner) ?? 0n) + raw);
      }

      // 3. Aggregate expected atomic credits per unique recipient wallet
      const expectedByWallet = aggregateExpectedAmounts(expectedRecipients, detectedDecimals);
      const expectedTotalRaw = toAtomicUnits(expectedTotalAmount, detectedDecimals);
      const selfCreditRaw = expectedByWallet.get(expectedSigner) ?? 0n;
      const expectedSenderNetDeduction = expectedTotalRaw - selfCreditRaw;

      const senderNet = netChanges.get(expectedSigner);
      if (senderNet === undefined || -senderNet < expectedSenderNetDeduction) {
        const observed = senderNet === undefined ? '0' : String(Number(-senderNet) / 10 ** detectedDecimals);
        return {
          success: false,
          error: `${actionLabel} wallet did not transfer the required ${expectedTotalAmount} AIQX (detected net debit: ${observed} AIQX).`,
        };
      }

      // 4. Verify every recipient wallet received at least its expected atomic allocation
      for (const [recipientWallet, requiredRaw] of expectedByWallet.entries()) {
        if (recipientWallet === expectedSigner) continue;
        const receivedRaw = netChanges.get(recipientWallet) ?? 0n;
        if (receivedRaw < requiredRaw) {
          const requiredHuman = Number(requiredRaw) / 10 ** detectedDecimals;
          const receivedHuman = Number(receivedRaw) / 10 ** detectedDecimals;
          return {
            success: false,
            error: `Recipient ${recipientWallet} received ${receivedHuman} AIQX, expected at least ${requiredHuman} AIQX.`,
          };
        }
      }

      return {
        success: true,
        txDetails: {
          slot: Number(tx.slot),
          blockTime: tx.blockTime != null ? Number(tx.blockTime) : null,
          fee: tx.meta?.fee != null ? Number(tx.meta.fee) : 5000,
        },
      };
    } catch (err: any) {
      console.error(`[Solana Verifier] ${actionLabel} verification error:`, err);
      return {
        success: false,
        error: `RPC verification failed: ${err.message || 'Unknown network error'}`,
      };
    }
  }

  /**
   * Deeply inspects and verifies an on-chain SPL token transaction for AIQX joining (100 AIQX)
   */
  async verifyJoiningTransaction(params: {
    signature: string;
    joiningWallet: string;
    expectedDistribution: ReferralDistribution;
  }): Promise<VerificationResult> {
    const { signature, joiningWallet, expectedDistribution } = params;

    const legs: Array<{ wallet: string; amount: number }> = [
      { wallet: expectedDistribution.l1Wallet, amount: expectedDistribution.l1Amount },
      { wallet: expectedDistribution.l2Wallet, amount: expectedDistribution.l2Amount },
      { wallet: expectedDistribution.l3Wallet, amount: expectedDistribution.l3Amount },
    ];

    if (expectedDistribution.slotActivationAmount > 0) {
      legs.push({
        wallet: expectedDistribution.treasuryWallet || this.systemWallet,
        amount: expectedDistribution.slotActivationAmount,
      });
    }

    return this.inspectConfirmedTokenTx({
      signature,
      expectedSigner: joiningWallet,
      expectedTotalAmount: expectedDistribution.totalAmount,
      expectedRecipients: legs,
      actionLabel: 'Joining',
    });
  }

  /**
   * Verifies an on-chain transaction for a Matrix Tier slot upgrade (Tiers 2-5)
   */
  async verifyLevelUpgradeTransaction(params: {
    signature: string;
    payerWallet: string;
    expectedAmount: number;
    expectedDistribution: LevelUpgradeDistribution;
  }): Promise<VerificationResult> {
    const { signature, payerWallet, expectedAmount, expectedDistribution } = params;

    const legs: Array<{ wallet: string; amount: number }> = [
      {
        wallet: expectedDistribution.treasuryWallet || this.systemWallet,
        amount: expectedDistribution.slotActivationFee,
      },
      ...expectedDistribution.recipients.map((r) => ({
        wallet: r.wallet,
        amount: r.amount,
      })),
    ];

    return this.inspectConfirmedTokenTx({
      signature,
      expectedSigner: payerWallet,
      expectedTotalAmount: expectedAmount,
      expectedRecipients: legs,
      actionLabel: 'Tier Upgrade',
    });
  }

  /**
   * Verifies an on-chain transaction for a Same-Level Slot Recycling (100 AIQX)
   */
  async verifySlotRecycleTransaction(params: {
    signature: string;
    recyclingWallet: string;
    expectedDistribution: SlotRecycleDistribution;
  }): Promise<VerificationResult> {
    const { signature, recyclingWallet, expectedDistribution } = params;

    const legs: Array<{ wallet: string; amount: number }> = [
      {
        wallet: expectedDistribution.eligibleUpline.wallet,
        amount: expectedDistribution.eligibleUpline.amount,
      },
      {
        wallet: expectedDistribution.treasury.wallet || this.systemWallet,
        amount: expectedDistribution.treasury.amount,
      },
      ...expectedDistribution.downlineLeaders.map((l) => ({
        wallet: l.wallet,
        amount: l.amount,
      })),
    ];

    return this.inspectConfirmedTokenTx({
      signature,
      expectedSigner: recyclingWallet,
      expectedTotalAmount: expectedDistribution.totalRecycleFee,
      expectedRecipients: legs,
      actionLabel: 'Slot Recycle',
    });
  }
}
