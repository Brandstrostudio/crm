-- Upgrade 4 (Dec 2026): bring in the old Google Sheets (client trackers, office account, attendance, work reports)
-- and let the responsible people confirm what the sheets and the CRM disagree on ("Please confirm" checks).
-- Needs upgrade3.sql. Safe to re-run. The data itself is NOT in this file (it holds client names and money);
-- it is generated separately and applied once, after the Founder's OK.

-- ================================================================ cash book: imported lines keep their sheet line, client receipts counted once
alter table cashbook add column if not exists src text;
create unique index if not exists cashbook_src on cashbook(src) where src is not null;

-- ================================================================ archive of the old sheets (work reports, attendance of people without a login, brief forms)
create table if not exists sheet_archive (
  id          bigserial primary key,
  kind        text not null check (kind in ('work','attendance','brief_form')),
  person      uuid references profiles(id) on delete set null,
  person_name text not null default '',
  month       date,
  day         date,
  project_id  uuid references projects(id) on delete set null,
  data        jsonb not null default '{}'::jsonb,
  src         text unique
);
create index if not exists sheet_archive_person on sheet_archive(person, day);
create index if not exists sheet_archive_project on sheet_archive(project_id);
alter table sheet_archive enable row level security;
revoke all on sheet_archive from anon, authenticated;

-- what an import run did (shown to the Founder)
create table if not exists import_runs (
  id      text primary key,
  at      timestamptz not null default now(),
  summary jsonb not null default '{}'::jsonb
);
alter table import_runs enable row level security;
revoke all on import_runs from anon, authenticated;

