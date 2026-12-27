use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

pub mod errors;
pub mod state;

use errors::MatrixError;
use state::*;

// PLACEHOLDER valid 32-byte Base58 Program ID.
// Replace automatically with your real deploy keypair via `anchor keys sync`
// before running `scripts/deploy-mainnet.sh`.
declare_id!("AiqxMatrix1111111111111111111111111111111111");

#[program]
pub mod aiqx_matrix {
    use super::*;

    /// 1. Initialize Protocol State, Slot Reserve Vault PDA, Root User (#1), and Root Tier-1 Slot.
    pub fn initialize(
        ctx: Context<Initialize>,
        treasury_wallet: Pubkey,
    ) -> Result<()> {
        require!(
            treasury_wallet != Pubkey::default(),
            MatrixError::ZeroAddressNotAllowed
        );
        require!(
            ctx.accounts.token_mint.decimals == MatrixMath::TOKEN_DECIMALS,
            MatrixError::InvalidDecimals
        );

        let state = &mut ctx.accounts.program_state;
        state.authority = ctx.accounts.authority.key();
        state.token_mint = ctx.accounts.token_mint.key();
        state.treasury_wallet = treasury_wallet;
        state.slot_reserve_vault = ctx.accounts.slot_reserve_vault.key();
        state.root_wallet = ctx.accounts.authority.key();
        state.total_members = 1; // Root is member #1
        state.total_distributed = 0;
        state.total_treasury_collected = 0;
        state.paused = false;
        state.bump = ctx.bumps.program_state;
        state.slot_vault_bump = ctx.bumps.slot_reserve_vault;

        // Initialize Root User with ID 1 and all 5 tiers active (0x1F)
        let root_user = &mut ctx.accounts.root_user;
        root_user.user_id = 1;
        root_user.wallet = ctx.accounts.authority.key();
        root_user.sponsor_id = 0;
        root_user.sponsor_wallet = Pubkey::default();
        root_user.upline2_wallet = Pubkey::default();
        root_user.upline3_wallet = Pubkey::default();
        root_user.matrix_parent_id = 0;
        root_user.registration_timestamp = Clock::get()?.unix_timestamp;
        root_user.active_levels_mask = MatrixMath::ALL_LEVELS_MASK;
        root_user.direct_referrals_count = 0;
        root_user.direct_earnings = 0;
        root_user.indirect_earnings = 0;
        root_user.third_line_earnings = 0;
        root_user.crossover_earnings = 0;
        root_user.total_earnings = 0;
        root_user.bump = ctx.bumps.root_user;

        // Initialize Root Tier 1 slot record (capacity 3)
        let root_slot = &mut ctx.accounts.root_level1_slot;
        root_slot.user_id = 1;
        root_slot.wallet = ctx.accounts.authority.key();
        root_slot.level = 1;
        root_slot.capacity = MatrixMath::slot_capacity(1).ok_or(MatrixError::InvalidMatrixLevel)?;
        root_slot.filled_count = 0;
        root_slot.cycles_completed = 0;
        root_slot.bump = ctx.bumps.root_level1_slot;

        emit!(ProtocolInitialized {
            authority: state.authority,
            token_mint: state.token_mint,
            treasury_wallet: state.treasury_wallet,
            slot_reserve_vault: state.slot_reserve_vault,
            root_wallet: state.root_wallet,
        });

        Ok(())
    }

    /// 2. Initialize a LevelSlotRecord PDA for any active tier (e.g., Root tiers 2..=5).
    pub fn ensure_slot_record(
        ctx: Context<EnsureSlotRecord>,
        target_level: u8,
    ) -> Result<()> {
        require!(!ctx.accounts.program_state.paused, MatrixError::ProgramPaused);
        require!(
            target_level >= MatrixMath::MIN_LEVEL && target_level <= MatrixMath::MAX_LEVEL,
            MatrixError::InvalidMatrixLevel
        );
        require!(
            ctx.accounts.user_account.is_level_active(target_level),
            MatrixError::LevelNotActive
        );

        let capacity = MatrixMath::slot_capacity(target_level)
            .ok_or(MatrixError::InvalidMatrixLevel)?;
        let slot_record = &mut ctx.accounts.slot_record;
        slot_record.user_id = ctx.accounts.user_account.user_id;
        slot_record.wallet = ctx.accounts.user_account.wallet;
        slot_record.level = target_level;
        slot_record.capacity = capacity;
        slot_record.filled_count = 0;
        slot_record.cycles_completed = 0;
        slot_record.bump = ctx.bumps.slot_record;

        Ok(())
    }

