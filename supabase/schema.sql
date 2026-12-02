-- Brandstro Work System - Phase 1 schema (Supabase / Postgres)
-- Money lives only in project_money + payments, which only Owner and CRM can read.
-- Every write goes through the functions at the bottom, which enforce the rules server-side.


-- ---------------------------------------------------------------- people
create table if not exists profiles (
  id        uuid primary key references auth.users(id) on delete cascade,
  username  text unique not null,
  name      text not null,
  role      text not null check (role in ('owner','crm','sales','head','lead','designer','hr')),
  team      text not null default '',          -- Logo / Packaging / R&D
  active    boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function app_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active
$$;

create or replace function app_name() returns text
language sql stable security definer set search_path = public as $$
  select name from profiles where id = auth.uid() and active
$$;

create or replace function app_is(variadic roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app_role() = any(roles), false)
$$;

-- ---------------------------------------------------------------- stages (editable by Owner)
create table if not exists stages (
  key       text primary key,
  name      text not null,
  owner     text not null check (owner in ('CRM','Team','Client','Done','Off')),
  pos       int  not null,
  logo_due  int  not null default 0,
  package_due int not null default 0,
  other_due int  not null default 0,
  max_wait  int  not null default 0           -- client stages: days before "follow up now"
);

insert into stages (key,name,owner,pos,logo_due,package_due,other_due,max_wait) values
 ('brief','Brief','CRM',1,1,1,1,0),
 ('direction','Direction','Team',2,3,3,2,0),
 ('concepts','Concepts','Team',3,7,7,4,0),
 ('withclient','With client','Client',4,0,0,0,3),
 ('revisions','Revisions','Team',5,12,15,6,0),
 ('payment','Final payment','Client',6,0,0,0,2),
 ('delivered','Delivered','Done',7,0,0,0,0),
 ('closed','Closed','Done',8,0,0,0,0),
 ('hold','On hold','Off',9,0,0,0,0),
 ('cancelled','Cancelled','Off',10,0,0,0,0)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- leads (Owner, CRM, Sales)
create table if not exists leads (
  id          uuid primary key default gen_random_uuid(),
  ext_key     text unique,                    -- row key from the ManyChat sheet, so imports never duplicate
  received_at timestamptz not null default now(),
  name        text not null default '',
  phone       text not null default '',
  brand       text not null default '',
  service     text not null default '',
  requirement text not null default '',
  status      text not null default 'new' check (status in ('new','contacted','spoke','no_answer','quote_sent','won','lost')),
  quote_amount numeric not null default 0,
  won_amount   numeric not null default 0,
  won_by      uuid references profiles(id),
  next_follow_up date,
  project_id  uuid                            -- set when the CRM turns it into a project
);

create table if not exists lead_events (
  id      bigserial primary key,
  lead_id uuid not null references leads(id) on delete cascade,
  at      timestamptz not null default now(),
  who     uuid references profiles(id),
  type    text not null check (type in ('call','whatsapp','outcome','note')),
  note    text not null default ''
);

-- ---------------------------------------------------------------- projects (no money columns)
create or replace function category_of(service text) returns text
language sql immutable as $$
  select case
    when lower(coalesce(service,'')) ~ '(identity|branding|brand book|brand package|brand kit)' then 'package'
    when lower(coalesce(service,'')) ~ '(pack|label)' then 'other'
    when lower(coalesce(service,'')) ~ 'logo' then 'logo'
    else 'other' end
$$;

create table if not exists projects (
  id          uuid primary key default gen_random_uuid(),
  code        text unique not null,           -- P-0001 style, shown to humans
  created_at  timestamptz not null default now(),
  client      text not null,
  phone       text not null default '',
  brand       text not null default '',
  service     text not null,
  category    text generated always as (category_of(service)) stored,
  start_date  date not null,                  -- Day 1
  designer_id uuid references profiles(id),
  lead_id     uuid references profiles(id),   -- the team lead who owns it
  stage       text not null default 'brief' references stages(key),
  stage_since date not null default current_date,
  instagram   text not null default '',
  drive_link  text not null default '',       -- final files folder (filled after the project ends)
  notes       text not null default '',
  source_lead uuid references leads(id)
);

create sequence if not exists project_code_seq start 1;

create table if not exists project_money (
  project_id uuid primary key references projects(id) on delete cascade,
  total      numeric not null default 0 check (total >= 0)
);

create table if not exists payments (
  id         bigserial primary key,
  project_id uuid not null references projects(id) on delete cascade,
  at         timestamptz not null default now(),
  amount     numeric not null check (amount <> 0),   -- negative = refund
  kind       text not null default 'payment' check (kind in ('advance','payment','refund')),
  note       text not null default '',
  who        uuid references profiles(id)
);

-- Everything that happens on a project, without amounts (safe for team leads and designers).
create table if not exists project_log (
  id         bigserial primary key,
  project_id uuid not null references projects(id) on delete cascade,
  at         timestamptz not null default now(),
  who        uuid references profiles(id),
  type       text not null check (type in ('CREATE','STAGE','PAYMENT','FEEDBACK','NOTE','MESSAGE','EDIT')),
  stage      text,
  note       text not null default ''
);

-- Client feedback. Logo projects: 3 concepts and 5 corrections are included.
create table if not exists feedback (
  id         bigserial primary key,
  project_id uuid not null references projects(id) on delete cascade,
  at         timestamptz not null default now(),
  who        uuid references profiles(id),
  kind       text not null check (kind in ('concept','correction')),
  note       text not null default ''
);

-- ---------------------------------------------------------------- row level security
alter table profiles      enable row level security;
alter table stages        enable row level security;
alter table leads         enable row level security;
alter table lead_events   enable row level security;
alter table projects      enable row level security;
alter table project_money enable row level security;
alter table payments      enable row level security;
alter table project_log   enable row level security;
alter table feedback      enable row level security;

-- who may see a project: Owner, CRM, Head see all; a lead or designer sees their own
create or replace function can_see_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from projects p
    where p.id = pid and (
      app_is('owner','crm','head')
      or (app_is('lead','designer') and (p.lead_id = auth.uid() or p.designer_id = auth.uid()))
    )
  )
