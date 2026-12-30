import express, { Request, Response } from 'express';
import compression from 'compression';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getDatabase,
  initDatabase,
  closeDatabase,
  GENESIS_WALLET,
  AppDatabase,
} from './src/server/db';
import {
  calculateDistribution,
  calculateSlotRecyclingDistribution,
  findEligibleUplineForLevel,
  getTop3DownlineLeaders,
  calculateMatrixLevelDistribution,
  calculateMatrixSpilloverPlacement,
  getMatrixLevelConfig,
  MATRIX_LEVELS_CONFIG,
  OFFICIAL_TREASURY_WALLET,
  isValidSolanaAddress,
  UserRecord,
  EarningsRecord,
  ContributionRecord,
} from './src/lib/referral-engine';
import { getGrowthTier, getMissingPrerequisiteTier } from './src/lib/tiers';
import { SolanaVerifier } from './src/server/solana-verifier';
import {
  getPrimaryRpcUrl,
  getSolanaNetwork,
  checkRpcRateLimit,
  handleRpcProxyPayload,
  fetchWalletBalances,
  callRpcMethod,
  invalidateWalletBalanceCache,
} from './src/server/rpc';
import { SwapError, getSwapQuote, buildSwapTransactions } from './src/server/swap';
import {
  OWNER_ROOT_ID,
  ALL_OWNER_LEVELS,
  isOwnerWallet,
  maskOwnerWallet,
  maskUserForPublicApi,
} from './src/server/owner';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseCliArg(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag && args[i + 1]) {
      return args[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.set('etag', 'weak');

const cliPort = Number(parseCliArg('--port'));
const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;
const HOST = parseCliArg('--host') || '0.0.0.0';

app.use(compression({ threshold: 1024 }));
app.use(express.json({ limit: '1mb' }));

// Lightweight zero-DB healthcheck for Railway zero-downtime deployments
app.get('/health', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    status: 'ok',
    uptimeSec: Math.floor(process.uptime()),
    timestamp: Date.now(),
  });
});

// Single-flight deduplicator to prevent cache stampedes under traffic bursts
const singleFlightInProgress = new Map<string, Promise<any>>();
function runSingleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const active = singleFlightInProgress.get(key);
  if (active) return active as Promise<T>;
  const promise = fn().finally(() => {
    singleFlightInProgress.delete(key);
  });
  singleFlightInProgress.set(key, promise);
  return promise;
}

// Configuration (keep upstream RPC URL strictly server-side)
const RPC_URL = getPrimaryRpcUrl();
const TOKEN_MINT = process.env.TOKEN_MINT || process.env.NEXT_PUBLIC_TOKEN_MINT || 'AiqxkvBcvugexLRRxFXBYxT5ekcrSb9noosq3VqBTRFD';
const TREASURY_WALLET = OFFICIAL_TREASURY_WALLET; // Exact Treasury address: 2SSHcFVHfiCdxYUyBwBWzULaAjQbixujKZCSKwwT8n1o
const SYSTEM_WALLET = TREASURY_WALLET;
const IS_DEV = process.env.NODE_ENV !== 'production';

const db: AppDatabase = getDatabase();
const verifier = new SolanaVerifier(RPC_URL, TOKEN_MINT, TREASURY_WALLET);
const inFlightSignatures = new Set<string>();
const ALLOWED_CONTRIBUTION_CATEGORIES = new Set<string>([
  'Smart Contract Development',
  'Frontend Development',
  'Bug Reporting',
  'Security Research',
  'Documentation & Guides',
  'Community Education',
  'Ecosystem Adoption',
  'Verified Technical Contributions',
]);
const ALLOWED_OHLCV_TIMEFRAMES = new Set<string>(['minute', 'hour', 'day', 'week']);
const MAX_MARKET_CACHE_ENTRIES = 100;

// Ensure Genesis user exists in DB with ID 1 and all 5 active tiers
(async () => {
  try {
    const genesis = await db.getUser(GENESIS_WALLET);
    if (!genesis) {
      await db.createUser({
        id: OWNER_ROOT_ID,
        wallet: GENESIS_WALLET,
        sponsorId: null,
        matrixParentId: null,
        upline1: null,
        upline2: null,
        upline3: null,
        joinTime: new Date('2025-01-01T00:00:00Z').toISOString(),
        joinSignature: 'GENESIS_BOOTSTRAP_INITIAL_SIGNATURE',
        activeLevels: [...ALL_OWNER_LEVELS],
      });
      console.log('[AIQX Init] Strict owner root (ID 1) initialized with all 5 tiers unlocked.');
    }
  } catch (err) {
    console.error('[AIQX Init] Error initializing owner root:', err);
  }
})();

// API: Allowlisted, rate-limited, cached Solana JSON-RPC proxy
app.post('/api/rpc', async (req: Request, res: Response) => {
  const clientIp =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    'unknown';
  const batchCost = Array.isArray(req.body) ? Math.max(1, Math.min(req.body.length, 10)) : 1;
  const limit = checkRpcRateLimit(clientIp, batchCost);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32005,
        message: `Rate limit exceeded. Retry in ${limit.retryAfterSec}s.`,
      },
    });
  }

  try {
    const { status, payload } = await handleRpcProxyPayload(req.body);
    return res.status(status).json(payload);
  } catch (err: any) {
    console.error('[API /rpc] Proxy error:', err);
    return res.status(502).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32603, message: 'Solana RPC proxy temporarily unavailable.' },
    });
  }
});

// API: In-site AIQX / SOL trading (quote + unsigned transaction; the wallet signs)
function swapRateLimited(req: Request, res: Response): boolean {
  const clientIp =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    'unknown';
  const limit = checkRpcRateLimit(`swap:${clientIp}`, 1);
  if (limit.allowed) return false;
  res.setHeader('Retry-After', String(limit.retryAfterSec));
  res.status(429).json({ success: false, error: `Too many requests. Retry in ${limit.retryAfterSec}s.` });
  return true;
}

function sendSwapError(res: Response, err: unknown) {
  if (err instanceof SwapError) {
    return res.status(err.status).json({ success: false, error: err.message });
  }
  console.error('[API /swap] Error:', err);
  return res.status(500).json({ success: false, error: 'Trading is temporarily unavailable.' });
}

