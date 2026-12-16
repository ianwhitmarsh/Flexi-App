/**
 * The back office's reports, computed from a plain snapshot of the
 * marketplace.
 *
 * Shared by both backends: the demo backend passes its local store, the live
 * backend loads the same shape from Supabase (as Flexi staff, whose RLS lets
 * them read every row) and passes that. One implementation, so the numbers
 * cannot drift between the two.
 */

import { shiftHours } from './earnings';
import { payoutFor, type Payout } from './payouts';
import type {
  AdminEvent,
  AdminRecord,
  AdminRecordKind,
  AdminSnapshot,
  Booking,
  Business,
  Match,
  Message,
  Offer,
  Role,
  Shift,
  SwipeDirection,
  WorkerProfile,
} from './types';

export interface MarketplaceAccount {
  userId: string;
  email: string;
  role: Role | null;
  worker?: WorkerProfile;
  business?: Business;
}

export interface MarketplaceSwipe {
  id: string;
  swiperId: string;
  role: Role;
  shiftId: string;
  workerId: string;
  direction: SwipeDirection;
  createdAt: string;
}

/** Everything the reports read. Both backends can produce it. */
export interface MarketplaceData {
  accounts: Record<string, MarketplaceAccount>;
  shifts: Shift[];
  swipes: MarketplaceSwipe[];
  matches: Match[];
  messages: Message[];
  offers: Offer[];
  bookings: Booking[];
}

/**
 * Cross-tenant, unlike everything else here. Safe in the demo backend
 * because the whole database is local fixture data — the live one refuses.
 */
