import {
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import {
  ReferralDistribution,
  LevelUpgradeDistribution,
  SlotRecycleDistribution,
  OFFICIAL_TREASURY_WALLET,
  GENESIS_ROOT_WALLET,
} from './referral-engine';
import { dedupedFetchJson } from './fetchGuard';

export interface AppConfig {
  rpcUrl: string;
  rpcProxyPath?: string;
  tokenMint: string;
  systemWallet: string;
  treasuryWallet: string;
  genesisWallet: string;
  totalTokenSupply: number;
  decimals: number;
  joiningFee: number;
  network: 'mainnet-beta' | 'devnet';
  programName?: string;
  totalSlots?: number;
  totalLevels?: number;
}

export interface PreparedTransaction {
  transaction: VersionedTransaction;
  blockhash: string;
  lastValidBlockHeight: number;
}

export const OFFICIAL_AIQX_MINT = 'AiqxkvBcvugexLRRxFXBYxT5ekcrSb9noosq3VqBTRFD';
export { OFFICIAL_TREASURY_WALLET };
export const DEXSCREENER_URL = 'https://dexscreener.com/solana/AiqxkvBcvugexLRRxFXBYxT5ekcrSb9noosq3VqBTRFD';
export const GECKOTERMINAL_URL = 'https://www.geckoterminal.com/solana/tokens/AiqxkvBcvugexLRRxFXBYxT5ekcrSb9noosq3VqBTRFD';

export function getDefaultRpcProxyUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api/rpc`;
  }
  return 'https://api.mainnet-beta.solana.com';
}

export const DEFAULT_CONFIG: AppConfig = {
  rpcUrl: '',
  rpcProxyPath: '/api/rpc',
  tokenMint: OFFICIAL_AIQX_MINT,
  systemWallet: OFFICIAL_TREASURY_WALLET,
  treasuryWallet: OFFICIAL_TREASURY_WALLET,
  genesisWallet: '',
  totalTokenSupply: 4500000,
  decimals: 6,
  joiningFee: 100,
  network: 'mainnet-beta',
  programName: 'AIQX Independent Slots Matrix',
  totalSlots: 5,
  totalLevels: 5,
};

/**
 * Validates that a signature string looks like a real Solana base58 transaction signature
 * (never renders Explorer links for empty or legacy placeholder strings).
 */
export function isLikelySolanaSignature(signature?: string | null): boolean {
  if (!signature || typeof signature !== 'string') return false;
  const trimmed = signature.trim();
  if (trimmed.length < 32 || trimmed.length > 100) return false;
  if (trimmed.startsWith('tx_spl_') || trimmed.startsWith('sig_') || trimmed.startsWith('devnet_sig_') || trimmed.startsWith('preview_sig_')) {
    return false;
  }
  return /^[1-9A-HJ-NP-Za-km-z]+$/.test(trimmed);
}

/**
 * Shortens a Solana Base58 public key for clean display
 */
export function formatAddress(address: string, chars = 4): string {
  if (!address) return '--';
  if (address.length <= chars * 2 + 2) return address;
  return `${address.slice(0, chars)}...${address.slice(-chars)}`;
}

/**
 * Builds Solana Explorer link for address or transaction
 */
export function getExplorerUrl(
  identifier: string,
  type: 'tx' | 'address' | 'token' = 'address',
  network: 'mainnet-beta' | 'devnet' = 'mainnet-beta'
): string {
  const base = `https://explorer.solana.com/${type}/${identifier}`;
  return network === 'devnet' ? `${base}?cluster=devnet` : base;
}

/**
 * Fetches both SOL and AIQX balances via the single-flight, TTL-cached server proxy
 * (1 request instead of 2 direct browser RPC calls).
 */
