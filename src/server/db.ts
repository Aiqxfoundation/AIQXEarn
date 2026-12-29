import fs from 'node:fs';
import path from 'node:path';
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
import { PostgresDatabase } from './postgres-db';

export interface SystemPoolRecord {
  id: string;
  sourceWallet: string;
  fixedAmount: number;
  l2ReserveAmount: number;
  l3ReserveAmount: number;
  totalAmount: number;
  transactionSignature: string;
  timestamp: string;
}

export interface ProcessedTxRecord {
  signature: string;
  senderWallet: string;
  amount: number;
  status: string;
  createdAt: string;
  type?: 'join' | 'slot_upgrade' | 'contribution_payout';
}

export interface AppDatabase {
  getUser(wallet: string): Promise<UserRecord | null>;
  getUserById(id: number): Promise<UserRecord | null>;
  getUserByWalletOrId(val: string | number): Promise<UserRecord | null>;
  getAllUsers(): Promise<UserRecord[]>;
  createUser(user: UserRecord): Promise<UserRecord>;
  getNextUserId(): Promise<number>;
  activateUserLevel(wallet: string, level: number): Promise<UserRecord>;
  recycleSlot(wallet: string, level: number): Promise<{ user: UserRecord; cycle: number }>;
  isSignatureProcessed(signature: string): Promise<boolean>;
  recordProcessedTransaction(record: ProcessedTxRecord): Promise<void>;
  recordEarnings(earnings: EarningsRecord[]): Promise<void>;
  recordSystemPool(record: SystemPoolRecord): Promise<void>;
  getUserEarnings(wallet: string): Promise<EarningsRecord[]>;
  getAllEarnings(): Promise<EarningsRecord[]>;
  getAllSystemPoolRecords(): Promise<SystemPoolRecord[]>;
  getUserReferrals(wallet: string): Promise<{
    l1: UserRecord[];
    l2: UserRecord[];
    l3: UserRecord[];
  }>;
  getSystemPoolBreakdown(): Promise<SystemPoolBreakdown>;
  getGlobalStats(): Promise<{
    totalUsers: number;
    totalDistributed: number;
    systemPool: SystemPoolBreakdown;
  }>;
  getContributions(): Promise<ContributionRecord[]>;
  createContribution(contribution: ContributionRecord): Promise<void>;
  updateContributionStatus(
    id: string,
    status: ContributionRecord['status'],
    grantedRewardAiqx?: number,
    transactionSignature?: string
  ): Promise<void>;
}

export const GENESIS_WALLET = OWNER_ROOT_WALLET;

// Local Persistent Store Implementation with 14-Level Matrix & ID Tracking
class LocalFileDatabase implements AppDatabase {
  private filePath: string;
  private data: {
    users: Record<string, UserRecord>;
    earnings: EarningsRecord[];
    systemPool: SystemPoolRecord[];
    processedSignatures: Record<string, ProcessedTxRecord>;
    contributions: ContributionRecord[];
    nextUserId: number;
  };

  constructor() {
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    this.filePath = path.join(dataDir, 'aiqx-store.json');
    this.data = this.loadData();
  }

  private loadData() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (!parsed.contributions) parsed.contributions = [];
        if (!parsed.nextUserId) {
          const maxId = Object.values(parsed.users || {}).reduce(
            (max: number, u: any) => Math.max(max, u.id || 0),
            0
          );
          parsed.nextUserId = maxId + 1;
        }

        // Remove legacy placeholder root entry if present
        const legacyRootKey = 'AiqxRoot11111111111111111111111111111111111';
        let dirty = false;
        if (parsed.users && parsed.users[legacyRootKey]) {
          delete parsed.users[legacyRootKey];
          dirty = true;
        }

        // Strict Owner Guarantee: ID 1 always belongs to OWNER_ROOT_WALLET with all 5 levels open
        if (!parsed.users) parsed.users = {};
        if (!parsed.users[GENESIS_WALLET]) {
          parsed.users[GENESIS_WALLET] = {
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
            slotRecords: {
              1: { level: 1, totalCapacity: 3, filledCount: 0, occupantIds: [], completedCycles: 0 },
            },
          };
          dirty = true;
        } else {
          parsed.users[GENESIS_WALLET] = enforceOwnerLevels(parsed.users[GENESIS_WALLET]);
        }