-- ================================================================ "Please confirm" checks
-- choices: [{key, label, hint, actions:[{op, ...}]}]; ops are a fixed list, run by data_check_answer.
create table if not exists data_checks (
  id           bigserial primary key,
  key          text unique not null,
  batch        text not null default '',
  area         text not null default 'client',        -- client / payment / staff / cash
  role         text not null check (role in ('owner','crm','head','hr')),
  project_id   uuid references projects(id) on delete cascade,
  title        text not null,
  detail       text not null default '',
  facts        jsonb not null default '[]'::jsonb,     -- [{label, sheet, crm}]
  choices      jsonb not null default '[]'::jsonb,
  recommended  text,
  status       text not null default 'open' check (status in ('open','done')),
  answer       text,
  answer_label text,
  answer_note  text not null default '',
  answered_by  uuid references profiles(id),
  answered_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists data_checks_open on data_checks(role, status);
alter table data_checks enable row level security;
revoke all on data_checks from anon, authenticated;

-- one action from a check's chosen answer. Internal (not callable by users).
create or replace function data_check_do(a jsonb, c data_checks) returns text
language plpgsql security definer set search_path = public as $$
declare op text := a->>'op'; pid uuid := nullif(a->>'project', '')::uuid; pay payments; pr projects; rid bigint;
        tag text := ' (confirmed by ' || coalesce(app_name(), 'Founder') || ', check #' || c.id || ')';
begin
  if pid is not null then select * into pr from projects where id = pid; if pr.id is null then return 'project not found'; end if; end if;
  if op = 'add_payment' then
    insert into payments(project_id, at, amount, kind, note, who)
    values (pid, coalesce((a->>'at')::timestamptz, now()), (a->>'amount')::numeric, coalesce(a->>'kind', 'payment'), left(coalesce(a->>'note', '') || tag, 300), null);
    insert into project_log(project_id, who, type, stage, note) values (pid, auth.uid(), 'NOTE', null, 'Payment Rs ' || (a->>'amount') || ' added from the old sheet' || tag);
  elsif op = 'remove_payment' then
    select * into pay from payments where id = (a->>'payment')::bigint;
    if pay.id is null then return 'payment already gone'; end if;
    delete from payments where id = pay.id;
    perform arena_reverse('pay:' || pay.id, 'Duplicate payment removed');
    insert into project_log(project_id, who, type, stage, note) values (pay.project_id, auth.uid(), 'NOTE', null,
      'Removed payment Rs ' || pay.amount || ' of ' || to_char(pay.at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || ' (entered twice)' || tag);
  elsif op = 'set_total' then
    insert into project_money(project_id, total) values (pid, (a->>'total')::numeric) on conflict (project_id) do update set total = excluded.total;
    insert into project_log(project_id, who, type, stage, note) values (pid, auth.uid(), 'NOTE', null, 'Project value set to Rs ' || (a->>'total') || tag);
  elsif op = 'set_stage' then
    if pr.stage = a->>'stage' then return 'already'; end if;
    update projects set stage = a->>'stage', stage_since = now() where id = pid;
    -- who is left empty on purpose: confirming old data earns no Arena points
    insert into project_log(project_id, who, type, stage, note) values (pid, null, 'STAGE', a->>'stage', 'Stage set from the old sheet' || tag);
  elsif op = 'delete_project' then
    if pr.archived_at is not null then return 'already deleted'; end if;
    if app_is('owner') then
      update projects set archived_at = now(), archived_reason = left(coalesce(a->>'reason', 'Duplicate'), 300) where id = pid;
      insert into project_log(project_id, who, type, stage, note) values (pid, auth.uid(), 'NOTE', null, 'Archived: ' || coalesce(a->>'reason', 'duplicate') || tag);
    elsif not exists (select 1 from delete_requests where project_id = pid and status = 'pending') then
      rid := request_delete(pid, coalesce(a->>'reason', 'Duplicate of another project') || ' (from the sheet check #' || c.id || ')');
    end if;
  elsif op = 'set_salary' then
    insert into staff_pay(person, monthly_salary, updated_by) values ((a->>'person')::uuid, (a->>'amount')::numeric, auth.uid())
    on conflict (person) do update set monthly_salary = excluded.monthly_salary, updated_by = excluded.updated_by, updated_at = now();
  elsif op = 'note' then
    if pid is not null then insert into project_log(project_id, who, type, stage, note) values (pid, auth.uid(), 'NOTE', null, left(coalesce(a->>'text', ''), 250) || tag); end if;
  else
    raise exception 'Unknown action %', op;
  end if;
  return 'ok';
end $$;

create or replace function data_check_json(c data_checks) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'area', c.area, 'role', c.role, 'project_id', c.project_id, 'code', p.code, 'client', p.client, 'title', c.title, 'detail', c.detail,
    'facts', c.facts, 'choices', (select coalesce(jsonb_agg(jsonb_build_object('key', x->>'key', 'label', x->>'label', 'hint', coalesce(x->>'hint', ''))), '[]'::jsonb) from jsonb_array_elements(c.choices) x),
    'recommended', c.recommended, 'status', c.status, 'answer_label', c.answer_label, 'answer_note', c.answer_note,
    'answered_by', (select name from profiles where id = c.answered_by), 'answered_at', c.answered_at)
  from (select 1) one left join projects p on p.id = c.project_id
$$;

-- my open checks (the Founder sees every role's)
create or replace function data_checks_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text := app_role();
begin
  if r is null or r not in ('owner','crm','head','hr') then return jsonb_build_object('open', '[]'::jsonb, 'done', 0, 'total', 0); end if;
  return jsonb_build_object(
    'open', (select coalesce(jsonb_agg(data_check_json(c) order by c.role, c.id), '[]'::jsonb) from data_checks c where c.status = 'open' and (r = 'owner' or c.role = r)),
    'done', (select count(*) from data_checks c where c.status = 'done' and (r = 'owner' or c.role = r)),
    'total', (select count(*) from data_checks c where r = 'owner' or c.role = r));
end $$;

-- the Founder's overview: what the import did, progress per role, answers given
create or replace function data_checks_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is('owner') then raise exception 'Only the Founder can see the import overview'; end if;
  return jsonb_build_object(
    'runs', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'summary', summary) order by at desc), '[]'::jsonb) from import_runs),
    'by_role', (select coalesce(jsonb_object_agg(role, jsonb_build_object('open', o, 'done', d)), '{}'::jsonb)
                from (select role, count(*) filter (where status = 'open') o, count(*) filter (where status = 'done') d from data_checks group by role) x),
    'answered', (select coalesce(jsonb_agg(data_check_json(c) order by c.answered_at desc), '[]'::jsonb) from (select * from data_checks where status = 'done' order by answered_at desc limit 60) c));
end $$;

