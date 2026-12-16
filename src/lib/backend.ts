/**
 * Backend abstraction. The app talks to this interface only; the concrete
 * implementation is chosen at runtime by `getBackend()` based on whether
 * Supabase credentials are configured.
 */

import type { Payout } from './payouts';
import type {
  AcceptOfferResult,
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
  NewModuleInput,
  ModuleContent,
  Offer,
  OfferBatch,
  PayrollStatus,
  ResumeFile,
  Role,
  Session,
  Shift,
  SwipeDirection,
  SwipeResult,
  TrainingModule,
  WorkerProfile,
} from './types';

/** A graded quiz attempt. */
export interface ModuleResult {
  passed: boolean;
  correct: number;
  passMark: number;
}

/** Most workers an employer can put in one offer batch (AC-2). */
export const MAX_OFFERS_PER_BATCH = 10;

export interface Backend {
  /** True when backed by a real Supabase project (vs. the in-memory demo). */
  readonly isLive: boolean;

  // ---- auth ----
  getSession(): Promise<Session | null>;
  signUp(email: string, password: string): Promise<Session>;
  signIn(email: string, password: string): Promise<Session>;
  signOut(): Promise<void>;

  // ---- account / profile ----
  getAccount(): Promise<Account | null>;
  setRole(role: Role): Promise<void>;
  saveWorkerProfile(data: Omit<WorkerProfile, 'id'>): Promise<WorkerProfile>;
  saveBusinessProfile(data: Omit<Business, 'id'>): Promise<Business>;
  /**
   * Store a résumé and return the reference to keep on the profile. That
   * reference is a storage **path**, not a URL — résumés live in a private
   * bucket and are only ever reachable through a short-lived signed URL.
   */
  uploadResume(file: ResumeFile): Promise<{ url: string; name: string }>;
  /**
   * Turn a stored résumé reference into something openable, valid for a few
   * minutes. Returns null when the caller may not read it.
   *
   * Takes whatever is on the profile: a path, a legacy public URL from before
   * the bucket was made private, or a device-local URI in demo mode.
   */
  resolveResumeUrl(ref: string): Promise<string | null>;

  // ---- shifts ----
  /** Open shifts the current worker hasn't swiped yet (their deck). */
  workerDeck(): Promise<Shift[]>;
  /** Shifts owned by the current business. */
  myShifts(): Promise<Shift[]>;
  createShift(
    data: Omit<Shift, 'id' | 'businessId' | 'status' | 'createdAt' | 'business'>,
  ): Promise<Shift>;
  closeShift(shiftId: string): Promise<void>;

  // ---- swiping ----
  /**
   * Register a worker's interest in a shift. A like opens a conversation
   * thread and does nothing else — it never books and never implies the
   * employer agreed to anything.
   */
  swipeShift(shiftId: string, direction: SwipeDirection): Promise<SwipeResult>;
  /**
   * Everyone who is interested in any of my open shifts, newest first. The
   * employer's Interested queue; callers group it by shift.
   */
  listInterested(): Promise<InterestedWorker[]>;

  /**
   * One worker's full profile, for an employer deciding whether to offer them
   * a shift.
   *
   * Only returns a worker the caller has a live connection to: one who showed
   * interest in, was offered, or is booked on one of the caller's own shifts.
   * Everyone else — including other workers — gets `null`. This is a directory
   * of people, so it is deliberately not browsable.
   */
  getWorkerProfile(workerId: string): Promise<WorkerProfile | null>;

  // ---- race-mode offers ----
  /** Everyone who liked this shift, for the employer's Interested queue. */
  interestedWorkers(shiftId: string): Promise<InterestedWorker[]>;
  /**
   * Offer one shift to several workers at once. Creates one batch and one
   * `sent` offer per worker, then pushes each of them a notification.
   * Rejects more than `MAX_OFFERS_PER_BATCH` workers.
   */
  sendOffers(shiftId: string, workerIds: string[]): Promise<OfferBatch>;
  /** Live (`sent`) offers for the current worker, newest first. */
  listMyOffers(): Promise<Offer[]>;
  /** Take an offer. First accept for a shift wins; see `AcceptOfferResult`. */
  acceptOffer(offerId: string): Promise<AcceptOfferResult>;
  /**
   * Turn down an offer. Affects only the caller's own offer — siblings stay
   * live and the shift stays open, so somebody else can still take it.
   */
  declineOffer(offerId: string): Promise<void>;
  /** Confirmed bookings for the current worker, newest first. */
  listMyBookings(): Promise<Booking[]>;

  /**
   * Training credentials the current worker holds, in whatever order the
   * store returns them — `summarise` in `lib/credentials` decides how they
   * are ranked for display.
   *
   * Every credential is returned, lapsed ones included: the badge is a
   * permanent record even when the clearance behind it has expired. See
   * BIG-94.
   */
  listMyCredentials(): Promise<Credential[]>;

  /**
   * Every training module on offer, earned or not. The caller decides what to
   * do with the ones already held — the catalogue does not hide them, because
   * "you already have this" is useful information on a screen about what opens
   * up more work.
   */
  listTrainingCatalog(): Promise<TrainingModule[]>;

