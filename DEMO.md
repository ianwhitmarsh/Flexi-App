# Flexi — demo run sheet

## Open it

In **Expo Go**, scan the QR or enter the URL:

```
exp://xdwi30o-anonymous-8100.exp.direct
```

The tunnel is served from this Mac. It must stay awake with the
`expo start --tunnel` process running. If the URL stops working, restart it:

```bash
npx expo start --tunnel --port 8100
```

The public host changes on restart. Read the new one from:

```bash
curl -s http://127.0.0.1:4040/api/tunnels | python3 -c "import sys,json;print(json.load(sys.stdin)['tunnels'][0]['public_url'])"
```

Browser fallback, no phone needed: `npm start`, then `http://localhost:8099`.

## Accounts

Everything runs on the in-memory demo backend — no Supabase, no network
dependency beyond loading worker photographs once.

| Role | Email | Password |
| --- | --- | --- |
| Worker (Jordan Avery) | `wk_jordan@demo.flexi` | `demo` |
| Employer (Lone Star Coffee) | `biz_coffee@demo.flexi` | `demo` |

Any seeded worker or business works: the email is always `<id>@demo.flexi`
with password `demo`.

## The run — about four minutes

**1. Open as the worker.** Discover shows real Austin shifts across cafés,
kitchens, warehouses, events and a hotel. Swipe right on one: the copy says
*Interest sent*, and nothing is booked. That is the point — swiping opens a
conversation, it never commits anyone.

**2. My Shifts.** The work Jordan is committed to — *Banquet Barista* at The
Ardent Hotel, with the time and the address. Upcoming only; finished work lives
in Earnings.

**3. Earnings tab.** *Paid today* with a figure on it, a seven-day total, and
the shifts behind it. This is "Work today. Paid today." made concrete.

**4. Sign out. Sign in as the employer.** My Shifts → *Weekend Barista* carries
a **Fastest fill** badge. Tap **Interested workers**.

**5. The queue.** Three baristas with photographs, headlines and profiles.
Select two or three and **Send offer** — one batch, everyone gets it at once.

**6. Sign back in as the worker.** The offer is at the top of Discover with the
shift details and pay. Accept it. It books, and the losing offers are retired
in the same transaction.

**7. Employer → Timesheets.** Mia Contreras, *Barista — Yesterday*, **$176.00**,
8 hrs at $22/hr, awaiting approval. Read the amber line out loud — it
auto-approves at 8pm so nobody waits on the employer to get paid. Tap
**Approve and pay**.

**8. Sign in as Mia** (`wk_mia@demo.flexi` / `demo`) **→ Earnings.** The $176 is
there. That is the loop closing across two people, and it is the strongest
moment in the demo.

## Resetting between runs

In the browser console:

```js
localStorage.clear(); location.reload()
```

Mia's timesheet goes back to unapproved, offers clear, and Jordan's history
returns.

## What to say when asked

**"Is the money real?"** No. Payroll and escrow are not wired up — the
Earnings screen is the flow, not the rail. Amounts are gross from the posted
rate and hours, and the app says so in a footnote rather than inventing a net
figure.

**"Why Texas?"** Launch states are TX, FL, GA, AZ, OK. California and New York
are deliberately excluded — predictive scheduling, daily overtime, LL144.

**"Who employs the worker?"** Flexi, as W-2 employer of record. That is why
nobody can accept an offer before payroll onboarding is complete: try it with a
freshly signed-up worker and the app blocks the booking.

## Known gaps, if pressed

- No push notifications yet — needs an EAS project id.
- The employer sees a phone app; there is no desktop dashboard.
- Live Supabase backend is unverified; this demo runs on the mock.
