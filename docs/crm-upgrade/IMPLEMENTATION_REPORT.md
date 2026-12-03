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
| 1 Shell and reporting | In progress |
| 2 CRM operations | Not started |
| 3 Creative workflow | Not started |
| 4 Risk and Arena | Not started |
| 5 Management and release | Not started |
