-- PHASE 4: Client discovery call. Safe to run more than once.
create table if not exists discovery (
  project_id   uuid primary key references projects(id) on delete cascade,
  meet_link    text not null default '',
  answers      jsonb not null default '{}'::jsonb,
  reactions    jsonb not null default '[]'::jsonb,
  decision_maker text not null default '',
  status       text not null default 'draft' check (status in ('draft','ended','sent','confirmed')),
  started_at   timestamptz not null default now(),
  ended_at     timestamptz,
  sent_at      timestamptz,
  confirmed_at timestamptz,
  updated_by   uuid,
  updated_at   timestamptz not null default now()
);
alter table discovery enable row level security;
drop policy if exists discovery_read on discovery;
create policy discovery_read on discovery for select to authenticated
  using (app_is('owner','crm') or (status = 'confirmed' and can_see_project(project_id)));

alter table project_log drop constraint if exists project_log_type_check;
alter table project_log add constraint project_log_type_check
  check (type in ('CREATE','STAGE','PAYMENT','FEEDBACK','NOTE','MESSAGE','EDIT','ASSIGN','BRIEF','MEETING','DISCOVERY'));

-- Save what Akhil has filled in so far (also creates the discovery record the first time)
create or replace function save_discovery(pid uuid, p_meet text, p_answers jsonb, p_reactions jsonb, p_decision text)
returns void
language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can do this'; end if;
  if not exists (select 1 from projects where id = pid) then raise exception 'Project not found'; end if;
  select status into cur from discovery where project_id = pid;
  if cur = 'confirmed' then raise exception 'The client has already confirmed this brief. It is locked.'; end if;
  if cur is null then
    insert into discovery(project_id, meet_link, answers, reactions, decision_maker, updated_by)
    values (pid, coalesce(p_meet,''), coalesce(p_answers,'{}'::jsonb), coalesce(p_reactions,'[]'::jsonb), coalesce(p_decision,''), auth.uid());
    perform log_(pid, 'DISCOVERY', null, 'Discovery call started');
  else
    update discovery set meet_link = coalesce(p_meet,''), answers = coalesce(p_answers,'{}'::jsonb), reactions = coalesce(p_reactions,'[]'::jsonb),
      decision_maker = coalesce(p_decision,''), updated_by = auth.uid(), updated_at = now() where project_id = pid;
  end if;
end $$;

-- ended -> sent -> confirmed (or back to draft to correct a fact before it is confirmed)
create or replace function discovery_status(pid uuid, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can do this'; end if;
  select status into cur from discovery where project_id = pid;
  if cur is null then raise exception 'Start the discovery first'; end if;
  if cur = 'confirmed' then raise exception 'The client has already confirmed this brief. It is locked.'; end if;
  if p_status not in ('draft','ended','sent','confirmed') then raise exception 'Unknown status'; end if;
  update discovery set status = p_status, updated_by = auth.uid(), updated_at = now(),
    ended_at = case when p_status = 'ended' then coalesce(ended_at, now()) else ended_at end,
    sent_at = case when p_status = 'sent' then now() else sent_at end,
    confirmed_at = case when p_status = 'confirmed' then now() else confirmed_at end
  where project_id = pid;
  if p_status = 'ended' then perform log_(pid, 'DISCOVERY', null, 'Discovery call ended. Brief ready to send to the client');
  elsif p_status = 'sent' then perform log_(pid, 'DISCOVERY', null, 'Brief Confirmation sent to the client');
  elsif p_status = 'confirmed' then
    update projects set meeting_at = coalesce(meeting_at, now()) where id = pid;
    perform log_(pid, 'DISCOVERY', null, 'Client confirmed the brief. Sent to the creative head to assign a designer');
  end if;
end $$;

-- Daily backup now also covers quotes and discovery
create or replace function export_backup(p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_secret is distinct from (select value from app_secrets where key = 'backup') then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'exported_at', now(),
    'profiles',      (select coalesce(jsonb_agg(to_jsonb(t) order by t.username), '[]'::jsonb) from profiles t),
    'stages',        (select coalesce(jsonb_agg(to_jsonb(t) order by t.pos), '[]'::jsonb) from stages t),
    'leads',         (select coalesce(jsonb_agg(to_jsonb(t) order by t.received_at), '[]'::jsonb) from leads t),
    'lead_events',   (select coalesce(jsonb_agg(to_jsonb(t) order by t.at), '[]'::jsonb) from lead_events t),
    'projects',      (select coalesce(jsonb_agg(to_jsonb(t) order by t.code), '[]'::jsonb) from projects t),
    'project_money', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from project_money t),
    'payments',      (select coalesce(jsonb_agg(to_jsonb(t) order by t.at), '[]'::jsonb) from payments t),
    'project_log',   (select coalesce(jsonb_agg(to_jsonb(t) order by t.at), '[]'::jsonb) from project_log t),
    'feedback',      (select coalesce(jsonb_agg(to_jsonb(t) order by t.at), '[]'::jsonb) from feedback t),
    'work_reports',  (select coalesce(jsonb_agg(to_jsonb(t) order by t.day), '[]'::jsonb) from work_reports t),
    'quotes',        (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from quotes t),
    'price_list',    (select coalesce(jsonb_agg(to_jsonb(t) order by t.pos), '[]'::jsonb) from price_list t),
    'quote_settings',(select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from quote_settings t),
    'discovery',     (select coalesce(jsonb_agg(to_jsonb(t) order by t.started_at), '[]'::jsonb) from discovery t)
  );
end $$;

grant select on discovery to authenticated;
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;
revoke execute on function log_(uuid, text, text, text) from authenticated;
grant execute on function ingest_leads(text, jsonb) to anon;
grant execute on function export_backup(text) to anon;
revoke execute on function export_backup(text) from authenticated;