    /// 3. Authority-only emergency pause toggle.
    pub fn set_paused(ctx: Context<AdminAction>, paused: bool) -> Result<()> {
        ctx.accounts.program_state.paused = paused;
        emit!(PauseStateChanged {
            authority: ctx.accounts.authority.key(),
            paused,
        });
        Ok(())
    }

    /// 4. Authority-only governance transfer (rejects zero address).
    pub fn transfer_authority(
        ctx: Context<AdminAction>,
        new_authority: Pubkey,
    ) -> Result<()> {
        require!(
            new_authority != Pubkey::default(),
            MatrixError::ZeroAddressNotAllowed
        );
        let previous = ctx.accounts.program_state.authority;
        ctx.accounts.program_state.authority = new_authority;
        emit!(AuthorityTransferred {
            previous_authority: previous,
            new_authority,
        });
        Ok(())
    }

    /// 5. MECHANISM 1: Initial Joining (100 AIQX)
    /// Split: 50 L1, 30 L2, 5 L3, 15 Slot Reserve Vault PDA.
    /// STRICT RULE: Treasury receives 0 from initial joining.
    pub fn register_user(
        ctx: Context<RegisterUser>,
        sponsor_id: u64,
        matrix_parent_id: u64,
    ) -> Result<()> {
        require!(!ctx.accounts.program_state.paused, MatrixError::ProgramPaused);

        // Self-referral check against signer pubkey (NOT uninitialized new_user.wallet)
        require!(
            ctx.accounts.payer.key() != ctx.accounts.sponsor_account.wallet,
            MatrixError::SelfReferralProhibited
        );

        let total_members_before = ctx.accounts.program_state.total_members;
        require!(
            matrix_parent_id >= 1 && matrix_parent_id <= total_members_before,
            MatrixError::InvalidMatrixParent
        );

        // Enforce exact on-chain upline chain (with Root fallback when chain terminates)
        let root_wallet = ctx.accounts.program_state.root_wallet;
        let expected_upline2 = if ctx.accounts.sponsor_account.sponsor_wallet != Pubkey::default() {
            ctx.accounts.sponsor_account.sponsor_wallet
        } else {
            root_wallet
        };
        require!(
            ctx.accounts.upline2_account.wallet == expected_upline2,
            MatrixError::InvalidUplineChain
        );

        let expected_upline3 = if ctx.accounts.upline2_account.sponsor_wallet != Pubkey::default() {
            ctx.accounts.upline2_account.sponsor_wallet
        } else {
            root_wallet
        };
        require!(
            ctx.accounts.upline3_account.wallet == expected_upline3,
            MatrixError::InvalidUplineChain
        );

        let new_user_id = total_members_before
            .checked_add(1)
            .ok_or(MatrixError::MathOverflow)?;

        let l1_amount = MatrixMath::JOIN_L1_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let l2_amount = MatrixMath::JOIN_L2_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let l3_amount = MatrixMath::JOIN_L3_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let slot_fee = MatrixMath::JOIN_SLOT_RESERVE_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let total_transfer = l1_amount
            .checked_add(l2_amount)
            .and_then(|v| v.checked_add(l3_amount))
            .and_then(|v| v.checked_add(slot_fee))
            .ok_or(MatrixError::MathOverflow)?;

        // 1. Transfer 50 AIQX to Direct Referral Sponsor (L1)
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.upline1_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            l1_amount,
        )?;

