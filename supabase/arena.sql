-- BRANDSTRO ARENA, Phase 1. Run after schema.sql and phase2..5 (and again after re-running any of them).
-- Additive only: new arena_* tables, new functions, and triggers that never block a CRM save.
-- Arena starts switched OFF. Nothing is awarded until the owner switches it on and sets a pilot start time.
-- Points come only from real CRM actions, worked out here in the database; the browser never sends points.
-- Other people only ever see display name, rank and league points (arena_board). Everything else is "own" or owner-only.

-- ---------------------------------------------------------------- settings
create table if not exists arena_settings (
  id               int primary key default 1 check (id = 1),
  enabled          boolean not null default false,
  pilot_start      timestamptz,                         -- nothing before this earns anything
  work_days        int[] not null default '{1,2,3,4,5,6}', -- ISO day of week, 1 = Monday ... 7 = Sunday
  min_days         int not null default 3,              -- eligible working days before someone is ranked
  assign_sla_hours int not null default 24,             -- discovery done -> designer assigned
  min_note         int not null default 10,             -- characters a daily report needs to count
  grace_days       int not null default 2,              -- a week is final this many days after it ends
  updated_at       timestamptz not null default now(),
  updated_by       uuid
);
insert into arena_settings(id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------- point rules (versioned; a change is a new version from now on)
create table if not exists arena_rules (
  key            text not null,
  version        int  not null,
  label          text not null,
  roles          text[] not null,
  xp             int  not null check (xp between 0 and 500),
  daily_cap      int  not null default 0,               -- 0 = no cap
  active         boolean not null default true,
  effective_from timestamptz not null default '2000-01-01',
  created_by     uuid,
  primary key (key, version)
);
insert into arena_rules(key, version, label, roles, xp, daily_cap) values
 ('daily_reports',   1, 'All due daily reports posted',            '{designer,lead}', 20, 0),
 ('submit_review',   1, 'Work sent for review',                     '{designer,lead}', 30, 3),
 ('review_accepted', 1, 'Your work was accepted in review',         '{designer,lead}', 25, 0),
 ('review_done',     1, 'Reviewed a designer''s submission',        '{head,lead}',     15, 10),
 ('assign_on_time',  1, 'Project assigned on time',                 '{head,lead}',     20, 0),
 ('discovery_done',  1, 'Discovery call completed',                 '{crm}',           25, 0),
 ('brief_sent',      1, 'Brief Confirmation sent to the client',    '{crm}',           20, 0),
 ('handover',        1, 'Confirmed brief handed to the creative team', '{crm}',        25, 0),
 ('payment_entered', 1, 'Payment entered',                          '{crm}',           20, 5),
 ('delivered',       1, 'Final files delivered',                    '{crm}',           30, 0),
 ('closed',          1, 'Project closed',                           '{crm}',           20, 0),
 ('checkin_am',      1, 'Pre-lunch check-in',                       '{designer}',      10, 0),
 ('checkin_pm',      1, 'End-of-day check-in',                      '{designer}',      10, 0),
 ('project_update',  1, 'Project progress update',                  '{designer,lead}',  5, 6),
 ('team_report',     1, 'Team daily report',                        '{lead}',          15, 0)
on conflict (key, version) do nothing;
-- upgrade 1: the two daily check-ins replace "report on every project every day"; project updates earn their own small XP
insert into arena_rules(key, version, label, roles, xp, daily_cap, active, effective_from)
select 'daily_reports', 2, label, roles, xp, daily_cap, false, now() from arena_rules where key = 'daily_reports' and version = 1
on conflict (key, version) do nothing;

-- ---------------------------------------------------------------- people in the Arena
create table if not exists arena_players (
  person     uuid primary key references profiles(id) on delete cascade,
  public     boolean not null default true,     -- shown on the shared leaderboard (the person decides)
  alias      text not null default '',          -- optional display name on the leaderboard
  excluded   boolean not null default false,    -- owner: test accounts etc. earn nothing
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- XP ledger (append-only; corrections are reversal rows)
create table if not exists arena_xp (
  id          bigserial primary key,
  person      uuid not null references profiles(id) on delete cascade,
  rule_key    text not null,
  rule_version int not null,
  xp          int not null,
  kind        text not null default 'award' check (kind in ('award','reversal')),
  source      text not null,
  source_id   text not null default '',
  project_id  uuid,
  idem        text not null unique,                -- one legitimate action earns once, ever
  at          timestamptz not null default now(),
  note        text not null default '',
  reverses    bigint references arena_xp(id),
  by_who      uuid
);
create index if not exists arena_xp_person_at on arena_xp(person, at);

-- ---------------------------------------------------------------- review step: lead / Creative Head accepts or sends back "Sent for review"
create table if not exists arena_reviews (
  id           bigserial primary key,
  report_id    bigint not null references work_reports(id) on delete cascade,
  project_id   uuid not null references projects(id) on delete cascade,
  designer     uuid not null references profiles(id),
  stage        text not null,
  day          date not null,
  note         text not null default '',
  submitted_at timestamptz not null default now(),
  status       text not null default 'waiting' check (status in ('waiting','accepted','returned')),
  reviewer     uuid references profiles(id),
  reviewed_at  timestamptz,
  review_note  text not null default ''
);
create unique index if not exists arena_reviews_one_waiting on arena_reviews(report_id) where status = 'waiting';
create index if not exists arena_reviews_project on arena_reviews(project_id, designer, stage);

-- ---------------------------------------------------------------- project history (who had which project in which stage, when)
create table if not exists arena_proj_hist (
  id          bigserial primary key,
  project_id  uuid not null references projects(id) on delete cascade,
  valid_from  timestamptz not null,
  designer_id uuid,
  lead_id     uuid,
  stage       text not null,
  stage_since date,
  start_date  date,
  service     text not null default '',
  meeting_at  timestamptz
);
create index if not exists arena_proj_hist_p on arena_proj_hist(project_id, valid_from);
insert into arena_proj_hist(project_id, valid_from, designer_id, lead_id, stage, stage_since, start_date, service, meeting_at)
select p.id, '-infinity'::timestamptz, p.designer_id, p.lead_id, p.stage, p.stage_since, p.start_date, p.service, p.meeting_at
from projects p where not exists (select 1 from arena_proj_hist h where h.project_id = p.id);

-- ---------------------------------------------------------------- holidays and days off (no reasons stored)
create table if not exists arena_days_off (
  id         bigserial primary key,
  day        date not null,
  person     uuid references profiles(id) on delete cascade,   -- null = office holiday for everyone
  note       text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists arena_days_off_u on arena_days_off(day, coalesce(person, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---------------------------------------------------------------- weekly snapshots, appeals, audit, errors
create table if not exists arena_weeks (
  week         date primary key,
  finalized_at timestamptz not null default now(),
  finalized_by uuid
);
create table if not exists arena_week_snap (
  week        date not null references arena_weeks(week) on delete cascade,
  person      uuid not null references profiles(id) on delete cascade,
  score       int,
  provisional boolean not null,
  public      boolean not null,
  display     text not null,
  rank        int,
  detail      jsonb not null,
  primary key (week, person)
);
create table if not exists arena_appeals (
  id          bigserial primary key,
  person      uuid not null references profiles(id) on delete cascade,
  week        date,
  message     text not null,
  status      text not null default 'open' check (status in ('open','fixed','no_change')),
  answer      text not null default '',
  created_at  timestamptz not null default now(),
  resolved_by uuid,
  resolved_at timestamptz
);
create table if not exists arena_audit (
  id     bigserial primary key,
  at     timestamptz not null default now(),
  who    uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);
create table if not exists arena_errors (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  source  text not null,
  message text not null
);

-- ---------------------------------------------------------------- team celebrations (owner switch + each person's own choice)
alter table arena_settings add column if not exists celebrations boolean not null default true;
alter table arena_players  add column if not exists celebrate    boolean not null default true;
create table if not exists arena_feed (
  id     bigserial primary key,
  at     timestamptz not null default now(),
  person uuid not null references profiles(id) on delete cascade,
  kind   text not null,                     -- level / review / delivered / handover / rank / champion
  text   text not null,                     -- written here from safe facts only: board name + achievement (no points, clients or money)
  idem   text not null unique
);
create index if not exists arena_feed_at on arena_feed(at);
create table if not exists arena_rank_best (week date not null, person uuid not null references profiles(id) on delete cascade, best int not null, primary key (week, person));
create table if not exists arena_state (key text primary key, value text not null);

-- ================================================================ internal helpers (security invoker: they only work inside the definer functions below)
create or replace function arena_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create or replace function arena_day_of(ts timestamptz) returns date language sql stable as $$ select (ts at time zone 'Asia/Kolkata')::date $$;
create or replace function arena_day_start(d date) returns timestamptz language sql stable as $$ select (d::timestamp at time zone 'Asia/Kolkata') $$;
create or replace function arena_week_of(d date) returns date language sql immutable as $$ select date_trunc('week', d::timestamp)::date $$;

create or replace function arena_live(ts timestamptz) returns boolean language sql stable as $$
  select coalesce((select enabled and pilot_start is not null and ts >= pilot_start from arena_settings where id = 1), false)
$$;

-- agreed effort per project, by service (Logo 1, Packaging / Label 2, Brand Identity Package 3, others 1)
create or replace function arena_effort(service text) returns numeric language sql immutable as $$
  select case
    when lower(coalesce(service,'')) ~ '(identity|branding|brand book|brand package|brand kit)' then 3
    when lower(coalesce(service,'')) ~ '(pack|label)' then 2
    else 1 end::numeric
$$;

-- the stage's due day for a project (same rule as the app: counted from the project start)
create or replace function arena_due_day(p_stage text, p_service text) returns int language sql stable as $$
  select case category_of(p_service) when 'logo' then s.logo_due when 'package' then s.package_due else s.other_due end
  from stages s where s.key = p_stage
$$;

-- lifetime levels, same table as the app (logic.js LEVELS): anchors 1:0 5:500 10:1500 15:3000 20:5000 25:8000 30:12000, rounded to 10
create or replace function arena_levels() returns int[] language sql immutable as $$
  select array_agg(x order by l) from (
    select g.l, case when g.l = a.l0 then a.x0 else (round((a.x0 + (a.x1 - a.x0) * (g.l - a.l0)::numeric / (a.l1 - a.l0)) / 10) * 10)::int end x
    from (values (1,0,5,500),(5,500,10,1500),(10,1500,15,3000),(15,3000,20,5000),(20,5000,25,8000),(25,8000,30,12000)) a(l0,x0,l1,x1)
    cross join lateral generate_series(a.l0, a.l1 - 1) g(l)
    union all select 30, 12000) z
$$;
create or replace function arena_level(p_xp numeric) returns int language sql immutable as $$
  select count(*)::int from unnest(arena_levels()) t where t <= greatest(coalesce(p_xp, 0), 0)
$$;
create or replace function arena_title(p_level int) returns text language sql immutable as $$
  select case when p_level >= 30 then 'Brandstro Legend' when p_level >= 25 then 'Champion' when p_level >= 20 then 'Master'
              when p_level >= 15 then 'Creative Pro' when p_level >= 10 then 'Creator' when p_level >= 5 then 'Explorer' else 'Rookie' end
$$;
create or replace function arena_display(p_person uuid) returns text language sql stable as $$
  select coalesce(nullif(trim(pl.alias), ''), split_part(pr.name, ' ', 1)) from profiles pr left join arena_players pl on pl.person = pr.id where pr.id = p_person
$$;
-- may this person's win be shown to the team? owner switch on, person on the board, person did not switch celebrations off
create or replace function arena_can_celebrate(p_person uuid) returns boolean language sql stable as $$
  select coalesce((select celebrations from arena_settings where id = 1), false)
     and exists (select 1 from profiles pr left join arena_players pl on pl.person = pr.id
                 where pr.id = p_person and pr.active and pr.role <> 'owner'
                   and coalesce(pl.public, true) and coalesce(pl.celebrate, true) and not coalesce(pl.excluded, false))
$$;
create or replace function arena_celebrate(p_person uuid, p_kind text, p_text text, p_idem text) returns void language plpgsql as $$
begin
  if arena_can_celebrate(p_person) then
    insert into arena_feed(person, kind, text, idem) values (p_person, p_kind, left(p_text, 140), p_idem) on conflict (idem) do nothing;
  end if;
end $$;

create or replace function arena_rule_xp(p_key text) returns int language sql stable as $$
  select case when active then xp else 0 end from arena_rules where key = p_key order by version desc limit 1
$$;

create or replace function arena_award(p_person uuid, p_rule text, p_source text, p_source_id text, p_idem text,
                                       p_at timestamptz, p_project uuid default null, p_note text default '')
returns boolean language plpgsql as $$
declare r arena_rules; pr profiles; n int; ok boolean := false;
begin
  if p_person is null or not arena_live(p_at) then return false; end if;
  select * into pr from profiles where id = p_person;
  if pr.id is null or not pr.active or pr.role = 'owner' then return false; end if;
  if exists (select 1 from arena_players where person = p_person and excluded) then return false; end if;
  select * into r from arena_rules where key = p_rule and effective_from <= p_at order by version desc limit 1;
  if r.key is null or not r.active or not (pr.role = any(r.roles)) then return false; end if;
  if r.daily_cap > 0 then
    select count(*) into n from arena_xp
     where person = p_person and rule_key = p_rule and kind = 'award' and arena_day_of(at) = arena_day_of(p_at);
    if n >= r.daily_cap then return false; end if;
  end if;
  insert into arena_xp(person, rule_key, rule_version, xp, source, source_id, project_id, idem, at, note)
  values (p_person, p_rule, r.version, r.xp, p_source, coalesce(p_source_id,''), p_project, p_idem, p_at, coalesce(p_note,''))
  on conflict (idem) do nothing;
  get diagnostics n = row_count; ok := n > 0;
  return ok;
end $$;

create or replace function arena_reverse(p_idem text, p_reason text, p_by uuid default null) returns void language plpgsql as $$
declare x arena_xp;
begin
  select * into x from arena_xp where idem = p_idem and kind = 'award';
  if x.id is null then return; end if;
  insert into arena_xp(person, rule_key, rule_version, xp, kind, source, source_id, project_id, idem, note, reverses, by_who)
  values (x.person, x.rule_key, x.rule_version, -x.xp, 'reversal', x.source, x.source_id, x.project_id, 'rev:' || x.id, coalesce(p_reason,''), x.id, p_by)
  on conflict (idem) do nothing;
end $$;

-- a working day for this person: an office work day, not a holiday, not their day off
create or replace function arena_is_workday(p_person uuid, p_day date) returns boolean language sql stable as $$
  select extract(isodow from p_day)::int = any(array(select unnest(work_days) from arena_settings where id = 1))
     and not exists (select 1 from arena_days_off o where o.day = p_day and (o.person is null or o.person = p_person))
$$;

-- projects a person had to report on that day: their project, discovery done, in a working stage, at the start of the day
create or replace function arena_due(p_person uuid, p_day date)
returns table (project_id uuid, service text, stage text, start_date date, stage_since date)
language sql stable as $$
  select h.project_id, h.service, h.stage, h.start_date, h.stage_since from (
    select distinct on (x.project_id) x.* from arena_proj_hist x
     where x.valid_from < arena_day_start(p_day)
     order by x.project_id, x.valid_from desc, x.id desc) h
  where h.designer_id = p_person and h.meeting_at is not null and h.stage in ('brief','direction','concepts','revisions')
$$;

create or replace function arena_day_status(p_person uuid, p_day date, out due int, out done int) language sql stable as $$
  select count(*)::int,
         count(*) filter (where exists (select 1 from work_reports w where w.project_id = d.project_id and w.who = p_person and w.day = p_day
                                         and length(trim(w.note)) >= (select min_note from arena_settings where id = 1)))::int
  from arena_due(p_person, p_day) d
$$;

-- ---------------------------------------------------------------- event processing (shared by triggers and the owner's "reconcile")
create or replace function arena_process_report(r work_reports) returns void language plpgsql as $$
declare st text; d int; dn int;
begin
  if not arena_live(r.updated_at) then return; end if;
  if r.status = 'review' then
    select stage into st from projects where id = r.project_id;
    if not exists (select 1 from arena_reviews v where v.report_id = r.id and (v.status in ('waiting','accepted') or v.reviewed_at >= r.updated_at)) then
      insert into arena_reviews(report_id, project_id, designer, stage, day, note, submitted_at)
      values (r.id, r.project_id, r.who, st, r.day, r.note, r.updated_at)
      on conflict (report_id) where status = 'waiting' do nothing;
    end if;
    perform arena_award(r.who, 'submit_review', 'work_reports', r.id::text, 'submit:' || r.who || ':' || r.project_id || ':' || st, r.updated_at, r.project_id);
  end if;
  if length(trim(r.note)) >= (select min_note from arena_settings where id = 1) then
    perform arena_award(r.who, 'project_update', 'work_reports', r.id::text, 'pupd:' || r.who || ':' || r.project_id || ':' || r.day, r.updated_at, r.project_id);
  end if;
  if arena_is_workday(r.who, r.day) then
    select x.due, x.done into d, dn from arena_day_status(r.who, r.day) x;
    if d > 0 and dn >= d then
      perform arena_award(r.who, 'daily_reports', 'work_reports', r.day::text, 'daily:' || r.who || ':' || r.day, r.updated_at, null, d || ' project(s) reported');
    end if;
  end if;
end $$;

create or replace function arena_process_log(l project_log) returns void language plpgsql as $$
declare pr projects; s arena_settings; t0 timestamptz;
begin
  if not arena_live(l.at) then return; end if;
  if l.type = 'STAGE' then
    if l.stage = 'delivered' then perform arena_award(l.who, 'delivered', 'project_log', l.id::text, 'delivered:' || l.project_id, l.at, l.project_id);
    elsif l.stage = 'closed' then perform arena_award(l.who, 'closed', 'project_log', l.id::text, 'closed:' || l.project_id, l.at, l.project_id);
    end if;
    -- moved back out of delivered / closed: undo those points (no reward for closing too early)
    if l.stage not in ('delivered','closed') then
      perform arena_reverse('delivered:' || l.project_id, 'Project moved back to ' || l.stage);
      perform arena_reverse('closed:' || l.project_id, 'Project moved back to ' || l.stage);
    elsif l.stage = 'delivered' then
      perform arena_reverse('closed:' || l.project_id, 'Project moved back to delivered');
    end if;
  elsif l.type = 'MEETING' then
    perform arena_award(l.who, 'handover', 'project_log', l.id::text, 'handover:' || l.project_id, l.at, l.project_id);
  elsif l.type = 'ASSIGN' and l.note like 'Assigned to %' then
    select * into pr from projects where id = l.project_id;
    select * into s from arena_settings where id = 1;
    if pr.meeting_at is not null and not exists (select 1 from (select h.designer_id from arena_proj_hist h where h.project_id = l.project_id and h.valid_from < l.at
                                                   order by h.valid_from desc, h.id desc limit 1) prev where prev.designer_id is not null) then
      t0 := greatest(pr.meeting_at, s.pilot_start);
      if l.at - t0 <= make_interval(hours => s.assign_sla_hours) then
        perform arena_award(l.who, 'assign_on_time', 'project_log', l.id::text, 'assign:' || l.project_id, l.at, l.project_id);
      end if;
    end if;
  end if;
end $$;

create or replace function arena_process_payment(p payments) returns void language plpgsql as $$
begin
  if p.amount > 0 and p.kind in ('advance','payment') then
    perform arena_award(p.who, 'payment_entered', 'payments', p.id::text, 'pay:' || p.id, p.at, p.project_id);
  end if;
end $$;

create or replace function arena_process_discovery(d discovery, p_who uuid, p_at timestamptz) returns void language plpgsql as $$
begin
  if d.status in ('ended','sent','confirmed') and d.ended_at is not null then
    perform arena_award(p_who, 'discovery_done', 'discovery', d.project_id::text, 'discovery:' || d.project_id, coalesce(d.ended_at, p_at), d.project_id);
  end if;
  if d.status in ('sent','confirmed') and d.sent_at is not null then
    perform arena_award(p_who, 'brief_sent', 'discovery', d.project_id::text, 'brief:' || d.project_id, coalesce(d.sent_at, p_at), d.project_id);
  end if;
  if d.status = 'confirmed' then
    perform arena_award(p_who, 'handover', 'discovery', d.project_id::text, 'handover:' || d.project_id, coalesce(d.confirmed_at, p_at), d.project_id);
  end if;
end $$;

-- ---------------------------------------------------------------- triggers: a failure is written to arena_errors and the CRM save goes on
create or replace function arena_t_report() returns trigger language plpgsql as $$
begin
  begin perform arena_process_report(new);
  exception when others then insert into arena_errors(source, message) values ('work_reports', sqlerrm); end;
  return new;
end $$;
create or replace function arena_t_log() returns trigger language plpgsql as $$
begin
  begin perform arena_process_log(new);
  exception when others then insert into arena_errors(source, message) values ('project_log', sqlerrm); end;
  return new;
end $$;
create or replace function arena_t_payment() returns trigger language plpgsql as $$
begin
  begin perform arena_process_payment(new);
  exception when others then insert into arena_errors(source, message) values ('payments', sqlerrm); end;
  return new;
end $$;
create or replace function arena_t_discovery() returns trigger language plpgsql as $$
begin
  begin
    if tg_op = 'INSERT' or new.status is distinct from old.status then perform arena_process_discovery(new, coalesce(new.updated_by, auth.uid()), now()); end if;
  exception when others then insert into arena_errors(source, message) values ('discovery', sqlerrm); end;
  return new;
end $$;
create or replace function arena_t_project() returns trigger language plpgsql as $$
begin
  begin
    if tg_op = 'INSERT' or row(new.designer_id, new.lead_id, new.stage, new.stage_since, new.start_date, new.service, new.meeting_at)
                           is distinct from row(old.designer_id, old.lead_id, old.stage, old.stage_since, old.start_date, old.service, old.meeting_at) then
      insert into arena_proj_hist(project_id, valid_from, designer_id, lead_id, stage, stage_since, start_date, service, meeting_at)
      values (new.id, now(), new.designer_id, new.lead_id, new.stage, new.stage_since, new.start_date, new.service, new.meeting_at);
    end if;
  exception when others then insert into arena_errors(source, message) values ('projects', sqlerrm); end;
  return new;
end $$;

create or replace function arena_t_xp() returns trigger language plpgsql as $$
declare tot numeric; lb int; la int; who text;
begin
  begin
    if new.kind = 'award' and new.xp > 0 then
      who := arena_display(new.person);
      select coalesce(sum(xp), 0) into tot from arena_xp where person = new.person;
      lb := arena_level(tot - new.xp); la := arena_level(tot);
      if arena_title(la) <> arena_title(lb) then
        perform arena_celebrate(new.person, 'level', who || ' reached Level ' || la || ' · ' || arena_title(la), 'level:' || new.person || ':' || la);
      end if;
      if new.rule_key = 'review_accepted' then perform arena_celebrate(new.person, 'review', who || '''s work was accepted in review', 'fx:' || new.id);
      elsif new.rule_key = 'delivered' then perform arena_celebrate(new.person, 'delivered', who || ' delivered final files to a client', 'fx:' || new.id);
      elsif new.rule_key = 'handover' then perform arena_celebrate(new.person, 'handover', who || ' got a client brief confirmed', 'fx:' || new.id);
      end if;
    end if;
  exception when others then insert into arena_errors(source, message) values ('arena_xp', sqlerrm); end;
  return new;
end $$;

-- check-ins: a day's value for the league (on time 1, late 0.5, missing 0 per slot)
create or replace function arena_checkin_day(p_person uuid, p_day date, out submitted int, out value numeric, out complete boolean) language sql stable as $$
  select count(*) filter (where status = 'submitted')::int,
         coalesce(sum(case when status = 'submitted' and not late then 1 when status = 'submitted' then 0.5 else 0 end), 0)::numeric,
         count(*) filter (where status = 'submitted') = 2
  from daily_checkins where person = p_person and day = p_day
$$;
create or replace function arena_t_checkin() returns trigger language plpgsql as $$
begin
  begin
    if new.status = 'submitted' then
      perform arena_award(new.person, case when new.slot = 'am' then 'checkin_am' else 'checkin_pm' end, 'daily_checkins', new.id::text,
                          'checkin:' || new.person || ':' || new.day || ':' || new.slot, coalesce(new.submitted_at, now()), null, case when new.late then 'late' else '' end);
    end if;
  exception when others then insert into arena_errors(source, message) values ('daily_checkins', sqlerrm); end;
  return new;
end $$;
create or replace function arena_t_team_report() returns trigger language plpgsql as $$
begin
  begin
    if new.status = 'submitted' then
      perform arena_award(new.lead, 'team_report', 'team_reports', new.id::text, 'teamrep:' || new.lead || ':' || new.day, coalesce(new.submitted_at, now()));
    end if;
  exception when others then insert into arena_errors(source, message) values ('team_reports', sqlerrm); end;
  return new;
end $$;
drop trigger if exists arena_checkin on daily_checkins;
create trigger arena_checkin after insert or update on daily_checkins for each row execute function arena_t_checkin();
drop trigger if exists arena_team_report on team_reports;
create trigger arena_team_report after insert or update on team_reports for each row execute function arena_t_team_report();

drop trigger if exists arena_xp_fx on arena_xp;
create trigger arena_xp_fx after insert on arena_xp for each row execute function arena_t_xp();
drop trigger if exists arena_report on work_reports;
create trigger arena_report after insert or update on work_reports for each row execute function arena_t_report();
drop trigger if exists arena_log on project_log;
create trigger arena_log after insert on project_log for each row execute function arena_t_log();
drop trigger if exists arena_payment on payments;
create trigger arena_payment after insert on payments for each row execute function arena_t_payment();
drop trigger if exists arena_discovery on discovery;
create trigger arena_discovery after insert or update on discovery for each row execute function arena_t_discovery();
drop trigger if exists arena_project on projects;
create trigger arena_project after insert or update on projects for each row execute function arena_t_project();

-- ================================================================ weekly league score (0..1000), designers and team leads
-- updates 40% : days a report was due and posted / days a report was due (today counts once it is complete)
-- on time 35% : effort-weighted project-days not late / project-days in a team stage (sent-for-review, already-late-at-pilot-start excluded)
-- quality 15% : accepted / reviewed this week
-- teamwork 10%: not measured yet in Phase 1 -> left out (not counted as zero)
create or replace function arena_score(p_person uuid, p_week date, p_today date) returns jsonb language plpgsql stable as $$
declare s arena_settings; pstart date; d date; x record; elig int := 0; upd numeric := 0;
        wsum numeric := 0; won numeric := 0; qa int := 0; qt int := 0; num numeric := 0; den numeric := 0; score int;
        a_upd numeric; a_work numeric; a_q numeric; done_days int := 0; due_total int := 0; done_total int := 0;
begin
  select * into s from arena_settings where id = 1;
  if s.pilot_start is null then return jsonb_build_object('score', null, 'provisional', true, 'eligible_days', 0); end if;
  pstart := arena_day_of(s.pilot_start);
  for d in select g::date from generate_series(greatest(p_week, pstart)::timestamp, least(p_week + 6, p_today)::timestamp, interval '1 day') g loop
    if not arena_is_workday(p_person, d) then continue; end if;
    select ck.submitted, ck.value, ck.complete into x from arena_checkin_day(p_person, d) ck;
    if d = arena_today() and not x.complete then continue; end if;   -- today counts once both check-ins are in
    elig := elig + 1; upd := upd + x.value / 2; due_total := due_total + 2; done_total := done_total + x.submitted;
    if x.complete then done_days := done_days + 1; end if;
    select coalesce(sum(w), 0) as w, coalesce(sum(w * ok), 0) as o into x from (
      select arena_effort(h.service) w, case when (d - h.start_date + 1) > arena_due_day(h.stage, h.service) then 0 else 1 end ok
      from arena_due(p_person, d) h
      where h.stage in ('direction','concepts','revisions')
        and arena_due_day(h.stage, h.service) > 0
        and not (h.stage_since < pstart and (pstart - h.start_date + 1) > arena_due_day(h.stage, h.service))
        and not exists (select 1 from arena_reviews r where r.project_id = h.project_id and r.designer = p_person and r.stage = h.stage and r.day <= d)
    ) z;
    wsum := wsum + x.w; won := won + x.o;
  end loop;
  select count(*) filter (where status = 'accepted'), count(*) into qa, qt from arena_reviews
   where designer = p_person and status <> 'waiting' and arena_day_of(reviewed_at) between p_week and p_week + 6;
  a_upd := case when elig > 0 then upd / elig end;
  a_work := case when wsum > 0 then won / wsum end;
  a_q := case when qt > 0 then qa::numeric / qt end;
  score := arena_points(a_upd, a_work, a_q, null);
  return jsonb_build_object(
    'score', score, 'provisional', elig < s.min_days, 'eligible_days', elig, 'min_days', s.min_days,
    'updates',  jsonb_build_object('weight', 40, 'attainment', round(a_upd, 4), 'days_complete', done_days, 'reports_due', due_total, 'reports_done', done_total),
    'work',     jsonb_build_object('weight', 35, 'attainment', round(a_work, 4)),
    'quality',  jsonb_build_object('weight', 15, 'attainment', round(a_q, 4), 'accepted', qa, 'reviewed', qt),
    'teamwork', jsonb_build_object('weight', 10, 'attainment', null, 'note', 'Not measured yet'));
end $$;

-- the published formula: 1000 x weighted attainment over the categories that apply (null = not applicable, left out)
create or replace function arena_points(a_upd numeric, a_work numeric, a_q numeric, a_team numeric) returns int language sql immutable as $$
  select case when den > 0 then round(1000 * num / den)::int end from (
    select coalesce(40 * least(greatest(a_upd, 0), 1), 0) + coalesce(35 * least(greatest(a_work, 0), 1), 0)
         + coalesce(15 * least(greatest(a_q, 0), 1), 0) + coalesce(10 * least(greatest(a_team, 0), 1), 0) as num,
           (case when a_upd is null then 0 else 40 end) + (case when a_work is null then 0 else 35 end)
         + (case when a_q is null then 0 else 15 end) + (case when a_team is null then 0 else 10 end) as den) z
$$;

-- working-day streak: complete report days in a row (days with nothing due, holidays and days off are skipped)
create or replace function arena_streak(p_person uuid, p_today date) returns int language plpgsql stable as $$
declare s arena_settings; d date; x record; n int := 0; pstart date;
begin
  select * into s from arena_settings where id = 1;
  if s.pilot_start is null then return 0; end if;
  pstart := arena_day_of(s.pilot_start);
  for d in select g::date from generate_series(p_today::timestamp, greatest(pstart, p_today - 90)::timestamp, interval '-1 day') g loop
    if not arena_is_workday(p_person, d) then continue; end if;
    select ck.complete into x from arena_checkin_day(p_person, d) ck;
    if x.complete then n := n + 1;
    elsif d = p_today then continue;
    else exit; end if;
  end loop;
  return n;
end $$;

-- everyone who competes (designers and team leads), with their score for the week
create or replace function arena_cohort(p_week date, p_today date)
returns table (person uuid, name text, public boolean, display text, score int, provisional boolean, detail jsonb)
language sql stable as $$
  select pr.id, pr.name, coalesce(pl.public, true),
         coalesce(nullif(trim(pl.alias), ''), split_part(pr.name, ' ', 1)),
         (sc->>'score')::int, (sc->>'provisional')::boolean or sc->>'score' is null, sc
  from profiles pr
  left join arena_players pl on pl.person = pr.id
  cross join lateral (select arena_score(pr.id, p_week, p_today) sc) z
  where pr.active and pr.role = 'designer' and not coalesce(pl.excluded, false)
$$;

-- ranked rows of a week: the stored snapshot once final, otherwise worked out now
create or replace function arena_ranked(p_week date)
returns table (person uuid, display text, public boolean, score int, provisional boolean, rank int, detail jsonb, final boolean)
language plpgsql as $$
declare s arena_settings; t date := arena_today();
begin
  select * into s from arena_settings where id = 1;
  if not exists (select 1 from arena_weeks w where w.week = p_week) and p_week + 6 + s.grace_days < t and s.pilot_start is not null
     and p_week + 6 >= arena_day_of(s.pilot_start) then
    insert into arena_weeks(week) values (p_week) on conflict do nothing;
    insert into arena_week_snap(week, person, score, provisional, public, display, rank, detail)
    select p_week, c.person, c.score, c.provisional, c.public, c.display,
           case when not c.provisional and c.public then rank() over (partition by (not c.provisional and c.public) order by c.score desc) end, c.detail
    from arena_cohort(p_week, p_week + 6) c
    on conflict do nothing;
    perform arena_celebrate(sn.person, 'champion', sn.display || ' won the week of ' || to_char(p_week, 'DD Mon'), 'champ:' || p_week || ':' || sn.person)
      from arena_week_snap sn where sn.week = p_week and sn.rank = 1;
  end if;
  if exists (select 1 from arena_weeks w where w.week = p_week) then
    return query select sn.person, sn.display, sn.public, sn.score, sn.provisional, sn.rank, sn.detail, true from arena_week_snap sn where sn.week = p_week;
  else
    return query select c.person, c.display, c.public, c.score, c.provisional,
           (case when not c.provisional and c.public then rank() over (partition by (not c.provisional and c.public) order by c.score desc) end)::int, c.detail, false
    from arena_cohort(p_week, least(t, p_week + 6)) c;
  end if;
end $$;

-- ================================================================ functions the app calls
-- Shared leaderboard: display name, rank and league points ONLY.
create or replace function arena_board(p_week date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s arena_settings; wk date := arena_week_of(coalesce(p_week, arena_today())); fin boolean := false; rows jsonb;
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  select * into s from arena_settings where id = 1;
  if not s.enabled then return jsonb_build_object('enabled', false); end if;
  select coalesce(jsonb_agg(jsonb_build_object('displayName', r.display, 'rank', r.rank, 'leaguePoints', r.score, 'avatar', (select x.avatar from profile_extra x where x.person = r.person)) order by r.rank, r.display), '[]'::jsonb)
    into rows
  from arena_ranked(wk) r where r.rank is not null;
  fin := exists (select 1 from arena_weeks w where w.week = wk);
  return jsonb_build_object('enabled', true, 'week_start', wk, 'week_end', wk + 6, 'final', fin, 'computed_at', now(), 'rows', rows);
end $$;

-- Everything about ME: points, level input, rank, score explained, streak, missions.
create or replace function arena_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr profiles; s arena_settings; t date := arena_today(); wk date := arena_week_of(arena_today());
        pl arena_players; mine record; nxt int; ranked int; missions jsonb := '[]'::jsonb; x record; cohort boolean; wkj jsonb; allr jsonb;
begin
  select * into pr from profiles where id = me and active;
  if pr.id is null then raise exception 'Not allowed'; end if;
  select * into s from arena_settings where id = 1;
  if not s.enabled then return jsonb_build_object('enabled', false, 'role', pr.role); end if;
  select * into pl from arena_players where person = me;
  cohort := pr.role = 'designer' and not coalesce(pl.excluded, false);

  -- missions: built only from real work that is due now
  if pr.role in ('designer','lead') then
    if pr.role = 'designer' and arena_is_workday(me, t) then
      missions := missions || coalesce((select jsonb_agg(jsonb_build_object('key', 'checkin:' || sl.slot, 'title', case when sl.slot = 'am' then 'Pre-lunch check-in' else 'End-of-day check-in' end,
          'sub', 'Due ' || to_char(sl.due, 'HH12:MI AM'), 'xp', arena_rule_xp('checkin_' || sl.slot),
          'done', exists (select 1 from daily_checkins c where c.person = me and c.day = t and c.slot = sl.slot and c.status = 'submitted'),
          'tab', 'arena', 'action', 'checkin:' || sl.slot, 'urgent', sl.slot = 'am' or (now() at time zone 'Asia/Kolkata')::time > sl.due - interval '2 hours') order by sl.slot)
        from (select 'am'::text slot, am_due due from work_settings where id = 1 union all select 'pm', pm_due from work_settings where id = 1) sl), '[]'::jsonb);
    end if;
    if pr.role = 'lead' and arena_is_workday(me, t) then
      missions := missions || jsonb_build_object('key', 'teamreport', 'title', 'Team daily report', 'sub', 'Due ' || to_char((select lead_due from work_settings where id = 1), 'HH12:MI AM'),
        'xp', arena_rule_xp('team_report'), 'done', exists (select 1 from team_reports r where r.lead = me and r.day = t and r.status = 'submitted'),
        'tab', 'arena', 'action', 'teamreport', 'urgent', true);
    end if;
    missions := missions || coalesce((select jsonb_agg(jsonb_build_object('key', 'back:' || v.id, 'title', 'Changes asked on ' || p.client, 'sub', left(v.review_note, 120),
        'xp', 0, 'done', false, 'tab', 'today', 'project_id', p.id, 'urgent', true))
      from arena_reviews v join projects p on p.id = v.project_id
      where v.designer = me and v.status = 'returned' and v.stage = p.stage and p.designer_id = me
        and not exists (select 1 from arena_reviews v2 where v2.project_id = v.project_id and v2.designer = me and v2.submitted_at > v.reviewed_at)), '[]'::jsonb);
    missions := missions || coalesce((select jsonb_agg(m) from (select jsonb_build_object('key', 'submit:' || p.id, 'title', 'Send ' || p.client || ' for review when it is ready',
        'sub', (select name from stages where key = p.stage), 'xp', arena_rule_xp('submit_review'),
        'done', false, 'tab', 'today', 'project_id', p.id, 'urgent', false) m
      from projects p where p.designer_id = me and p.meeting_at is not null and p.stage in ('direction','concepts','revisions')
        and not exists (select 1 from arena_xp a where a.idem = 'submit:' || me || ':' || p.id || ':' || p.stage)
      order by p.start_date limit 3) q), '[]'::jsonb);
  end if;
  if pr.role in ('head','lead') then
    missions := missions || coalesce((select jsonb_agg(jsonb_build_object('key', 'review:' || v.id, 'title', 'Review ' || d.name || '''s work on ' || p.client,
        'sub', left(v.note, 120), 'xp', arena_rule_xp('review_done'), 'done', false, 'tab', 'assign', 'project_id', p.id, 'urgent', true))
      from arena_reviews v join projects p on p.id = v.project_id join profiles d on d.id = v.designer
      where v.status = 'waiting' and v.designer <> me and (pr.role = 'head' or p.lead_id = me)), '[]'::jsonb);
    missions := missions || coalesce((select jsonb_agg(jsonb_build_object('key', 'assign:' || p.id, 'title', 'Assign a designer to ' || p.client,
        'sub', p.service, 'xp', arena_rule_xp('assign_on_time'), 'done', false, 'tab', 'assign', 'project_id', p.id, 'urgent', true))
      from projects p where p.designer_id is null and p.meeting_at is not null and p.stage not in ('delivered','closed','hold','cancelled')
        and (pr.role = 'head' or p.lead_id = me)), '[]'::jsonb);
  end if;
  if pr.role = 'crm' then
    missions := missions || coalesce((select jsonb_agg(jsonb_build_object('key', 'disc:' || p.id, 'title', 'Discovery call: ' || p.client, 'sub', p.service,
        'xp', arena_rule_xp('discovery_done'), 'done', false, 'tab', 'discovery', 'project_id', p.id, 'urgent', true))
      from projects p where p.meeting_at is null and p.stage not in ('delivered','closed','hold','cancelled')
        and not exists (select 1 from discovery d where d.project_id = p.id and d.status <> 'draft')), '[]'::jsonb);
    missions := missions || coalesce((select jsonb_agg(jsonb_build_object('key', 'brief:' || p.id, 'title', 'Send the Brief Confirmation to ' || p.client, 'sub', '',
        'xp', arena_rule_xp('brief_sent'), 'done', false, 'tab', 'discovery', 'project_id', p.id, 'urgent', true))
      from discovery d join projects p on p.id = d.project_id where d.status = 'ended'), '[]'::jsonb);
    missions := missions || coalesce((select jsonb_agg(jsonb_build_object('key', 'pay:' || p.id, 'title', 'Follow up the final payment: ' || p.client, 'sub', '',
        'xp', arena_rule_xp('payment_entered'), 'done', false, 'tab', 'projects', 'project_id', p.id, 'urgent', false))
      from projects p where p.stage = 'payment'), '[]'::jsonb);
  end if;

  if cohort then
    select coalesce(jsonb_agg(jsonb_build_object('person', r.person, 'score', r.score, 'provisional', r.provisional, 'rank', r.rank, 'detail', r.detail)), '[]'::jsonb) into allr from arena_ranked(wk) r;
    select r.score, r.provisional, r.rank, r.detail into mine from jsonb_to_recordset(allr) as r(person uuid, score int, provisional boolean, rank int, detail jsonb) where r.person = me;
    select count(*) into ranked from jsonb_to_recordset(allr) as r(person uuid, score int, provisional boolean, rank int, detail jsonb) where r.rank is not null;
    if mine.rank is not null then
      select min(r.score) into nxt from jsonb_to_recordset(allr) as r(person uuid, score int, provisional boolean, rank int, detail jsonb) where r.rank is not null and r.score > mine.score;
    end if;
    wkj := jsonb_build_object('display', coalesce(nullif(trim(pl.alias), ''), split_part(pr.name, ' ', 1)), 'score', mine.score, 'provisional', coalesce(mine.provisional, true), 'rank', mine.rank, 'ranked', ranked,
              'public', coalesce(pl.public, true), 'gap_up', case when nxt is not null then nxt - mine.score + 1 end, 'gap_tie', case when nxt is not null then nxt - mine.score end,
              'detail', mine.detail);
  end if;

  return jsonb_build_object(
    'enabled', true, 'role', pr.role, 'name', pr.name, 'pilot_start', s.pilot_start, 'today', t, 'week_start', wk, 'min_note', s.min_note,
    'competes', cohort,
    'player', jsonb_build_object('public', coalesce(pl.public, true), 'alias', coalesce(pl.alias, ''), 'excluded', coalesce(pl.excluded, false), 'celebrate', coalesce(pl.celebrate, true)),
    'celebrations', s.celebrations,
    'xp_total', (select coalesce(sum(xp), 0) from arena_xp where person = me),
    'xp_week', (select coalesce(sum(xp), 0) from arena_xp where person = me and arena_day_of(at) >= wk),
    'xp_today', (select coalesce(sum(xp), 0) from arena_xp where person = me and arena_day_of(at) = t),
    'last_week_rank', (select sn.rank from arena_week_snap sn where sn.week = wk - 7 and sn.person = me),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'xp', a.xp, 'rule', a.rule_key, 'label', coalesce(r.label, a.rule_key), 'kind', a.kind, 'note', a.note, 'project', p.code) order by a.at desc), '[]'::jsonb)
               from (select * from arena_xp where person = me order by at desc limit 25) a
               left join lateral (select label from arena_rules where key = a.rule_key and version = a.rule_version) r on true
               left join projects p on p.id = a.project_id),
    'week', wkj,
    'streak', case when pr.role in ('designer','lead') then arena_streak(me, t) else 0 end,
    'my_reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'project_id', v.project_id, 'stage', v.stage, 'status', v.status, 'review_note', v.review_note,
                    'submitted_at', v.submitted_at, 'reviewed_at', v.reviewed_at) order by v.submitted_at desc), '[]'::jsonb)
                   from (select * from arena_reviews where designer = me order by submitted_at desc limit 20) v),
    'missions', missions,
    'appeals', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'week', week, 'message', message, 'status', status, 'answer', answer, 'created_at', created_at) order by created_at desc), '[]'::jsonb)
                from arena_appeals where person = me));
