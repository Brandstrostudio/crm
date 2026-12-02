-- DAILY BACKUP SUPPORT. Safe to run more than once.
insert into app_secrets(key, value) values ('backup', 'PUT-BACKUP-SECRET-HERE')
  on conflict (key) do update set value = excluded.value;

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
    'work_reports',  (select coalesce(jsonb_agg(to_jsonb(t) order by t.day), '[]'::jsonb) from work_reports t)
  );
end $$;

revoke execute on function export_backup(text) from public, authenticated;
grant  execute on function export_backup(text) to anon;
