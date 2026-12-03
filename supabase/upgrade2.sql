-- UPGRADE 2: client checklist (Client Manager reminders), monthly project report, founder statistics, profile photo/name,
-- and HR cum Admin: attendance, leave, office cash book, salaries and monthly payroll.
-- Additive, safe to run more than once. Run after upgrade1.sql and arena.sql.
-- Money rules: client money = Owner + Client Manager (+ Creative Head sees amounts in the monthly report only, owner decision 3 Dec 2026);
-- salaries and the office cash book = Owner + HR. Everyone else: no amounts.

-- ================================================================ client checklist (what the Client Manager has done for each project)
create table if not exists client_checklist (
  project_id uuid not null references projects(id) on delete cascade,
  step       text not null,
  done_at    timestamptz not null default now(),
  done_by    uuid references profiles(id),
  note       text not null default '',
  primary key (project_id, step)
);
alter table client_checklist enable row level security;
drop policy if exists checklist_read on client_checklist;
create policy checklist_read on client_checklist for select to authenticated using (app_is('owner','crm'));
revoke insert, update, delete on client_checklist from anon, authenticated;
grant select on client_checklist to authenticated;

create or replace function checklist_mark(pid uuid, p_step text, p_done boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare lbl text := case p_step when 'welcome' then 'Welcome message sent' when 'agreement' then 'Agreement shared' when 'agreement_ok' then 'Agreement confirmed by the client'
  when 'call' then 'Kick-off call done' when 'shared' then 'Work shared with the client' when 'feedback' then 'Client feedback collected'
  when 'payment_ask' then 'Balance payment requested' when 'review' then 'Review requested' end;
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can do this'; end if;
  if lbl is null then raise exception 'Unknown checklist step'; end if;
  if not exists (select 1 from projects where id = pid) then raise exception 'Project not found'; end if;
  if p_done then
    insert into client_checklist(project_id, step, done_by, note) values (pid, p_step, auth.uid(), left(coalesce(trim(p_note),''), 300))
    on conflict (project_id, step) do update set note = excluded.note;
    perform log_(pid, 'NOTE', null, 'Checklist: ' || lbl || ' ✓' || case when coalesce(trim(p_note),'') <> '' then ' — ' || left(trim(p_note), 200) else '' end);
  else
    delete from client_checklist where project_id = pid and step = p_step;
    perform log_(pid, 'NOTE', null, 'Checklist: ' || lbl || ' un-ticked');
  end if;
end $$;

-- ================================================================ profile photo (and own display name)
create table if not exists profile_extra (
  person     uuid primary key references profiles(id) on delete cascade,
  avatar     text,                                   -- small image as a data URL (the app shrinks it to 128 px)
  updated_at timestamptz not null default now()
);
alter table profile_extra enable row level security;
drop policy if exists profile_extra_read on profile_extra;
create policy profile_extra_read on profile_extra for select to authenticated using (app_role() is not null);
revoke insert, update, delete on profile_extra from anon, authenticated;
grant select on profile_extra to authenticated;

create or replace function set_my_profile(p_name text, p_avatar text default null, p_clear_avatar boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  if p_name is not null then
    if length(trim(p_name)) < 2 or length(trim(p_name)) > 40 then raise exception 'Name must be 2 to 40 letters'; end if;
    update profiles set name = trim(p_name) where id = auth.uid();
  end if;
  if p_clear_avatar then
    delete from profile_extra where person = auth.uid();
  elsif p_avatar is not null then
    if p_avatar !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' then raise exception 'Use a JPG, PNG or WEBP picture'; end if;
    if length(p_avatar) > 90000 then raise exception 'Picture is too big'; end if;
    insert into profile_extra(person, avatar) values (auth.uid(), p_avatar)
    on conflict (person) do update set avatar = excluded.avatar, updated_at = now();
  end if;
end $$;

-- ================================================================ monthly project report
-- Completed = moved to Delivered or Closed during the month. Everyone sees their own scope;
-- Owner, Client Manager and Creative Head also see project value and paid / pending amounts; others only "Paid" / "Payment pending".
create or replace function monthly_report(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m0 date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date; m1 date; me uuid := auth.uid();
        money boolean := app_is('owner','crm','head'); t0 timestamptz; t1 timestamptz;
begin
  if not app_is('owner','crm','head','lead','designer') then raise exception 'Not allowed'; end if;
  m1 := (m0 + interval '1 month')::date; t0 := m0::timestamp at time zone 'Asia/Kolkata'; t1 := m1::timestamp at time zone 'Asia/Kolkata';
  return (with scope as (
      select p.* from projects p
      where coalesce((to_jsonb(p)->>'archived_at') is null, true) and (app_is('owner','crm','head') or (app_is('lead') and (p.lead_id = me or p.designer_id = me)) or (app_is('designer') and p.designer_id = me))),
    fin as (
      select s.id, coalesce(m.total, 0) total, coalesce((select sum(amount) from payments y where y.project_id = s.id), 0) paid
      from scope s left join project_money m on m.project_id = s.id),
    done as (
      select s.id, s.code, s.client, s.service, s.designer_id, s.stage, d.at done_at, f.total, f.paid
      from scope s join fin f on f.id = s.id
      cross join lateral (select min(l.at) at from project_log l where l.project_id = s.id and l.type = 'STAGE' and l.stage in ('delivered','closed') and l.at >= t0 and l.at < t1) d
      where d.at is not null and s.stage in ('delivered','closed')),   -- moved back to work later = not completed
    waiting as (
      select s.id, s.code, s.client, s.service, s.designer_id, s.stage_since, f.total, f.paid from scope s join fin f on f.id = s.id where s.stage = 'payment')
    select jsonb_build_object('month', m0, 'money', money,
      'people', (select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) from (
          select jsonb_build_object('name', coalesce(pr.name, 'Not assigned'), 'completed', count(*),
                 'value', case when money then sum(d.total) end, 'collected', case when money then sum(least(d.paid, d.total)) end,
                 'pending', case when money then sum(greatest(d.total - d.paid, 0)) end,
                 'payment_pending', count(*) filter (where d.total - d.paid > 0)) x
          from done d left join profiles pr on pr.id = d.designer_id group by pr.name) q),
      'completed', (select coalesce(jsonb_agg(jsonb_build_object('code', d.code, 'client', d.client, 'service', d.service, 'designer', (select name from profiles where id = d.designer_id),
            'done_at', d.done_at, 'stage', d.stage, 'status', case when d.total - d.paid > 0 then 'Payment pending' else 'Paid' end,
            'value', case when money then d.total end, 'paid', case when money then d.paid end, 'pending', case when money then greatest(d.total - d.paid, 0) end) order by d.done_at desc), '[]'::jsonb) from done d),
      'waiting_payment', (select coalesce(jsonb_agg(jsonb_build_object('code', w.code, 'client', w.client, 'service', w.service, 'designer', (select name from profiles where id = w.designer_id),
            'since', w.stage_since, 'value', case when money then w.total end, 'pending', case when money then greatest(w.total - w.paid, 0) end) order by w.stage_since), '[]'::jsonb) from waiting w))
  );
end $$;

-- ================================================================ founder statistics (for the dashboard tiles and the PDF)
create or replace function owner_stats(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f date := coalesce(p_from, date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date); t date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date);
        t0 timestamptz; t1 timestamptz; d date; c record; due int := 0; sub int := 0; ontime int := 0;
begin
  if not app_is('owner') then raise exception 'Only the Owner can see company statistics'; end if;
  t0 := f::timestamp at time zone 'Asia/Kolkata'; t1 := (t + 1)::timestamp at time zone 'Asia/Kolkata';
  for c in select id from profiles where active and role = 'designer' loop
    for d in select g::date from generate_series(f::timestamp, least(t, (now() at time zone 'Asia/Kolkata')::date)::timestamp, interval '1 day') g loop
      if not (extract(isodow from d)::int = any(array(select unnest(work_days) from arena_settings where id = 1))) then continue; end if;
      if exists (select 1 from arena_days_off o where o.day = d and (o.person is null or o.person = c.id)) then continue; end if;
      due := due + 2;
      sub := sub + (select count(*) from daily_checkins k where k.person = c.id and k.day = d and k.status = 'submitted');
      ontime := ontime + (select count(*) from daily_checkins k where k.person = c.id and k.day = d and k.status = 'submitted' and not k.late);
    end loop;
  end loop;
  return jsonb_build_object('from', f, 'to', t, 'generated_at', now(),
    'projects', jsonb_build_object(
      'by_stage', (select coalesce(jsonb_object_agg(stage, n), '{}'::jsonb) from (select stage, count(*) n from projects group by stage) s),
      'new', (select count(*) from projects where created_at >= t0 and created_at < t1),
      'new_value', (select coalesce(sum(m.total), 0) from projects p join project_money m on m.project_id = p.id where p.created_at >= t0 and p.created_at < t1),
      'delivered', (select count(distinct project_id) from project_log where type = 'STAGE' and stage in ('delivered','closed') and at >= t0 and at < t1),
      'active', (select count(*) from projects where stage not in ('delivered','closed','hold','cancelled')),
      'unassigned', (select count(*) from projects where designer_id is null and meeting_at is not null and stage not in ('delivered','closed','hold','cancelled')),
      'discovery_pending', (select count(*) from projects where meeting_at is null and stage not in ('delivered','closed','hold','cancelled'))),
    'money', jsonb_build_object(
      'collected', (select coalesce(sum(amount), 0) from payments where at >= t0 and at < t1),
      'outstanding', (select coalesce(sum(greatest(m.total - coalesce((select sum(amount) from payments y where y.project_id = p.id), 0), 0)), 0)
                      from projects p join project_money m on m.project_id = p.id where p.stage <> 'cancelled')),
    'leads', jsonb_build_object(
      'received', (select count(*) from leads where received_at >= t0 and received_at < t1),
      'won', (select count(*) from lead_events where type = 'outcome' and note = 'won' and at >= t0 and at < t1),
      'lost', (select count(*) from lead_events where type = 'outcome' and note = 'lost' and at >= t0 and at < t1),
      'quotes', (select count(*) from quotes where created_at >= t0 and created_at < t1),
      'not_called', (select count(*) from leads l where l.status not in ('won','lost') and not exists (select 1 from lead_events e where e.lead_id = l.id and e.type = 'call')),
      'no_whatsapp', (select count(*) from leads l where l.status not in ('won','lost') and not exists (select 1 from lead_events e where e.lead_id = l.id and e.type = 'whatsapp')),
      'quote_no_reply', (select count(*) from leads l where l.status = 'quote_sent' and coalesce((select max(at) from lead_events e where e.lead_id = l.id), l.received_at) < now() - interval '3 days')),
    'reporting', jsonb_build_object('checkins_due', due, 'checkins_submitted', sub, 'checkins_on_time', ontime,
      'team_reports', (select count(*) from team_reports where status = 'submitted' and day between f and t)),
    'designers', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.name, 'completed', x.n) order by x.n desc), '[]'::jsonb)
                  from (select p.designer_id, count(distinct l.project_id) n from project_log l join projects p on p.id = l.project_id
                        where l.type = 'STAGE' and l.stage in ('delivered','closed') and l.at >= t0 and l.at < t1 and p.designer_id is not null group by p.designer_id) x
                  join profiles pr on pr.id = x.designer_id));
