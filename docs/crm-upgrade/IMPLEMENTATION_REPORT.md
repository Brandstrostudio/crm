# Brandstro CRM upgrade — implementation report

Brief: `BRANDSTRO_CRM_UPGRADE_MASTER_PROMPT.md` (3 Dec 2026). Branch: `feature/crm-upgrade` (from `main` 04a57d3). Nothing here is live until the founder approves.

## Phase 0 — baseline audit (3 Dec 2026)

**Stack (confirmed):** React 18 + Vite SPA on Cloudflare Pages (`brandstro.pages.dev`), one Pages Function (`/api/manychat-lead`); Supabase Postgres + Auth + RLS, all writes through `SECURITY DEFINER` RPCs; Arena tables/functions in `supabase/arena.sql` (live, switched on, pilot from 3 Dec). Tests: PGlite fake Supabase (`uitest/fake_supabase.mjs`), Node DB tests, Playwright (Node + Python). No scheduler, no push, no email sending today.

| Brief section | Already in the CRM | Missing / to change |
|---|---|---|
| 4 Shell, navigation | Top pill nav per role, bottom sheets, desktop split view | Left sidebar + mobile drawer, Arena first and default for every role, Back buttons, browser back/forward |
| 5 Daily updates | One work report per project per day (`work_reports`) | Two check-ins per day (pre-lunch, end of day) separate from project updates; Team Lead daily team report private from CRM |
| 6 CRM workspace | Discovery call with fixed questions (in code), Brief PDF, WhatsApp templates (8), stage moves, payments | Queues (Today/Overdue/Waiting/Payment/Delivery), communication checklist + logged drafts, editable versioned questionnaire, client committed deadline with history |
| 7 Delay alerts | Late/silent shown only as colours | Notification inbox, server-side scheduled checks, +1 day escalation, optional web push |
| 8 Sync / closure / payment flag | Single projects table; delivery blocked while balance pending | Closure reconciliation for task queues; binary payment flag for Creative Head |
| 9 Deletion | None | CRM request → Founder approve → soft delete/archive |
| 10 Head / Lead dashboards | Assign page, review queue (Arena), workload table | Proper team dashboards, completed-work counts, CRM change feed |
| 11 Routing / R&D / interns | Category routing: naming falls to "other" → Packaging lead | Naming/R&D/sketch as shared R&D workstream, CRM-only R&D assignment, intern/R&D tracks, multi-contributor work items |
| 12 Risk engine | None | Explainable rule-based risk scores per project |
| 13 Arena | XP ledger, weekly league (designers + team leads), reviews, levels, streaks, team pop-ups, big celebrations | Designers-only individual board, Logo vs Packaging team board, check-in based "updates" score, new point rules, contribution split pools, CRM/Head private metrics |
| 14 Founder PDF | Owner dashboard (Home) | Download Statistics PDF |

**Data notes:** roles allowed are owner, crm, sales, head, lead, designer, hr (no intern/R&D role; Jeni and Fatima are designers in team "R&D"; Vishwa, Sijin, Dinesh are designers). Naming services are categorised as "other" and default to Raashith. 274 projects, mostly imported.

**Conflict to confirm with the founder:** this brief asks for subtle, restrained animation; on 3 Dec the founder explicitly asked for (and approved live) full-screen confetti/fireworks celebrations. They are kept as they are, each person can switch them off; tell me if they should be toned down.

### Defaults used (all configurable; founder to confirm)

- Working days Mon–Sat (existing Arena setting). Pre-lunch check-in due **13:30 IST**, end-of-day due **19:00 IST**, Team Lead report due **19:00 IST**. Late = submitted after the due time the same day.
- Check-ins: designers (incl. R&D and interns). Team Leads submit the team report instead.
- Team score = average of eligible designers' weekly points per team (Logo, Packaging); R&D attributed later (Phase 4); at least 2 eligible designers or the team shows provisional.

## Phase status

| Phase | Status |
|---|---|
| 0 Baseline | Done (this page) |
| 1 Shell and reporting | **Done, tested locally (not live)** |
| 2 CRM operations | Not started |
| 3 Creative workflow | Not started |
| 4 Risk and Arena | Not started |
| 5 Management and release | Not started |

## Phase 1 — what was built (3 Dec 2026)