        // 2. Transfer 30 AIQX to Indirect Referral (L2 or Root fallback)
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.upline2_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            l2_amount,
        )?;

        // 3. Transfer 5 AIQX to Third-Line Referral (L3 or Root fallback)
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.upline3_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            l3_amount,
        )?;

        // 4. Transfer 15 AIQX strictly to Protocol Slot Reserve Vault PDA (Treasury gets 0)
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.slot_reserve_vault.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            slot_fee,
        )?;

        // Update global protocol stats
        let state = &mut ctx.accounts.program_state;
        state.total_members = new_user_id;
        state.total_distributed = state
            .total_distributed
            .checked_add(total_transfer)
            .ok_or(MatrixError::MathOverflow)?;

        // Update sponsor direct stats
        let sponsor = &mut ctx.accounts.sponsor_account;
        sponsor.direct_earnings = sponsor
            .direct_earnings
            .checked_add(l1_amount)
            .ok_or(MatrixError::MathOverflow)?;
        sponsor.total_earnings = sponsor
            .total_earnings
            .checked_add(l1_amount)
            .ok_or(MatrixError::MathOverflow)?;
        sponsor.direct_referrals_count = sponsor
            .direct_referrals_count
            .checked_add(1)
            .ok_or(MatrixError::MathOverflow)?;

        // Record slot fill on sponsor's Tier 1 slot (capped at capacity so unrecycled sponsors cannot DoS joins)
        let sponsor_slot = &mut ctx.accounts.sponsor_slot_record;
        require!(
            sponsor_slot.wallet == sponsor.wallet && sponsor_slot.level == 1,
            MatrixError::InvalidSlotRecord
        );
        sponsor_slot.filled_count = sponsor_slot
            .filled_count
            .saturating_add(1)
            .min(sponsor_slot.capacity);

        // Populate new on-chain member account
        let new_user = &mut ctx.accounts.new_user;
        new_user.user_id = new_user_id;
        new_user.wallet = ctx.accounts.payer.key();
        new_user.sponsor_id = sponsor_id;
        new_user.sponsor_wallet = sponsor.wallet;
        new_user.upline2_wallet = ctx.accounts.upline2_account.wallet;
        new_user.upline3_wallet = ctx.accounts.upline3_account.wallet;
        new_user.matrix_parent_id = matrix_parent_id;
        new_user.registration_timestamp = Clock::get()?.unix_timestamp;
        new_user.active_levels_mask = 1; // Tier 1 active
        new_user.direct_referrals_count = 0;
        new_user.direct_earnings = 0;
        new_user.indirect_earnings = 0;
        new_user.third_line_earnings = 0;
        new_user.crossover_earnings = 0;
        new_user.total_earnings = 0;
        new_user.bump = ctx.bumps.new_user;

        // Initialize new member's Tier 1 slot record (capacity 3)
        let new_slot = &mut ctx.accounts.new_user_slot_record;
        new_slot.user_id = new_user_id;
        new_slot.wallet = ctx.accounts.payer.key();
        new_slot.level = 1;
        new_slot.capacity = MatrixMath::slot_capacity(1).ok_or(MatrixError::InvalidMatrixLevel)?;
        new_slot.filled_count = 0;
        new_slot.cycles_completed = 0;
        new_slot.bump = ctx.bumps.new_user_slot_record;

        emit!(UserRegistered {
            user_id: new_user_id,
            wallet: new_user.wallet,
            sponsor_id,
            sponsor_wallet: sponsor.wallet,
            upline2_wallet: new_user.upline2_wallet,
            upline3_wallet: new_user.upline3_wallet,
            matrix_parent_id,
        });

        Ok(())
    }

    /// 6. Activate Tier Upgrade (Tiers 2 through 5 — independent tiers)
    /// STRICT RULE: 15% Slot Activation Fee transfers directly to Treasury.
    /// 85% commission pool transfers to verified qualified uplines (or Root fallback).
    pub fn activate_level(ctx: Context<ActivateLevel>, target_level: u8) -> Result<()> {
        require!(!ctx.accounts.program_state.paused, MatrixError::ProgramPaused);
        require!(
            target_level >= 2 && target_level <= MatrixMath::MAX_LEVEL,
            MatrixError::InvalidMatrixLevel
        );
        require!(
            !ctx.accounts.user_account.is_level_active(target_level),
            MatrixError::LevelAlreadyActive
        );

        let root_wallet = ctx.accounts.program_state.root_wallet;
        let payer_key = ctx.accounts.payer.key();

        // Validate every commission recipient is registered, not payer, and qualified for target_level (or Root)
        for recipient in [
            &ctx.accounts.recipient1_account,
            &ctx.accounts.recipient2_account,
            &ctx.accounts.recipient3_account,
        ] {
            require!(
                recipient.wallet != payer_key,
                MatrixError::SelfReferralProhibited
            );
            require!(
                recipient.is_level_active(target_level) || recipient.wallet == root_wallet,
                MatrixError::InvalidRecipientAccount
            );
        }

        let slot_fee = MatrixMath::slot_activation_fee(target_level)
            .and_then(|v| v.checked_mul(MatrixMath::DECIMALS_MULTIPLIER))
            .ok_or(MatrixError::MathOverflow)?;
        let direct_amt = MatrixMath::direct_reward(target_level)
            .and_then(|v| v.checked_mul(MatrixMath::DECIMALS_MULTIPLIER))
            .ok_or(MatrixError::MathOverflow)?;
        let indirect_amt = MatrixMath::indirect_reward(target_level)
            .and_then(|v| v.checked_mul(MatrixMath::DECIMALS_MULTIPLIER))
            .ok_or(MatrixError::MathOverflow)?;
        let third_line_amt = MatrixMath::third_line_reward(target_level)
            .and_then(|v| v.checked_mul(MatrixMath::DECIMALS_MULTIPLIER))
            .ok_or(MatrixError::MathOverflow)?;
        let commission_total = direct_amt
            .checked_add(indirect_amt)
            .and_then(|v| v.checked_add(third_line_amt))
            .ok_or(MatrixError::MathOverflow)?;

        // 1. STRICT RULE: 15% Slot Activation Fee directly to Treasury
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.treasury_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            slot_fee,
        )?;

        // 2. Direct commission (50%)
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.recipient1_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            direct_amt,
        )?;

        // 3. Indirect commission (30%)
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.recipient2_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            indirect_amt,
        )?;

        // 4. Third-line commission (5%)
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.recipient3_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            third_line_amt,
        )?;

        let state = &mut ctx.accounts.program_state;
        state.total_treasury_collected = state
            .total_treasury_collected
            .checked_add(slot_fee)
            .ok_or(MatrixError::MathOverflow)?;
        state.total_distributed = state
            .total_distributed
            .checked_add(commission_total)
            .ok_or(MatrixError::MathOverflow)?;

        let user = &mut ctx.accounts.user_account;
        user.activate_level(target_level);

        // Initialize the user's slot record for this tier
        let capacity = MatrixMath::slot_capacity(target_level)
            .ok_or(MatrixError::InvalidMatrixLevel)?;
        let slot_record = &mut ctx.accounts.slot_record;
        slot_record.user_id = user.user_id;
        slot_record.wallet = user.wallet;
        slot_record.level = target_level;
        slot_record.capacity = capacity;
        slot_record.filled_count = 0;
        slot_record.cycles_completed = 0;
        slot_record.bump = ctx.bumps.slot_record;

        emit!(LevelActivated {
            user_id: user.user_id,
            wallet: user.wallet,
            level: target_level,
            slot_fee,
            recipient1: ctx.accounts.recipient1_account.wallet,
            recipient2: ctx.accounts.recipient2_account.wallet,
            recipient3: ctx.accounts.recipient3_account.wallet,
        });

        Ok(())
    }

    /// 7. MECHANISM 2: Same-Level Slot Recycling (100 AIQX)
    /// Trigger: Only allowed once the slot is completely filled (`filled_count >= capacity`).
    /// Split:
    /// a) 50 AIQX to Eligible Upline (nearest qualified upline for target_level, or Root)
    /// b) 10 AIQX to Official Protocol Treasury
    /// c) 40 AIQX to Top 3 Downline Leaders (20, 12, 8 AIQX)
    pub fn recycle_slot(ctx: Context<RecycleSlot>, target_level: u8) -> Result<()> {
        require!(!ctx.accounts.program_state.paused, MatrixError::ProgramPaused);
        require!(
            target_level >= MatrixMath::MIN_LEVEL && target_level <= MatrixMath::MAX_LEVEL,
            MatrixError::InvalidMatrixLevel
        );

        let user = &ctx.accounts.user_account;
        require!(
            user.is_level_active(target_level),
            MatrixError::LevelNotActive
        );

        let slot_record = &mut ctx.accounts.slot_record;
        require!(
            slot_record.wallet == user.wallet
                && slot_record.user_id == user.user_id
                && slot_record.level == target_level,
            MatrixError::InvalidSlotRecord
        );
        require!(
            slot_record.filled_count >= slot_record.capacity,
            MatrixError::SlotNotFull
        );

        let root_wallet = ctx.accounts.program_state.root_wallet;
        let payer_key = ctx.accounts.payer.key();

        // Validate eligible upline is registered, not payer, and qualified for target_level (or Root)
        require!(
            ctx.accounts.eligible_upline_account.wallet != payer_key,
            MatrixError::SelfReferralProhibited
        );
        require!(
            ctx.accounts.eligible_upline_account.is_level_active(target_level)
                || ctx.accounts.eligible_upline_account.wallet == root_wallet,
            MatrixError::InvalidRecipientAccount
        );

        // Validate leader recipients are registered accounts and not the recycling payer
        for leader in [
            &ctx.accounts.leader1_account,
            &ctx.accounts.leader2_account,
            &ctx.accounts.leader3_account,
        ] {
            require!(
                leader.wallet != payer_key,
                MatrixError::SelfReferralProhibited
            );
        }

        let upline_recycle_amount = MatrixMath::RECYCLE_UPLINE_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let treasury_recycle_amount = MatrixMath::RECYCLE_TREASURY_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let leader1_amount = MatrixMath::RECYCLE_LEADER1_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let leader2_amount = MatrixMath::RECYCLE_LEADER2_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let leader3_amount = MatrixMath::RECYCLE_LEADER3_AIQX
            .checked_mul(MatrixMath::DECIMALS_MULTIPLIER)
            .ok_or(MatrixError::MathOverflow)?;
        let member_distributed = upline_recycle_amount
            .checked_add(leader1_amount)
            .and_then(|v| v.checked_add(leader2_amount))
            .and_then(|v| v.checked_add(leader3_amount))
            .ok_or(MatrixError::MathOverflow)?;

        // a) 50 AIQX to Eligible Upline
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.eligible_upline_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            upline_recycle_amount,
        )?;

        // b) 10 AIQX to Official Treasury
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.treasury_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            treasury_recycle_amount,
        )?;

        // c) 40 AIQX to Top 3 Downline Leaders (20 / 12 / 8)
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.leader1_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            leader1_amount,
        )?;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.leader2_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            leader2_amount,
        )?;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.payer_token_account.to_account_info(),
                    to: ctx.accounts.leader3_token_account.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            leader3_amount,
        )?;

        let state = &mut ctx.accounts.program_state;
        state.total_treasury_collected = state
            .total_treasury_collected
            .checked_add(treasury_recycle_amount)
            .ok_or(MatrixError::MathOverflow)?;
        state.total_distributed = state
            .total_distributed
            .checked_add(member_distributed)
            .ok_or(MatrixError::MathOverflow)?;

        slot_record.cycles_completed = slot_record
            .cycles_completed
            .checked_add(1)
            .ok_or(MatrixError::MathOverflow)?;
        slot_record.filled_count = 0;

        emit!(SlotRecycled {
            user_id: user.user_id,
            wallet: user.wallet,
            level: target_level,
            cycle: slot_record.cycles_completed,
            eligible_upline: ctx.accounts.eligible_upline_account.wallet,
            leader1: ctx.accounts.leader1_account.wallet,
            leader2: ctx.accounts.leader2_account.wallet,
            leader3: ctx.accounts.leader3_account.wallet,
        });

        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(
        init,
        payer = authority,
        space = ProgramState::LEN,
        seeds = [b"state"],
        bump
    )]
    pub program_state: Box<Account<'info, ProgramState>>,

    pub token_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = authority,
        token::mint = token_mint,
        token::authority = program_state,
        seeds = [b"slot_vault"],
        bump
    )]
    pub slot_reserve_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = authority,
        space = UserAccount::LEN,
        seeds = [b"user", authority.key().as_ref()],
        bump
    )]
    pub root_user: Box<Account<'info, UserAccount>>,

    #[account(
        init,
        payer = authority,
        space = LevelSlotRecord::LEN,
        seeds = [b"slot", authority.key().as_ref(), &[1u8]],
        bump
    )]
    pub root_level1_slot: Box<Account<'info, LevelSlotRecord>>,

    #[account(mut)]
    pub authority: Signer<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(target_level: u8)]