export async function fetchWalletBalancesViaApi(
  walletAddress: string,
  options?: { force?: boolean; signal?: AbortSignal }
): Promise<{ solBalance: number; aiqxBalance: number; cached: boolean }> {
  const query = options?.force ? '?refresh=1' : '';
  const url = `/api/solana/balances/${encodeURIComponent(walletAddress)}${query}`;
  const { ok, data } = await dedupedFetchJson<{
    success: boolean;
    solBalance: number;
    aiqxBalance: number;
    cached?: boolean;
    error?: string;
  }>(url, { signal: options?.signal });

  if (!ok || !data?.success) {
    throw new Error(data?.error || 'Unable to load wallet balances from RPC proxy.');
  }

  return {
    solBalance: Number(data.solBalance) || 0,
    aiqxBalance: Number(data.aiqxBalance) || 0,
    cached: Boolean(data.cached),
  };
}

/**
 * Fetches native SOL balance for a given wallet
 */
export async function fetchSolBalance(
  connection: Connection,
  walletAddress: string
): Promise<number> {
  try {
    const pubkey = new PublicKey(walletAddress);
    const balance = await connection.getBalance(pubkey);
    return Number(balance) / LAMPORTS_PER_SOL;
  } catch (err) {
    console.warn('[Solana] Failed to fetch SOL balance:', err);
    return 0;
  }
}

/**
 * Fetches AIQX SPL Token balance for a given wallet
 */
export async function fetchTokenBalance(
  connection: Connection,
  walletAddress: string,
  tokenMintAddress: string,
  decimals = 6
): Promise<number> {
  try {
    const walletPubkey = new PublicKey(walletAddress);
    const mintPubkey = new PublicKey(tokenMintAddress);
    const ata = getAssociatedTokenAddressSync(
      mintPubkey,
      walletPubkey,
      false,
      TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const tokenAccount = await connection.getTokenAccountBalance(ata);
    return tokenAccount.value.uiAmount || 0;
  } catch {
    return 0;
  }
}

function appendSplTransferInstructions(params: {
  instructions: TransactionInstruction[];
  payerWallet: PublicKey;
  senderAta: PublicKey;
  tokenMint: PublicKey;
  recipientAddress: string;
  aiqxAmount: number;
  decimals: number;
}) {
  const { instructions, payerWallet, senderAta, tokenMint, recipientAddress, aiqxAmount, decimals } = params;
  if (aiqxAmount <= 0) return;

  const recipientPubkey = new PublicKey(recipientAddress);
  const recipientAta = getAssociatedTokenAddressSync(
    tokenMint,
    recipientPubkey,
    false,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  instructions.push(
    createAssociatedTokenAccountIdempotentInstruction(
      payerWallet,
      recipientAta,
      recipientPubkey,
      tokenMint,
      TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    )
  );

  const rawAmount = BigInt(Math.round(aiqxAmount * 10 ** decimals));
  instructions.push(
    createTransferInstruction(
      senderAta,
      recipientAta,
      payerWallet,
      rawAmount,
      [],
      TOKEN_PROGRAM_ID
    )
  );
}

function buildVersionedTransaction(
  payerKey: PublicKey,
  recentBlockhash: string,
  instructions: TransactionInstruction[]
): VersionedTransaction {
  const messageV0 = new TransactionMessage({
    payerKey,
    recentBlockhash,
    instructions,
  }).compileToV0Message();
  return new VersionedTransaction(messageV0);
}

/**
 * HTTP-only confirmation polling using getSignatureStatuses + getBlockHeight.
 * Works cleanly behind /api/rpc without WebSocket errors, handles blockhash expiry
 * deterministically, and performs one final status check before reporting expiry.
 */
export async function confirmTransactionHttp(params: {
  connection: Connection;
  signature: string;
  lastValidBlockHeight: number;
  pollIntervalMs?: number;
  timeoutMs?: number;
}): Promise<void> {
  const {
    connection,
    signature,
    lastValidBlockHeight,
    pollIntervalMs = 2_000,
    timeoutMs = 90_000,
  } = params;

  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const statusResp = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: false,
      });
      const status = statusResp.value[0];

      if (status) {
        if (status.err) {
          throw new Error(`Transaction failed on-chain: ${JSON.stringify(status.err)}`);
        }
        if (
          status.confirmationStatus === 'confirmed' ||
          status.confirmationStatus === 'finalized'
        ) {
          return;
        }
      }

      const currentBlockHeight = Number(await connection.getBlockHeight('confirmed'));
      if (currentBlockHeight > lastValidBlockHeight) {
        // One final check against history before declaring expiry
        const finalCheck = await connection.getSignatureStatuses([signature], {
          searchTransactionHistory: true,
        });
        const finalStatus = finalCheck.value[0];
        if (finalStatus && !finalStatus.err && (finalStatus.confirmationStatus === 'confirmed' || finalStatus.confirmationStatus === 'finalized')) {
          return;
        }
        if (finalStatus?.err) {
          throw new Error(`Transaction failed on-chain: ${JSON.stringify(finalStatus.err)}`);
        }
        throw new Error('Transaction blockhash expired before confirmation. Check your wallet before retrying.');
      }
    } catch (error) {
      // The transaction is already sent: an RPC hiccup here must not report it as failed.
      if (error instanceof Error && /^Transaction (failed|blockhash)/.test(error.message)) throw error;
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  // Final status check on timeout
  const lastCheck = await connection.getSignatureStatuses([signature], {
    searchTransactionHistory: true,
  });
  const lastStatus = lastCheck.value[0];
  if (lastStatus && !lastStatus.err && (lastStatus.confirmationStatus === 'confirmed' || lastStatus.confirmationStatus === 'finalized')) {
    return;
  }
  throw new Error('Confirmation timed out. Please verify the transaction status in your wallet before retrying.');
}

