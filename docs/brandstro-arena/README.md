# Brandstro Arena — technical notes (Phase 1)

Arena turns real CRM work into points, a weekly league and personal progress. It lives inside the existing CRM: no second app, no extra data entry.
Status: **LIVE since 3 Dec 2026.** arena.sql applied to the live database (backup first: RECOVERY folder, before_arena_*.json), app deployed to https://brandstro.pages.dev, Arena switched on with pilot start 3 Dec 2026 00:00 IST. Points before that day: none.

## Files

| File | What it is |
|---|---|
| `supabase/arena.sql` | All database parts: `arena_*` tables, rules, triggers, score, leaderboard, owner tools, lock-down. Additive. Safe to re-run. |
| `supabase/arena_rollback.sql` | Step 1 detaches Arena from the CRM (keeps data). Step 2 (commented) deletes it. |
| `app/src/arena.jsx`, `app/src/arena.css` | Arena screens: strip, missions, Arena tab, review queue, owner Control Center, "+XP" popup. |
| `app/src/App.jsx`, `team.jsx`, `api.js`, `logic.js`, `ui.jsx`, `main.jsx` | Small hooks into the existing app (tabs, strip, review queue on Assign, review status on My day, levels). |
| `uitest/arena_sql_test.mjs` | 71 database checks (scoring, fairness, XP, privacy, safety). `node uitest/arena_sql_test.mjs` |
| `uitest/arena_ui_test.mjs` | 45 browser checks + screenshots at 320–1440 px (needs the fake server with `ARENA_DEMO=1`). |
| `uitest/fake_supabase.mjs` | Now also loads `arena.sql`. `ARENA_DEMO=1` adds made-up people and past reports for the Arena screens. |

## How points are given

1. A person does normal work in the CRM (report, review, assignment, discovery, payment, stage move).
2. The existing database function saves it. An `AFTER` trigger on `work_reports`, `project_log`, `payments`, `discovery` or `projects` runs Arena processing **in the same save**.
3. Processing checks: Arena on, event time ≥ pilot start, person active, not the founder, not excluded, rule active, role allowed, daily cap.
4. One row goes into `arena_xp` with an **idempotency key** (`idem`, unique). Retries, edits, double clicks and page refreshes cannot earn twice. A later rule version cannot re-award an old action (the key has no version).
5. Any error is caught, written to `arena_errors`, and the CRM save continues. The owner's "Check now" (`arena_reconcile`) replays events since the pilot start and adds anything missed; it is safe to repeat.
6. Corrections are **reversal rows** (negative XP, linked by `reverses`), never edits or deletes. Moving a project back out of Delivered/Closed reverses those points automatically.

The browser never sends points, ranks, roles or approvals. Nothing before the pilot start earns anything (no back-fill of imported history).

### Event registry (Phase 1 rules, owner-editable)

| Key | Who | XP | Source | Once per |
|---|---|---:|---|---|
| `daily_reports` | designer, lead | 20 | `work_reports` | person + day, when every due project has a report of ≥ 10 letters |
| `submit_review` | designer, lead | 30 (max 3/day) | report with status "Sent for review" | person + project + stage |
| `review_accepted` | designer, lead | 25 | `arena_review` accept | designer + project + stage |
| `review_done` | head, lead | 15 (max 10/day) | `arena_review` | review |
| `assign_on_time` | head, lead | 20 | `ASSIGN` log, first designer only, within 24 h of discovery (or pilot start) | project |
| `discovery_done` / `brief_sent` / `handover` | crm | 25 / 20 / 25 | `discovery` status; `MEETING` log | project |
| `payment_entered` | crm | 20 (max 5/day) | `payments` advance/payment > 0 | payment |
| `delivered` / `closed` | crm | 30 / 20 | `STAGE` log | project (reversed if moved back) |

"Due" projects for a day = the person's projects (designer), discovery done, in Brief / Direction / Concepts / Revisions **at the start of that day** (from `arena_proj_hist`). Client stages, On hold, Done and Cancelled are never due.

