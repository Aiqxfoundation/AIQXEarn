import { MATRIX_LEVELS_CONFIG } from './referral-engine';

export interface GrowthTier {
  level: number;
  name: string;
  tagline: string;
  entryFee: number;
  cycleSize: number;
  directMembersBeforeRenewal: number;
  directReward: number;
  secondCircleReward: number;
  thirdCircleReward: number;
  tierPoolFee: number;
  renewalUplineReward: number;
  renewalLeadersPool: number;
  renewalTreasuryFee: number;
}

const TIER_NAMES: Record<number, { name: string; tagline: string }> = {
  1: { name: 'Starter', tagline: 'Join the community & start inviting' },
  2: { name: 'Builder', tagline: 'Double your direct & circle rewards' },
  3: { name: 'Leader', tagline: 'Scale earnings across active teams' },
  4: { name: 'Partner', tagline: 'High-yield community leadership tier' },
  5: { name: 'Founder', tagline: 'Top tier across the AIQX Network' },
};

export const GROWTH_TIERS: GrowthTier[] = MATRIX_LEVELS_CONFIG.map((cfg) => ({
  level: cfg.level,
  name: TIER_NAMES[cfg.level]?.name || `Tier ${cfg.level}`,
  tagline: TIER_NAMES[cfg.level]?.tagline || 'Community growth tier',
  entryFee: cfg.totalPackageFee,
  cycleSize: cfg.slots,
  directMembersBeforeRenewal: cfg.directSpots,
  directReward: cfg.directReward,
  secondCircleReward: cfg.indirectReward,
  thirdCircleReward: cfg.thirdLineReward,
  tierPoolFee: cfg.slotActivationFee,
  renewalUplineReward: Math.round(cfg.totalPackageFee * 0.5),
  renewalLeadersPool: Math.round(cfg.totalPackageFee * 0.4),
  renewalTreasuryFee: Math.round(cfg.totalPackageFee * 0.1),
}));

export function getGrowthTier(level: number): GrowthTier {
  return GROWTH_TIERS.find((t) => t.level === level) || GROWTH_TIERS[0];
}

/**
 * Enforces strict sequential tier unlocking (Starter -> Builder -> Leader -> Partner -> Founder).
 * Returns the lowest prerequisite tier that must be unlocked before `targetLevel`, or null if eligible.
 */
export function getMissingPrerequisiteTier(
  activeLevels: number[] | undefined,
  targetLevel: number
): GrowthTier | null {
  if (!Number.isInteger(targetLevel) || targetLevel < 2 || targetLevel > GROWTH_TIERS.length) {
    return null;
  }
  const owned = new Set(Array.isArray(activeLevels) ? activeLevels : [1]);
  for (let lvl = 1; lvl < targetLevel; lvl++) {
    if (!owned.has(lvl)) {
      return getGrowthTier(lvl);
    }
  }
  return null;
}