create or replace function data_check_answer(p_id bigint, p_choice text, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare c data_checks; ch jsonb; a jsonb; res text; out jsonb := '[]'::jsonb;
begin
  select * into c from data_checks where id = p_id for update;
  if c.id is null then raise exception 'Check not found'; end if;
  if not (app_is('owner') or app_role() = c.role) then raise exception 'This check is for someone else'; end if;
  if c.status <> 'open' then raise exception 'Already answered by %', coalesce((select name from profiles where id = c.answered_by), 'someone'); end if;
  select x into ch from jsonb_array_elements(c.choices) x where x->>'key' = p_choice;
  if ch is null then raise exception 'Pick one of the answers'; end if;
  for a in select * from jsonb_array_elements(coalesce(ch->'actions', '[]'::jsonb)) loop
    res := data_check_do(a, c); out := out || to_jsonb(res);
  end loop;
  update data_checks set status = 'done', answer = p_choice, answer_label = ch->>'label', answer_note = left(coalesce(trim(p_note), ''), 300),
    answered_by = auth.uid(), answered_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'results', out);
end $$;

-- one alert per person: "N items from the old sheets to confirm". Internal.
create or replace function data_checks_notify(p_batch text) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select role, count(*) n from data_checks where status = 'open' and batch = p_batch group by role loop
    perform notify_roles(array[r.role], 'check', 'Please confirm ' || r.n || ' item(s) from the old sheets',
      'The sheets and the CRM did not agree on these. Open the Arena page and pick the right answer.', null, 'arena', 'warn', 'checks:' || p_batch || ':' || r.role);
  end loop;
end $$;

-- ================================================================ old work reports / brief forms, for a person or a project
create or replace function sheet_history(p_person uuid default null, p_project uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text := app_role();
begin
  if r is null then raise exception 'Not allowed'; end if;
  if p_project is not null then
    if not can_see_project(p_project) then raise exception 'Not allowed'; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'name', coalesce(p.name, s.person_name), 'day', s.day, 'month', s.month, 'data', s.data) order by s.kind, s.day nulls last, s.id), '[]'::jsonb)
            from sheet_archive s left join profiles p on p.id = s.person
            where s.project_id = p_project and (s.kind = 'work' or (s.kind = 'brief_form' and r in ('owner','crm','head','lead'))));
  end if;
  if p_person is null then p_person := auth.uid(); end if;
  if not (p_person = auth.uid() or r in ('owner','head','lead','hr')) then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'day', s.day, 'month', s.month, 'data', s.data, 'code', pj.code, 'client', pj.client, 'project_id', s.project_id) order by s.month desc, s.day desc nulls last, s.id desc), '[]'::jsonb)
          from sheet_archive s left join projects pj on pj.id = s.project_id where s.person = p_person and s.kind = 'work');
end $$;

-- ================================================================ HR cash book v2: account balance, imported lines marked
create or replace function hr_cash_list(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m0 date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date; m1 date;
begin
  perform hr_ok();
  m1 := (m0 + interval '1 month')::date;
  return jsonb_build_object('month', m0,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'day', c.day, 'direction', c.direction, 'category', c.category, 'amount', c.amount, 'mode', c.mode,
               'note', c.note, 'by', coalesce(p.name, case when c.src is not null then 'old sheet' end), 'removed', c.removed, 'removed_reason', c.removed_reason) order by c.day desc, c.id desc), '[]'::jsonb)
              from cashbook c left join profiles p on p.id = c.entered_by where c.day >= m0 and c.day < m1),
    'cash_in', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'in' and day >= m0 and day < m1),
    'cash_out', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'out' and day >= m0 and day < m1),
    'opening', (select coalesce(sum(case when direction = 'in' then amount else -amount end), 0) from cashbook where not removed and day < m0),
    'balance', (select coalesce(sum(case when direction = 'in' then amount else -amount end), 0) from cashbook where not removed and day < m1),
    'by_category', (select coalesce(jsonb_object_agg(category, s), '{}'::jsonb) from (select category, sum(amount) s from cashbook where not removed and direction = 'out' and day >= m0 and day < m1 group by category) x));
end $$;

grant execute on function data_checks_mine(), data_checks_overview(), data_check_answer(bigint, text, text), sheet_history(uuid, uuid), hr_cash_list(date) to authenticated;
revoke execute on function data_checks_mine(), data_checks_overview(), data_check_answer(bigint, text, text), sheet_history(uuid, uuid) from public, anon;
revoke execute on function data_check_do(jsonb, data_checks), data_check_json(data_checks), data_checks_notify(text) from public, anon, authenticated;