end $$;

-- Reviews waiting for me (team lead of the project, Creative Head, Owner). Never my own work.
create or replace function arena_review_queue() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not app_is('owner','head','lead') then return '[]'::jsonb; end if;
  if not (select enabled from arena_settings where id = 1) then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'project_id', p.id, 'code', p.code, 'client', p.client, 'service', p.service,
            'designer', d.name, 'stage', (select name from stages where key = v.stage), 'day', v.day, 'note', v.note, 'submitted_at', v.submitted_at) order by v.submitted_at), '[]'::jsonb)
          from arena_reviews v join projects p on p.id = v.project_id join profiles d on d.id = v.designer
          where v.status = 'waiting' and v.designer <> me and (app_is('owner','head') or p.lead_id = me));
end $$;

create or replace function arena_review(p_id bigint, p_accept boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v arena_reviews; pr projects; me uuid := auth.uid();
begin
  if not (select enabled from arena_settings where id = 1) then raise exception 'Arena is switched off'; end if;
  select * into v from arena_reviews where id = p_id for update;
  if v.id is null then raise exception 'Review not found'; end if;
  if v.status <> 'waiting' then raise exception 'This was already reviewed'; end if;
  select * into pr from projects where id = v.project_id;
  if not (app_is('owner','head') or (app_is('lead') and pr.lead_id = me)) then raise exception 'Only the team lead or the Creative Head can review this'; end if;
  if v.designer = me then raise exception 'You cannot review your own work'; end if;
  if not p_accept and coalesce(trim(p_note), '') = '' then raise exception 'Write what needs to change'; end if;
  update arena_reviews set status = case when p_accept then 'accepted' else 'returned' end, reviewer = me, reviewed_at = now(),
         review_note = left(coalesce(trim(p_note), ''), 1000) where id = p_id;
  perform log_(v.project_id, 'NOTE', null, case when p_accept then 'Review accepted' else 'Sent back for changes' end || ' by ' || app_name()
               || case when coalesce(trim(p_note), '') <> '' then ': ' || left(trim(p_note), 500) else '' end);
  perform arena_award(me, 'review_done', 'arena_reviews', p_id::text, 'reviewed:' || p_id, now(), v.project_id);
  if p_accept then perform arena_award(v.designer, 'review_accepted', 'arena_reviews', p_id::text, 'accepted:' || v.designer || ':' || v.project_id || ':' || v.stage, now(), v.project_id); end if;
end $$;

-- My leaderboard choices: show me or not, and an optional alias.
drop function if exists arena_set_me(boolean, text);
create or replace function arena_set_me(p_public boolean, p_alias text default '', p_celebrate boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  if length(coalesce(p_alias, '')) > 24 then raise exception 'Alias can be at most 24 characters'; end if;
  insert into arena_players(person, public, alias, celebrate) values (auth.uid(), coalesce(p_public, true), trim(coalesce(p_alias, '')), coalesce(p_celebrate, true))
  on conflict (person) do update set public = excluded.public, alias = excluded.alias, celebrate = excluded.celebrate, updated_at = now();
end $$;

-- A private request to check my score.
create or replace function arena_appeal(p_week date, p_message text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_message), '') = '' then raise exception 'Write what looks wrong'; end if;
  insert into arena_appeals(person, week, message) values (auth.uid(), p_week, left(trim(p_message), 1000));
end $$;

-- Logo vs Packaging: average weekly points of the team's ranked (public, not provisional) designers. Needs 2+ to count.
create or replace function arena_team_board(p_week date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare wk date := arena_week_of(coalesce(p_week, arena_today())); rows jsonb;
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  if not (select enabled from arena_settings where id = 1) then return jsonb_build_object('enabled', false); end if;
  with r as (select p.team, x.score from arena_ranked(wk) x join profiles p on p.id = x.person where x.rank is not null and p.team in ('Logo','Packaging')),
       t as (select tm.team, (select count(*) from r where r.team = tm.team) n, (select round(avg(r.score)) from r where r.team = tm.team)::int pts
             from (values ('Logo'), ('Packaging')) tm(team)),
       k as (select team, case when n >= 2 then pts end pts, n < 2 provisional from t),
       k2 as (select k.*, case when not provisional then rank() over (partition by provisional order by pts desc) end rk from k)
  select jsonb_agg(jsonb_build_object('team', team, 'points', pts, 'provisional', provisional, 'rank', rk) order by provisional, pts desc nulls last)
    into rows from k2;
  return jsonb_build_object('enabled', true, 'week_start', wk, 'teams', rows);
end $$;

-- ---------------------------------------------------------------- Owner: Arena Control Center
create or replace function arena_admin() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s arena_settings; t date := arena_today(); wk date := arena_week_of(arena_today()); adopt jsonb; d date; x record; due int := 0; done int := 0; c record; rk jsonb;
begin
  if not app_is('owner') then raise exception 'Only the Owner can open the Arena controls'; end if;
  select * into s from arena_settings where id = 1;
  -- report completion this week (only days that count, so it matches the score)
  if s.pilot_start is not null then
    for c in select pr.id from profiles pr left join arena_players pl on pl.person = pr.id
              where pr.active and pr.role = 'designer' and not coalesce(pl.excluded, false) loop
      for d in select g::date from generate_series(greatest(wk, arena_day_of(s.pilot_start))::timestamp, (t - 1)::timestamp, interval '1 day') g loop
        if not arena_is_workday(c.id, d) then continue; end if;
        select ck.submitted into x from arena_checkin_day(c.id, d) ck;
        due := due + 2; done := done + x.submitted;
      end loop;
    end loop;
  end if;
  select coalesce(jsonb_object_agg(r.person, jsonb_build_object('score', r.score, 'rank', r.rank, 'provisional', r.provisional, 'detail', r.detail)), '{}'::jsonb) into rk from arena_ranked(wk) r;
  adopt := jsonb_build_object('reports_due', due, 'reports_done', done,
    'reviews_waiting', (select count(*) from arena_reviews where status = 'waiting'),
    'reviews_week', (select count(*) from arena_reviews where status <> 'waiting' and arena_day_of(reviewed_at) >= wk),
    'accepted_week', (select count(*) from arena_reviews where status = 'accepted' and arena_day_of(reviewed_at) >= wk),
    'xp_week', (select coalesce(sum(xp), 0) from arena_xp where arena_day_of(at) >= wk));
  return jsonb_build_object(
    'settings', to_jsonb(s), 'today', t, 'week_start', wk, 'adoption', adopt,
    'rules', (select coalesce(jsonb_agg(to_jsonb(r) order by r.key), '[]'::jsonb) from (
               select distinct on (key) * from arena_rules order by key, version desc) r),
    'players', (select coalesce(jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'role', pr.role, 'team', pr.team,
                  'excluded', coalesce(pl.excluded, pr.role in ('owner','sales','hr')), 'public', coalesce(pl.public, true), 'alias', coalesce(pl.alias, ''),
                  'xp_total', (select coalesce(sum(xp), 0) from arena_xp a where a.person = pr.id),
                  'xp_week', (select coalesce(sum(xp), 0) from arena_xp a where a.person = pr.id and arena_day_of(a.at) >= wk),
                  'week', rk -> pr.id::text) order by pr.role, pr.name), '[]'::jsonb)
                from profiles pr left join arena_players pl on pl.person = pr.id where pr.active),
    'appeals', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', p.name, 'week', a.week, 'message', a.message, 'status', a.status, 'answer', a.answer, 'created_at', a.created_at) order by a.created_at desc), '[]'::jsonb)
                from (select * from arena_appeals order by created_at desc limit 30) a join profiles p on p.id = a.person),
    'days_off', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'day', o.day, 'name', p.name, 'note', o.note) order by o.day desc), '[]'::jsonb)
                 from (select * from arena_days_off where day >= t - 30 order by day desc limit 60) o left join profiles p on p.id = o.person),
    'recent_xp', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'name', p.name, 'xp', a.xp, 'rule', a.rule_key, 'kind', a.kind, 'note', a.note, 'reversed', exists (select 1 from arena_xp b where b.reverses = a.id)) order by a.at desc), '[]'::jsonb)
                  from (select * from arena_xp order by at desc limit 40) a join profiles p on p.id = a.person),
    'errors', (select count(*) from arena_errors where at >= now() - interval '7 days'),
    'audit', (select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'name', p.name, 'action', a.action, 'detail', a.detail) order by a.at desc), '[]'::jsonb)
              from (select * from arena_audit order by at desc limit 20) a left join profiles p on p.id = a.who));
