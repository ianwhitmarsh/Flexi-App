import { shiftHours, summarise } from '../earnings';
import type { Booking, Shift } from '../types';

const TZ = 'America/Chicago';

function shift(over: Partial<Shift> = {}): Shift {
  return {
    id: 's1',
    businessId: 'b1',
    title: 'Line Cook',
    role: 'Line Cook',
    payRateCents: 2400,
    payType: 'hour',
    date: '2026-08-31',
    startTime: '08:00',
    endTime: '14:00',
    location: 'Austin',
    description: '',
    requirements: [],
    status: 'closed',
    fillMode: 'race',
    timezone: TZ,
    createdAt: '2026-08-31T00:00:00.000Z',
    business: { id: 'b1', companyName: 'El Corazón Cocina', category: 'Restaurant', city: 'Austin, TX', about: '', contactName: '' },
    ...over,
  };
}

function booking(s: Shift, id = 'bk1'): Booking {
  return {
    id,
    shiftId: s.id,
    workerId: 'w1',
    businessId: s.businessId,
    status: 'completed',
    createdAt: `${s.date}T23:00:00.000Z`,
    shift: s,
  };
}

describe('shiftHours', () => {
  it('measures a normal shift', () => {
    expect(shiftHours(shift({ startTime: '08:00', endTime: '14:00' }))).toBe(6);
  });

  it('handles a half hour', () => {
    expect(shiftHours(shift({ startTime: '08:00', endTime: '16:30' }))).toBe(8.5);
  });

  it('treats an overnight shift as ending the next day', () => {
    // 22:00 to 06:00 is eight hours, not minus sixteen.
    expect(shiftHours(shift({ startTime: '22:00', endTime: '06:00' }))).toBe(8);
  });
});

describe('summarise', () => {
  const now = new Date('2026-08-31T20:00:00.000Z');

  it('multiplies hours by the posted rate', () => {
    const s = shift({ startTime: '08:00', endTime: '14:00', payRateCents: 2400 });
    const { rows, totalCents } = summarise([booking(s)], now);
    expect(rows[0].grossCents).toBe(14400);
    expect(totalCents).toBe(14400);
  });

  it("counts only today's shifts as paid today", () => {
    const today = shift({ id: 's1', date: '2026-08-31' });
    const older = shift({ id: 's2', date: '2026-08-27' });
    const res = summarise([booking(today, 'a'), booking(older, 'b')], now);
    expect(res.todayCents).toBe(14400);
    expect(res.weekCents).toBe(28800);
  });

  it('excludes work older than seven days from the week total', () => {
    const old = shift({ id: 's3', date: '2026-08-01' });
    const res = summarise([booking(old)], now);
    expect(res.weekCents).toBe(0);
    expect(res.totalCents).toBe(14400);
  });

  it('skips a booking whose shift did not load rather than counting it as zero', () => {
    const orphan: Booking = { ...booking(shift()), shift: undefined };
    expect(summarise([orphan], now).rows).toHaveLength(0);
  });

  it('is empty, not NaN, with no bookings', () => {
    const res = summarise([], now);
    expect(res.totalCents).toBe(0);
    expect(res.hoursThisWeek).toBe(0);
  });
});
