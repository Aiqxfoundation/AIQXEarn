use anchor_lang::prelude::*;

/// Global Program Protocol State (PDA: ["state"])
#[account]
pub struct ProgramState {
    /// Governance authority (can pause/unpause or transfer authority)
    pub authority: Pubkey,
    /// Official AIQX SPL Token Mint (6 decimals)
    pub token_mint: Pubkey,
    /// Official Protocol Treasury Wallet (2SSHcFVHfiCdxYUyBwBWzULaAjQbixujKZCSKwwT8n1o)
    pub treasury_wallet: Pubkey,
    /// Protocol-owned Slot Activation Reserve Vault PDA (receives 15 AIQX on initial joining)
    pub slot_reserve_vault: Pubkey,
    /// Root Genesis User Wallet (User ID 1)
    pub root_wallet: Pubkey,
    /// Total registered members counter
    pub total_members: u64,
    /// Total AIQX distributed to members (atomic token units)
    pub total_distributed: u64,
    /// Total slot activation fees sent to Treasury (atomic token units)
    pub total_treasury_collected: u64,
    /// Emergency pause switch controlled by governance authority
    pub paused: bool,
    /// Bump seed for ProgramState PDA
    pub bump: u8,
    /// Bump seed for slot_reserve_vault PDA
    pub slot_vault_bump: u8,
}

impl ProgramState {
    pub const LEN: usize = 8 + 32 + 32 + 32 + 32 + 32 + 8 + 8 + 8 + 1 + 1 + 1;
}

/// On-Chain User Account (PDA: ["user", user_wallet])
#[account]
pub struct UserAccount {
    /// Unique permanent sequential ID (1 = Root, 2 = 2nd member, ...)
    pub user_id: u64,
    /// Member Solana Wallet
    pub wallet: Pubkey,
    /// Permanent Sponsor User ID
    pub sponsor_id: u64,
    /// Direct Sponsor Wallet Address (L1)
    pub sponsor_wallet: Pubkey,
    /// Verified Indirect Upline Wallet Address (L2)
    pub upline2_wallet: Pubkey,
    /// Verified Third-Line Upline Wallet Address (L3)
    pub upline3_wallet: Pubkey,
    /// Matrix placement parent ID for spillover
    pub matrix_parent_id: u64,
    /// Registration Unix timestamp
    pub registration_timestamp: i64,
    /// Bitmap of active tiers (bit 0 = Tier 1, bit 1 = Tier 2, ..., bit 4 = Tier 5)
    pub active_levels_mask: u16,
    /// Total personal direct referrals count
    pub direct_referrals_count: u32,
    /// Direct commission received (atomic token units)
    pub direct_earnings: u64,
    /// Indirect commission received (atomic token units)
    pub indirect_earnings: u64,
    /// Third line commission received (atomic token units)
    pub third_line_earnings: u64,
    /// Crossover commission received (atomic token units)
    pub crossover_earnings: u64,
    /// Total commission received (atomic token units)
    pub total_earnings: u64,
    /// Bump seed for UserAccount PDA
    pub bump: u8,
}

impl UserAccount {
    pub const LEN: usize =
        8 + 8 + 32 + 8 + 32 + 32 + 32 + 8 + 8 + 2 + 4 + 8 + 8 + 8 + 8 + 8 + 1;

    pub fn is_level_active(&self, level: u8) -> bool {
        if level < MatrixMath::MIN_LEVEL || level > MatrixMath::MAX_LEVEL {
            return false;
        }
        (self.active_levels_mask & (1u16 << (level - 1))) != 0
    }

    pub fn activate_level(&mut self, level: u8) {
        if level >= MatrixMath::MIN_LEVEL && level <= MatrixMath::MAX_LEVEL {
            self.active_levels_mask |= 1u16 << (level - 1);
        }
    }
}

/// On-Chain Slot Record for a given Tier (PDA: ["slot", user_wallet, level])
#[account]
pub struct LevelSlotRecord {
    pub user_id: u64,
    pub wallet: Pubkey,
    pub level: u8,
    pub capacity: u32,
    pub filled_count: u32,
    pub cycles_completed: u32,
    pub bump: u8,
}

