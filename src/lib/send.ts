import type { Connection, PublicKey } from '@solana/web3.js';

/** AIQX leaving the wallet (sell, join, level payment) or arriving (buy). */
export type TokenDirection = 'in' | 'out';

const WATCH_DELAY_MS = 4_000;
const POLL_MS = 3_000;
const TIMEOUT_MS = 150_000;
const WALLET_ERROR_GRACE_MS = 12_000;
const UNCONFIRMED =
  'Could not confirm the transaction. Check your wallet activity before trying again.';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
      walletSignature = signature;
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
    const message = (walletError as Error | null)?.message || '';
    if (/reject|declin|denied|cancel/i.test(message)) throw walletError;
    // Any other wallet error: leave it to the watcher, which may still find the transaction.
    return new Promise<string>(() => {});
  });

  try {
    return await Promise.race([fromWallet, watch()]);
  } finally {
    done = true;
  }
}
