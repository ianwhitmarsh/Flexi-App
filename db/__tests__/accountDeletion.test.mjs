/**
 * Deleting an account from inside the app (App Store Guideline 5.1.1(v)).
 *
 * It closes the account at once and leaves a request for staff, rather than
 * deleting rows: everything cascades from `profiles`, so a real delete would
 * take the worker's bookings — the hours-worked record Flexi must keep as W-2
 * employer — with it.
 *
 * Run with RLS enforced (`asUser`), because the guarantees here are about
 * what a signed-in user can and cannot do to themselves.
 */

import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { asUser, freshDb, futureJuly, offerShift, seed } from './harness.mjs';

describe('account deletion', () => {
  let db;
  let employer;
  let worker;

  before(async () => {
    db = await freshDb();
    ({ employer, worker } = await seed(db));
    const day = await futureJuly(db);
    await offerShift(db, {
      employer, worker, date: day, start: '09:00', end: '17:00', timezone: 'America/Chicago',
    });
    await db.query(`insert into public.push_tokens (user_id, token) values ($1, 'worker-device')`, [worker]);
  });

  it('refuses a caller who is not signed in', async () => {
    await db.query(`select set_config('request.jwt.claims', '{}', false)`);
    await assert.rejects(db.query(`select public.request_account_deletion()`), /Not signed in/);
  });

  it('closes the account, records the request, and stops notifications', async () => {
    await asUser(db, worker, () => db.query(`select public.request_account_deletion()`));

    const profile = await db.query(`select deactivated_at from public.profiles where id = $1`, [worker]);
    assert.ok(profile.rows[0].deactivated_at, 'account is closed');

    const req = await db.query(
      `select requested_at, completed_at from public.account_deletion_requests where user_id = $1`,
      [worker],
    );
    assert.equal(req.rows.length, 1);
    assert.equal(req.rows[0].completed_at, null, 'left for staff to complete');

    const tokens = await db.query(`select 1 from public.push_tokens where user_id = $1`, [worker]);
    assert.equal(tokens.rows.length, 0, 'no more pushes to the device');
  });

  it('keeps the payroll-relevant record of work', async () => {
    // The reason this is a close and not a delete.
    const offers = await db.query(`select 1 from public.offers where worker_id = $1`, [worker]);
    assert.ok(offers.rows.length > 0);
    const profile = await db.query(`select 1 from public.profiles where id = $1`, [worker]);
    assert.equal(profile.rows.length, 1);
  });

  it('is safe to ask twice', async () => {
    await asUser(db, worker, () => db.query(`select public.request_account_deletion()`));
    const req = await db.query(`select 1 from public.account_deletion_requests where user_id = $1`, [worker]);
    assert.equal(req.rows.length, 1);
  });

  it('will not let a closed account reopen itself', async () => {
    // `profiles self update` allows any column of your own row; without the
    // trigger this one call would undo the deletion.
    await assert.rejects(
      asUser(db, worker, () =>
        db.query(`update public.profiles set deactivated_at = null where id = $1`, [worker]),
      ),
      /cannot be reopened/,
    );
  });

  it('shows a user only their own request', async () => {
    const mine = await asUser(db, worker, () => db.query(`select user_id from public.account_deletion_requests`));
    assert.deepEqual(mine.rows.map((r) => r.user_id), [worker]);
    const theirs = await asUser(db, employer, () => db.query(`select user_id from public.account_deletion_requests`));
    assert.equal(theirs.rows.length, 0);
  });

  it('cannot be forged by writing the request table directly', async () => {
    await assert.rejects(
      asUser(db, employer, () =>
        db.query(`insert into public.account_deletion_requests (user_id) values ($1)`, [employer]),
      ),
    );
  });
});
