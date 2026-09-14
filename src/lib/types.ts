/** Domain model for Flexi. */

import type { PayrollStatus } from './payroll';

export type { PayrollStatus };

export type Role = 'worker' | 'business';
export type SwipeDirection = 'like' | 'pass' | 'super';

export interface Session {
  userId: string;
  email: string;
}

export interface WorkerProfile {
  id: string;
  fullName: string;
  /** Short tagline, e.g. "Barista · Line Cook". */
  headline: string;
  bio: string;
  city: string;
  skills: string[];
  yearsExperience: number;
  /** Desired hourly rate in dollars. */
  desiredRateCents?: number;
  /** Availability tags, e.g. ["Weekends", "Evenings"]. */
  availability: string[];
  avatarUrl?: string;
  resumeUrl?: string;
  resumeName?: string;
  /**
   * How far this worker is through W-2 payroll onboarding. Only `ready` may
   * accept an offer — Flexi is the employer of record, so booking someone who
   * is not legally onboarded is not a thing the app may do. Optional so rows
   * written before payroll existed read as `not_started`.
   */
  payrollStatus?: PayrollStatus;
  /** Provider-side employee id. Opaque; never parsed by the app. */
  payrollEmployeeId?: string;
}

/**
 * What a training credential is about. The app maps this to an icon and tint;
 * the data layer stays free of presentation.
 */
export type CredentialKind =
  | 'safety'
  | 'allergen'
  | 'alcohol'
  | 'foodHandler'
  | 'equipment'
  | 'service'
  | 'cash';

/**
 * A training credential a worker holds.
 *
 * Deliberately carries two dates, because two different facts were tangled
 * together in BIG-93's single 12-month completion:
 *
 * - `earnedAt` is permanent. The badge is a record of something the person
 *   actually did, and nothing takes it away — not lapsing, not leaving the
 *   employer.
 * - `clearsUntil` is the expiring half, and it is the only one that gates
 *   clock-in. TABC and Texas food handler cards carry statutory expiry dates,
 *   so a clearance that never lapsed would simply be wrong.
 *
 * Absent `clearsUntil` means the credential never lapses. See BIG-94.
 */
export interface Credential {
  id: string;
  workerId: string;
  /** Module name as the worker earned it, e.g. "Kitchen Safety Basics". */
  name: string;
  kind: CredentialKind;
  /** Employer whose module minted it. Absent for a state-issued card. */
  issuerName?: string;
  /** ISO date. Permanent — this is the badge. */
  earnedAt: string;
  /** ISO date the clearance lapses. Absent means it never does. */
  clearsUntil?: string;
  /** Paid minutes spent earning it. */
  minutes: number;
}

/**
 * A training module a worker can take.
 *
 * Distinct from `Credential`, which is the record of having taken one. This is
 * the offer: what it covers, how long it takes, and — the part that decides
 * whether anyone bothers — what work it opens up. See BIG-93 and BIG-94.
 */
export interface TrainingModule {
  id: string;
  name: string;
  kind: CredentialKind;
  /** Employer whose module this is. Absent for a state-issued card. */
  issuerName?: string;
  summary: string;
  /** Paid minutes it typically takes, start to pass. */
  minutes: number;
  sections: number;
  questions: number;
  /** Roles this opens up, in the worker's own words. */
  unlocksRoles: string[];
  /** How many employers in the worker's city ask for it. */
  employerCount: number;
  /**
   * How long the *clearance* lasts once earned. Absent means it never lapses.
   * The badge is permanent either way — see `Credential`.
   */
  clearanceMonths?: number;
}

/** One screen of a module: something to read, sometimes something to notice. */
export interface ModuleSection {
  id: string;
  title: string;
  body: string;
  /** The practical aside — what this looks like on the actual job. */
  note?: string;
}

/**
 * A quiz question.
 *
 * `explanation` is required rather than optional on purpose: a wrong answer
 * that only says "wrong" teaches nothing, and this quiz exists to make someone
 * competent, not to sort them.
 */
export interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

/**
 * What is actually inside a module.
 *
 * `passMark` is a mastery threshold, not a grade. Retakes are unlimited, the
 * score is never stored against the worker, and no employer ever sees it —
 * see BIG-93. Kept separate from `TrainingModule` so the catalogue can list a
 * module without loading its whole body.
 */
export interface ModuleContent {
  moduleId: string;
  sections: ModuleSection[];
  questions: QuizQuestion[];
  /** Correct answers needed to pass. */
  passMark: number;
}