$$;

drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated using (app_role() is not null);

drop policy if exists stages_read on stages;
create policy stages_read on stages for select to authenticated using (app_role() is not null);
drop policy if exists stages_write on stages;
create policy stages_write on stages for all to authenticated using (app_is('owner')) with check (app_is('owner'));

drop policy if exists leads_rw on leads;
create policy leads_rw on leads for select to authenticated using (app_is('owner','crm','sales'));
drop policy if exists lead_events_rw on lead_events;
create policy lead_events_rw on lead_events for select to authenticated using (app_is('owner','crm','sales'));

drop policy if exists projects_read on projects;
create policy projects_read on projects for select to authenticated using (can_see_project(id));

drop policy if exists money_read on project_money;
create policy money_read on project_money for select to authenticated using (app_is('owner','crm'));
drop policy if exists payments_read on payments;
create policy payments_read on payments for select to authenticated using (app_is('owner','crm'));

drop policy if exists log_read on project_log;
create policy log_read on project_log for select to authenticated using (can_see_project(project_id));
drop policy if exists feedback_read on feedback;
create policy feedback_read on feedback for select to authenticated using (can_see_project(project_id));

-- No direct inserts/updates/deletes from the app: every change goes through the functions below.
revoke insert, update, delete on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------- write functions
create or replace function log_(pid uuid, t text, stg text, n text) returns void
language sql security definer set search_path = public as $$
  insert into project_log(project_id, who, type, stage, note) values (pid, auth.uid(), t, stg, coalesce(n,''))
$$;

-- paid so far and balance (Owner and CRM only)
create or replace function project_balance(pid uuid) returns numeric
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is('owner','crm') then raise exception 'Not allowed'; end if;
  return coalesce((select total from project_money where project_id = pid),0)
       - coalesce((select sum(amount) from payments where project_id = pid),0);
end $$;