app.get('/api/swap/quote', async (req: Request, res: Response) => {
  if (swapRateLimited(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    const quote = await getSwapQuote(TOKEN_MINT, req.query.side, req.query.amount, req.query.slippageBps);
    return res.json({ success: true, quote });
  } catch (err) {
    return sendSwapError(res, err);
  }
});

app.post('/api/swap/build', async (req: Request, res: Response) => {
  if (swapRateLimited(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  const wallet = String(req.body?.wallet || '').trim();
  if (!isValidSolanaAddress(wallet)) {
    return res.status(400).json({ success: false, error: 'Valid Solana wallet address required.' });
  }
  try {
    const transactions = await buildSwapTransactions(TOKEN_MINT, wallet, req.body?.quote);
    return res.json({ success: true, transactions });
  } catch (err) {
    return sendSwapError(res, err);
  }
});

// API: Cached single-flight wallet SOL + AIQX balances (1 call instead of 2 browser RPC calls)
app.get('/api/solana/balances/:wallet', async (req: Request, res: Response) => {
  const wallet = String(req.params.wallet || '').trim();
  if (!isValidSolanaAddress(wallet)) {
    return res.status(400).json({ success: false, error: 'Valid Solana wallet address required.' });
  }

  const clientIp =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    'unknown';
  const limit = checkRpcRateLimit(clientIp, 1);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({
      success: false,
      error: `Rate limit exceeded. Retry in ${limit.retryAfterSec}s.`,
    });
  }

  try {
    if (req.query.refresh === '1') {
      invalidateWalletBalanceCache(wallet, TOKEN_MINT);
    }
    const balances = await fetchWalletBalances(wallet, TOKEN_MINT);
    return res.json({ success: true, ...balances });
  } catch (err: any) {
    console.warn('[API /solana/balances] Error:', err?.message || err);
    return res.status(502).json({
      success: false,
      error: err?.message || 'Unable to fetch wallet balances right now.',
    });
  }
});

// API: Public Config (never leaks raw upstream RPC_URL or private API keys)
app.get('/api/config', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=1200');
  res.json({
    programName: 'AIQX Independent Slots Matrix',
    rpcUrl: '',
    rpcProxyPath: '/api/rpc',
    tokenMint: TOKEN_MINT,
    treasuryWallet: TREASURY_WALLET,
    systemWallet: TREASURY_WALLET,
    genesisWallet: '',
    totalTokenSupply: 4500000,
    decimals: 6,
    joiningFee: 100,
    totalSlots: 5,
    totalLevels: 5,
    network: getSolanaNetwork(),
  });
});

// API: Global Platform Stats (30s cache + single-flight + write invalidation keeps Railway load near zero)
const STATS_CACHE_TTL_MS = 30_000;
let platformStatsCache: { data: any; timestamp: number } | null = null;
function invalidatePlatformStatsCache() {
  platformStatsCache = null;
}

app.get('/api/stats', async (req: Request, res: Response) => {
  try {
    const force = req.query.refresh === '1';
    const now = Date.now();
    if (!force && platformStatsCache && now - platformStatsCache.timestamp < STATS_CACHE_TTL_MS) {
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
      return res.json(platformStatsCache.data);
    }

    const computeStats = async () => {
      const freshNow = Date.now();
      const [stats, allUsers, allEarnings] = await Promise.all([
        db.getGlobalStats(),
        db.getAllUsers(),
        db.getAllEarnings(),
      ]);

      const tierCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let totalRecycles = 0;
    let latestJoinTs = 0;
    let latestJoinAt: string | null = null;
    let latestJoinMemberId: number | null = null;
    let joinsLast24h = 0;
    const cutoff24h = now - 24 * 60 * 60 * 1000;
    const txSigs = new Set<string>();

    for (const u of allUsers) {
      const levels = Array.isArray(u.activeLevels) ? u.activeLevels : [1];
      for (const lvl of levels) {
        if (lvl >= 1 && lvl <= 5) {
          tierCounts[lvl] = (tierCounts[lvl] || 0) + 1;
        }
      }
      if (u.slotRecords && typeof u.slotRecords === 'object') {
        for (const key of Object.keys(u.slotRecords)) {
          const rec = (u.slotRecords as Record<string, any>)[key];
          if (rec && Number.isFinite(Number(rec.completedCycles))) {
            totalRecycles += Math.max(0, Number(rec.completedCycles));
          }
        }
      }
      const isGenesis = u.id === OWNER_ROOT_ID || u.joinSignature === 'GENESIS_BOOTSTRAP_INITIAL_SIGNATURE';
      if (u.joinSignature && u.joinSignature !== 'GENESIS_BOOTSTRAP_INITIAL_SIGNATURE') {
        txSigs.add(u.joinSignature);
      }
      if (!isGenesis) {
        const ts = u.joinTime ? new Date(u.joinTime).getTime() : 0;
        if (Number.isFinite(ts) && ts > 0) {
          if (ts >= cutoff24h) joinsLast24h += 1;
          if (ts > latestJoinTs) {
            latestJoinTs = ts;
            latestJoinAt = u.joinTime || null;
            latestJoinMemberId = u.id || null;
          }
        }
      }
    }

    const payoutBreakdown = {
      direct: 0,
      l2: 0,
      l3: 0,
      passup: 0,
      recycle: 0,
      leader: 0,
      grant: 0,
    };
    let totalPassups = 0;
    let totalPayoutCount = 0;

    for (const e of allEarnings) {
      if (e.category === 'system_fixed' || e.category === 'slot_fee_treasury') {
        continue;
      }
      const amt = Number(e.amount) || 0;
      totalPayoutCount += 1;
      if (e.transactionSignature && e.transactionSignature !== 'GENESIS_BOOTSTRAP_INITIAL_SIGNATURE') {
        txSigs.add(e.transactionSignature);
      }

      if (e.category === 'crossover_split') {
        payoutBreakdown.passup += amt;
        totalPassups += 1;
      } else if (e.category === 'upline_recycle') {
        payoutBreakdown.recycle += amt;
      } else if (e.category === 'downline_leader_reward') {
        payoutBreakdown.leader += amt;
      } else if (e.category === 'contribution_grant') {
        payoutBreakdown.grant += amt;
      } else if (e.category === 'l1_reward' || (!e.category && e.level === 1)) {
        payoutBreakdown.direct += amt;
      } else if (e.category === 'l2_reward' || (!e.category && e.level === 2)) {
        payoutBreakdown.l2 += amt;
      } else if (e.category === 'l3_reward' || (!e.category && e.level === 3)) {
        payoutBreakdown.l3 += amt;
      }
    }

    const walletToId = new Map<string, number>();
    for (const u of allUsers) {
      if (u.wallet && u.id) walletToId.set(u.wallet, u.id);
    }

    const rawActivity: Array<{
      id: string;
      type: 'join' | 'direct' | 'l2' | 'l3' | 'passup' | 'recycle' | 'leader' | 'grant';
      memberId: number | null;
      wallet: string;
      amount: number;
      signature: string;
      timestamp: string;
      ts: number;
    }> = [];

    for (const u of allUsers) {
      if (u.id === OWNER_ROOT_ID || u.joinSignature === 'GENESIS_BOOTSTRAP_INITIAL_SIGNATURE') {
        continue;
      }
      const ts = u.joinTime ? new Date(u.joinTime).getTime() : 0;
      rawActivity.push({
        id: `join-${u.id}`,
        type: 'join',
        memberId: u.id || null,
        wallet: maskOwnerWallet(u.wallet),
        amount: 100,
        signature: u.joinSignature || '',
        timestamp: u.joinTime || '',
        ts: Number.isFinite(ts) ? ts : 0,
      });
    }

    for (const e of allEarnings) {
      if (e.category === 'system_fixed' || e.category === 'slot_fee_treasury') {
        continue;
      }
      const ts = e.timestamp ? new Date(e.timestamp).getTime() : 0;
      let type: 'direct' | 'l2' | 'l3' | 'passup' | 'recycle' | 'leader' | 'grant' = 'direct';
      if (e.category === 'crossover_split') type = 'passup';
      else if (e.category === 'upline_recycle') type = 'recycle';
      else if (e.category === 'downline_leader_reward') type = 'leader';
      else if (e.category === 'contribution_grant') type = 'grant';
      else if (e.category === 'l2_reward' || (!e.category && e.level === 2)) type = 'l2';
      else if (e.category === 'l3_reward' || (!e.category && e.level === 3)) type = 'l3';

      const srcId = e.sourceUserId || (e.sourceWallet ? walletToId.get(e.sourceWallet) || null : null);
      rawActivity.push({
        id: e.id || `${type}-${e.transactionSignature || ts}-${rawActivity.length}`,
        type,
        memberId: srcId,
        wallet: maskOwnerWallet(e.sourceWallet || e.wallet),
        amount: Number(e.amount) || 0,
        signature: e.transactionSignature || '',
        timestamp: e.timestamp || '',
        ts: Number.isFinite(ts) ? ts : 0,
      });
    }

    const recentActivity = rawActivity
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 20)
      .map(({ ts: _ts, ...item }) => item);

    const tierNames: Record<number, string> = {
      1: 'Starter',
      2: 'Builder',
      3: 'Leader',
      4: 'Partner',
      5: 'Founder',
    };

    const payload = {
      success: true,
      stats: {
        totalRegisteredUsers: stats.totalUsers,
        totalAiqxDistributed: stats.totalDistributed,
        totalRecycles,
        totalPassups,
        totalPayoutCount,
        totalTransactions: txSigs.size,
        latestJoinAt,
        latestJoinMemberId,
        joinsLast24h,
        activeTiers: [1, 2, 3, 4, 5].map((level) => ({
          level,
          name: tierNames[level],
          count: tierCounts[level] || 0,
        })),
        payoutBreakdown,
        recentActivity,
        totalSupply: 4500000,
        totalSlots: 5,
        totalLevels: 5,
        network: getSolanaNetwork() === 'mainnet-beta' ? 'Solana Mainnet' : 'Solana Devnet',
        systemPool: stats.systemPool,
        treasuryWallet: TREASURY_WALLET,
        updatedAt: freshNow,
      },
    };

      platformStatsCache = { data: payload, timestamp: freshNow };
      return payload;
    };

    const payload = await runSingleFlight('api:stats', computeStats);
    res.setHeader(
      'Cache-Control',
      force ? 'no-store' : 'public, max-age=15, s-maxage=30, stale-while-revalidate=60'
    );
    res.json(payload);
  } catch (error: any) {
    console.error('[API /stats] Error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// API: 5-Slot Independent Matrix Specifications Table
const getSlotsHandler = (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=1800, stale-while-revalidate=3600');
  res.json({
    success: true,
    program: 'AIQX Independent Slots Matrix',
    totalSlots: 5,
    totalLevels: 5,
    treasuryWallet: TREASURY_WALLET,
    slots: MATRIX_LEVELS_CONFIG,
    levels: MATRIX_LEVELS_CONFIG,
  });
};
app.get('/api/matrix/levels', getSlotsHandler);
app.get('/api/matrix/slots', getSlotsHandler);

// API: Member Matrix Status (by ID or Wallet)
app.get('/api/matrix/member/:idOrWallet', async (req: Request, res: Response) => {
  try {
    const idOrWallet = req.params.idOrWallet;
    const user = await db.getUserByWalletOrId(idOrWallet);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Member not found' });
    }

    const allUsers = await db.getAllUsers();
    const directTeam = allUsers.filter((u) => u.sponsorId === user.id || u.upline1 === user.wallet);
    const matrixChildren = allUsers.filter((u) => u.matrixParentId === user.id);

    const activeLevels = user.activeLevels || [1];
    const currentMaxLevel = Math.max(...activeLevels, 1);
    const nextLevel = currentMaxLevel < 5 ? currentMaxLevel + 1 : null;
    const nextConfig = nextLevel ? getMatrixLevelConfig(nextLevel) : null;

    res.json({
      success: true,
      member: {
        id: user.id,
        wallet: maskOwnerWallet(user.wallet),
        sponsorId: user.sponsorId,
        matrixParentId: user.matrixParentId,
        activeLevels,
        currentMaxLevel,
        nextLevel,
        nextActivationFee: nextConfig ? nextConfig.totalPackageFee : 0,
        nextSlotFee: nextConfig ? nextConfig.slotActivationFee : 0,
        slotRecords: user.slotRecords || {},
        directTeamCount: directTeam.length,
        directTeam: directTeam.map((m) => ({ id: m.id, wallet: maskOwnerWallet(m.wallet), activeLevels: m.activeLevels })),
        matrixChildrenCount: matrixChildren.length,
        matrixChildren: matrixChildren.map((m) => ({ id: m.id, wallet: maskOwnerWallet(m.wallet), activeLevels: m.activeLevels })),
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Matrix Network Tree Structure
app.get('/api/matrix/tree/:idOrWallet', async (req: Request, res: Response) => {
  try {
    const idOrWallet = req.params.idOrWallet;
    const rootUser = await db.getUserByWalletOrId(idOrWallet);
    if (!rootUser) {
      return res.status(404).json({ success: false, error: 'Member not found' });
    }

    const allUsers = await db.getAllUsers();
    const childrenMap = new Map<number, UserRecord[]>();
    for (const u of allUsers) {
      if (u.id != null) {
        const parentId = u.matrixParentId || u.sponsorId || 1;
        const list = childrenMap.get(parentId) || [];
        list.push(u);
        childrenMap.set(parentId, list);
      }
    }

    function buildNode(user: UserRecord, depth = 0): any {
      if (depth > 3) return null; // Limit tree preview depth to 4 levels for performance
      const children = (childrenMap.get(user.id || 0) || []).map((c) => buildNode(c, depth + 1)).filter(Boolean);
      return {
        id: user.id,
        wallet: maskOwnerWallet(user.wallet),
        sponsorId: user.sponsorId,
        matrixParentId: user.matrixParentId,
        activeLevels: user.activeLevels || [1],
        children,
      };
    }

    const tree = buildNode(rootUser);
    res.json({ success: true, tree });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Shared O(N) sponsor-tree index builder (prevents O(N^2) hangs with thousands of members)
function buildSponsorIndex(allUsers: UserRecord[]) {
  const byId = new Map<number, UserRecord>();
  const byWallet = new Map<string, UserRecord>();
  const childrenByParentId = new Map<number, UserRecord[]>();

  for (const u of allUsers) {
    if (u.id != null) byId.set(u.id, u);
    byWallet.set(u.wallet, u);
  }

  for (const u of allUsers) {
    let parentId: number | null = null;
    if (u.sponsorId != null && byId.has(u.sponsorId) && u.sponsorId !== u.id) {
      parentId = u.sponsorId;
    } else if (u.upline1 && u.upline1 !== u.wallet) {
      const parent = byWallet.get(u.upline1);
      if (parent?.id != null) parentId = parent.id;
    }
    if (parentId != null) {
      const list = childrenByParentId.get(parentId);
      if (list) list.push(u);
      else childrenByParentId.set(parentId, [u]);
    }
  }

  for (const list of childrenByParentId.values()) {
    list.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  }

  return { byId, byWallet, childrenByParentId };
}

function formatTeamMemberNode(u: UserRecord) {
  return {
    id: u.id,
    wallet: maskOwnerWallet(u.wallet),
    sponsorId: u.sponsorId,
    joinTime: u.joinTime,
    activeLevels: u.activeLevels || [1],
    maxActiveSlot: Math.max(...(u.activeLevels || [1])),
  };
}

function computeTeamMetrics(rootUser: UserRecord, childrenByParentId: Map<number, UserRecord[]>) {
  const visited = new Set<string>([rootUser.wallet]);
  const direct: UserRecord[] = [];
  const secondGen: UserRecord[] = [];
  const thirdGen: UserRecord[] = [];

  const l1Kids = rootUser.id != null ? childrenByParentId.get(rootUser.id) || [] : [];
  for (const u of l1Kids) {
    if (!visited.has(u.wallet)) {
      visited.add(u.wallet);
      direct.push(u);
    }
  }

  for (const p of direct) {
    const l2Kids = p.id != null ? childrenByParentId.get(p.id) || [] : [];
    for (const u of l2Kids) {
      if (!visited.has(u.wallet)) {
        visited.add(u.wallet);
        secondGen.push(u);
      }
    }
  }

  for (const l2 of secondGen) {
    const l3Kids = l2.id != null ? childrenByParentId.get(l2.id) || [] : [];
    for (const u of l3Kids) {
      if (!visited.has(u.wallet)) {
        visited.add(u.wallet);
        thirdGen.push(u);
      }
    }
  }

  let deeperCount = 0;
  let frontier = thirdGen;
  while (frontier.length > 0) {
    const next: UserRecord[] = [];
    for (const m of frontier) {
      const kids = m.id != null ? childrenByParentId.get(m.id) || [] : [];
      for (const k of kids) {
        if (!visited.has(k.wallet)) {
          visited.add(k.wallet);
          deeperCount += 1;
          next.push(k);
        }
      }
    }
    frontier = next;
  }

  return { direct, secondGen, thirdGen, deeperCount };
}

function countSubtreeSize(
  rootId: number | undefined,
  childrenByParentId: Map<number, UserRecord[]>,
  visitedIds: Set<number>
): number {
  if (rootId == null) return 0;
  let total = 0;
  const stack: number[] = [rootId];
  visitedIds.add(rootId);
  while (stack.length > 0) {
    const cur = stack.pop()!;
    const kids = childrenByParentId.get(cur);
    if (!kids) continue;
    for (const k of kids) {
      if (k.id != null && !visitedIds.has(k.id)) {
        visitedIds.add(k.id);
        total += 1;
        stack.push(k.id);
      }
    }
  }
  return total;
}

// API: Paginated direct children for progressive drill-down tree (handles 100k+ members smoothly)
app.get('/api/team/children/:idOrWallet', async (req: Request, res: Response) => {
  try {
    const idOrWallet = String(req.params.idOrWallet || '').trim();
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0);
    const limit = Math.min(200, Math.max(1, Number.parseInt(String(req.query.limit ?? '30'), 10) || 30));

    const parentUser = await db.getUserByWalletOrId(idOrWallet);
    if (!parentUser) {
      return res.status(404).json({ success: false, error: 'Member not found' });
    }

    const allUsers = await db.getAllUsers();
    const { childrenByParentId } = buildSponsorIndex(allUsers);
    const kids = parentUser.id != null ? childrenByParentId.get(parentUser.id) || [] : [];
    const total = kids.length;
    const slice = kids.slice(offset, offset + limit).map((child) => {
      const directSubCount = child.id != null ? (childrenByParentId.get(child.id)?.length || 0) : 0;
      const totalSubCount = directSubCount > 0 ? countSubtreeSize(child.id, childrenByParentId, new Set<number>()) : 0;
      return {
        ...formatTeamMemberNode(child),
        directSubCount,
        totalSubCount,
      };
    });

    res.json({
      success: true,
      parentId: parentUser.id,
      total,
      offset,
      limit,
      hasMore: offset + slice.length < total,
      children: slice,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Server-side filtered, searched, paginated flat member table (max 200 rows per request)
app.get('/api/team/members/:idOrWallet', async (req: Request, res: Response) => {
  try {
    const idOrWallet = String(req.params.idOrWallet || '').trim();
    const lineParam = String(req.query.line ?? 'all');
    const lineFilter = lineParam === 'L1' || lineParam === 'L2' || lineParam === 'L3' ? lineParam : 'all';
    const query = String(req.query.q ?? '').trim().toLowerCase();
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0);
    const limit = Math.min(200, Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50));

    const rootUser = await db.getUserByWalletOrId(idOrWallet);
    if (!rootUser) {
      return res.status(404).json({ success: false, error: 'Member not found' });
    }

    const allUsers = await db.getAllUsers();
    const { childrenByParentId } = buildSponsorIndex(allUsers);
    const { direct, secondGen, thirdGen, deeperCount } = computeTeamMetrics(rootUser, childrenByParentId);

    const directCount = direct.length;
    const secondGenCount = secondGen.length;
    const thirdGenCount = thirdGen.length;
    const totalTeamCount = directCount + secondGenCount + thirdGenCount;

    type FlatRow = {
      id: number;
      wallet: string;
      line: 'L1' | 'L2' | 'L3';
      lineShare: string;
      activeLevels: number[];
      joinTime: string;
      sponsorId: number | null;
      directSubCount: number;
    };

    const candidates: FlatRow[] = [];
    const appendGroup = (list: UserRecord[], line: 'L1' | 'L2' | 'L3', lineShare: string) => {
      if (lineFilter !== 'all' && lineFilter !== line) return;
      for (const u of list) {
        if (u.id == null) continue;
        const safeWallet = maskOwnerWallet(u.wallet);
        if (query) {
          const matchesId = String(u.id).includes(query);
          const matchesWallet = safeWallet.toLowerCase().includes(query);
          if (!matchesId && !matchesWallet) continue;
        }
        candidates.push({
          id: u.id,
          wallet: safeWallet,
          line,
          lineShare,
          activeLevels: Array.isArray(u.activeLevels) ? u.activeLevels : [1],
          joinTime: u.joinTime || '',
          sponsorId: u.sponsorId ?? null,
          directSubCount: childrenByParentId.get(u.id)?.length || 0,
        });
      }
    };

    appendGroup(direct, 'L1', '50%');
    appendGroup(secondGen, 'L2', '30%');
    appendGroup(thirdGen, 'L3', '5%');

    candidates.sort((a, b) => a.id - b.id);
    const totalFiltered = candidates.length;
    const rows = candidates.slice(offset, offset + limit);

    res.json({
      success: true,
      rootUser: {
        ...formatTeamMemberNode(rootUser),
        totalTeamCount,
        allDepthTotalCount: totalTeamCount + deeperCount,
        directPartnersCount: directCount,
      },
      metrics: {
        totalTeamCount,
        allDepthTotalCount: totalTeamCount + deeperCount,
        deeperCount,
        directCount,
        secondGenCount,
        thirdGenCount,
      },
      totalFiltered,
      offset,
      limit,
      hasMore: offset + rows.length < totalFiltered,
      rows,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Full Picture of Total Team (O(N) indexed; supports ?summary=1 for lightweight fast load)
app.get('/api/team/picture/:idOrWallet', async (req: Request, res: Response) => {
  try {
    const idOrWallet = String(req.params.idOrWallet || '').trim();
    const summaryOnly = req.query.summary === '1' || req.query.summary === 'true';
    const rootUser = await db.getUserByWalletOrId(idOrWallet);
    if (!rootUser) {
      return res.status(404).json({ success: false, error: 'Member not found' });
    }

    const allUsers = await db.getAllUsers();
    const { childrenByParentId } = buildSponsorIndex(allUsers);
    const { direct, secondGen, thirdGen, deeperCount } = computeTeamMetrics(rootUser, childrenByParentId);

    const directCount = direct.length;
    const secondGenCount = secondGen.length;
    const thirdGenCount = thirdGen.length;
    const totalTeamCount = directCount + secondGenCount + thirdGenCount;
    const allDepthTotalCount = totalTeamCount + deeperCount;

    if (summaryOnly) {
      return res.json({
        success: true,
        rootUser: {
          ...formatTeamMemberNode(rootUser),
          totalTeamCount,
          allDepthTotalCount,
          directPartnersCount: directCount,
        },
        directPartners: [],
        thirdGenMembers: [],
        metrics: {
          totalTeamCount,
          allDepthTotalCount,
          deeperCount,
          directCount,
          secondGenCount,
          thirdGenCount,
        },
      });
    }

    const treePartners = direct.map((partner) => {
      const l2Users = partner.id != null ? childrenByParentId.get(partner.id) || [] : [];
      return {
        ...formatTeamMemberNode(partner),
        subDownlines: l2Users.map((sub) => {
          const l3Users = sub.id != null ? childrenByParentId.get(sub.id) || [] : [];
          return {
            ...formatTeamMemberNode(sub),
            subDownlines: l3Users.map(formatTeamMemberNode),
            directSubCount: l3Users.length,
          };
        }),
        directSubCount: l2Users.length,
      };
    });

    res.json({
      success: true,
      rootUser: {
        ...formatTeamMemberNode(rootUser),
        totalTeamCount,
        allDepthTotalCount,
        directPartnersCount: directCount,
      },
      directPartners: treePartners,
      thirdGenMembers: thirdGen.map(formatTeamMemberNode),
      metrics: {
        totalTeamCount,
        allDepthTotalCount,
        deeperCount,
        directCount,
        secondGenCount,
        thirdGenCount,
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: AIQX Matrix Slot Detail for specific Slot (O(N) indexed, exact tier attribution, paginated trace ledger)
app.get('/api/matrix/slot-detail', async (req: Request, res: Response) => {
  try {
    const idOrWallet = (req.query.wallet || req.query.id) as string;
    const targetLevel = Number(req.query.level) || 1;
    const traceOffset = Math.max(0, Number.parseInt(String(req.query.traceOffset ?? '0'), 10) || 0);
    const traceLimit = Math.min(200, Math.max(1, Number.parseInt(String(req.query.traceLimit ?? '50'), 10) || 50));

    if (!idOrWallet) {
      return res.status(400).json({ success: false, error: 'wallet or id is required' });
    }
    if (targetLevel < 1 || targetLevel > 5) {
      return res.status(400).json({ success: false, error: 'slot must be between 1 and 5' });
    }

    const user = await db.getUserByWalletOrId(idOrWallet);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Member not found' });
    }

    const cfg = getMatrixLevelConfig(targetLevel);
    const isUnlocked = Boolean(user.activeLevels && user.activeLevels.includes(targetLevel));
    const slotRecord = user.slotRecords?.[targetLevel] || {
      level: targetLevel,
      totalCapacity: cfg.slots,
      filledCount: 0,
      occupantIds: [],
      completedCycles: 0,
    };

    const allUsers = await db.getAllUsers();
    const userMap = new Map<number, UserRecord>();
    const walletToUser = new Map<string, UserRecord>();
    for (const u of allUsers) {
      if (u.id != null) userMap.set(u.id, u);
      walletToUser.set(u.wallet, u);
    }

    const [allEarnings, allSystemPool] = await Promise.all([
      db.getAllEarnings(),
      db.getAllSystemPoolRecords(),
    ]);

    // O(N) signature indexes — eliminates O(N^2) hangs with thousands of members
    const earningsBySig = new Map<string, EarningsRecord[]>();
    const poolBySig = new Map<string, typeof allSystemPool>();
    const userEarnings: EarningsRecord[] = [];
    const userTouchingSigs = new Set<string>();

    for (const e of allEarnings) {
      const sig = e.transactionSignature || '';
      if (sig) {
        const list = earningsBySig.get(sig);
        if (list) list.push(e);
        else earningsBySig.set(sig, [e]);
      }
      if (e.wallet === user.wallet) {
        userEarnings.push(e);
      }
      if (sig && (e.wallet === user.wallet || e.sourceWallet === user.wallet) && e.category !== 'system_fixed') {
        userTouchingSigs.add(sig);
      }
    }

    for (const p of allSystemPool) {
      const sig = p.transactionSignature || '';
      if (!sig) continue;
      const list = poolBySig.get(sig);
      if (list) list.push(p);
      else poolBySig.set(sig, [p]);
    }

    // Accurately map every earning record to its TRUE matrix tier (1–5)
    // Crucial: Tier 1 joining L2 (30 AIQX) and L3 (5 AIQX) rewards belong to Tier 1, NOT Tiers 2 & 3!
    const resolveEarningTier = (e: EarningsRecord): number | null => {
      if (e.category === 'system_fixed' || e.category === 'slot_fee_treasury' || e.category === 'contribution_grant') {
        return null;
      }
      const sig = e.transactionSignature || '';
      if (sig && poolBySig.has(sig)) {
        return 1;
      }
      const notes = e.notes || '';
      const tierMatch = notes.match(/Tier\s+([1-5])/i);
      if (tierMatch) {
        return Number(tierMatch[1]);
      }
      if (
        notes.includes('Direct Referral Commission') ||
        notes.includes('Indirect Line Commission') ||
        notes.includes('Third Line Commission')
      ) {
        return 1;
      }
      if (e.level >= 1 && e.level <= 5) {
        return e.level;
      }
      return 1;
    };

    const resolveSigTier = (sig: string, sigEarnings: EarningsRecord[]): number | null => {
      if (poolBySig.has(sig)) return 1;
      for (const e of sigEarnings) {
        const t = resolveEarningTier(e);
        if (t != null) return t;
      }
      return null;
    };

    const roleForCategory = (e: { category: string; notes?: string }): string => {
      switch (e.category) {
        case 'l1_reward':
          return 'Direct';
        case 'l2_reward':
          return '2nd Line';
        case 'l3_reward':
          return '3rd Line';
        case 'crossover_split':
          return 'Pass-up';
        case 'upline_recycle':
          return 'Upline Recycle';
        case 'downline_leader_reward': {
          const rankMatch = e.notes?.match(/Rank\s+(\d)/i);
          return rankMatch ? `Leader Rank ${rankMatch[1]}` : 'Leader';
        }
        case 'slot_fee_treasury':
          return 'Treasury';
        default:
          return 'Reward';
      }
    };

    const buildTraceLegsForSignature = (txSig: string, fallbackBase: number) => {
      const sigEarnings = earningsBySig.get(txSig) || [];
      const sigPools = poolBySig.get(txSig) || [];

      const legs: Array<{
        recipientId: number | null;
        recipientWallet: string | null;
        recipientType: 'member' | 'treasury' | 'pool';
        role: string;
        amount: number;
        percentage: number;
      }> = [];

      for (const e of sigEarnings) {
        // Skip system_fixed here because poolBySig already accounts for the exact 15 AIQX Tier Pool leg!
        if (e.category === 'system_fixed') continue;
        const recUser = walletToUser.get(e.wallet);
        const isTreasury = e.category === 'slot_fee_treasury' || e.wallet === TREASURY_WALLET;
        legs.push({
          recipientId: isTreasury ? null : (recUser?.id ?? null),
          recipientWallet: isTreasury ? e.wallet : (isOwnerWallet(e.wallet) ? null : e.wallet),
          recipientType: isTreasury ? 'treasury' : 'member',
          role: roleForCategory(e),
          amount: Number(e.amount) || 0,
          percentage: 0,
        });
      }

      for (const p of sigPools) {
        if (Number(p.fixedAmount) > 0) {
          legs.push({
            recipientId: null,
            recipientWallet: null,
            recipientType: 'pool',
            role: 'Tier Pool (15%)',
            amount: Number(p.fixedAmount),
            percentage: 0,
          });
        }
        if (Number(p.l2ReserveAmount) > 0) {
          legs.push({
            recipientId: null,
            recipientWallet: null,
            recipientType: 'pool',
            role: '2nd Line Reserve',
            amount: Number(p.l2ReserveAmount),
            percentage: 0,
          });
        }
        if (Number(p.l3ReserveAmount) > 0) {
          legs.push({
            recipientId: null,
            recipientWallet: null,
            recipientType: 'pool',
            role: '3rd Line Reserve',
            amount: Number(p.l3ReserveAmount),
            percentage: 0,
          });
        }
      }

      const legsSum = legs.reduce((s, l) => s + l.amount, 0);
      const denom = Math.max(legsSum, fallbackBase, 1);
      for (const l of legs) {
        l.percentage = Math.round((l.amount / denom) * 100);
      }

      return { legs, totalAmount: legsSum };
    };

    // Index user's REAL member earnings (excluding system_fixed / slot_fee_treasury / grants) by true tier
    const tierBuckets = new Map<
      number,
      {
        totalEarned: number;
        l1Earned: number;
        l2Earned: number;
        l3Earned: number;
        crossoverEarned: number;
        crossoverCount: number;
        recycleEarned: number;
        recyclePayoutCount: number;
        leaderEarned: number;
        leaderCount: number;
        payoutCount: number;
        earningBySourceId: Map<number, EarningsRecord>;
      }
    >();

    for (let lvl = 1; lvl <= 5; lvl++) {
      tierBuckets.set(lvl, {
        totalEarned: 0,
        l1Earned: 0,
        l2Earned: 0,
        l3Earned: 0,
        crossoverEarned: 0,
        crossoverCount: 0,
        recycleEarned: 0,
        recyclePayoutCount: 0,
        leaderEarned: 0,
        leaderCount: 0,
        payoutCount: 0,
        earningBySourceId: new Map(),
      });
    }

    for (const e of userEarnings) {
      const tier = resolveEarningTier(e);
      if (tier == null) continue;
      const b = tierBuckets.get(tier)!;
      const amt = Number(e.amount) || 0;
      b.totalEarned += amt;
      b.payoutCount += 1;

      if (e.category === 'l1_reward') b.l1Earned += amt;
      else if (e.category === 'l2_reward') b.l2Earned += amt;
      else if (e.category === 'l3_reward') b.l3Earned += amt;
      else if (e.category === 'crossover_split') {
        b.crossoverEarned += amt;
        b.crossoverCount += 1;
      } else if (e.category === 'upline_recycle') {
        b.recycleEarned += amt;
        b.recyclePayoutCount += 1;
        if (e.notes?.includes('CROSSOVER')) b.crossoverCount += 1;
      } else if (e.category === 'downline_leader_reward') {
        b.leaderEarned += amt;
        b.leaderCount += 1;
      }

      if (e.sourceUserId != null && !b.earningBySourceId.has(e.sourceUserId)) {
        b.earningBySourceId.set(e.sourceUserId, e);
      } else if (e.sourceWallet) {
        const srcU = walletToUser.get(e.sourceWallet);
        if (srcU?.id != null && !b.earningBySourceId.has(srcU.id)) {
          b.earningBySourceId.set(srcU.id, e);
        }
      }
    }

    const bucket = tierBuckets.get(targetLevel)!;

    // Permanent direct members linked to this sponsor on targetLevel (ordered chronologically by ID)
    const directDownlines = allUsers
      .filter(
        (u) => u.sponsorId === user.id && u.id !== user.id && Boolean(u.activeLevels?.includes(targetLevel))
      )
      .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    const matrixDownlines = allUsers.filter(
      (u) => u.matrixParentId === user.id && u.sponsorId !== user.id && u.id !== user.id && Boolean(u.activeLevels?.includes(targetLevel))
    );

    // Every level auto-recycles when its capacity is filled (L1=3, L2=4, L3=5, L4=6, L5=7).
    // Once recycled, the active slot empties again to refill; the permanent member list stays intact.
    const capacity = cfg.slots;
    const totalDirectOnLevel = directDownlines.length;
    const autoCycles = Math.floor(totalDirectOnLevel / capacity);
    const storedCycles = Number(slotRecord.completedCycles || 0);
    const completedCycles = Math.max(storedCycles, autoCycles);
    const remainder = totalDirectOnLevel % capacity;
    const isManualRecycleEmpty = storedCycles > autoCycles && (!slotRecord.occupantIds || slotRecord.occupantIds.length === 0);
    const activeCycleUsers = isManualRecycleEmpty || remainder === 0
      ? []
      : directDownlines.slice(totalDirectOnLevel - remainder);
    const effectiveIds = activeCycleUsers.map((d) => d.id || 0).filter(Boolean);

    const occupants: any[] = [];
    effectiveIds.slice(0, capacity).forEach((occId, idx) => {
      const occupantUser = userMap.get(occId);
      const isDirect = occupantUser?.sponsorId === user.id;
      const isSpilloverAbove = !isDirect && occupantUser?.matrixParentId === user.id;
      const isReinvestSpot = idx === cfg.slots - 1 && cfg.slots > 1;
      const matchEarning = bucket.earningBySourceId.get(occId);
      const isCrossoverOcc = matchEarning?.category === 'crossover_split' || Boolean(matchEarning?.notes?.includes('CROSSOVER'));

      let placementType: 'direct' | 'spillover_above' | 'spillover_below' | 'reinvest' | 'crossover' = isCrossoverOcc
        ? 'crossover'
        : isDirect
        ? 'direct'
        : isSpilloverAbove
        ? 'spillover_above'
        : 'spillover_below';

      if (isReinvestSpot && !isCrossoverOcc && !isDirect && !isSpilloverAbove) {
        placementType = 'reinvest';
      }

      const txSig = matchEarning?.transactionSignature || occupantUser?.joinSignature || '';
      const trace = txSig ? buildTraceLegsForSignature(txSig, cfg.totalPackageFee) : { legs: [], totalAmount: 0 };

      occupants.push({
        position: idx + 1,
        userId: occId,
        wallet: maskOwnerWallet(occupantUser?.wallet),
        sponsorId: occupantUser?.sponsorId || null,
        matrixParentId: occupantUser?.matrixParentId || null,
        placementType,
        isRenewalSpot: isReinvestSpot,
        rewardEarned: matchEarning ? Number(matchEarning.amount) || 0 : 0,
        timestamp: matchEarning?.timestamp || occupantUser?.joinTime || '',
        txSignature: txSig,
        activeLevels: Array.isArray(occupantUser?.activeLevels) ? occupantUser.activeLevels : [],
        payoutTrace: trace.legs,
        payoutTraceTotal: trace.totalAmount,
      });
    });

    // Include any occupant source signatures too
    for (const occ of occupants) {
      if (occ.txSignature) userTouchingSigs.add(occ.txSignature);
    }

    // Build sorted list of signature metadata for targetLevel (FAST O(N) — only build full legs for the requested page!)
    const matchingSigMeta: Array<{ sig: string; ts: number; primary: EarningsRecord; sigEarnings: EarningsRecord[] }> = [];
    for (const sig of userTouchingSigs) {
      const sigEarnings = earningsBySig.get(sig);
      if (!sigEarnings || sigEarnings.length === 0) continue;
      if (resolveSigTier(sig, sigEarnings) !== targetLevel) continue;
      const primary = sigEarnings.find((e) => e.category !== 'system_fixed') || sigEarnings[0];
      const ts = new Date(primary.timestamp || 0).getTime() || 0;
      matchingSigMeta.push({ sig, ts, primary, sigEarnings });
    }
    matchingSigMeta.sort((a, b) => b.ts - a.ts);

    const totalTraceEvents = matchingSigMeta.length;
    const traceEvents = matchingSigMeta.slice(traceOffset, traceOffset + traceLimit).map(({ sig, primary, sigEarnings }) => {
      const sourceUser = walletToUser.get(primary.sourceWallet);
      const isRecycle = sigEarnings.some(
        (e) => e.category === 'upline_recycle' || e.category === 'downline_leader_reward'
      );
      const isCrossover = sigEarnings.some((e) => e.category === 'crossover_split');
      const userReceived = sigEarnings
        .filter((e) => e.wallet === user.wallet && e.category !== 'system_fixed' && e.category !== 'slot_fee_treasury')
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const userRoleRec = sigEarnings.find(
        (e) => e.wallet === user.wallet && e.category !== 'system_fixed' && e.category !== 'slot_fee_treasury'
      );
      const trace = buildTraceLegsForSignature(sig, cfg.totalPackageFee);

      return {
        id: sig,
        txSignature: sig,
        eventType: isRecycle ? 'recycle' : isCrossover ? 'crossover' : 'join',
        sourceUserId: primary.sourceUserId ?? sourceUser?.id ?? null,
        sourceWallet: maskOwnerWallet(primary.sourceWallet),
        sourceActiveLevels: Array.isArray(sourceUser?.activeLevels) ? sourceUser.activeLevels : [],
        timestamp: primary.timestamp,
        userReceived,
        userRole: userRoleRec ? roleForCategory(userRoleRec) : null,
        totalAmount: trace.totalAmount,
        legs: trace.legs,
      };
    });

    const filledCount = Math.min(occupants.length, capacity);
    const directPartnersCount = totalDirectOnLevel;
    const spilloverCount = matrixDownlines.length;
    const partnersCount = directPartnersCount;
    const overflowCount = 0;

    // Resolve Upline 1 & Upline 2
    let upline1: { id: number | null; wallet: string } | null = null;
    let upline2: { id: number | null; wallet: string } | null = null;

    if (user.sponsorId) {
      const u1 = userMap.get(user.sponsorId);
      if (u1) {
        upline1 = { id: u1.id || null, wallet: maskOwnerWallet(u1.wallet) };
        if (u1.sponsorId) {
          const u2 = userMap.get(u1.sponsorId);
          if (u2) upline2 = { id: u2.id || null, wallet: maskOwnerWallet(u2.wallet) };
        }
      }
    } else if (user.upline1) {
      const u1 = walletToUser.get(user.upline1);
      upline1 = { id: u1?.id || null, wallet: maskOwnerWallet(user.upline1) };
      if (user.upline2) {
        const u2 = walletToUser.get(user.upline2);
        upline2 = { id: u2?.id || null, wallet: maskOwnerWallet(user.upline2) };
      }
    }

    // Generate exact summary for all 5 tiers (auto-recycle every capacity fill)
    const allSlotsSummary = MATRIX_LEVELS_CONFIG.map((sc) => {
      const isLvlUnlocked = Boolean(user.activeLevels && user.activeLevels.includes(sc.level));
      const sRec = user.slotRecords?.[sc.level];
      const b = tierBuckets.get(sc.level)!;
      const lvlDirectCount = allUsers.filter(
        (u) => u.sponsorId === user.id && u.id !== user.id && Boolean(u.activeLevels?.includes(sc.level))
      ).length;
      const lvlAutoCycles = Math.floor(lvlDirectCount / sc.slots);
      const lvlCycles = Math.max(Number(sRec?.completedCycles || 0), lvlAutoCycles);

      return {
        level: sc.level,
        totalPackageFee: sc.totalPackageFee,
        directReward: sc.directReward,
        indirectReward: sc.indirectReward,
        thirdLineReward: sc.thirdLineReward,
        capacity: sc.slots,
        isUnlocked: isLvlUnlocked,
        completedCycles: lvlCycles,
        partnersCount: lvlDirectCount,
        totalEarned: b.totalEarned,
        crossoverCount: b.crossoverCount,
        crossoverEarned: b.crossoverEarned,
        recycleEarned: b.recycleEarned,
        leaderEarned: b.leaderEarned,
      };
    });

    res.json({
      success: true,
      slot: {
        level: targetLevel,
        config: cfg,
        isUnlocked,
        completedCycles,
        currentCycle: completedCycles + 1,
        capacity: cfg.slots,
        filledCount,
        partnersCount,
        directPartnersCount,
        spilloverCount,
        overflowCount,
        totalEarned: bucket.totalEarned,
        breakdown: {
          l1Earned: bucket.l1Earned,
          l2Earned: bucket.l2Earned,
          l3Earned: bucket.l3Earned,
          crossoverEarned: bucket.crossoverEarned,
          crossoverCount: bucket.crossoverCount,
          recycleEarned: bucket.recycleEarned,
          recyclePayoutCount: bucket.recyclePayoutCount,
          leaderEarned: bucket.leaderEarned,
          leaderCount: bucket.leaderCount,
          payoutCount: bucket.payoutCount,
        },
        occupants,
        treasuryWallet: TREASURY_WALLET,
        slotActivationFee: cfg.slotActivationFee,
      },
      traceEvents,
      tracePagination: {
        offset: traceOffset,
        limit: traceLimit,
        total: totalTraceEvents,
        hasMore: traceOffset + traceEvents.length < totalTraceEvents,
      },
      uplines: {
        upline1,
        upline2,
      },
      allSlotsSummary,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Audit Crossover Eligibility for a given level
app.get('/api/matrix/crossover-check', async (req: Request, res: Response) => {
  try {
    const wallet = req.query.wallet as string;
    const targetLevel = Number(req.query.level) || 2;

    if (!wallet) return res.status(400).json({ success: false, error: 'wallet required' });
    if (!Number.isInteger(targetLevel) || targetLevel < 2 || targetLevel > 5) {
      return res.status(400).json({ success: false, error: 'Tier must be between 2 and 5' });
    }

    const user = await db.getUser(wallet);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    if (user.activeLevels && user.activeLevels.includes(targetLevel)) {
      return res.status(409).json({
        success: false,
        error: `${getGrowthTier(targetLevel).name} is already active for this wallet.`,
      });
    }

    const missingPrereq = getMissingPrerequisiteTier(user.activeLevels, targetLevel);
    if (missingPrereq) {
      return res.status(400).json({
        success: false,
        error: `Unlock ${missingPrereq.name} first before unlocking ${getGrowthTier(targetLevel).name}.`,
        requiredLevel: missingPrereq.level,
      });
    }

    const u1 = user.upline1 ? await db.getUser(user.upline1) : null;
    const u2 = u1?.upline1 ? await db.getUser(u1.upline1) : null;
    const u3 = u2?.upline1 ? await db.getUser(u2.upline1) : null;

    const distribution = calculateMatrixLevelDistribution({
      level: targetLevel,
      payerWallet: wallet,
      upline1: u1 ? { wallet: u1.wallet, id: u1.id, activeLevels: u1.activeLevels || [1] } : null,
      upline2: u2 ? { wallet: u2.wallet, id: u2.id, activeLevels: u2.activeLevels || [1] } : null,
      upline3: u3 ? { wallet: u3.wallet, id: u3.id, activeLevels: u3.activeLevels || [1] } : null,
      treasuryWallet: TREASURY_WALLET,
      rootWallet: GENESIS_WALLET,
    });

    res.json({ success: true, distribution });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Shared verified handler for Matrix Tier activation/upgrade (Tiers 2-5)
const handleVerifiedLevelActivation = async (req: Request, res: Response) => {
  try {
    const { signature, wallet, level } = req.body;
    const targetLevel = Number(level);

    if (!signature || typeof signature !== 'string') {
      return res.status(400).json({ success: false, error: 'A confirmed on-chain transaction signature is required to unlock this tier.' });
    }
    if (!wallet || !isValidSolanaAddress(wallet)) {
      return res.status(400).json({ success: false, error: 'Valid Solana wallet address is required' });
    }
    if (!Number.isInteger(targetLevel) || targetLevel < 2 || targetLevel > 5) {
      return res.status(400).json({ success: false, error: 'Tier must be between 2 and 5' });
    }

    const cleanSig = signature.trim();
    if (inFlightSignatures.has(cleanSig)) {
      return res.status(409).json({ success: false, error: 'This transaction is currently being verified.' });
    }

    const isProcessed = await db.isSignatureProcessed(cleanSig);
    if (isProcessed) {
      return res.status(409).json({ success: false, error: 'This transaction signature has already been processed.' });
    }

    inFlightSignatures.add(cleanSig);
    try {

    const user = await db.getUser(wallet);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Wallet must be registered in AIQX first.' });
    }

    if (user.activeLevels && user.activeLevels.includes(targetLevel)) {
      return res.status(409).json({
        success: false,
        error: `${getGrowthTier(targetLevel).name} is already active for this wallet.`,
      });
    }

    const missingPrereq = getMissingPrerequisiteTier(user.activeLevels, targetLevel);
    if (missingPrereq) {
      return res.status(400).json({
        success: false,
        error: `Unlock ${missingPrereq.name} first before unlocking ${getGrowthTier(targetLevel).name}.`,
        requiredLevel: missingPrereq.level,
      });
    }

    const cfg = getMatrixLevelConfig(targetLevel);

    // 1. Resolve uplines and compute expected distribution BEFORE verification
    const u1 = user.upline1 ? await db.getUser(user.upline1) : null;
    const u2 = u1?.upline1 ? await db.getUser(u1.upline1) : null;
    const u3 = u2?.upline1 ? await db.getUser(u2.upline1) : null;

    const distribution = calculateMatrixLevelDistribution({
      level: targetLevel,
      payerWallet: wallet,
      upline1: u1 ? { wallet: u1.wallet, id: u1.id, activeLevels: u1.activeLevels || [1] } : null,
      upline2: u2 ? { wallet: u2.wallet, id: u2.id, activeLevels: u2.activeLevels || [1] } : null,
      upline3: u3 ? { wallet: u3.wallet, id: u3.id, activeLevels: u3.activeLevels || [1] } : null,
      treasuryWallet: TREASURY_WALLET,
      rootWallet: GENESIS_WALLET,
    });

    // 2. Verify real on-chain SPL transaction (mint, signer, exact Treasury fee, exact recipient amounts)
    const verification = await verifier.verifyLevelUpgradeTransaction({
      signature,
      payerWallet: wallet,
      expectedAmount: cfg.totalPackageFee,
      expectedDistribution: distribution,
    });

    if (!verification.success) {
      return res.status(400).json({ success: false, error: `Transaction verification failed: ${verification.error}` });
    }

    const nowIso = new Date().toISOString();

    // 3. Mark transaction as processed (idempotency lock)
    await db.recordProcessedTransaction({
      signature,
      senderWallet: wallet,
      amount: cfg.totalPackageFee,
      status: 'confirmed',
      createdAt: nowIso,
      type: 'slot_upgrade',
    });

    // 4. Record commission earnings
    const earningsToRecord: EarningsRecord[] = [];
    for (const r of distribution.recipients) {
      earningsToRecord.push({
        id: `${signature}_${r.tier}_${r.wallet.slice(0, 6)}`,
        wallet: r.wallet,
        sourceWallet: wallet,
        sourceUserId: user.id,
        level: targetLevel,
        amount: r.amount,
        transactionSignature: signature,
        timestamp: nowIso,
        category: r.isCrossover ? 'crossover_split' : (r.tier === 'direct' ? 'l1_reward' : r.tier === 'indirect' ? 'l2_reward' : 'l3_reward'),
        notes: `Matrix X Tier ${targetLevel} upgrade`,
      });
    }

    // 5. Record strict Treasury Slot Activation Fee
    earningsToRecord.push({
      id: `${signature}_treasury_slot_fee`,
      wallet: TREASURY_WALLET,
      sourceWallet: wallet,
      sourceUserId: user.id,
      level: targetLevel,
      amount: distribution.slotActivationFee,
      transactionSignature: signature,
      timestamp: nowIso,
      category: 'slot_fee_treasury',
      notes: `Strict Treasury Slot Activation Fee for Tier ${targetLevel}`,
    });

    await db.recordEarnings(earningsToRecord);

    // 6. Activate User Tier
    const updatedUser = await db.activateUserLevel(wallet, targetLevel);
    invalidateWalletBalanceCache(wallet, TOKEN_MINT);
    invalidatePlatformStatsCache();

    res.json({
      success: true,
      message: `Tier ${targetLevel} successfully activated on-chain!`,
      user: maskUserForPublicApi(updatedUser),
      distribution,
    });
    } finally {
      inFlightSignatures.delete(cleanSig);
    }
  } catch (err: any) {
    console.error('[API /matrix/activate-level] Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
};

// API: Activate Matrix Slot / Level Upgrade (Tiers 2-5)
app.post('/api/matrix/activate-level', handleVerifiedLevelActivation);

// API: Legacy alias — now enforces the exact same on-chain verification and tier range (2-5)
app.post('/api/matrix/upgrade-level', handleVerifiedLevelActivation);

// API: Preview exact Same-Level Slot Recycling distribution before wallet signing
app.get('/api/matrix/recycle-preview', async (req: Request, res: Response) => {
  try {
    const wallet = String(req.query.wallet || '');
    const targetLevel = Number(req.query.level) || 1;

    if (!wallet || !isValidSolanaAddress(wallet)) {
      return res.status(400).json({ success: false, error: 'Valid Solana wallet address is required' });
    }
    if (!Number.isInteger(targetLevel) || targetLevel < 1 || targetLevel > 5) {
      return res.status(400).json({ success: false, error: 'Tier must be between 1 and 5' });
    }

    const user = await db.getUser(wallet);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User wallet is not registered in AIQX' });
    }

    const allUsers = await db.getAllUsers();
    const distribution = calculateSlotRecyclingDistribution({
      level: targetLevel,
      recyclingUserWallet: wallet,
      allUsers,
      treasuryWallet: TREASURY_WALLET,
      rootWallet: GENESIS_WALLET,
    });

    res.json({ success: true, distribution });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Same-Level Slot Recycling (100 AIQX — strictly requires verified on-chain transaction)
// Split of this 100 AIQX:
// a) 50 AIQX to Eligible Upline (nearest qualified upline with same tier active via crossover)
// b) 10 AIQX to Treasury wallet (2SSHcFVHfiCdxYUyBwBWzULaAjQbixujKZCSKwwT8n1o)
// c) 40 AIQX to Top 3 Leaders in user's OWN downline (Rank 1: 20, Rank 2: 12, Rank 3: 8)
app.post('/api/matrix/recycle-slot', async (req: Request, res: Response) => {
  try {
    const { signature, wallet, level } = req.body;
    const targetLevel = Number(level) || 1;

    if (!signature || typeof signature !== 'string') {
      return res.status(400).json({ success: false, error: 'A confirmed on-chain transaction signature is required to recycle a slot.' });
    }
    if (!wallet || !isValidSolanaAddress(wallet)) {
      return res.status(400).json({ success: false, error: 'Valid Solana wallet address is required' });
    }
    if (!Number.isInteger(targetLevel) || targetLevel < 1 || targetLevel > 5) {
      return res.status(400).json({ success: false, error: 'Tier must be between 1 and 5' });
    }

    const cleanSig = signature.trim();
    if (inFlightSignatures.has(cleanSig)) {
      return res.status(409).json({ success: false, error: 'This transaction is currently being verified.' });
    }

    const isProcessed = await db.isSignatureProcessed(cleanSig);
    if (isProcessed) {
      return res.status(409).json({ success: false, error: 'This transaction signature has already been processed.' });
    }

    inFlightSignatures.add(cleanSig);
    try {

    const user = await db.getUser(wallet);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User wallet is not registered in AIQX' });
    }
    if (!user.activeLevels || !user.activeLevels.includes(targetLevel)) {
      return res.status(400).json({ success: false, error: `Tier ${targetLevel} is not active for this wallet.` });
    }

    const allUsers = await db.getAllUsers();
    const nowIso = new Date().toISOString();

    // Calculate exact expected distribution BEFORE verifying on-chain
    const recycleDist = calculateSlotRecyclingDistribution({
      level: targetLevel,
      recyclingUserWallet: wallet,
      allUsers,
      treasuryWallet: TREASURY_WALLET,
      rootWallet: GENESIS_WALLET,
    });

    const verification = await verifier.verifySlotRecycleTransaction({
      signature,
      recyclingWallet: wallet,
      expectedDistribution: recycleDist,
    });

    if (!verification.success) {
      return res.status(400).json({ success: false, error: `Recycle verification failed: ${verification.error}` });
    }

    await db.recordProcessedTransaction({
      signature,
      senderWallet: wallet,
      amount: recycleDist.totalRecycleFee,
      status: 'confirmed',
      createdAt: nowIso,
      type: 'slot_upgrade',
    });

    const earningsToRecord: EarningsRecord[] = [];

    // a) 50 AIQX to Eligible Upline (with Crossover)
    earningsToRecord.push({
      id: `${signature}_upline_recycle`,
      wallet: recycleDist.eligibleUpline.wallet,
      sourceWallet: wallet,
      sourceUserId: user.id,
      level: targetLevel,
      amount: recycleDist.eligibleUpline.amount,
      transactionSignature: signature,
      timestamp: nowIso,
      category: 'upline_recycle',
      notes: `Same-Level Slot Recycling (50 AIQX) from Member #${user.id} at Tier ${targetLevel}${recycleDist.eligibleUpline.isCrossover ? ' [CROSSOVER]' : ''}`,
    });

    // b) 10 AIQX to Protocol Treasury Wallet
    earningsToRecord.push({
      id: `${signature}_treasury_recycle`,
      wallet: TREASURY_WALLET,
      sourceWallet: wallet,
      sourceUserId: user.id,
      level: targetLevel,
      amount: recycleDist.treasury.amount,
      transactionSignature: signature,
      timestamp: nowIso,
      category: 'slot_fee_treasury',
      notes: `Protocol Treasury (10 AIQX) from Member #${user.id} Tier ${targetLevel} Slot Recycling`,
    });

    // c) 40 AIQX to Top 3 Leaders in user's OWN downline (20, 12, 8 AIQX)
    for (const leader of recycleDist.downlineLeaders) {
      earningsToRecord.push({
        id: `${signature}_leader_r${leader.rank}_${leader.wallet.slice(0, 6)}`,
        wallet: leader.wallet,
        sourceWallet: wallet,
        sourceUserId: user.id,
        level: targetLevel,
        amount: leader.amount,
        transactionSignature: signature,
        timestamp: nowIso,
        category: 'downline_leader_reward',
        notes: `Downline Leader Rank ${leader.rank} Reward (${leader.amount} AIQX) from Member #${user.id} Slot Recycling`,
      });
    }

    await db.recordEarnings(earningsToRecord);

    // Increment completedCycles, reset filledCount to 0, open NEW slot of SAME LEVEL
    const recycleResult = await db.recycleSlot(wallet, targetLevel);
    invalidateWalletBalanceCache(wallet, TOKEN_MINT);
    invalidatePlatformStatsCache();

    res.json({
      success: true,
      message: `Tier ${targetLevel} slot successfully recycled on-chain! New cycle #${recycleResult.cycle} opened.`,
      distribution: recycleDist,
      user: maskUserForPublicApi(recycleResult.user),
      cycle: recycleResult.cycle,
    });
    } finally {
      inFlightSignatures.delete(cleanSig);
    }
  } catch (err: any) {
    console.error('[API /matrix/recycle-slot] Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Query Top 3 Downline Leaders for a user (to preview who receives the 40 AIQX)
app.get('/api/matrix/downline-leaders/:walletOrId', async (req: Request, res: Response) => {
  try {
    const walletOrId = req.params.walletOrId;
    const user = await db.getUserByWalletOrId(walletOrId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const allUsers = await db.getAllUsers();
    const leaders = getTop3DownlineLeaders(user.wallet, allUsers, GENESIS_WALLET);

    res.json({
      success: true,
      user: { id: user.id, wallet: maskOwnerWallet(user.wallet) },
      leaders: leaders.map((l) => ({ ...l, wallet: maskOwnerWallet(l.wallet) })),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Contribute to Earn List
app.get('/api/contribute/list', async (req: Request, res: Response) => {
  try {
    const list = await db.getContributions();
    res.json({ success: true, contributions: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Submit Community Contribution
app.post('/api/contribute/submit', async (req: Request, res: Response) => {
  try {
    const { title, category, description, proofUrl, requestedRewardAiqx, contributorWallet } = req.body;

    if (!title || !category || !description || !contributorWallet) {
      return res.status(400).json({ success: false, error: 'All contribution fields are required' });
    }

    if (!isValidSolanaAddress(contributorWallet)) {
      return res.status(400).json({ success: false, error: 'Invalid Solana contributor wallet address' });
    }

    let safeProofUrl = '';
    if (proofUrl && String(proofUrl).trim()) {
      try {
        const parsed = new URL(String(proofUrl).trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return res.status(400).json({ success: false, error: 'Proof URL must start with http:// or https://' });
        }
        safeProofUrl = parsed.toString().slice(0, 200);
      } catch {
        return res.status(400).json({ success: false, error: 'Proof URL is not a valid web address' });
      }
    }

    const cleanTitle = String(title).trim();
    const cleanDesc = String(description).trim();
    if (!cleanTitle || !cleanDesc) {
      return res.status(400).json({ success: false, error: 'Title and description cannot be empty.' });
    }
    if (typeof category !== 'string' || !ALLOWED_CONTRIBUTION_CATEGORIES.has(category)) {
      return res.status(400).json({ success: false, error: 'Invalid contribution category.' });
    }

    const contributor = await db.getUser(contributorWallet);
    const newContrib: ContributionRecord = {
      id: `contrib_${Date.now()}`,
      title: cleanTitle.slice(0, 100),
      category: category as ContributionRecord['category'],
      description: cleanDesc.slice(0, 1000),
      proofUrl: safeProofUrl,
      requestedRewardAiqx: Math.min(Math.max(Number(requestedRewardAiqx) || 100, 50), 50000),
      contributorWallet,
      contributorUserId: contributor?.id,
      status: 'submitted',
      submittedAt: new Date().toISOString(),
    };

    await db.createContribution(newContrib);
    invalidatePlatformStatsCache();
    res.json({ success: true, contribution: newContrib, message: 'Contribution submitted for transparent verification.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Real Market Data Caching (prevents upstream throttling while never serving fake numbers)
const SOL_MINT_ADDR = 'So11111111111111111111111111111111111111112';
const DEFAULT_POOL_ADDR = 'tgebkH9eawFvAuajburyZUYfDVRgfpfLEkEa6ze3rwu';

let poolCache: { data: any; timestamp: number } | null = null;
let solPriceCache: { price: number; timestamp: number } | null = null;
let tokenSupplyCache: { supply: number; timestamp: number } | null = null;
let tokenDetailsCache: { data: any; timestamp: number } | null = null;
let liquidityCache = new Map<string, { data: any[]; timestamp: number }>();
const ohlcvCache = new Map<string, { data: any; timestamp: number }>();
let geckoCooldownUntil = 0;
let tradesCache: { data: any; timestamp: number } | null = null;

async function fetchJsonWithTimeout(url: string, init?: RequestInit, timeoutMs = 8000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRealSolPriceUsd(): Promise<number | null> {
  const now = Date.now();
  if (solPriceCache && now - solPriceCache.timestamp < 30000) {
    return solPriceCache.price;
  }

  // Primary: Raydium v3 Mint Price API
  try {
    const r = await fetchJsonWithTimeout(
      `https://api-v3.raydium.io/mint/price?mints=${SOL_MINT_ADDR}`,
      { headers: { Accept: 'application/json' } }
    );
    if (r.ok) {
      const json = await r.json();
      const val = parseFloat(json?.data?.[SOL_MINT_ADDR]);
      if (Number.isFinite(val) && val > 0) {
        solPriceCache = { price: val, timestamp: now };
        return val;
      }
    }
  } catch (err) {
    console.warn('[fetchRealSolPriceUsd] Raydium error:', err);
  }

  // Secondary: Jupiter v3 Price API
  try {
    const r = await fetchJsonWithTimeout(
      `https://lite-api.jup.ag/price/v3?ids=${SOL_MINT_ADDR}`,
      { headers: { Accept: 'application/json' } }
    );
    if (r.ok) {
      const json = await r.json();
      const val = Number(json?.[SOL_MINT_ADDR]?.usdPrice);
      if (Number.isFinite(val) && val > 0) {
        solPriceCache = { price: val, timestamp: now };
        return val;
      }
    }
  } catch (err) {
    console.warn('[fetchRealSolPriceUsd] Jupiter error:', err);
  }

  // Tertiary: CoinGecko Simple Price
  try {
    const r = await fetchJsonWithTimeout(
      'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd',
      { headers: { Accept: 'application/json' } }
    );
    if (r.ok) {
      const json = await r.json();
      const val = Number(json?.solana?.usd);
      if (Number.isFinite(val) && val > 0) {
        solPriceCache = { price: val, timestamp: now };
        return val;
      }
    }
  } catch (err) {
    console.warn('[fetchRealSolPriceUsd] CoinGecko error:', err);
  }

  return solPriceCache?.price ?? null;
}

async function fetchRealTokenSupply(): Promise<number | null> {
  const now = Date.now();
  if (tokenSupplyCache && now - tokenSupplyCache.timestamp < 10 * 60 * 1000) {
    return tokenSupplyCache.supply;
  }

  try {
    const json = await callRpcMethod('getTokenSupply', [TOKEN_MINT], 1);
    const uiAmount = Number(json?.result?.value?.uiAmount);
    if (!json.error && Number.isFinite(uiAmount) && uiAmount > 0) {
      tokenSupplyCache = { supply: uiAmount, timestamp: now };
      return uiAmount;
    }
  } catch (err) {
    console.warn('[fetchRealTokenSupply] Solana RPC error:', err);
  }

  return tokenSupplyCache?.supply ?? null;
}

async function fetchRealLiquidityHistory(poolAddress: string): Promise<Array<{ time: number; liquidity: number }>> {
  const now = Date.now();
  const cached = liquidityCache.get(poolAddress);
  if (cached && now - cached.timestamp < 5 * 60 * 1000) {
    return cached.data;
  }

  try {
    const r = await fetchJsonWithTimeout(
      `https://api-v3.raydium.io/pools/line/liquidity?id=${encodeURIComponent(poolAddress)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (r.ok) {
      const json = await r.json();
      const line = json?.data?.line;
      if (Array.isArray(line)) {
        const cleaned = line
          .map((p: any) => ({
            time: Number(p?.time),
            liquidity: Number(p?.liquidity),
          }))
          .filter((p: { time: number; liquidity: number }) => Number.isFinite(p.time) && Number.isFinite(p.liquidity))
          .sort((a: { time: number }, b: { time: number }) => a.time - b.time);
        liquidityCache.set(poolAddress, { data: cleaned, timestamp: now });
        return cleaned;
      }
    }
  } catch (err) {
    console.warn('[fetchRealLiquidityHistory] Raydium error:', err);
  }

  return cached?.data ?? [];
}

// API: Real On-Chain Token Details (10m cache + CDN headers + stale fallback)
app.get('/api/token/details', async (_req: Request, res: Response) => {
  const now = Date.now();
  const forceRefresh = _req.query.refresh === '1';
  if (!forceRefresh && tokenDetailsCache && now - tokenDetailsCache.timestamp < 10 * 60 * 1000) {
    res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=600');
    return res.json(tokenDetailsCache.data);
  }

  try {
    res.setHeader(
      'Cache-Control',
      forceRefresh ? 'no-store' : 'public, max-age=120, s-maxage=300, stale-while-revalidate=600'
    );
    const rpcPromise = callRpcMethod('getAccountInfo', [TOKEN_MINT, { encoding: 'jsonParsed' }], 1).catch(
      () => null
    );
    const rayPromise = fetchJsonWithTimeout(
      `https://api-v3.raydium.io/mint/ids?mints=${encodeURIComponent(TOKEN_MINT)}`,
      { headers: { Accept: 'application/json' } },
      6000
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    const gtPromise =
      now >= geckoCooldownUntil
        ? fetchJsonWithTimeout(
            `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${encodeURIComponent(TOKEN_MINT)}/info`,
            { headers: { Accept: 'application/json' } },
            6000
          )
            .then(async (r) => {
              if (r.status === 429) {
                geckoCooldownUntil = Date.now() + 90000;
                return null;
              }
              return r.ok ? r.json() : null;
            })
            .catch(() => null)
        : Promise.resolve(null);

    const [rpcRes, rayJson, gtJson] = await Promise.all([rpcPromise, rayPromise, gtPromise]);

    const accountVal = rpcRes?.result?.value || null;
    const parsedInfo = accountVal?.data?.parsed?.info || null;
    const rawProgram = typeof accountVal?.data?.program === 'string' ? accountVal.data.program : null;
    const programOwner = typeof accountVal?.owner === 'string' ? accountVal.owner : null;
    const accountSpace = Number.isFinite(Number(accountVal?.space)) ? Number(accountVal.space) : null;

    const decimals = Number.isFinite(Number(parsedInfo?.decimals))
      ? Number(parsedInfo.decimals)
      : Number.isFinite(Number(rayJson?.data?.[0]?.decimals))
      ? Number(rayJson.data[0].decimals)
      : Number.isFinite(Number(gtJson?.data?.attributes?.decimals))
      ? Number(gtJson.data.attributes.decimals)
      : null;

    const rawSupply =
      typeof parsedInfo?.supply === 'string' && /^\d+$/.test(parsedInfo.supply)
        ? parsedInfo.supply
        : null;

    const totalSupply =
      rawSupply !== null && decimals !== null
        ? Number(BigInt(rawSupply)) / 10 ** decimals
        : tokenSupplyCache?.supply ?? null;

    if (totalSupply !== null && Number.isFinite(totalSupply) && totalSupply > 0) {
      tokenSupplyCache = { supply: totalSupply, timestamp: now };
    }

    const rayMint = Array.isArray(rayJson?.data) ? rayJson.data[0] : null;
    const gtAttr = gtJson?.data?.attributes || null;

    const tokenStandard =
      rawProgram === 'spl-token-2022' || programOwner === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
        ? 'Token-2022'
        : rawProgram === 'spl-token' || programOwner === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
        ? 'SPL Token'
        : null;

    const dist = gtAttr?.holders?.distribution_percentage || null;
    const holderDistribution =
      dist &&
      Number.isFinite(parseFloat(dist.top_10)) &&
      Number.isFinite(parseFloat(dist['11_20'])) &&
      Number.isFinite(parseFloat(dist['21_40'])) &&
      Number.isFinite(parseFloat(dist.rest))
        ? {
            top10: parseFloat(dist.top_10),
            rank11To20: parseFloat(dist['11_20']),
            rank21To40: parseFloat(dist['21_40']),
            others: parseFloat(dist.rest),
          }
        : null;

    const websites: string[] = Array.isArray(gtAttr?.websites)
      ? gtAttr.websites.filter(
          (w: unknown): w is string => typeof w === 'string' && /^https?:\/\//i.test(w)
        )
      : [];

    const payload = {
      success: true,
      mint: TOKEN_MINT,
      name: (typeof gtAttr?.name === 'string' && gtAttr.name.trim()) || (typeof rayMint?.name === 'string' && rayMint.name.trim()) || 'AIQX',
      symbol: (typeof gtAttr?.symbol === 'string' && gtAttr.symbol.trim()) || (typeof rayMint?.symbol === 'string' && rayMint.symbol.trim()) || 'AIQX',
      description:
        typeof gtAttr?.description === 'string' && gtAttr.description.trim()
          ? gtAttr.description.trim()
          : tokenDetailsCache?.data?.description ?? null,
      logoUrl:
        (typeof rayMint?.logoURI === 'string' && rayMint.logoURI) ||
        (typeof gtAttr?.image_url === 'string' && gtAttr.image_url) ||
        tokenDetailsCache?.data?.logoUrl ||
        null,
      network: 'Solana Mainnet',
      tokenStandard: tokenStandard || tokenDetailsCache?.data?.tokenStandard || 'SPL Token',
      programId: programOwner || (typeof rayMint?.programId === 'string' ? rayMint.programId : null) || tokenDetailsCache?.data?.programId || null,
      decimals: decimals ?? tokenDetailsCache?.data?.decimals ?? null,
      totalSupply: totalSupply ?? tokenDetailsCache?.data?.totalSupply ?? null,
      rawSupply: rawSupply ?? tokenDetailsCache?.data?.rawSupply ?? null,
      isInitialized:
        typeof parsedInfo?.isInitialized === 'boolean'
          ? parsedInfo.isInitialized
          : tokenDetailsCache?.data?.isInitialized ?? null,
      accountSpace: accountSpace ?? tokenDetailsCache?.data?.accountSpace ?? null,
      mintAuthority:
        parsedInfo !== null
          ? parsedInfo.mintAuthority ?? null
          : gtAttr?.mint_authority === 'no'
          ? null
          : tokenDetailsCache?.data?.mintAuthority ?? undefined,
      freezeAuthority:
        parsedInfo !== null
          ? parsedInfo.freezeAuthority ?? null
          : gtAttr?.freeze_authority === 'no'
          ? null
          : tokenDetailsCache?.data?.freezeAuthority ?? undefined,
      creatorAddress:
        typeof gtAttr?.developer_address === 'string' && gtAttr.developer_address.trim()
          ? gtAttr.developer_address.trim()
          : tokenDetailsCache?.data?.creatorAddress ?? null,
      holdersCount: Number.isFinite(Number(gtAttr?.holders?.count))
        ? Number(gtAttr.holders.count)
        : tokenDetailsCache?.data?.holdersCount ?? null,
      holdersUpdatedAt:
        typeof gtAttr?.holders?.last_updated === 'string'
          ? gtAttr.holders.last_updated
          : tokenDetailsCache?.data?.holdersUpdatedAt ?? null,
      holderDistribution: holderDistribution ?? tokenDetailsCache?.data?.holderDistribution ?? null,
      websites: websites.length > 0 ? websites : tokenDetailsCache?.data?.websites ?? [],
      twitterHandle:
        typeof gtAttr?.twitter_handle === 'string' && gtAttr.twitter_handle.trim()
          ? gtAttr.twitter_handle.trim()
          : tokenDetailsCache?.data?.twitterHandle ?? null,
      telegramHandle:
        typeof gtAttr?.telegram_handle === 'string' && gtAttr.telegram_handle.trim()
          ? gtAttr.telegram_handle.trim()
          : tokenDetailsCache?.data?.telegramHandle ?? null,
      discordUrl:
        typeof gtAttr?.discord_url === 'string' && /^https?:\/\//i.test(gtAttr.discord_url)
          ? gtAttr.discord_url
          : tokenDetailsCache?.data?.discordUrl ?? null,
      updatedAt: now,
    };

    tokenDetailsCache = { data: payload, timestamp: now };
    return res.json(payload);
  } catch (err: any) {
    console.warn('[API /token/details] Error:', err);
    if (tokenDetailsCache) {
      return res.json(tokenDetailsCache.data);
    }
    return res.status(500).json({ success: false, error: 'Unable to load on-chain token details.' });
  }
});

// API: Real On-Chain Pool Data (45s cache + CDN headers + single-flight)
app.get('/api/market/pool', async (req: Request, res: Response) => {
  const poolAddress = ((req.query.pool as string) || DEFAULT_POOL_ADDR).trim();
  const now = Date.now();

  if (poolCache && poolCache.data?.poolAddress === poolAddress && now - poolCache.timestamp < 45_000) {
    res.setHeader('Cache-Control', 'public, max-age=20, s-maxage=45, stale-while-revalidate=90');
    return res.json(poolCache.data);
  }

  const fetchPoolPayload = async () => {
    const innerNow = Date.now();
    if (poolCache && poolCache.data?.poolAddress === poolAddress && innerNow - poolCache.timestamp < 45_000) {
      return poolCache.data;
    }

  // Primary: Raydium v3 Pool Info + Real SOL Price + Real On-Chain Token Supply
  try {
    const [poolRes, solPriceUsd, totalSupply] = await Promise.all([
      fetchJsonWithTimeout(
        `https://api-v3.raydium.io/pools/info/ids?ids=${encodeURIComponent(poolAddress)}`,
        { headers: { Accept: 'application/json' } }
      ),
      fetchRealSolPriceUsd(),
      fetchRealTokenSupply(),
    ]);

    if (poolRes.ok) {
      const json = await poolRes.json();
      const pool = Array.isArray(json?.data) ? json.data[0] : null;
      if (pool && solPriceUsd && solPriceUsd > 0) {
        const mintAIsSol = pool.mintA?.address === SOL_MINT_ADDR;
        const mintAmountSol = Number(mintAIsSol ? pool.mintAmountA : pool.mintAmountB);
        const mintAmountAiqx = Number(mintAIsSol ? pool.mintAmountB : pool.mintAmountA);
        const rawPrice = Number(pool.price); // mintB per mintA

        const aiqxPerSol = mintAIsSol
          ? (Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : mintAmountAiqx / mintAmountSol)
          : (Number.isFinite(rawPrice) && rawPrice > 0 ? 1 / rawPrice : mintAmountAiqx / mintAmountSol);

        if (Number.isFinite(aiqxPerSol) && aiqxPerSol > 0) {
          const baseTokenPriceSol = 1 / aiqxPerSol;
          const baseTokenPriceUsd = solPriceUsd / aiqxPerSol;
          const reserveUsd = Number.isFinite(Number(pool.tvl)) ? Number(pool.tvl) : mintAmountSol * solPriceUsd * 2;
          const volume24hUsd = Number.isFinite(Number(pool.day?.volume)) ? Number(pool.day.volume) : 0;
          const fdvUsd = totalSupply ? totalSupply * baseTokenPriceUsd : null;
          const feeRate = Number.isFinite(Number(pool.feeRate)) ? Number(pool.feeRate) : null;
          const burnPercent = Number.isFinite(Number(pool.burnPercent)) ? Number(pool.burnPercent) : null;

          // Only pull priceChange24h from GeckoTerminal if not in cooldown
          let priceChange24h: number | null = null;
          if (now >= geckoCooldownUntil) {
            try {
              const gtRes = await fetchJsonWithTimeout(
                `https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(poolAddress)}`,
                { headers: { Accept: 'application/json' } },
                4000
              );
              if (gtRes.status === 429) {
                geckoCooldownUntil = now + 90000;
              } else if (gtRes.ok) {
                const gtJson = await gtRes.json();
                const h24 = gtJson?.data?.attributes?.price_change_percentage?.h24;
                if (h24 !== undefined && h24 !== null && Number.isFinite(parseFloat(h24))) {
                  priceChange24h = parseFloat(h24);
                }
              }
            } catch {
              // Optional enrichment only; leave null if unavailable
            }
          }

          const formatted = {
            success: true,
            source: 'raydium',
            poolAddress: pool.id || poolAddress,
            name: 'AIQX / SOL',
            baseTokenPriceUsd,
            baseTokenPriceSol,
            solPriceUsd,
            aiqxPerSol,
            fdvUsd,
            reserveUsd,
            priceChange24h,
            volume24hUsd,
            mintAmountSol: Number.isFinite(mintAmountSol) ? mintAmountSol : null,
            mintAmountAiqx: Number.isFinite(mintAmountAiqx) ? mintAmountAiqx : null,
            feeRate,
            burnPercent,
            totalSupply,
            timestamp: now,
          };
          poolCache = { data: formatted, timestamp: now };
          return formatted;
        }
      }
    }
  } catch (err) {
    console.warn('[API /market/pool] Raydium error:', err);
  }

  // Secondary: GeckoTerminal live endpoint (only if not in cooldown)
  if (now >= geckoCooldownUntil) {
    try {
      const response = await fetchJsonWithTimeout(
        `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${TOKEN_MINT}/pools`,
        { headers: { Accept: 'application/json' } }
      );

      if (response.status === 429) {
        geckoCooldownUntil = now + 90000;
      } else if (response.ok) {
        const json = await response.json();
        if (json?.data?.length > 0) {
          const primaryPool = json.data[0];
          const attr = primaryPool.attributes;
          const baseTokenPriceUsd = parseFloat(attr.base_token_price_usd);
          const baseTokenPriceSol = parseFloat(attr.base_token_price_native_currency);
          const solPriceUsd = parseFloat(attr.quote_token_price_usd);
          const aiqxPerSol = parseFloat(attr.quote_token_price_base_token);

          if (Number.isFinite(baseTokenPriceUsd) && Number.isFinite(aiqxPerSol) && aiqxPerSol > 0) {
            const formatted = {
              success: true,
              source: 'geckoterminal',
              poolAddress: attr.address || primaryPool.id.replace('solana_', ''),
              name: attr.name || 'AIQX / SOL',
              baseTokenPriceUsd,
              baseTokenPriceSol: Number.isFinite(baseTokenPriceSol) ? baseTokenPriceSol : 1 / aiqxPerSol,
              solPriceUsd: Number.isFinite(solPriceUsd) ? solPriceUsd : 0,
              aiqxPerSol,
              fdvUsd: Number.isFinite(parseFloat(attr.fdv_usd)) ? parseFloat(attr.fdv_usd) : null,
              reserveUsd: Number.isFinite(parseFloat(attr.reserve_in_usd)) ? parseFloat(attr.reserve_in_usd) : 0,
              priceChange24h:
                attr.price_change_percentage?.h24 !== undefined &&
                Number.isFinite(parseFloat(attr.price_change_percentage.h24))
                  ? parseFloat(attr.price_change_percentage.h24)
                  : null,
              volume24hUsd: Number.isFinite(parseFloat(attr.volume_usd?.h24)) ? parseFloat(attr.volume_usd.h24) : 0,
              mintAmountSol: null,
              mintAmountAiqx: null,
              feeRate: null,
              burnPercent: null,
              totalSupply: null,
              timestamp: now,
            };
            poolCache = { data: formatted, timestamp: now };
            return formatted;
          }
        }
      }
    } catch (err) {
      console.warn('[API /market/pool] GeckoTerminal error:', err);
    }
  }

  // Last-known REAL cached data only (never fabricate fake numbers)
  if (poolCache) {
    return { ...poolCache.data, cached: true };
  }

  return null;
  };

  const result = await runSingleFlight(`pool:${poolAddress}`, fetchPoolPayload);
  if (result) {
    res.setHeader('Cache-Control', 'public, max-age=20, s-maxage=45, stale-while-revalidate=90');
    return res.json(result);
  }

  return res.status(503).json({
    success: false,
    error: 'Live market data temporarily unavailable. Please retry shortly.',
  });
});

// API: Real 30-day Raydium Liquidity History
app.get('/api/market/liquidity-history', async (req: Request, res: Response) => {
  const poolAddress = ((req.query.pool as string) || DEFAULT_POOL_ADDR).trim();
  if (!isValidSolanaAddress(poolAddress)) {
    return res.status(400).json({ success: false, points: [], error: 'Invalid pool address.' });
  }
  const points = await fetchRealLiquidityHistory(poolAddress);
  if (points.length > 0) {
    return res.json({
      success: true,
      source: 'raydium',
      points,
      timestamp: Date.now(),
    });
  }
  return res.status(503).json({
    success: false,
    points: [],
    error: 'Liquidity history unavailable.',
  });
});

// API: Real OHLCV Chart Data (OKX Web3 DEX primary, GeckoTerminal secondary — NO synthetic fallback)
app.get('/api/market/ohlcv', async (req: Request, res: Response) => {
  const rawTimeframe = String(req.query.timeframe || 'day').trim();
  const timeframe = ALLOWED_OHLCV_TIMEFRAMES.has(rawTimeframe) ? rawTimeframe : 'day';
  const aggregate = String(Math.min(60, Math.max(1, Math.floor(Number(req.query.aggregate) || 1))));
  const limit = Math.min(300, Math.max(10, Number(req.query.limit) || 300));
  const currency = (req.query.currency as string) === 'sol' ? 'sol' : 'usd';
  const poolAddress = ((req.query.pool as string) || DEFAULT_POOL_ADDR).trim();
  const tokenAddress = ((req.query.token as string) || TOKEN_MINT).trim();
  if (!isValidSolanaAddress(poolAddress) || !isValidSolanaAddress(tokenAddress)) {
    return res.status(400).json({ success: false, ohlcv: [], error: 'Invalid pool or token address.' });
  }
  const cacheKey = `okx_${tokenAddress}_${timeframe}_${aggregate}_${currency}_${limit}`;

  const now = Date.now();
  const cached = ohlcvCache.get(cacheKey);
  if (cached && now - cached.timestamp < 120000) {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=240');
    return res.json(cached.data);
  }
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=240');

  // Map requested timeframe to OKX Web3 DEX bar values
  const okxBarMap: Record<string, string> = {
    'minute_1': '1m',
    'minute_5': '5m',
    'minute_15': '15m',
    'hour_1': '1H',
    'hour_4': '4H',
    'day_1': '1D',
    'week_1': '1W',
  };
  const okxBar = okxBarMap[`${timeframe}_${aggregate}`] || '1D';

  // Primary: OKX Web3 DEX public candles API (chainIndex=501 for Solana, returns real on-chain USD trades)
  try {
    const [okxRes, solPriceUsd] = await Promise.all([
      fetchJsonWithTimeout(
        `https://web3.okx.com/api/v5/dex/market/candles?chainIndex=501&tokenContractAddress=${encodeURIComponent(tokenAddress)}&bar=${encodeURIComponent(okxBar)}&limit=${limit}`,
        { headers: { Accept: 'application/json' } },
        10000
      ),
      currency === 'sol' ? fetchRealSolPriceUsd() : Promise.resolve(1),
    ]);

    if (okxRes.ok && solPriceUsd && solPriceUsd > 0) {
      const json = await okxRes.json();
      const rows = json?.data;
      if (json?.code === '0' && Array.isArray(rows) && rows.length > 0) {
        const divisor = currency === 'sol' ? solPriceUsd : 1;
        const ohlcvList: number[][] = [];

        for (const row of rows) {
          // OKX format: [tsMs, openUsd, highUsd, lowUsd, closeUsd, volToken, volUsd, confirm]
          const tsSec = Math.floor(Number(row[0]) / 1000);
          const open = Number(row[1]) / divisor;
          const high = Number(row[2]) / divisor;
          const low = Number(row[3]) / divisor;
          const close = Number(row[4]) / divisor;
          const volUsd = Number(row[6] || 0);
          const volume = currency === 'sol' ? volUsd / divisor : volUsd;

          if (
            Number.isFinite(tsSec) &&
            open > 0 &&
            high > 0 &&
            low > 0 &&
            close > 0 &&
            [open, high, low, close].every(Number.isFinite)
          ) {
            ohlcvList.push([tsSec, open, high, low, close, Math.max(0, volume)]);
          }
        }

        if (ohlcvList.length > 0) {
          ohlcvList.sort((a, b) => a[0] - b[0]);
          const result = {
            success: true,
            source: 'okx_dex',
            currency,
            ohlcv: ohlcvList,
            timestamp: now,
          };
          if (ohlcvCache.size >= MAX_MARKET_CACHE_ENTRIES) {
            const oldestKey = ohlcvCache.keys().next().value;
            if (oldestKey) ohlcvCache.delete(oldestKey);
          }
          ohlcvCache.set(cacheKey, { data: result, timestamp: now });
          return res.json(result);
        }
      }
    }
  } catch (err) {
    console.warn('[API /market/ohlcv] OKX Web3 DEX error:', err);
  }

  // Secondary: GeckoTerminal live endpoint with include_empty_intervals=true (only if not in cooldown)
  if (now >= geckoCooldownUntil) {
    try {
      const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/${encodeURIComponent(timeframe)}?aggregate=${encodeURIComponent(aggregate)}&limit=${encodeURIComponent(limit)}&currency=${currency === 'sol' ? 'token' : 'usd'}&include_empty_intervals=true`;
      const response = await fetchJsonWithTimeout(url, { headers: { Accept: 'application/json' } });

      if (response.status === 429) {
        geckoCooldownUntil = now + 90000;
      } else if (response.ok) {
        const json = await response.json();
        const ohlcvList = json?.data?.attributes?.ohlcv_list;
        if (Array.isArray(ohlcvList) && ohlcvList.length > 0) {
          const result = {
            success: true,
            source: 'geckoterminal',
            currency,
            ohlcv: ohlcvList,
            timestamp: now,
          };
          ohlcvCache.set(cacheKey, { data: result, timestamp: now });
          return res.json(result);
        }
      }
    } catch (err) {
      console.warn('[API /market/ohlcv] GeckoTerminal error:', err);
    }
  }

  if (cached) {
    return res.json({ ...cached.data, cached: true });
  }

  // Return real Raydium 30-day liquidity history alongside the honest unavailable status (never fake candles)
  const liquidityHistory = await fetchRealLiquidityHistory(poolAddress);
  return res.json({
    success: false,
    ohlcv: [],
    liquidityHistory,
    rateLimited: now < geckoCooldownUntil,
    error: now < geckoCooldownUntil
      ? 'Candle feed is temporarily rate-limited.'
      : 'No candle data returned for this timeframe.',
  });
});

// API: Real Pool Trades (never fabricates rows)
app.get('/api/market/trades', async (req: Request, res: Response) => {
  const poolAddress = ((req.query.pool as string) || DEFAULT_POOL_ADDR).trim();
  if (!isValidSolanaAddress(poolAddress)) {
    return res.status(400).json({ success: false, trades: [], error: 'Invalid pool address.' });
  }
  const now = Date.now();
  if (tradesCache && now - tradesCache.timestamp < 60000) {
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=120');
    return res.json(tradesCache.data);
  }
  res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=120');

  if (now >= geckoCooldownUntil) {
    try {
      const response = await fetchJsonWithTimeout(
        `https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(poolAddress)}/trades`,
        { headers: { Accept: 'application/json' } }
      );
      if (response.status === 429) {
        geckoCooldownUntil = now + 90000;
      } else if (response.ok) {
        const json = await response.json();
        const trades = (json.data || []).map((t: any) => ({
          id: t.id,
          type: t.attributes?.kind || 'buy',
          priceUsd: parseFloat(t.attributes?.price_in_usd || '0'),
          volumeUsd: parseFloat(t.attributes?.volume_in_usd || '0'),
          fromTokenAmount: parseFloat(t.attributes?.from_token_amount || '0'),
          toTokenAmount: parseFloat(t.attributes?.to_token_amount || '0'),
          txHash: t.attributes?.tx_hash || '',
          timestamp: t.attributes?.block_timestamp || '',
        }));
        tradesCache = { data: { success: true, trades }, timestamp: now };
        return res.json(tradesCache.data);
      }
    } catch (err) {
      console.warn('[API /market/trades] Error:', err);
    }
  }

  if (tradesCache) {
    return res.json({ ...tradesCache.data, cached: true });
  }

  return res.json({ success: false, trades: [], error: 'Recent trades temporarily unavailable.' });
});

// API: Resolve Referral Hierarchy & Distribution (supports numeric ID like ?ref=2 and wallet)
app.get('/api/referral/resolve', async (req: Request, res: Response) => {
  try {
    const referralParam = (req.query.referral as string)?.trim();
    const joiningWallet = (req.query.joining as string)?.trim();

    if (!referralParam) {
      return res.status(400).json({ success: false, error: 'referral parameter (ID or wallet address) is required' });
    }

    const refUser = await db.getUserByWalletOrId(referralParam);
    if (!refUser) {
      return res.status(404).json({
        success: false,
        error: `Referral sponsor (${referralParam}) is not registered in AIQX. Please verify the sponsor ID/address or use Genesis sponsor ID 1.`,
      });
    }

    // Check joining wallet conditions if provided
    let isExisting = false;
    if (joiningWallet && isValidSolanaAddress(joiningWallet)) {
      const existing = await db.getUser(joiningWallet);
      isExisting = Boolean(existing);
      if (isExisting) {
        return res.status(400).json({
          success: false,
          error: 'This wallet is already registered in AIQX Matrix.',
          isExistingUser: true,
          existingUser: existing ? maskUserForPublicApi(existing) : undefined,
        });
      }
      if (joiningWallet === refUser.wallet) {
        return res.status(400).json({
          success: false,
          error: 'Self-referral is strictly prohibited. Enter your sponsor’s ID or wallet.',
        });
      }
    }

    const hierarchy = {
      upline1: refUser.wallet,
      upline2: refUser.upline1,
      upline3: refUser.upline2,
    };

    // Calculate level 1 distribution (Mechanism 1: Treasury gets 0 AIQX)
    const distribution = calculateDistribution(
      hierarchy.upline1,
      hierarchy.upline2,
      hierarchy.upline3,
      TREASURY_WALLET,
      GENESIS_WALLET
    );

    const allUsers = await db.getAllUsers();
    const matrixParentId = calculateMatrixSpilloverPlacement(refUser.id || 1, allUsers);

    res.json({
      success: true,
      referralUser: {
        id: refUser.id,
        wallet: maskOwnerWallet(refUser.wallet),
        joinTime: refUser.joinTime,
        activeLevels: refUser.activeLevels || [1],
      },
      hierarchy: {
        upline1: isOwnerWallet(hierarchy.upline1) ? null : hierarchy.upline1,
        upline2: isOwnerWallet(hierarchy.upline2) ? null : hierarchy.upline2,
        upline3: isOwnerWallet(hierarchy.upline3) ? null : hierarchy.upline3,
      },
      distribution,
      matrixPlacement: {
        sponsorId: refUser.id,
        matrixParentId,
      },
      isExistingUser: isExisting,
      treasuryWallet: TREASURY_WALLET,
    });
  } catch (error: any) {
    console.error('[API /referral/resolve] Error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// API: User Dashboard Data (accepts wallet or ID for preview mode)
app.get('/api/user/:wallet', async (req: Request, res: Response) => {
  try {
    const walletOrId = req.params.wallet;
    const user = await db.getUserByWalletOrId(walletOrId);
    if (!user) {
      return res.json({
        success: true,
        registered: false,
        user: null,
      });
    }

    const compact = String(req.query.compact || '') === '1';
    const wallet = user.wallet;
    const [earnings, referrals] = await Promise.all([
      db.getUserEarnings(wallet),
      db.getUserReferrals(wallet),
    ]);

    let l1Earnings = 0;
    let l2Earnings = 0;
    let l3Earnings = 0;
    let crossoverEarnings = 0;
    let crossoverCount = 0;
    let uplineRecycleEarnings = 0;
    let downlineRewardEarnings = 0;
    let contributionEarnings = 0;

    const categoryCounts = {
      l1Count: 0,
      l2Count: 0,
      l3Count: 0,
      crossoverCount: 0,
      recycleCount: 0,
      leaderCount: 0,
      grantCount: 0,
    };

    const latestByCategory: Record<string, any> = {
      direct: null,
      l2: null,
      l3: null,
      crossover: null,
      recycle: null,
      leader: null,
      grant: null,
      any: null,
    };
    const latestTsByCategory: Record<string, number> = {
      direct: -1,
      l2: -1,
      l3: -1,
      crossover: -1,
      recycle: -1,
      leader: -1,
      grant: -1,
      any: -1,
    };

    const recordLatest = (key: string, earn: any, ts: number) => {
      if (ts >= latestTsByCategory[key]) {
        latestTsByCategory[key] = ts;
        latestByCategory[key] = earn;
      }
    };

    for (const earn of earnings) {
      if (earn.category === 'system_fixed' || earn.category === 'slot_fee_treasury') {
        continue;
      }

      const ts = earn.timestamp ? new Date(earn.timestamp).getTime() : 0;
      const safeTs = Number.isFinite(ts) ? ts : 0;
      recordLatest('any', earn, safeTs);

      const isCrossoverNote = Boolean(earn.notes && earn.notes.includes('CROSSOVER'));
      if (earn.category === 'crossover_split' || isCrossoverNote) {
        crossoverCount++;
      }

      if (earn.category === 'crossover_split') {
        crossoverEarnings += Number(earn.amount);
        categoryCounts.crossoverCount++;
        recordLatest('crossover', earn, safeTs);
      } else if (earn.category === 'upline_recycle') {
        uplineRecycleEarnings += Number(earn.amount);
        categoryCounts.recycleCount++;
        recordLatest('recycle', earn, safeTs);
      } else if (earn.category === 'downline_leader_reward') {
        downlineRewardEarnings += Number(earn.amount);
        categoryCounts.leaderCount++;
        recordLatest('leader', earn, safeTs);
      } else if (earn.category === 'contribution_grant') {
        contributionEarnings += Number(earn.amount);
        categoryCounts.grantCount++;
        recordLatest('grant', earn, safeTs);
      } else if (earn.category === 'l1_reward' || (!earn.category && earn.level === 1)) {
        l1Earnings += Number(earn.amount);
        categoryCounts.l1Count++;
        recordLatest('direct', earn, safeTs);
      } else if (earn.category === 'l2_reward' || (!earn.category && earn.level === 2)) {
        l2Earnings += Number(earn.amount);
        categoryCounts.l2Count++;
        recordLatest('l2', earn, safeTs);
      } else if (earn.category === 'l3_reward' || (!earn.category && earn.level === 3)) {
        l3Earnings += Number(earn.amount);
        categoryCounts.l3Count++;
        recordLatest('l3', earn, safeTs);
      }
    }

    const totalEarnings =
      l1Earnings +
      l2Earnings +
      l3Earnings +
      crossoverEarnings +
      uplineRecycleEarnings +
      downlineRewardEarnings +
      contributionEarnings;

    const maskEarning = (e: any) =>
      e
        ? {
            ...e,
            wallet: maskOwnerWallet(e.wallet),
            sourceWallet: maskOwnerWallet(e.sourceWallet),
          }
        : null;

    const maskedLatestByCategory = {
      direct: maskEarning(latestByCategory.direct),
      l2: maskEarning(latestByCategory.l2),
      l3: maskEarning(latestByCategory.l3),
      crossover: maskEarning(latestByCategory.crossover),
      recycle: maskEarning(latestByCategory.recycle),
      leader: maskEarning(latestByCategory.leader),
      grant: maskEarning(latestByCategory.grant),
      any: maskEarning(latestByCategory.any),
    };

    const safeEarnings = compact
      ? [...earnings]
          .filter((e) => e.category !== 'system_fixed' && e.category !== 'slot_fee_treasury')
          .sort(
            (a, b) =>
              new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
          )
          .slice(0, 25)
          .map(maskEarning)
      : earnings.map(maskEarning);

    const safeReferralsTree = compact
      ? { l1: [], l2: [], l3: [] }
      : {
          l1: referrals.l1.map(maskUserForPublicApi),
          l2: referrals.l2.map(maskUserForPublicApi),
          l3: referrals.l3.map(maskUserForPublicApi),
        };

    res.json({
      success: true,
      registered: true,
      user: maskUserForPublicApi(user),
      earnings: {
        l1Earnings,
        l2Earnings,
        l3Earnings,
        crossoverEarnings,
        crossoverCount,
        uplineRecycleEarnings,
        downlineRewardEarnings,
        contributionEarnings,
        totalEarnings,
        categoryCounts,
        latestByCategory: maskedLatestByCategory,
        history: safeEarnings,
      },
      referrals: {
        l1Count: referrals.l1.length,
        l2Count: referrals.l2.length,
        l3Count: referrals.l3.length,
        totalNetworkCount: referrals.l1.length + referrals.l2.length + referrals.l3.length,
        tree: safeReferralsTree,
      },
    });
  } catch (error: any) {
    console.error('[API /user/:wallet] Error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// API: Join Verification and Registration (Assigns permanent sequential ID, places in matrix, splits 100 AIQX)
app.post('/api/join/verify-and-register', async (req: Request, res: Response) => {
  try {
    const { signature, joiningWallet, referralWallet } = req.body;

    if (!signature || typeof signature !== 'string') {
      return res.status(400).json({ success: false, error: 'Transaction signature is required' });
    }
    if (!isValidSolanaAddress(joiningWallet)) {
      return res.status(400).json({ success: false, error: 'Valid joining wallet is required' });
    }
    if (!referralWallet) {
      return res.status(400).json({ success: false, error: 'Sponsor ID or wallet is required' });
    }

    // 1. Prevent duplicate / concurrent transaction processing (Idempotency)
    const cleanSig = signature.trim();
    if (inFlightSignatures.has(cleanSig)) {
      return res.status(409).json({
        success: false,
        error: 'This transaction is currently being verified.',
      });
    }
    const isProcessed = await db.isSignatureProcessed(cleanSig);
    if (isProcessed) {
      return res.status(409).json({
        success: false,
        error: 'This transaction signature has already been processed and registered.',
      });
    }

    inFlightSignatures.add(cleanSig);
    try {

    // 2. Prevent duplicate user registration
    const existingUser = await db.getUser(joiningWallet);
    if (existingUser) {
      return res.status(409).json({
        success: false,
        error: 'This wallet is already registered in the AIQX platform.',
      });
    }

    // 3. Resolve Sponsor and Upline Hierarchy (Supports sponsor ID or wallet)
    const sponsor = await db.getUserByWalletOrId(referralWallet);
    if (!sponsor) {
      return res.status(400).json({
        success: false,
        error: `Sponsor (${referralWallet}) is not registered. Cannot register under an unverified sponsor.`,
      });
    }

    if (sponsor.wallet === joiningWallet) {
      return res.status(400).json({
        success: false,
        error: 'Self-referral is strictly prohibited.',
      });
    }

    const upline1 = sponsor.wallet;
    const upline2 = sponsor.upline1 || null;
    const upline3 = sponsor.upline2 || null;

    // Mechanism 1 Initial Joining: 50 direct, 30 indirect, 5 third, 15 slot activation, 0 Treasury
    const distribution = calculateDistribution(upline1, upline2, upline3, TREASURY_WALLET, GENESIS_WALLET);

    // 4. Verify Real On-Chain SPL Token Transaction
    const verification = await verifier.verifyJoiningTransaction({
      signature,
      joiningWallet,
      expectedDistribution: distribution,
    });

    if (!verification.success) {
      return res.status(400).json({
        success: false,
        error: `Transaction verification failed: ${verification.error}`,
      });
    }

    const nowIso = new Date().toISOString();

    // 5. Calculate permanent sequential ID and Matrix Spillover placement
    const nextUserId = await db.getNextUserId();
    const allUsers = await db.getAllUsers();
    const matrixParentId = calculateMatrixSpilloverPlacement(sponsor.id || 1, allUsers);

    // 6. Record Processed Transaction (Idempotency lock)
    await db.recordProcessedTransaction({
      signature,
      senderWallet: joiningWallet,
      amount: 100,
      status: 'confirmed',
      createdAt: nowIso,
      type: 'join',
    });

    // 7. Register the User with permanent ID and matrix position
    const newUser: UserRecord = {
      id: nextUserId,
      wallet: joiningWallet,
      sponsorId: sponsor.id || 1,
      matrixParentId,
      upline1,
      upline2,
      upline3,
      joinTime: nowIso,
      joinSignature: signature,
      activeLevels: [1],
      slotRecords: {
        1: { level: 1, totalCapacity: 3, filledCount: 0, occupantIds: [], completedCycles: 0 },
      },
    };
    await db.createUser(newUser);

    // 8. Record Earnings Records
    const earningsToRecord: EarningsRecord[] = [];

    // Level 1 Direct Reward (50 AIQX)
    earningsToRecord.push({
      id: `${signature}_l1`,
      wallet: upline1,
      sourceWallet: joiningWallet,
      sourceUserId: nextUserId,
      level: 1,
      amount: 50,
      transactionSignature: signature,
      timestamp: nowIso,
      category: 'l1_reward',
      notes: `Direct Referral Commission from Member #${nextUserId}`,
    });

    // Level 2 Indirect Reward (30 AIQX if upline2 exists)
    if (upline2 && !distribution.l2IsSystemReserve) {
      earningsToRecord.push({
        id: `${signature}_l2`,
        wallet: upline2,
        sourceWallet: joiningWallet,
        sourceUserId: nextUserId,
        level: 2,
        amount: 30,
        transactionSignature: signature,
        timestamp: nowIso,
        category: 'l2_reward',
        notes: `Indirect Line Commission from Member #${nextUserId}`,
      });
    }

    // Level 3 Reward (5 AIQX if upline3 exists)
    if (upline3 && !distribution.l3IsSystemReserve) {
      earningsToRecord.push({
        id: `${signature}_l3`,
        wallet: upline3,
        sourceWallet: joiningWallet,
        sourceUserId: nextUserId,
        level: 3,
        amount: 5,
        transactionSignature: signature,
        timestamp: nowIso,
        category: 'l3_reward',
        notes: `Third Line Commission from Member #${nextUserId}`,
      });
    }

    // MECHANISM 1 RULE: Treasury gets 0 from initial joining.
    // 15 AIQX activates the new member's initial Level 1 slot.
    earningsToRecord.push({
      id: `${signature}_slot_activation`,
      wallet: joiningWallet,
      sourceWallet: joiningWallet,
      sourceUserId: nextUserId,
      level: 1,
      amount: 15,
      transactionSignature: signature,
      timestamp: nowIso,
      category: 'system_fixed',
      notes: `Level 1 Slot Activation Reserve (15 AIQX) for Member #${nextUserId} (Treasury receives 0)`,
    });

    await db.recordEarnings(earningsToRecord);

    // 9. Update System Pool Accounting
    const l2Reserve = distribution.l2IsSystemReserve ? 30 : 0;
    const l3Reserve = distribution.l3IsSystemReserve ? 5 : 0;
    const totalSystemPoolCredit = 15 + l2Reserve + l3Reserve;

    await db.recordSystemPool({
      id: `${signature}_pool`,
      sourceWallet: joiningWallet,
      fixedAmount: 15,
      l2ReserveAmount: l2Reserve,
      l3ReserveAmount: l3Reserve,
      totalAmount: totalSystemPoolCredit,
      transactionSignature: signature,
      timestamp: nowIso,
    });

    invalidateWalletBalanceCache(joiningWallet, TOKEN_MINT);
    invalidatePlatformStatsCache();
    console.log(`[AIQX Join] User #${nextUserId} (${joiningWallet}) registered under Sponsor #${sponsor.id || 1}. Tx: ${signature}`);

    res.json({
      success: true,
      message: `Member #${nextUserId} successfully registered in AIQX Matrix X.`,
      user: maskUserForPublicApi(newUser),
      distribution,
    });
    } finally {
      inFlightSignatures.delete(cleanSig);
    }
  } catch (error: any) {
    console.error('[API /join/verify-and-register] Error:', error);
    res.status(500).json({ success: false, error: error.message || 'Internal registration error' });
  }
});

// Full-stack Vite dev middleware integration
async function startServer() {
  await initDatabase();
  if (IS_DEV) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    // Long-term immutable cache for Vite content-hashed assets (cuts Railway egress drastically)
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '365d',
        immutable: true,
        etag: true,
      })
    );
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        etag: true,
        index: false,
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ success: false, error: 'API endpoint not found.' });
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`[AIQX Server] Server listening on http://${HOST}:${PORT}`);
    console.log(`[AIQX Program] AIQX Matrix X initialized. Treasury: ${TREASURY_WALLET}`);
  });
  server.on('error', (err) => {
    console.error('[AIQX Server] HTTP server error:', err);
    process.exit(1);
  });

  // Clean shutdown: drain PostgreSQL connection pool cleanly on Railway redeploys
  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[AIQX Server] Received ${signal}. Draining database pool and shutting down...`);
    server.close(() => {
      void closeDatabase().finally(() => process.exit(0));
    });
    setTimeout(() => {
      void closeDatabase().finally(() => process.exit(0));
    }, 5_000).unref();
  };
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[AIQX Server] Failed to start server:', err);
  void closeDatabase().finally(() => process.exit(1));
});
