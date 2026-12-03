-- UPGRADE 3: notifications (inbox + automatic alerts), client deadlines, urgent flag, delete requests with founder approval,
-- R&D / intern routing and R&D tasks, Creative Head weekly training, editable discovery questions, HR accounts + reminders,
-- and full founder statistics. Additive, safe to run more than once. Run after upgrade2.sql.

-- ================================================================ project fields (all additive)
alter table projects add column if not exists due_date date;                         -- date promised to the client for final delivery
alter table projects add column if not exists urgent boolean not null default false;
alter table projects add column if not exists urgent_note text not null default '';
alter table projects add column if not exists archived_at timestamptz;               -- removed by an approved delete request (kept, can be restored)
alter table projects add column if not exists archived_reason text not null default '';

-- ================================================================ notifications
create table if not exists notifications (
  id         bigserial primary key,
  person     uuid not null references profiles(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null default '',
  project_id uuid references projects(id) on delete cascade,
  tab        text not null default '',
  severity   text not null default 'info' check (severity in ('info','warn','high')),
  idem       text not null unique,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notifications_person on notifications(person, read_at, created_at desc);
alter table notifications enable row level security;
drop policy if exists notifications_own on notifications;
create policy notifications_own on notifications for select to authenticated using (person = auth.uid());
revoke insert, update, delete on notifications from anon, authenticated;
grant select on notifications to authenticated;

create or replace function notify(p_person uuid, p_kind text, p_title text, p_body text, p_project uuid, p_tab text, p_sev text, p_idem text) returns void
language plpgsql as $$
begin
  if p_person is null then return; end if;
  if not exists (select 1 from profiles where id = p_person and active) then return; end if;
  insert into notifications(person, kind, title, body, project_id, tab, severity, idem)
  values (p_person, p_kind, left(p_title, 160), left(coalesce(p_body,''), 400), p_project, coalesce(p_tab,''), coalesce(p_sev,'info'), left(p_idem, 300))
  on conflict (idem) do nothing;
end $$;
create or replace function notify_roles(p_roles text[], p_kind text, p_title text, p_body text, p_project uuid, p_tab text, p_sev text, p_idem text) returns void
language plpgsql as $$
declare r record;
begin
  for r in select id from profiles where active and role = any(p_roles) and username not like '%.sales' loop
    perform notify(r.id, p_kind, p_title, p_body, p_project, p_tab, p_sev, p_idem || ':' || r.id);
  end loop;
end $$;

-- ================================================================ staff tracks: designer / intern / R&D (+ seed from the founder's list, by username)
create table if not exists staff_track (
  person     uuid primary key references profiles(id) on delete cascade,
  track      text not null check (track in ('designer','intern','rnd')),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table staff_track enable row level security;
drop policy if exists staff_track_read on staff_track;
create policy staff_track_read on staff_track for select to authenticated using (app_role() is not null);
revoke insert, update, delete on staff_track from anon, authenticated;
grant select on staff_track to authenticated;
insert into staff_track(person, track) select id, 'rnd' from profiles where lower(username) in ('jeni','fatima') on conflict (person) do nothing;
insert into staff_track(person, track) select id, 'intern' from profiles where lower(username) in ('vishwa','sijin','dinesh') on conflict (person) do nothing;

create or replace function set_staff_track(p_person uuid, p_track text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','head') then raise exception 'Only the Owner or the Creative Head can do this'; end if;
  if p_track not in ('designer','intern','rnd') then raise exception 'Unknown track'; end if;
  insert into staff_track(person, track, updated_by) values (p_person, p_track, auth.uid())
  on conflict (person) do update set track = excluded.track, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- assignment rules checked by the database: Team Leads cannot make R&D staff the main designer, and interns stay in their own team
create or replace function guard_assignment() returns trigger language plpgsql as $$
declare tr text; dteam text; lteam text;
begin
  if new.designer_id is not distinct from old.designer_id or new.designer_id is null or auth.uid() is null then return new; end if;
  select s.track into tr from staff_track s where s.person = new.designer_id;
  if tr = 'rnd' and app_is('lead') then raise exception 'R&D staff work through R&D tasks set by the Client Manager'; end if;
  if tr = 'intern' and app_is('lead') then
    select team into dteam from profiles where id = new.designer_id; select team into lteam from profiles where id = auth.uid();
    if coalesce(dteam,'') <> coalesce(lteam,'') then raise exception 'This intern belongs to the other team'; end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_assignment on projects;
create trigger guard_assignment before update of designer_id on projects for each row execute function guard_assignment();

-- ================================================================ R&D tasks (research, naming, sketch, moodboard): set by the Client Manager only
create table if not exists work_items (
  id          bigserial primary key,
  project_id  uuid not null references projects(id) on delete cascade,
  kind        text not null check (kind in ('research','naming','sketch','moodboard')),
  title       text not null,
  assignee    uuid not null references profiles(id),
  assigned_by uuid references profiles(id),
  status      text not null default 'todo' check (status in ('todo','doing','review','accepted','returned')),
  due_date    date,
  complexity  text not null default 'standard' check (complexity in ('small','standard','complex')),
  note        text not null default '',
  output_ref  text not null default '',
  review_note text not null default '',
  reviewer    uuid references profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  accepted_at timestamptz
);
alter table work_items enable row level security;
drop policy if exists work_items_read on work_items;
create policy work_items_read on work_items for select to authenticated
  using (app_is('owner','crm','head') or assignee = auth.uid() or (app_is('lead') and exists (select 1 from projects p where p.id = project_id and p.lead_id = auth.uid())));
revoke insert, update, delete on work_items from anon, authenticated;
grant select on work_items to authenticated;

-- archived projects disappear for everyone except the Owner (the data is kept)
create or replace function can_see_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from projects p
    where p.id = pid and (p.archived_at is null or app_is('owner')) and (
      app_is('owner','crm','head')
      or (app_is('lead','designer') and (p.lead_id = auth.uid() or p.designer_id = auth.uid()))
      or (app_is('designer') and exists (select 1 from work_items w where w.project_id = p.id and w.assignee = auth.uid()))
    )
  )
$$;

create or replace function rnd_assign(pid uuid, p_kind text, p_title text, p_assignee uuid, p_due date default null, p_complexity text default 'standard', p_note text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare wid bigint; cl text;
begin
  if not app_is('crm') then raise exception 'Only the Client Manager assigns R&D, naming and sketch work'; end if;
  if not exists (select 1 from staff_track where person = p_assignee and track = 'rnd') then raise exception 'Pick someone from the R&D team'; end if;
  if p_kind not in ('research','naming','sketch','moodboard') then raise exception 'Unknown task type'; end if;
  if coalesce(trim(p_title),'') = '' then raise exception 'Write what needs to be done'; end if;
  select client into cl from projects where id = pid; if cl is null then raise exception 'Project not found'; end if;
  insert into work_items(project_id, kind, title, assignee, assigned_by, due_date, complexity, note)
  values (pid, p_kind, left(trim(p_title), 160), p_assignee, auth.uid(), p_due, coalesce(p_complexity,'standard'), left(coalesce(p_note,''), 600)) returning id into wid;
  perform log_(pid, 'NOTE', null, 'R&D task (' || p_kind || ') for ' || (select name from profiles where id = p_assignee) || ': ' || left(trim(p_title), 160));
  perform notify(p_assignee, 'rnd', 'New ' || p_kind || ' task: ' || cl, left(trim(p_title), 200), pid, 'today', 'info', 'wi-new:' || wid);
  return wid;
end $$;

create or replace function work_item_update(p_id bigint, p_status text, p_note text default '', p_output text default '') returns void
language plpgsql security definer set search_path = public as $$
declare w work_items; cl text;
begin
  select * into w from work_items where id = p_id;
  if w.id is null or w.assignee <> auth.uid() then raise exception 'This task is not yours'; end if;
  if p_status not in ('doing','review') or w.status in ('accepted') then raise exception 'This task cannot move that way'; end if;
  update work_items set status = p_status, note = case when coalesce(trim(p_note),'') <> '' then left(trim(p_note), 600) else note end,
         output_ref = case when coalesce(trim(p_output),'') <> '' then left(trim(p_output), 500) else output_ref end, updated_at = now() where id = p_id;
  if p_status = 'review' then
    select client into cl from projects where id = w.project_id;
    perform notify_roles(array['head'], 'rnd', 'R&D work ready for review: ' || cl, w.kind || ' · ' || w.title, w.project_id, 'arena', 'info', 'wi-rev:' || p_id || ':' || extract(epoch from now())::bigint);
    perform notify(w.assigned_by, 'rnd', 'R&D work ready for review: ' || cl, w.kind || ' · ' || w.title, w.project_id, 'projects', 'info', 'wi-rev-crm:' || p_id || ':' || extract(epoch from now())::bigint);
  end if;
end $$;

create or replace function work_item_review(p_id bigint, p_accept boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare w work_items; pr projects;
begin
  select * into w from work_items where id = p_id for update;
  if w.id is null then raise exception 'Task not found'; end if;
  if w.status <> 'review' then raise exception 'This task is not waiting for review'; end if;
  select * into pr from projects where id = w.project_id;
  if not (app_is('owner','head') or (app_is('lead') and pr.lead_id = auth.uid())) then raise exception 'Only the Creative Head or the project''s Team Lead can review this'; end if;
  if w.assignee = auth.uid() then raise exception 'You cannot review your own work'; end if;
  if not p_accept and coalesce(trim(p_note),'') = '' then raise exception 'Write what needs to change'; end if;
  update work_items set status = case when p_accept then 'accepted' else 'returned' end, reviewer = auth.uid(), review_note = left(coalesce(trim(p_note),''), 600),
         accepted_at = case when p_accept then now() end, updated_at = now() where id = p_id;
  perform log_(w.project_id, 'NOTE', null, 'R&D ' || w.kind || ' ' || case when p_accept then 'accepted' else 'sent back' end || ' by ' || app_name() || case when coalesce(trim(p_note),'') <> '' then ': ' || left(trim(p_note), 300) else '' end);
  if p_accept then
    perform arena_award(w.assignee, 'rnd_' || w.kind, 'work_items', w.id::text, 'wi:' || w.id, now(), w.project_id, w.complexity);
    perform notify(w.assigned_by, 'rnd', 'R&D accepted — hand over: ' || pr.client, w.kind || ' · ' || w.title, w.project_id, 'projects', 'info', 'wi-ok:' || w.id);
    perform notify(w.assignee, 'rnd', 'Your ' || w.kind || ' was accepted: ' || pr.client, '', w.project_id, 'today', 'info', 'wi-ok-me:' || w.id);
  else
    perform notify(w.assignee, 'rnd', 'Changes asked on your ' || w.kind || ': ' || pr.client, left(trim(p_note), 300), w.project_id, 'today', 'warn', 'wi-back:' || w.id || ':' || extract(epoch from now())::bigint);
  end if;
end $$;

-- ================================================================ client deadline, urgent flag
create table if not exists project_deadlines (
  id bigserial primary key, project_id uuid not null references projects(id) on delete cascade,
  old_date date, new_date date not null, reason text not null default '', by_who uuid, at timestamptz not null default now()
);
alter table project_deadlines enable row level security;
drop policy if exists project_deadlines_read on project_deadlines;
create policy project_deadlines_read on project_deadlines for select to authenticated using (can_see_project(project_id));
revoke insert, update, delete on project_deadlines from anon, authenticated;
grant select on project_deadlines to authenticated;

create or replace function set_client_deadline(pid uuid, p_date date, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
declare pr projects; tgt record;
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can change the client deadline'; end if;
  select * into pr from projects where id = pid; if pr.id is null then raise exception 'Project not found'; end if;
  if p_date is null then raise exception 'Choose a date'; end if;
  if pr.due_date is not null and coalesce(trim(p_reason),'') = '' then raise exception 'Write why the date changes'; end if;
  if pr.due_date = p_date then return; end if;
  insert into project_deadlines(project_id, old_date, new_date, reason, by_who) values (pid, pr.due_date, p_date, left(coalesce(trim(p_reason),''), 300), auth.uid());
  update projects set due_date = p_date where id = pid;
  perform log_(pid, 'NOTE', null, 'Client deadline ' || coalesce(to_char(pr.due_date, 'DD Mon') || ' → ', 'set to ') || to_char(p_date, 'DD Mon YYYY') || case when coalesce(trim(p_reason),'') <> '' then ' (' || left(trim(p_reason), 200) || ')' else '' end);
  for tgt in select x from unnest(array[pr.designer_id, pr.lead_id]) x where x is not null loop
    perform notify(tgt.x, 'deadline', 'Client deadline ' || case when pr.due_date is null then 'set' else 'changed' end || ': ' || pr.client, to_char(p_date, 'DD Mon YYYY') || case when coalesce(trim(p_reason),'') <> '' then ' · ' || trim(p_reason) else '' end, pid, 'projects', 'warn', 'dl:' || pid || ':' || p_date || ':' || tgt.x);
  end loop;
  perform notify_roles(array['head'], 'deadline', 'Client deadline ' || case when pr.due_date is null then 'set' else 'changed' end || ': ' || pr.client, to_char(p_date, 'DD Mon YYYY'), pid, 'projects', 'info', 'dl:' || pid || ':' || p_date);
end $$;

create or replace function set_urgent(pid uuid, p_on boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare pr projects; tgt record;
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can mark a project urgent'; end if;
  select * into pr from projects where id = pid; if pr.id is null then raise exception 'Project not found'; end if;
  if p_on and coalesce(trim(p_note),'') = '' then raise exception 'Write what is urgent'; end if;
  update projects set urgent = coalesce(p_on, false), urgent_note = case when p_on then left(trim(p_note), 300) else '' end where id = pid;
  perform log_(pid, 'NOTE', null, case when p_on then 'Marked URGENT: ' || left(trim(p_note), 250) else 'Urgent flag removed' end);
  if p_on then
    for tgt in select x from unnest(array[pr.designer_id, pr.lead_id]) x where x is not null loop
      perform notify(tgt.x, 'urgent', 'URGENT: ' || pr.client, left(trim(p_note), 300), pid, 'projects', 'high', 'urg:' || pid || ':' || extract(epoch from now())::bigint || ':' || tgt.x);
    end loop;
    perform notify_roles(array['head','owner'], 'urgent', 'URGENT: ' || pr.client, left(trim(p_note), 300), pid, 'projects', 'high', 'urg:' || pid || ':' || extract(epoch from now())::bigint);
  end if;
end $$;

-- ================================================================ delete requests: Client Manager asks, Founder approves (the project is archived, never erased)
create table if not exists delete_requests (
  id bigserial primary key, project_id uuid not null references projects(id) on delete cascade,
  reason text not null, impact jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','rejected','executed')),
  requested_by uuid references profiles(id), requested_at timestamptz not null default now(),
  decided_by uuid references profiles(id), decided_at timestamptz, decision_note text not null default ''
);
create unique index if not exists delete_requests_one_pending on delete_requests(project_id) where status = 'pending';
alter table delete_requests enable row level security;
revoke all on delete_requests from anon, authenticated;

create or replace function request_delete(pid uuid, p_reason text) returns bigint
language plpgsql security definer set search_path = public as $$
declare pr projects; rid bigint; imp jsonb;
begin
  if not app_is('crm') then raise exception 'Only the Client Manager can ask to delete a project'; end if;
  if length(coalesce(trim(p_reason),'')) < 5 then raise exception 'Write why this project should be deleted'; end if;
  select * into pr from projects where id = pid; if pr.id is null or pr.archived_at is not null then raise exception 'Project not found'; end if;
  if exists (select 1 from delete_requests where project_id = pid and status = 'pending') then raise exception 'A delete request is already waiting'; end if;
  imp := jsonb_build_object('payments', (select count(*) from payments where project_id = pid), 'paid', (select coalesce(sum(amount),0) from payments where project_id = pid),
    'reports', (select count(*) from work_reports where project_id = pid), 'history', (select count(*) from project_log where project_id = pid), 'stage', pr.stage,
    'quotes', (select count(*) from quotes q where q.lead_id = pr.source_lead));
  insert into delete_requests(project_id, reason, impact, requested_by) values (pid, left(trim(p_reason), 500), imp, auth.uid()) returning id into rid;
  perform log_(pid, 'NOTE', null, 'Delete requested: ' || left(trim(p_reason), 300));
  perform notify_roles(array['owner'], 'delete', 'Delete request: ' || pr.client || ' (' || pr.code || ')', left(trim(p_reason), 300), pid, 'arena', 'warn', 'del:' || rid);
  return rid;
end $$;

create or replace function decide_delete(p_id bigint, p_approve boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r delete_requests; pr projects;
begin
  if not app_is('owner') then raise exception 'Only the Founder can approve deletes'; end if;
  select * into r from delete_requests where id = p_id for update;
  if r.id is null or r.status <> 'pending' then raise exception 'This request is already decided'; end if;
  select * into pr from projects where id = r.project_id;
  if p_approve then
    update projects set archived_at = now(), archived_reason = left(r.reason, 300) where id = r.project_id;
    perform log_(r.project_id, 'NOTE', null, 'Archived (delete approved by ' || app_name() || ')' || case when coalesce(trim(p_note),'') <> '' then ': ' || trim(p_note) else '' end);
  end if;
  update delete_requests set status = case when p_approve then 'executed' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = left(coalesce(trim(p_note),''), 300) where id = p_id;
  perform notify(r.requested_by, 'delete', 'Delete ' || case when p_approve then 'approved' else 'rejected' end || ': ' || pr.client, coalesce(trim(p_note),''), r.project_id, 'projects', 'info', 'del-done:' || p_id);
end $$;

create or replace function restore_project(pid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner') then raise exception 'Only the Founder can restore'; end if;
  update projects set archived_at = null, archived_reason = '' where id = pid;
  perform log_(pid, 'NOTE', null, 'Restored by ' || app_name());
end $$;

create or replace function delete_requests_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is('owner','crm') then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'project_id', r.project_id, 'code', p.code, 'client', p.client, 'reason', r.reason, 'impact', r.impact,
            'status', r.status, 'requested_at', r.requested_at, 'by', (select name from profiles where id = r.requested_by), 'decided_at', r.decided_at, 'decision_note', r.decision_note) order by r.requested_at desc), '[]'::jsonb)
          from delete_requests r join projects p on p.id = r.project_id where app_is('owner') or r.requested_by = auth.uid());
end $$;

-- ================================================================ Creative Head weekly training (points for running it; attendees get a little too)
create table if not exists trainings (
  id bigserial primary key, held_on date not null, title text not null, topic text not null default '',
  conducted_by uuid references profiles(id), attendees uuid[] not null default '{}', notes text not null default '', created_at timestamptz not null default now()
);
alter table trainings enable row level security;
revoke all on trainings from anon, authenticated;
insert into arena_rules(key, version, label, roles, xp, daily_cap) values
 ('training_conducted', 1, 'Weekly training conducted',  '{head,lead}', 50, 1),
 ('training_attended',  1, 'Attended a team training',   '{designer,lead}', 10, 1),
 ('rnd_research',       1, 'Research accepted',          '{designer}', 20, 0),
 ('rnd_naming',         1, 'Name selection accepted',    '{designer}', 25, 0),
 ('rnd_sketch',         1, 'Sketch accepted',            '{designer}', 25, 0),
 ('rnd_moodboard',      1, 'Moodboard accepted',         '{designer}', 20, 0)
on conflict (key, version) do nothing;

create or replace function log_training(p_day date, p_title text, p_topic text default '', p_attendees uuid[] default '{}', p_notes text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare tid bigint; a uuid; wk date;
begin
  if not app_is('head','owner') then raise exception 'Only the Creative Head records trainings'; end if;
  if coalesce(trim(p_title),'') = '' then raise exception 'Write the training title'; end if;
  if p_day > (now() at time zone 'Asia/Kolkata')::date then raise exception 'The training date is in the future'; end if;
  insert into trainings(held_on, title, topic, conducted_by, attendees, notes) values (p_day, left(trim(p_title),160), left(coalesce(p_topic,''),300), auth.uid(), coalesce(p_attendees,'{}'), left(coalesce(p_notes,''),1000)) returning id into tid;
  wk := date_trunc('week', p_day)::date;
  perform arena_award(auth.uid(), 'training_conducted', 'trainings', tid::text, 'train:' || auth.uid() || ':' || wk, now(), null, left(trim(p_title), 80));   -- once per week
  foreach a in array coalesce(p_attendees,'{}') loop
    perform arena_award(a, 'training_attended', 'trainings', tid::text, 'trainatt:' || tid || ':' || a, now(), null, left(trim(p_title), 80));
  end loop;
  return tid;
end $$;

create or replace function trainings_list(p_from date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f date := coalesce(p_from, date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date - 31);
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'held_on', t.held_on, 'title', t.title, 'topic', t.topic, 'by', (select name from profiles where id = t.conducted_by),
            'attendees', (select coalesce(jsonb_agg(name order by name), '[]'::jsonb) from profiles where id = any(t.attendees)), 'notes', case when app_is('owner','head') then t.notes else '' end) order by t.held_on desc), '[]'::jsonb)
          from trainings t where t.held_on >= f and (app_is('owner','head','lead') or auth.uid() = any(t.attendees)));
end $$;

-- ================================================================ editable discovery questions (versions; old briefs keep the version they used)
create table if not exists discovery_templates (
  version      serial primary key,
  sections     jsonb not null,
  note         text not null default '',
  published_by uuid references profiles(id),
  published_at timestamptz not null default now()
);
alter table discovery_templates enable row level security;
drop policy if exists discovery_templates_read on discovery_templates;
create policy discovery_templates_read on discovery_templates for select to authenticated using (app_role() is not null);
revoke insert, update, delete on discovery_templates from anon, authenticated;
grant select on discovery_templates to authenticated;
alter table discovery add column if not exists template_version int;   -- null = the built-in guide (calls before editing existed)
create or replace function discovery_pin_template() returns trigger language plpgsql as $$
begin
  if new.template_version is null then new.template_version := (select max(version) from discovery_templates); end if;
  return new;
end $$;
drop trigger if exists discovery_pin_template on discovery;
create trigger discovery_pin_template before insert on discovery for each row execute function discovery_pin_template();

create or replace function discovery_template_publish(p_sections jsonb, p_note text default '') returns int
language plpgsql security definer set search_path = public as $$
declare s jsonb; q jsonb; ids text[] := '{}'; v int; nq int := 0;
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can edit the questions'; end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) = 0 then raise exception 'Bad question list'; end if;
  for s in select * from jsonb_array_elements(p_sections) loop
    if coalesce(s->>'key','') = '' or coalesce(s->>'title','') = '' or jsonb_typeof(s->'qs') <> 'array' then raise exception 'Each section needs a name and questions'; end if;
    for q in select * from jsonb_array_elements(s->'qs') loop
      if coalesce(q->>'id','') = '' or length(trim(coalesce(q->>'t',''))) < 3 then raise exception 'Each question needs text'; end if;
      if coalesce(q->>'k','') not in ('must','if','pkg') then raise exception 'Each question must be MUST, IF TIME or PACKAGE'; end if;
      if q->>'id' = any(ids) then raise exception 'Two questions have the same id'; end if;
      ids := ids || (q->>'id'); nq := nq + 1;
    end loop;
  end loop;
  if nq > 300 then raise exception 'Too many questions'; end if;
  insert into discovery_templates(sections, note, published_by) values (p_sections, left(coalesce(p_note,''), 300), auth.uid()) returning version into v;
  return v;
end $$;

-- ================================================================ automatic alerts on events (no manual entry)
create or replace function notify_t_review() returns trigger language plpgsql as $$
declare pr projects;
begin
  begin
    if new.status = 'accepted' and old.status = 'waiting' then
      select * into pr from projects where id = new.project_id;
      perform notify_roles(array['crm'], 'ready', 'Work accepted — share with the client: ' || pr.client, (select name from profiles where id = new.designer) || '''s ' || new.stage || ' work is approved inside the team.', pr.id, 'projects', 'info', 'ready:' || new.id);
    end if;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists notify_review on arena_reviews;
create trigger notify_review after update on arena_reviews for each row execute function notify_t_review();

create or replace function notify_t_project() returns trigger language plpgsql as $$
begin
  begin
    if new.meeting_at is not null and old.meeting_at is null then
      perform notify_roles(array['head'], 'assign', 'Ready to assign: ' || new.client, new.service || ' · discovery done', new.id, 'assign', 'info', 'toassign:' || new.id);
      perform notify(new.lead_id, 'assign', 'Ready to assign: ' || new.client, new.service || ' · discovery done', new.id, 'assign', 'info', 'toassign-lead:' || new.id);
    end if;
    if new.designer_id is not null and new.designer_id is distinct from old.designer_id then
      perform notify(new.designer_id, 'assign', 'New project for you: ' || new.client, new.service, new.id, 'today', 'info', 'assigned:' || new.id || ':' || new.designer_id);
    end if;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists notify_project on projects;
create trigger notify_project after update on projects for each row execute function notify_t_project();

create or replace function notify_t_payment() returns trigger language plpgsql as $$
declare pr projects; bal numeric;
begin
  begin
    select * into pr from projects where id = new.project_id;
    if pr.stage = 'payment' then
      bal := coalesce((select total from project_money where project_id = pr.id), 0) - coalesce((select sum(amount) from payments where project_id = pr.id), 0);
      if bal <= 0 then perform notify_roles(array['crm'], 'paid', 'Fully paid — deliver the final files: ' || pr.client, '', pr.id, 'projects', 'info', 'paid:' || pr.id); end if;
    end if;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists notify_payment on payments;
create trigger notify_payment after insert on payments for each row execute function notify_t_payment();

create or replace function notify_t_won() returns trigger language plpgsql as $$
declare l leads;
begin
  begin
    if new.type = 'outcome' and new.note = 'won' then
      select * into l from leads where id = new.lead_id;
      if l.project_id is null then perform notify_roles(array['crm'], 'won', 'Deal won — set up the project: ' || coalesce(nullif(l.name,''), l.brand), l.service, null, 'leads', 'info', 'won:' || l.id); end if;
    end if;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists notify_won on lead_events;
create trigger notify_won after insert on lead_events for each row execute function notify_t_won();

-- ================================================================ scheduled checks: deadlines, silent clients, missing reports, reviews, payments, R&D, founder digest
-- Runs every 15 minutes with pg_cron when available, and also (at most every 5 minutes) whenever someone opens their notifications.
create or replace function notify_scan() returns int
language plpgsql security definer set search_path = public as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date; tm time := (now() at time zone 'Asia/Kolkata')::time; ws work_settings; r record; before int; dd date; wd boolean;
begin
  select count(*) into before from notifications;
  select * into ws from work_settings where id = 1;
  wd := extract(isodow from t)::int = any(array(select unnest(work_days) from arena_settings where id = 1)) and not exists (select 1 from arena_days_off where day = t and person is null);
  -- stage deadline crossed in the last 3 days (old, long-late imported projects are not repeated)
  for r in select p.*, arena_due_day(p.stage, p.service) dueday from projects p
           where p.archived_at is null and p.stage in ('direction','concepts','revisions') and arena_due_day(p.stage, p.service) > 0 loop
    dd := r.start_date + r.dueday - 1;
    if dd between t - 3 and t - 1 then
      perform notify(r.designer_id, 'late', 'Late: ' || r.client, (select name from stages where key = r.stage) || ' was due ' || to_char(dd, 'DD Mon'), r.id, 'today', 'warn', 'late:' || r.id || ':' || r.stage || ':' || r.designer_id);
      perform notify(r.lead_id, 'late', 'Late: ' || r.client, (select name from stages where key = r.stage) || ' was due ' || to_char(dd, 'DD Mon'), r.id, 'projects', 'warn', 'late:' || r.id || ':' || r.stage || ':' || r.lead_id);
      perform notify_roles(array['crm'], 'late', 'Late: ' || r.client, (select name from stages where key = r.stage) || ' was due ' || to_char(dd, 'DD Mon'), r.id, 'projects', 'warn', 'late:' || r.id || ':' || r.stage);
      if dd <= t - 2 then perform notify_roles(array['head','owner'], 'late', 'Still late (+1 day): ' || r.client, (select name from stages where key = r.stage) || ' was due ' || to_char(dd, 'DD Mon'), r.id, 'projects', 'high', 'late2:' || r.id || ':' || r.stage); end if;
    end if;
  end loop;
  -- client-committed date passed and not delivered
  for r in select * from projects where archived_at is null and due_date is not null and due_date between t - 3 and t - 1 and stage not in ('delivered','closed','cancelled','hold') loop
    perform notify_roles(array['crm','head','owner'], 'late', 'Client deadline passed: ' || r.client, 'Promised for ' || to_char(r.due_date, 'DD Mon'), r.id, 'projects', 'high', 'due:' || r.id || ':' || r.due_date);
    perform notify(r.designer_id, 'late', 'Client deadline passed: ' || r.client, 'Promised for ' || to_char(r.due_date, 'DD Mon'), r.id, 'today', 'high', 'due:' || r.id || ':' || r.due_date || ':' || r.designer_id);
  end loop;
  -- client silent past the wait limit (recent waits only)
  for r in select p.*, s.max_wait from projects p join stages s on s.key = p.stage where p.archived_at is null and s.owner = 'Client' and s.max_wait > 0 and p.stage_since between t - 14 and t - s.max_wait - 1 loop
    perform notify_roles(array['crm'], 'silent', 'Client silent: ' || r.client, 'Waiting since ' || to_char(r.stage_since, 'DD Mon') || ' — follow up', r.id, 'projects', 'warn', 'silent:' || r.id || ':' || r.stage || ':' || r.stage_since);
  end loop;
  -- payment stage for more than 2 days with money still due
  for r in select p.* from projects p where p.archived_at is null and p.stage = 'payment' and p.stage_since between t - 30 and t - 3
           and coalesce((select total from project_money where project_id = p.id),0) > coalesce((select sum(amount) from payments where project_id = p.id),0) loop
    perform notify_roles(array['crm'], 'payment', 'Balance still due: ' || r.client, 'In final payment since ' || to_char(r.stage_since, 'DD Mon'), r.id, 'projects', 'warn', 'paydue:' || r.id || ':' || r.stage_since);
  end loop;
  -- discovery done but no designer for a day
  for r in select * from projects where archived_at is null and designer_id is null and meeting_at between now() - interval '14 days' and now() - interval '1 day' and stage not in ('delivered','closed','cancelled','hold') loop
    perform notify_roles(array['head'], 'assign', 'Still no designer: ' || r.client, 'Discovery was done ' || to_char(r.meeting_at at time zone 'Asia/Kolkata', 'DD Mon'), r.id, 'assign', 'warn', 'noassign:' || r.id);
    perform notify(r.lead_id, 'assign', 'Still no designer: ' || r.client, '', r.id, 'assign', 'warn', 'noassign:' || r.id || ':' || r.lead_id);
  end loop;
  -- reviews waiting more than a day
  for r in select v.*, p.client, p.lead_id from arena_reviews v join projects p on p.id = v.project_id where v.status = 'waiting' and v.submitted_at < now() - interval '1 day' loop
    perform notify(r.lead_id, 'review', 'Review waiting over a day: ' || r.client, '', r.project_id, 'assign', 'warn', 'revwait:' || r.id || ':' || r.lead_id);
    perform notify_roles(array['head'], 'review', 'Review waiting over a day: ' || r.client, '', r.project_id, 'assign', 'warn', 'revwait:' || r.id);
  end loop;
  -- R&D tasks past their due date
  for r in select w.*, p.client from work_items w join projects p on p.id = w.project_id where w.status in ('todo','doing','returned') and w.due_date is not null and w.due_date < t loop
    perform notify(r.assignee, 'rnd', 'R&D task overdue: ' || r.client, r.kind || ' · ' || r.title, r.project_id, 'today', 'warn', 'wi-late:' || r.id);
    perform notify(r.assigned_by, 'rnd', 'R&D task overdue: ' || r.client, r.kind || ' · ' || r.title, r.project_id, 'projects', 'warn', 'wi-late-crm:' || r.id);
  end loop;
  -- check-ins and team reports not posted after the due time (today, working day, not on leave)
  if wd then
    for r in select p.id, s.slot, s.due from profiles p cross join (values ('am', ws.am_due), ('pm', ws.pm_due)) s(slot, due)
             where p.active and p.role = 'designer' and tm > s.due + interval '15 minutes'
               and not exists (select 1 from arena_days_off o where o.day = t and o.person = p.id)
               and not exists (select 1 from daily_checkins c where c.person = p.id and c.day = t and c.slot = s.slot and c.status = 'submitted') loop
      perform notify(r.id, 'checkin', case when r.slot = 'am' then 'Pre-lunch check-in not posted' else 'End-of-day check-in not posted' end, 'It was due at ' || to_char(r.due, 'HH12:MI AM'), null, 'arena', 'warn', 'ck:' || r.id || ':' || t || ':' || r.slot);
    end loop;
    if tm > ws.lead_due + interval '15 minutes' then
      for r in select p.id from profiles p where p.active and p.role = 'lead' and not exists (select 1 from team_reports x where x.lead = p.id and x.day = t and x.status = 'submitted')
                 and not exists (select 1 from arena_days_off o where o.day = t and o.person = p.id) loop
        perform notify(r.id, 'checkin', 'Team daily report not posted', 'It was due at ' || to_char(ws.lead_due, 'HH12:MI AM'), null, 'arena', 'warn', 'tr:' || r.id || ':' || t);
      end loop;
    end if;
  end if;
  -- founder morning digest (once a day, after 9 AM)
  if tm >= '09:00' then
    perform notify_roles(array['owner'], 'digest', 'Today at Brandstro',
      (select count(*) from projects where archived_at is null and stage not in ('delivered','closed','hold','cancelled')) || ' active · ' ||
      (select count(*) from projects where archived_at is null and designer_id is null and meeting_at is not null and stage not in ('delivered','closed','hold','cancelled')) || ' need a designer · ' ||
      (select count(*) from projects where archived_at is null and stage = 'payment') || ' waiting for payment · ' ||
      (select count(*) from delete_requests where status = 'pending') || ' delete requests · ' ||
      (select count(*) from leads where status = 'new') || ' leads not contacted', null, 'arena', 'info', 'digest:' || t);
  end if;
  return (select count(*) from notifications) - before;
end $$;

create or replace function my_notifications(p_limit int default 40) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st text;
begin
  if app_role() is null then raise exception 'Not allowed'; end if;
  select value into st from arena_state where key = 'notify_scan';
  if st is null or st::timestamptz < now() - interval '5 minutes' then
    insert into arena_state(key, value) values ('notify_scan', now()::text) on conflict (key) do update set value = excluded.value;
    begin perform notify_scan(); exception when others then insert into arena_errors(source, message) values ('notify_scan', sqlerrm); end;
  end if;
  return jsonb_build_object('unread', (select count(*) from notifications where person = auth.uid() and read_at is null),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'title', title, 'body', body, 'project_id', project_id, 'tab', tab, 'severity', severity, 'created_at', created_at, 'read', read_at is not null) order by created_at desc), '[]'::jsonb)
              from (select * from notifications where person = auth.uid() order by created_at desc limit greatest(1, least(coalesce(p_limit, 40), 200))) n));
end $$;

create or replace function notifications_read(p_ids bigint[] default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update notifications set read_at = now() where person = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids));
end $$;

-- HR → Founder reminders (HR works like the founder's PA)
create or replace function hr_remind(p_title text, p_body text default '', p_due date default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('hr','owner') then raise exception 'Only HR can send reminders to the founder'; end if;
  if coalesce(trim(p_title),'') = '' then raise exception 'Write the reminder'; end if;
  perform notify_roles(array['owner'], 'reminder', left(trim(p_title), 150), coalesce(p_body,'') || case when p_due is not null then ' · by ' || to_char(p_due, 'DD Mon') else '' end, null, 'arena', 'warn', 'hrrem:' || extract(epoch from clock_timestamp())::text);
end $$;

-- try to run the scan every 15 minutes on the server (Supabase pg_cron); if pg_cron is not available, opening the app runs it
do $$ begin
  begin
    create extension if not exists pg_cron;
    perform cron.unschedule('brandstro_notify_scan') where exists (select 1 from cron.job where jobname = 'brandstro_notify_scan');
    perform cron.schedule('brandstro_notify_scan', '*/15 * * * *', 'select public.notify_scan()');
  exception when others then raise notice 'pg_cron not available: %', sqlerrm; end;
end $$;

-- ================================================================ HR accounts (owner decision 4 Dec 2026: HR may see the company accounts, including client payments)
create or replace function hr_accounts(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f date := coalesce(p_from, date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date); t date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date); t0 timestamptz; t1 timestamptz;
begin
  if not app_is('owner','hr') then raise exception 'Only HR or the Owner can see the accounts'; end if;
  t0 := f::timestamp at time zone 'Asia/Kolkata'; t1 := (t + 1)::timestamp at time zone 'Asia/Kolkata';
  return jsonb_build_object('from', f, 'to', t,
    'client_income', (select coalesce(sum(amount), 0) from payments where at >= t0 and at < t1),
    'other_income', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'in' and day between f and t),
    'expenses', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'out' and day between f and t),
    'salaries', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'out' and category = 'Salary' and day between f and t),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('at', y.at, 'amount', y.amount, 'kind', y.kind, 'code', p.code, 'client', p.client) order by y.at desc), '[]'::jsonb)
                 from payments y join projects p on p.id = y.project_id where y.at >= t0 and y.at < t1),
    'receivables', (select coalesce(jsonb_agg(x order by (x->>'balance')::numeric desc), '[]'::jsonb) from (
                     select jsonb_build_object('code', p.code, 'client', p.client, 'stage', p.stage, 'total', m.total, 'paid', coalesce(s.paid, 0), 'balance', m.total - coalesce(s.paid, 0)) x
                     from projects p join project_money m on m.project_id = p.id left join (select project_id, sum(amount) paid from payments group by project_id) s on s.project_id = p.id
                     where p.archived_at is null and p.stage not in ('cancelled') and m.total - coalesce(s.paid, 0) > 0) q),
    'expense_by_category', (select coalesce(jsonb_object_agg(category, s), '{}'::jsonb) from (select category, sum(amount) s from cashbook where not removed and direction = 'out' and day between f and t group by category) c));
end $$;

-- ================================================================ founder statistics v2 (any date range) — replaces the upgrade-2 version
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
      'other_income', (select coalesce(sum(amount), 0) from cashbook where not removed and direction = 'in' and day between f and t),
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

-- ================================================================ lock-down
do $$ declare f text; begin
  foreach f in array array['notify(uuid,text,text,text,uuid,text,text,text)','notify_roles(text[],text,text,text,uuid,text,text,text)','guard_assignment()','discovery_pin_template()',
    'notify_t_review()','notify_t_project()','notify_t_payment()','notify_t_won()','notify_scan()'] loop
    execute 'revoke execute on function ' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['can_see_project(uuid)','set_staff_track(uuid,text)','rnd_assign(uuid,text,text,uuid,date,text,text)','work_item_update(bigint,text,text,text)','work_item_review(bigint,boolean,text)',
    'set_client_deadline(uuid,date,text)','set_urgent(uuid,boolean,text)','request_delete(uuid,text)','decide_delete(bigint,boolean,text)','restore_project(uuid)','delete_requests_list()',
    'log_training(date,text,text,uuid[],text)','trainings_list(date)','discovery_template_publish(jsonb,text)','my_notifications(int)','notifications_read(bigint[])','hr_remind(text,text,date)',
    'hr_accounts(date,date)','owner_stats(date,date)'] loop
    execute 'revoke execute on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;

-- ================================================================ projects ONBOARDED in a period (Day 1 = start date in the period): what they are worth,
-- what was paid, what balance is still pending, plus the KPIs around it. Used by the monthly report and the founder report.
-- Internal helpers (not callable from the app): they read all projects in p_scope (null = every project).
create or replace function onboard_kpis(p_from date, p_to date, p_scope uuid[] default null) returns jsonb
language sql stable set search_path = public as $$
  with ob as (
    select p.id, p.service, p.stage, p.start_date, p.due_date,
           case when p.source_lead is null then 'Direct / not from a lead' else coalesce(nullif(l.source, ''), 'Instagram') end src,
           coalesce(m.total, 0) total,
           coalesce((select sum(amount) from payments y where y.project_id = p.id), 0) paid,
           coalesce((select sum(amount) from payments y where y.project_id = p.id and y.kind = 'advance'), 0) adv,
           (select min(g.at) from project_log g where g.project_id = p.id and g.type = 'STAGE' and g.stage in ('delivered','closed')) done_at
    from projects p left join project_money m on m.project_id = p.id left join leads l on l.id = p.source_lead
    where p.archived_at is null and p.start_date between p_from and p_to and (p_scope is null or p.id = any(p_scope))),
  live as (select * from ob where stage <> 'cancelled')
  select jsonb_build_object(
    'count', (select count(*) from ob),
    'value', (select coalesce(sum(total), 0) from live),
    'advance', (select coalesce(sum(adv), 0) from live),
    'paid', (select coalesce(sum(paid), 0) from live),
    'pending', (select coalesce(sum(greatest(total - paid, 0)), 0) from live),
    'fully_paid', (select count(*) from live where total > 0 and paid >= total),
    'with_pending', (select count(*) from live where total - paid > 0),
    'no_advance', (select count(*) from live where total > 0 and paid <= 0),
    'delivered', (select count(*) from live where stage in ('delivered','closed')),
    'delivered_unpaid', (select count(*) from live where stage in ('delivered','closed') and total - paid > 0),
    'in_progress', (select count(*) from live where stage not in ('delivered','closed','hold')),
    'on_hold', (select count(*) from live where stage = 'hold'),
    'cancelled', (select count(*) from ob where stage = 'cancelled'),
    'cancelled_value', (select coalesce(sum(total), 0) from ob where stage = 'cancelled'),
    'avg_value', (select round(avg(total)) from live where total > 0),
    'advance_pct', (select case when sum(total) > 0 then round(100 * sum(adv) / sum(total)) end from live),
    'collected_pct', (select case when sum(total) > 0 then round(100 * sum(paid) / sum(total)) end from live),
    'with_deadline', (select count(*) from live where due_date is not null and stage in ('delivered','closed')),
    'on_time', (select count(*) from live where due_date is not null and stage in ('delivered','closed') and done_at is not null and (done_at at time zone 'Asia/Kolkata')::date <= due_date),
    'avg_days_to_deliver', (select round(avg((done_at at time zone 'Asia/Kolkata')::date - start_date)) from live where stage in ('delivered','closed') and done_at is not null),
    'by_service', (select coalesce(jsonb_object_agg(service, jsonb_build_object('n', n, 'value', v, 'pending', pe)), '{}'::jsonb)
                   from (select service, count(*) n, sum(total) v, sum(greatest(total - paid, 0)) pe from live group by service) s),
    'by_source', (select coalesce(jsonb_object_agg(src, jsonb_build_object('n', n, 'value', v)), '{}'::jsonb)
                  from (select src, count(*) n, sum(total) v from live group by src) s))
$$;

-- every open balance by how old the project is (start date), and how much sits on projects already delivered
create or replace function balance_ageing(p_scope uuid[] default null) returns jsonb
language sql stable set search_path = public as $$
  with b as (
    select (now() at time zone 'Asia/Kolkata')::date - p.start_date age, p.stage,
           coalesce(m.total, 0) - coalesce((select sum(amount) from payments y where y.project_id = p.id), 0) bal
    from projects p left join project_money m on m.project_id = p.id
    where p.archived_at is null and p.stage <> 'cancelled' and (p_scope is null or p.id = any(p_scope)))
  select jsonb_build_object('total', coalesce(sum(bal), 0), 'count', count(*),
    'd0_30',  jsonb_build_object('n', count(*) filter (where age <= 30), 'amount', coalesce(sum(bal) filter (where age <= 30), 0)),
    'd31_60', jsonb_build_object('n', count(*) filter (where age between 31 and 60), 'amount', coalesce(sum(bal) filter (where age between 31 and 60), 0)),
    'd61_90', jsonb_build_object('n', count(*) filter (where age between 61 and 90), 'amount', coalesce(sum(bal) filter (where age between 61 and 90), 0)),
    'd90',    jsonb_build_object('n', count(*) filter (where age > 90), 'amount', coalesce(sum(bal) filter (where age > 90), 0)),
    'delivered_unpaid', jsonb_build_object('n', count(*) filter (where stage in ('delivered','closed')), 'amount', coalesce(sum(bal) filter (where stage in ('delivered','closed')), 0)))
  from b where bal > 0
$$;
revoke execute on function onboard_kpis(date, date, uuid[]) from public, anon, authenticated;
revoke execute on function balance_ageing(uuid[]) from public, anon, authenticated;

-- monthly report v3: completed work (as before) + projects onboarded in the month with their pending balance, KPIs,
-- cash received in the month, balance ageing and a 6-month trend.
-- Owner decision 4 Dec 2026: amounts earned / received / project values are FOUNDER ONLY. The Client Manager and Creative Head
-- see only what is still to be collected (pending balances, per client). Team Leads and designers see status only.
create or replace function monthly_report(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m0 date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date; m1 date; me uuid := auth.uid();
        money boolean := app_is('owner'); collect boolean := app_is('owner','crm','head'); t0 timestamptz; t1 timestamptz; ids uuid[]; ob jsonb; prev jsonb;
        hide text[] := array['value','advance','paid','cancelled_value','avg_value','advance_pct','collected_pct','by_source'];
begin
  if not app_is('owner','crm','head','lead','designer') then raise exception 'Not allowed'; end if;
  m1 := (m0 + interval '1 month')::date; t0 := m0::timestamp at time zone 'Asia/Kolkata'; t1 := m1::timestamp at time zone 'Asia/Kolkata';
  ids := array(select p.id from projects p where p.archived_at is null and (app_is('owner','crm','head') or (app_is('lead') and (p.lead_id = me or p.designer_id = me)) or (app_is('designer') and p.designer_id = me)));
  ob := onboard_kpis(m0, m1 - 1, ids); prev := onboard_kpis((m0 - interval '1 month')::date, m0 - 1, ids);
  if not money then   -- Client Manager / Creative Head keep pending (and the service split of pending); everyone else: counts only
    ob := (ob - hide) || jsonb_build_object('by_service', (select coalesce(jsonb_object_agg(key, value - 'value'), '{}'::jsonb) from jsonb_each(ob->'by_service')));
    prev := prev - hide - 'by_service';
    if not collect then ob := ob - 'pending' - 'by_service'; prev := prev - 'pending'; end if;
  end if;
  return (with scope as (select p.* from projects p where p.id = any(ids)),
    fin as (
      select s.id, coalesce(m.total, 0) total, coalesce((select sum(amount) from payments y where y.project_id = s.id), 0) paid
      from scope s left join project_money m on m.project_id = s.id),
    done as (
      select s.id, s.code, s.client, s.service, s.designer_id, s.stage, d.at done_at, f.total, f.paid
      from scope s join fin f on f.id = s.id
      cross join lateral (select min(l.at) at from project_log l where l.project_id = s.id and l.type = 'STAGE' and l.stage in ('delivered','closed') and l.at >= t0 and l.at < t1) d
      where d.at is not null and s.stage in ('delivered','closed')),
    waiting as (
      select s.id, s.code, s.client, s.service, s.designer_id, s.stage_since, f.total, f.paid from scope s join fin f on f.id = s.id where s.stage = 'payment'),
    onb as (
      select s.id, s.code, s.client, s.service, s.designer_id, s.stage, s.start_date, s.due_date, f.total, f.paid,
             coalesce((select sum(amount) from payments y where y.project_id = s.id and y.kind = 'advance'), 0) adv
      from scope s join fin f on f.id = s.id where s.start_date >= m0 and s.start_date < m1)
    select jsonb_build_object('month', m0, 'money', money, 'collect', collect,
      'people', (select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) from (
          select jsonb_build_object('name', coalesce(pr.name, 'Not assigned'), 'completed', count(*),
                 'value', case when money then sum(d.total) end, 'collected', case when money then sum(least(d.paid, d.total)) end,
                 'pending', case when collect then sum(greatest(d.total - d.paid, 0)) end,
                 'payment_pending', count(*) filter (where d.total - d.paid > 0)) x
          from done d left join profiles pr on pr.id = d.designer_id group by pr.name) q),
      'completed', (select coalesce(jsonb_agg(jsonb_build_object('code', d.code, 'client', d.client, 'service', d.service, 'designer', (select name from profiles where id = d.designer_id),
            'done_at', d.done_at, 'stage', d.stage, 'status', case when d.total - d.paid > 0 then 'Payment pending' else 'Paid' end,
            'value', case when money then d.total end, 'paid', case when money then d.paid end, 'pending', case when collect then greatest(d.total - d.paid, 0) end) order by d.done_at desc), '[]'::jsonb) from done d),
      'waiting_payment', (select coalesce(jsonb_agg(jsonb_build_object('code', w.code, 'client', w.client, 'service', w.service, 'designer', (select name from profiles where id = w.designer_id),
            'since', w.stage_since, 'value', case when money then w.total end, 'pending', case when collect then greatest(w.total - w.paid, 0) end) order by w.stage_since), '[]'::jsonb) from waiting w),
      'onboarded', (select coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'client', o.client, 'service', o.service, 'designer', (select name from profiles where id = o.designer_id),
            'start_date', o.start_date, 'due_date', o.due_date, 'stage', o.stage,
            'work', case when o.stage in ('delivered','closed') then 'Delivered' when o.stage = 'cancelled' then 'Cancelled' when o.stage = 'hold' then 'On hold' else 'In progress' end,
            'status', case when o.stage = 'cancelled' then 'Cancelled' when o.total > 0 and o.paid >= o.total then 'Paid' when o.paid <= 0 then 'No payment yet' else 'Balance pending' end,
            'value', case when money then o.total end, 'advance', case when money then o.adv end, 'paid', case when money then o.paid end,
            'pending', case when collect then greatest(o.total - o.paid, 0) end) order by o.start_date, o.code), '[]'::jsonb) from onb o),
      'onboard', ob, 'prev', prev,
      'cash', case when money then jsonb_build_object(
          'received', (select coalesce(sum(y.amount), 0) from payments y where y.project_id = any(ids) and y.at >= t0 and y.at < t1),
          'from_new', (select coalesce(sum(y.amount), 0) from payments y join projects p on p.id = y.project_id where y.project_id = any(ids) and y.at >= t0 and y.at < t1 and p.start_date >= m0 and p.start_date < m1),
          'from_old', (select coalesce(sum(y.amount), 0) from payments y join projects p on p.id = y.project_id where y.project_id = any(ids) and y.at >= t0 and y.at < t1 and p.start_date < m0),
          'refunds', (select coalesce(-sum(y.amount), 0) from payments y where y.project_id = any(ids) and y.at >= t0 and y.at < t1 and y.kind = 'refund')) end,
      'ageing', case when collect then balance_ageing(ids) end,
      'trend', (select coalesce(jsonb_agg(jsonb_build_object('month', g.mm, 'onboarded', (k->>'count')::int, 'delivered', (k->>'delivered')::int,
            'value', case when money then (k->>'value')::numeric end, 'pending', case when collect then (k->>'pending')::numeric end,
            'received', case when money then (select coalesce(sum(y.amount), 0) from payments y where y.project_id = any(ids)
                         and y.at >= g.mm::timestamp at time zone 'Asia/Kolkata' and y.at < (g.mm + interval '1 month')::timestamp at time zone 'Asia/Kolkata') end) order by g.mm), '[]'::jsonb)
          from (select gs::date mm from generate_series(m0 - interval '5 months', m0::timestamp, interval '1 month') gs) g
          cross join lateral (select onboard_kpis(g.mm, (g.mm + interval '1 month')::date - 1, ids) k) kk))
  );
end $$;

-- what is still to be collected, client by client (Founder, Client Manager, Creative Head) — the list they work from to bring the money in fast.
-- Only pending balances: no project values, no money received.
create or replace function to_collect() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
begin
  if not app_is('owner','crm','head') then raise exception 'Not allowed'; end if;
  return (with b as (
      select p.id, p.code, p.client, p.service, p.stage, p.start_date, p.designer_id, coalesce(m.total, 0) total,
             coalesce(m.total, 0) - coalesce(s.paid, 0) bal, s.last_at, (now() at time zone 'Asia/Kolkata')::date - p.start_date age
      from projects p left join project_money m on m.project_id = p.id
      left join (select project_id, sum(amount) paid, max(at) last_at from payments group by project_id) s on s.project_id = p.id
      where p.archived_at is null and p.stage <> 'cancelled')
    select jsonb_build_object(
      'total', (select coalesce(sum(bal), 0) from b where bal > 0),
      'count', (select count(*) from b where bal > 0),
      'delivered', (select coalesce(sum(bal), 0) from b where bal > 0 and stage in ('delivered','closed')),
      'final_stage', (select coalesce(sum(bal), 0) from b where bal > 0 and stage = 'payment'),
      'over_60', (select coalesce(sum(bal), 0) from b where bal > 0 and age > 60),
      'cleared_this_month', (select count(*) from b where total > 0 and bal <= 0 and last_at >= t0),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'code', code, 'client', client, 'service', service, 'stage', stage, 'start_date', start_date, 'age', age,
                 'pending', bal, 'last_paid_at', last_at, 'designer', (select name from profiles where id = b.designer_id))
                 order by (stage in ('delivered','closed','payment')) desc, bal desc), '[]'::jsonb) from b where bal > 0)));
end $$;
revoke execute on function to_collect() from public, anon;
grant execute on function to_collect() to authenticated;
