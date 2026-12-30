import { Connection, PublicKey, VersionedTransaction } from '@solana/web3.js';

export type SwapSide = 'buy' | 'sell';

export const SOL_DECIMALS = 9;
export const AIQX_DECIMALS = 6;

export interface SwapQuote {
  /** Untouched Raydium response, sent back to build the transaction. */
  raw: unknown;
  side: SwapSide;
  inputAmount: string;
  amountOut: number;
  minReceived: number;
  priceImpactPct: number;
  feeAmount: number;
  feeRatePct: number;
}

/** Programs a Raydium swap may call. Anything else is refused before signing. */
const ALLOWED_PROGRAMS = new Set([
  'ComputeBudget111111111111111111111111111111',
  '11111111111111111111111111111111',
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
  'routeUGWgWzqBWFcrCfv8tritsqukccJPu3q5GPP3xS', // Raydium router
  'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', // Raydium CPMM
]);

/** Converts a typed decimal string to integer base units without float rounding. */
export function toBaseUnits(value: string, decimals: number): string {
  if (!/^(\d+\.?\d*|\.\d+)$/.test(value)) return '0';
  const [whole, fraction = ''] = value.split('.');
  return BigInt((whole || '0') + fraction.slice(0, decimals).padEnd(decimals, '0')).toString();
}

/** Formats a number for an amount input, rounding down so it never exceeds the balance. */
export function floorTo(value: number, places: number): string {
  if (!(value > 0)) return '0';
  const factor = 10 ** places;
  return (Math.floor(value * factor) / factor).toFixed(places);
}

async function readApi(res: Response): Promise<any> {
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || 'Trading is temporarily unavailable.');
  }
  return json;
}

export async function fetchSwapQuote(
  side: SwapSide,
  inputAmount: string,
  slippageBps: number,
  signal?: AbortSignal
): Promise<SwapQuote> {
  const query = new URLSearchParams({ side, amount: inputAmount, slippageBps: String(slippageBps) });
  const { quote } = await readApi(await fetch(`/api/swap/quote?${query}`, { signal }));
  const data = quote.data;
  const inDecimals = side === 'buy' ? SOL_DECIMALS : AIQX_DECIMALS;
  const outDecimals = side === 'buy' ? AIQX_DECIMALS : SOL_DECIMALS;
  const hop = data.routePlan?.[0];
  return {
    raw: quote,
    side,
    inputAmount,
    amountOut: Number(data.outputAmount) / 10 ** outDecimals,
    minReceived: Number(data.otherAmountThreshold) / 10 ** outDecimals,
    priceImpactPct: Number(data.priceImpactPct) || 0,
    feeAmount: Number(hop?.feeAmount ?? 0) / 10 ** inDecimals,
    // Raydium reports the hop fee rate in basis points
    feeRatePct: Number(hop?.feeRate ?? 0) / 100,
  };
}

function decodeTransaction(base64: string, wallet: PublicKey): VersionedTransaction {
  const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
  const { header, staticAccountKeys, compiledInstructions } = tx.message;
  const onlyUserSigns =
    header.numRequiredSignatures === 1 && String(staticAccountKeys[0]) === wallet.toBase58();
  const knownPrograms = compiledInstructions.every((ix) =>
    ALLOWED_PROGRAMS.has(String(staticAccountKeys[ix.programIdIndex]))
  );
  if (!onlyUserSigns || !knownPrograms) {
    throw new Error('The prepared transaction failed a safety check and was not sent.');
  }
  return tx;
}

export async function buildSwapTransactions(
  quote: SwapQuote,
  wallet: PublicKey
): Promise<VersionedTransaction[]> {
  const { transactions } = await readApi(
    await fetch('/api/swap/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet: wallet.toBase58(), quote: quote.raw }),
    })
  );
  return (transactions as string[]).map((t) => decodeTransaction(t, wallet));
}

/** Dry-runs on mainnet so a doomed trade is explained before the wallet opens. */
export async function assertSimulates(connection: Connection, tx: VersionedTransaction): Promise<void> {
  const { value } = await connection.simulateTransaction(tx, {
    sigVerify: false,
    commitment: 'confirmed',
  });
  if (!value.err) return;
  const logs = (value.logs || []).join('\n');
  const reason = JSON.stringify(value.err, (_k, v) => (typeof v === 'bigint' ? Number(v) : v));
  if (/insufficient lamports|InsufficientFundsForRent|InsufficientFundsForFee|AccountNotFound/i.test(logs + reason)) {
    throw new Error('Not enough SOL to cover the trade, network fee and account rent.');
  }
  if (/slippage|ExceededSlippage/i.test(logs)) {
    throw new Error('Price moved beyond your slippage limit. Refresh or raise slippage.');
  }
  throw new Error('This trade would fail on-chain, so it was not sent. Try a different amount.');
}

export type SettleResult = 'confirmed' | 'failed' | 'unknown';

/**
 * Waits for a sent transaction. RPC hiccups are retried and an unresolved
 * transaction is reported as unknown, never as failed.
 */
export async function waitForSignature(
  connection: Connection,
  signature: string,
  timeoutMs = 90_000
): Promise<SettleResult> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    try {
      const { value } = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      const status = value[0];
      if (status?.err) return 'failed';
      if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') {
        return 'confirmed';
      }
    } catch {
      // transient RPC error: keep polling
    }
  }
  return 'unknown';
}