end $$;

-- ================================================================ HR cum Admin
create table if not exists hr_settings (
  id             int primary key default 1 check (id = 1),
  office_start   time not null default '09:30',
  grace_min      int  not null default 10,          -- minutes after the start before it counts as late
  late_deduction numeric not null default 0,        -- rupees cut per late day (0 = none)
  paid_leaves    numeric not null default 1         -- paid leave days per month
);
insert into hr_settings(id) values (1) on conflict (id) do nothing;

create table if not exists attendance (
  person     uuid not null references profiles(id) on delete cascade,
  day        date not null,
  status     text not null check (status in ('present','absent','half_day','leave','holiday','wfh')),
  in_time    time,
  out_time   time,
  note       text not null default '',
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (person, day)
);
create table if not exists hr_leaves (
  id         bigserial primary key,
  person     uuid not null references profiles(id) on delete cascade,
  from_day   date not null,
  to_day     date not null,
  kind       text not null check (kind in ('casual','sick','paid','unpaid')),
  note       text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  check (to_day >= from_day)
);
create table if not exists staff_pay (
  person         uuid primary key references profiles(id) on delete cascade,
  monthly_salary numeric not null default 0 check (monthly_salary >= 0),
  updated_by     uuid,
  updated_at     timestamptz not null default now()
);
create table if not exists payroll (
  id           bigserial primary key,
  person       uuid not null references profiles(id) on delete cascade,
  month        date not null,
  base         numeric not null default 0,
  working_days int not null default 0,
  present      numeric not null default 0,
  absent       numeric not null default 0,
  leave_days   numeric not null default 0,
  unpaid_days  numeric not null default 0,
  late_count   int not null default 0,
  deduction    numeric not null default 0,
  adjustment   numeric not null default 0,
  net          numeric not null default 0,
  status       text not null default 'draft' check (status in ('draft','paid')),
  note         text not null default '',
  paid_at      timestamptz,
  updated_at   timestamptz not null default now(),
  unique (person, month)
);
create table if not exists cashbook (
  id         bigserial primary key,
  day        date not null,
  direction  text not null check (direction in ('in','out')),
  category   text not null,
  amount     numeric not null check (amount > 0),
  mode       text not null default 'cash' check (mode in ('cash','bank','upi')),
  note       text not null default '',
  entered_by uuid,
  created_at timestamptz not null default now(),
  removed    boolean not null default false,
  removed_by uuid,
  removed_at timestamptz,
  removed_reason text not null default ''
);
alter table hr_settings enable row level security; alter table attendance enable row level security; alter table hr_leaves enable row level security;
alter table staff_pay enable row level security; alter table payroll enable row level security; alter table cashbook enable row level security;
revoke all on hr_settings, attendance, hr_leaves, staff_pay, payroll, cashbook from anon, authenticated;