export function buildAdminSnapshot(db: MarketplaceData): AdminSnapshot {

  const shiftById = new Map(db.shifts.map((s) => [s.id, s]));
  const workerName = (id: string) => db.accounts[id]?.worker?.fullName ?? id;
  const companyName = (id: string) => db.accounts[id]?.business?.companyName ?? id;
  const hoursOf = (shiftId: string) => {
    const shift = shiftById.get(shiftId);
    return shift ? shiftHours(shift) : 0;
  };
  const grossOf = (shiftId: string) => {
    const shift = shiftById.get(shiftId);
    return shift ? Math.round(shiftHours(shift) * shift.payRateCents) : 0;
  };

  const likes = db.swipes.filter((sw) => sw.role === 'worker' && sw.direction !== 'pass');
  const completed = db.bookings.filter((b) => b.status === 'completed');
  const pending = db.bookings.filter((b) => b.status === 'confirmed');
  const workerAccounts = Object.values(db.accounts).filter((a) => a.worker);
  const businessAccounts = Object.values(db.accounts).filter((a) => a.business);

  const workers = workerAccounts
    .map((a) => {
      const w = a.worker!;
      const mine = completed.filter((b) => b.workerId === a.userId);
      return {
        id: a.userId,
        email: a.email,
        fullName: w.fullName,
        city: w.city,
        headline: w.headline,
        bio: w.bio,
        skills: w.skills,
        availability: w.availability,
        yearsExperience: w.yearsExperience,
        desiredRateCents: w.desiredRateCents,
        payrollStatus: w.payrollStatus ?? ('not_started' as const),
        hasResume: !!w.resumeUrl,
        shiftsWorked: mine.length,
        hoursWorked: Math.round(mine.reduce((sum, b) => sum + hoursOf(b.shiftId), 0) * 10) / 10,
        grossEarnedCents: mine.reduce((sum, b) => sum + grossOf(b.shiftId), 0),
        interestCount: likes.filter((sw) => sw.workerId === a.userId).length,
        offersReceived: db.offers.filter((o) => o.workerId === a.userId).length,
        avatarUrl: w.avatarUrl,
      };
    })
    .sort((x, y) => y.grossEarnedCents - x.grossEarnedCents);

  const businesses = businessAccounts
    .map((a) => {
      const b = a.business!;
      const posted = db.shifts.filter((s) => s.businessId === a.userId);
      const postedIds = new Set(posted.map((s) => s.id));
      const theirs = completed.filter((bk) => bk.businessId === a.userId);
      const voice = b.aiProfile ?? {};
      return {
        id: a.userId,
        email: a.email,
        companyName: b.companyName,
        category: b.category,
        city: b.city,
        contactName: b.contactName,
        about: b.about,
        hasVoiceProfile: Object.keys(voice).length > 0,
        shiftsPosted: posted.length,
        shiftsOpen: posted.filter((s) => s.status === 'open').length,
        shiftsFilled: posted.filter((s) => s.status === 'filled').length,
        interestReceived: likes.filter((sw) => postedIds.has(sw.shiftId)).length,
        offersSent: db.offers.filter((o) => postedIds.has(o.shiftId)).length,
        bookings: db.bookings.filter((bk) => bk.businessId === a.userId).length,
        grossSpendCents: theirs.reduce((sum, bk) => sum + grossOf(bk.shiftId), 0),
      };
    })
    .sort((x, y) => y.grossSpendCents - x.grossSpendCents);

  const shifts = [...db.shifts]
    .sort((x, y) => y.date.localeCompare(x.date))
    .map((s) => {
      const booked = db.bookings.find(
        (b) => b.shiftId === s.id && b.status !== 'cancelled_by_employer' && b.status !== 'cancelled_by_worker',
      );
      return {
        id: s.id,
        title: s.title,
        role: s.role,
        companyName: companyName(s.businessId),
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
        location: s.location,
        payRateCents: s.payRateCents,
        payType: s.payType,
        status: s.status,
        fillMode: s.fillMode,
        timezone: s.timezone,
        interested: likes.filter((sw) => sw.shiftId === s.id).length,
        offers: db.offers.filter((o) => o.shiftId === s.id).length,
        bookedWorker: booked ? workerName(booked.workerId) : undefined,
      };
    });

  const offers = [...db.offers]
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
    .map((o) => ({
      id: o.id,
      batchId: o.batchId,
      shiftId: o.shiftId,
      shiftTitle: shiftById.get(o.shiftId)?.title ?? o.shiftId,
      companyName: companyName(shiftById.get(o.shiftId)?.businessId ?? ''),
      workerName: workerName(o.workerId),
      status: o.status,
      createdAt: o.createdAt,
      respondedAt: o.respondedAt,
    }));

  const bookings = [...db.bookings]
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
    .map((b) => ({
      id: b.id,
      shiftId: b.shiftId,
      workerName: workerName(b.workerId),
      companyName: companyName(b.businessId),
      shiftTitle: shiftById.get(b.shiftId)?.title ?? 'Shift',
      date: shiftById.get(b.shiftId)?.date ?? b.createdAt.slice(0, 10),
      status: b.status,
      hours: hoursOf(b.shiftId),
      grossCents: grossOf(b.shiftId),
    }));

  const threads = [...db.matches]
    .sort((x, y) => (y.lastMessageAt ?? y.createdAt).localeCompare(x.lastMessageAt ?? x.createdAt))
    .map((m) => ({
      id: m.id,
      shiftId: m.shiftId,
      workerName: workerName(m.workerId),
      companyName: companyName(m.businessId),
      shiftTitle: shiftById.get(m.shiftId)?.title ?? 'Shift',
      messages: db.messages.filter((msg) => msg.matchId === m.id).length,
      lastMessage: m.lastMessage,
      lastMessageAt: m.lastMessageAt,
    }));

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      workers: workerAccounts.length,
      businesses: businessAccounts.length,
      shiftsPosted: db.shifts.length,
      shiftsOpen: db.shifts.filter((s) => s.status === 'open').length,
      shiftsFilled: db.shifts.filter((s) => s.status === 'filled').length,
      shiftsClosed: db.shifts.filter((s) => s.status === 'closed').length,
      offersSent: db.offers.length,
      offersAccepted: db.offers.filter((o) => o.status === 'accepted').length,
      bookings: db.bookings.length,
      threads: db.matches.length,
      messages: db.messages.length,
      interestSignals: likes.length,
      payrollReady: workerAccounts.filter((a) => a.worker?.payrollStatus === 'ready').length,
      grossPaidCents: completed.reduce((sum, b) => sum + grossOf(b.shiftId), 0),
      pendingApprovalCents: pending.reduce((sum, b) => sum + grossOf(b.shiftId), 0),
      bookedValueCents: db.bookings.reduce((sum, b) => sum + grossOf(b.shiftId), 0),
    },
    workers,
    businesses,
    shifts,
    offers,
    bookings,
    threads,
  };
}

