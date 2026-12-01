/**
 * In-memory demo backend, persisted to AsyncStorage. Implements the full
 * Flexi flow (auth, profiles, swiping, mutual matches, chat) with no
 * external services, so the app is fully usable out of the box.
 *
 * Demo conventions (documented in the README):
 *  - A worker "liking" a shift creates a match immediately — the seeded
 *    business is treated as having already liked the worker. In the live
 *    Supabase backend a match requires both real swipes.
 *  - Seeded workers arrive having already liked specific shifts, so a new
 *    business account has applicants to review right away.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { MAX_OFFERS_PER_BATCH, type Backend } from './backend';
import { getPayroll } from './getPayroll';
import { PAYROLL_READY, type PayrollStatus } from './payroll';
import { presentOfferNotificationLocally } from './push';
import {
  SEED_BOOKINGS,
  SEED_BUSINESSES,
  SEED_CONVERSATIONS,
  SEED_CREDENTIALS,
  SEED_MODULES,
  SEED_MODULE_CONTENT,
  SEED_PAST_SHIFTS,
  SEED_HISTORY_BOOKINGS,
  SEED_HISTORY_SHIFTS,
  SEED_PENDING_SHIFT,
  SEED_UPCOMING_SHIFT,
  SEED_SHIFTS,
  SEED_WORKERS,
} from './seed';
import type {
  AcceptOfferResult,
  AdminEvent,
  AdminRecord,
  AdminRecordKind,
  AdminSnapshot,
  Account,
  Booking,
  Business,
  Credential,
  EmployerTrainingModule,
  Impersonation,
  InterestedWorker,
  Match,
  Message,
  ModuleContent,
  NewModuleInput,
  Offer,
  OfferBatch,
  ResumeFile,
  Role,
  Session,
  Shift,
  SwipeDirection,
  SwipeResult,
  TrainingModule,
  WorkerProfile,
} from './types';
import { shiftHours } from './earnings';
import { payoutFor, type Payout } from './payouts';
import { hasShiftEnded, localDateISO, shiftEndsAt, shiftStartsAt, uid } from './util';

interface StoredAccount {
  userId: string;
  email: string;
  password: string;
  role: Role | null;
  worker?: WorkerProfile;
  business?: Business;
  /** Set when the account was deleted from the app. Mirrors `profiles.deactivated_at`. */
  deactivatedAt?: string;
}

interface Swipe {
  id: string;
  swiperId: string;
  role: Role;
  shiftId: string;
  workerId: string;
  direction: SwipeDirection;
  createdAt: string;
}

interface DB {
  version: number;
  accounts: Record<string, StoredAccount>;
  shifts: Shift[];
  swipes: Swipe[];
  matches: Match[];
  messages: Message[];
  offerBatches: OfferBatch[];
  offers: Offer[];
  bookings: Booking[];
  credentials: Credential[];
  modules: TrainingModule[];
  moduleContent: ModuleContent[];
  impersonations: Impersonation[];
  pushTokens: Record<string, string[]>;
}

// v4: training modules moved out of the seed constants and into the store,
// so a module written in the back office persists like everything else.
// Bumping the key reseeds rather than migrating — demo content is meant to be
// replaced wholesale.
export const DB_KEY = 'flexi.db.v4';
export const SESSION_KEY = 'flexi.session.v1';
/**
 * Who was signed in before support opened someone's account, plus the audit
 * row for that session. Kept apart from `SESSION_KEY` so ending support access
 * restores the real user rather than signing anybody out.
 */
export const ACTING_KEY = 'flexi.acting.v1';

/** Pre-rename keys. Read once on load, then removed. See `adoptLegacyKeys`. */
const LEGACY_DB_KEY = 'shiftmatch.db.v1';
const LEGACY_SESSION_KEY = 'shiftmatch.session.v1';

/**
 * Fill in anything a DB persisted by an older build is missing, so upgrading
 * doesn't wipe someone's demo state.
 */
/**
 * Move a demo database written under the pre-rename keys across, once.
 *
 * Without this the rename reads as data loss: nothing lives at the new key, so
 * `load` re-seeds and a returning demo user silently loses their account,
 * shifts, matches and bookings. Only moves when the new key is empty, so it can
 * never clobber newer data, and clears the old key so it runs at most once.
 */
async function adoptLegacyKeys(): Promise<void> {
  const [legacyDb, currentDb] = await Promise.all([
    AsyncStorage.getItem(LEGACY_DB_KEY),
    AsyncStorage.getItem(DB_KEY),
  ]);
  if (legacyDb == null || currentDb != null) return;

  const legacySession = await AsyncStorage.getItem(LEGACY_SESSION_KEY);
  await AsyncStorage.setItem(DB_KEY, legacyDb);
  if (legacySession != null) await AsyncStorage.setItem(SESSION_KEY, legacySession);
  await AsyncStorage.multiRemove([LEGACY_DB_KEY, LEGACY_SESSION_KEY]);
}

/**
 * Returns the migrated database and whether anything actually changed. The
 * caller has to persist when it did: `backfillThreads` mints ids, so leaving
 * the result in memory would hand out different thread ids on every load and
 * break any link into a conversation.
 */
function migrate(db: DB): { db: DB; changed: boolean } {
  db.offerBatches ??= [];
  db.offers ??= [];
  db.bookings ??= [];
  db.pushTokens ??= {};
  for (const s of db.shifts) s.fillMode ??= 'standard';
  // Sample workers in a database seeded before payroll existed have no status,
  // which would read as `not_started` and leave the demo unable to book anyone.
  // Only ids the seed creates are touched: a real signed-up worker keeps their
  // absent status and goes through setup, which is the behaviour worth showing.
  let readied = 0;
  for (const account of Object.values(db.accounts)) {
    if (account.worker && account.userId.startsWith('wk_') && !account.worker.payrollStatus) {
      account.worker.payrollStatus = 'ready';
      readied += 1;
    }
  }
  const rates = migrateRatesToCents(db);
  const opened = backfillThreads(db);
  return { db, changed: opened > 0 || readied > 0 || rates > 0 };
}

