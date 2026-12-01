# Flexi — Work today. Paid today.

Flexi is a same-day-pay marketplace for local shift work. Workers pick up real
shifts near them on their own schedule, and the money lands the same or next day.
Flexi is the W-2 employer of record, so a business gets staffed without taking
on payroll, workers' comp, or unemployment insurance itself.

Launch states are **TX, FL, GA, AZ, OK**. California and New York are excluded
on purpose (predictive scheduling, daily overtime, LL144), and the demo data is
set in Austin for that reason.

## What is built

**On both backends (demo and live Supabase):**

- Worker and employer onboarding, profiles, résumé upload.
- Discover: workers swipe on nearby shifts. A right-swipe sends interest and
  opens a conversation — it never books anyone.
- Employers see interested workers grouped by shift and message them.
- **Race-mode offers:** one shift offered to several workers at once; the first
  acceptance books it and the other offers are retired in the same transaction
  (`accept_offer()` in `db/schema.sql`).
- My Shifts, Timesheets (employer approves worked time), Earnings (worker, with
  month-over-month and year-over-year).
- W-2 payroll gating: nobody can be booked before payroll onboarding is done.

**Demo backend only** — the live backend refuses these rather than pretending:

- Training: a "get paid to train" catalogue, a module player with mastery
  quizzes, permanent badges with expiring clearances, and an employer roster of
  who is cleared (BIG-93, BIG-94).
- The `/admin` back office: every worker, employer, shift, offer, booking and
  conversation; module authoring; **Payouts** (charge, withholding, employer
  burden, margin — estimates); and Flexi staff access to a user's account, with
  an access log (BIG-96, BIG-97).

**Not built:** real money movement (escrow, Check payroll), time tracking with
clock-in, background checks. Nothing in this repo moves money.

---

## Run it

> Node 22.13+ or 24.3+.

```bash
npm install
npx expo start
```

- **Browser:** press `w`, or `npm run web`.
- **iOS Simulator:** press `i` (needs Xcode).
- **On a phone:** see [Building for iOS](#building-for-ios) below. Expo Go only
  works if your installed Expo Go supports SDK 58.

It starts in **demo mode**: everything is stored on the device and seeded with
Austin businesses, shifts and workers. Demo accounts are `<id>@demo.flexi` with
password `demo` — e.g. `wk_jordan@demo.flexi` (worker) and
`biz_coffee@demo.flexi` (employer). The full list and a demo script are in
[`DEMO.md`](DEMO.md).

Seeded dates are relative to today, but the demo keeps whatever you change. To
start fresh: **Profile → Reset demo data** (works on a phone too).

The back office is at `/admin` (web). It is behind a passcode — `flexi` by
default, `EXPO_PUBLIC_ADMIN_PASSCODE` to change it. **That passcode is checked in
the app, not on a server**: it keeps a stranger out of a demo link and nothing
more. Real access control is BIG-96.

---

## Building for iOS

The app is linked to the EAS project
[`@bigmammothmedias-organization/flexi`](https://expo.dev/accounts/bigmammothmedias-organization/projects/flexi).
Builds run on Expo's servers, so your Mac's Xcode version does not matter.

```bash
npx eas-cli build --platform ios --profile production --auto-submit
```

The first run asks you to sign in to your Apple Developer account and creates
the signing certificate, provisioning profile and App Store Connect record
itself. `--auto-submit` uploads the build to TestFlight when it finishes.

After that, JavaScript-only changes reach testers without a rebuild:

```bash
npx eas-cli update --channel production --message "what changed"
```

A change to native code — a new native module, an `app.json` change under
`ios` — needs a new build.

Before the **App Store** (TestFlight is fine as is): replace
`assets/images/icon.png` with the vector Flexi mark (BIG-67). The current icon
is re-rendered from the small lockup and shows slight edge waviness at 1024px.

The bundle ID is `com.bigmammothmedia.flexi`. It becomes permanent once the app
exists in App Store Connect — change it in `app.json` before the first build if
you want a different one.

---

## Going live with Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Run [`db/schema.sql`](db/schema.sql) in the SQL editor. It is rerunnable.
3. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_SUPABASE_URL` and
   `EXPO_PUBLIC_SUPABASE_ANON_KEY` (Settings → API).
4. Restart with `npx expo start -c`. The Profile footer reads "Connected to
   Supabase".

Supabase confirms emails by default. For quick testing, turn that off under
**Authentication → Providers → Email**.

Never give a server secret (a payroll key, a Supabase service-role key, a GHL
API key) an `EXPO_PUBLIC_` prefix. That prefix compiles the value into the app
anyone can download.

---

## Project structure

```
src/
  app/                    expo-router routes
    _layout.tsx           providers, auth gate, support banner, admin lock
    (auth)/               welcome, sign-in, sign-up
    onboarding/           role picker, worker and business setup
    (tabs)/               Discover/Interested, My Shifts, Timesheets,
                          Earnings, Messages, Profile
    match/[id].tsx        realtime chat
    shift/                post a shift; send offers to interested workers
    worker/[id].tsx       a worker's profile, as an employer sees it
    training/             catalogue and module player (worker)
    employer/training.tsx who is cleared, per module (employer)
    admin/                back office (web): sections, records, new module
    legal/                terms, privacy, worker agreement
  components/             UI primitives, SwipeDeck, AlertHost, Refresh
  features/               larger pieces: profile forms, CredentialWall, AdminGate
  lib/
    backend.ts            the interface the whole app talks to
    mockBackend.ts        demo backend (AsyncStorage)
    supabaseBackend.ts    live backend
    payouts.ts            what a shift costs and who gets the money
    credentials.ts        badge vs clearance
    earnings.ts, util.ts  money and calendar maths
db/schema.sql             Postgres schema, RLS, accept_offer()
```

The app only talks to the `Backend` interface, so demo and live are
interchangeable.

## Tests

```bash
npm test          # Jest, pinned to UTC on purpose — see jest.setup.js
npm run test:db   # runs db/schema.sql against real Postgres (PGlite)
npx tsc --noEmit
```

## Tech

Expo SDK 58 · React Native 0.88 · React 19.3 · expo-router (typed routes,
React Compiler) · Reanimated 4 + Gesture Handler 3 · Supabase · EAS Build and
EAS Update · TypeScript.
