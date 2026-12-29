import fs from 'node:fs';
import path from 'node:path';
import { Pool, PoolClient, PoolConfig } from 'pg';
import {
  UserRecord,
  EarningsRecord,
  SystemPoolBreakdown,
  ContributionRecord,
  MATRIX_LEVELS_CONFIG,
} from '../lib/referral-engine';
import {
  OWNER_ROOT_ID,
  OWNER_ROOT_WALLET,
  ALL_OWNER_LEVELS,
  isOwnerWallet,
  enforceOwnerLevels,
} from './owner';
import type {
  AppDatabase,
  SystemPoolRecord,
  ProcessedTxRecord,
} from './db';

const GENESIS_JOIN_SIG = 'GENESIS_BOOTSTRAP_INITIAL_SIGNATURE';
const DEFAULT_GENESIS_JOIN_TIME = '2025-01-01T00:00:00.000Z';

function buildDefaultSlotRecords(): NonNullable<UserRecord['slotRecords']> {
  return {
    1: { level: 1, totalCapacity: 3, filledCount: 0, occupantIds: [], completedCycles: 0 },
  };
}

function shouldUseSsl(connectionString: string): boolean | { rejectUnauthorized: boolean } {
  const explicit = (process.env.PG_SSL || '').trim().toLowerCase();
  if (explicit === 'false' || explicit === '0' || explicit === 'disable') return false;
  if (explicit === 'true' || explicit === '1' || explicit === 'require') {
    return { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true' };
  }
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.railway.internal') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return { rejectUnauthorized: false };
  } catch {
    return false;
  }
}

function parseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value as T;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function toIsoString(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString();
  const s = String(val);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
}

function mapRowToUser(row: Record<string, any>): UserRecord {
  const activeRaw = parseJsonField<unknown>(row.active_levels, [1]);
  const activeLevels = Array.isArray(activeRaw)
    ? activeRaw.map((n) => Number(n)).filter((n) => Number.isFinite(n))
    : [1];

  const user: UserRecord = {
    id: Number(row.id),
    wallet: String(row.wallet),
    sponsorId: row.sponsor_id === null || row.sponsor_id === undefined ? null : Number(row.sponsor_id),
    matrixParentId:
      row.matrix_parent_id === null || row.matrix_parent_id === undefined
        ? null
        : Number(row.matrix_parent_id),
    upline1: row.upline1 ? String(row.upline1) : null,
    upline2: row.upline2 ? String(row.upline2) : null,
    upline3: row.upline3 ? String(row.upline3) : null,
    joinTime: toIsoString(row.join_time) || DEFAULT_GENESIS_JOIN_TIME,
    joinSignature: String(row.join_signature || ''),
    activeLevels: activeLevels.length > 0 ? activeLevels : [1],
    slotRecords: parseJsonField<NonNullable<UserRecord['slotRecords']>>(
      row.slot_records,
      buildDefaultSlotRecords()
    ),
  };
  return enforceOwnerLevels(user);
}

function mapRowToEarning(row: Record<string, any>): EarningsRecord {
  return {
    id: String(row.id),
    wallet: String(row.wallet),
    sourceWallet: String(row.source_wallet || ''),
    sourceUserId:
      row.source_user_id === null || row.source_user_id === undefined
        ? undefined
        : Number(row.source_user_id),
    level: Number(row.level) || 1,
    amount: Number(row.amount) || 0,
    transactionSignature: String(row.transaction_signature || ''),
    category: (row.category ? String(row.category) : 'l1_reward') as EarningsRecord['category'],
    timestamp: toIsoString(row.timestamp),
    notes: row.notes ? String(row.notes) : undefined,
  };
}

function mapRowToSystemPool(row: Record<string, any>): SystemPoolRecord {
  return {
    id: String(row.id),
    sourceWallet: String(row.source_wallet || ''),
    fixedAmount: Number(row.fixed_amount) || 0,
    l2ReserveAmount: Number(row.l2_reserve_amount) || 0,
    l3ReserveAmount: Number(row.l3_reserve_amount) || 0,
    totalAmount: Number(row.total_amount) || 0,
    transactionSignature: String(row.transaction_signature || ''),
    timestamp: toIsoString(row.timestamp),
  };
}

function mapRowToContribution(row: Record<string, any>): ContributionRecord {
  return {
    id: String(row.id),
    contributorWallet: String(row.contributor_wallet || ''),
    contributorUserId:
      row.contributor_id === null || row.contributor_id === undefined
        ? undefined
        : Number(row.contributor_id),
    category: String(row.category || '') as ContributionRecord['category'],
    title: String(row.title || ''),
    description: String(row.description || ''),
    proofUrl: String(row.proof_url || ''),
    requestedRewardAiqx: Number(row.requested_reward_aiqx) || 0,
    status: String(row.status || 'submitted') as ContributionRecord['status'],
    grantedRewardAiqx:
      row.granted_reward_aiqx === null || row.granted_reward_aiqx === undefined
        ? undefined
        : Number(row.granted_reward_aiqx),
    transactionSignature: row.transaction_signature ? String(row.transaction_signature) : undefined,
    submittedAt: toIsoString(row.submitted_at),
    reviewedAt: row.reviewed_at ? toIsoString(row.reviewed_at) : undefined,
  };
}