/**
 * One worker's completion of one module, as an employer sees it.
 *
 * Note what is not here: no score, no number of attempts, no time-to-pass
 * ranking. An employer learns that someone passed and when their clearance
 * runs out, and nothing else — a quiz that fed into who gets work would be an
 * employment test. See BIG-93.
 */
export interface TrainingCompletion {
  workerId: string;
  workerName: string;
  avatarUrl?: string;
  earnedAt: string;
  clearsUntil?: string;
  minutes: number;
  /**
   * Set when the worker earned this at a *different* employer and is being
   * credited for it here. Whether that should count at all is BIG-94's open
   * question 3, so the app shows where it came from rather than hiding it.
   */
  viaIssuer?: string;
}

/** An employer's own module, with everyone who has passed it. */
export interface EmployerTrainingModule {
  module: TrainingModule;
  completions: TrainingCompletion[];
}

/**
 * A module as written in the back office.
 *
 * The section and question *counts* are absent on purpose — they are derived
 * from the content when the module is saved, so a catalogue listing can never
 * advertise more than the module actually holds.
 */
export interface NewModuleInput {
  name: string;
  kind: CredentialKind;
  /** The employer this belongs to. Absent for a state-issued card. */
  issuerName?: string;
  summary: string;
  minutes: number;
  clearanceMonths?: number;
  unlocksRoles: string[];
  employerCount: number;
  passMark: number;
  sections: Omit<ModuleSection, 'id'>[];
  questions: Omit<QuizQuestion, 'id'>[];
}

/**
 * A record that Flexi staff opened someone's account.
 *
 * Support needs to see what a user sees — every marketplace has this. What it
 * must never be is invisible: acting as a worker means touching timesheets and
 * payroll data, and Flexi is their W-2 employer of record, so "who changed this
 * and when" has to survive the session. Rows are append-only; ending a session
 * stamps `endedAt` rather than deleting anything.
 */
export interface Impersonation {
  id: string;
  /** Whose account was opened. */
  userId: string;
  userLabel: string;
  role: Role;
  startedAt: string;
  endedAt?: string;
  /** Why support opened it. Free text, and required by the UI. */
  reason: string;
}

export type AiTone = 'casual' | 'professional' | 'warm';

export interface AiFaq {
  question: string;
  answer: string;
}

/**
 * Structured context about how a business talks and what it expects, captured
 * once during onboarding. It is prompt material for the opener Flexi will send
 * on the employer's behalf — nothing here is sent to a model yet.
 */
export interface AiProfile {
  tone?: AiTone;
  dressCode?: string;
  arrivalInstructions?: string;
  parkingNotes?: string;
  whatMakesUsDifferent?: string;
  faqs?: AiFaq[];
}

export interface Business {
  id: string;
  companyName: string;
  /** e.g. "Restaurant", "Retail", "Warehouse". */
  category: string;
  city: string;
  about: string;
  contactName: string;
  logoUrl?: string;
  /** Always an object once saved — empty rather than absent when skipped. */
  aiProfile?: AiProfile;
}

/**
 * `filled` and `closed` both take a shift out of every deck; they differ in
 * why. `filled` means a worker accepted an offer and the work is covered;
 * `closed` means the employer called it off. Downstream policy — no-shows,
 * show-up rate, timesheet approval — has to tell those apart.
 */
export type ShiftStatus = 'open' | 'filled' | 'closed';

/**
 * How the employer wants the shift filled.
 *
 * `race` sends batch offers where the first worker to accept books the shift,
 * and is the only mode implemented. `standard` is reserved for one-at-a-time
 * exclusive offers (BIG-47) and is **not selectable** in the app: nothing
 * enforces `fill_mode`, so a shift marked `standard` behaves as `race`.
 * Existing `standard` rows are kept and behave that way; the value is not
 * removed so BIG-47 has somewhere to land.
 */
export type FillMode = 'standard' | 'race';

export interface Shift {
  id: string;
  businessId: string;
  title: string;
  role: string;
  payRateCents: number;
  payType: 'hour' | 'shift';
  /** ISO date string (yyyy-mm-dd). */
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  description: string;
  requirements: string[];
  status: ShiftStatus;
  fillMode: FillMode;
  /**
   * IANA zone the wall-clock times belong to, e.g. `America/Chicago`, captured
   * from the poster's device. Optional: shifts posted before it was recorded
   * have none, and are read in the viewer's zone as they always were.
   */
  timezone?: string;
  createdAt: string;
  /** Hydrated for deck/match views. */
  business?: Business;
}

/** A full account record: auth + role + the role-specific profile. */
export interface Account {
  session: Session;
  role: Role | null;
  worker?: WorkerProfile;
  business?: Business;
}

