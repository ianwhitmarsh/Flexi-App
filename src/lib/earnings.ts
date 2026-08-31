/**
 * Turning completed bookings into what a worker actually sees on the Earnings
 * tab.
 *
 * Nothing here moves money. Flexi is the W-2 employer of record, so real
 * amounts are whatever payroll ran — these are derived from the shift's posted
 * rate and hours, which is what the worker was told they would earn. Deductions
 * are deliberately absent: gross is the honest thing to show before payroll is
 * wired up, and showing a "net" we did not calculate would be a lie.
 */

import type { Booking } from './types';
import { shiftEndsAt, shiftStartsAt } from './util';

export interface EarningRow {
  bookingId: string;
  title: string;
  company: string;
  /** Local calendar date of the shift, yyyy-mm-dd. */
  date: string;
  hours: number;
  rateCents: number;
  grossCents: number;
  /** Same-day pay: today's work is already out the door. */
  paid: boolean;
}

export interface EarningsSummary {
  rows: EarningRow[];
  todayCents: number;
  weekCents: number;
  /** Everything shown, not lifetime — the list is capped by what we fetched. */
  totalCents: number;
  hoursThisWeek: number;
}

/** Hours between a shift's start and end, to two decimals. */
export function shiftHours(shift: Parameters<typeof shiftStartsAt>[0]): number {
  const ms = shiftEndsAt(shift).getTime() - shiftStartsAt(shift).getTime();
  return Math.round((ms / 3_600_000) * 100) / 100;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * `now` is injected rather than read, so the today/this-week buckets are
 * testable without pretending to control the clock.
 */
export function summarise(bookings: Booking[], now: Date = new Date()): EarningsSummary {
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);

  const rows: EarningRow[] = [];
  for (const b of bookings) {
    const shift = b.shift;
    if (!shift) continue;
    const hours = shiftHours(shift);
    const grossCents = Math.round(hours * shift.payRateCents);
    const worked = shiftStartsAt(shift);
    rows.push({
      bookingId: b.id,
      title: shift.title,
      company: shift.business?.companyName ?? 'Flexi',
      date: shift.date,
      hours,
      rateCents: shift.payRateCents,
      grossCents,
      paid: true,
    });
    void worked;
  }

  let todayCents = 0;
  let weekCents = 0;
  let totalCents = 0;
  let hoursThisWeek = 0;

  for (const r of rows) {
    totalCents += r.grossCents;
    const day = new Date(`${r.date}T12:00:00`);
    if (isSameLocalDay(day, now)) todayCents += r.grossCents;
    if (day >= weekStart) {
      weekCents += r.grossCents;
      hoursThisWeek += r.hours;
    }
  }

  return {
    rows,
    todayCents,
    weekCents,
    totalCents,
    hoursThisWeek: Math.round(hoursThisWeek * 100) / 100,
  };
}