pub struct EnsureSlotRecord<'info> {
    #[account(
        seeds = [b"state"],
        bump = program_state.bump
    )]
    pub program_state: Box<Account<'info, ProgramState>>,

    #[account(
        seeds = [b"user", user_account.wallet.as_ref()],
        bump = user_account.bump
    )]
    pub user_account: Box<Account<'info, UserAccount>>,

    #[account(
        init,
        payer = payer,
        space = LevelSlotRecord::LEN,
        seeds = [b"slot", user_account.wallet.as_ref(), &[target_level]],
        bump
    )]
    pub slot_record: Box<Account<'info, LevelSlotRecord>>,

    #[account(mut)]
    pub payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminAction<'info> {
    #[account(
        mut,
        seeds = [b"state"],
        bump = program_state.bump,
        has_one = authority @ MatrixError::Unauthorized
    )]
    pub program_state: Box<Account<'info, ProgramState>>,

    pub authority: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(sponsor_id: u64)]
pub struct RegisterUser<'info> {
    #[account(
        mut,
        seeds = [b"state"],
        bump = program_state.bump
    )]
    pub program_state: Box<Account<'info, ProgramState>>,

    #[account(
        init,
        payer = payer,
        space = UserAccount::LEN,
        seeds = [b"user", payer.key().as_ref()],
        bump
    )]
    pub new_user: Box<Account<'info, UserAccount>>,

    #[account(
        init,
        payer = payer,
        space = LevelSlotRecord::LEN,
        seeds = [b"slot", payer.key().as_ref(), &[1u8]],
        bump
    )]
    pub new_user_slot_record: Box<Account<'info, LevelSlotRecord>>,

    #[account(
        mut,
        seeds = [b"user", sponsor_account.wallet.as_ref()],
        bump = sponsor_account.bump,
        constraint = sponsor_account.user_id == sponsor_id @ MatrixError::SponsorNotFound
    )]
    pub sponsor_account: Box<Account<'info, UserAccount>>,

    #[account(
        mut,
        seeds = [b"slot", sponsor_account.wallet.as_ref(), &[1u8]],
        bump = sponsor_slot_record.bump
    )]
    pub sponsor_slot_record: Box<Account<'info, LevelSlotRecord>>,

    #[account(
        seeds = [b"user", upline2_account.wallet.as_ref()],
        bump = upline2_account.bump
    )]
    pub upline2_account: Box<Account<'info, UserAccount>>,

    #[account(
        seeds = [b"user", upline3_account.wallet.as_ref()],
        bump = upline3_account.bump
    )]
    pub upline3_account: Box<Account<'info, UserAccount>>,

    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        mut,
        constraint = payer_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = payer_token_account.owner == payer.key() @ MatrixError::InvalidTokenOwner
    )]
    pub payer_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = upline1_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = upline1_token_account.owner == sponsor_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub upline1_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = upline2_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = upline2_token_account.owner == upline2_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub upline2_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = upline3_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = upline3_token_account.owner == upline3_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub upline3_token_account: Box<Account<'info, TokenAccount>>,

    /// 15 AIQX Slot Activation Reserve Vault PDA (Treasury receives 0 from initial joining)
    #[account(
        mut,
        address = program_state.slot_reserve_vault @ MatrixError::InvalidTokenOwner,
        constraint = slot_reserve_vault.mint == program_state.token_mint @ MatrixError::InvalidTokenMint
    )]
    pub slot_reserve_vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(target_level: u8)]
