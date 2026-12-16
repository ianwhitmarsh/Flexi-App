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

// ---- reporting ----

export interface MonthBucket {
  /** yyyy-mm, so buckets sort lexicographically. */
  key: string;
  /** Short label for an axis, e.g. "Mar". */
  label: string;
  year: number;
  grossCents: number;
  shifts: number;
  hours: number;
}

export interface PeriodChange {
  currentCents: number;
  previousCents: number;
  /**
   * Change as a fraction, so 0.25 is up a quarter. Null when there is nothing
   * to compare against — a percentage against zero is not a number anyone can
   * act on, and rendering "+∞%" is worse than rendering nothing.
   */
  changeRatio: number | null;
}

export interface EarningsReport {
  lifetimeCents: number;
  lifetimeShifts: number;
  lifetimeHours: number;
  /** Oldest first, one entry per calendar month with any work. */
  months: MonthBucket[];
  monthOverMonth: PeriodChange;
  yearOverYear: PeriodChange;
  /** Highest-grossing month, for scaling a chart. */
  bestMonthCents: number;
  byEmployer: { company: string; grossCents: number; shifts: number }[];
}

const MONTH_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function change(currentCents: number, previousCents: number): PeriodChange {
  return {
    currentCents,
    previousCents,
    changeRatio: previousCents > 0 ? (currentCents - previousCents) / previousCents : null,
  };
}

/**
 * Roll completed work up into the numbers the Earnings report shows.
 *
 * Buckets on the shift's own date, not when the booking row was written: a
 * worker asking what they earned in March means the month they worked, not the
 * month the record happened to be created.
 */
export function report(bookings: Booking[], now: Date = new Date()): EarningsReport {
  const rows = summarise(bookings, now).rows;

  const buckets = new Map<string, MonthBucket>();
  const employers = new Map<string, { company: string; grossCents: number; shifts: number }>();
  let lifetimeCents = 0;
  let lifetimeHours = 0;

  for (const r of rows) {
    const d = new Date(`${r.date}T12:00:00`);
    const key = monthKey(d);
    const bucket = buckets.get(key) ?? {
      key,
      label: MONTH_LABELS[d.getMonth()],
      year: d.getFullYear(),
      grossCents: 0,
      shifts: 0,
      hours: 0,
    };
    bucket.grossCents += r.grossCents;
    bucket.shifts += 1;
    bucket.hours = Math.round((bucket.hours + r.hours) * 100) / 100;
    buckets.set(key, bucket);

    const e = employers.get(r.company) ?? { company: r.company, grossCents: 0, shifts: 0 };
    e.grossCents += r.grossCents;
    e.shifts += 1;
    employers.set(r.company, e);

    lifetimeCents += r.grossCents;
    lifetimeHours += r.hours;
  }

  const months = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key));

  const thisMonth = monthKey(now);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonth = monthKey(prev);
  const cents = (k: string) => buckets.get(k)?.grossCents ?? 0;

  const yearTotal = (y: number) =>
    months.filter((m) => m.year === y).reduce((sum, m) => sum + m.grossCents, 0);

  return {
    lifetimeCents,
    lifetimeShifts: rows.length,
    lifetimeHours: Math.round(lifetimeHours * 100) / 100,
    months,
    monthOverMonth: change(cents(thisMonth), cents(lastMonth)),
    yearOverYear: change(yearTotal(now.getFullYear()), yearTotal(now.getFullYear() - 1)),
    bestMonthCents: months.reduce((max, m) => Math.max(max, m.grossCents), 0),
    byEmployer: [...employers.values()].sort((a, b) => b.grossCents - a.grossCents),
  };
}
