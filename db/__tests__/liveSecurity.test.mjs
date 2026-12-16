/**
 * The rules that only matter once real people use the live backend: payroll
 * status the worker cannot set, offers only to connected workers, timesheet
 * approval as a function, training graded on the server, staff access.
 */

import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { accept, asUser, freshDb, offerShift, seed } from './harness.mjs';

const uuid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;

describe('payroll status is not the worker’s to set', () => {
  let db, worker;
  before(async () => {
    db = await freshDb();
    ({ worker } = await seed(db));
    await db.query(`update public.worker_profiles set payroll_status = 'not_started' where id = $1`, [worker]);
  });

  it('ignores a worker setting themselves ready', async () => {
    await asUser(db, worker, () =>
      db.query(`update public.worker_profiles set payroll_status = 'ready', bio = 'hi' where id = $1`, [worker]),
    );
    const r = await db.query(`select payroll_status, bio from public.worker_profiles where id = $1`, [worker]);
    assert.equal(r.rows[0].payroll_status, 'not_started');
    assert.equal(r.rows[0].bio, 'hi', 'ordinary fields still save');
  });

  it('lets Flexi staff set it', async () => {
    const staff = uuid(1);
    await db.query(`insert into auth.users (id) values ($1)`, [staff]);
    await db.query(`insert into public.staff (user_id, name) values ($1, 'Ops')`, [staff]);
    await asUser(db, staff, () =>
      db.query(`update public.worker_profiles set payroll_status = 'ready' where id = $1`, [worker]),
    );
    const r = await db.query(`select payroll_status from public.worker_profiles where id = $1`, [worker]);
    assert.equal(r.rows[0].payroll_status, 'ready');
  });
});

describe('offers only go to connected workers', () => {
  let db, employer, worker, stranger, shift;
  before(async () => {
    db = await freshDb();
    ({ employer, worker } = await seed(db));
    stranger = uuid(2);
    await db.exec(`
      insert into auth.users (id) values ('${stranger}');
      insert into public.profiles (id, role) values ('${stranger}', 'worker')
      on conflict (id) do update set role = excluded.role;
      insert into public.worker_profiles (id, full_name) values ('${stranger}', 'Stranger');
    `);
    shift = uuid(3);
    await db.query(
      `insert into public.shifts (id, business_id, title, role, pay_rate_cents, date, start_time, end_time, timezone)
       values ($1, $2, 'Shift', 'Barista', 2000, current_date + 3, '09:00', '17:00', 'America/Chicago')`,
      [shift, employer],
    );
    await db.query(
      `insert into public.swipes (swiper_id, role, shift_id, worker_id, direction) values ($1, 'worker', $2, $1, 'like')`,
      [worker, shift],
    );
    await db.query(`insert into public.offer_batches (id, shift_id, business_id) values ($1, $2, $3)`, [uuid(4), shift, employer]);
  });

  it('allows a worker who showed interest', async () => {
    await asUser(db, employer, () =>
      db.query(`insert into public.offers (batch_id, shift_id, worker_id) values ($1, $2, $3)`, [uuid(4), shift, worker]),
    );
  });

  it('refuses a worker with no connection', async () => {
    await assert.rejects(
      asUser(db, employer, () =>
        db.query(`insert into public.offers (batch_id, shift_id, worker_id) values ($1, $2, $3)`, [uuid(4), shift, stranger]),
      ),
    );
  });

  it('shows the employer the interested worker but not the stranger', async () => {
    const r = await asUser(db, employer, () => db.query(`select id from public.worker_profiles`));
    const ids = r.rows.map((x) => x.id);
    assert.ok(ids.includes(worker));
    assert.ok(!ids.includes(stranger));
  });
});

describe('approve_timesheet', () => {
  let db, employer, worker, booking;
  before(async () => {
    db = await freshDb();
    ({ employer, worker } = await seed(db));
    // A shift that has already ended: insert the booking directly, since
    // accept_offer rightly refuses past shifts.
    const shift = uuid(5);
    await db.query(
      `insert into public.shifts (id, business_id, title, role, pay_rate_cents, date, start_time, end_time, timezone, status)
       values ($1, $2, 'Past', 'Barista', 2000, current_date - 2, '09:00', '17:00', 'America/Chicago', 'filled')`,
      [shift, employer],
    );
    const r = await db.query(
      `insert into public.bookings (shift_id, worker_id, business_id, slot)
       values ($1, $2, $3, public.shift_slot(current_date - 2, '09:00', '17:00', 'America/Chicago')) returning id`,
      [shift, worker, employer],
    );
    booking = r.rows[0].id;
  });

  it('refuses the worker', async () => {
    await assert.rejects(asUser(db, worker, () => db.query(`select public.approve_timesheet($1)`, [booking])), /not found/);
  });

  it('completes the booking and records who approved it', async () => {
    await asUser(db, employer, () => db.query(`select public.approve_timesheet($1)`, [booking]));
    const b = await db.query(`select status from public.bookings where id = $1`, [booking]);
    assert.equal(b.rows[0].status, 'completed');
    const t = await db.query(`select status, approved_by from public.timesheets where booking_id = $1`, [booking]);
    assert.equal(t.rows[0].status, 'approved');
    assert.equal(t.rows[0].approved_by, employer);
  });

  it('refuses a shift that has not ended', async () => {
    const { offer } = await offerShift(db, {
      employer, worker, date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10),
      start: '09:00', end: '17:00', timezone: 'America/Chicago',
    });
    const res = await accept(db, worker, offer);
    await assert.rejects(
      asUser(db, employer, () => db.query(`select public.approve_timesheet($1)`, [res.bookingId])),
      /not ended/,
    );
  });
});

