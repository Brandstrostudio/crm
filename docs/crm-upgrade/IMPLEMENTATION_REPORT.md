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
