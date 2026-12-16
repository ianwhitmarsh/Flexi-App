/**
 * Delivery, not validation — `leads.test.ts` covers the shape of a lead, this
 * covers what happens to it afterwards.
 *
 * The promise the form makes to a visitor is that pressing the button is the
 * last thing they have to do. That only holds if a failed POST is kept and
 * retried, so the queue is the part worth testing.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { flushPendingLeads, pendingLeadCount, submitInterest, type LeadPayload } from '../leads';

// Hoisted above the imports by babel-jest, so its position here is cosmetic.
jest.mock('../config', () => ({
  GHL_WEBHOOK_URL: 'https://services.leadconnectorhq.com/hooks/test',
  isLeadCaptureConfigured: true,
}));

const lead = (email: string): LeadPayload => ({
  first_name: 'Dana',
  last_name: 'Reyes',
  full_name: 'Dana Reyes',
  email,
  phone: '+15125550148',
  interested_as: 'worker',
  source: 'flexi-web-interest',
  submitted_at: '2026-09-14T12:00:00.000Z',
});

const ok = () => Promise.resolve({ ok: true } as Response);
const fail = () => Promise.resolve({ ok: false, status: 500 } as Response);

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

it('posts the lead as JSON to the configured webhook', async () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(ok);

  await expect(submitInterest(lead('dana@example.com'))).resolves.toBe('sent');

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://services.leadconnectorhq.com/hooks/test');
  expect(init?.method).toBe('POST');
  expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
  expect(JSON.parse(String(init?.body)).email).toBe('dana@example.com');
  await expect(pendingLeadCount()).resolves.toBe(0);
});

it('keeps the lead when the webhook rejects it', async () => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(fail);
  await expect(submitInterest(lead('dana@example.com'))).resolves.toBe('queued');
  await expect(pendingLeadCount()).resolves.toBe(1);
});

it('keeps the lead when the network is gone', async () => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(submitInterest(lead('dana@example.com'))).resolves.toBe('queued');
  await expect(pendingLeadCount()).resolves.toBe(1);
});

it('retries queued leads on the next visit and clears the ones that land', async () => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(fail);
  await submitInterest(lead('one@example.com'));
  await submitInterest(lead('two@example.com'));
  await expect(pendingLeadCount()).resolves.toBe(2);

  jest.spyOn(globalThis, 'fetch').mockImplementation(ok);
  await expect(flushPendingLeads()).resolves.toBe(2);
  await expect(pendingLeadCount()).resolves.toBe(0);
});

it('leaves a lead queued when the retry also fails', async () => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(fail);
  await submitInterest(lead('one@example.com'));
  await expect(flushPendingLeads()).resolves.toBe(0);
  await expect(pendingLeadCount()).resolves.toBe(1);
});