/**
 * Rates stored as dollars, from before BIG-88 — the AsyncStorage counterpart of
 * the `pay_rate` → `pay_rate_cents` migration in `schema.sql`.
 *
 * Anyone who already has the app installed has shifts persisted under the old
 * key. Without this they render as `$NaN/hour`, which is how this was found:
 * every test builds its fixtures fresh, so only a device carrying real prior
 * state shows it.
 *
 * Keyed on the old field still being present, so it converts once and is inert
 * afterwards — and a value already in cents is never multiplied again.
 */
function migrateRatesToCents(db: DB): number {
  let converted = 0;
  const toCents = (dollars: unknown) =>
    typeof dollars === 'number' && Number.isFinite(dollars) ? Math.round(dollars * 100) : undefined;

  for (const s of db.shifts as (Shift & { payRate?: number })[]) {
    if (s.payRate === undefined) continue;
    s.payRateCents ??= toCents(s.payRate) ?? 0;
    delete s.payRate;
    converted += 1;
  }
  for (const account of Object.values(db.accounts)) {
    const w = account.worker as (WorkerProfile & { desiredRate?: number }) | undefined;
    if (!w || w.desiredRate === undefined) continue;
    w.desiredRateCents ??= toCents(w.desiredRate);
    delete w.desiredRate;
    converted += 1;
  }
  return converted;
}

/**
 * Threads used to open only on a mutual like, so likes saved before that
 * changed have none — leaving the employer's Message action with nowhere to go.
 * Open one per outstanding like, mirroring the `on_swipe` trigger. Existing
 * threads and their messages are untouched. Returns how many it opened.
 */
function backfillThreads(db: DB): number {
  let opened = 0;
  const existing = new Set(db.matches.map((m) => `${m.shiftId}:${m.workerId}`));
  for (const swipe of db.swipes) {
    if (swipe.role !== 'worker' || swipe.direction === 'pass') continue;
    const key = `${swipe.shiftId}:${swipe.workerId}`;
    if (existing.has(key)) continue;
    const shift = db.shifts.find((s) => s.id === swipe.shiftId);
    if (!shift) continue;
    existing.add(key);
    opened += 1;
    db.matches.push({
      id: uid('match'),
      shiftId: shift.id,
      workerId: swipe.workerId,
      businessId: shift.businessId,
      createdAt: swipe.createdAt,
    });
  }
  return opened;
}

function seedDB(): DB {
  const accounts: Record<string, StoredAccount> = {};

  for (const b of SEED_BUSINESSES) {
    accounts[b.id] = {
      userId: b.id,
      email: `${b.id}@demo.flexi`,
      password: 'demo',
      role: 'business',
      business: b,
    };
  }

  const swipes: Swipe[] = [];
  // Interest is staggered over the past few days rather than all stamped
  // "now". Identical timestamps made every thread sort as equally recent, so
  // empty ones outranked real conversations, and a demo where fourteen people
  // all swiped this second does not read as a marketplace.
  let interestIndex = 0;
  const interestAt = () => {
    const at = new Date();
    at.setMinutes(at.getMinutes() - (interestIndex += 47));
    return at.toISOString();
  };
  for (const w of SEED_WORKERS) {
    const { likedShiftIds, ...worker } = w;
    accounts[w.id] = {
      userId: w.id,
      email: `${w.id}@demo.flexi`,
      password: 'demo',
      role: 'worker',
      // Sample workers arrive already payroll-onboarded, so the demo can be
      // explored end to end. Someone who signs up starts at `not_started` and
      // has to run the setup step, which is the behaviour worth showing.
      worker: { ...worker, payrollStatus: 'ready' },
    };
    for (const shiftId of likedShiftIds) {
      swipes.push({
        id: uid('swipe'),
        swiperId: w.id,
        role: 'worker',
        shiftId,
        workerId: w.id,
        direction: 'like',
        createdAt: interestAt(),
      });
    }
  }

  // Work already done, so the Earnings tab opens with a history rather than an
  // empty state. `daysAgo` becomes the booking's createdAt, which is what the
  // earnings view buckets on.
  const bookings: Booking[] = SEED_BOOKINGS.map((b) => {
    const created = new Date();
    created.setDate(created.getDate() - b.daysAgo);
    return {
      id: b.id,
      shiftId: b.shiftId,
      workerId: b.workerId,
      businessId: b.businessId,
      status: b.status,
      createdAt: created.toISOString(),
    };
  });

  // A like opens a conversation, mirroring the `on_swipe` trigger. Done here
  // rather than left to `backfillThreads` on load so the scripted messages
  // below have threads to attach to.
  const allShifts = [
    ...SEED_SHIFTS,
    ...SEED_PAST_SHIFTS,
    ...SEED_HISTORY_SHIFTS,
    SEED_PENDING_SHIFT,
    SEED_UPCOMING_SHIFT,
  ];
  const matches: Match[] = [];
  for (const sw of swipes) {
    const shift = allShifts.find((sh) => sh.id === sw.shiftId);
    if (!shift) continue;
    matches.push({
      id: uid('match'),
      shiftId: shift.id,
      workerId: sw.workerId,
      businessId: shift.businessId,
      createdAt: sw.createdAt,
    });
  }

  // Put words in the first few threads. A thread opens on a like, so without
  // this every conversation in the demo is empty.
  const messages: Message[] = [];
  const seededThreads = matches.slice(0, SEED_CONVERSATIONS.length);
  seededThreads.forEach((thread: Match, i: number) => {
    const script = SEED_CONVERSATIONS[i];
    script.forEach((line, j) => {
      // Minutes after the like that opened the thread, not before it.
      const base = new Date(thread.createdAt).getTime();
      const at = new Date(base + (j + 1) * 6 * 60_000).toISOString();
      messages.push({
        id: uid('msg'),
        matchId: thread.id,
        senderId: line.fromWorker ? thread.workerId : thread.businessId,
        body: line.body,
        createdAt: at,
      });
      thread.lastMessage = line.body;
      thread.lastMessageAt = at;
    });
  });

  for (const h of SEED_HISTORY_BOOKINGS) {
    bookings.push({
      id: h.id,
      shiftId: h.shiftId,
      workerId: h.workerId,
      businessId: h.businessId,
      status: 'completed',
      createdAt: h.createdAt,
    });
  }

  return {
    version: 1,
    accounts,
    shifts: [
      ...SEED_SHIFTS,
      ...SEED_PAST_SHIFTS,
      ...SEED_HISTORY_SHIFTS,
      SEED_PENDING_SHIFT,
      SEED_UPCOMING_SHIFT,
    ].map((s) => ({ ...s })),
    swipes,
    matches,
    messages,
    offerBatches: [],
    offers: [],
    bookings,
    credentials: SEED_CREDENTIALS.map((c) => ({ ...c })),
    modules: SEED_MODULES.map((m) => ({ ...m })),
    moduleContent: SEED_MODULE_CONTENT.map((c) => ({ ...c })),
    impersonations: [],
    pushTokens: {},
  };
}