create or replace function hr_ok() returns void language plpgsql stable security definer set search_path = public as $$
begin if not app_is('owner','hr') then raise exception 'Only HR or the Owner can do this'; end if; end $$;

-- attendance for one day: every active staff member except the founder
create or replace function hr_attendance(p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date);
begin
  perform hr_ok();
  return jsonb_build_object('day', d, 'settings', (select to_jsonb(s) from hr_settings s where id = 1),
    'workday', extract(isodow from d)::int = any(array(select unnest(work_days) from arena_settings where id = 1)),
    'holiday', (select note from arena_days_off where day = d and person is null limit 1),
    'holidays', (select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'note', o.note) order by o.day), '[]'::jsonb) from arena_days_off o where o.person is null and o.day >= d - 30),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('person', p.id, 'name', p.name, 'role', p.role, 'team', p.team,
        'status', a.status, 'in_time', a.in_time, 'out_time', a.out_time, 'note', a.note,
        'late', a.in_time is not null and a.in_time > (select office_start + make_interval(mins => grace_min) from hr_settings where id = 1),
        'on_leave', exists (select 1 from hr_leaves l where l.person = p.id and d between l.from_day and l.to_day)) order by p.role, p.name), '[]'::jsonb)
      from profiles p left join attendance a on a.person = p.id and a.day = d where p.active and p.role <> 'owner' and p.username not like '%.sales'));   -- the founder's own sales login is not staff