/** A worker who registered interest in one of my shifts. */
export interface InterestedWorker {
  shift: Shift;
  worker: WorkerProfile;
  swipedAt: string;
  /**
   * The conversation thread the worker's like opened, so the employer's
   * "Message" action has somewhere to go. Optional only to tolerate rows
   * created before threads opened on first like.
   */
  threadId?: string;
}

/**
 * A conversation thread between one worker and one business about one shift.
 *
 * Still called `Match` (and stored in the `matches` table) because renaming
 * would orphan every existing `messages.match_id`. It no longer means the two
 * sides agreed anything — a worker's like alone opens it. Nothing is agreed
 * until an offer is sent and accepted.
 */
export interface Match {
  id: string;
  shiftId: string;
  workerId: string;
  businessId: string;
  createdAt: string;
  lastMessage?: string;
  lastMessageAt?: string;
  /**
   * When the employer discarded the suggested opener. Set means "do not offer
   * it again"; the draft itself is derived, never stored, so this is the only
   * state it needs.
   */
  openerDismissedAt?: string;
  /** Hydrated for list/detail views. */
  shift?: Shift;
  worker?: WorkerProfile;
  business?: Business;
}

export interface Message {
  id: string;
  matchId: string;
  senderId: string;
  body: string;
  createdAt: string;
}

/**
 * Outcome of a worker swiping a shift. A like registers interest and opens a
 * conversation thread; it never books anything and never means both sides
 * agreed. `interested` is false for a pass.
 */
export interface SwipeResult {
  interested: boolean;
  thread?: Match;
}

// ---- race-mode offers ----

export type OfferStatus = 'sent' | 'accepted' | 'declined' | 'expired' | 'filled';

/** One shift offered to one worker as part of a batch. */
export interface Offer {
  id: string;
  batchId: string;
  shiftId: string;
  workerId: string;
  status: OfferStatus;
  createdAt: string;
  respondedAt?: string;
  /** Hydrated for the worker's offer cards. */
  shift?: Shift;
}

/** One "Send offer" action: the same shift sent to several workers at once. */
export interface OfferBatch {
  id: string;
  shiftId: string;
  businessId: string;
  createdAt: string;
  offers: Offer[];
}

/**
 * How a booking ended. `cancelled_by_employer` and `cancelled_by_worker` are
 * distinct because the cancellation policy and any refund turn on which it was.
 */
export type BookingStatus =
  | 'confirmed'
  | 'cancelled_by_employer'
  | 'cancelled_by_worker'
  | 'no_show'
  | 'completed';

export interface Booking {
  id: string;
  shiftId: string;
  workerId: string;
  businessId: string;
  offerId?: string;
  status: BookingStatus;
  createdAt: string;
  /** Hydrated for the worker's booked list. */
  shift?: Shift;
  /** Hydrated for the employer's timesheet list — who actually worked it. */
  worker?: WorkerProfile;
}

// ---- shift lifecycle, money, and rate configuration ----
//
// Every monetary field below is an integer count of cents, matching the money
// rule in db/schema.sql. `Shift.payRate` and `WorkerProfile.desiredRate` are
// the two pre-existing exceptions and remain plain numbers.

/** A market Flexi operates in. Drives the workers' comp component of cost. */
export interface Vertical {
  id: string;
  name: string;
  compClassCode: string;
  compRatePct: number;
}

/** A business's subscription tier. The multiplier sets the employer bill rate. */
export interface PricingTier {
  id: string;
  name: string;
  monthlyPriceCents: number;
  markupMultiplier: number;
}

export type TimesheetStatus = 'open' | 'submitted' | 'approved' | 'disputed';

/** Hours worked against one booking, and their approval state. */
export interface Timesheet {
  id: string;
  bookingId: string;
  clockInAt?: string;
  clockOutAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  status: TimesheetStatus;
  createdAt: string;
}

/** The money record for one booking: what was billed, escrowed and released. */
export interface ShiftPayment {
  id: string;
  bookingId: string;
  shiftId: string;
  billRateCents: number;
  wageRateCents: number;
  scheduledHours: number;
  escrowAmountCents: number;
  refundedAmountCents: number;
  capturedAt?: string;
  releasedAt?: string;
  stripePaymentIntentId?: string;
  createdAt: string;
}

/**
 * Outcome of accepting an offer.
 *  - `accepted`           — this worker won; `booking` is set.
 *  - `filled`             — another worker got there first.
 *  - `overlap`            — the worker already has a booking during this window.
 *  - `payroll_not_ready`  — the worker is not legally onboarded for W-2 pay yet.
 */
