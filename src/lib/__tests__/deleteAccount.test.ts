import AsyncStorage from '@react-native-async-storage/async-storage';

import { MockBackend } from '../mockBackend';

jest.mock('../push', () => ({
  getPushToken: jest.fn(async () => null),
  sendOfferPush: jest.fn(async () => undefined),
  presentOfferNotificationLocally: jest.fn(async () => undefined),
}));

/**
 * In-app account deletion (App Store Guideline 5.1.1(v)). Mirrors the live
 * backend: the account closes and cannot sign back in, but its history stays —
 * see the account deletion section of db/schema.sql for why.
 */
describe('deleteAccount', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('signs the user out', async () => {
    const backend = new MockBackend();
    await backend.signIn('wk_mia@demo.flexi', 'demo');
    await backend.deleteAccount();
    expect(await backend.getAccount()).toBeNull();
  });

  it('refuses to sign the closed account back in', async () => {
    const backend = new MockBackend();
    await backend.signIn('wk_mia@demo.flexi', 'demo');
    await backend.deleteAccount();
    await expect(backend.signIn('wk_mia@demo.flexi', 'demo')).rejects.toThrow(/closed/);
  });

  it('keeps the work history other people rely on', async () => {
    const backend = new MockBackend();
    await backend.signIn('wk_mia@demo.flexi', 'demo');
    await backend.deleteAccount();

    // Another account still sees the shifts Mia worked for them.
    await backend.signIn('biz_coffee@demo.flexi', 'demo');
    const payouts = await backend.adminPayouts();
    expect(payouts.some((p) => p.workerId === 'wk_mia')).toBe(true);
  });

  it('leaves other accounts untouched', async () => {
    const backend = new MockBackend();
    await backend.signIn('wk_mia@demo.flexi', 'demo');
    await backend.deleteAccount();
    await expect(backend.signIn('wk_jordan@demo.flexi', 'demo')).resolves.toBeTruthy();
  });

  it('comes back with Reset demo data, since that reseeds everything', async () => {
    const backend = new MockBackend();
    await backend.signIn('wk_mia@demo.flexi', 'demo');
    await backend.deleteAccount();
    await backend.signIn('wk_jordan@demo.flexi', 'demo');
    await backend.resetDemoData();
    await backend.signOut();
    await expect(backend.signIn('wk_mia@demo.flexi', 'demo')).resolves.toBeTruthy();
  });
});