| Requirement | Status | Evidence |
|---|---|---|
| Left sidebar (desktop), icon-only mode, menu drawer (phone/tablet), Escape closes | Implemented, verified | `app/src/shell.jsx`, `shell.css`; browser test at 320–1440 px |
| Arena first and default page for every role; direct link to a page the role cannot open goes to Arena | Implemented, verified | `App.jsx` tabs; test "CRM direct link to Reports goes back to Arena" |
| Back button on every sheet and form; browser Back/Forward between pages, Back closes a sheet first; scroll kept per page | Implemented, verified | `ui.jsx` Sheet, `App.jsx` history handling; tests |
| Two daily check-ins (pre-lunch 13:30, end of day 19:00 IST, owner-editable), drafts, late flag, edits recorded, no-work report, own projects prefilled, separate from project updates | Implemented, verified | `upgrade1.sql` (`save_checkin`), `work.jsx`; 107 DB checks |
| Team Lead daily team report with CRM-derived counts; readable by the lead, Creative Head, Founder only (CRM refused at API, table and page) | Implemented, verified | `save_team_report`, `team_reports_list`; DB + browser tests |
| Reports page (Founder, Creative Head, Team Leads: own team + R&D) | Implemented, verified | `ReportsView` |
| Role home on Arena: designers (check-ins), leads (team report, team battle), CRM/Head/Sales (work tiles), Founder (compliance tiles, team battle, league, controls) | Implemented, verified | `ArenaView` |
| Arena: designers-only individual league; Logo vs Packaging team board (aggregate only, 2+ ranked designers); check-ins drive the "updates" score and streak; project update +5 (cap 6/day), check-in +10 each, team report +15 | Implemented, verified | `arena.sql`; DB tests |
| Reminders before/after the due time | **Not yet** (Phase 2: notification inbox + scheduler) | |

**Bugs found and fixed while testing:** a sheet closing and a new page opening at the same moment could land on the old page (history race); sheets were under the phone header; "Add project"/"Add closed deal" sheets were not closed by browser Back.

**Tests (local, fake Supabase on PGlite + Chrome):** database 107/107; new browser suite 69/69; logic 45/45; quote parser pass. Existing Python suites via `uitest/legacy_run_windows.mjs` (maps the old top menu to the sidebar and opens each role's old first page): p2 24/24, d 24/24, p5 17/18 (only "Discovery (2)" text — the count is now a badge), ui 43/44 (known wrong-password 400), q — same 3 failures as before the upgrade (stale tile name, "logo item" check, PDF page count needs Linux tools).

## Founder review round 1 (3 Dec 2026) — fixed and added

Owner decisions: monthly report amounts for **Creative Head only** (leads/designers see "Paid / Payment pending"); HR sees **salaries + office cash book**, not client payments.

| Request | Status | Where |
|---|---|---|
| "Today" tiles squashed on Arena (all dashboards) | Fixed: proper grid | `shell.css` (.wk-tiles) |
| Monthly report: who completed which projects, value, paid / pending | Added for Owner, CRM, Creative Head (amounts), Team Leads and designers (own scope, no amounts) | `monthly_report`, `monthly.jsx` |
| Client Manager can make and send quotations | Restored: Quotes tab + "Make quotation" on leads (the server already allowed it) | `App.jsx`, `sheets.jsx` |
| Client Manager reminders: agreement shared, agreement confirmed, kick-off call, discovery, work shared, feedback, balance requested, payment received, files delivered, review | Added: checklist on every project (tick / auto), follow-up list on Arena, WhatsApp with ready message; ticks go to the project history | `client_checklist`, `checklist_mark`, `logic.js CHECKLIST`, `crm.jsx` |
| Founder: download statistics PDF | Added on Overview and Arena (month picker), server numbers, IST time, definitions | `owner_stats`, `owner.jsx` |
| Founder master view: leads not called, no WhatsApp, quotes without reply 3+ days, new projects | Added as tiles on the Founder Arena | `OwnerLeadTiles` |
| Everyone: own photo and name; photo on the leaderboard | Added (photo shrunk to 128 px; sidebar/user button opens "My profile") | `set_my_profile`, `profile.jsx` |
| HR cum Admin: attendance in/out (late marked), leave (also excuses check-ins), office cash in/out with categories and removal reasons, salaries, monthly payroll from attendance with adjustment and "Mark paid" (goes to cash book), holidays, rules | Added | `upgrade2.sql` HR section, `hr.jsx` |

Tests: database 130/130, browser 87/87 (all roles: designer, both leads, Creative Head, Client Manager, Sales, HR, Founder), logic 51/51; legacy suites unchanged from the pre-upgrade baseline.

## Phase 2 / upgrade 3 (4 Dec 2026) — built and tested locally, NOT live
SQL: `supabase/upgrade3.sql` (run after `upgrade2.sql`). UI: `app/src/ops.jsx` plus small changes in App, sheets, arena, hr, owner, shell.

| Ask from the founder | What was built |
|---|---|
| Edit discovery questions | Client Manager / Founder: Discovery → **Edit questions**. Edit text and help, MUST / IF TIME, add, remove (kept hidden so old answers still read), reorder, publish with a note. Each publish is a version; a call keeps the version it started with. |
| Change the client deadline | Project → Client deadline **Set / Change**. A change needs a reason; history is kept; designer, Team Lead and Creative Head are alerted. |
| Delete → founder approval | Client Manager: **Ask to delete** (reason). Founder sees it on Arena with the impact (payments, reports, history) and approves or rejects. Approved = archived, hidden from everyone else, never erased; Founder can **Restore**. |
| Phone / desktop notifications | Bell in the menu with unread count and an inbox; tapping an alert opens the project. Alerts come from events (urgent, deadline, review accepted, meeting done, designer assigned, full payment, lead won, R&D, delete) and a scan every 15 minutes (late, client silent, payment due, no designer, reviews waiting, missing check-ins, founder morning digest). **Turn on phone / desktop alerts** shows a system pop-up while the CRM is open (also in a background tab). |
| R&D / intern routing | Staff track per person (Designer / Intern / R&D) on the Team page (Founder) and Arena (Creative Head). Client Manager gives R&D tasks (research, naming, sketch, moodboard) from the project; R&D person starts and sends for review with a link; Creative Head / project Team Lead accepts or sends back; points on acceptance. The database stops Team Leads from making an R&D person the main designer and from using the other team's intern. |
| Risk engine | Every project gets Low / Watch / High / Critical from visible rules (deadline 30, assignment 20, review/revision 20, client 15, payment 15; late > 2 days is at least High; urgent is at least High; missing data = Unknown). Each reason says who acts next. Shown on the project, as badges, an **At risk** tile on Projects, and a list on Arena for Founder, Client Manager, Creative Head and Team Leads. |
| Emergency allotment | **Mark urgent** (Client Manager / Founder) with a required note; alerts the designer, Team Lead, Creative Head and Founder at once; Urgent tile on Projects. |
| HR as the Founder's PA | HR & Admin → **Accounts** (any dates: client payments, other cash in, expenses, money left, still to collect, payments list) and **Remind the Founder** (goes to the Founder's alerts). Owner decision 4 Dec 2026: HR may see client payments. |
| Creative Head weekly training | Arena card: log the training (date, title, topic, who attended). 50 points for running it (once a week), 10 for each attendee. Founder sees n / 4 this month; the reward is given personally. |
| Founder PDF | **Download founder report** with From / To dates (quick: this month, last month, 3 months, this year): key numbers, "what to do next" suggestions worked out from the numbers, money (income, expenses by category, money left, to collect), projects, risk now, leads and conversion, team reporting, trainings, reviews, designers. |