  /**
   * The body of one module, or `null` when it has not been written yet — a
   * published catalogue entry without content is a real state, not an error.
   */
  getModuleContent(moduleId: string): Promise<ModuleContent | null>;

  /**
   * Submit a quiz attempt. Graded by the backend — the database on the live
   * one — so a badge cannot exist without a pass. On a pass it mints the
   * permanent badge or renews the clearance on one already held.
   *
   * `minutes` is the worker's time in the module, which is paid; the backend
   * clamps it. The score comes back to the worker and is stored nowhere.
   */
  completeModule(moduleId: string, answers: number[], minutes: number): Promise<ModuleResult>;

  /**
   * The current employer's modules and who has passed each one.
   *
   * Portable by design: a worker who took the same training elsewhere is
   * listed, marked with where they earned it. See `TrainingCompletion`.
   */
  listEmployerTraining(): Promise<EmployerTrainingModule[]>;

  /**
   * Publish a module from the back office. Cross-tenant like the rest of the
   * admin surface — see `adminSnapshot` for why the live backend refuses.
   */
  adminCreateModule(input: NewModuleInput): Promise<TrainingModule>;

  /**
   * Open someone's account as Flexi support, so staff can see exactly what the
   * user sees. Records who was opened, when, and why, before switching.
   */
  adminActAs(userId: string, reason: string): Promise<Impersonation>;

  /** Close a support session and hand the app back to whoever was signed in. */
  adminStopActingAs(): Promise<void>;

  /** The open support session, if this device is inside one. */
  getActingAs(): Promise<Impersonation | null>;

  /** Every support session, newest first. Append-only. */
  adminAccessLog(): Promise<Impersonation[]>;

  /**
   * Every booking as money: what the employer is charged, what the worker
   * receives, and what is left once employer-side costs are met. Cross-tenant,
   * like the rest of the admin surface.
   */
  adminPayouts(): Promise<Payout[]>;

  /** Whether the signed-in account is Flexi staff. Gates the back office. */
  isStaff(): Promise<boolean>;

  /**
   * Set a worker's payroll status. Staff only, and only until the payroll
   * provider's webhook does it (BIG-41).
   */
  adminSetPayrollStatus(workerId: string, status: PayrollStatus): Promise<void>;

  /**
   * Delete the signed-in account, from inside the app (App Store Review
   * Guideline 5.1.1(v)).
   *
   * Closes the account immediately and signs out; it can no longer sign in.
   * It is a close rather than a row delete because Flexi, as W-2 employer of
   * record, must keep the record of hours worked — see the account deletion
   * section of db/schema.sql. Identity removal is completed by staff.
   */
  deleteAccount(): Promise<void>;

  /**
   * Shifts this worker has already worked, newest first. Separate from
   * `listMyBookings`, which is upcoming confirmed work — earnings are about
   * what is done and paid.
   */
  listCompletedBookings(): Promise<Booking[]>;

  /**
   * Timesheets waiting on this employer: bookings on their own shifts that have
   * ended and are still `confirmed`. Approving one is what releases the money,
   * so this is the employer's half of "paid today".
   */
  listTimesheets(): Promise<Booking[]>;
  /** Approve a worked shift, moving the booking to `completed`. */
  approveTimesheet(bookingId: string): Promise<void>;
  // ---- back office ----
  /**
   * A cross-tenant view of the whole marketplace, for the internal dashboard.
   *
   * Every other method on this interface is scoped to the caller. This one is
   * not, so it is the one place that must never be reachable by a worker or an
   * employer. The Supabase implementation refuses outright: reading every
   * profile would mean bypassing the row-level security that makes résumés and
   * worker records private, and that needs a real admin role and an audit
   * trail rather than a client-side call.
   */
  adminSnapshot(): Promise<AdminSnapshot>;
  /**
   * One entity and everything that happened to it, for the back office. Same
   * cross-tenant caveat as `adminSnapshot`. Null when the id is unknown.
   */
  adminRecord(kind: AdminRecordKind, id: string): Promise<AdminRecord | null>;

  /** Store an Expo push token for the signed-in user. */
  registerPushToken(token: string): Promise<void>;

  // ---- payroll onboarding ----
  /**
   * Open (or reuse) the worker's payroll record and return the provider's
   * hosted onboarding URL for W-4, I-9 and direct deposit. None of that data
   * passes through Flexi — the worker fills it in on the provider's own flow.
   */
  startPayrollSetup(): Promise<{ status: PayrollStatus; onboardingUrl: string }>;
  /**
   * Re-read payroll status from the provider and persist it on the profile.
   * Called after the worker returns from the hosted flow.
   */
  refreshPayrollStatus(): Promise<PayrollStatus>;

  // ---- matches + chat ----
  listMatches(): Promise<Match[]>;
  getMatch(matchId: string): Promise<Match | null>;
  listMessages(matchId: string): Promise<Message[]>;
  sendMessage(matchId: string, body: string): Promise<Message>;
  /** Subscribe to new messages on a match. Returns an unsubscribe fn. */
  subscribeMessages(matchId: string, onMessage: (m: Message) => void): () => void;
  /**
   * Record that the employer discarded the suggested opener for this thread,
   * so it is not offered again. The draft itself is derived from the
   * employer's voice profile and never stored — this is its only state.
   */
  dismissOpenerDraft(matchId: string): Promise<void>;
}
