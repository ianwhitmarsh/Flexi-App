/**
 * What each shift actually costs, and who ends up with the money.
 *
 * The back office used to report gross wages as though that were the number.
 * It isn't. Flexi is the W-2 employer of record, so a booked shift means:
 *
 *   the employer is charged   gross + Flexi's markup
 *   the worker receives       gross − their withholding
 *   Flexi pays out of markup  employer payroll taxes, comp insurance, fees
 *
 * That last line is the one that gets missed. A markup quoted as 18% is not
 * 18% margin — employer-side burden runs 11–14% of wages before workers' comp,
 * so the margin left is a few points, and a markup set by intuition can be
 * negative without anybody noticing. This module exists to make that visible.
 *
 * EVERY RATE HERE IS AN ESTIMATE and the UI says so. Real withholding depends
 * on the worker's W-4 and is computed by Check, not by us; real SUTA is an
 * experience rate assigned per employer per state; real comp depends on class
 * code. These numbers are for operating a demo and sanity-checking pricing,
 * never for telling anyone what they were paid.
 */

import type { Booking, PayrollStatus, Shift } from './types';
import { shiftHours } from './earnings';
import { hasShiftEnded } from './util';

/**
 * Rates, all as a fraction of gross wages unless noted.
 *
 * Texas is the reference state — it is a launch state, has no state income
 * tax, and its new-employer SUTA rate is the one Flexi would actually pay
 * starting out.
 */
export const RATES = {
  /** What Flexi adds to the wage when charging the employer. */
  markup: 0.18,

  /** Withheld from the worker. */
  employeeFica: 0.0765,
  /** Rough federal income tax withholding. Genuinely a guess; see the header. */
  employeeFederal: 0.1,

  /** Paid by Flexi as the employer, on top of the wage. */
  employerFica: 0.0765,
  /** FUTA, on the first $7,000 of each worker's wages. Modelled flat. */
  futa: 0.006,
  /** Texas new-employer SUTA. */
  suta: 0.027,
  /** Workers' compensation, hospitality-ish class codes. */
  workersComp: 0.03,

  /** Card processing on the employer charge. */
  processingRate: 0.029,
  processingFixedCents: 30,
} as const;

/** The share of gross that Flexi owes purely for being the employer. */
export const EMPLOYER_BURDEN_RATE =
  RATES.employerFica + RATES.futa + RATES.suta + RATES.workersComp;

export type PayoutStatus =
  /** Shift not worked yet. Employer money is pre-funded and sitting in escrow. */
  | 'held'
  /** Worked, waiting on the employer to approve the timesheet. */
  | 'pending_approval'
  /** Approved and paid. */
  | 'paid'
  /** Cannot move: the worker is not through payroll onboarding. */
  | 'blocked';

export interface Payout {
  bookingId: string;
  workerId: string;
  workerName: string;
  companyName: string;
  shiftTitle: string;
  date: string;
  hours: number;
  status: PayoutStatus;

  /** Wages earned. */
  grossCents: number;
  /** Withheld from the worker. */
  employeeTaxCents: number;
  /** What reaches the worker's bank. */
  netCents: number;

  /** Payroll taxes and insurance Flexi owes as the employer. */
  employerBurdenCents: number;
  /** Card processing on the employer charge. */
  processingCents: number;
  /** What the employer is billed. */
  employerChargeCents: number;
  /** What is left for Flexi once the wage and every employer-side cost is met. */
  marginCents: number;
}

const pct = (cents: number, rate: number) => Math.round(cents * rate);

/**
 * One booking's money, end to end.
 *
 * Margin is deliberately computed as a residual — charge minus every real
 * cost — rather than quoted as a rate. A rate hides the fact that burden is
 * subtracted from it.
 */
export function payoutFor(
  booking: Booking,
  shift: Shift,
  worker: { name: string; payrollStatus?: PayrollStatus },
  companyName: string,
): Payout {
  const hours = shiftHours(shift);
  const grossCents = Math.round(hours * shift.payRateCents);

  const employeeTaxCents = pct(grossCents, RATES.employeeFica + RATES.employeeFederal);
  const employerBurdenCents = pct(grossCents, EMPLOYER_BURDEN_RATE);
  const employerChargeCents = grossCents + pct(grossCents, RATES.markup);
  const processingCents =
    pct(employerChargeCents, RATES.processingRate) + RATES.processingFixedCents;

  return {
    bookingId: booking.id,
    workerId: booking.workerId,
    workerName: worker.name,
    companyName,
    shiftTitle: shift.title,
    date: shift.date,
    hours,
    status: statusOf(booking, shift, worker.payrollStatus),
    grossCents,
    employeeTaxCents,
    netCents: grossCents - employeeTaxCents,
    employerBurdenCents,
    processingCents,
    employerChargeCents,
    marginCents: employerChargeCents - grossCents - employerBurdenCents - processingCents,
  };
}

function statusOf(
  booking: Booking,
  shift: Shift,
  payrollStatus: PayrollStatus | undefined,
): PayoutStatus {
  if (booking.status === 'completed') return 'paid';
  // A worker who never finished payroll onboarding cannot be paid at all, and
  // that is worth showing as its own state rather than as a generic delay —
  // it is fixable, and somebody has to go and fix it.
  if (payrollStatus !== 'ready') return 'blocked';
  // The shared check, not a local parse: it honours the shift's own zone and
  // rolls an overnight end (22:00–02:00) into the next day. A naive
  // `${date}T${endTime}` read the 02:00 end as *before* the start.
  return hasShiftEnded(shift) ? 'pending_approval' : 'held';
}

export interface PayoutTotals {
  /** Pre-funded, shift not worked yet. */
  heldCents: number;
  /** Worked, waiting on approval. */
  pendingCents: number;
  /** Money that has reached workers. */
  paidNetCents: number;
  /** Stuck behind payroll onboarding. */
  blockedCents: number;

  grossCents: number;
  employeeTaxCents: number;
  employerBurdenCents: number;
  processingCents: number;
  employerChargeCents: number;
  marginCents: number;

  count: number;
  blockedCount: number;
  /** Margin as a share of the employer charge. The number that matters. */
  marginRate: number;
}

export function totals(payouts: Payout[]): PayoutTotals {
  const sum = (pick: (p: Payout) => number, where?: (p: Payout) => boolean) =>
    payouts.reduce((n, p) => n + (!where || where(p) ? pick(p) : 0), 0);

  const employerChargeCents = sum((p) => p.employerChargeCents);
  const marginCents = sum((p) => p.marginCents);

  return {
    heldCents: sum((p) => p.employerChargeCents, (p) => p.status === 'held'),
    pendingCents: sum((p) => p.netCents, (p) => p.status === 'pending_approval'),
    paidNetCents: sum((p) => p.netCents, (p) => p.status === 'paid'),
    blockedCents: sum((p) => p.netCents, (p) => p.status === 'blocked'),
    grossCents: sum((p) => p.grossCents),
    employeeTaxCents: sum((p) => p.employeeTaxCents),
    employerBurdenCents: sum((p) => p.employerBurdenCents),
    processingCents: sum((p) => p.processingCents),
    employerChargeCents,
    marginCents,
    count: payouts.length,
    blockedCount: payouts.filter((p) => p.status === 'blocked').length,
    marginRate: employerChargeCents > 0 ? marginCents / employerChargeCents : 0,
  };
}
