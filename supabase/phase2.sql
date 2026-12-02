-- PHASE 2: assigning designers, daily work reports, client briefs. Safe to run more than once.

alter table project_log drop constraint if exists project_log_type_check;
alter table project_log add constraint project_log_type_check
  check (type in ('CREATE','STAGE','PAYMENT','FEEDBACK','NOTE','MESSAGE','EDIT','ASSIGN','BRIEF'));

-- One report per person, per project, per day (saving again the same day updates it).
create table if not exists work_reports (
  id         bigserial primary key,
  project_id uuid not null references projects(id) on delete cascade,
  who        uuid not null references profiles(id),
  day        date not null,
  status     text not null check (status in ('working','review','done','blocked','waiting')),
  note       text not null default '',
  updated_at timestamptz not null default now(),
  unique (project_id, who, day)
);
alter table work_reports enable row level security;
drop policy if exists work_reports_read on work_reports;
create policy work_reports_read on work_reports for select to authenticated using (can_see_project(project_id));

-- Team lead (own projects), Creative Head and Owner assign the designer.
create or replace function assign_designer(pid uuid, p_designer uuid, p_lead uuid default null, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
declare pr projects; d profiles; newlead uuid;
begin
  select * into pr from projects where id = pid;
  if pr.id is null then raise exception 'Project not found'; end if;
  if not (app_is('owner','head') or (app_is('lead') and pr.lead_id = auth.uid())) then
    raise exception 'Only the team lead can assign this project';
  end if;
  newlead := pr.lead_id;
  if app_is('owner','head') and p_lead is not null then
    if not exists (select 1 from profiles where id = p_lead and active and role = 'lead') then raise exception 'Pick an active team lead'; end if;
    newlead := p_lead;
  end if;
  if p_designer is null then
    update projects set designer_id = null, lead_id = newlead where id = pid;
    perform log_(pid, 'ASSIGN', null, 'Designer removed');
    return;
  end if;
  select * into d from profiles where id = p_designer and active and role in ('designer','lead');
  if d.id is null then raise exception 'Pick an active designer'; end if;
  update projects set designer_id = p_designer, lead_id = newlead where id = pid;
  perform log_(pid, 'ASSIGN', null, 'Assigned to ' || d.name || case when coalesce(trim(p_note),'') = '' then '' else '. ' || trim(p_note) end);
end $$;

-- Designer / lead: today's report on a project they work on.
create or replace function add_work_report(pid uuid, p_status text, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not app_is('designer','lead') then raise exception 'Not allowed'; end if;
  if not exists (select 1 from projects where id = pid and (designer_id = auth.uid() or lead_id = auth.uid())) then raise exception 'This project is not yours'; end if;
  if coalesce(trim(p_note),'') = '' then raise exception 'Write a line about what you did today'; end if;
  insert into work_reports(project_id, who, day, status, note)
  values (pid, auth.uid(), today, p_status, left(trim(p_note), 1000))
  on conflict (project_id, who, day) do update set status = excluded.status, note = excluded.note, updated_at = now();
end $$;

-- Client Manager / Owner: what the client said, handed to the Creative Head and the team.
create or replace function add_brief(pid uuid, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm') then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_note),'') = '' then raise exception 'Brief is empty'; end if;
  perform log_(pid, 'BRIEF', null, left(trim(p_note), 2000));
end $$;

revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;
revoke execute on function log_(uuid, text, text, text) from authenticated;
grant execute on function ingest_leads(text, jsonb) to anon;
