-- BRANDSTRO ARENA: rollback. Only with the owner's OK, and after a backup.
--
-- Step 0 (no SQL needed): switch Arena off in the app (Arena tab > Settings). The CRM goes back to exactly how it was;
--                         nothing is awarded and Arena screens disappear for the team. Data is kept.
--
-- Step 1 (safe, keeps all Arena data): stop Arena listening to CRM saves.
drop trigger if exists arena_report    on work_reports;
drop trigger if exists arena_log       on project_log;
drop trigger if exists arena_payment   on payments;
drop trigger if exists arena_discovery on discovery;
drop trigger if exists arena_project   on projects;
drop trigger if exists arena_xp_fx     on arena_xp;
drop trigger if exists arena_checkin   on daily_checkins;
drop trigger if exists arena_team_report on team_reports;
update arena_settings set enabled = false where id = 1;
-- To undo step 1: run supabase/arena.sql again (it is safe to re-run).

-- Step 2 (destructive, deletes Arena points and history for good). Left commented on purpose.
-- drop function if exists arena_board(date), arena_me(), arena_review_queue(), arena_review(bigint,boolean,text), arena_set_me(boolean,text,boolean),
--   arena_appeal(date,text), arena_admin(), arena_settings_set(jsonb), arena_rule_set(text,int,boolean), arena_player_set(uuid,boolean),
--   arena_day_off_set(date,uuid,text,boolean), arena_appeal_answer(bigint,text,text), arena_xp_reverse(bigint,text), arena_reconcile(),
--   arena_ranked(date), arena_cohort(date,date), arena_streak(uuid,date), arena_points(numeric,numeric,numeric,numeric), arena_score(uuid,date,date),
--   arena_t_project(), arena_t_discovery(), arena_t_payment(), arena_t_log(), arena_t_report(),
--   arena_process_discovery(discovery,uuid,timestamptz), arena_process_payment(payments), arena_process_log(project_log), arena_process_report(work_reports),
--   arena_day_status(uuid,date), arena_due(uuid,date), arena_is_workday(uuid,date), arena_reverse(text,text,uuid),
--   arena_award(uuid,text,text,text,text,timestamptz,uuid,text), arena_rule_xp(text), arena_due_day(text,text), arena_effort(text),
--   arena_live(timestamptz), arena_week_of(date), arena_day_start(date), arena_day_of(timestamptz), arena_today();
-- drop function if exists arena_feed(bigint), arena_feed_ranks(), arena_t_xp(), arena_celebrate(uuid,text,text,text), arena_can_celebrate(uuid), arena_display(uuid), arena_title(int), arena_level(numeric), arena_levels();
-- drop table if exists arena_feed, arena_rank_best, arena_state, arena_week_snap, arena_weeks, arena_appeals, arena_audit, arena_errors, arena_days_off, arena_proj_hist,
--   arena_reviews, arena_xp, arena_players, arena_rules, arena_settings;