/** Simple in-process event bus for realtime message subscriptions. */
type MsgListener = (m: Message) => void;
/**
 * A shift's window as two absolute instants, in epoch milliseconds.
 *
 * Absolute rather than two times within one date because an end that is not
 * after the start runs past midnight, and because the two shifts being compared
 * may be in different zones — `shiftStartsAt` and `shiftEndsAt` resolve each
 * one in its own, so an overlap check works across a state line.
 *
 * This used to parse at UTC midnight, which was fine while every comparison was
 * between two shifts sharing one unstated zone, and is no longer enough.
 */
function shiftSpan(shift: Shift): [number, number] {
  return [shiftStartsAt(shift).getTime(), shiftEndsAt(shift).getTime()];
}

const listeners = new Map<string, Set<MsgListener>>();
function emit(matchId: string, m: Message) {
  listeners.get(matchId)?.forEach((cb) => cb(m));
}

export class MockBackend implements Backend {
  readonly isLive = false;
  private db: DB | null = null;
  private currentUserId: string | null = null;
  private loaded = false;
  /** Serialises offer accepts, standing in for the live backend's row lock. */
  private acceptQueue: Promise<unknown> = Promise.resolve();

  // ---- persistence ----
  private async load() {
    if (this.loaded) return;
    await adoptLegacyKeys();
    const [rawDb, rawSession] = await Promise.all([
      AsyncStorage.getItem(DB_KEY),
      AsyncStorage.getItem(SESSION_KEY),
    ]);
    const migrated = migrate(rawDb ? (JSON.parse(rawDb) as DB) : seedDB());
    this.db = migrated.db;
    this.currentUserId = rawSession || null;
    this.loaded = true;
    if (!rawDb || migrated.changed) await this.persist();
  }

  private async persist() {
    if (this.db) await AsyncStorage.setItem(DB_KEY, JSON.stringify(this.db));
  }

  private async setSession(userId: string | null) {
    this.currentUserId = userId;
    if (userId) await AsyncStorage.setItem(SESSION_KEY, userId);
    else await AsyncStorage.removeItem(SESSION_KEY);
  }

  private get data(): DB {
    if (!this.db) throw new Error('Backend not loaded');
    return this.db;
  }

  private me(): StoredAccount {
    if (!this.currentUserId) throw new Error('Not signed in');
    const acc = this.data.accounts[this.currentUserId];
    if (!acc) throw new Error('Account not found');
    return acc;
  }

  // ---- hydration ----
  private hydrateShift(s: Shift): Shift {
    return { ...s, business: this.data.accounts[s.businessId]?.business };
  }

  private hydrateMatch(m: Match): Match {
    return {
      ...m,
      shift: this.data.shifts.find((s) => s.id === m.shiftId),
      worker: this.data.accounts[m.workerId]?.worker,
      business: this.data.accounts[m.businessId]?.business,
    };
  }

  // ---- auth ----
  async getSession(): Promise<Session | null> {
    await this.load();
    if (!this.currentUserId) return null;
    const acc = this.data.accounts[this.currentUserId];
    return acc ? { userId: acc.userId, email: acc.email } : null;
  }

  async signUp(email: string, password: string): Promise<Session> {
    await this.load();
    const normalized = email.trim().toLowerCase();
    const exists = Object.values(this.data.accounts).find((a) => a.email === normalized);
    if (exists) throw new Error('An account with that email already exists.');
    const userId = uid('user');
    this.data.accounts[userId] = { userId, email: normalized, password, role: null };
    await this.persist();
    await this.setSession(userId);
    return { userId, email: normalized };
  }

  async signIn(email: string, password: string): Promise<Session> {
    await this.load();
    const normalized = email.trim().toLowerCase();
    const acc = Object.values(this.data.accounts).find((a) => a.email === normalized);
    if (!acc || acc.password !== password) throw new Error('Invalid email or password.');
    if (acc.deactivatedAt) throw new Error("This account was closed. If that wasn't you, contact Flexi support.");
    await this.setSession(acc.userId);
    return { userId: acc.userId, email: acc.email };
  }

  async signOut(): Promise<void> {
    await this.setSession(null);
  }

  // ---- account / profile ----
  async getAccount(): Promise<Account | null> {
    await this.load();
    if (!this.currentUserId) return null;
    const acc = this.data.accounts[this.currentUserId];
    if (!acc) return null;
    return {
      session: { userId: acc.userId, email: acc.email },
      role: acc.role,
      worker: acc.worker,
      business: acc.business,
    };
  }