create or replace function create_project(
  p_client text, p_phone text, p_brand text, p_service text, p_total numeric, p_advance numeric,
  p_start date, p_designer uuid, p_lead uuid, p_instagram text default '', p_source_lead uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; code text;
begin
  if not app_is('owner','crm') then raise exception 'Only the Owner or CRM can add projects'; end if;
  if coalesce(trim(p_client),'') = '' then raise exception 'Client name is required'; end if;
  if coalesce(trim(p_service),'') = '' then raise exception 'Service is required'; end if;
  if p_total is null or p_total < 0 then raise exception 'Total must be zero or more'; end if;
  if p_advance is null or p_advance < 0 then raise exception 'Advance must be zero or more'; end if;
  code := 'P-' || lpad(nextval('project_code_seq')::text, 4, '0');
  insert into projects(code, client, phone, brand, service, start_date, designer_id, lead_id, instagram, source_lead)
  values (code, trim(p_client), coalesce(p_phone,''), coalesce(p_brand,''), trim(p_service), coalesce(p_start, current_date),
          p_designer, p_lead, coalesce(p_instagram,''), p_source_lead)
  returning id into pid;
  insert into project_money(project_id, total) values (pid, p_total);
  if p_advance > 0 then
    insert into payments(project_id, amount, kind, note, who) values (pid, p_advance, 'advance', 'Advance', auth.uid());
  end if;
  perform log_(pid, 'CREATE', 'brief', 'Project added');
  if p_source_lead is not null then
    update leads set project_id = pid where id = p_source_lead;
  end if;
  return pid;
end $$;

create or replace function move_stage(pid uuid, p_stage text, p_note text default '', p_override boolean default false)
returns void
language plpgsql security definer set search_path = public as $$
declare cur text; bal numeric;
begin
  if not app_is('owner','crm') then raise exception 'Only the Owner or CRM can move stages'; end if;
  select stage into cur from projects where id = pid;
  if cur is null then raise exception 'Project not found'; end if;
  if not exists (select 1 from stages where key = p_stage) then raise exception 'Unknown stage'; end if;
  if p_stage in ('delivered','closed') then
    bal := project_balance(pid);
    if bal > 0 and not (p_override and app_is('owner')) then
      raise exception 'Balance is still pending. Collect the final payment before delivery.';
    end if;
  end if;
  update projects set stage = p_stage, stage_since = current_date where id = pid;
  perform log_(pid, 'STAGE', p_stage, p_note);
end $$;

create or replace function add_payment(pid uuid, p_amount numeric, p_kind text default 'payment', p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm') then raise exception 'Only the Owner or CRM can log payments'; end if;
  if p_amount is null or p_amount = 0 then raise exception 'Amount is required'; end if;
  if p_kind not in ('advance','payment','refund') then raise exception 'Unknown payment type'; end if;
  if p_kind = 'refund' and p_amount > 0 then p_amount := -p_amount; end if;
  if p_kind <> 'refund' and p_amount < 0 then raise exception 'Use the refund type for refunds'; end if;
  if not exists (select 1 from projects where id = pid) then raise exception 'Project not found'; end if;
  insert into payments(project_id, amount, kind, note, who) values (pid, p_amount, p_kind, coalesce(p_note,''), auth.uid());
  perform log_(pid, 'PAYMENT', null, case when p_kind = 'refund' then 'Refund logged' else 'Payment logged' end);
end $$;

-- Logo projects: 3 concepts and 5 corrections are included. Returns a warning text when over the limit.
create or replace function add_feedback(pid uuid, p_kind text, p_note text default '')
returns text
language plpgsql security definer set search_path = public as $$
declare cat text; n int; lim int; warn text := '';
begin
  if not app_is('owner','crm') then raise exception 'Only the Owner or CRM can log client feedback'; end if;
  if p_kind not in ('concept','correction') then raise exception 'Unknown feedback type'; end if;
  select category into cat from projects where id = pid;
  if cat is null then raise exception 'Project not found'; end if;
  insert into feedback(project_id, who, kind, note) values (pid, auth.uid(), p_kind, coalesce(p_note,''));
  perform log_(pid, 'FEEDBACK', null, p_kind || ': ' || coalesce(p_note,''));
  if cat = 'logo' then
    select count(*) into n from feedback where project_id = pid and kind = p_kind;
    lim := case when p_kind = 'concept' then 3 else 5 end;
    if n > lim then
      warn := 'Over the included limit (' || lim || ' ' || p_kind || 's for a logo). Agree extra work with the client.';
    end if;
  end if;
  return warn;
end $$;

create or replace function add_note(pid uuid, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_see_project(pid) then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_note),'') = '' then raise exception 'Note is empty'; end if;
  perform log_(pid, 'NOTE', null, trim(p_note));
end $$;

create or replace function log_message(pid uuid, p_note text default 'WhatsApp opened')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm') then raise exception 'Not allowed'; end if;
  perform log_(pid, 'MESSAGE', null, p_note);
end $$;

create or replace function edit_project(pid uuid, p_designer uuid, p_lead uuid, p_start date, p_drive text, p_notes text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm') then raise exception 'Only the Owner or CRM can edit projects'; end if;
  update projects set designer_id = p_designer, lead_id = p_lead, start_date = coalesce(p_start, start_date),
         drive_link = coalesce(p_drive, drive_link), notes = coalesce(p_notes, notes) where id = pid;
  perform log_(pid, 'EDIT', null, 'Project details updated');
end $$;

-- Sales: log a call/WhatsApp/outcome on a lead, and mark it won with an amount.
create or replace function lead_event(p_lead uuid, p_type text, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm','sales') then raise exception 'Not allowed'; end if;
  if p_type not in ('call','whatsapp','outcome','note') then raise exception 'Unknown event'; end if;
  insert into lead_events(lead_id, who, type, note) values (p_lead, auth.uid(), p_type, coalesce(p_note,''));
  update leads set status = 'contacted' where id = p_lead and status = 'new' and p_type in ('call','whatsapp');
end $$;

create or replace function set_lead_status(p_lead uuid, p_status text, p_amount numeric default 0, p_follow_up date default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm','sales') then raise exception 'Not allowed'; end if;
  if p_status not in ('contacted','spoke','no_answer','quote_sent','won','lost') then raise exception 'Unknown status'; end if;
  if p_status in ('quote_sent','won') and coalesce(p_amount,0) <= 0 then raise exception 'Enter the amount'; end if;
  update leads set status = p_status,
         quote_amount = case when p_status = 'quote_sent' then p_amount else quote_amount end,
         won_amount   = case when p_status = 'won' then p_amount else won_amount end,
         won_by       = case when p_status = 'won' then auth.uid() else won_by end,
         next_follow_up = p_follow_up
   where id = p_lead;
  insert into lead_events(lead_id, who, type, note) values (p_lead, auth.uid(), 'outcome', p_status);
end $$;

-- Sales sees their own won totals; Owner and CRM see everyone's.
create or replace function sales_summary(p_from timestamptz, p_to timestamptz)
returns table (person text, won_count bigint, won_total numeric)
language sql stable security definer set search_path = public as $$
  select pr.name, count(*), coalesce(sum(l.won_amount),0)
  from leads l join profiles pr on pr.id = l.won_by
  where l.status = 'won' and app_is('owner','crm','sales')
    and (app_is('owner','crm') or l.won_by = auth.uid())
    and exists (select 1 from lead_events e where e.lead_id = l.id and e.type = 'outcome' and e.note = 'won'
                and e.at >= p_from and e.at < p_to)
  group by pr.name
$$;

grant execute on all functions in schema public to authenticated;

-- ---------------------------------------------------------------- team management + lead import
-- Owner adds a person: the app creates the login, then registers the profile here.
create or replace function register_profile(p_id uuid, p_username text, p_name text, p_role text, p_team text default '')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner') then raise exception 'Only the Owner can add team members'; end if;
  if p_role not in ('owner','crm','sales','head','lead','designer','hr') then raise exception 'Unknown role'; end if;
  if coalesce(trim(p_username),'') = '' or coalesce(trim(p_name),'') = '' then raise exception 'Username and name are required'; end if;
  insert into profiles(id, username, name, role, team) values (p_id, lower(trim(p_username)), trim(p_name), p_role, coalesce(p_team,''))
  on conflict (id) do update set name = excluded.name, role = excluded.role, team = excluded.team, active = true;
end $$;

create or replace function set_profile_active(p_id uuid, p_active boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner') then raise exception 'Only the Owner can change team members'; end if;
  if p_id = auth.uid() and not p_active then raise exception 'You cannot switch yourself off'; end if;
  update profiles set active = p_active where id = p_id;
end $$;

-- A secret kept in the database lets the lead-copy script add new leads without a login.
create table if not exists app_secrets (key text primary key, value text not null);
alter table app_secrets enable row level security;
insert into app_secrets(key, value) values ('ingest', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

create or replace function ingest_leads(p_secret text, p_rows jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0; c int;
begin
  if p_secret is null or p_secret <> (select value from app_secrets where key = 'ingest') then raise exception 'Not allowed'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into leads(ext_key, received_at, name, phone, brand, service, requirement)
    values (r->>'ext_key', coalesce((r->>'received_at')::timestamptz, now()), left(coalesce(r->>'name',''),120),
            left(coalesce(r->>'phone',''),40), left(coalesce(r->>'brand',''),160), left(coalesce(r->>'service',''),160), left(coalesce(r->>'requirement',''),600))
    on conflict (ext_key) do nothing;
    get diagnostics c = row_count; n := n + c;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- lock down (Supabase grants too much by default)
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on app_secrets from anon, authenticated;
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;
-- internal helper: only other functions may write log rows
revoke execute on function log_(uuid, text, text, text) from authenticated;
-- the lead-copy script runs without a login, so it may call ingest_leads only
grant execute on function ingest_leads(text, jsonb) to anon;
