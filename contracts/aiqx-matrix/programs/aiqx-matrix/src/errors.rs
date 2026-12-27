use anchor_lang::prelude::*;

#[error_code]
pub enum MatrixError {
    #[msg("User is already registered in AIQX Matrix.")]
    UserAlreadyRegistered,
    #[msg("Self-referral or self-payout is strictly prohibited.")]
    SelfReferralProhibited,
    #[msg("Sponsor user account does not match the provided sponsor ID.")]
    SponsorNotFound,
    #[msg("Invalid Matrix tier level. Must be between 1 and 5.")]
    InvalidMatrixLevel,
    #[msg("Requested tier level is already active for this account.")]
    LevelAlreadyActive,
    #[msg("Requested tier level is not yet active for this account.")]
    LevelNotActive,
    #[msg("Prerequisite lower level must be activated first.")]
    PrerequisiteLevelRequired,
    #[msg("Insufficient SPL token balance for registration, upgrade, or recycle fee.")]
    InsufficientBalance,
    #[msg("Treasury wallet address does not match protocol configuration.")]
    InvalidTreasuryAddress,
    #[msg("Treasury receives strictly slot fees, not referral commissions.")]
    TreasuryCommissionViolation,
    #[msg("Math calculation overflow occurred.")]
    MathOverflow,
    #[msg("Matrix slot capacity exhausted.")]
    SlotCapacityExhausted,
    #[msg("Slot is not yet full and cannot be recycled.")]
    SlotNotFull,
    #[msg("Slot record does not match the target user or tier level.")]
    InvalidSlotRecord,
    #[msg("SPL token account mint does not match official AIQX mint.")]
    InvalidTokenMint,
    #[msg("SPL token account owner does not match the expected recipient or vault.")]
    InvalidTokenOwner,
    #[msg("Token mint must use exactly 6 decimals.")]
    InvalidDecimals,
    #[msg("Upline chain accounts do not match the on-chain sponsor hierarchy.")]
    InvalidUplineChain,
    #[msg("Recipient account is not qualified for this tier level.")]
    InvalidRecipientAccount,
    #[msg("Invalid matrix placement parent ID.")]
    InvalidMatrixParent,
    #[msg("Zero/default public key is not allowed.")]
    ZeroAddressNotAllowed,
    #[msg("Protocol is currently paused by governance authority.")]
    ProgramPaused,
    #[msg("Unauthorized operation.")]
    Unauthorized,
}
