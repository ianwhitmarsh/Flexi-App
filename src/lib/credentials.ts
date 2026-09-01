/**
 * Reading a worker's training credentials.
 *
 * The one idea worth holding onto: a credential's *badge* and its *clearance*
 * are separate facts with separate lifetimes. The badge is permanent — it says
 * this person did this training, and that stays true forever. The clearance is
 * what actually gates clocking in, and it lapses, because some of these are
 * state-issued cards with statutory expiry dates.
 *
 * Everything here is derived. Nothing is stored twice. See BIG-94.
 */

import type { Credential } from './types';

/** How close to lapsing a clearance has to be before we warn about it. */
export const EXPIRY_WARNING_DAYS = 60;

export type ClearanceState = 'current' | 'expiring' | 'lapsed' | 'permanent';

export interface CredentialView extends Credential {
  clearance: ClearanceState;
  /** Whole days until the clearance lapses. `null` when it never does. */
  daysLeft: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Where a single credential's clearance stands.
 *
 * `permanent` and `current` are deliberately distinct: both let you work, but
 * only one of them will ever need attention, and a worker deserves to know
 * which of their badges carries a clock.
 */
export function clearanceOf(credential: Credential, now: Date): ClearanceState {
  return clearanceUntil(credential.clearsUntil, now);
}

/**
 * The same question asked of a bare date, for callers that hold a completion
 * rather than a whole credential.
 */
export function clearanceUntil(clearsUntil: string | undefined, now: Date): ClearanceState {
  if (!clearsUntil) return 'permanent';
  const days = daysUntil(clearsUntil, now);
  if (days < 0) return 'lapsed';
  return days <= EXPIRY_WARNING_DAYS ? 'expiring' : 'current';
}

function daysUntil(iso: string, now: Date): number {
  return Math.floor((new Date(iso).getTime() - now.getTime()) / DAY_MS);
}

export function view(credential: Credential, now: Date): CredentialView {
  return {
    ...credential,
    clearance: clearanceOf(credential, now),
    daysLeft: credential.clearsUntil ? daysUntil(credential.clearsUntil, now) : null,
  };
}

export interface CredentialSummary {
  credentials: CredentialView[];
  /** Every badge ever earned. This number only goes up. */
  badgeCount: number;
  /** Credentials that would let the worker clock in today. */
  clearedCount: number;
  /** Lapsed or lapsing soon — the ones worth surfacing. */
  needsAttention: CredentialView[];
  /** Total paid minutes across every credential earned. */
  totalMinutes: number;
}

/**
 * Sorted so the ones needing action come first: lapsed, then expiring, then
 * everything that is simply fine, newest first within each group. A worker
 * opening this screen is usually there because something is about to lapse.
 */
const ORDER: Record<ClearanceState, number> = {
  lapsed: 0,
  expiring: 1,
  current: 2,
  permanent: 2,
};

export function summarise(credentials: Credential[], now: Date): CredentialSummary {
  const views = credentials
    .map((c) => view(c, now))
    .sort(
      (a, b) =>
        ORDER[a.clearance] - ORDER[b.clearance] || b.earnedAt.localeCompare(a.earnedAt),
    );

  return {
    credentials: views,
    badgeCount: views.length,
    clearedCount: views.filter((v) => v.clearance !== 'lapsed').length,
    needsAttention: views.filter((v) => v.clearance === 'lapsed' || v.clearance === 'expiring'),
    totalMinutes: views.reduce((sum, v) => sum + v.minutes, 0),
  };
}
