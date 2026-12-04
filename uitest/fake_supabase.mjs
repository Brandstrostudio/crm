// Test double of Supabase: real Postgres (PGlite) with the real schema and row-level security, behind the same HTTP routes the app calls.
import http from 'node:http';
import fs from 'node:fs';
import { PGlite } from '../node_modules/@electric-sql/pglite/dist/index.js';

const PORT = Number(process.env.PORT || 54321);
const db = new PGlite();
const ist = (n = 0) => new Date(Date.now() + 19800000 + n * 86400000).toISOString().slice(0, 10);
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const PEOPLE = [ // [n, username, name, role, team]
  [1, 'zameel', 'Zameel', 'owner', ''], [2, 'akhil', 'Akhil', 'crm', ''], [3, 'sales1', 'Zameel Sales', 'sales', ''], [4, 'prabha', 'Prabha', 'head', ''],
  [5, 'ajays', 'Ajay S', 'lead', 'Logo'], [6, 'raashith', 'Raashith', 'lead', 'Packaging'], [7, 'velu', 'Velu', 'designer', 'Logo'], [8, 'ajayr', 'Ajay R', 'designer', 'Packaging']];
const users = new Map(); // email -> {id,password}

await db.exec(`
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated, public;`);
await db.exec(fs.readFileSync('../supabase/schema.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/phase2.sql', 'utf8')); await db.exec(fs.readFileSync('../backup/backup.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/phase3.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/phase4.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/phase5.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/upgrade1.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/arena.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/upgrade2.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/upgrade3.sql', 'utf8')); await db.exec(fs.readFileSync('../supabase/upgrade4.sql', 'utf8'));
for (const [n, u, name, role, team] of PEOPLE) {
  await db.exec(`insert into auth.users values ('${id(n)}'); insert into profiles(id,username,name,role,team) values ('${id(n)}','${u}','${name}','${role}','${team}')`);
  users.set(`${u}@brandstro.team`, { id: id(n), password: 'pass1234' });
}
// seed projects directly (as the database owner)
const seed = [
  // client, service, total, paid, start offset (days ago), stage, stage_since offset, designer, lead
  ['Rifuto Elevators', 'Logo', 8000, 4000, 14, 'revisions', 5, 7, 5],          // logo day 15 of 12 -> late
  ['Dindigul AR Foods', 'Brand Identity Package', 20000, 10000, 6, 'revisions', 2, null, 5], // day 7 of 15 ok
  ['Saranya Ice Cream', 'Packaging', 4000, 2000, 3, 'concepts', 3, 8, 6],       // day 4
  ['Kanz Branding', 'Brand Identity Package', 20000, 12500, 40, 'payment', 9, null, 5], // silent (payment, 9 days)
  ['Byssus', 'Logo', 8000, 5500, 30, 'delivered', 10, 7, 5],                     // delivered, balance pending
  ['Old Closed Co', 'Logo', 6000, 6000, 80, 'closed', 60, 7, 5]];
