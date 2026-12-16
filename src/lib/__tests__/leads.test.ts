/**
 * Lead capture is the only place on the public site where a stranger's
 * details are taken, and a lead that is rejected or malformed is revenue that
 * never arrives. These cover the three normalisers and the spam gate.
 */

import {
  LEAD_SOURCE,
  MIN_FILL_MS,
  buildLead,
  looksLikeSpam,
  normalizeEmail,
  normalizeName,
  normalizePhone,
} from '../leads';

describe('normalizePhone', () => {
  it('accepts the shapes a person actually types', () => {
    for (const input of [
      '(512) 555-0148',
      '512-555-0148',
      '512.555.0148',
      '5125550148',
      '+1 512 555 0148',
      '1 (512) 555 0148',
    ]) {
      expect(normalizePhone(input)).toBe('+15125550148');
    }
  });

  it('rejects numbers that cannot exist', () => {
    expect(normalizePhone('512555014')).toBeNull(); // nine digits
    expect(normalizePhone('51255501489')).toBeNull(); // eleven, not a US 1-prefix
    expect(normalizePhone('012-555-0148')).toBeNull(); // area code starts 0
    expect(normalizePhone('112-555-0148')).toBeNull(); // area code starts 1
    expect(normalizePhone('512-055-0148')).toBeNull(); // exchange starts 0
    expect(normalizePhone('')).toBeNull();
  });
});

describe('normalizeEmail', () => {
  it('lowercases and trims', () => {
    expect(normalizeEmail('  Dana.Reyes@Example.COM ')).toBe('dana.reyes@example.com');
  });

  it('rejects the typos a person can see', () => {
    expect(normalizeEmail('dana@example')).toBeNull();
    expect(normalizeEmail('dana example.com')).toBeNull();
    expect(normalizeEmail('@example.com')).toBeNull();
    expect(normalizeEmail('dana@@example.com')).toBeNull();
  });
});

describe('normalizeName', () => {
  it('splits first from last and collapses whitespace', () => {
    expect(normalizeName('  Dana   Reyes ')).toEqual({
      full: 'Dana Reyes',
      first: 'Dana',
      last: 'Reyes',
    });
  });

  it('keeps every part of a multi-word surname', () => {
    expect(normalizeName('Ana Maria de la Cruz')?.last).toBe('Maria de la Cruz');
  });

  it('accepts a single name rather than refusing the lead', () => {
    // Deliberate: a mononym is a real name, and a lead we bounced is worth
    // less than one sales asks a follow-up question about.
    expect(normalizeName('Prince')).toEqual({ full: 'Prince', first: 'Prince', last: '' });
  });

  it('rejects input with no letters in it', () => {
    expect(normalizeName('12345')).toBeNull();
    expect(normalizeName('-')).toBeNull();
  });
});

describe('looksLikeSpam', () => {
  it('catches a filled honeypot', () => {
    expect(looksLikeSpam({ honeypot: 'http://x.com', elapsedMs: 60_000 })).toBe(true);
  });

  it('catches a submission faster than a person can type', () => {
    expect(looksLikeSpam({ honeypot: '', elapsedMs: MIN_FILL_MS - 1 })).toBe(true);
  });

  it('lets a real person through', () => {
    expect(looksLikeSpam({ honeypot: '', elapsedMs: 30_000 })).toBe(false);
  });
});

describe('buildLead', () => {
  const good = {
    fullName: 'Dana Reyes',
    email: 'Dana@Example.com',
    phone: '(512) 555-0148',
    role: 'worker' as const,
  };

  it('returns a flat payload GHL can map by field name', () => {
    const result = buildLead(good);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload).toMatchObject({
      first_name: 'Dana',
      last_name: 'Reyes',
      full_name: 'Dana Reyes',
      email: 'dana@example.com',
      phone: '+15125550148',
      interested_as: 'worker',
      source: LEAD_SOURCE,
    });
    expect(Date.parse(result.payload.submitted_at)).not.toBeNaN();
  });

  it('carries campaign tags through so a paid click stays attributable', () => {
    const result = buildLead(good, { utm_source: 'google', utm_campaign: 'austin-hospitality' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.utm_source).toBe('google');
    expect(result.payload.utm_campaign).toBe('austin-hospitality');
  });

  it('reports every bad field at once, not one at a time', () => {
    const result = buildLead({ fullName: '', email: 'nope', phone: '123', role: 'business' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(['email', 'fullName', 'phone']);
  });
});
