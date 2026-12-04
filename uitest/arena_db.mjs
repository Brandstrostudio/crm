// Shared test helper: a fresh PGlite database with the real schema, phases 2-5 and Arena (loaded twice, as re-running must be safe).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '../node_modules/@electric-sql/pglite/dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const sql = f => fs.readFileSync(path.join(here, '..', f), 'utf8');
export const FILES = ['supabase/schema.sql', 'supabase/phase2.sql', 'backup/backup.sql', 'supabase/phase3.sql', 'supabase/phase4.sql', 'supabase/phase5.sql', 'supabase/upgrade1.sql', 'supabase/arena.sql', 'supabase/upgrade2.sql', 'supabase/upgrade3.sql', 'supabase/upgrade4.sql'];

export async function freshDb({ arenaTwice = true } = {}) {
  const db = new PGlite();
  await db.exec(`
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create role anon nologin; create role authenticated nologin;
    grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated, public;`);
  for (const f of FILES) await db.exec(sql(f));
  if (arenaTwice) { await db.exec(sql('supabase/arena.sql')); await db.exec(sql('supabase/upgrade2.sql')); await db.exec(sql('supabase/upgrade3.sql')); await db.exec(sql('supabase/upgrade4.sql')); }
  return db;
}

// run fn as a logged-in user (row level security and grants apply, like a real API call)
export async function asUser(db, uid, fn) {
  return db.transaction(async tx => {
    await tx.exec(`select set_config('app.uid', '${uid || ''}', true)`);
    await tx.exec(uid ? 'set local role authenticated' : 'set local role anon');
    return fn(tx);
  });
}
export const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