/**
 * Direct PostgreSQL (`pg`) adapter optimized for a single always-on Railway instance:
 * - Tuned connection pool over Railway private networking ($0 internal egress)
 * - Exact NUMERIC(20,6) token math + native JSONB with GIN indexing + B-tree indexes
 * - Atomic BEGIN/COMMIT transactions with SELECT ... FOR UPDATE row locking
 * - Dedicated PostgreSQL SEQUENCE for race-free Member ID allocation
 * - Multi-row batch earnings INSERTs
 * - Synchronized O(1) in-memory read indexes updated strictly after commit
 */
export class PostgresDatabase implements AppDatabase {
  private pool: Pool;
  private initPromise: Promise<void> | null = null;
  private initialized = false;

  // Synchronized O(1) in-memory read indexes (single always-on Railway instance)
  private usersByWallet = new Map<string, UserRecord>();
  private usersById = new Map<number, UserRecord>();
  private allUsersList: UserRecord[] = [];
  private childrenByUpline1 = new Map<string, UserRecord[]>();
  private childrenByUpline2 = new Map<string, UserRecord[]>();
  private childrenByUpline3 = new Map<string, UserRecord[]>();
  private earningsCache: EarningsRecord[] | null = null;
  private totalDistributed = 0;
  private systemPoolBreakdown: SystemPoolBreakdown = {
    fixedAdminAllocation: 0,
    level2Reserve: 0,
    level3Reserve: 0,
    totalSystemPool: 0,
    totalTreasurySlotFees: 0,
  };