pub struct ActivateLevel<'info> {
    #[account(
        mut,
        seeds = [b"state"],
        bump = program_state.bump
    )]
    pub program_state: Box<Account<'info, ProgramState>>,

    #[account(
        mut,
        seeds = [b"user", payer.key().as_ref()],
        bump = user_account.bump
    )]
    pub user_account: Box<Account<'info, UserAccount>>,

    #[account(
        init,
        payer = payer,
        space = LevelSlotRecord::LEN,
        seeds = [b"slot", payer.key().as_ref(), &[target_level]],
        bump
    )]
    pub slot_record: Box<Account<'info, LevelSlotRecord>>,

    #[account(
        seeds = [b"user", recipient1_account.wallet.as_ref()],
        bump = recipient1_account.bump
    )]
    pub recipient1_account: Box<Account<'info, UserAccount>>,

    #[account(
        seeds = [b"user", recipient2_account.wallet.as_ref()],
        bump = recipient2_account.bump
    )]
    pub recipient2_account: Box<Account<'info, UserAccount>>,

    #[account(
        seeds = [b"user", recipient3_account.wallet.as_ref()],
        bump = recipient3_account.bump
    )]
    pub recipient3_account: Box<Account<'info, UserAccount>>,

    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        mut,
        constraint = payer_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = payer_token_account.owner == payer.key() @ MatrixError::InvalidTokenOwner
    )]
    pub payer_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = recipient1_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = recipient1_token_account.owner == recipient1_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub recipient1_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = recipient2_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = recipient2_token_account.owner == recipient2_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub recipient2_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = recipient3_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = recipient3_token_account.owner == recipient3_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub recipient3_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = treasury_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = treasury_token_account.owner == program_state.treasury_wallet @ MatrixError::InvalidTreasuryAddress
    )]
    pub treasury_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(target_level: u8)]