        if (dirty) {
          this.saveData(parsed);
        }

        return parsed;
      }
    } catch (e) {
      console.warn('Could not read existing local store, initializing fresh store:', e);
    }

    // Default Seed with Strict Owner Root Member (ID 1)
    const initial = {
      users: {
        [GENESIS_WALLET]: {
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
          slotRecords: {
            1: { level: 1, totalCapacity: 3, filledCount: 0, occupantIds: [], completedCycles: 0 },
          },
        },
      },
      earnings: [] as EarningsRecord[],
      systemPool: [] as SystemPoolRecord[],
      processedSignatures: {} as Record<string, ProcessedTxRecord>,
      contributions: [] as ContributionRecord[],
      nextUserId: 2,
    };
    this.saveData(initial);
    return initial;
  }

  private saveData(dataToSave = this.data) {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(dataToSave, null, 2), 'utf-8');
    } catch (e) {
      console.error('Failed to write local database to disk:', e);
    }
  }

  async getNextUserId(): Promise<number> {
    const next = this.data.nextUserId || 2;
    this.data.nextUserId = next + 1;
    this.saveData();
    return next;
  }

  async getUser(wallet: string): Promise<UserRecord | null> {
    const user = this.data.users[wallet] || null;
    return user ? enforceOwnerLevels(user) : null;
  }

  async getUserById(id: number): Promise<UserRecord | null> {
    for (const u of Object.values(this.data.users)) {
      if (u.id === id) return enforceOwnerLevels(u);
    }
    return null;
  }

  async getUserByWalletOrId(val: string | number): Promise<UserRecord | null> {
    if (typeof val === 'number' || /^\d+$/.test(String(val))) {
      return this.getUserById(Number(val));
    }
    return this.getUser(String(val));
  }

  async getAllUsers(): Promise<UserRecord[]> {
    return Object.values(this.data.users).map((u) => enforceOwnerLevels(u));
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    // Protect strict owner ID 1 from being overwritten by any other wallet
    if ((user.id === OWNER_ROOT_ID || isOwnerWallet(user.wallet)) && !isOwnerWallet(user.wallet)) {
      throw new Error('Root ID 1 is permanently reserved for the protocol owner.');
    }

    if (isOwnerWallet(user.wallet)) {
      const ownerRecord = enforceOwnerLevels(user);
      if (!ownerRecord.slotRecords) {
        ownerRecord.slotRecords = {
          1: { level: 1, totalCapacity: 3, filledCount: 0, occupantIds: [], completedCycles: 0 },
        };
      }
      this.data.users[GENESIS_WALLET] = ownerRecord;
      this.saveData();
      return ownerRecord;
    }

    if (!user.id) {
      user.id = await this.getNextUserId();
    }
    if (!user.activeLevels) {
      user.activeLevels = [1];
    }
    if (!user.slotRecords) {
      user.slotRecords = {
        1: { level: 1, totalCapacity: 3, filledCount: 0, occupantIds: [], completedCycles: 0 },
      };
    }

    this.data.users[user.wallet] = user;

    // Update direct sponsor's Level 1 slot tracking — auto-recycle & empty spots when full
    // Permanent member list (sponsorId / uplines) remains completely intact.
    if (user.sponsorId && user.sponsorId !== user.id) {
      const sponsor = await this.getUserById(user.sponsorId);
      if (sponsor) {
        if (!sponsor.slotRecords) sponsor.slotRecords = {};
        const prev = sponsor.slotRecords[1] || {
          level: 1,
          totalCapacity: 3,
          filledCount: 0,
          occupantIds: [],
          completedCycles: 0,
        };
        const capacity = prev.totalCapacity || 3;
        const nextOcc = [...(prev.occupantIds || []), user.id];
        if (nextOcc.length >= capacity) {
          sponsor.slotRecords[1] = {
            level: 1,
            totalCapacity: capacity,
            filledCount: 0,
            occupantIds: [],
            completedCycles: (prev.completedCycles || 0) + 1,
          };
        } else {
          sponsor.slotRecords[1] = {
            level: 1,
            totalCapacity: capacity,
            filledCount: nextOcc.length,
            occupantIds: nextOcc,
            completedCycles: prev.completedCycles || 0,
          };
        }
        this.data.users[sponsor.wallet] = sponsor;
      }
    }

    this.saveData();
    return user;
  }

  async activateUserLevel(wallet: string, level: number): Promise<UserRecord> {
    const user = this.data.users[wallet];
    if (!user) {
      throw new Error(`User with wallet ${wallet} not found`);
    }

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
    user.activeLevels = Array.from(levels).sort((a, b) => a - b);

    if (!user.slotRecords) user.slotRecords = {};
    const cfg = MATRIX_LEVELS_CONFIG.find((l) => l.level === level);
    const capacity = cfg ? cfg.slots : Math.pow(2, level - 1);

    if (!user.slotRecords[level]) {
      user.slotRecords[level] = {
        level,
        totalCapacity: capacity,
        filledCount: 0,
        occupantIds: [],
        completedCycles: 0,
      };
    }

    const isNewActivation = !wasAlreadyActive;
    const normalized = enforceOwnerLevels(user);
    this.data.users[wallet] = normalized;

    // Auto-place in sponsor's matching level slot & auto-recycle when capacity is reached
    if (isNewActivation && level > 1 && normalized.sponsorId && normalized.sponsorId !== normalized.id && normalized.id != null) {
      const sponsor = await this.getUserById(normalized.sponsorId);
      if (sponsor && sponsor.activeLevels?.includes(level)) {
        if (!sponsor.slotRecords) sponsor.slotRecords = {};
        const prev = sponsor.slotRecords[level] || {
          level,
          totalCapacity: capacity,
          filledCount: 0,
          occupantIds: [],
          completedCycles: 0,
        };
        const slotCap = prev.totalCapacity || capacity;
        const nextOcc = [...(prev.occupantIds || []), normalized.id];
        if (nextOcc.length >= slotCap) {
          sponsor.slotRecords[level] = {
            level,
            totalCapacity: slotCap,
            filledCount: 0,
            occupantIds: [],
            completedCycles: (prev.completedCycles || 0) + 1,
          };
        } else {
          sponsor.slotRecords[level] = {
            level,
            totalCapacity: slotCap,
            filledCount: nextOcc.length,
            occupantIds: nextOcc,
            completedCycles: prev.completedCycles || 0,
          };
        }
        this.data.users[sponsor.wallet] = sponsor;
      }
    }

    this.saveData();
    return normalized;
  }

  async recycleSlot(wallet: string, level: number): Promise<{ user: UserRecord; cycle: number }> {
    const user = this.data.users[wallet];
    if (!user) {
      throw new Error(`User with wallet ${wallet} not found`);
    }

    if (!user.slotRecords) user.slotRecords = {};
    const cfg = MATRIX_LEVELS_CONFIG.find((l) => l.level === level);
    const capacity = cfg ? cfg.slots : Math.pow(2, level - 1);

    const prev = user.slotRecords[level] || {
      level,
      totalCapacity: capacity,
      filledCount: 0,
      occupantIds: [],
      completedCycles: 0,
    };

    const newCycles = (prev.completedCycles || 0) + 1;
    user.slotRecords[level] = {
      level,
      totalCapacity: capacity,
      filledCount: 0, // NEW slot of SAME LEVEL opens with filledCount 0
      occupantIds: [],
      completedCycles: newCycles,
    };

    const normalized = enforceOwnerLevels(user);
    this.data.users[wallet] = normalized;
    this.saveData();
    return { user: normalized, cycle: newCycles };
  }

  async isSignatureProcessed(signature: string): Promise<boolean> {
    return Boolean(this.data.processedSignatures[signature]);
  }

  async recordProcessedTransaction(record: ProcessedTxRecord): Promise<void> {
    this.data.processedSignatures[record.signature] = record;
    this.saveData();
  }

  async recordEarnings(records: EarningsRecord[]): Promise<void> {
    this.data.earnings.push(...records);
    this.saveData();
  }

  async recordSystemPool(record: SystemPoolRecord): Promise<void> {
    this.data.systemPool.push(record);
    this.saveData();
  }

  async getUserEarnings(wallet: string): Promise<EarningsRecord[]> {
    return this.data.earnings.filter((e) => e.wallet === wallet);
  }

  async getAllEarnings(): Promise<EarningsRecord[]> {
    return this.data.earnings;
  }

  async getAllSystemPoolRecords(): Promise<SystemPoolRecord[]> {
    return this.data.systemPool;
  }

  async getUserReferrals(wallet: string): Promise<{
    l1: UserRecord[];
    l2: UserRecord[];
    l3: UserRecord[];
  }> {
    const all = Object.values(this.data.users);
    const l1 = all.filter((u) => u.upline1 === wallet);
    const l2 = all.filter((u) => u.upline2 === wallet);
    const l3 = all.filter((u) => u.upline3 === wallet);
    return { l1, l2, l3 };
  }

  async getSystemPoolBreakdown(): Promise<SystemPoolBreakdown> {
    let fixedAdminAllocation = 0;
    let level2Reserve = 0;
    let level3Reserve = 0;
    let totalSystemPool = 0;

    for (const pool of this.data.systemPool) {
      fixedAdminAllocation += Number(pool.fixedAmount) || 0;
      level2Reserve += Number(pool.l2ReserveAmount) || 0;
      level3Reserve += Number(pool.l3ReserveAmount) || 0;
      totalSystemPool += Number(pool.totalAmount) || 0;
    }

    return {
      fixedAdminAllocation,
      level2Reserve,
      level3Reserve,
      totalSystemPool,
      totalTreasurySlotFees: fixedAdminAllocation,
    };
  }

  async getGlobalStats(): Promise<{
    totalUsers: number;
    totalDistributed: number;
    systemPool: SystemPoolBreakdown;
  }> {
    const totalUsers = Object.keys(this.data.users).length;
    let totalDistributed = 0;
    for (const earn of this.data.earnings) {
      totalDistributed += Number(earn.amount) || 0;
    }

    const systemPool = await this.getSystemPoolBreakdown();
    return {
      totalUsers,
      totalDistributed,
      systemPool,
    };
  }

  async getContributions(): Promise<ContributionRecord[]> {
    return this.data.contributions || [];
  }

  async createContribution(contribution: ContributionRecord): Promise<void> {
    if (!this.data.contributions) this.data.contributions = [];
    this.data.contributions.unshift(contribution);
    this.saveData();
  }

  async updateContributionStatus(
    id: string,
    status: ContributionRecord['status'],
    grantedRewardAiqx?: number,
    transactionSignature?: string
  ): Promise<void> {
    const c = this.data.contributions.find((item) => item.id === id);
    if (c) {
      c.status = status;
      c.reviewedAt = new Date().toISOString();
      if (grantedRewardAiqx != null) c.grantedRewardAiqx = grantedRewardAiqx;
      if (transactionSignature != null) c.transactionSignature = transactionSignature;
      this.saveData();
    }
  }
}

