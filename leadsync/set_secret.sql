-- Saves the password that the lead-copy script uses. Run once in Supabase SQL Editor.
insert into app_secrets (key, value) values ('ingest', 'PUT-INGEST-SECRET-HERE')
on conflict (key) do update set value = excluded.value;
select 'secret saved' as result;
