/**
 * Thin, locked-down proxy to the Raydium Trade API for the AIQX / SOL pair.
 * The server only quotes and builds unsigned transactions. It never holds keys:
 * the user's wallet signs and submits.
 */
import { callRpcMethod } from './rpc';

const RAYDIUM_TRADE_API = 'https://transaction-v1.raydium.io';
const RAYDIUM_FEE_API = 'https://api-v3.raydium.io/main/auto-fee';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

const MIN_SLIPPAGE_BPS = 10;
const MAX_SLIPPAGE_BPS = 5000;
const DEFAULT_PRIORITY_FEE = 100_000; // micro-lamports per compute unit
const MAX_PRIORITY_FEE = 2_000_000;
const MAX_U64 = 18_446_744_073_709_551_615n;

export type SwapSide = 'buy' | 'sell';

export class SwapError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

async function fetchRaydium(url: string, init?: RequestInit): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new SwapError('The liquidity pool service did not respond. Please try again.', 502);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    throw new SwapError('The liquidity pool service is unavailable. Please try again.', 502);
  }
  return json;
}

export async function getSwapQuote(tokenMint: string, side: unknown, amount: unknown, slippageBps: unknown) {
  if (side !== 'buy' && side !== 'sell') throw new SwapError('Invalid trade side.');
  const raw = String(amount ?? '');
  if (!/^[1-9]\d{0,19}$/.test(raw) || BigInt(raw) > MAX_U64) throw new SwapError('Invalid amount.');
  const bps = Number(slippageBps);
  if (!Number.isInteger(bps) || bps < MIN_SLIPPAGE_BPS || bps > MAX_SLIPPAGE_BPS) {
    throw new SwapError('Slippage must be between 0.1% and 50%.');
  }

  const query = new URLSearchParams({
    inputMint: side === 'buy' ? SOL_MINT : tokenMint,
    outputMint: side === 'buy' ? tokenMint : SOL_MINT,
    amount: raw,
    slippageBps: String(bps),
    txVersion: 'V0',
  });
  const quote = await fetchRaydium(`${RAYDIUM_TRADE_API}/compute/swap-base-in?${query}`);
  if (!quote.success || !quote.data) {
    throw new SwapError('No trade route for this amount. Try a different amount.', 422);
  }
  return quote;
}

async function getPriorityFee(): Promise<string> {
  try {
    const json = await fetchRaydium(RAYDIUM_FEE_API);
    const fee = Number(json?.data?.default?.h);
    if (Number.isInteger(fee) && fee > 0) return String(Math.min(fee, MAX_PRIORITY_FEE));
  } catch {
    // fall through to the default
  }
  return String(DEFAULT_PRIORITY_FEE);
}

/** The wallet's AIQX token account holding the most tokens. */
async function findTokenAccount(wallet: string, tokenMint: string, needed: bigint): Promise<string> {
  const res = await callRpcMethod(
    'getTokenAccountsByOwner',
    [wallet, { mint: tokenMint }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
    1,
    { allowInternal: true }
  );
  if (res.error) throw new SwapError('Could not read your AIQX account. Please try again.', 502);

  let best: { pubkey: string; amount: bigint } | null = null;
  for (const account of res.result?.value ?? []) {
    const amount = BigInt(account?.account?.data?.parsed?.info?.tokenAmount?.amount ?? 0);
    if (!best || amount > best.amount) best = { pubkey: account.pubkey, amount };
  }
  if (!best || best.amount < needed) throw new SwapError('Not enough AIQX in this wallet.');
  return best.pubkey;
}

/**
 * Builds unsigned transactions for the exact quote the user was shown, so the
 * displayed minimum received is the one enforced on-chain.
 */
export async function buildSwapTransactions(tokenMint: string, wallet: string, quote: any) {
  const data = quote?.data;
  const side: SwapSide | null =
    data?.inputMint === SOL_MINT && data?.outputMint === tokenMint
      ? 'buy'
      : data?.inputMint === tokenMint && data?.outputMint === SOL_MINT
      ? 'sell'
      : null;
  const bps = Number(data?.slippageBps);
  if (!side || !/^[1-9]\d{0,19}$/.test(String(data?.inputAmount)) || !(bps >= MIN_SLIPPAGE_BPS && bps <= MAX_SLIPPAGE_BPS)) {
    throw new SwapError('Invalid quote. Refresh and try again.');
  }

  const inputAccount =
    side === 'sell' ? await findTokenAccount(wallet, tokenMint, BigInt(data.inputAmount)) : undefined;

  const built = await fetchRaydium(`${RAYDIUM_TRADE_API}/transaction/swap-base-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      swapResponse: quote,
      txVersion: 'V0',
      wallet,
      wrapSol: side === 'buy',
      unwrapSol: side === 'sell',
      inputAccount,
      computeUnitPriceMicroLamports: await getPriorityFee(),
    }),
  });

  if (!built.success || !Array.isArray(built.data) || built.data.length === 0) {
    throw new SwapError('Could not prepare the transaction. Refresh the price and try again.', 422);
  }
  return built.data.map((item: any) => String(item.transaction));
}