describe('complete_module', () => {
  let db, worker, employer, mod;
  before(async () => {
    db = await freshDb();
    ({ employer, worker } = await seed(db));
    const r = await db.query(
      `insert into public.training_modules (business_id, issuer_name, name, kind, minutes, pass_mark, clearance_months, questions)
       values ($1, 'Blue Harbor Coffee', 'Cash Handling', 'cash', 10, 2, 12,
         '[{"prompt":"a","options":["x","y"],"correctIndex":1,"explanation":"e"},
           {"prompt":"b","options":["x","y"],"correctIndex":0,"explanation":"e"}]'::jsonb)
       returning id`,
      [employer],
    );
    mod = r.rows[0].id;
  });

  it('does not mint a badge for a fail', async () => {
    const r = await asUser(db, worker, () => db.query(`select public.complete_module($1, '{0,1}', 5) as r`, [mod]));
    assert.equal(r.rows[0].r.passed, false);
    const c = await db.query(`select 1 from public.credentials where worker_id = $1`, [worker]);
    assert.equal(c.rows.length, 0);
  });

  it('mints one on a pass, with paid minutes clamped', async () => {
    const r = await asUser(db, worker, () => db.query(`select public.complete_module($1, '{1,0}', 999) as r`, [mod]));
    assert.equal(r.rows[0].r.passed, true);
    const c = await db.query(`select minutes, clears_until from public.credentials where worker_id = $1`, [worker]);
    assert.equal(c.rows[0].minutes, 30, 'three times the module length at most');
    assert.ok(c.rows[0].clears_until);
  });

  it('cannot be written directly', async () => {
    await assert.rejects(
      asUser(db, worker, () =>
        db.query(`insert into public.credentials (worker_id, name, kind) values ($1, 'Forged', 'cash')`, [worker]),
      ),
    );
  });

  it('is visible to the issuing employer', async () => {
    const r = await asUser(db, employer, () => db.query(`select name from public.credentials`));
    assert.deepEqual(r.rows.map((x) => x.name), ['Cash Handling']);
  });

  it('refuses an employer taking training', async () => {
    await assert.rejects(asUser(db, employer, () => db.query(`select public.complete_module($1, '{1,0}', 5)`, [mod])), /Only workers/);
  });
});

describe('the sign-up trigger', () => {
  it('creates a profile with no role for every new auth user', async () => {
    const db = await freshDb();
    const id = uuid(20);
    await db.query(`insert into auth.users (id, email) values ($1, 'new@example.com')`, [id]);
    const r = await db.query(`select email, role from public.profiles where id = $1`, [id]);
    assert.deepEqual(r.rows, [{ email: 'new@example.com', role: null }]);
  });
});

describe('staff', () => {
  let db, worker, staff;
  before(async () => {
    db = await freshDb();
    ({ worker } = await seed(db));
    staff = uuid(9);
    await db.query(`insert into auth.users (id) values ($1)`, [staff]);
  });

  it('a non-staff account sees only itself', async () => {
    // The sign-up trigger gave this account a profile; it sees that and no other.
    const r = await asUser(db, staff, () => db.query(`select id from public.profiles`));
    assert.deepEqual(r.rows.map((x) => x.id), [staff]);
  });

  it('staff read every profile', async () => {
    await db.query(`insert into public.staff (user_id) values ($1)`, [staff]);
    const r = await asUser(db, staff, () => db.query(`select id from public.profiles`));
    assert.ok(r.rows.length >= 2);
  });

  it('nobody can make themselves staff', async () => {
    await assert.rejects(asUser(db, worker, () => db.query(`insert into public.staff (user_id) values ($1)`, [worker])));
  });
});

describe('bookings survive the deletion of what they point at', () => {
  it('refuses to delete a worker who has a booking', async () => {
    const db = await freshDb();
    const { employer, worker } = await seed(db);
    const { offer } = await offerShift(db, {
      employer, worker, date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10),
      start: '09:00', end: '17:00', timezone: 'America/Chicago',
    });
    await accept(db, worker, offer);
    await assert.rejects(db.query(`delete from public.profiles where id = $1`, [worker]), /foreign key/);
    await assert.rejects(db.query(`delete from public.businesses where id = $1`, [employer]), /foreign key/);
    const b = await db.query(`select 1 from public.bookings where worker_id = $1`, [worker]);
    assert.equal(b.rows.length, 1);
  });
});