pub struct RecycleSlot<'info> {
    #[account(
        mut,
        seeds = [b"state"],
        bump = program_state.bump
    )]
    pub program_state: Box<Account<'info, ProgramState>>,

    #[account(
        seeds = [b"user", payer.key().as_ref()],
        bump = user_account.bump
    )]
    pub user_account: Box<Account<'info, UserAccount>>,

    #[account(
        mut,
        seeds = [b"slot", payer.key().as_ref(), &[target_level]],
        bump = slot_record.bump
    )]
    pub slot_record: Box<Account<'info, LevelSlotRecord>>,

    #[account(
        seeds = [b"user", eligible_upline_account.wallet.as_ref()],
        bump = eligible_upline_account.bump
    )]
    pub eligible_upline_account: Box<Account<'info, UserAccount>>,

    #[account(
        seeds = [b"user", leader1_account.wallet.as_ref()],
        bump = leader1_account.bump
    )]
    pub leader1_account: Box<Account<'info, UserAccount>>,

    #[account(
        seeds = [b"user", leader2_account.wallet.as_ref()],
        bump = leader2_account.bump
    )]
    pub leader2_account: Box<Account<'info, UserAccount>>,

    #[account(
        seeds = [b"user", leader3_account.wallet.as_ref()],
        bump = leader3_account.bump
    )]
    pub leader3_account: Box<Account<'info, UserAccount>>,

    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        mut,
        constraint = payer_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = payer_token_account.owner == payer.key() @ MatrixError::InvalidTokenOwner
    )]
    pub payer_token_account: Box<Account<'info, TokenAccount>>,

    /// a) 50 AIQX to Eligible Upline (qualified for target_level or Root)
    #[account(
        mut,
        constraint = eligible_upline_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = eligible_upline_token_account.owner == eligible_upline_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub eligible_upline_token_account: Box<Account<'info, TokenAccount>>,

    /// b) 10 AIQX to Official Treasury Wallet
    #[account(
        mut,
        constraint = treasury_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = treasury_token_account.owner == program_state.treasury_wallet @ MatrixError::InvalidTreasuryAddress
    )]
    pub treasury_token_account: Box<Account<'info, TokenAccount>>,

    /// c) 40 AIQX to Top 3 Leaders (20, 12, 8 AIQX)
    #[account(
        mut,
        constraint = leader1_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = leader1_token_account.owner == leader1_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub leader1_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = leader2_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = leader2_token_account.owner == leader2_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub leader2_token_account: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = leader3_token_account.mint == program_state.token_mint @ MatrixError::InvalidTokenMint,
        constraint = leader3_token_account.owner == leader3_account.wallet @ MatrixError::InvalidTokenOwner
    )]
    pub leader3_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

