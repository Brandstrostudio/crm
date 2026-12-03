# Brandstro Arena — Plan (before building)

_3 December 2026. Based on the Arena master prompt, `BRANDSTRO_BRAIN.md` and a read of this repository._

**Status (3 Dec 2026): Phase 1 is built and tested locally on branch `feature/brandstro-arena`. Not on the live database or site yet.** Defaults used (owner can change them in the Control Center): Designers + Team Leads compete; Mon–Sat; team leads, Creative Head and owner accept reviews; real first names with opt-out/alias; effort Logo 1 / Packaging 2 / Brand Identity 3 / Other 1. See `README.md`.

## 1. What I checked (Phase 0, first pass)

| Item | Finding |
|---|---|
| Stack | React 18 + Vite SPA on Cloudflare Pages (`brandstro.pages.dev`); data, logins and rules in Supabase (Postgres + Auth + RLS). All writes go through `SECURITY DEFINER` RPCs. |
| Git | Branch `main`, one commit. **Uncommitted work exists** (ManyChat receiver `app/functions/`, new-lead refresh in `App.jsx`/`api.js`, `PLAN_CLOUDFLARE.md`). It must be committed before an Arena branch is made, so nothing is lost or mixed. |
| Test setup | `uitest/fake_supabase.mjs` runs the real SQL on PGlite locally + Playwright tests. Arena will be built and tested here, never on live data. |
| Planned Cloudflare move | `PLAN_CLOUDFLARE.md` moves the database to Cloudflare later. Arena will **not** do that move. Arena logic is kept in one SQL file (`supabase/arena.sql`) so it can be ported with the rest. |

### Events the CRM already records (the raw material for points)

| Source | What it tells us | Verified enough for points? |
|---|---|---|
| `work_reports` (project, person, day, status done / working / review, note; one per project per person per day) | Designer daily reporting | **Yes** — real, unique per day. 7 so far (6 today). |
| `project_log` ASSIGN (who assigned, when) | Team lead / Creative Head assignment | **Yes** |
| `project_log` STAGE, PAYMENT, MEETING, DISCOVERY, MESSAGE, NOTE, FEEDBACK, BRIEF | Client Manager work | **Yes** for the actor; single person → personal goals only |
| `discovery` status (draft → ended → sent → confirmed) | Discovery call and brief | **Yes** |
| `lead_events` call / whatsapp taps, outcome | Sales | Taps are **not** proof (prompt rule). Outcomes are. Only the founder does sales today → excluded from ranking. |
| Stage deadlines + stage owner (Team / Client / Off) | On time vs late, and client waiting | **Yes** — client-owned stages and hold are already separated. |

### What does not exist yet (so those rules stay switched off)

- **Quality approval**: no way for a lead to accept or send back a designer's "sent for review". → Phase 1 adds a small **Accept / Send back** step on review reports (it is also the start of the missing correction loop).
- Effort weights per task, blocker reporting, help/assist records → quality and teamwork categories are "not applicable" until they exist (excluded, not zero).
- Leave / holiday calendar → Phase 1 adds a minimal one (holidays + "person off on date", no reasons).
- Lead ownership (one sales person per lead), R&D tasks, intern role, HR module → Phase 5.

## 2. Phase 1 — Core Arena (first release candidate)

### Database (`supabase/arena.sql`, additive only — no existing table or rule changes)

| Table | Holds |
|---|---|
| `arena_settings` | on/off switch, pilot start time, working days (default Mon–Sat), time zone IST |
| `arena_rules` | versioned point rules: key, role, XP, daily cap, on/off, version, effective from |
| `arena_players` | per person: in Arena yes/no, public on leaderboard yes/no, alias |
| `arena_xp` | append-only XP ledger: person, rule, rule version, source table + id, **unique idempotency key**, pending/awarded/reversed, reversal link |
| `arena_week` | weekly score snapshot per person: 4 category scores, evidence coverage, total, provisional/final, rule version |
| `arena_days_off` | holidays and "person off" dates |
| `arena_appeals` | private correction requests + owner decision |
| `arena_audit` | owner changes to rules, scores, settings |

How points are given:
- **Database triggers** on `work_reports`, `project_log`, `discovery` run in the same save. They check the switch, the pilot start, the rule, the person's role and the idempotency key, then add one ledger row. Retries, edits, re-saves and page refreshes cannot earn twice (unique key).
- A trigger failure **never** blocks the CRM save (errors are caught and logged; a reconcile function fixes missed points later).
- **No points for anything before the pilot start.** Imported history earns nothing.
- The browser never sends points, ranks or roles; everything is worked out in the database.

### Phase 1 rules (only the ones we can verify today)