-- ================================================================ accounts: client receipts in the cash book are not "other income" (already counted from payments)
create or replace function hr_accounts(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f date := coalesce(p_from, date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date); t date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date); t0 timestamptz; t1 timestamptz;
begin
  if not app_is('owner','hr') then raise exception 'Only HR or the Owner can see the accounts'; end if;
  t0 := f::timestamp at time zone 'Asia/Kolkata'; t1 := (t + 1)::timestamp at time zone 'Asia/Kolkata';
  return jsonb_build_object('from', f, 'to', t,
    'client_income', (select coalesce(sum(amount), 0) from payments where at >= t0 and at < t1),
    'other_income', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'in' and category <> 'Client payment' and day between f and t),
    'expenses', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'out' and day between f and t),
    'salaries', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'out' and category = 'Salary' and day between f and t),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('at', y.at, 'amount', y.amount, 'kind', y.kind, 'code', p.code, 'client', p.client) order by y.at desc), '[]'::jsonb)
                 from payments y join projects p on p.id = y.project_id where y.at >= t0 and y.at < t1),
    'receivables', (select coalesce(jsonb_agg(x order by (x->>'balance')::numeric desc), '[]'::jsonb) from (
                     select jsonb_build_object('code', p.code, 'client', p.client, 'stage', p.stage, 'total', m.total, 'paid', coalesce(s.paid, 0), 'balance', m.total - coalesce(s.paid, 0)) x
                     from projects p join project_money m on m.project_id = p.id left join (select project_id, sum(amount) paid from payments group by project_id) s on s.project_id = p.id
                     where p.archived_at is null and p.stage not in ('cancelled') and m.total - coalesce(s.paid, 0) > 0) q),
    'expense_by_category', (select coalesce(jsonb_object_agg(category, s), '{}'::jsonb) from (select category, sum(amount) s from cashbook where not removed and direction = 'out' and day between f and t group by category) c),
    'account_balance', (select coalesce(sum(case when direction = 'in' then amount else -amount end), 0) from cashbook where not removed and day <= t));
end $$;

create or replace function owner_stats(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f date := coalesce(p_from, date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date); t date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date);
        t0 timestamptz; t1 timestamptz; d date; c record; due int := 0; sub int := 0; ontime int := 0; base jsonb; days int;