  async setRole(role: Role): Promise<void> {
    this.me().role = role;
    await this.persist();
  }

  async saveWorkerProfile(data: Omit<WorkerProfile, 'id'>): Promise<WorkerProfile> {
    const acc = this.me();
    const worker: WorkerProfile = {
      ...acc.worker,
      ...data,
      id: acc.userId,
      // Editing a profile must never reset payroll progress, and a worker who
      // has none yet is `not_started` rather than absent.
      payrollStatus: acc.worker?.payrollStatus ?? data.payrollStatus ?? 'not_started',
      payrollEmployeeId: acc.worker?.payrollEmployeeId ?? data.payrollEmployeeId,
    };
    acc.worker = worker;
    acc.role = 'worker';
    await this.persist();
    return worker;
  }

  async saveBusinessProfile(data: Omit<Business, 'id'>): Promise<Business> {
    const acc = this.me();
    const business: Business = {
      ...acc.business,
      ...data,
      id: acc.userId,
      // `{}` rather than undefined when the voice step is skipped, so readers
      // never have to tell "skipped" from "not asked yet". Matches the column
      // default in db/schema.sql.
      aiProfile: data.aiProfile ?? acc.business?.aiProfile ?? {},
    };
    acc.business = business;
    acc.role = 'business';
    await this.persist();
    return business;
  }

  async uploadResume(file: ResumeFile): Promise<{ url: string; name: string }> {
    // Demo: we just keep the local uri/name. Live backend uploads to Storage.
    const acc = this.me();
    if (acc.worker) {
      acc.worker.resumeUrl = file.uri;
      acc.worker.resumeName = file.name;
      await this.persist();
    }
    return { url: file.uri, name: file.name };
  }

  async resolveResumeUrl(ref: string): Promise<string | null> {
    // Demo résumés are device-local URIs. Nothing to sign, and deliberately no
    // network call — the demo has to work with no project configured.
    return ref || null;
  }

  // ---- shifts ----
  async workerDeck(): Promise<Shift[]> {
    await this.load();
    const meId = this.me().userId;
    const swiped = new Set(
      this.data.swipes.filter((s) => s.swiperId === meId).map((s) => s.shiftId),
    );
    return this.data.shifts
      // A shift that is over cannot be worked, so it leaves the deck without
      // anyone having to close it. Derived from the clock, never written.
      .filter((s) => s.status === 'open' && !swiped.has(s.id) && !hasShiftEnded(s))
      .map((s) => this.hydrateShift(s));
  }

  async myShifts(): Promise<Shift[]> {
    await this.load();
    const meId = this.me().userId;
    return this.data.shifts
      .filter((s) => s.businessId === meId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => this.hydrateShift(s));
  }