Tests: DB 173 checks (`uitest/arena_sql_test.mjs`), browser 121 checks (`uitest/arena_ui_test.mjs`, needs a fresh `ARENA_DEMO=1` fake server each run), logic 58, legacy Python suites unchanged (same old known failures).

Honest limits:
- Phone / desktop alerts work while the CRM is open in a tab. Alerts when the app is fully closed need web push (a service worker + push keys) — a later step.
- The 15-minute scan uses Supabase `pg_cron`; if it is not enabled on the live project, the scan runs whenever someone opens the CRM (at most every 5 minutes).
- "Money left" only counts expenses entered in the cash book.

Go-live (needs the Founder's OK): backup → apply `upgrade1.sql`, `arena.sql`, `upgrade2.sql`, `upgrade3.sql` on live in one transaction → build and deploy → check `pg_cron` → set R&D / intern tracks.

### Monthly report v3 (4 Dec 2026, founder request)
- New **Onboarded** tab (default): every project whose Day 1 is in the month, with work status (In progress / Delivered / On hold / Cancelled) and payment status (Paid / Balance pending / No payment yet). Owner, Client Manager and Creative Head see value, advance, paid and pending. Others see status only.
- **KPIs & trend** tab: onboarded count and value vs last month, average project value, advance % at the start, % paid so far, balance pending, fully paid, no payment yet, delivered (and delivered with balance open), on time vs client deadline, average days to deliver, cancelled; money received in the month (from this month's projects vs older ones, refunds); by service; by lead source; all pending balances by age (0–30 / 31–60 / 61–90 / 90+ days, and already delivered); last 6 months (onboarded, delivered, value, pending now, money received); plain-sentence notes from the numbers.
- The founder report PDF has the same onboarded section and balance ageing, plus suggestions from them.
- SQL: `onboard_kpis` and `balance_ageing` (internal, not callable from the app) and `monthly_report` v3, appended to `upgrade3.sql`. Tests: DB 181, browser 124.

### Money visibility change (4 Dec 2026, founder decision)
- Founder only: money received, project values, value onboarded, average value, advance %, paid %, service/source values, income trend, founder report.
- Client Manager and Creative Head: only what is still to be collected. New **To collect** tab (their default in the monthly report): total still to collect, ready to collect now (final payment stage + delivered), pending over 60 days, clients fully paid this month (a count), and the client-by-client list (oldest/ready first, tap to open the project). Also a "Still to collect" tile on their Arena page. Pending columns stay in the other tabs; value/received columns are gone for them.
- Database enforces it: `monthly_report` returns `money` (Founder) and `collect` (Founder, Client Manager, Creative Head) and blanks the rest; new RPC `to_collect()` returns pending only. Tests: DB 187, browser 129.
- Note: the Client Manager still sees each client's total and paid on the project page, because he enters the payments.