Not built (switched off until the workflow exists): Sales rules (needs lead ownership), R&D tasks, interns, HR, blockers, assists, quality rubric beyond accept/send back.

## Weekly league score (designers and team leads)

```
score = round(1000 × Σ(weight × attainment) / Σ(weights that apply))     attainment capped to 0..1
```

| Part | Weight | Attainment |
|---|---:|---|
| CRM updates | 40 | average over eligible days of (due projects reported ÷ due projects) |
| Work on time | 35 | effort-weighted project-days not late ÷ project-days, Team stages only |
| Quality | 15 | accepted ÷ reviewed (decided this week) |
| Teamwork | 10 | not measured in Phase 1 → left out, not zero |

- Eligible day = office working day (default Mon–Sat), not a holiday, not the person's day off, at least one project due, on/after the pilot start. Today counts only once complete.
- Effort weights (agreed by service): Logo 1, Packaging/Label 2, Brand Identity Package 3, others 1.
- Fairness: a person with 2 projects who reports fully scores the same as one with 7 who reports fully (tested).
- Not counted against the designer: client-owned stages, On hold, days after the work was sent for review in that stage, and projects already late in the same stage when the pilot started.
- Provisional (private, not ranked) until `min_days` (default 3) eligible days in the week.
- Ranks: `rank()` → ties share a rank (1, 1, 3). Gap to move up = next higher score − own + 1; gap to tie shown too.
- A week becomes **final** 2 days after it ends: rows are stored in `arena_week_snap` and never recomputed.
- Week = Monday–Sunday, Asia/Kolkata.

Levels: lifetime XP, anchors Lv1 0 · Lv5 500 · Lv10 1,500 · Lv15 3,000 · Lv20 5,000 · Lv25 8,000 · Lv30 12,000, evenly spread between anchors (`logic.js LEVELS`). Above 12,000 XP the level stays 30 and XP keeps counting. Streak = complete working days in a row; non-eligible days are skipped, not broken.

## Who sees what (enforced in the database)

| Data | Others | Self | Owner |
|---|---|---|---|
| Board name, rank, league points (public players) | yes (`arena_board`) | yes | yes |
| XP, level, streak, missions, score breakdown, reviews | no | yes (`arena_me`) | yes (`arena_admin`) |
| Money, client finance, salaries | never through Arena | — | — |

- `arena_*` tables: RLS on, all privileges revoked from `anon` and `authenticated`. Reads only through `SECURITY DEFINER` functions.
- Internal functions are `SECURITY INVOKER` and have execute revoked; even if a later phase file re-grants them, they fail without table rights (tested).
- `arena_board` rows are exactly `{displayName, rank, leaguePoints}` (tested). Opted-out people are left out of the shared board and the ranking.
- `arena_me` takes no person parameter; it always uses the logged-in user.
- Reviews: only the project's team lead, the Creative Head or the owner; never your own work; sending back needs a reason, which is written to the project history.

## Functions the app calls

`arena_me()`, `arena_board(p_week)`, `arena_review_queue()`, `arena_review(p_id, p_accept, p_note)`, `arena_set_me(p_public, p_alias)`, `arena_appeal(p_week, p_message)`.
Owner: `arena_admin()`, `arena_settings_set(p jsonb)`, `arena_rule_set(p_key, p_xp, p_active)`, `arena_player_set(p_person, p_excluded)`, `arena_day_off_set(...)` (owner or HR), `arena_appeal_answer(...)`, `arena_xp_reverse(p_id, p_reason)`, `arena_reconcile()`. Every owner change is written to `arena_audit`.

## Celebrations and motion (added 3 Dec 2026, local only until deployed)