end $$;

create or replace function arena_settings_set(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare old arena_settings;
begin
  if not app_is('owner') then raise exception 'Only the Owner can change Arena settings'; end if;
  select * into old from arena_settings where id = 1;
  if p ? 'min_days' and (p->>'min_days')::int not between 1 and 7 then raise exception 'Minimum days must be 1 to 7'; end if;
  if p ? 'work_days' and jsonb_array_length(p->'work_days') = 0 then raise exception 'Pick at least one working day'; end if;
  update arena_settings set
    enabled          = coalesce((p->>'enabled')::boolean, enabled),
    pilot_start      = case when p ? 'pilot_start' then nullif(p->>'pilot_start', '')::timestamptz else pilot_start end,
    work_days        = case when p ? 'work_days' then array(select jsonb_array_elements_text(p->'work_days')::int) else work_days end,
    min_days         = coalesce((p->>'min_days')::int, min_days),
    assign_sla_hours = coalesce((p->>'assign_sla_hours')::int, assign_sla_hours),
    min_note         = coalesce((p->>'min_note')::int, min_note),
    celebrations     = coalesce((p->>'celebrations')::boolean, celebrations),
    updated_at = now(), updated_by = auth.uid()
  where id = 1;
  if (select enabled and pilot_start is null from arena_settings where id = 1) then raise exception 'Set the pilot start time before switching Arena on'; end if;
  insert into arena_audit(who, action, detail) values (auth.uid(), 'settings', jsonb_build_object('before', to_jsonb(old), 'change', p));
end $$;

create or replace function arena_rule_set(p_key text, p_xp int, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r arena_rules;
begin
  if not app_is('owner') then raise exception 'Only the Owner can change point rules'; end if;
  select * into r from arena_rules where key = p_key order by version desc limit 1;
  if r.key is null then raise exception 'Unknown rule'; end if;
  if p_xp is null or p_xp < 0 or p_xp > 500 then raise exception 'Points must be 0 to 500'; end if;
  insert into arena_rules(key, version, label, roles, xp, daily_cap, active, effective_from, created_by)
  values (r.key, r.version + 1, r.label, r.roles, p_xp, r.daily_cap, coalesce(p_active, r.active), now(), auth.uid());
  insert into arena_audit(who, action, detail) values (auth.uid(), 'rule', jsonb_build_object('key', p_key, 'from', r.xp, 'to', p_xp, 'active', p_active, 'version', r.version + 1));
end $$;

create or replace function arena_player_set(p_person uuid, p_excluded boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner') then raise exception 'Only the Owner can do this'; end if;
  insert into arena_players(person, excluded) values (p_person, coalesce(p_excluded, false))
  on conflict (person) do update set excluded = excluded.excluded, updated_at = now();
  insert into arena_audit(who, action, detail) values (auth.uid(), 'player', jsonb_build_object('person', p_person, 'excluded', p_excluded));
end $$;

create or replace function arena_day_off_set(p_day date, p_person uuid default null, p_note text default '', p_remove boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','hr') then raise exception 'Only the Owner or HR can do this'; end if;
  if p_remove then
    delete from arena_days_off where day = p_day and coalesce(person, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(p_person, '00000000-0000-0000-0000-000000000000'::uuid);
  else
    insert into arena_days_off(day, person, note, created_by) values (p_day, p_person, left(coalesce(p_note, ''), 80), auth.uid()) on conflict do nothing;
  end if;
  insert into arena_audit(who, action, detail) values (auth.uid(), case when p_remove then 'day_off_removed' else 'day_off' end, jsonb_build_object('day', p_day, 'person', p_person));
end $$;

create or replace function arena_appeal_answer(p_id bigint, p_status text, p_answer text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner') then raise exception 'Only the Owner can answer'; end if;
  if p_status not in ('fixed','no_change') then raise exception 'Unknown answer'; end if;
  update arena_appeals set status = p_status, answer = left(coalesce(p_answer, ''), 1000), resolved_by = auth.uid(), resolved_at = now() where id = p_id;
  insert into arena_audit(who, action, detail) values (auth.uid(), 'appeal', jsonb_build_object('id', p_id, 'status', p_status));
end $$;

-- Owner correction: a reversal row, never an edit
create or replace function arena_xp_reverse(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare x arena_xp;
begin
  if not app_is('owner') then raise exception 'Only the Owner can correct points'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason'; end if;
  select * into x from arena_xp where id = p_id and kind = 'award';
  if x.id is null then raise exception 'Entry not found'; end if;
  perform arena_reverse(x.idem, trim(p_reason), auth.uid());
  insert into arena_audit(who, action, detail) values (auth.uid(), 'xp_reverse', jsonb_build_object('id', p_id, 'reason', p_reason));
end $$;

-- Owner: go through every CRM event since the pilot start and add any points that were missed (safe to repeat)
create or replace function arena_reconcile() returns int
language plpgsql security definer set search_path = public as $$
declare s arena_settings; before int; r work_reports; l project_log; p payments; d discovery;
begin
  if not app_is('owner') then raise exception 'Only the Owner can do this'; end if;
  select * into s from arena_settings where id = 1;
  if s.pilot_start is null then return 0; end if;
  select count(*) into before from arena_xp;
  for r in select * from work_reports where updated_at >= s.pilot_start order by updated_at loop perform arena_process_report(r); end loop;
  for l in select * from project_log where at >= s.pilot_start and type in ('STAGE','MEETING','ASSIGN') order by at loop perform arena_process_log(l); end loop;
  for p in select * from payments where at >= s.pilot_start order by at loop perform arena_process_payment(p); end loop;
  for d in select * from discovery where updated_at >= s.pilot_start loop perform arena_process_discovery(d, d.updated_by, d.updated_at); end loop;
  insert into arena_audit(who, action, detail) values (auth.uid(), 'reconcile', jsonb_build_object('added', (select count(*) from arena_xp) - before));
  return (select count(*) from arena_xp) - before;
end $$;

-- ---------------------------------------------------------------- team celebrations: rank moves (checked at most once a minute) and the feed the app polls
create or replace function arena_feed_ranks() returns void language plpgsql as $$
declare st text; wk date := arena_week_of(arena_today()); r record; tier int;
begin
  select value into st from arena_state where key = 'rank_check';
  if st is not null and st::timestamptz > now() - interval '60 seconds' then return; end if;
  insert into arena_state(key, value) values ('rank_check', now()::text) on conflict (key) do update set value = excluded.value;
  perform 1 from arena_ranked(wk - 7) limit 1;   -- makes last week final when it is time (champions)
  for r in select * from arena_ranked(wk) x where x.rank is not null and x.rank <= 3 loop
    tier := case when r.rank = 1 then 1 else 3 end;
    if not exists (select 1 from arena_rank_best b where b.week = wk and b.person = r.person and b.best <= r.rank) then
      insert into arena_rank_best(week, person, best) values (wk, r.person, r.rank)
      on conflict (week, person) do update set best = least(arena_rank_best.best, excluded.best);
      perform arena_celebrate(r.person, 'rank', case when tier = 1 then r.display || ' is #1 this week' else r.display || ' moved into the top 3 this week' end,
                              'rank:' || wk || ':' || r.person || ':' || tier);
    end if;
  end loop;
end $$;

-- What the app polls: other people's wins since the last one I saw (never my own; only safe text)
create or replace function arena_feed(p_after bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s arena_settings; mx bigint;
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  select * into s from arena_settings where id = 1;
  if not s.enabled or not s.celebrations then return jsonb_build_object('max_id', null, 'events', '[]'::jsonb); end if;
  begin perform arena_feed_ranks(); exception when others then insert into arena_errors(source, message) values ('feed_ranks', sqlerrm); end;
  select max(id) into mx from arena_feed;
  return jsonb_build_object('max_id', coalesce(mx, 0), 'events', case when p_after is null then '[]'::jsonb else
    (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'at', f.at, 'kind', f.kind, 'text', f.text) order by f.id), '[]'::jsonb)
       from (select * from arena_feed where id > p_after and person <> auth.uid() and at > now() - interval '24 hours' order by id desc limit 5) f
      where arena_can_celebrate(f.person)) end);
end $$;

-- ================================================================ lock down: arena tables only through the functions above
alter table arena_settings  enable row level security;
alter table arena_rules     enable row level security;
alter table arena_players   enable row level security;
alter table arena_xp        enable row level security;
alter table arena_reviews   enable row level security;
alter table arena_proj_hist enable row level security;
alter table arena_days_off  enable row level security;
alter table arena_weeks     enable row level security;
alter table arena_week_snap enable row level security;
alter table arena_appeals   enable row level security;
alter table arena_audit     enable row level security;
alter table arena_errors    enable row level security;
alter table arena_feed      enable row level security;
alter table arena_rank_best enable row level security;
alter table arena_state     enable row level security;
revoke all on arena_settings, arena_rules, arena_players, arena_xp, arena_reviews, arena_proj_hist, arena_days_off,
              arena_weeks, arena_week_snap, arena_appeals, arena_audit, arena_errors, arena_feed, arena_rank_best, arena_state from anon, authenticated;
revoke all on all sequences in schema public from anon;

do $$ declare f text; begin
  foreach f in array array['arena_today()','arena_day_of(timestamptz)','arena_day_start(date)','arena_week_of(date)','arena_live(timestamptz)',
    'arena_effort(text)','arena_rule_xp(text)','arena_levels()','arena_level(numeric)','arena_title(int)','arena_display(uuid)','arena_can_celebrate(uuid)',
    'arena_celebrate(uuid,text,text,text)','arena_t_xp()','arena_feed_ranks()','arena_checkin_day(uuid,date)','arena_t_checkin()','arena_t_team_report()','arena_due_day(text,text)','arena_award(uuid,text,text,text,text,timestamptz,uuid,text)','arena_reverse(text,text,uuid)',
    'arena_is_workday(uuid,date)','arena_due(uuid,date)','arena_day_status(uuid,date)','arena_process_report(work_reports)','arena_process_log(project_log)',
    'arena_process_payment(payments)','arena_process_discovery(discovery,uuid,timestamptz)','arena_t_report()','arena_t_log()','arena_t_payment()',
    'arena_t_discovery()','arena_t_project()','arena_score(uuid,date,date)','arena_points(numeric,numeric,numeric,numeric)','arena_streak(uuid,date)','arena_cohort(date,date)','arena_ranked(date)'] loop
    execute 'revoke execute on function ' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['arena_board(date)','arena_team_board(date)','arena_me()','arena_review_queue()','arena_review(bigint,boolean,text)','arena_set_me(boolean,text,boolean)','arena_feed(bigint)',
    'arena_appeal(date,text)','arena_admin()','arena_settings_set(jsonb)','arena_rule_set(text,int,boolean)','arena_player_set(uuid,boolean)',
    'arena_day_off_set(date,uuid,text,boolean)','arena_appeal_answer(bigint,text,text)','arena_xp_reverse(bigint,text)','arena_reconcile()'] loop
    execute 'revoke execute on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
