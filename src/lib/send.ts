import type { Connection, PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';

/** AIQX leaving the wallet (sell, join, level payment) or arriving (buy). */
export type TokenDirection = 'in' | 'out';

const WATCH_DELAY_MS = 4_000;
const POLL_MS = 3_000;
const TIMEOUT_MS = 150_000;
const WALLET_ERROR_GRACE_MS = 12_000;
const UNCONFIRMED =
  'Could not confirm the transaction. Check your wallet activity before trying again.';
const DEFINITE_PRE_SEND_ERROR_RE =
  /reject|declin|denied|cancel|signature verification failed|missing signature|failed a safety check|walletnotconnected|walletnotready|walletaccount|walletsigntransaction|not enough|insufficient|invalid public key|invalid transaction|transaction too large|encoding overruns/i;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Converts a 64-byte base64 signature (returned by @solana-mobile/wallet-adapter-mobile@2.3.0)
 * into canonical base58 format expected by Solana RPC, Explorer, and backend verification.
 */
export function normalizeTransactionSignature(signature: string): string {
  const trimmed = String(signature || '').trim();
  if (!trimmed) return '';
  if (trimmed.length === 88 && trimmed.endsWith('==') && /^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    try {
      const binary = atob(trimmed);
      if (binary.length === 64) {
        const bytes = new Uint8Array(64);
        for (let i = 0; i < 64; i++) bytes[i] = binary.charCodeAt(i);
        return bs58.encode(bytes);
      }
    } catch {
      // Leave original string untouched if decoding fails
    }
  }
  return trimmed;
}

/**
 * Sends through the wallet, but does not depend on the wallet replying. Mobile
 * wallets can submit a transaction and never hand the signature back to the
 * page, so the chain is watched for it as well.
 */
export async function sendAndWatch(params: {
  send: () => Promise<string>;
  connection: Connection;
  wallet: PublicKey;
  mint: string;
  direction: TokenDirection;
}): Promise<string> {
  const { send, connection, wallet, mint, direction } = params;
  const owner = wallet.toBase58();
  const recent = () => connection.getSignaturesForAddress(wallet, { limit: 10 }, 'confirmed');

  // Not awaited: the wallet must open while the user's tap is still fresh.
  const before = recent().then(
    (list) => new Set(list.map((s) => s.signature)),
    () => null
  );

  let done = false;
  let walletSignature: string | null = null;
  let walletError: unknown = null;
  let failedAt = 0;
  const reply = send().then(
    (signature) => {
      walletSignature = normalizeTransactionSignature(signature);
    },
    (error) => {
      walletError = error;
      failedAt = Date.now();
    }
  );

  const matches = async (signature: string): Promise<boolean> => {
    const tx = await connection.getParsedTransaction(signature, {
      commitment: 'confirmed',
      maxSupportedTransactionVersion: 0,
    });
    if (!tx?.meta || tx.meta.err) return false;
    if (tx.transaction.message.accountKeys[0]?.pubkey.toBase58() !== owner) return false;
    const total = (balances: typeof tx.meta.preTokenBalances) =>
      (balances || [])
        .filter((b) => b.owner === owner && b.mint === mint)
        .reduce((sum, b) => sum + BigInt(b.uiTokenAmount.amount), 0n);
    const delta = total(tx.meta.postTokenBalances) - total(tx.meta.preTokenBalances);
    return direction === 'in' ? delta > 0n : delta < 0n;
  };

  const watch = async (): Promise<string> => {
    const deadline = Date.now() + TIMEOUT_MS;
    const known = await before;
    await sleep(WATCH_DELAY_MS);
    const skipped = new Set<string>();
    while (!done) {
      if (known) {
        try {
          for (const { signature, err } of await recent()) {
            if (err || known.has(signature) || skipped.has(signature)) continue;
            if (await matches(signature)) return signature;
            skipped.add(signature);
          }
        } catch {
          // transient RPC error: keep polling
        }
      }
      if (walletError && Date.now() - failedAt > WALLET_ERROR_GRACE_MS) throw walletError;
      // Checked after polling, so a tab resumed from the background looks once more first.
      if (Date.now() > deadline) throw walletError || new Error(UNCONFIRMED);
      await sleep(POLL_MS);
    }
    return walletSignature || '';
  };

  const fromWallet = reply.then(() => {
    if (walletSignature) return walletSignature;
    const err = walletError as { name?: string; message?: string } | null;
    const combined = `${err?.name || ''} ${err?.message || ''}`;
    if (DEFINITE_PRE_SEND_ERROR_RE.test(combined)) throw walletError;
    // Any other wallet error: leave it to the watcher, which may still find the transaction.
    return new Promise<string>(() => {});
  });

  try {
    return await Promise.race([fromWallet, watch()]);
  } finally {
    done = true;
  }
}