export type AcceptOfferStatus = 'accepted' | 'filled' | 'overlap' | 'payroll_not_ready';

export interface AcceptOfferResult {
  status: AcceptOfferStatus;
  booking?: Booking;
}

export interface ResumeFile {
  uri: string;
  name: string;
  mimeType?: string;
  size?: number;
}

// ---- back office ----

/**
 * Everything the internal dashboard renders, aggregated in one read.
 *
 * This is deliberately a single snapshot rather than a set of list endpoints:
 * it exists for an operator looking at the whole marketplace, and shaping it
 * this way keeps the read in one auditable place instead of scattering
 * cross-tenant queries through the backend.
 */
export interface AdminSnapshot {
  generatedAt: string;
  totals: {
    workers: number;
    businesses: number;
    shiftsPosted: number;
    shiftsOpen: number;
    shiftsFilled: number;
    shiftsClosed: number;
    offersSent: number;
    offersAccepted: number;
    bookings: number;
    threads: number;
    messages: number;
    interestSignals: number;
    payrollReady: number;
    /** Gross wages across completed work, in cents. */
    grossPaidCents: number;
    /** Completed work still awaiting employer approval, in cents. */
    pendingApprovalCents: number;
    /** Gross across every booking regardless of state. */
    bookedValueCents: number;
  };
  workers: {
    id: string;
    email: string;
    fullName: string;
    city: string;
    headline: string;
    bio: string;
    skills: string[];
    availability: string[];
    yearsExperience: number;
    desiredRateCents?: number;
    payrollStatus: PayrollStatus;
    hasResume: boolean;
    shiftsWorked: number;
    hoursWorked: number;
    grossEarnedCents: number;
    interestCount: number;
    offersReceived: number;
    avatarUrl?: string;
  }[];
  businesses: {
    id: string;
    email: string;
    companyName: string;
    category: string;
    city: string;
    contactName: string;
    about: string;
    hasVoiceProfile: boolean;
    shiftsPosted: number;
    shiftsOpen: number;
    shiftsFilled: number;
    interestReceived: number;
    offersSent: number;
    bookings: number;
    grossSpendCents: number;
  }[];
  shifts: {
    id: string;
    title: string;
    role: string;
    companyName: string;
    date: string;
    startTime: string;
    endTime: string;
    location: string;
    payRateCents: number;
    payType: string;
    status: ShiftStatus;
    fillMode: FillMode;
    timezone?: string;
    interested: number;
    offers: number;
    bookedWorker?: string;
  }[];
  offers: {
    id: string;
    batchId: string;
    shiftId: string;
    shiftTitle: string;
    companyName: string;
    workerName: string;
    status: OfferStatus;
    createdAt: string;
    respondedAt?: string;
  }[];
  bookings: {
    id: string;
    shiftId: string;
    workerName: string;
    companyName: string;
    shiftTitle: string;
    date: string;
    status: BookingStatus;
    hours: number;
    grossCents: number;
  }[];
  threads: {
    id: string;
    shiftId: string;
    workerName: string;
    companyName: string;
    shiftTitle: string;
    messages: number;
    lastMessage?: string;
    lastMessageAt?: string;
  }[];
}

/** One thing that happened, for a back-office activity trail. */
export interface AdminEvent {
  /** ISO timestamp. The trail is sorted on this, newest first. */
  at: string;
  kind:
    | 'shift_posted'
    | 'interest'
    | 'offer_sent'
    | 'offer_accepted'
    | 'offer_declined'
    | 'offer_filled'
    | 'booked'
    | 'completed'
    | 'message'
    | 'shift_closed';
  /** One line, already written for a human. */
  summary: string;
  detail?: string;
  amountCents?: number;
}

export type AdminRecordKind = 'worker' | 'business' | 'shift';

/**
 * One entity's full record: its fields, and everything that happened to it.
 *
 * Deliberately generic across the three kinds. A worker, an employer and a
 * shift differ in which facts they carry, not in how an operator reads them —
 * so they share one shape and one screen rather than three near-identical ones.
 */
export interface AdminRecord {
  kind: AdminRecordKind;
  id: string;
  title: string;
  subtitle: string;
  avatarUrl?: string;
  /** Labelled fields, rendered in order. */
  facts: { label: string; value: string }[];
  /** Headline numbers for this entity. */
  stats: { label: string; value: string }[];
  /** Longer prose — a bio, or a shift description. */
  notes?: string;
  timeline: AdminEvent[];
}
