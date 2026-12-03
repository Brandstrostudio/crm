-- UPGRADE 1: two daily check-ins for designers (pre-lunch, end of day) and the Team Lead daily team report.
-- Additive, safe to run more than once. Run after phase5.sql and BEFORE arena.sql (Arena listens to these tables).
-- Check-ins are separate from project progress updates (work_reports): one does not count as the other.

-- ---------------------------------------------------------------- due times (Asia/Kolkata), owner-editable
create table if not exists work_settings (
  id         int primary key default 1 check (id = 1),
  am_due     time not null default '13:30',   -- pre-lunch check-in
  pm_due     time not null default '19:00',   -- end-of-day check-in
  lead_due   time not null default '19:00',   -- Team Lead daily team report
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into work_settings(id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------- designer check-ins: one per person, day and slot
create table if not exists daily_checkins (
  id           bigserial primary key,
  person       uuid not null references profiles(id) on delete cascade,
  day          date not null,
  slot         text not null check (slot in ('am','pm')),
  entries      jsonb not null default '[]'::jsonb,   -- [{project_id, progress, note, next, blocker}]
  note         text not null default '',
  no_work      boolean not null default false,       -- "no assigned work / blocked" is a valid report
  status       text not null default 'draft' check (status in ('draft','submitted')),
  submitted_at timestamptz,                          -- first submission (kept when edited later)
  late         boolean not null default false,
  edits        int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (person, day, slot)
);
create index if not exists daily_checkins_day on daily_checkins(day);

-- ---------------------------------------------------------------- Team Lead daily team report (private: lead, Creative Head, Founder; never CRM)
create table if not exists team_reports (
  id           bigserial primary key,
  lead         uuid not null references profiles(id) on delete cascade,
  day          date not null,
  team         text not null default '',
  achievements text not null default '',
  deliverables text not null default '',
  issues       text not null default '',   -- assignment / workload issues
  delays       text not null default '',
  blockers     text not null default '',
  support      text not null default '',   -- support required
  tomorrow     text not null default '',   -- tomorrow's priorities
  counts       jsonb not null default '{}'::jsonb,   -- worked out from the CRM when saved
  status       text not null default 'draft' check (status in ('draft','submitted')),
  submitted_at timestamptz,
  late         boolean not null default false,
  edits        int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (lead, day)
);

-- reads only through the functions below
alter table work_settings  enable row level security;
alter table daily_checkins enable row level security;
alter table team_reports   enable row level security;
revoke all on work_settings, daily_checkins, team_reports from anon, authenticated;

create or replace function ist_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create or replace function ist_now_time() returns time language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::time $$;

-- who may read a person's check-ins: self, Founder, Creative Head; a Team Lead for their own team and the shared R&D people
create or replace function can_see_checkins(p_person uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_person = auth.uid() or app_is('owner','head')
      or (app_is('lead') and exists (select 1 from profiles me, profiles x where me.id = auth.uid() and x.id = p_person
                                      and x.role = 'designer' and (x.team = me.team or lower(x.team) in ('r&d','rnd'))))
$$;

create or replace function checkin_row(c daily_checkins) returns jsonb language sql stable as $$
  select case when c.id is null then null else jsonb_build_object('id', c.id, 'day', c.day, 'slot', c.slot, 'entries', c.entries, 'note', c.note, 'no_work', c.no_work,
    'status', c.status, 'submitted_at', c.submitted_at, 'late', c.late, 'edits', c.edits, 'updated_at', c.updated_at) end
$$;

-- Designer saves (draft) or submits today's check-in. Projects must be their own active projects.
create or replace function save_checkin(p_slot text, p_entries jsonb, p_note text default '', p_no_work boolean default false, p_submit boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := ist_today(); e jsonb; clean jsonb := '[]'::jsonb; cur daily_checkins; due time; n int := 0; ok_rows int := 0;
begin
  if not app_is('designer') then raise exception 'Only designers post check-ins'; end if;
  if p_slot not in ('am','pm') then raise exception 'Unknown check-in'; end if;
  if jsonb_typeof(coalesce(p_entries, '[]'::jsonb)) <> 'array' then raise exception 'Bad entries'; end if;
  for e in select * from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) loop
    n := n + 1; if n > 20 then raise exception 'Too many rows'; end if;
    if not exists (select 1 from projects where id = (e->>'project_id')::uuid and (designer_id = me or lead_id = me)) then raise exception 'This project is not yours'; end if;
    if coalesce(e->>'progress','') not in ('started','in_progress','review','done','blocked','waiting') then raise exception 'Pick the progress for each project'; end if;
    clean := clean || jsonb_build_object('project_id', e->>'project_id', 'progress', e->>'progress', 'note', left(trim(coalesce(e->>'note','')), 500),
                                         'next', left(trim(coalesce(e->>'next','')), 300), 'blocker', left(trim(coalesce(e->>'blocker','')), 300));
    if length(trim(coalesce(e->>'note',''))) >= 3 then ok_rows := ok_rows + 1; end if;
  end loop;
  if p_submit and not ((coalesce(p_no_work, false) and length(trim(coalesce(p_note,''))) >= 3) or (ok_rows > 0 and ok_rows = n) or length(trim(coalesce(p_note,''))) >= 10) then
    raise exception 'Write a line for each project (or tick "No assigned work" and say why)';
  end if;
  select case when p_slot = 'am' then am_due else pm_due end into due from work_settings where id = 1;
  select * into cur from daily_checkins where person = me and day = d and slot = p_slot;
  if cur.id is null then
    insert into daily_checkins(person, day, slot, entries, note, no_work, status, submitted_at, late)
    values (me, d, p_slot, clean, left(trim(coalesce(p_note,'')), 1000), coalesce(p_no_work,false),
            case when p_submit then 'submitted' else 'draft' end, case when p_submit then now() end, p_submit and ist_now_time() > due)
    returning * into cur;
  else
    update daily_checkins set entries = clean, note = left(trim(coalesce(p_note,'')), 1000), no_work = coalesce(p_no_work,false), updated_at = now(),
      status = case when p_submit or status = 'submitted' then 'submitted' else 'draft' end,
      submitted_at = coalesce(submitted_at, case when p_submit then now() end),
      late = case when submitted_at is null and p_submit then ist_now_time() > due else late end,
      edits = edits + case when status = 'submitted' then 1 else 0 end
    where id = cur.id returning * into cur;
  end if;
  return checkin_row(cur);
end $$;

-- My check-ins (today and back to a date) + the due times
create or replace function my_checkins(p_from date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  return jsonb_build_object('today', ist_today(), 'now', ist_now_time(), 'role', app_role(),
    'workday', extract(isodow from ist_today())::int = any(array(select unnest(work_days) from arena_settings where id = 1)),
    'off', exists (select 1 from arena_days_off o where o.day = ist_today() and (o.person is null or o.person = auth.uid())),
    'settings', (select jsonb_build_object('am_due', am_due, 'pm_due', pm_due, 'lead_due', lead_due) from work_settings where id = 1),
    'items', (select coalesce(jsonb_agg(checkin_row(c) order by c.day desc, c.slot), '[]'::jsonb) from daily_checkins c
              where c.person = auth.uid() and c.day >= coalesce(p_from, ist_today() - 14)));
end $$;

-- Management view for one day: each designer the caller may see, with both slots
create or replace function checkins_for(p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := coalesce(p_day, ist_today());
begin
  if not app_is('owner','head','lead') then raise exception 'Not allowed'; end if;
  return jsonb_build_object('day', d, 'settings', (select jsonb_build_object('am_due', am_due, 'pm_due', pm_due) from work_settings where id = 1),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('person', p.id, 'name', p.name, 'team', p.team,
        'am', (select checkin_row(c) from daily_checkins c where c.person = p.id and c.day = d and c.slot = 'am'),
        'pm', (select checkin_row(c) from daily_checkins c where c.person = p.id and c.day = d and c.slot = 'pm'),
        'workday', extract(isodow from d)::int = any(array(select unnest(work_days) from arena_settings where id = 1)),
        'off', exists (select 1 from arena_days_off o where o.day = d and (o.person is null or o.person = p.id))) order by p.team, p.name), '[]'::jsonb)
      from profiles p where p.active and p.role = 'designer' and can_see_checkins(p.id)));
end $$;

-- Team Lead daily report. Counts are worked out from the CRM, not typed.
create or replace function team_report_counts(p_lead uuid) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'active', (select count(*) from projects where lead_id = p_lead and stage not in ('delivered','closed','hold','cancelled')),
    'unassigned', (select count(*) from projects where lead_id = p_lead and designer_id is null and meeting_at is not null and stage not in ('delivered','closed','hold','cancelled')),
    'in_review', (select count(*) from projects where lead_id = p_lead and stage = 'withclient'),
    'reports_today', (select count(*) from work_reports w join projects p on p.id = w.project_id where p.lead_id = p_lead and w.day = ist_today()),
    'delivered_today', (select count(*) from project_log l join projects p on p.id = l.project_id where p.lead_id = p_lead and l.type = 'STAGE' and l.stage = 'delivered' and (l.at at time zone 'Asia/Kolkata')::date = ist_today()))
$$;

create or replace function team_report_row(r team_reports) returns jsonb language sql stable as $$
  select case when r.id is null then null else to_jsonb(r) || jsonb_build_object('lead_name', (select name from profiles where id = r.lead)) end
$$;

create or replace function save_team_report(p jsonb, p_submit boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := ist_today(); cur team_reports; due time; t text;
begin
  if not app_is('lead') then raise exception 'Only Team Leads post the team report'; end if;
  if p_submit and length(trim(coalesce(p->>'achievements','') || coalesce(p->>'deliverables',''))) < 5 then raise exception 'Write what the team achieved or delivered today'; end if;
  select team into t from profiles where id = me;
  select lead_due into due from work_settings where id = 1;
  select * into cur from team_reports where lead = me and day = d;
  if cur.id is null then
    insert into team_reports(lead, day, team, achievements, deliverables, issues, delays, blockers, support, tomorrow, counts, status, submitted_at, late)
    values (me, d, coalesce(t,''), left(coalesce(p->>'achievements',''),2000), left(coalesce(p->>'deliverables',''),2000), left(coalesce(p->>'issues',''),2000),
            left(coalesce(p->>'delays',''),2000), left(coalesce(p->>'blockers',''),2000), left(coalesce(p->>'support',''),2000), left(coalesce(p->>'tomorrow',''),2000),
            team_report_counts(me), case when p_submit then 'submitted' else 'draft' end, case when p_submit then now() end, p_submit and ist_now_time() > due)
    returning * into cur;
  else
    update team_reports set achievements = left(coalesce(p->>'achievements',''),2000), deliverables = left(coalesce(p->>'deliverables',''),2000),
      issues = left(coalesce(p->>'issues',''),2000), delays = left(coalesce(p->>'delays',''),2000), blockers = left(coalesce(p->>'blockers',''),2000),
      support = left(coalesce(p->>'support',''),2000), tomorrow = left(coalesce(p->>'tomorrow',''),2000), counts = team_report_counts(me), updated_at = now(),
      status = case when p_submit or status = 'submitted' then 'submitted' else 'draft' end,
      submitted_at = coalesce(submitted_at, case when p_submit then now() end),
      late = case when submitted_at is null and p_submit then ist_now_time() > due else late end,
      edits = edits + case when status = 'submitted' then 1 else 0 end
    where id = cur.id returning * into cur;
  end if;
  return team_report_row(cur);
end $$;

-- Read team reports: the lead (own), Creative Head and Founder. The Client Manager and everyone else: refused.
create or replace function team_reports_list(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is('owner','head','lead') then raise exception 'Not allowed'; end if;
  return jsonb_build_object('today', ist_today(), 'counts_now', case when app_is('lead') then team_report_counts(auth.uid()) end,
    'items', (select coalesce(jsonb_agg(team_report_row(r) order by r.day desc, r.team), '[]'::jsonb) from team_reports r
              where r.day between coalesce(p_from, ist_today() - 14) and coalesce(p_to, ist_today())
                and (app_is('owner','head') or r.lead = auth.uid())
                and (r.status = 'submitted' or r.lead = auth.uid())));
end $$;

create or replace function work_settings_set(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner') then raise exception 'Only the Owner can change the report times'; end if;
  update work_settings set am_due = coalesce((p->>'am_due')::time, am_due), pm_due = coalesce((p->>'pm_due')::time, pm_due),
    lead_due = coalesce((p->>'lead_due')::time, lead_due), updated_at = now(), updated_by = auth.uid() where id = 1;
end $$;

do $$ declare f text; begin
  foreach f in array array['ist_today()','ist_now_time()','checkin_row(daily_checkins)','team_report_counts(uuid)','team_report_row(team_reports)'] loop
    execute 'revoke execute on function ' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['can_see_checkins(uuid)','save_checkin(text,jsonb,text,boolean,boolean)','my_checkins(date)','checkins_for(date)',
                           'save_team_report(jsonb,boolean)','team_reports_list(date,date)','work_settings_set(jsonb)'] loop
    execute 'revoke execute on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
