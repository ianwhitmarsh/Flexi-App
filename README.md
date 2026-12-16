# Flexi — Work today. Paid today.

Flexi is a same-day-pay marketplace for local shift work. Workers pick up real
shifts near them on their own schedule, and the money lands the same or next day.
Flexi is the W-2 employer of record, so a business gets staffed without taking
on payroll, workers' comp, or unemployment insurance itself.

Launch states are **TX, FL, GA, AZ, OK**. California and New York are excluded
on purpose (predictive scheduling, daily overtime, LL144).

## What is built

The app runs on the live Supabase project `Flexi - App`
(`upalirfplsydovkxafip`). There is no demo mode: a build without the Supabase
settings refuses to start rather than running on fake data. The old demo
backend survives only as the in-memory fixture the Jest suites use.

- Worker and employer onboarding, profiles, résumé upload.
- Discover: workers swipe on nearby shifts. A right-swipe sends interest and
  opens a conversation — it never books anyone.
- Employers see interested workers and message them, then send **race-mode
  offers**: the first acceptance books the shift (`accept_offer()`).
- My Shifts, Timesheets (`approve_timesheet()`), Earnings.
- Training: a catalogue, a module player, quizzes graded in the database
  (`complete_module()`), permanent badges with expiring clearances, and the
  employer's roster of who is cleared.
- Offer push notifications, sent by the `send-offer-push` edge function.
- In-app account deletion (closes the account; keeps payroll records).
- The `/admin` back office for **Flexi staff**: every account, shift, offer,
  booking and conversation; module authoring; payouts; marking a worker
  payroll-ready; opening a user's account with a logged reason
  (`staff-act-as` edge function).

**Not built:** real money movement (Check payroll, Stripe billing, escrow),
geofenced clock-in, background checks. Until Check is connected, workers
cannot finish payroll setup in the app — staff mark them ready from their
back-office record after onboarding them by hand.

---

## Run it

> Node 22.13+ or 24.3+.

```bash
npm install
npx expo start
```

`.env` holds the Supabase URL and public key (copy `.env.example` if it is
missing). EAS builds take the same two values from `eas.json`.

## Flexi staff

Staff are rows in `public.staff`. Add one in the Supabase SQL editor once
they have signed up:

```sql
insert into public.staff (user_id, name)
select id, 'Their Name' from auth.users where email = 'them@example.com';
```

The back office is at `/admin` on the web build. Everything it shows is
enforced by row-level security (`is_staff()`), not by the screen.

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


The bundle ID is `com.bigmammothmedia.flexi`. It becomes permanent once the app
exists in App Store Connect — change it in `app.json` before the first build if
you want a different one.

---

## The database

`db/schema.sql` is the whole schema and is safe to rerun: paste it into the
Supabase SQL editor to bring a project up to date. `npm run test:db` runs it
against real Postgres, row-level security enforced. Edge functions live in
`supabase/functions/`.

Never give a server secret (payroll key, Supabase service-role key, GHL API
key) an `EXPO_PUBLIC_` prefix: that compiles it into the app.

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
    mockBackend.ts        in-memory test fixture (never used by the app)
    adminReports.ts       back-office reports, shared by both
    supabaseBackend.ts    live backend
    payouts.ts            what a shift costs and who gets the money
    credentials.ts        badge vs clearance
    earnings.ts, util.ts  money and calendar maths
db/schema.sql             Postgres schema, RLS, accept_offer()
```

The app only talks to the `Backend` interface; the tests run the same
interface against the in-memory fixture.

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