impl LevelSlotRecord {
    pub const LEN: usize = 8 + 8 + 32 + 1 + 4 + 4 + 4 + 1;
}

/// Canonical 5-Tier AIQX Independent Matrix Math Constants
/// Tier 1 (Starter): 3 spots,  100 AIQX (50/30/5 + 15 fee)
/// Tier 2 (Builder): 4 spots,  200 AIQX (100/60/10 + 30 fee)
/// Tier 3 (Leader):  5 spots,  400 AIQX (200/120/20 + 60 fee)
/// Tier 4 (Partner): 6 spots,  800 AIQX (400/240/40 + 120 fee)
/// Tier 5 (Founder): 7 spots, 1600 AIQX (800/480/80 + 240 fee)
pub struct MatrixMath;

impl MatrixMath {
    pub const MIN_LEVEL: u8 = 1;
    pub const MAX_LEVEL: u8 = 5;
    pub const ALL_LEVELS_MASK: u16 = 0x1F; // Bits 0..=4 for Tiers 1..=5
    pub const TOKEN_DECIMALS: u8 = 6;
    pub const DECIMALS_MULTIPLIER: u64 = 1_000_000;

    // Mechanism 1: Initial Joining (100 AIQX total; Treasury receives 0)
    pub const JOIN_L1_AIQX: u64 = 50;
    pub const JOIN_L2_AIQX: u64 = 30;
    pub const JOIN_L3_AIQX: u64 = 5;
    pub const JOIN_SLOT_RESERVE_AIQX: u64 = 15;

    // Mechanism 2: Same-Level Slot Recycling (100 AIQX total)
    pub const RECYCLE_UPLINE_AIQX: u64 = 50;
    pub const RECYCLE_TREASURY_AIQX: u64 = 10;
    pub const RECYCLE_LEADER1_AIQX: u64 = 20;
    pub const RECYCLE_LEADER2_AIQX: u64 = 12;
    pub const RECYCLE_LEADER3_AIQX: u64 = 8;

    /// Direct reward (50%): 50, 100, 200, 400, 800 AIQX
    pub fn direct_reward(level: u8) -> Option<u64> {
        if level < Self::MIN_LEVEL || level > Self::MAX_LEVEL {
            return None;
        }
        50u64.checked_mul(1u64 << (level - 1))
    }

    /// Indirect reward (30%): 30, 60, 120, 240, 480 AIQX
    pub fn indirect_reward(level: u8) -> Option<u64> {
        if level < Self::MIN_LEVEL || level > Self::MAX_LEVEL {
            return None;
        }
        30u64.checked_mul(1u64 << (level - 1))
    }

    /// Third-line reward (5%): 5, 10, 20, 40, 80 AIQX
    pub fn third_line_reward(level: u8) -> Option<u64> {
        if level < Self::MIN_LEVEL || level > Self::MAX_LEVEL {
            return None;
        }
        5u64.checked_mul(1u64 << (level - 1))
    }

    /// Slot activation fee (15%, sent strictly to Treasury on upgrades): 15, 30, 60, 120, 240 AIQX
    pub fn slot_activation_fee(level: u8) -> Option<u64> {
        if level < Self::MIN_LEVEL || level > Self::MAX_LEVEL {
            return None;
        }
        15u64.checked_mul(1u64 << (level - 1))
    }

    /// Total package fee (100%): 100, 200, 400, 800, 1600 AIQX
    pub fn total_package_fee(level: u8) -> Option<u64> {
        if level < Self::MIN_LEVEL || level > Self::MAX_LEVEL {
            return None;
        }
        100u64.checked_mul(1u64 << (level - 1))
    }

    /// Exact spot capacities per tier: L1=3, L2=4, L3=5, L4=6, L5=7
    pub fn slot_capacity(level: u8) -> Option<u32> {
        match level {
            1 => Some(3),
            2 => Some(4),
            3 => Some(5),
            4 => Some(6),
            5 => Some(7),
            _ => None,
        }
    }
}