begin
  if not app_is('owner') then raise exception 'Only the Owner can see company statistics'; end if;
  if t < f then raise exception 'The end date is before the start date'; end if;
  t0 := f::timestamp at time zone 'Asia/Kolkata'; t1 := (t + 1)::timestamp at time zone 'Asia/Kolkata'; days := t - f + 1;
  for c in select id from profiles where active and role = 'designer' loop
    for d in select g::date from generate_series(f::timestamp, least(t, (now() at time zone 'Asia/Kolkata')::date)::timestamp, interval '1 day') g loop
      if not (extract(isodow from d)::int = any(array(select unnest(work_days) from arena_settings where id = 1))) then continue; end if;
      if exists (select 1 from arena_days_off o where o.day = d and (o.person is null or o.person = c.id)) then continue; end if;
      due := due + 2;
      sub := sub + (select count(*) from daily_checkins k where k.person = c.id and k.day = d and k.status = 'submitted');
      ontime := ontime + (select count(*) from daily_checkins k where k.person = c.id and k.day = d and k.status = 'submitted' and not k.late);
    end loop;
  end loop;
  return jsonb_build_object('from', f, 'to', t, 'days', days, 'generated_at', now(),
    'projects', jsonb_build_object(
      'by_stage', (select coalesce(jsonb_object_agg(stage, n), '{}'::jsonb) from (select stage, count(*) n from projects where archived_at is null group by stage) s),
      'new', (select count(*) from projects where archived_at is null and created_at >= t0 and created_at < t1),
      'new_value', (select coalesce(sum(m.total), 0) from projects p join project_money m on m.project_id = p.id where p.archived_at is null and p.created_at >= t0 and p.created_at < t1),
      'delivered', (select count(distinct l.project_id) from project_log l join projects p on p.id = l.project_id where p.archived_at is null and l.type = 'STAGE' and l.stage in ('delivered','closed') and l.at >= t0 and l.at < t1),
      'delivered_value', (select coalesce(sum(m.total), 0) from project_money m where m.project_id in (select l.project_id from project_log l where l.type = 'STAGE' and l.stage in ('delivered','closed') and l.at >= t0 and l.at < t1)),
      'avg_days_to_deliver', (select round(avg(extract(epoch from (x.done - p.created_at)) / 86400)) from projects p join (select project_id, min(at) done from project_log where type = 'STAGE' and stage in ('delivered','closed') and at >= t0 and at < t1 group by project_id) x on x.project_id = p.id where p.created_at > '2026-11-27'),
      'active', (select count(*) from projects where archived_at is null and stage not in ('delivered','closed','hold','cancelled')),
      'urgent', (select count(*) from projects where archived_at is null and urgent and stage not in ('delivered','closed','hold','cancelled')),
      'unassigned', (select count(*) from projects where archived_at is null and designer_id is null and meeting_at is not null and stage not in ('delivered','closed','hold','cancelled')),
      'discovery_pending', (select count(*) from projects where archived_at is null and meeting_at is null and stage not in ('delivered','closed','hold','cancelled')),
      'late_now', (select count(*) from projects where archived_at is null and stage in ('direction','concepts','revisions') and arena_due_day(stage, service) > 0 and start_date + arena_due_day(stage, service) - 1 < (now() at time zone 'Asia/Kolkata')::date),
      'client_deadline_missed', (select count(*) from projects where archived_at is null and due_date < (now() at time zone 'Asia/Kolkata')::date and stage not in ('delivered','closed','cancelled','hold')),
      'cancelled', (select count(*) from project_log where type = 'STAGE' and stage = 'cancelled' and at >= t0 and at < t1)),
    'money', jsonb_build_object(
      'collected', (select coalesce(sum(amount), 0) from payments where at >= t0 and at < t1),
      'collected_all_time', (select coalesce(sum(amount), 0) from payments),
      'other_income', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'in' and category <> 'Client payment' and day between f and t),
      'expenses', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'out' and day between f and t),
      'salaries', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'out' and category = 'Salary' and day between f and t),
      'outstanding', (select coalesce(sum(greatest(m.total - coalesce((select sum(amount) from payments y where y.project_id = p.id), 0), 0)), 0)
                      from projects p join project_money m on m.project_id = p.id where p.archived_at is null and p.stage <> 'cancelled'),
      'expense_by_category', (select coalesce(jsonb_object_agg(category, s), '{}'::jsonb) from (select category, sum(amount) s from cashbook where not removed and direction = 'out' and day between f and t group by category) c)),
    'leads', jsonb_build_object(
      'received', (select count(*) from leads where received_at >= t0 and received_at < t1),
      'won', (select count(*) from lead_events where type = 'outcome' and note = 'won' and at >= t0 and at < t1),
      'won_value', (select coalesce(sum(l.won_amount), 0) from leads l where exists (select 1 from lead_events e where e.lead_id = l.id and e.type = 'outcome' and e.note = 'won' and e.at >= t0 and e.at < t1)),
      'lost', (select count(*) from lead_events where type = 'outcome' and note = 'lost' and at >= t0 and at < t1),
      'quotes', (select count(*) from quotes where created_at >= t0 and created_at < t1),
      'quotes_value', (select coalesce(sum(total), 0) from quotes where created_at >= t0 and created_at < t1),
      'not_called', (select count(*) from leads l where l.status not in ('won','lost') and not exists (select 1 from lead_events e where e.lead_id = l.id and e.type = 'call')),
      'no_whatsapp', (select count(*) from leads l where l.status not in ('won','lost') and not exists (select 1 from lead_events e where e.lead_id = l.id and e.type = 'whatsapp')),
      'quote_no_reply', (select count(*) from leads l where l.status = 'quote_sent' and coalesce((select max(at) from lead_events e where e.lead_id = l.id), l.received_at) < now() - interval '3 days')),
    'reporting', jsonb_build_object('checkins_due', due, 'checkins_submitted', sub, 'checkins_on_time', ontime,
      'team_reports', (select count(*) from team_reports where status = 'submitted' and day between f and t),
      'trainings', (select count(*) from trainings where held_on between f and t),
      'reviews_accepted', (select count(*) from arena_reviews where status = 'accepted' and reviewed_at >= t0 and reviewed_at < t1),
      'reviews_returned', (select count(*) from arena_reviews where status = 'returned' and reviewed_at >= t0 and reviewed_at < t1)),
    'designers', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.name, 'completed', x.n) order by x.n desc), '[]'::jsonb)
                  from (select p.designer_id, count(distinct l.project_id) n from project_log l join projects p on p.id = l.project_id
                        where l.type = 'STAGE' and l.stage in ('delivered','closed') and l.at >= t0 and l.at < t1 and p.designer_id is not null group by p.designer_id) x
                  join profiles pr on pr.id = x.designer_id),
    'pending_deletes', (select count(*) from delete_requests where status = 'pending'),
    'onboarded', onboard_kpis(f, t), 'ageing', balance_ageing());
end $$;
