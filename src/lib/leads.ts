/**
 * Early-interest capture for the public site.
 *
 * Somebody who is not ready to create an account leaves a name, email and
 * phone, and the lead goes straight to GoHighLevel, which is where sales
 * actually works it. Nothing is written to our own backend: the site runs as a
 * static export with no server, and a CRM is the right system of record for a
 * lead anyway.
 *
 * ## Why the webhook URL is an `EXPO_PUBLIC_` value
 *
 * This posts from the visitor's browser, so the URL is inlined into the bundle
 * and anyone can read it. That is acceptable *only* because a GHL inbound
 * webhook is write-only — it accepts a lead and returns nothing, so the worst
 * an attacker can do is send junk, which is what `looksLikeSpam` is for. The
 * rule in `config.ts` still stands: anything that can *read* data never gets
 * this prefix.
 *
 * ## Nothing is dropped on the floor
 *
 * A failed POST queues the lead in device storage and the next visit retries
 * it. Losing a lead silently is worse than sending it late.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { GHL_WEBHOOK_URL, isLeadCaptureConfigured } from './config';

/** What the visitor says they are. A lead with no side is barely a lead. */
export type InterestRole = 'worker' | 'business';

export type LeadInput = {
  fullName: string;
  email: string;
  phone: string;
  role: InterestRole;
};

/** Marketing attribution, read off the URL on web. */
export type LeadContext = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  gclid?: string;
  fbclid?: string;
};

/**
 * Flat on purpose. A GHL inbound-webhook trigger maps fields by name in the
 * workflow builder, and nested objects are painful to reference there.
 */
export type LeadPayload = LeadContext & {
  first_name: string;
  last_name: string;
  full_name: string;
  email: string;
  phone: string;
  interested_as: InterestRole;
  source: string;
  page?: string;
  referrer?: string;
  submitted_at: string;
};

export const LEAD_SOURCE = 'flexi-web-interest';

/* ------------------------------------------------------------------ *
 * Normalisation — every one returns null rather than throwing, so the
 * screen can turn a null into a field-level message.
 * ------------------------------------------------------------------ */

/**
 * A single name is accepted with an empty last name.
 *
 * Requiring two words would reject mononyms and people who simply type their
 * first name, and a lead you refused is worth strictly less than a lead sales
 * has to ask one more question about. GHL is happy with an empty `last_name`.
 */
export function normalizeName(input: string): { full: string; first: string; last: string } | null {
  const full = input.trim().replace(/\s+/g, ' ');
  if (full.length < 2 || full.length > 120) return null;
  if (!/\p{L}/u.test(full)) return null;
  const parts = full.split(' ');
  return { full, first: parts[0], last: parts.slice(1).join(' ') };
}

export function normalizeEmail(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (value.length > 254) return null;
  // Deliberately loose. The only email test that actually proves anything is
  // sending one; this rejects the typos a person can see, and nothing more.
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(value) ? value : null;
}

/**
 * US numbers to E.164, because that is what GHL dials and texts.
 *
 * Launch is a five-state US footprint, so a NANP-only rule is correct today
 * rather than lazy. It will need revisiting before the first non-US market.
 */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  const local = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (local.length !== 10) return null;
  // In the NANP neither the area code nor the exchange may begin with 0 or 1,
  // which rules out most mistyped numbers.
  if (/^[01]/.test(local) || /^[01]/.test(local.slice(3))) return null;
  return `+1${local}`;
}

/* ------------------------------------------------------------------ *
 * Spam
 * ------------------------------------------------------------------ */

/** A form a human filled in takes longer than this. */
export const MIN_FILL_MS = 2500;

/**
 * Two cheap signals, no third-party captcha.
 *
 * `honeypot` is a field hidden from people and offered to bots; anything in it
 * is a bot. `elapsedMs` catches the scripted post that never rendered the page.
 */
export function looksLikeSpam({ honeypot, elapsedMs }: { honeypot: string; elapsedMs: number }) {
  return honeypot.trim().length > 0 || elapsedMs < MIN_FILL_MS;
}

/* ------------------------------------------------------------------ *
 * Payload
 * ------------------------------------------------------------------ */

export type ValidatedLead = { ok: true; payload: LeadPayload } | { ok: false; errors: Record<string, string> };

export function buildLead(input: LeadInput, context: LeadContext = {}): ValidatedLead {
  const errors: Record<string, string> = {};
  const name = normalizeName(input.fullName);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);

  if (!name) errors.fullName = 'Enter the name we should use.';
  if (!email) errors.email = 'That email address does not look right.';
  if (!phone) errors.phone = 'Enter a 10-digit US phone number.';
  if (!name || !email || !phone) return { ok: false, errors };

  const web = Platform.OS === 'web' && typeof window !== 'undefined';
  return {
    ok: true,
    payload: {
      first_name: name.first,
      last_name: name.last,
      full_name: name.full,
      email,
      phone,
      interested_as: input.role,
      source: LEAD_SOURCE,
      page: web ? window.location.href : `app://${Platform.OS}`,
      referrer: web ? document.referrer || undefined : undefined,
      submitted_at: new Date().toISOString(),
      ...context,
    },
  };
}

/* ------------------------------------------------------------------ *
 * Delivery
 * ------------------------------------------------------------------ */

const QUEUE_KEY = 'flexi.leads.pending.v1';
const MAX_QUEUE = 25;
const TIMEOUT_MS = 12_000;

async function post(payload: LeadPayload): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(GHL_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function readQueue(): Promise<LeadPayload[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeQueue(items: LeadPayload[]) {
  try {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-MAX_QUEUE)));
  } catch {
    // Storage being unavailable must not take the form down with it.
  }
}

async function enqueue(payload: LeadPayload) {
  await writeQueue([...(await readQueue()), payload]);
}

/** How many leads are waiting to be retried. Exposed for diagnostics. */
export async function pendingLeadCount(): Promise<number> {
  return (await readQueue()).length;
}

/**
 * Retry anything a previous visit could not deliver. Safe to call on mount;
 * a lead that still fails stays queued.
 */
export async function flushPendingLeads(): Promise<number> {
  if (!isLeadCaptureConfigured) return 0;
  const queued = await readQueue();
  if (queued.length === 0) return 0;

  const stillFailing: LeadPayload[] = [];
  let sent = 0;
  for (const payload of queued) {
    if (await post(payload)) sent += 1;
    else stillFailing.push(payload);
  }
  await writeQueue(stillFailing);
  return sent;
}

/**
 * Deliver a lead. `queued` means it is safely stored and will be retried — it
 * is not a failure the visitor needs to see or act on.
 */
export async function submitInterest(payload: LeadPayload): Promise<'sent' | 'queued'> {
  if (!isLeadCaptureConfigured) {
    if (__DEV__) {
      console.warn(
        '[leads] EXPO_PUBLIC_GHL_WEBHOOK_URL is not set — the lead was stored on this device, not sent to GoHighLevel.',
      );
    }
    await enqueue(payload);
    return 'queued';
  }
  if (await post(payload)) return 'sent';
  await enqueue(payload);
  return 'queued';
}