  constructor(connectionString: string) {
    const maxPool = Math.max(2, Math.min(50, Number(process.env.PG_POOL_MAX) || 15));
    const minPool = Math.max(0, Math.min(maxPool, Number(process.env.PG_POOL_MIN) || 2));

    const config: PoolConfig = {
      connectionString,
      max: maxPool,
      min: minPool,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      keepAlive: true,
      statement_timeout: 8_000,
      query_timeout: 10_000,
      ssl: shouldUseSsl(connectionString),
      application_name: 'aiqx-railway-backend',
    };

    this.pool = new Pool(config);
    this.pool.on('error', (err) => {
      console.error('[AIQX PG Pool] Unexpected idle client error:', err);
    });
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const client = await this.pool.connect();
      try {
        await this.bootstrapSchema(client);
        await this.migrateLegacyJsonIfNeeded(client);
        await this.ensureGenesisOwnerAndSequence(client);
      } finally {
        client.release();
      }
      await this.hydrateIndexes();
      this.initialized = true;
      console.log('[AIQX DB] Direct PostgreSQL connected, indexed, and ready.');
    })().catch((err) => {
      this.initPromise = null;
      throw err;
    });

    return this.initPromise;
  }

  private async ensureReady(): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }
  }

  private async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure on severed socket
      }
      throw err;
    } finally {
      client.release();
    }
  }

  private async bootstrapSchema(client: PoolClient): Promise<void> {
    await client.query(`
      CREATE SEQUENCE IF NOT EXISTS member_id_seq START WITH 2 INCREMENT BY 1 MINVALUE 2;

      CREATE TABLE IF NOT EXISTS users (
        id BIGINT PRIMARY KEY,
        wallet TEXT NOT NULL UNIQUE,
        sponsor_id BIGINT,
        matrix_parent_id BIGINT,
        upline1 TEXT,
        upline2 TEXT,
        upline3 TEXT,
        join_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        join_signature TEXT NOT NULL DEFAULT '',
        active_levels JSONB NOT NULL DEFAULT '[1]'::jsonb,
        slot_records JSONB NOT NULL DEFAULT '{}'::jsonb
      );

      CREATE INDEX IF NOT EXISTS idx_users_sponsor_id ON users(sponsor_id);
      CREATE INDEX IF NOT EXISTS idx_users_upline1 ON users(upline1);
      CREATE INDEX IF NOT EXISTS idx_users_upline2 ON users(upline2);
      CREATE INDEX IF NOT EXISTS idx_users_upline3 ON users(upline3);
      CREATE INDEX IF NOT EXISTS idx_users_join_time ON users(join_time DESC);
      CREATE INDEX IF NOT EXISTS idx_users_active_levels_gin ON users USING GIN (active_levels);

      CREATE TABLE IF NOT EXISTS earnings (
        seq BIGSERIAL PRIMARY KEY,
        id TEXT NOT NULL,
        wallet TEXT NOT NULL,
        source_wallet TEXT NOT NULL DEFAULT '',
        source_user_id BIGINT,
        level INTEGER NOT NULL DEFAULT 1,
        amount NUMERIC(20, 6) NOT NULL DEFAULT 0,
        transaction_signature TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'l1_reward',
        timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        notes TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_earnings_wallet_ts ON earnings(wallet, timestamp DESC, seq DESC);
      CREATE INDEX IF NOT EXISTS idx_earnings_timestamp ON earnings(timestamp DESC, seq DESC);
      CREATE INDEX IF NOT EXISTS idx_earnings_signature ON earnings(transaction_signature);
      CREATE INDEX IF NOT EXISTS idx_earnings_category ON earnings(category);

      CREATE TABLE IF NOT EXISTS system_pool (
        seq BIGSERIAL PRIMARY KEY,
        id TEXT NOT NULL,
        source_wallet TEXT NOT NULL DEFAULT '',
        fixed_amount NUMERIC(20, 6) NOT NULL DEFAULT 0,
        l2_reserve_amount NUMERIC(20, 6) NOT NULL DEFAULT 0,
        l3_reserve_amount NUMERIC(20, 6) NOT NULL DEFAULT 0,
        total_amount NUMERIC(20, 6) NOT NULL DEFAULT 0,
        transaction_signature TEXT NOT NULL DEFAULT '',
        timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_system_pool_ts ON system_pool(timestamp DESC, seq DESC);
      CREATE INDEX IF NOT EXISTS idx_system_pool_sig ON system_pool(transaction_signature);

      CREATE TABLE IF NOT EXISTS processed_signatures (
        signature TEXT PRIMARY KEY,
        sender_wallet TEXT NOT NULL,
        amount NUMERIC(20, 6) NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'processed',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        type TEXT
      );

      CREATE TABLE IF NOT EXISTS contributions (
        seq BIGSERIAL PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        contributor_wallet TEXT NOT NULL,
        contributor_id BIGINT,
        category TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        proof_url TEXT NOT NULL DEFAULT '',
        requested_reward_aiqx NUMERIC(20, 6) NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'submitted',
        granted_reward_aiqx NUMERIC(20, 6),
        transaction_signature TEXT,
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reviewed_at TIMESTAMPTZ
      );

      CREATE INDEX IF NOT EXISTS idx_contributions_submitted ON contributions(submitted_at DESC, seq DESC);
      CREATE INDEX IF NOT EXISTS idx_contributions_status ON contributions(status);
    `);
  }

  private async migrateLegacyJsonIfNeeded(client: PoolClient): Promise<void> {
    const countRes = await client.query('SELECT COUNT(*)::int AS cnt FROM users');
    if ((countRes.rows[0]?.cnt ?? 0) > 0) return;

    const legacyPath = path.resolve(process.cwd(), 'data', 'aiqx-store.json');
    if (!fs.existsSync(legacyPath)) return;

    try {
      const raw = fs.readFileSync(legacyPath, 'utf-8');
      const parsed = JSON.parse(raw);
      const legacyUsers: UserRecord[] = Object.values(parsed?.users || {});
      const legacyEarnings: EarningsRecord[] = Array.isArray(parsed?.earnings) ? parsed.earnings : [];
      const legacyPool: SystemPoolRecord[] = Array.isArray(parsed?.systemPool) ? parsed.systemPool : [];
      const legacySigs: Record<string, ProcessedTxRecord> = parsed?.processedSignatures || {};
      const legacyContribs: ContributionRecord[] = Array.isArray(parsed?.contributions)
        ? parsed.contributions
        : [];

      await client.query('BEGIN');
      try {
        for (const u of legacyUsers) {
          if (!u?.wallet || u.wallet === 'AiqxRoot11111111111111111111111111111111111') continue;
          const n = enforceOwnerLevels(u);
          await client.query(
            `INSERT INTO users (
               id, wallet, sponsor_id, matrix_parent_id, upline1, upline2, upline3,
               join_time, join_signature, active_levels, slot_records
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb)
             ON CONFLICT (wallet) DO NOTHING`,
            [
              n.id,
              n.wallet,
              n.sponsorId ?? null,
              n.matrixParentId ?? null,
              n.upline1 ?? null,
              n.upline2 ?? null,
              n.upline3 ?? null,
              n.joinTime || DEFAULT_GENESIS_JOIN_TIME,
              n.joinSignature || '',
              JSON.stringify(n.activeLevels || [1]),
              JSON.stringify(n.slotRecords || buildDefaultSlotRecords()),
            ]
          );
        }

        for (const e of legacyEarnings) {
          await client.query(
            `INSERT INTO earnings (
               id, wallet, source_wallet, source_user_id, level, amount,
               transaction_signature, category, timestamp, notes
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              e.id || `earn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              e.wallet,
              e.sourceWallet || '',
              e.sourceUserId ?? null,
              Number(e.level) || 1,
              Number(e.amount) || 0,
              e.transactionSignature || '',
              e.category || 'l1_reward',
              e.timestamp || new Date().toISOString(),
              e.notes ?? null,
            ]
          );
        }

        for (const p of legacyPool) {
          await client.query(
            `INSERT INTO system_pool (
               id, source_wallet, fixed_amount, l2_reserve_amount, l3_reserve_amount,
               total_amount, transaction_signature, timestamp
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              p.id,
              p.sourceWallet || '',
              Number(p.fixedAmount) || 0,
              Number(p.l2ReserveAmount) || 0,
              Number(p.l3ReserveAmount) || 0,
              Number(p.totalAmount) || 0,
              p.transactionSignature || '',
              p.timestamp || new Date().toISOString(),
            ]
          );
        }

        for (const rec of Object.values(legacySigs)) {
          if (!rec?.signature) continue;
          await client.query(
            `INSERT INTO processed_signatures (signature, sender_wallet, amount, status, created_at, type)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (signature) DO NOTHING`,
            [
              rec.signature,
              rec.senderWallet || '',
              Number(rec.amount) || 0,
              rec.status || 'processed',
              rec.createdAt || new Date().toISOString(),
              rec.type ?? null,
            ]
          );
        }

        for (const c of legacyContribs) {
          if (!c?.id) continue;
          await client.query(
            `INSERT INTO contributions (
               id, contributor_wallet, contributor_id, category, title, description,
               proof_url, requested_reward_aiqx, status, granted_reward_aiqx,
               transaction_signature, submitted_at, reviewed_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
             ON CONFLICT (id) DO NOTHING`,
            [
              c.id,
              c.contributorWallet || '',
              c.contributorUserId ?? null,
              c.category || '',
              c.title || '',
              c.description || '',
              c.proofUrl || '',
              Number(c.requestedRewardAiqx) || 0,
              c.status || 'submitted',
              c.grantedRewardAiqx ?? null,
              c.transactionSignature ?? null,
              c.submittedAt || new Date().toISOString(),
              c.reviewedAt ?? null,
            ]
          );
        }

        await client.query('COMMIT');
        console.log(
          `[AIQX DB] Migrated ${legacyUsers.length} users and ${legacyEarnings.length} earnings from legacy JSON into PostgreSQL.`
        );
      } catch (innerErr) {
        await client.query('ROLLBACK');
        throw innerErr;
      }
    } catch (err) {
      console.warn('[AIQX DB] Legacy JSON migration skipped:', err);
    }
  }

  private async ensureGenesisOwnerAndSequence(client: PoolClient): Promise<void> {
    await client.query(
      `INSERT INTO users (
         id, wallet, sponsor_id, matrix_parent_id, upline1, upline2, upline3,
         join_time, join_signature, active_levels, slot_records
       ) VALUES ($1,$2,NULL,NULL,NULL,NULL,NULL,$3,$4,$5::jsonb,$6::jsonb)
       ON CONFLICT (wallet) DO UPDATE
         SET id = EXCLUDED.id,
             active_levels = EXCLUDED.active_levels`,
      [
        OWNER_ROOT_ID,
        OWNER_ROOT_WALLET,
        DEFAULT_GENESIS_JOIN_TIME,
        GENESIS_JOIN_SIG,
        JSON.stringify([...ALL_OWNER_LEVELS]),
        JSON.stringify(buildDefaultSlotRecords()),
      ]
    );

    const maxRes = await client.query('SELECT COALESCE(MAX(id), 1)::bigint AS max_id FROM users');
    const nextVal = Math.max(2, Number(maxRes.rows[0]?.max_id || 1) + 1);
    await client.query(`SELECT setval('member_id_seq', $1, false)`, [nextVal]);
  }

  private async hydrateIndexes(): Promise<void> {
    const [usersRes, earnedSumRes, poolSumRes] = await Promise.all([
      this.pool.query('SELECT * FROM users ORDER BY id ASC'),
      this.pool.query('SELECT COALESCE(SUM(amount), 0) AS total FROM earnings'),
      this.pool.query(`
        SELECT
          COALESCE(SUM(fixed_amount), 0) AS fixed_sum,
          COALESCE(SUM(l2_reserve_amount), 0) AS l2_sum,
          COALESCE(SUM(l3_reserve_amount), 0) AS l3_sum,
          COALESCE(SUM(total_amount), 0) AS total_sum
        FROM system_pool
      `),
    ]);

    this.usersByWallet.clear();
    this.usersById.clear();
    this.childrenByUpline1.clear();
    this.childrenByUpline2.clear();
    this.childrenByUpline3.clear();
    this.allUsersList = [];

    for (const row of usersRes.rows) {
      this.indexUserInMemory(mapRowToUser(row));
    }

    this.totalDistributed = Number(earnedSumRes.rows[0]?.total || 0);
    const poolRow = poolSumRes.rows[0] || {};
    const fixed = Number(poolRow.fixed_sum || 0);
    this.systemPoolBreakdown = {
      fixedAdminAllocation: fixed,
      level2Reserve: Number(poolRow.l2_sum || 0),
      level3Reserve: Number(poolRow.l3_sum || 0),
      totalSystemPool: Number(poolRow.total_sum || 0),
      totalTreasurySlotFees: fixed,
    };

    this.earningsCache = null;
  }

  private pushToBucket(
    map: Map<string, UserRecord[]>,
    key: string | null | undefined,
    user: UserRecord
  ) {
    if (!key) return;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = [];
      map.set(key, bucket);
    }
    const idx = bucket.findIndex((item) => item.wallet === user.wallet);
    if (idx >= 0) {
      bucket[idx] = user;
    } else {
      bucket.push(user);
    }
  }

  private indexUserInMemory(user: UserRecord) {
    const existing = this.usersByWallet.get(user.wallet);
    this.usersByWallet.set(user.wallet, user);
    if (typeof user.id === 'number') {
      this.usersById.set(user.id, user);
    }

    if (existing) {
      const idx = this.allUsersList.findIndex((u) => u.wallet === user.wallet);
      if (idx >= 0) {
        this.allUsersList[idx] = user;
      } else {
        this.allUsersList.push(user);
      }
    } else {
      this.allUsersList.push(user);
    }

    this.pushToBucket(this.childrenByUpline1, user.upline1, user);
    this.pushToBucket(this.childrenByUpline2, user.upline2, user);
    this.pushToBucket(this.childrenByUpline3, user.upline3, user);
  }

  async getNextUserId(): Promise<number> {
    await this.ensureReady();
    const res = await this.pool.query(`SELECT nextval('member_id_seq')::bigint AS id`);
    return Number(res.rows[0].id);
  }

  async getUser(wallet: string): Promise<UserRecord | null> {
    await this.ensureReady();
    const cached = this.usersByWallet.get(wallet);
    return cached ? enforceOwnerLevels(cached) : null;
  }

  async getUserById(id: number): Promise<UserRecord | null> {
    await this.ensureReady();
    const cached = this.usersById.get(id);
    return cached ? enforceOwnerLevels(cached) : null;
  }

  async getUserByWalletOrId(val: string | number): Promise<UserRecord | null> {
    if (typeof val === 'number' || /^\d+$/.test(String(val))) {
      return this.getUserById(Number(val));
    }
    return this.getUser(String(val));
  }

  async getAllUsers(): Promise<UserRecord[]> {
    await this.ensureReady();
    return this.allUsersList;
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    await this.ensureReady();
    if ((user.id === OWNER_ROOT_ID || isOwnerWallet(user.wallet)) && !isOwnerWallet(user.wallet)) {
      throw new Error('Root ID 1 is permanently reserved for the protocol owner.');
    }

    const committed = await this.withTransaction(async (client) => {
      if (isOwnerWallet(user.wallet)) {
        const ownerRecord = enforceOwnerLevels({
          ...user,
          id: OWNER_ROOT_ID,
          slotRecords: user.slotRecords || buildDefaultSlotRecords(),
        });
        await client.query(
          `INSERT INTO users (
             id, wallet, sponsor_id, matrix_parent_id, upline1, upline2, upline3,
             join_time, join_signature, active_levels, slot_records
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb)
           ON CONFLICT (wallet) DO UPDATE
             SET active_levels = EXCLUDED.active_levels,
                 slot_records = EXCLUDED.slot_records`,
          [
            ownerRecord.id,
            ownerRecord.wallet,
            ownerRecord.sponsorId ?? null,
            ownerRecord.matrixParentId ?? null,
            ownerRecord.upline1 ?? null,
            ownerRecord.upline2 ?? null,
            ownerRecord.upline3 ?? null,
            ownerRecord.joinTime || DEFAULT_GENESIS_JOIN_TIME,
            ownerRecord.joinSignature || '',
            JSON.stringify(ownerRecord.activeLevels),
            JSON.stringify(ownerRecord.slotRecords),
          ]
        );
        return { newUser: ownerRecord, updatedSponsor: null as UserRecord | null };
      }

      let assignedId: number;
      if (!user.id) {
        const seqRes = await client.query(`SELECT nextval('member_id_seq')::bigint AS id`);
        assignedId = Number(seqRes.rows[0].id);
      } else {
        assignedId = user.id;
        await client.query(
          `SELECT setval('member_id_seq', GREATEST((SELECT last_value FROM member_id_seq), $1), true)`,
          [assignedId]
        );
      }

      const newUser: UserRecord = {
        ...user,
        id: assignedId,
        activeLevels: user.activeLevels || [1],
        slotRecords: user.slotRecords || buildDefaultSlotRecords(),
      };

      await client.query(
        `INSERT INTO users (
           id, wallet, sponsor_id, matrix_parent_id, upline1, upline2, upline3,
           join_time, join_signature, active_levels, slot_records
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb)
         ON CONFLICT (wallet) DO UPDATE
           SET sponsor_id = EXCLUDED.sponsor_id,
               matrix_parent_id = EXCLUDED.matrix_parent_id,
               upline1 = EXCLUDED.upline1,
               upline2 = EXCLUDED.upline2,
               upline3 = EXCLUDED.upline3,
               active_levels = EXCLUDED.active_levels,
               slot_records = EXCLUDED.slot_records`,
        [
          newUser.id,
          newUser.wallet,
          newUser.sponsorId ?? null,
          newUser.matrixParentId ?? null,
          newUser.upline1 ?? null,
          newUser.upline2 ?? null,
          newUser.upline3 ?? null,
          newUser.joinTime || new Date().toISOString(),
          newUser.joinSignature || '',
          JSON.stringify(newUser.activeLevels),
          JSON.stringify(newUser.slotRecords),
        ]
      );

      let updatedSponsor: UserRecord | null = null;
      if (newUser.sponsorId && newUser.sponsorId !== assignedId) {
        const spRes = await client.query(
          'SELECT * FROM users WHERE id = $1 FOR UPDATE',
          [newUser.sponsorId]
        );
        if (spRes.rows[0]) {
          const sponsor = mapRowToUser(spRes.rows[0]);
          const slotRecords = { ...(sponsor.slotRecords || {}) };
          const prev = slotRecords[1] || {
            level: 1,
            totalCapacity: 3,
            filledCount: 0,
            occupantIds: [],
            completedCycles: 0,
          };
          const capacity = prev.totalCapacity || 3;
          const nextOcc = [...(prev.occupantIds || []), assignedId];
          slotRecords[1] =
            nextOcc.length >= capacity
              ? {
                  level: 1,
                  totalCapacity: capacity,
                  filledCount: 0,
                  occupantIds: [],
                  completedCycles: (prev.completedCycles || 0) + 1,
                }
              : {
                  level: 1,
                  totalCapacity: capacity,
                  filledCount: nextOcc.length,
                  occupantIds: nextOcc,
                  completedCycles: prev.completedCycles || 0,
                };

          updatedSponsor = enforceOwnerLevels({ ...sponsor, slotRecords });
          await client.query('UPDATE users SET slot_records = $1::jsonb WHERE wallet = $2', [
            JSON.stringify(updatedSponsor.slotRecords),
            updatedSponsor.wallet,
          ]);
        }
      }

      return { newUser, updatedSponsor };
    });

    // Update memory strictly after commit
    this.indexUserInMemory(committed.newUser);
    if (committed.updatedSponsor) {
      this.indexUserInMemory(committed.updatedSponsor);
    }
    return committed.newUser;
  }

  async activateUserLevel(wallet: string, level: number): Promise<UserRecord> {
    await this.ensureReady();
    const committed = await this.withTransaction(async (client) => {
      const userRes = await client.query('SELECT * FROM users WHERE wallet = $1 FOR UPDATE', [
        wallet,
      ]);
      if (!userRes.rows[0]) {
        throw new Error(`User with wallet ${wallet} not found`);
      }

      const user = mapRowToUser(userRes.rows[0]);
      const wasAlreadyActive = Boolean(user.activeLevels && user.activeLevels.includes(level));
      const levels = new Set(user.activeLevels || [1]);
      if (!wasAlreadyActive && level > 1) {
        for (let prev = 1; prev < level; prev++) {
          if (!levels.has(prev)) {
            throw new Error(`Tier ${prev} must be unlocked before activating Tier ${level}`);
          }
        }
      }
      levels.add(level);

      const slotRecords = { ...(user.slotRecords || {}) };
      const cfg = MATRIX_LEVELS_CONFIG.find((l) => l.level === level);
      const capacity = cfg ? cfg.slots : Math.pow(2, level - 1);
      if (!slotRecords[level]) {
        slotRecords[level] = {
          level,
          totalCapacity: capacity,
          filledCount: 0,
          occupantIds: [],
          completedCycles: 0,
        };
      }

      const normalized = enforceOwnerLevels({
        ...user,
        activeLevels: Array.from(levels).sort((a, b) => a - b),
        slotRecords,
      });

      await client.query(
        'UPDATE users SET active_levels = $1::jsonb, slot_records = $2::jsonb WHERE wallet = $3',
        [JSON.stringify(normalized.activeLevels), JSON.stringify(normalized.slotRecords), wallet]
      );

      let updatedSponsor: UserRecord | null = null;
      if (
        !wasAlreadyActive &&
        level > 1 &&
        normalized.sponsorId &&
        normalized.sponsorId !== normalized.id &&
        typeof normalized.id === 'number'
      ) {
        const spRes = await client.query(
          'SELECT * FROM users WHERE id = $1 FOR UPDATE',
          [normalized.sponsorId]
        );
        if (spRes.rows[0]) {
          const sponsor = mapRowToUser(spRes.rows[0]);
          if (sponsor.activeLevels?.includes(level)) {
            const spSlots = { ...(sponsor.slotRecords || {}) };
            const prev = spSlots[level] || {
              level,
              totalCapacity: capacity,
              filledCount: 0,
              occupantIds: [],
              completedCycles: 0,
            };
            const slotCap = prev.totalCapacity || capacity;
            const nextOcc = [...(prev.occupantIds || []), normalized.id];
            spSlots[level] =
              nextOcc.length >= slotCap
                ? {
                    level,
                    totalCapacity: slotCap,
                    filledCount: 0,
                    occupantIds: [],
                    completedCycles: (prev.completedCycles || 0) + 1,
                  }
                : {
                    level,
                    totalCapacity: slotCap,
                    filledCount: nextOcc.length,
                    occupantIds: nextOcc,
                    completedCycles: prev.completedCycles || 0,
                  };
            updatedSponsor = enforceOwnerLevels({ ...sponsor, slotRecords: spSlots });
            await client.query('UPDATE users SET slot_records = $1::jsonb WHERE wallet = $2', [
              JSON.stringify(updatedSponsor.slotRecords),
              updatedSponsor.wallet,
            ]);
          }
        }
      }

      return { normalized, updatedSponsor };
    });

    this.indexUserInMemory(committed.normalized);
    if (committed.updatedSponsor) {
      this.indexUserInMemory(committed.updatedSponsor);
    }
    return committed.normalized;
  }

  async recycleSlot(wallet: string, level: number): Promise<{ user: UserRecord; cycle: number }> {
    await this.ensureReady();
    const committed = await this.withTransaction(async (client) => {
      const userRes = await client.query('SELECT * FROM users WHERE wallet = $1 FOR UPDATE', [
        wallet,
      ]);
      if (!userRes.rows[0]) {
        throw new Error(`User with wallet ${wallet} not found`);
      }

      const user = mapRowToUser(userRes.rows[0]);
      const slotRecords = { ...(user.slotRecords || {}) };
      const cfg = MATRIX_LEVELS_CONFIG.find((l) => l.level === level);
      const capacity = cfg ? cfg.slots : Math.pow(2, level - 1);

      const prev = slotRecords[level] || {
        level,
        totalCapacity: capacity,
        filledCount: 0,
        occupantIds: [],
        completedCycles: 0,
      };
      const newCycles = (prev.completedCycles || 0) + 1;

      slotRecords[level] = {
        level,
        totalCapacity: capacity,
        filledCount: 0,
        occupantIds: [],
        completedCycles: newCycles,
      };

      const normalized = enforceOwnerLevels({ ...user, slotRecords });
      await client.query('UPDATE users SET slot_records = $1::jsonb WHERE wallet = $2', [
        JSON.stringify(normalized.slotRecords),
        wallet,
      ]);
      return { user: normalized, cycle: newCycles };
    });

    this.indexUserInMemory(committed.user);
    return committed;
  }

  async isSignatureProcessed(signature: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query(
      'SELECT 1 FROM processed_signatures WHERE signature = $1 LIMIT 1',
      [signature]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async recordProcessedTransaction(record: ProcessedTxRecord): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `INSERT INTO processed_signatures (signature, sender_wallet, amount, status, created_at, type)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (signature) DO UPDATE
         SET status = EXCLUDED.status,
             amount = EXCLUDED.amount`,
      [
        record.signature,
        record.senderWallet,
        Number(record.amount) || 0,
        record.status || 'processed',
        record.createdAt || new Date().toISOString(),
        record.type ?? null,
      ]
    );
  }

  async recordEarnings(records: EarningsRecord[]): Promise<void> {
    if (!records.length) return;
    await this.ensureReady();

    // Single multi-row parameterized INSERT (1 DB round-trip for all legs)
    const values: unknown[] = [];
    const placeholders = records.map((e, i) => {
      const base = i * 10;
      values.push(
        e.id || `earn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        e.wallet,
        e.sourceWallet || '',
        e.sourceUserId ?? null,
        Number(e.level) || 1,
        Number(e.amount) || 0,
        e.transactionSignature || '',
        e.category || 'l1_reward',
        e.timestamp || new Date().toISOString(),
        e.notes ?? null
      );
      return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10})`;
    });

    await this.pool.query(
      `INSERT INTO earnings (
         id, wallet, source_wallet, source_user_id, level, amount,
         transaction_signature, category, timestamp, notes
       ) VALUES ${placeholders.join(', ')}`,
      values
    );

    let batchSum = 0;
    for (const r of records) batchSum += Number(r.amount) || 0;
    this.totalDistributed += batchSum;

    if (this.earningsCache) {
      this.earningsCache = [...records, ...this.earningsCache];
    }
  }

  async recordSystemPool(record: SystemPoolRecord): Promise<void> {
    await this.ensureReady();
    const fixed = Number(record.fixedAmount) || 0;
    const l2 = Number(record.l2ReserveAmount) || 0;
    const l3 = Number(record.l3ReserveAmount) || 0;
    const total = Number(record.totalAmount) || 0;

    await this.pool.query(
      `INSERT INTO system_pool (
         id, source_wallet, fixed_amount, l2_reserve_amount, l3_reserve_amount,
         total_amount, transaction_signature, timestamp
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        record.id,
        record.sourceWallet || '',
        fixed,
        l2,
        l3,
        total,
        record.transactionSignature || '',
        record.timestamp || new Date().toISOString(),
      ]
    );

    this.systemPoolBreakdown = {
      fixedAdminAllocation: this.systemPoolBreakdown.fixedAdminAllocation + fixed,
      level2Reserve: this.systemPoolBreakdown.level2Reserve + l2,
      level3Reserve: this.systemPoolBreakdown.level3Reserve + l3,
      totalSystemPool: this.systemPoolBreakdown.totalSystemPool + total,
      totalTreasurySlotFees: (this.systemPoolBreakdown.totalTreasurySlotFees || 0) + fixed,
    };
  }

  async getUserEarnings(wallet: string): Promise<EarningsRecord[]> {
    await this.ensureReady();
    const res = await this.pool.query(
      'SELECT * FROM earnings WHERE wallet = $1 ORDER BY timestamp DESC, seq DESC',
      [wallet]
    );
    return res.rows.map(mapRowToEarning);
  }

  async getAllEarnings(): Promise<EarningsRecord[]> {
    await this.ensureReady();
    if (!this.earningsCache) {
      const res = await this.pool.query('SELECT * FROM earnings ORDER BY timestamp DESC, seq DESC');
      this.earningsCache = res.rows.map(mapRowToEarning);
    }
    return this.earningsCache;
  }

  async getAllSystemPoolRecords(): Promise<SystemPoolRecord[]> {
    await this.ensureReady();
    const res = await this.pool.query(
      'SELECT * FROM system_pool ORDER BY timestamp DESC, seq DESC'
    );
    return res.rows.map(mapRowToSystemPool);
  }

  async getUserReferrals(wallet: string): Promise<{
    l1: UserRecord[];
    l2: UserRecord[];
    l3: UserRecord[];
  }> {
    await this.ensureReady();
    return {
      l1: this.childrenByUpline1.get(wallet) || [],
      l2: this.childrenByUpline2.get(wallet) || [],
      l3: this.childrenByUpline3.get(wallet) || [],
    };
  }

  async getSystemPoolBreakdown(): Promise<SystemPoolBreakdown> {
    await this.ensureReady();
    return { ...this.systemPoolBreakdown };
  }

  async getGlobalStats(): Promise<{
    totalUsers: number;
    totalDistributed: number;
    systemPool: SystemPoolBreakdown;
  }> {
    await this.ensureReady();
    return {
      totalUsers: this.usersByWallet.size,
      totalDistributed: this.totalDistributed,
      systemPool: { ...this.systemPoolBreakdown },
    };
  }

  async getContributions(): Promise<ContributionRecord[]> {
    await this.ensureReady();
    const res = await this.pool.query(
      'SELECT * FROM contributions ORDER BY submitted_at DESC, seq DESC'
    );
    return res.rows.map(mapRowToContribution);
  }

  async createContribution(contribution: ContributionRecord): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `INSERT INTO contributions (
         id, contributor_wallet, contributor_id, category, title, description,
         proof_url, requested_reward_aiqx, status, granted_reward_aiqx,
         transaction_signature, submitted_at, reviewed_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (id) DO UPDATE
         SET status = EXCLUDED.status,
             granted_reward_aiqx = EXCLUDED.granted_reward_aiqx,
             transaction_signature = EXCLUDED.transaction_signature,
             reviewed_at = EXCLUDED.reviewed_at`,
      [
        contribution.id,
        contribution.contributorWallet || '',
        contribution.contributorUserId ?? null,
        contribution.category || '',
        contribution.title || '',
        contribution.description || '',
        contribution.proofUrl || '',
        Number(contribution.requestedRewardAiqx) || 0,
        contribution.status || 'submitted',
        contribution.grantedRewardAiqx ?? null,
        contribution.transactionSignature ?? null,
        contribution.submittedAt || new Date().toISOString(),
        contribution.reviewedAt ?? null,
      ]
    );
  }

  async updateContributionStatus(
    id: string,
    status: ContributionRecord['status'],
    grantedRewardAiqx?: number,
    transactionSignature?: string
  ): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `UPDATE contributions
       SET status = $1,
           reviewed_at = NOW(),
           granted_reward_aiqx = COALESCE($2, granted_reward_aiqx),
           transaction_signature = COALESCE($3, transaction_signature)
       WHERE id = $4`,
      [status, grantedRewardAiqx ?? null, transactionSignature ?? null, id]
    );
  }

  public async close(): Promise<void> {
    try {
      await this.pool.end();
    } catch {
      // Ignore already-closed pool
    }
  }
}