| Role | Rule | XP |
|---|---|---:|
| Designer | All due daily reports done for the day (once per day) | 20 |
| Designer | Concepts / work sent for review (once per project stage) | 30 |
| Designer | Review accepted by lead (new Accept step) | 25 |
| Team Lead / Creative Head | Project assigned within the agreed time after discovery | 20 |
| Team Lead / Creative Head | Designer submission reviewed (Accept / Send back) | 15 |
| Client Manager | Discovery completed / brief sent / brief confirmed | 25 / 20 / 25 |
| Client Manager | Payment entered, files delivered, project closed | 20 / 30 / 20 |

Client Manager and Creative Head are one person each → **personal progress only**, no fake competitor. The founder is excluded.

### Weekly league score (0–1000, resets every Monday)

`score = 1000 × Σ(weight × attainment) / Σ(applicable weights)`, each attainment 0–1.

| Category | Weight | Phase 1 source |
|---|---:|---|
| CRM updates | 40% | days a report was due and done ÷ days a report was due (only working days, only when the person had active Team-stage projects) |
| Work on time | 35% | assigned projects in Team-owned stages that are not late ÷ assigned projects in Team-owned stages (client-waiting and on-hold projects excluded) |
| Quality | 15% | accepted reviews ÷ reviewed submissions (excluded until there is enough data) |
| Teamwork | 10% | not applicable in Phase 1 (excluded) |

- Fewer than 3 eligible working days in the week → "provisional", shown only to the person, not ranked.
- Ties share a rank (1, 2, 2, 4). Gap to overtake = next score − own + 1.
- Cohort in Phase 1: Designers + Team Leads (about 14 people).

### Privacy (enforced in the database, not just hidden in the UI)

- `arena_leaderboard(week)` returns only `{displayName, rank, leaguePoints}` for public players.
- `arena_me()` returns the logged-in person's own XP, level, streak, breakdown, missions.
- Only the owner can read other people's breakdowns. No money, client names or project details ever go through Arena.

### Screens

- **Arena strip** on each person's normal first screen (My day / Assign / Home): weekly points, rank, gap to next, level bar, streak.
- **Today's missions**: built from real due work (report not posted on an assigned project, review waiting, project needs assigning). One tap opens the existing CRM action. No extra data entry.
- **Arena tab**: podium (1st centre, 2nd left, 3rd right, gold accents), full leaderboard, own score explained, XP history, level journey.
- After a save: small XP count-up toast (off with reduced motion, no sound by default). Pending XP shown separately until approved.
- **Owner Control Center** (inside Home): switch on/off, pilot start, rules editor (new version each change), per-person breakdown, appeals, days off, adoption numbers (report completion rate etc.).
- Settings for each person: show on leaderboard or not, alias.
- Look: existing Brandstro colours and fonts, restrained gold for the podium, works at 320 px to desktop.

### Tests (local fake database + Playwright)

- All current CRM tests still pass (regression).
- XP: one save = exact points once; retry/edit/double click = no extra; rejected = none; pending stays pending.
- Score: the 890 example, 0% and 100%, 7 projects vs 2 projects equal when equally complete, client waiting does not lower score, days off skipped.
- Privacy: leaderboard JSON has only the 3 allowed fields; a designer asking for another person's data is refused.
- Arena switched off → CRM works exactly as today.
- Screens at 320, 360, 390, 768, 1024, 1440 px with sanitized test data.

## 3. Later phases (each only after the one before is reviewed)

| Phase | Adds |
|---|---|
| 2 Engagement | Levels with titles (Rookie → Brandstro Legend), private badges, working-day streaks, personal best, weekly recap, one reminder for missing reports in working hours |
| 3 Competition | Logo vs Packaging team battle (team average, aggregate only), monthly seasons, Boss Battles set by the owner, Hall of Fame |
| 4 Rewards | B-Coins ledger and reward store — **switched off** until the owner approves budget and rules |
| 5 Roles | Sales lead ownership, R&D tasks, intern role, HR (attendance, leave, salary), full correction loop, Creative Head dashboard — then their Arena rules |

## 4. How it goes live (each step needs the owner's OK)

1. Commit the current uncommitted work on `main`; create branch `feature/brandstro-arena`.
2. Build Phase 1 and test locally; share screenshots and test results.
3. Owner approves → take a backup → run `arena.sql` on Supabase with Arena **switched off** (needs the Supabase SQL editor or the database password).
4. Preview deploy (separate preview link, live site unchanged) → owner checks.
5. Owner sets pilot start and switches Arena on for designers + team leads.
6. 30-day pilot: week 1 baseline and explain rules to staff, week 2 designers + leads, week 3 add Client Manager / Creative Head, week 4 review.

No rewards, salary effects or appraisals come from Arena.

## 5. Decisions needed from the owner

1. Pilot start date, and Phase 1 = Designers + Team Leads only?
2. Working days: Monday–Saturday, Sunday off? Office holidays list?
3. Who accepts designer reviews: team leads only, or Prabha too?
4. Leaderboard shows real first names, or aliases? (Everyone can opt out either way.)
5. Effort weights by service — e.g. Logo 1, Packaging 2, Brand Identity Package 3, Other 1?
6. OK to commit the current uncommitted work and make the Arena branch?
