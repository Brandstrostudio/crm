-- PHASE 5: closed deals added by the Client Manager + discovery wording. Safe to run more than once.
alter table leads add column if not exists source text not null default 'Instagram';

create or replace function add_closed_deal(
  p_name text, p_phone text, p_brand text, p_service text, p_source text,
  p_amount numeric, p_advance numeric, p_note text default '', p_by uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can do this'; end if;
  if coalesce(trim(p_name),'') = '' and coalesce(trim(p_phone),'') = '' then raise exception 'Enter the client name or phone'; end if;
  if coalesce(p_amount,0) <= 0 then raise exception 'Enter the amount'; end if;
  if coalesce(p_advance,0) < 0 or coalesce(p_advance,0) > p_amount then raise exception 'Advance cannot be more than the deal amount'; end if;
  insert into leads(ext_key, name, phone, brand, service, requirement, status, quote_amount, won_amount, won_advance, won_by, source)
  values ('manual-' || gen_random_uuid()::text, coalesce(nullif(trim(p_name),''),'(no name)'), coalesce(trim(p_phone),''), coalesce(trim(p_brand),''), coalesce(trim(p_service),''),
          coalesce(p_note,''), 'won', p_amount, p_amount, coalesce(p_advance,0), coalesce(p_by, auth.uid()), coalesce(nullif(trim(p_source),''),'Other'))
  returning id into lid;
  insert into lead_events(lead_id, who, type, note) values (lid, auth.uid(), 'note', 'Closed deal added by the Client Manager. Source: ' || coalesce(nullif(trim(p_source),''),'Other'));
  insert into lead_events(lead_id, who, type, note) values (lid, auth.uid(), 'outcome', 'won');
  return lid;
end $$;

create or replace function meeting_done(pid uuid, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can do this'; end if;
  if not exists (select 1 from projects where id = pid) then raise exception 'Project not found'; end if;
  update projects set meeting_at = coalesce(meeting_at, now()) where id = pid;
  perform log_(pid, 'MEETING', null, 'Discovery call done. Sent to the creative team to assign' || case when coalesce(trim(p_note),'') = '' then '' else '. ' || trim(p_note) end);
end $$;

grant select on leads to authenticated;
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;
revoke execute on function log_(uuid, text, text, text) from authenticated;
grant execute on function ingest_leads(text, jsonb) to anon;
grant execute on function export_backup(text) to anon;
revoke execute on function export_backup(text) from authenticated;
