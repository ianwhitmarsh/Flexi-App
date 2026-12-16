import { EMPLOYER_BURDEN_RATE, payoutFor, RATES, totals } from '../payouts';
import type { Booking, Shift } from '../types';

const shift = (over: Partial<Shift> = {}): Shift =>
  ({
    id: 's1',
    businessId: 'b1',
    title: 'Line Cook — Dinner',
    role: 'Line Cook',
    // Before the suite's frozen clock, so the default fixture is a worked shift.
    date: '2026-07-01',
    startTime: '16:00',
    endTime: '22:00',
    payRateCents: 2200,
    payType: 'hour',
    status: 'filled',
    fillMode: 'race',
    location: 'Austin',
    ...over,
  }) as Shift;

const booking = (over: Partial<Booking> = {}): Booking =>
  ({
    id: 'bk1',
    shiftId: 's1',
    workerId: 'w1',
    businessId: 'b1',
    status: 'completed',
    createdAt: '2026-07-20T00:00:00.000Z',
    ...over,
  }) as Booking;

const ready = { name: 'Jordan Avery', payrollStatus: 'ready' as const };

describe('payoutFor', () => {
  it('bills the employer the wage plus the markup', () => {
    const p = payoutFor(booking(), shift(), ready, 'Lone Star');
    // 6 hours at $22.00
    expect(p.grossCents).toBe(13200);
    expect(p.employerChargeCents).toBe(13200 + Math.round(13200 * RATES.markup));
  });

  it("pays the worker the wage less their own withholding", () => {
    const p = payoutFor(booking(), shift(), ready, 'Lone Star');
    expect(p.netCents).toBe(p.grossCents - p.employeeTaxCents);
    expect(p.netCents).toBeLessThan(p.grossCents);
  });

  it('leaves margin as a residual after every employer-side cost', () => {
    const p = payoutFor(booking(), shift(), ready, 'Lone Star');
    expect(p.marginCents).toBe(
      p.employerChargeCents - p.grossCents - p.employerBurdenCents - p.processingCents,
    );
  });

  /**
   * The reason this module exists: burden and processing eat almost all of a
   * markup that sounds generous. If this ever passes trivially, the rates have
   * drifted and the pricing needs another look.
   */
  it('keeps far less than the headline markup', () => {
    const p = payoutFor(booking(), shift(), ready, 'Lone Star');
    const marginRate = p.marginCents / p.employerChargeCents;
    expect(marginRate).toBeLessThan(RATES.markup / 2);
  });

  it('counts employer burden as a real share of wages', () => {
    const p = payoutFor(booking(), shift(), ready, 'Lone Star');
    expect(p.employerBurdenCents).toBe(Math.round(p.grossCents * EMPLOYER_BURDEN_RATE));
    expect(EMPLOYER_BURDEN_RATE).toBeGreaterThan(0.1);
  });

  it('blocks a payout when the worker is not through payroll onboarding', () => {
    const p = payoutFor(
      booking({ status: 'confirmed' }),
      shift(),
      { name: 'Ana', payrollStatus: 'in_progress' },
      'Lone Star',
    );
    expect(p.status).toBe('blocked');
  });

  it('holds money for a shift that has not been worked yet', () => {
    const future = shift({ date: '2099-01-01' });
    const p = payoutFor(booking({ status: 'confirmed' }), future, ready, 'Lone Star');
    expect(p.status).toBe('held');
  });

  /**
   * The suite's clock is 2026-07-27 12:00Z. A shift tonight from 22:00 to
   * 02:00 ends tomorrow morning. Reading "${date}T${endTime}" naively put its
   * end at 02:00 *this* morning — already past — so tonight's shift showed as
   * worked and waiting on approval before anyone had turned up.
   */
  it('keeps an overnight shift held until it really ends', () => {
    const tonight = shift({ date: '2026-07-27', startTime: '22:00', endTime: '02:00' });
    const p = payoutFor(booking({ status: 'confirmed' }), tonight, ready, 'Lone Star');
    expect(p.status).toBe('held');
  });

  it('waits on approval once the shift has ended', () => {
    const p = payoutFor(booking({ status: 'confirmed' }), shift(), ready, 'Lone Star');
    expect(p.status).toBe('pending_approval');
  });
});

describe('totals', () => {
  it('sums each bucket by status and never double-counts', () => {
    const paid = payoutFor(booking(), shift(), ready, 'Lone Star');
    const held = payoutFor(
      booking({ id: 'bk2', status: 'confirmed' }),
      shift({ date: '2099-01-01' }),
      ready,
      'Lone Star',
    );
    const t = totals([paid, held]);

    expect(t.count).toBe(2);
    expect(t.paidNetCents).toBe(paid.netCents);
    expect(t.heldCents).toBe(held.employerChargeCents);
    expect(t.grossCents).toBe(paid.grossCents + held.grossCents);
    expect(t.marginCents).toBe(paid.marginCents + held.marginCents);
  });

  it('reports no margin rate rather than dividing by zero', () => {
    expect(totals([]).marginRate).toBe(0);
  });
});