/**
 * One entity's record and activity trail. Cross-tenant, like
 * `adminSnapshot` — see the note there.
 */
export function buildAdminRecord(
  db: MarketplaceData,
  kind: AdminRecordKind,
  id: string,
): AdminRecord | null {
  const shiftById = new Map(db.shifts.map((s) => [s.id, s]));
  const workerName = (wid: string) => db.accounts[wid]?.worker?.fullName ?? wid;
  const companyName = (bid: string) => db.accounts[bid]?.business?.companyName ?? bid;
  const shiftTitle = (sid: string) => shiftById.get(sid)?.title ?? 'a shift';
  const grossOf = (sid: string) => {
    const shift = shiftById.get(sid);
    return shift ? Math.round(shiftHours(shift) * shift.payRateCents) : 0;
  };
  const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

  const OFFER_EVENT: Record<string, AdminEvent['kind']> = {
    accepted: 'offer_accepted',
    declined: 'offer_declined',
    filled: 'offer_filled',
    expired: 'offer_filled',
  };

  /** Offer rows turned into one or two events: sent, then how it ended. */
  const offerEvents = (offers: Offer[], describe: (o: Offer) => string): AdminEvent[] => {
    const out: AdminEvent[] = [];
    for (const o of offers) {
      out.push({ at: o.createdAt, kind: 'offer_sent', summary: `Offered ${describe(o)}` });
      if (o.status !== 'sent') {
        out.push({
          at: o.respondedAt ?? o.createdAt,
          kind: OFFER_EVENT[o.status] ?? 'offer_filled',
          summary: `Offer ${o.status} — ${describe(o)}`,
        });
      }
    }
    return out;
  };

  const bookingEvents = (bookings: Booking[], describe: (b: Booking) => string): AdminEvent[] => {
    const out: AdminEvent[] = [];
    for (const b of bookings) {
      out.push({
        at: b.createdAt,
        kind: 'booked',
        summary: `Booked ${describe(b)}`,
        amountCents: grossOf(b.shiftId),
      });
      if (b.status === 'completed') {
        const shift = shiftById.get(b.shiftId);
        out.push({
          at: shift ? `${shift.date}T23:59:00.000Z` : b.createdAt,
          kind: 'completed',
          summary: `Worked and approved — ${describe(b)}`,
          amountCents: grossOf(b.shiftId),
        });
      }
    }
    return out;
  };

  const newestFirst = (a: AdminEvent, b: AdminEvent) => b.at.localeCompare(a.at);

  if (kind === 'worker') {
    const account = db.accounts[id];
    if (!account?.worker) return null;
    const w = account.worker;
    const likes = db.swipes.filter(
      (sw) => sw.workerId === id && sw.role === 'worker' && sw.direction !== 'pass',
    );
    const offers = db.offers.filter((o) => o.workerId === id);
    const bookings = db.bookings.filter((b) => b.workerId === id);
    const threads = db.matches.filter((m) => m.workerId === id);
    const threadIds = new Set(threads.map((m) => m.id));
    const messages = db.messages.filter((m) => threadIds.has(m.matchId) && m.senderId === id);
    const completed = bookings.filter((b) => b.status === 'completed');

    const timeline: AdminEvent[] = [
      ...likes.map((sw) => ({
        at: sw.createdAt,
        kind: 'interest' as const,
        summary: `Showed interest in ${shiftTitle(sw.shiftId)}`,
        detail: companyName(shiftById.get(sw.shiftId)?.businessId ?? ''),
      })),
      ...offerEvents(offers, (o) => `${shiftTitle(o.shiftId)} at ${companyName(shiftById.get(o.shiftId)?.businessId ?? '')}`),
      ...bookingEvents(bookings, (b) => `${shiftTitle(b.shiftId)} at ${companyName(b.businessId)}`),
      ...messages.map((m) => ({
        at: m.createdAt,
        kind: 'message' as const,
        summary: 'Sent a message',
        detail: m.body,
      })),
    ].sort(newestFirst);

    return {
      kind,
      id,
      title: w.fullName,
      subtitle: w.headline || `${w.yearsExperience} years experience`,
      avatarUrl: w.avatarUrl,
      notes: w.bio,
      facts: [
        { label: 'Email', value: account.email },
        { label: 'City', value: w.city },
        { label: 'Experience', value: `${w.yearsExperience} years` },
        { label: 'Desired rate', value: w.desiredRateCents ? `${dollars(w.desiredRateCents)}/hr` : 'Not set' },
        { label: 'Payroll', value: w.payrollStatus ?? 'not_started' },
        { label: 'Résumé', value: w.resumeName ?? (w.resumeUrl ? 'On file' : 'None') },
        { label: 'Skills', value: w.skills.join(', ') || '—' },
        { label: 'Availability', value: w.availability.join(', ') || '—' },
      ],
      stats: [
        { label: 'Earned', value: dollars(completed.reduce((sum, b) => sum + grossOf(b.shiftId), 0)) },
        { label: 'Shifts worked', value: String(completed.length) },
        { label: 'Interest shown', value: String(likes.length) },
        { label: 'Offers received', value: String(offers.length) },
        { label: 'Conversations', value: String(threads.length) },
      ],
      timeline,
    };
  }

  if (kind === 'business') {
    const account = db.accounts[id];
    if (!account?.business) return null;
    const b = account.business;
    const posted = db.shifts.filter((s) => s.businessId === id);
    const postedIds = new Set(posted.map((s) => s.id));
    const likes = db.swipes.filter(
      (sw) => postedIds.has(sw.shiftId) && sw.role === 'worker' && sw.direction !== 'pass',
    );
    const offers = db.offers.filter((o) => postedIds.has(o.shiftId));
    const bookings = db.bookings.filter((bk) => bk.businessId === id);
    const completed = bookings.filter((bk) => bk.status === 'completed');

    const timeline: AdminEvent[] = [
      ...posted.map((s) => ({
        at: s.createdAt,
        kind: 'shift_posted' as const,
        summary: `Posted ${s.title}`,
        detail: `${s.role} · ${dollars(s.payRateCents)}/${s.payType}`,
      })),
      ...likes.map((sw) => ({
        at: sw.createdAt,
        kind: 'interest' as const,
        summary: `${workerName(sw.workerId)} showed interest in ${shiftTitle(sw.shiftId)}`,
      })),
      ...offerEvents(offers, (o) => `${workerName(o.workerId)} for ${shiftTitle(o.shiftId)}`),
      ...bookingEvents(bookings, (bk) => `${workerName(bk.workerId)} on ${shiftTitle(bk.shiftId)}`),
    ].sort(newestFirst);

    return {
      kind,
      id,
      title: b.companyName,
      subtitle: `${b.category} · ${b.city}`,
      notes: b.about,
      facts: [
        { label: 'Email', value: account.email },
        { label: 'Contact', value: b.contactName || '—' },
        { label: 'Category', value: b.category },
        { label: 'City', value: b.city },
        { label: 'Voice profile', value: Object.keys(b.aiProfile ?? {}).length ? 'Captured' : 'Not set' },
      ],
      stats: [
        { label: 'Spend', value: dollars(completed.reduce((sum, bk) => sum + grossOf(bk.shiftId), 0)) },
        { label: 'Shifts posted', value: String(posted.length) },
        { label: 'Open', value: String(posted.filter((s) => s.status === 'open').length) },
        { label: 'Interest received', value: String(likes.length) },
        { label: 'Offers sent', value: String(offers.length) },
        { label: 'Bookings', value: String(bookings.length) },
      ],
      timeline,
    };
  }

  const shift = shiftById.get(id);
  if (!shift) return null;
  const likes = db.swipes.filter(
    (sw) => sw.shiftId === id && sw.role === 'worker' && sw.direction !== 'pass',
  );
  const offers = db.offers.filter((o) => o.shiftId === id);
  const bookings = db.bookings.filter((b) => b.shiftId === id);
  const threadIdsForShift = new Set(
    db.matches.filter((m) => m.shiftId === id).map((m) => m.id),
  );

  const timeline: AdminEvent[] = [
    {
      at: shift.createdAt,
      kind: 'shift_posted' as const,
      summary: `Posted by ${companyName(shift.businessId)}`,
      detail: `${dollars(shift.payRateCents)}/${shift.payType} · ${shift.fillMode} fill`,
    },
    ...likes.map((sw) => ({
      at: sw.createdAt,
      kind: 'interest' as const,
      summary: `${workerName(sw.workerId)} showed interest`,
    })),
    ...offerEvents(offers, (o) => workerName(o.workerId)),
    ...bookingEvents(bookings, (b) => workerName(b.workerId)),
    // The conversation is part of what transpired on a shift, so it belongs
    // on the same trail as the offers and the booking.
    ...db.messages
      .filter((m) => threadIdsForShift.has(m.matchId))
      .map((m) => ({
        at: m.createdAt,
        kind: 'message' as const,
        summary: `${db.accounts[m.senderId]?.worker?.fullName ?? companyName(m.senderId)} sent a message`,
        detail: m.body,
      })),
  ].sort(newestFirst);

  return {
    kind,
    id,
    title: shift.title,
    subtitle: `${shift.role} · ${companyName(shift.businessId)}`,
    notes: shift.description,
    facts: [
      { label: 'Employer', value: companyName(shift.businessId) },
      { label: 'Date', value: shift.date },
      { label: 'Time', value: `${shift.startTime} – ${shift.endTime}` },
      { label: 'Timezone', value: shift.timezone ?? 'Not recorded' },
      { label: 'Location', value: shift.location || '—' },
      { label: 'Pay', value: `${dollars(shift.payRateCents)}/${shift.payType}` },
      { label: 'Status', value: shift.status },
      { label: 'Fill mode', value: shift.fillMode },
      { label: 'Requirements', value: shift.requirements.join(', ') || '—' },
    ],
    stats: [
      { label: 'Interest', value: String(likes.length) },
      { label: 'Offers', value: String(offers.length) },
      { label: 'Bookings', value: String(bookings.length) },
      { label: 'Value', value: dollars(grossOf(id)) },
    ],
    timeline,
  };
}

export function buildPayouts(db: MarketplaceData): Payout[] {
  const shiftById = new Map(db.shifts.map((s) => [s.id, s]));
  const companyOf = (businessId: string) =>
    db.accounts[businessId]?.business?.companyName ?? 'Unknown employer';

  return db.bookings
    .map((b) => {
      const shift = shiftById.get(b.shiftId);
      if (!shift) return null;
      const worker = db.accounts[b.workerId]?.worker;
      return payoutFor(
        b,
        shift,
        { name: worker?.fullName ?? 'Unknown worker', payrollStatus: worker?.payrollStatus },
        companyOf(b.businessId),
      );
    })
    .filter((p): p is Payout => p !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
}