if (process.env.STRESS) seed.push(['Extraordinarily Long Client Name Private Limited Chennai Branch Office', 'Brand Identity Package', 98765432, 100, 20, 'revisions', 2, null, 5]);
let i = 0;
for (const [c, svc, tot, paid, ago, stage, since, des, lead] of seed) {
  i++;
  await db.query(`insert into projects(code,client,phone,brand,service,start_date,stage,stage_since,designer_id,lead_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [`P-${String(i).padStart(4, '0')}`, c, `98765432${String(10 + i)}`, c.split(' ')[0], svc, ist(-ago), stage, ist(-since), des ? id(des) : null, id(lead)]);
  const pid = (await db.query('select id from projects where code=$1', [`P-${String(i).padStart(4, '0')}`])).rows[0].id;
  await db.query('insert into project_money values ($1,$2)', [pid, tot]);
  if (paid) await db.query(`insert into payments(project_id,amount,kind,note,at) values ($1,$2,'advance','Advance', now() - interval '2 days')`, [pid, paid]);
  await db.query(`insert into project_log(project_id,type,stage,note) values ($1,'CREATE','brief','Project added')`, [pid]);
}
await db.exec(`update project_money set total = total where true; select setval('project_code_seq', 7);`);
await db.exec('update projects set meeting_at = created_at where meeting_at is null');
await db.query(`insert into leads(ext_key,received_at,name,phone,brand,service,requirement) values
  ('l1', now() - interval '13 days','Prasanth Krishnan','9876500001','Reverb Automotive','Logo','Logo designing'),
  ('l2', now() - interval '30 minutes','(no name)','9876500002','Tea shop','All','All'),
  ('l3', now() - interval '2 days','Fara Max','9876500003','FARA GRAPHICS','Logo','Logo design')`);

if (process.env.STRESS) await db.query(`insert into leads(ext_key,received_at,name,phone,brand,service,requirement) values
  ('s1', now() - interval '3 hours','𝐆 𝐔 𝐑 𝐔 ✨🔥','9876500011','Kadalora Kandan Cafe and Restaurant Private Limited Coimbatore Branch','We are looking for a Logo Designing and also brand identity package with packaging labels and brochure design for our new cafe launching soon','We are looking for a Logo Designing and brand identity for our new cafe | IG: @pilot_guru_ https://www.instagram.com/pilot_guru_/reel/CxYzAbCdEfGhIjKlMnOpQrStUvWxYz1234567890abcdefghijklmnopqrstuvwxyz/?utm_source=ig_web_copy_link'),
  ('s2', now() - interval '4 hours','Averyveryveryveryveryveryveryverylongnamewithoutanyspacesatall','9876500012','Averyveryveryveryveryveryverylongbrandwithoutanyspaces','Averyveryveryveryveryveryveryverylongserviceword_withoutspaces_1234567890','x')`);
// ARENA_DEMO=1: local demo data for the Arena screens (made-up people and work, never used on the live site)
if (process.env.ARENA_DEMO) {
  for (const [n, u, name, role, team] of [[9, 'smith', 'Smith', 'designer', 'Logo'], [10, 'giya', 'Giyafrin', 'designer', 'Logo'], [11, 'dinesh', 'Dinesh', 'designer', 'Packaging'], [12, 'liza', 'Liza', 'hr', ''], [13, 'jeni', 'Jeni', 'designer', 'R&D']]) {
    await db.exec(`insert into auth.users values ('${id(n)}'); insert into profiles(id,username,name,role,team) values ('${id(n)}','${u}','${name}','${role}','${team}')`);
    users.set(`${u}@brandstro.team`, { id: id(n), password: 'pass1234' });
  }
  await db.exec(`insert into staff_track(person, track) values ('${id(13)}', 'rnd'), ('${id(11)}', 'intern') on conflict (person) do nothing`);
  const demo = [['Moonbeam Bakery', 'Logo', 9, 5], ['Kovai Spices', 'Packaging', 11, 6], ['Harbor Cafe', 'Logo', 10, 5], ['Vel Textiles', 'Logo', 9, 5], ['Tamarind Foods', 'Packaging', 8, 6], ['Nila Jewels', 'Logo', 7, 5]];
  for (const [c, svc, des, lead] of demo) {
    i++;
    await db.query(`insert into projects(code,client,brand,service,start_date,stage,stage_since,designer_id,lead_id,meeting_at) values ($1,$2,$2,$3,$4,'concepts',$4,$5,$6,now())`, [`P-${String(i).padStart(4, '0')}`, c, svc, ist(-3), id(des), id(lead)]);
    const pid = (await db.query('select id from projects where code=$1', [`P-${String(i).padStart(4, '0')}`])).rows[0].id;
    await db.query('insert into project_money values ($1, 10000)', [pid]);
  }
  await db.exec(`select setval('project_code_seq', ${i}); update arena_proj_hist set valid_from = '-infinity';
    update arena_settings set enabled = true, pilot_start = (date_trunc('week', (now() at time zone 'Asia/Kolkata'))::timestamp - interval '7 days') at time zone 'Asia/Kolkata' where id = 1;`);
  // past working days: some people report every day, some miss a few
  const miss = { 7: [], 8: [2], 9: [1, 4], 10: [3], 11: [0, 1, 2, 3, 4, 5, 6, 7, 8] };
  const days = (await db.query(`select g::date::text d from generate_series((select arena_day_of(pilot_start) from arena_settings)::timestamp, (arena_today() - 1)::timestamp, interval '1 day') g`)).rows.map(r => r.d);
  for (const [who, skip] of Object.entries(miss)) {
    const mine = (await db.query(`select id from projects where designer_id = $1 and stage in ('brief','direction','concepts','revisions')`, [id(Number(who))])).rows;
    for (const [k, d] of days.entries()) {
      if (skip.includes(k) || new Date(d + 'T00:00:00Z').getUTCDay() === 0) continue;
      for (const slot of ['am', 'pm']) await db.query(`insert into daily_checkins(person,day,slot,entries,note,status,submitted_at,late) values ($1,$2,$3,'[]','Worked on concepts and colours','submitted', ($2::date::timestamp + interval '12 hours') at time zone 'Asia/Kolkata', $4) on conflict do nothing`, [id(Number(who)), d, slot, slot === 'pm' && Number(who) === 9 && k % 3 === 0]);
      for (const p of mine) await db.query(`insert into work_reports(project_id,who,day,status,note,updated_at) values ($1,$2,$3,'working','Worked on concept sketches and colour options', ($3::date::timestamp + interval '12 hours') at time zone 'Asia/Kolkata')`, [p.id, id(Number(who)), d]);
    }
  }
}
const jwt = uid => `fake.${uid}`;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const send = (res, code, body) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); };
const TABLES = new Set(['notifications', 'staff_track', 'work_items', 'project_deadlines', 'discovery_templates', 'client_checklist', 'profile_extra', 'profiles', 'stages', 'leads', 'lead_events', 'projects', 'project_money', 'payments', 'project_log', 'feedback', 'work_reports', 'price_list', 'quote_settings', 'quotes', 'discovery']);
const lit = v => v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : Array.isArray(v) && v.length && v.every(x => typeof x === 'string') ? `'{${v.map(x => '"' + x.replace(/[^A-Za-z0-9_. -]/g, '') + '"').join(',')}}'` : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : `'${String(v).replace(/'/g, "''")}'`;
const ident = s => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('bad identifier ' + s); return s; };
const sessionFor = (email, u) => ({ access_token: jwt(u.id), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r' + u.id,
  user: { id: u.id, aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });

async function asUser(uid, fn) {
  return db.transaction(async tx => {
    await tx.exec(`select set_config('app.uid', '${uid || ''}', true)`);
    await tx.exec(uid ? 'set local role authenticated' : 'set local role anon');
    return fn(tx);
  });
}

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = new URL(req.url, 'http://x');
  let body = ''; for await (const ch of req) body += ch;
  const json = body ? JSON.parse(body) : {};
  try {
    if (url.pathname === '/auth/v1/token') {
      const u = users.get(String(json.email).toLowerCase());
      if (!u || u.password !== json.password) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
      return send(res, 200, sessionFor(json.email, u));
    }
    if (url.pathname === '/auth/v1/signup') {
      const email = String(json.email).toLowerCase();
      if (users.has(email)) return send(res, 422, { code: 422, msg: 'User already registered' });
      const n = 100 + users.size, u = { id: id(n), password: json.password };
      users.set(email, u); await db.exec(`insert into auth.users values ('${u.id}')`);
      return send(res, 200, sessionFor(email, u).user);
    }
    if (url.pathname === '/auth/v1/logout') return send(res, 204);
    if (url.pathname === '/auth/v1/user') return send(res, 200, {});
    const auth = (req.headers.authorization || '').replace('Bearer ', '');
    const uid = auth.startsWith('fake.') ? auth.slice(5) : null;
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const fn = ident(url.pathname.split('/').pop());
      const meta = (await db.query(`select proretset, prorettype::regtype::text t from pg_proc where proname=$1`, [fn])).rows[0];
      if (!meta) return send(res, 404, { message: 'no such function' });
      const args = Object.entries(json).map(([k, v]) => `${ident(k)} => ${lit(v)}`).join(', ');
      const rows = await asUser(uid, tx => meta.proretset ? tx.query(`select * from ${fn}(${args})`) : tx.query(`select ${fn}(${args}) as r`));
      if (meta.proretset) return send(res, 200, rows.rows);
      return meta.t === 'void' ? send(res, 204) : send(res, 200, rows.rows[0].r);
    }
    if (url.pathname === '/__test/lead') {   // test hook: a new ManyChat lead arrives
      await db.query(`insert into leads(ext_key,name,phone,service) values ($1,$2,'9876500099','Logo')`, ['t' + Date.now(), json.name || 'Test Lead']);
      return send(res, 200, 1);
    }
    if (url.pathname.startsWith('/rest/v1/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const table = url.pathname.split('/').pop();
      if (!TABLES.has(table)) return send(res, 404, { message: 'no such table' });
      const sel = url.searchParams.get('select') || '*';
      const cols = sel === '*' ? '*' : sel.split(',').map(ident).join(',');
      const where = [];
      for (const [k, v] of url.searchParams) { if (['select', 'order', 'limit', 'offset'].includes(k)) continue; const m = /^eq\.(.*)$/.exec(v); if (m) where.push(`${ident(k)} = ${lit(m[1])}`); const g = /^gte\.(.*)$/.exec(v); if (g) where.push(`${ident(k)} >= ${lit(g[1])}`); }
      const ord = url.searchParams.get('order'); let order = '';
      if (ord) order = ' order by ' + ord.split(',').map(p => { const [c, d] = p.split('.'); return `${ident(c)} ${d === 'desc' ? 'desc' : 'asc'}`; }).join(', ');
      const lim = url.searchParams.get('limit') ? ` limit ${parseInt(url.searchParams.get('limit'), 10)}` : '';
      const q = `select ${cols} from ${table}${where.length ? ' where ' + where.join(' and ') : ''}${order}${lim}`;
      const r = await asUser(uid, tx => tx.query(q));
      if (/count=exact/.test(req.headers.prefer || '')) {   // like PostgREST: total in Content-Range
        const total = (await asUser(uid, tx => tx.query(`select count(*)::int n from ${table}${where.length ? ' where ' + where.join(' and ') : ''}`))).rows[0].n;
        res.writeHead(200, { ...cors, 'Access-Control-Expose-Headers': 'Content-Range', 'Content-Type': 'application/json', 'Content-Range': `0-${Math.max(r.rows.length - 1, 0)}/${total}` });
        return res.end(req.method === 'HEAD' ? '' : JSON.stringify(r.rows));
      }
      return send(res, 200, r.rows);
    }
    send(res, 404, { message: 'not found: ' + url.pathname });
  } catch (e) { send(res, 400, { code: e.code || 'P0001', message: e.message, details: null, hint: null }); }
}).listen(PORT, () => console.log('fake supabase on', PORT));