#[event]
pub struct ProtocolInitialized {
    pub authority: Pubkey,
    pub token_mint: Pubkey,
    pub treasury_wallet: Pubkey,
    pub slot_reserve_vault: Pubkey,
    pub root_wallet: Pubkey,
}

#[event]
pub struct PauseStateChanged {
    pub authority: Pubkey,
    pub paused: bool,
}

#[event]
pub struct AuthorityTransferred {
    pub previous_authority: Pubkey,
    pub new_authority: Pubkey,
}

#[event]
pub struct UserRegistered {
    pub user_id: u64,
    pub wallet: Pubkey,
    pub sponsor_id: u64,
    pub sponsor_wallet: Pubkey,
    pub upline2_wallet: Pubkey,
    pub upline3_wallet: Pubkey,
    pub matrix_parent_id: u64,
}

#[event]
pub struct LevelActivated {
    pub user_id: u64,
    pub wallet: Pubkey,
    pub level: u8,
    pub slot_fee: u64,
    pub recipient1: Pubkey,
    pub recipient2: Pubkey,
    pub recipient3: Pubkey,
}

#[event]
pub struct SlotRecycled {
    pub user_id: u64,
    pub wallet: Pubkey,
    pub level: u8,
    pub cycle: u32,
    pub eligible_upline: Pubkey,
    pub leader1: Pubkey,
    pub leader2: Pubkey,
    pub leader3: Pubkey,
}