/**
 * Prepares an atomic Solana SPL Token joining transaction along with the exact
 * blockhash and lastValidBlockHeight used to build it.
 */
export async function prepareAtomicJoiningTransaction(params: {
  connection: Connection;
  joiningWallet: PublicKey;
  tokenMint: PublicKey;
  distribution: ReferralDistribution;
  treasuryWallet?: string;
  decimals?: number;
}): Promise<PreparedTransaction> {
  const {
    connection,
    joiningWallet,
    tokenMint,
    distribution,
    treasuryWallet = OFFICIAL_TREASURY_WALLET,
    decimals = 6,
  } = params;
  const instructions: TransactionInstruction[] = [];
  const senderAta = getAssociatedTokenAddressSync(
    tokenMint,
    joiningWallet,
    false,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  appendSplTransferInstructions({
    instructions,
    payerWallet: joiningWallet,
    senderAta,
    tokenMint,
    recipientAddress: distribution.l1Wallet,
    aiqxAmount: distribution.l1Amount,
    decimals,
  });
  appendSplTransferInstructions({
    instructions,
    payerWallet: joiningWallet,
    senderAta,
    tokenMint,
    recipientAddress: distribution.l2Wallet,
    aiqxAmount: distribution.l2Amount,
    decimals,
  });
  appendSplTransferInstructions({
    instructions,
    payerWallet: joiningWallet,
    senderAta,
    tokenMint,
    recipientAddress: distribution.l3Wallet,
    aiqxAmount: distribution.l3Amount,
    decimals,
  });

  if (distribution.slotActivationAmount > 0) {
    appendSplTransferInstructions({
      instructions,
      payerWallet: joiningWallet,
      senderAta,
      tokenMint,
      recipientAddress: treasuryWallet,
      aiqxAmount: distribution.slotActivationAmount,
      decimals,
    });
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const validBlockHeight = Number(lastValidBlockHeight);
  const transaction = buildVersionedTransaction(joiningWallet, blockhash, instructions);

  return { transaction, blockhash, lastValidBlockHeight: validBlockHeight };
}

export async function createAtomicJoiningTransaction(
  params: Parameters<typeof prepareAtomicJoiningTransaction>[0]
): Promise<VersionedTransaction> {
  const prepared = await prepareAtomicJoiningTransaction(params);
  return prepared.transaction;
}

/**
 * Prepares an atomic Solana SPL Token transaction for Matrix Level upgrade
 * along with its exact blockhash and lastValidBlockHeight.
 */
export async function prepareAtomicLevelUpgradeTransaction(params: {
  connection: Connection;
  payerWallet: PublicKey;
  tokenMint: PublicKey;
  distribution: LevelUpgradeDistribution;
  decimals?: number;
}): Promise<PreparedTransaction> {
  const { connection, payerWallet, tokenMint, distribution, decimals = 6 } = params;
  const instructions: TransactionInstruction[] = [];
  const senderAta = getAssociatedTokenAddressSync(
    tokenMint,
    payerWallet,
    false,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  appendSplTransferInstructions({
    instructions,
    payerWallet,
    senderAta,
    tokenMint,
    recipientAddress: distribution.treasuryWallet,
    aiqxAmount: distribution.slotActivationFee,
    decimals,
  });

  for (const r of distribution.recipients) {
    appendSplTransferInstructions({
      instructions,
      payerWallet,
      senderAta,
      tokenMint,
      recipientAddress: r.wallet,
      aiqxAmount: r.amount,
      decimals,
    });
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const validBlockHeight = Number(lastValidBlockHeight);
  const transaction = buildVersionedTransaction(payerWallet, blockhash, instructions);

  return { transaction, blockhash, lastValidBlockHeight: validBlockHeight };
}

export async function createAtomicLevelUpgradeTransaction(
  params: Parameters<typeof prepareAtomicLevelUpgradeTransaction>[0]
): Promise<VersionedTransaction> {
  const prepared = await prepareAtomicLevelUpgradeTransaction(params);
  return prepared.transaction;
}

/**
 * Prepares an atomic Solana SPL Token transaction for Same-Level Slot Recycling
 * along with its exact blockhash and lastValidBlockHeight.
 */
export async function prepareAtomicSlotRecycleTransaction(params: {
  connection: Connection;
  payerWallet: PublicKey;
  tokenMint: PublicKey;
  distribution: SlotRecycleDistribution;
  decimals?: number;
}): Promise<PreparedTransaction> {
  const { connection, payerWallet, tokenMint, distribution, decimals = 6 } = params;
  const instructions: TransactionInstruction[] = [];
  const senderAta = getAssociatedTokenAddressSync(
    tokenMint,
    payerWallet,
    false,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  appendSplTransferInstructions({
    instructions,
    payerWallet,
    senderAta,
    tokenMint,
    recipientAddress: distribution.eligibleUpline.wallet,
    aiqxAmount: distribution.eligibleUpline.amount,
    decimals,
  });
  appendSplTransferInstructions({
    instructions,
    payerWallet,
    senderAta,
    tokenMint,
    recipientAddress: distribution.treasury.wallet,
    aiqxAmount: distribution.treasury.amount,
    decimals,
  });
  for (const leader of distribution.downlineLeaders) {
    appendSplTransferInstructions({
      instructions,
      payerWallet,
      senderAta,
      tokenMint,
      recipientAddress: leader.wallet,
      aiqxAmount: leader.amount,
      decimals,
    });
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const validBlockHeight = Number(lastValidBlockHeight);
  const transaction = buildVersionedTransaction(payerWallet, blockhash, instructions);

  return { transaction, blockhash, lastValidBlockHeight: validBlockHeight };
}

export async function createAtomicSlotRecycleTransaction(
  params: Parameters<typeof prepareAtomicSlotRecycleTransaction>[0]
): Promise<VersionedTransaction> {
  const prepared = await prepareAtomicSlotRecycleTransaction(params);
  return prepared.transaction;
}