  async createShift(
    data: Omit<Shift, 'id' | 'businessId' | 'status' | 'createdAt' | 'business'>,
  ): Promise<Shift> {
    const acc = this.me();
    const shift: Shift = {
      ...data,
      id: uid('shift'),
      businessId: acc.userId,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    this.data.shifts.unshift(shift);
    this.seedApplicants(shift);
    await this.persist();
    return this.hydrateShift(shift);
  }

  /**
   * Demo nicety: when a business posts a shift, have a couple of seeded workers
   * "like" it so the Interested queue has people in it right away. (No-op in
   * the live backend, where interest comes from real worker swipes.)
   */
  private seedApplicants(shift: Shift) {
    const seededWorkers = Object.values(this.data.accounts).filter(
      (a) => a.role === 'worker' && a.userId.startsWith('wk_') && a.worker,
    );
    const roleLc = shift.role.toLowerCase();
    const relevant = seededWorkers.filter((a) =>
      a.worker!.headline.toLowerCase().includes(roleLc.split(' ')[0]),
    );
    // Five, not two: a freshly posted shift should land in a demo with an
    // Interested queue worth batch-offering from.
    const pick = (relevant.length ? relevant : seededWorkers).slice(0, 5);
    for (const a of pick) {
      this.data.swipes.push({
        id: uid('swipe'),
        swiperId: a.userId,
        role: 'worker',
        shiftId: shift.id,
        workerId: a.userId,
        direction: 'like',
        createdAt: new Date().toISOString(),
      });
      // A like opens a thread, so the employer's Message action works on
      // seeded interest exactly as it does on real interest.
      this.openThread(shift, a.userId);
    }
  }

  async closeShift(shiftId: string): Promise<void> {
    const shift = this.data.shifts.find((s) => s.id === shiftId);
    if (shift) shift.status = 'closed';
    await this.persist();
  }

  // ---- swiping ----
  private findThread(shiftId: string, workerId: string): Match | undefined {
    return this.data.matches.find((m) => m.shiftId === shiftId && m.workerId === workerId);
  }

  /** Mirrors the `on_swipe` trigger: idempotent per (shift, worker). */
  private openThread(shift: Shift, workerId: string): Match {
    const existing = this.findThread(shift.id, workerId);
    if (existing) return existing;
    const match: Match = {
      id: uid('match'),
      shiftId: shift.id,
      workerId,
      businessId: shift.businessId,
      createdAt: new Date().toISOString(),
    };
    this.data.matches.unshift(match);
    // Nothing is written into the thread. It used to seed a greeting with
    // `senderId` set to the business, which meant the worker read a message
    // the employer never wrote and never saw. The employer gets a draft
    // opener in the thread instead, and only they can see it (BIG-79).
    return match;
  }

  async swipeShift(shiftId: string, direction: SwipeDirection): Promise<SwipeResult> {
    const acc = this.me();
    const shift = this.data.shifts.find((s) => s.id === shiftId);
    if (!shift) return { interested: false };
    this.data.swipes.push({
      id: uid('swipe'),
      swiperId: acc.userId,
      role: 'worker',
      shiftId,
      workerId: acc.userId,
      direction,
      createdAt: new Date().toISOString(),
    });
    let result: SwipeResult = { interested: false };
    if (direction !== 'pass') {
      // A like registers interest and opens a thread. Nothing is booked here.
      const thread = this.openThread(shift, acc.userId);
      result = { interested: true, thread: this.hydrateMatch(thread) };
    }
    await this.persist();
    return result;
  }

  async listInterested(): Promise<InterestedWorker[]> {
    await this.load();
    const meId = this.me().userId;
    const myShiftIds = new Set(
      this.data.shifts
        .filter((s) => s.businessId === meId && s.status === 'open' && !hasShiftEnded(s))
        .map((s) => s.id),
    );
    // One row per worker per shift: a worker who swipes the same shift twice is
    // still one interested person.
    const seen = new Set<string>();
    const cards: InterestedWorker[] = [];
    for (const swipe of this.data.swipes) {
      if (swipe.role !== 'worker' || swipe.direction === 'pass') continue;
      if (!myShiftIds.has(swipe.shiftId)) continue;
      const key = `${swipe.shiftId}:${swipe.workerId}`;
      if (seen.has(key)) continue;
      const worker = this.data.accounts[swipe.workerId]?.worker;
      const shift = this.data.shifts.find((s) => s.id === swipe.shiftId);
      if (!worker || !shift) continue;
      seen.add(key);
      cards.push({
        worker,
        shift: this.hydrateShift(shift),
        swipedAt: swipe.createdAt,
        threadId: this.findThread(swipe.shiftId, swipe.workerId)?.id,
      });
    }
    return cards.sort((a, b) => b.swipedAt.localeCompare(a.swipedAt));
  }

  async getWorkerProfile(workerId: string): Promise<WorkerProfile | null> {
    await this.load();
    const acc = this.me();
    // Workers never browse each other. Only an employer asking about someone
    // connected to their own shifts gets an answer.
    if (acc.role !== 'business') return null;

    const myShiftIds = new Set(
      this.data.shifts.filter((s) => s.businessId === acc.userId).map((s) => s.id),
    );
    const connected =
      this.data.swipes.some(
        (s) =>
          s.role === 'worker' &&
          s.direction !== 'pass' &&
          s.workerId === workerId &&
          myShiftIds.has(s.shiftId),
      ) ||
      this.data.offers.some((o) => o.workerId === workerId && myShiftIds.has(o.shiftId)) ||
      this.data.bookings.some((b) => b.workerId === workerId && myShiftIds.has(b.shiftId));

    return connected ? this.data.accounts[workerId]?.worker ?? null : null;
  }

  // ---- race-mode offers ----
  async interestedWorkers(shiftId: string): Promise<InterestedWorker[]> {
    await this.load();
    const shift = this.data.shifts.find((s) => s.id === shiftId);
    if (!shift || shift.businessId !== this.me().userId) return [];
    // Nobody can be offered work that is already over.
    if (hasShiftEnded(shift)) return [];
    const hydrated = this.hydrateShift(shift);
    const seen = new Set<string>();
    const cards: InterestedWorker[] = [];
    for (const swipe of this.data.swipes) {
      if (swipe.role !== 'worker' || swipe.direction === 'pass') continue;
      if (swipe.shiftId !== shiftId || seen.has(swipe.workerId)) continue;
      const worker = this.data.accounts[swipe.workerId]?.worker;
      if (!worker) continue;
      seen.add(swipe.workerId);
      cards.push({ worker, shift: hydrated, swipedAt: swipe.createdAt });
    }
    return cards.sort((a, b) => a.swipedAt.localeCompare(b.swipedAt));
  }

  async sendOffers(shiftId: string, workerIds: string[]): Promise<OfferBatch> {
    await this.load();
    const acc = this.me();
    const shift = this.data.shifts.find((s) => s.id === shiftId);
    if (!shift) throw new Error('Shift not found.');
    if (shift.businessId !== acc.userId) throw new Error('That is not your shift.');
    if (shift.status !== 'open') throw new Error('This shift is no longer open.');
    if (hasShiftEnded(shift)) throw new Error('This shift has already ended.');

    const unique = [...new Set(workerIds)];
    if (unique.length === 0) throw new Error('Pick at least one worker.');
    if (unique.length > MAX_OFFERS_PER_BATCH) {
      throw new Error(`You can offer a shift to at most ${MAX_OFFERS_PER_BATCH} workers at once.`);
    }

    const now = new Date().toISOString();
    const batch: OfferBatch = {
      id: uid('batch'),
      shiftId,
      businessId: acc.userId,
      createdAt: now,
      offers: unique.map((workerId) => ({
        id: uid('offer'),
        batchId: '',
        shiftId,
        workerId,
        status: 'sent' as const,
        createdAt: now,
      })),
    };
    for (const o of batch.offers) o.batchId = batch.id;

    this.data.offerBatches.unshift(batch);
    this.data.offers.unshift(...batch.offers);
    await this.persist();

    // Demo: every "worker" is this same device, so notify locally (AC-3).
    await presentOfferNotificationLocally(this.hydrateShift(shift));

    return { ...batch, offers: batch.offers.map((o) => this.hydrateOffer(o)) };
  }

  async listMyOffers(): Promise<Offer[]> {
    await this.load();
    const meId = this.me().userId;
    return this.data.offers
      .filter((o) => o.workerId === meId && o.status === 'sent')
      .map((o) => this.hydrateOffer(o))
      // A live offer for a shift that has ended is not actionable, so it is not
      // shown. The offer row is left alone — expiring it is BIG-50/54's job.
      .filter((o) => !o.shift || !hasShiftEnded(o.shift))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * Deliberately not `async`: the caller's identity is captured synchronously,
   * so two accepts fired back to back from different sessions each keep their
   * own worker. The queue then runs them one at a time, standing in for the
   * live backend's `select ... for update` on the shift row.
   */
  acceptOffer(offerId: string): Promise<AcceptOfferResult> {
    const meId = this.currentUserId;
    if (!meId) return Promise.reject(new Error('Not signed in'));
    const run = this.acceptQueue.then(
      () => this.acceptOfferLocked(offerId, meId),
      () => this.acceptOfferLocked(offerId, meId),
    );
    this.acceptQueue = run.catch(() => undefined);
    return run;
  }

  private async acceptOfferLocked(offerId: string, meId: string): Promise<AcceptOfferResult> {
    await this.load();
    const offer = this.data.offers.find((o) => o.id === offerId);
    if (!offer || offer.workerId !== meId) throw new Error('Offer not found.');
    const shift = this.data.shifts.find((s) => s.id === offer.shiftId);
    if (!shift) throw new Error('Shift not found.');

    const now = new Date().toISOString();

    // Someone already won this shift.
    if (this.data.bookings.some((b) => b.shiftId === offer.shiftId)) {
      for (const o of this.data.offers) {
        if (o.shiftId === offer.shiftId && o.status === 'sent') {
          o.status = 'filled';
          o.respondedAt = now;
        }
      }
      await this.persist();
      return { status: 'filled' };
    }

    // Preconditions, checked after the booking test above so a worker who lost
    // the race still gets `filled` rather than one of these.
    if (offer.status !== 'sent') throw new Error('This offer is no longer available.');
    if (shift.status !== 'open') throw new Error('This shift is no longer open.');
    // Booking work that is already over would put a booking behind a payout.
    if (hasShiftEnded(shift)) throw new Error('This shift has already ended.');

    // Flexi is the W-2 employer of record: an un-onboarded worker cannot be
    // booked. Checked after the `filled` branch on purpose — a worker who lost
    // the race is told the shift is gone rather than sent to fix their setup.
    if (this.me().worker?.payrollStatus !== PAYROLL_READY) {
      return { status: 'payroll_not_ready' };
    }

    if (this.hasOverlappingBooking(meId, shift)) return { status: 'overlap' };

    const booking: Booking = {
      id: uid('booking'),
      shiftId: offer.shiftId,
      workerId: meId,
      businessId: shift.businessId,
      offerId: offer.id,
      status: 'confirmed',
      createdAt: now,
    };
    this.data.bookings.unshift(booking);

    offer.status = 'accepted';
    offer.respondedAt = now;
    for (const o of this.data.offers) {
      if (o.shiftId === offer.shiftId && o.id !== offer.id && o.status === 'sent') {
        o.status = 'filled';
        o.respondedAt = now;
      }
    }

    // The shift is taken. `workerDeck` selects on 'open', so this is what stops
    // workers who were never offered it from swiping something already gone.
    // `filled`, not `closed`: the work is covered rather than called off, and
    // later policy has to be able to tell those apart.
    shift.status = 'filled';

    await this.persist();
    return { status: 'accepted', booking };
  }

  async declineOffer(offerId: string): Promise<void> {
    await this.load();
    const meId = this.me().userId;
    const offer = this.data.offers.find((o) => o.id === offerId);
    if (!offer || offer.workerId !== meId) throw new Error('Offer not found.');
    // Only a live offer can be turned down. Once it is accepted or filled the
    // race is already decided, and declining must not rewrite that.
    if (offer.status !== 'sent') throw new Error('This offer is no longer available.');

    offer.status = 'declined';
    offer.respondedAt = new Date().toISOString();
    await this.persist();
  }

  async listMyBookings(): Promise<Booking[]> {
    await this.load();
    const meId = this.me().userId;
    return this.data.bookings
      .filter((b) => b.workerId === meId && b.status === 'confirmed')
      .map((b) => {
        const shift = this.data.shifts.find((s) => s.id === b.shiftId);
        return { ...b, shift: shift ? this.hydrateShift(shift) : undefined };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async listMyCredentials(): Promise<Credential[]> {
    await this.load();
    const meId = this.me().userId;
    return this.data.credentials.filter((c) => c.workerId === meId);
  }

  async listTrainingCatalog(): Promise<TrainingModule[]> {
    await this.load();
    return this.data.modules.map((m) => ({ ...m }));
  }

  async getModuleContent(moduleId: string): Promise<ModuleContent | null> {
    await this.load();
    return this.data.moduleContent.find((c) => c.moduleId === moduleId) ?? null;
  }

  async completeModule(moduleId: string, minutes: number): Promise<Credential> {
    await this.load();
    const meId = this.me().userId;
    const module = this.data.modules.find((m) => m.id === moduleId);
    if (!module) throw new Error('That module no longer exists.');

    // The worker's calendar date, not UTC's — see `localDateISO`.
    const today = localDateISO();
    const clearsUntil = module.clearanceMonths
      ? (() => {
          const d = new Date();
          d.setMonth(d.getMonth() + module.clearanceMonths!);
          return localDateISO(d);
        })()
      : undefined;

    // Passing again renews the clearance rather than minting a second badge:
    // `earnedAt` is when they first learned this, and that date does not move.
    const existing = this.data.credentials.find(
      (c) => c.workerId === meId && c.name === module.name,
    );
    if (existing) {
      existing.clearsUntil = clearsUntil;
      existing.minutes += minutes;
      await this.persist();
      return { ...existing };
    }

    const credential: Credential = {
      id: `cred_${meId}_${moduleId}`,
      workerId: meId,
      name: module.name,
      kind: module.kind,
      issuerName: module.issuerName,
      earnedAt: today,
      clearsUntil,
      minutes,
    };
    this.data.credentials.push(credential);
    await this.persist();
    return { ...credential };
  }

  async listEmployerTraining(): Promise<EmployerTrainingModule[]> {
    await this.load();
    const company = this.me().business?.companyName;
    if (!company) return [];

    const workerOf = (workerId: string) =>
      Object.values(this.data.accounts).find((a) => a.userId === workerId)?.worker;

    return this.data.modules.filter((m) => m.issuerName === company).map((module) => ({
      module,
      completions: this.data.credentials
        // Matched by name, not by issuer: training taken elsewhere still
        // counts here, which is the whole point of a portable badge.
        .filter((c) => c.name === module.name)
        .map((c) => {
          const worker = workerOf(c.workerId);
          return {
            workerId: c.workerId,
            workerName: worker?.fullName ?? 'Unknown worker',
            avatarUrl: worker?.avatarUrl,
            earnedAt: c.earnedAt,
            clearsUntil: c.clearsUntil,
            minutes: c.minutes,
            viaIssuer: c.issuerName && c.issuerName !== company ? c.issuerName : undefined,
          };
        })
        .sort((a, b) => b.earnedAt.localeCompare(a.earnedAt)),
    }));
  }

  /**
   * Write a module from the back office.
   *
   * `sections` and `questions` on the catalogue entry are counted from the
   * content rather than typed in, so a listing can never claim more than the
   * module actually contains.
   */
  async adminCreateModule(input: NewModuleInput): Promise<TrainingModule> {
    await this.load();
    const id = `mod_${Date.now().toString(36)}`;
    const module: TrainingModule = {
      id,
      name: input.name.trim(),
      kind: input.kind,
      issuerName: input.issuerName?.trim() || undefined,
      summary: input.summary.trim(),
      minutes: input.minutes,
      sections: input.sections.length,
      questions: input.questions.length,
      unlocksRoles: input.unlocksRoles,
      employerCount: input.employerCount,
      clearanceMonths: input.clearanceMonths,
    };
    this.data.modules.push(module);
    if (input.sections.length || input.questions.length) {
      this.data.moduleContent.push({
        moduleId: id,
        passMark: input.passMark,
        sections: input.sections.map((sec, i) => ({ ...sec, id: `${id}_s${i}` })),
        questions: input.questions.map((q, i) => ({ ...q, id: `${id}_q${i}` })),
      });
    }
    await this.persist();
    return { ...module };
  }

  async adminActAs(userId: string, reason: string): Promise<Impersonation> {
    await this.load();
    const target = this.data.accounts[userId];
    if (!target) throw new Error('No such account.');
    if (!reason.trim()) throw new Error('Say why you need to open this account.');

    const entry: Impersonation = {
      id: `imp_${Date.now().toString(36)}`,
      userId,
      userLabel: target.worker?.fullName ?? target.business?.companyName ?? userId,
      role: target.role!,
      startedAt: new Date().toISOString(),
      reason: reason.trim(),
    };
    this.data.impersonations.unshift(entry);
    await this.persist();

    // Written before the switch, so a session that is never closed cleanly
    // still leaves a record that it was opened.
    await AsyncStorage.setItem(
      ACTING_KEY,
      JSON.stringify({ auditId: entry.id, previousUserId: this.currentUserId }),
    );
    await this.setSession(userId);
    return entry;
  }

  async adminStopActingAs(): Promise<void> {
    await this.load();
    const raw = await AsyncStorage.getItem(ACTING_KEY);
    if (!raw) return;
    const { auditId, previousUserId } = JSON.parse(raw) as {
      auditId: string;
      previousUserId: string | null;
    };
    const entry = this.data.impersonations.find((i) => i.id === auditId);
    if (entry) {
      entry.endedAt = new Date().toISOString();
      await this.persist();
    }
    await AsyncStorage.removeItem(ACTING_KEY);
    await this.setSession(previousUserId);
  }

  async getActingAs(): Promise<Impersonation | null> {
    await this.load();
    const raw = await AsyncStorage.getItem(ACTING_KEY);
    if (!raw) return null;
    const { auditId } = JSON.parse(raw) as { auditId: string };
    return this.data.impersonations.find((i) => i.id === auditId) ?? null;
  }

  async adminAccessLog(): Promise<Impersonation[]> {
    await this.load();
    return this.data.impersonations.map((i) => ({ ...i }));
  }

  async adminPayouts(): Promise<Payout[]> {
    await this.load();
    const shiftById = new Map(this.data.shifts.map((s) => [s.id, s]));
    const companyOf = (businessId: string) =>
      this.data.accounts[businessId]?.business?.companyName ?? 'Unknown employer';

    return this.data.bookings
      .map((b) => {
        const shift = shiftById.get(b.shiftId);
        if (!shift) return null;
        const worker = this.data.accounts[b.workerId]?.worker;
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

  async resetDemoData(): Promise<void> {
    await this.load();
    const keep = this.currentUserId;
    await AsyncStorage.multiRemove([DB_KEY, ACTING_KEY]);
    this.db = null;
    this.loaded = false;
    await this.load();
    // Stay signed in when the account is part of the seed — resetting as
    // Jordan should leave you as Jordan with fresh data, not on the welcome
    // screen. An account created during the demo no longer exists, so that
    // one is signed out.
    await this.setSession(keep && this.data.accounts[keep] ? keep : null);
  }

  async deleteAccount(): Promise<void> {
    await this.load();
    const me = this.me();
    // A close, like the live backend: the account's history stays, because
    // other people's records point at it and payroll needs it kept.
    me.deactivatedAt = me.deactivatedAt ?? new Date().toISOString();
    delete this.data.pushTokens[me.userId];
    await this.persist();
    await this.setSession(null);
  }

  async listCompletedBookings(): Promise<Booking[]> {
    await this.load();
    const meId = this.me().userId;
    return this.data.bookings
      .filter((b) => b.workerId === meId && b.status === 'completed')
      .map((b) => {
        const shift = this.data.shifts.find((s) => s.id === b.shiftId);
        return { ...b, shift: shift ? this.hydrateShift(shift) : undefined };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  /**
   * Cross-tenant, unlike everything else here. Safe in the demo backend
   * because the whole database is local fixture data — the live one refuses.
   */
  async adminSnapshot(): Promise<AdminSnapshot> {
    await this.load();
    const db = this.data;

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
  async adminRecord(kind: AdminRecordKind, id: string): Promise<AdminRecord | null> {
    await this.load();
    const db = this.data;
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

  async listTimesheets(): Promise<Booking[]> {
    await this.load();
    const meId = this.me().userId;
    return this.data.bookings
      .filter((b) => b.businessId === meId && b.status === 'confirmed')
      .map((b) => {
        const shift = this.data.shifts.find((s) => s.id === b.shiftId);
        return {
          ...b,
          shift: shift ? this.hydrateShift(shift) : undefined,
          worker: this.data.accounts[b.workerId]?.worker,
        };
      })
      // Only work that is actually finished can be approved.
      .filter((b) => b.shift && hasShiftEnded(b.shift))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async approveTimesheet(bookingId: string): Promise<void> {
    await this.load();
    const meId = this.me().userId;
    const booking = this.data.bookings.find((b) => b.id === bookingId);
    if (!booking) throw new Error('Timesheet not found.');
    if (booking.businessId !== meId) throw new Error('That is not your shift.');
    if (booking.status !== 'confirmed') throw new Error('This timesheet is already settled.');
    booking.status = 'completed';
    await this.persist();
  }



  async registerPushToken(token: string): Promise<void> {
    await this.load();
    const meId = this.me().userId;
    const tokens = this.data.pushTokens[meId] ?? [];
    if (!tokens.includes(token)) {
      this.data.pushTokens[meId] = [...tokens, token];
      await this.persist();
    }
  }

  // ---- payroll onboarding ----
  async startPayrollSetup(): Promise<{ status: PayrollStatus; onboardingUrl: string }> {
    await this.load();
    const acc = this.me();
    const worker = acc.worker;
    if (!worker) throw new Error('Finish your worker profile first.');

    const payroll = getPayroll();
    const employee = await payroll.createEmployee({
      workerId: acc.userId,
      fullName: worker.fullName,
      email: acc.email,
      workState: worker.city.split(',').pop()?.trim(),
    });
    const onboardingUrl = await payroll.getOnboardingUrl(employee.employeeId);

    worker.payrollEmployeeId = employee.employeeId;
    worker.payrollStatus = employee.status;
    await this.persist();
    return { status: worker.payrollStatus, onboardingUrl };
  }

  async refreshPayrollStatus(): Promise<PayrollStatus> {
    await this.load();
    const worker = this.me().worker;
    if (!worker) return 'not_started';
    if (!worker.payrollEmployeeId) return worker.payrollStatus ?? 'not_started';

    worker.payrollStatus = await getPayroll().getEmployeeStatus(worker.payrollEmployeeId);
    await this.persist();
    return worker.payrollStatus;
  }

  private hydrateOffer(o: Offer): Offer {
    const shift = this.data.shifts.find((s) => s.id === o.shiftId);
    return { ...o, shift: shift ? this.hydrateShift(shift) : undefined };
  }

  /** True when the worker already has a confirmed booking clashing with `shift`. */
  private hasOverlappingBooking(workerId: string, shift: Shift): boolean {
    const [start, end] = shiftSpan(shift);
    return this.data.bookings.some((b) => {
      if (b.workerId !== workerId || b.status !== 'confirmed') return false;
      const other = this.data.shifts.find((s) => s.id === b.shiftId);
      if (!other) return false;
      const [otherStart, otherEnd] = shiftSpan(other);
      return otherStart < end && otherEnd > start;
    });
  }

  // ---- matches + chat ----
  async listMatches(): Promise<Match[]> {
    await this.load();
    const meId = this.me().userId;
    return this.data.matches
      .filter((m) => m.workerId === meId || m.businessId === meId)
      .map((m) => this.hydrateMatch(m))
      .sort((a, b) => (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt));
  }

  async getMatch(matchId: string): Promise<Match | null> {
    await this.load();
    const m = this.data.matches.find((x) => x.id === matchId);
    return m ? this.hydrateMatch(m) : null;
  }

  async listMessages(matchId: string): Promise<Message[]> {
    await this.load();
    return this.data.messages
      .filter((m) => m.matchId === matchId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async sendMessage(matchId: string, body: string): Promise<Message> {
    const acc = this.me();
    const msg: Message = {
      id: uid('msg'),
      matchId,
      senderId: acc.userId,
      body: body.trim(),
      createdAt: new Date().toISOString(),
    };
    this.data.messages.push(msg);
    const match = this.data.matches.find((m) => m.id === matchId);
    if (match) {
      match.lastMessage = msg.body;
      match.lastMessageAt = msg.createdAt;
    }
    await this.persist();
    emit(matchId, msg);
    return msg;
  }

  subscribeMessages(matchId: string, onMessage: (m: Message) => void): () => void {
    let set = listeners.get(matchId);
    if (!set) {
      set = new Set();
      listeners.set(matchId, set);
    }
    set.add(onMessage);
    return () => {
      set?.delete(onMessage);
    };
  }

  async dismissOpenerDraft(matchId: string): Promise<void> {
    await this.load();
    const meId = this.me().userId;
    const thread = this.data.matches.find((m) => m.id === matchId);
    // Only the employer is ever offered the draft, so only they can discard it.
    if (!thread || thread.businessId !== meId) return;
    thread.openerDismissedAt = new Date().toISOString();
    await this.persist();
  }
}
