import type { UserRecord } from '../lib/referral-engine';

/**
 * Strict Protocol Owner (Root ID #1)
 * - Hardcoded server-side only so it is never bundled into the client UI.
 * - Permanently owns ID #1 with all 5 tiers unlocked at all times.
 */
export const OWNER_ROOT_ID = 1;
export const OWNER_ROOT_WALLET = 'DLSUBj2kC9ZDVwrEfLRkZuRdTrH9ikc6sHe74hHfdkGN';
export const ALL_OWNER_LEVELS = [1, 2, 3, 4, 5];

export function isOwnerWallet(wallet?: string | null): boolean {
  if (!wallet || typeof wallet !== 'string') return false;
  return wallet.trim() === OWNER_ROOT_WALLET;
}

export function isOwnerUser(user?: { id?: number | null; wallet?: string | null } | null): boolean {
  if (!user) return false;
  return user.id === OWNER_ROOT_ID || isOwnerWallet(user.wallet);
}

/**
 * Enforces that the strict owner always retains ID #1 and all 5 levels unlocked.
 */
export function enforceOwnerLevels<T extends UserRecord>(user: T): T {
  if (!isOwnerUser(user)) return user;
  return {
    ...user,
    id: OWNER_ROOT_ID,
    wallet: OWNER_ROOT_WALLET,
    sponsorId: null,
    matrixParentId: null,
    upline1: null,
    upline2: null,
    upline3: null,
    activeLevels: [...ALL_OWNER_LEVELS],
  };
}

/**
 * Redacts the owner wallet address from any API object before returning to the UI.
 */
export function maskOwnerWallet(wallet?: string | null): string {
  if (!wallet) return '';
  return isOwnerWallet(wallet) ? '' : wallet;
}

export function maskUserForPublicApi(user: UserRecord): UserRecord & { isOwner?: boolean } {
  const normalized = isOwnerUser(user) ? enforceOwnerLevels(user) : user;
  const owner = isOwnerUser(normalized);
  return {
    ...normalized,
    wallet: owner ? '' : normalized.wallet,
    upline1: isOwnerWallet(normalized.upline1) ? null : normalized.upline1,
    upline2: isOwnerWallet(normalized.upline2) ? null : normalized.upline2,
    upline3: isOwnerWallet(normalized.upline3) ? null : normalized.upline3,
    ...(owner ? { isOwner: true } : {}),
  };
}