| Effect | When | Who sees it |
|---|---|---|
| "+N XP" pop-up (counts up) | a save earns points | the person |
| Mission tick (green tick draws, line crossed, slides away) | a mission is finished | the person |
| Level up (gold badge spins in, title change) | new level, also on the next login if it happened while away | the person |
| Rank-up badge "▲ #5→#4" + card | the person's rank improved since they last looked (stored on that device) | the person |
| "While you were away: +N XP" card | first load after XP was earned while not using the app | the person |
| Podium rise (2nd, 1st, 3rd; names and crown drop in) | leaderboard opens / week changes | everyone |
| **Team celebration card** | someone's work is accepted in review, files delivered, client brief confirmed, a new level title (Explorer, Creator…), top 3 / #1 this week, week winner | **everyone logged in to the CRM** (all roles), polled every 30 seconds |

Team celebrations: `arena_feed` table, written only by triggers/functions with safe text (board name + achievement; never points, client names or money). The app polls `arena_feed(p_after)`; a person never gets their own win as a team card; the first visit shows nothing old; only the last 24 hours. Rank/champion events are checked at most once a minute (`arena_feed_ranks`). Owner switch: Control Center → "Celebrate wins with the whole team" (`arena_settings.celebrations`). Each person can switch their own wins off: Arena → "Celebrate my wins with the team" (`arena_players.celebrate`); people hidden from the board are never announced. All motion is off for people who prefer reduced motion; no sound.

### Big celebrations (owner's decision, 3 Dec 2026)

The master prompt asked for restrained effects; the owner then asked for full-screen celebrations so wins feel exciting. Built in `app/src/fx-engine.js` (one canvas, no library, removed when idle) and `BigMoment` / `Banner` / `MomentQueue` in `arena.jsx`.

| Size | When | Effect |
|---|---|---|
| Small | any save with points | sparks around "+XP", gold coins fly into the level counter (it bumps) |
| Medium | all reports done today; your work accepted; rank up (not top 3) | confetti cannons from both corners, glow, big banner (2.9 s, tap to close) |
| Big | level up; into top 3; #1; last week's champion (Monday) | full screen: spotlight, turning rays, fireworks, confetti rain, light shake, shining badge, shimmering title (5–6 s, tap to close) |
| Team | others' wins | card + light confetti; new #1 / week champion = big full-screen moment for everyone (4.5 s) |

One celebration at a time (queue). Each person can switch big effects off on their device (Arena → My leaderboard settings, stored in the browser). Reduced-motion devices get no moving parts. No sound. Review page with every effect: `npm run dev` → `/arena-preview.html` (not part of the build).

## App behaviour

- Arena **off** (default): staff see exactly today's CRM. The owner sees an Arena tab with the Control Center only.
- Arena **on**: designers, team leads, Creative Head and Client Manager get an Arena tab and a compact strip on their first screen. Team leads also get **My day** (they design projects too and need to report). Sales and HR are unchanged.
- `arena_me` is a separate call from the CRM data load: if it fails, the CRM still loads.
- After a save, the app reloads; if total XP went up, a "+N XP" popup counts up (static with reduced motion, no sound).

## Going live (each step needs the owner's OK)

1. Back up (the nightly backup or `export_backup`), and keep the file.
2. In Supabase SQL editor run `supabase/arena.sql`. Arena stays **off**. Check: `select * from arena_settings;`
3. Deploy the app (preview link first), check it as owner and as one designer.
4. Owner: Arena tab → pilot start date (a Monday) → working days → switch on.
5. If anything goes wrong: switch off in the app (instant). Then, if needed, `arena_rollback.sql` step 1.

If any of `schema.sql`, `phase2..5.sql` is re-run later, re-run `arena.sql` afterwards.

## Known limitations (Phase 1)

- The nightly backup does not include `arena_*` tables yet (losing them loses points, not CRM data). Add them to `export_backup` at go-live if wanted.
- Teamwork, blockers, R&D, interns, Sales, HR rules are not active (their workflows do not exist yet).
- Quality is only accept / send back; there is no written rubric yet.
- Assignment SLA counts calendar hours, not office hours.
- The existing `q_test.py` was already failing before Arena (a stale tile name and the "logo item from lead text" check); not changed here.
