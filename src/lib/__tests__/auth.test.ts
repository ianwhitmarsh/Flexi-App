/**
 * Auth-path behaviour for the live backend (BIG-63).
 *
 * There is no reachable Supabase project, so these drive `SupabaseBackend`
 * through a stub client — the same approach the parity test in offers.test.ts
 * uses. That covers the shape of the calls this issue is about (does `signIn`
 * ensure a profile row, and is it non-destructive) but not that Postgres and
 * RLS accept them; that is BIG-60's job.
 */

import { SupabaseBackend } from '../supabaseBackend';

// Pulled in transitively by supabaseBackend, and native-only. Unmocked it warns
// about Expo Go push on every run.
jest.mock('../push', () => ({
  getPushToken: jest.fn(async () => null),
  sendOfferPush: jest.fn(async () => undefined),
  presentOfferNotificationLocally: jest.fn(async () => undefined),
}));

const USER = { id: 'user_1', email: 'ian@test.dev' };

type Recorded = {
  table: string;
  op: 'upsert' | 'update';
  values: any;
  options?: any;
};

/**
 * Minimal stand-in for the chainable query builder. `updatedRows` is what an
 * `update(...).eq(...).select()` resolves to, so a test can simulate the row
 * being absent.
 */
function stubSupabase(
  backend: SupabaseBackend,
  updatedRows: any[] = [{ id: USER.id }],
  profile: { deactivated_at: string | null } = { deactivated_at: null },
) {
  const calls: Recorded[] = [];
  const auth = { signedOut: false, rpcs: [] as string[] };

  const builder = (table: string) => {
    // Thenable, so both `update().eq().select()` (awaited directly) and
    // `select().eq().maybeSingle()` work against the same object.
    const self: any = {
      upsert: (values: any, options?: any) => {
        calls.push({ table, op: 'upsert', values, options });
        return Promise.resolve({ data: null, error: null });
      },
      update: (values: any) => {
        calls.push({ table, op: 'update', values });
        return self;
      },
      eq: () => self,
      select: () => self,
      maybeSingle: () => Promise.resolve({ data: profile, error: null }),
      then: (resolve: any, reject: any) =>
        Promise.resolve({ data: updatedRows, error: null }).then(resolve, reject),
    };
    return self;
  };

  Object.defineProperty(backend, 'sb', {
    get: () => ({
      auth: {
        signInWithPassword: async () => ({ data: { user: USER }, error: null }),
        getUser: async () => ({ data: { user: USER } }),
        signOut: async () => {
          auth.signedOut = true;
          return { error: null };
        },
      },
      from: (table: string) => builder(table),
      rpc: async (name: string) => {
        auth.rpcs.push(name);
        return { data: null, error: null };
      },
    }),
  });

  return Object.assign(calls, { auth });
}

describe('signIn', () => {
  it('ensures a profiles row exists', async () => {
    const backend = new SupabaseBackend();
    const calls = stubSupabase(backend);

    const session = await backend.signIn(USER.email, 'pw');

    expect(session.userId).toBe(USER.id);
    const upsert = calls.find((c) => c.table === 'profiles' && c.op === 'upsert');
    expect(upsert).toBeDefined();
    expect(upsert!.values.id).toBe(USER.id);
  });

  it('does not clobber a role that was already chosen', async () => {
    const backend = new SupabaseBackend();
    const calls = stubSupabase(backend);

    await backend.signIn(USER.email, 'pw');

    const upsert = calls.find((c) => c.table === 'profiles' && c.op === 'upsert')!;
    // Two independent guarantees: the write skips existing rows entirely, and
    // it never carries a `role` key that could overwrite one.
    expect(upsert.options).toMatchObject({ onConflict: 'id', ignoreDuplicates: true });
    expect(upsert.values).not.toHaveProperty('role');
  });
});

describe('setRole', () => {
  it('persists the role when the profile row exists', async () => {
    const backend = new SupabaseBackend();
    const calls = stubSupabase(backend);

    await expect(backend.setRole('worker')).resolves.toBeUndefined();
    expect(calls.find((c) => c.op === 'update')!.values).toEqual({ role: 'worker' });
  });

  it('throws rather than silently matching zero rows', async () => {
    const backend = new SupabaseBackend();
    stubSupabase(backend, []);

    // The old code discarded the row count, so onboarding looped with no error.
    await expect(backend.setRole('worker')).rejects.toThrow(/profile is missing/);
  });
});

/**
 * In-app account deletion. The auth user survives (payroll records hang off
 * it), so the password still works at Supabase — the app is what refuses.
 */
describe('a deleted account', () => {
  it('cannot sign back in, and is signed out again', async () => {
    const backend = new SupabaseBackend();
    const calls = stubSupabase(backend, undefined, { deactivated_at: '2026-11-30T00:00:00Z' });

    await expect(backend.signIn(USER.email, 'pw')).rejects.toThrow(/closed/);
    expect(calls.auth.signedOut).toBe(true);
  });

  it('is closed through the database function, then signed out', async () => {
    const backend = new SupabaseBackend();
    const calls = stubSupabase(backend);

    await backend.deleteAccount();

    // The function, not a table write: it is the only path that also closes
    // the account and stops notifications in the same transaction.
    expect(calls.auth.rpcs).toEqual(['request_account_deletion']);
    expect(calls.auth.signedOut).toBe(true);
  });
});