// Database Factory — Direct PostgreSQL (`pg`) for Railway production
let dbInstance: AppDatabase | undefined;
let pgInstance: PostgresDatabase | undefined;

export function getDatabase(): AppDatabase {
  if (dbInstance) return dbInstance;

  const databaseUrl = (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.PGURL ||
    ''
  ).trim();

  if (databaseUrl && !databaseUrl.includes('placeholder')) {
    pgInstance = new PostgresDatabase(databaseUrl);
    dbInstance = pgInstance;
    console.log('[AIQX DB] Configured Direct PostgreSQL (pg driver).');
    return dbInstance;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      '[AIQX DB] Missing DATABASE_URL environment variable. Attach a PostgreSQL database (e.g. Railway PostgreSQL) and set DATABASE_URL.'
    );
  }

  console.warn(
    '[AIQX DB] DATABASE_URL not set in dev preview — using local JSON fallback. Set DATABASE_URL for PostgreSQL.'
  );
  dbInstance = new LocalFileDatabase();
  return dbInstance;
}

export async function initDatabase(): Promise<void> {
  getDatabase();
  if (pgInstance) {
    await pgInstance.init();
  }
}

export async function closeDatabase(): Promise<void> {
  if (pgInstance) {
    await pgInstance.close();
  }
}
