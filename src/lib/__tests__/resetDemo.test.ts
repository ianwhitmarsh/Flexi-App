import AsyncStorage from '@react-native-async-storage/async-storage';

import { DB_KEY, MockBackend } from '../mockBackend';

// Same stub the other backend suites use: the real module pulls in native
// notification code that has no business running under Jest.
jest.mock('../push', () => ({
  getPushToken: jest.fn(async () => null),
  sendOfferPush: jest.fn(async () => undefined),
  presentOfferNotificationLocally: jest.fn(async () => undefined),
}));

/**
 * A phone has no browser console, so this is the only way a tester can get
 * fresh demo data back once the seeded dates have gone stale.
 */
describe('resetDemoData', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('throws away local changes and reseeds', async () => {
    const backend = new MockBackend();
    await backend.signIn('wk_jordan@demo.flexi', 'demo');
    const before = await backend.listMatches();
    await backend.dismissOpenerDraft(before[0].id).catch(() => undefined);
    await backend.sendMessage(before[0].id, 'a message the reset should remove');

    await backend.resetDemoData();

    const msgs = await backend.listMessages(before[0].id).catch(() => []);
    expect(msgs.some((m) => m.body === 'a message the reset should remove')).toBe(false);
  });

  it('keeps a seeded account signed in', async () => {
    const backend = new MockBackend();
    await backend.signIn('wk_jordan@demo.flexi', 'demo');
    await backend.resetDemoData();
    expect((await backend.getAccount())?.session.userId).toBe('wk_jordan');
  });

  it('signs out an account that only existed in the old data', async () => {
    const backend = new MockBackend();
    await backend.signUp('someone-new@example.com', 'secret1');
    await backend.resetDemoData();
    expect(await backend.getAccount()).toBeNull();
  });

  it('writes a fresh store under the current key', async () => {
    const backend = new MockBackend();
    await backend.signIn('wk_jordan@demo.flexi', 'demo');
    await backend.resetDemoData();
    expect(await AsyncStorage.getItem(DB_KEY)).not.toBeNull();
  });
});