end $$;

create or replace function hr_attendance_set(p_person uuid, p_day date, p_status text, p_in time default null, p_out time default null, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  perform hr_ok();
  if p_status is null then delete from attendance where person = p_person and day = p_day; return; end if;
  if p_status not in ('present','absent','half_day','leave','holiday','wfh') then raise exception 'Unknown status'; end if;
  if p_in is not null and p_out is not null and p_out < p_in then raise exception 'Out time is before in time'; end if;
  insert into attendance(person, day, status, in_time, out_time, note, updated_by) values (p_person, p_day, p_status, p_in, p_out, left(coalesce(p_note,''),200), auth.uid())
  on conflict (person, day) do update set status = excluded.status, in_time = excluded.in_time, out_time = excluded.out_time, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- leave: also marks the days as days off, so check-ins are excused and Arena streaks are not broken
create or replace function hr_leave_add(p_person uuid, p_from date, p_to date, p_kind text, p_note text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare lid bigint; d date;
begin
  perform hr_ok();
  if p_to < p_from then raise exception 'The end date is before the start date'; end if;
  if p_to - p_from > 60 then raise exception 'Leave is longer than 60 days'; end if;
  insert into hr_leaves(person, from_day, to_day, kind, note, created_by) values (p_person, p_from, p_to, p_kind, left(coalesce(p_note,''),200), auth.uid()) returning id into lid;
  for d in select g::date from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g loop
    insert into arena_days_off(day, person, note, created_by) values (d, p_person, 'Leave', auth.uid()) on conflict do nothing;
    insert into attendance(person, day, status, note, updated_by) values (p_person, d, 'leave', p_kind, auth.uid())
    on conflict (person, day) do update set status = 'leave', note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  end loop;
  return lid;
end $$;

create or replace function hr_leave_remove(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare l hr_leaves;
begin
  perform hr_ok();
  select * into l from hr_leaves where id = p_id; if l.id is null then raise exception 'Leave not found'; end if;
  delete from arena_days_off where person = l.person and day between l.from_day and l.to_day and note = 'Leave';
  delete from attendance where person = l.person and day between l.from_day and l.to_day and status = 'leave';
  delete from hr_leaves where id = p_id;
end $$;

create or replace function hr_leaves_list(p_from date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform hr_ok();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', p.name, 'person', l.person, 'from_day', l.from_day, 'to_day', l.to_day, 'kind', l.kind, 'note', l.note) order by l.from_day desc), '[]'::jsonb)
          from hr_leaves l join profiles p on p.id = l.person where l.to_day >= coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date - 60));
end $$;

create or replace function hr_settings_set(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform hr_ok();
  update hr_settings set office_start = coalesce((p->>'office_start')::time, office_start), grace_min = coalesce((p->>'grace_min')::int, grace_min),
    late_deduction = coalesce((p->>'late_deduction')::numeric, late_deduction), paid_leaves = coalesce((p->>'paid_leaves')::numeric, paid_leaves) where id = 1;
end $$;

create or replace function hr_pay_set(p_person uuid, p_salary numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform hr_ok();
  if p_salary is null or p_salary < 0 then raise exception 'Salary must be zero or more'; end if;
  insert into staff_pay(person, monthly_salary, updated_by) values (p_person, p_salary, auth.uid())
  on conflict (person) do update set monthly_salary = excluded.monthly_salary, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- work out a draft payslip from attendance (paid rows are never changed)
create or replace function hr_payroll_calc(p_person uuid, p_month date) returns void language plpgsql as $$
declare m0 date := date_trunc('month', p_month)::date; m1 date; s hr_settings; base numeric; wd int; pres numeric; absn numeric; lv numeric; unpaid numeric; late int; ded numeric; adj numeric;
begin
  m1 := (m0 + interval '1 month')::date;
  select * into s from hr_settings where id = 1;
  select coalesce(monthly_salary, 0) into base from staff_pay where person = p_person; base := coalesce(base, 0);
  select count(*) into wd from generate_series(m0::timestamp, (m1 - 1)::timestamp, interval '1 day') g
   where extract(isodow from g)::int = any(array(select unnest(work_days) from arena_settings where id = 1))
     and not exists (select 1 from arena_days_off o where o.day = g::date and o.person is null);
  select coalesce(sum(case when status in ('present','wfh') then 1 when status = 'half_day' then 0.5 else 0 end), 0),
         coalesce(sum(case when status = 'absent' then 1 when status = 'half_day' then 0.5 else 0 end), 0),
         coalesce(sum(case when status = 'leave' then 1 else 0 end), 0),
         count(*) filter (where in_time is not null and in_time > s.office_start + make_interval(mins => s.grace_min))
    into pres, absn, lv, late from attendance where person = p_person and day >= m0 and day < m1;
  unpaid := absn + greatest(lv - s.paid_leaves, 0);
  ded := round(case when wd > 0 then base / wd * unpaid else 0 end + late * s.late_deduction);
  select adjustment into adj from payroll where person = p_person and month = m0; adj := coalesce(adj, 0);
  insert into payroll(person, month, base, working_days, present, absent, leave_days, unpaid_days, late_count, deduction, adjustment, net)
  values (p_person, m0, base, wd, pres, absn, lv, unpaid, late, ded, adj, greatest(base - ded + adj, 0))
  on conflict (person, month) do update set base = excluded.base, working_days = excluded.working_days, present = excluded.present, absent = excluded.absent,
    leave_days = excluded.leave_days, unpaid_days = excluded.unpaid_days, late_count = excluded.late_count, deduction = excluded.deduction,
    net = greatest(excluded.base - excluded.deduction + payroll.adjustment, 0), updated_at = now()
  where payroll.status = 'draft';
end $$;

create or replace function hr_payroll(p_month date default null, p_recalc boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m0 date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date; c record;
begin
  perform hr_ok();
  if p_recalc then for c in select id from profiles where active and role <> 'owner' and username not like '%.sales' loop perform hr_payroll_calc(c.id, m0); end loop; end if;
  return jsonb_build_object('month', m0, 'settings', (select to_jsonb(s) from hr_settings s where id = 1),
    'rows', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('name', p.name, 'role', p.role, 'salary', coalesce(sp.monthly_salary, 0)) order by p.role, p.name), '[]'::jsonb)
             from payroll r join profiles p on p.id = r.person left join staff_pay sp on sp.person = r.person where r.month = m0),
    'total', (select coalesce(sum(net), 0) from payroll where month = m0));
end $$;

create or replace function hr_payroll_set(p_id bigint, p_adjustment numeric, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  perform hr_ok();
  update payroll set adjustment = coalesce(p_adjustment, 0), note = left(coalesce(p_note,''), 300), net = greatest(base - deduction + coalesce(p_adjustment, 0), 0), updated_at = now()
  where id = p_id and status = 'draft';
  if not found then raise exception 'Only a draft payslip can be changed'; end if;
end $$;

create or replace function hr_payroll_pay(p_id bigint, p_mode text default 'bank') returns void
language plpgsql security definer set search_path = public as $$
declare r payroll; nm text;
begin
  perform hr_ok();
  select * into r from payroll where id = p_id for update;
  if r.id is null or r.status <> 'draft' then raise exception 'This payslip is already paid'; end if;
  update payroll set status = 'paid', paid_at = now(), updated_at = now() where id = p_id;
  select name into nm from profiles where id = r.person;
  if r.net > 0 then
    insert into cashbook(day, direction, category, amount, mode, note, entered_by)
    values ((now() at time zone 'Asia/Kolkata')::date, 'out', 'Salary', r.net, coalesce(nullif(p_mode,''),'bank'), 'Salary ' || to_char(r.month, 'Mon YYYY') || ' — ' || nm, auth.uid());
  end if;
end $$;

-- office cash book (cash in / cash out); a mistake is removed with a reason, never deleted
create or replace function hr_cash_add(p_day date, p_direction text, p_category text, p_amount numeric, p_mode text default 'cash', p_note text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare cid bigint;
begin
  perform hr_ok();
  if p_direction not in ('in','out') then raise exception 'Choose cash in or cash out'; end if;
  if coalesce(trim(p_category),'') = '' then raise exception 'Choose a category'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount'; end if;
  insert into cashbook(day, direction, category, amount, mode, note, entered_by)
  values (coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date), p_direction, left(trim(p_category), 40), p_amount, coalesce(nullif(p_mode,''),'cash'), left(coalesce(p_note,''), 300), auth.uid())
  returning id into cid;
  return cid;
end $$;

create or replace function hr_cash_remove(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform hr_ok();
  if coalesce(trim(p_reason),'') = '' then raise exception 'Write why this entry is removed'; end if;
  update cashbook set removed = true, removed_by = auth.uid(), removed_at = now(), removed_reason = left(trim(p_reason), 200) where id = p_id and not removed;
end $$;

create or replace function hr_cash_list(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m0 date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date; m1 date;
begin
  perform hr_ok();
  m1 := (m0 + interval '1 month')::date;
  return jsonb_build_object('month', m0,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'day', c.day, 'direction', c.direction, 'category', c.category, 'amount', c.amount, 'mode', c.mode,
               'note', c.note, 'by', p.name, 'removed', c.removed, 'removed_reason', c.removed_reason) order by c.day desc, c.id desc), '[]'::jsonb)
              from cashbook c left join profiles p on p.id = c.entered_by where c.day >= m0 and c.day < m1),
    'cash_in', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'in' and day >= m0 and day < m1),
    'cash_out', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'out' and day >= m0 and day < m1),
    'by_category', (select coalesce(jsonb_object_agg(category, s), '{}'::jsonb) from (select category, sum(amount) s from cashbook where not removed and direction = 'out' and day >= m0 and day < m1 group by category) x));
end $$;

-- ================================================================ lock-down
do $$ declare f text; begin
  foreach f in array array['hr_payroll_calc(uuid,date)'] loop
    execute 'revoke execute on function ' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['checklist_mark(uuid,text,boolean,text)','set_my_profile(text,text,boolean)','monthly_report(date)','owner_stats(date,date)','hr_ok()',
    'hr_attendance(date)','hr_attendance_set(uuid,date,text,time,time,text)','hr_leave_add(uuid,date,date,text,text)','hr_leave_remove(bigint)','hr_leaves_list(date)',
    'hr_settings_set(jsonb)','hr_pay_set(uuid,numeric)','hr_payroll(date,boolean)','hr_payroll_set(bigint,numeric,text)','hr_payroll_pay(bigint,text)',
    'hr_cash_add(date,text,text,numeric,text,text)','hr_cash_remove(bigint,text)','hr_cash_list(date)'] loop
    execute 'revoke execute on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
