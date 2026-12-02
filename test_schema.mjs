import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const db = new PGlite();
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const U = { owner: '00000000-0000-0000-0000-000000000001', crm: '00000000-0000-0000-0000-000000000002',
  sales: '00000000-0000-0000-0000-000000000003', head: '00000000-0000-0000-0000-000000000004',
  ajay: '00000000-0000-0000-0000-000000000005', raashith: '00000000-0000-0000-0000-000000000006',
  velu: '00000000-0000-0000-0000-000000000007', ajayr: '00000000-0000-0000-0000-000000000008' };

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated, public;
`);
await db.exec(fs.readFileSync('supabase/schema.sql', 'utf8'));
for (const [k, id] of Object.entries(U)) await db.exec(`insert into auth.users values ('${id}')`);
await db.exec(`insert into profiles(id,username,name,role,team) values
 ('${U.owner}','zameel','Zameel','owner',''),('${U.crm}','akhil','Akhil','crm',''),('${U.sales}','sales1','Sales One','sales',''),
 ('${U.head}','prabha','Prabha','head',''),('${U.ajay}','ajays','Ajay S','lead','Logo'),('${U.raashith}','raashith','Raashith','lead','Packaging'),
 ('${U.velu}','velu','Velu','designer','Logo'),('${U.ajayr}','ajayr','Ajay R','designer','Packaging')`);

const as = async (who) => { await db.exec('reset role'); if (who) { await db.exec(`select set_config('app.uid','${U[who]}',false)`); await db.exec('set role authenticated'); } else { await db.exec(`select set_config('app.uid','',false)`); await db.exec('set role anon'); } };
const q = async (sql, params) => (await db.query(sql, params)).rows;
const fails = async (sql, params) => { try { await db.query(sql, params); return false; } catch (e) { return e.message; } };

// ---- category_of
const cats = await q(`select category_of('Logo') a, category_of('Brand Identity Package') b, category_of('Packaging') c, category_of('Label design') d, category_of('Visiting card') e`);
ok(cats[0].a === 'logo' && cats[0].b === 'package' && cats[0].c === 'other' && cats[0].d === 'other' && cats[0].e === 'other', 'category_of');

// ---- CRM creates projects
await as('crm');
const p1 = (await q(`select create_project('Rifuto','9999900001','Rifuto','Logo',8000,4000,'2026-11-20',$1,$2) id`, [U.velu, U.ajay]))[0].id;
const p2 = (await q(`select create_project('Saranya','9999900002','Saranya Ice','Packaging',4000,2000,'2026-11-22',$1,$2) id`, [U.ajayr, U.raashith]))[0].id;
const p3 = (await q(`select create_project('Dindigul AR','9999900003','AR Foods','Brand Identity Package',20000,10000,'2026-11-10',null,$1) id`, [U.ajay]))[0].id;
ok(!!p1 && !!p2 && !!p3, 'projects created');
ok((await q('select count(*)::int n from projects'))[0].n === 3, 'crm sees all 3');
ok((await q('select count(*)::int n from payments'))[0].n === 3, 'advances logged');
ok((await q(`select code from projects order by code`)).map(r => r.code).join() === 'P-0001,P-0002,P-0003', 'codes sequential');
ok((await fails(`select create_project('','','', 'Logo',1,0,'2026-11-20',null,null)`)) !== false, 'empty client rejected');

// ---- money visibility
await as('ajay');
ok((await q('select code from projects order by code')).map(r => r.code).join() === 'P-0001,P-0003', 'Ajay S sees logo + package only');
ok((await q('select * from project_money')).length === 0, 'lead sees no totals');
ok((await q('select * from payments')).length === 0, 'lead sees no payments');
ok((await fails(`select project_balance('${p1}')`)) !== false, 'lead cannot call balance');
ok((await fails(`insert into projects(code,client,service,start_date) values ('X','x','Logo','2026-11-20')`)) !== false, 'lead cannot insert directly');
ok((await fails(`select create_project('x','','','Logo',1,0,'2026-11-20',null,null)`)) !== false, 'lead cannot create project');
ok((await fails(`select move_stage('${p1}','delivered')`)) !== false, 'lead cannot move stage');
ok((await fails(`select log_('${p1}','NOTE',null,'forged')`)) !== false, 'log_ not callable directly');
ok((await q('select count(*)::int n from project_log'))[0].n === 2, 'lead sees log of own projects only');
await q(`select add_note('${p1}','Direction shared with client')`);
ok((await fails(`select add_note('${p2}','not mine')`)) !== false, 'lead cannot note on others projects');

await as('raashith');
ok((await q('select code from projects')).map(r => r.code).join() === 'P-0002', 'Raashith sees packaging only');

await as('velu');
ok((await q('select code from projects')).map(r => r.code).join() === 'P-0001', 'designer sees own project only');
ok((await q('select * from project_money')).length === 0, 'designer sees no money');

await as('head');
ok((await q('select count(*)::int n from projects'))[0].n === 3, 'head sees all projects');
ok((await q('select * from project_money')).length === 0, 'head sees no money');
ok((await q('select * from payments')).length === 0, 'head sees no payments');

await as('sales');
ok((await q('select count(*)::int n from projects'))[0].n === 0, 'sales sees no projects');
ok((await q('select * from project_money')).length === 0, 'sales sees no money');

await as(null);
ok((await fails('select * from projects')) !== false || (await q('select * from projects')).length === 0, 'anon sees nothing');
ok((await fails('select * from profiles')) !== false, 'anon cannot read profiles');

await as('owner');
ok((await q('select sum(total)::int t from project_money'))[0].t === 32000, 'owner sees all money');

// ---- delivery gate
await as('crm');
ok((await fails(`select move_stage('${p1}','delivered')`)) !== false, 'delivery blocked while balance pending');
ok((await fails(`select move_stage('${p1}','delivered','', true)`)) !== false, 'CRM cannot override');
await q(`select add_payment('${p1}',4000,'payment','Final')`);
ok(Number((await q(`select project_balance('${p1}') b`))[0].b) === 0, 'balance zero after final payment');
await q(`select move_stage('${p1}','delivered','Files sent')`);
ok((await q(`select stage from projects where id='${p1}'`))[0].stage === 'delivered', 'delivered after paying');
await as('owner');
await q(`select move_stage('${p2}','delivered','Owner override',true)`);
ok((await q(`select stage from projects where id='${p2}'`))[0].stage === 'delivered', 'owner can override');
await as('crm');
ok((await fails(`select add_payment('${p1}',-100,'payment')`)) !== false, 'negative payment rejected');
await q(`select add_payment('${p1}',500,'refund','Refund')`);
ok(Number((await q(`select project_balance('${p1}') b`))[0].b) === 500, 'refund raises balance');
ok((await fails(`select move_stage('${p1}','nonsense')`)) !== false, 'unknown stage rejected');

// ---- logo limits: 3 concepts, 5 corrections
let w = [];
for (let i = 1; i <= 4; i++) w.push((await q(`select add_feedback('${p3}','concept','c${i}') w`))[0].w);
await q(`select add_feedback('${p3}','concept','x')`).catch(() => {});
const lw = [];
for (let i = 1; i <= 6; i++) lw.push((await q(`select add_feedback('${p3}','correction','r${i}') w`))[0].w);
// p3 is a brand identity package: never warns
ok(w.every(x => x === '') && lw.every(x => x === ''), 'identity package has no revision cap');
const lg = [];
for (let i = 1; i <= 4; i++) lg.push((await q(`select add_feedback('${p1}','concept','c${i}') w`))[0].w);
ok(lg.slice(0, 3).every(x => x === '') && lg[3] !== '', 'logo warns on 4th concept');
const lc = [];
for (let i = 1; i <= 6; i++) lc.push((await q(`select add_feedback('${p1}','correction','r${i}') w`))[0].w);
ok(lc.slice(0, 5).every(x => x === '') && lc[5] !== '', 'logo warns on 6th correction');
const pk = [];
for (let i = 1; i <= 7; i++) pk.push((await q(`select add_feedback('${p2}','correction','r${i}') w`))[0].w);
ok(pk.every(x => x === ''), 'packaging has no cap');

// ---- leads and sales
await as(null); await db.exec('reset role');
await db.exec(`insert into leads(ext_key,name,phone,service) values ('r1','Anand','9000000001','Logo'),('r2','Bala','9000000002','Packaging')`);
const ids = (await q('select id from leads order by ext_key')).map(r => r.id);
await as('sales');
ok((await q('select count(*)::int n from leads'))[0].n === 2, 'sales sees leads');
await q(`select lead_event('${ids[0]}','call')`);
ok((await q(`select status from leads where id='${ids[0]}'`))[0].status === 'contacted', 'call marks contacted');
ok((await fails(`select set_lead_status('${ids[0]}','won',0)`)) !== false, 'won needs amount');
await q(`select set_lead_status('${ids[0]}','won',8000)`);
const ss = await q(`select * from sales_summary(now() - interval '1 day', now() + interval '1 day')`);
ok(ss.length === 1 && ss[0].person === 'Sales One' && Number(ss[0].won_total) === 8000, 'sales sees own won total');
await as('ajay');
ok((await q('select count(*)::int n from leads'))[0].n === 0, 'team lead cannot see leads');
ok((await q(`select * from sales_summary(now() - interval '1 day', now() + interval '1 day')`)).length === 0, 'team lead gets no sales summary');
await as('crm');
await q(`select create_project('Anand','9000000001','', 'Logo',8000,4000,'2026-11-27',null,$1,'', $2)`, [U.ajay, ids[0]]);
ok((await q(`select project_id from leads where id='${ids[0]}'`))[0].project_id !== null, 'lead linked to project');

// ---- team management + ingest
await as('ajay');
ok((await fails(`select register_profile('${U.velu}','x','X','owner','')`)) !== false, 'lead cannot register profiles');
await as('owner');
await q(`select register_profile('${U.owner}','zameel','Zameel','owner','')`);
ok((await fails(`select set_profile_active('${U.owner}', false)`)) !== false, 'owner cannot switch self off');
await q(`select set_profile_active('${U.velu}', false)`);
await as('velu');
ok((await q('select count(*)::int n from projects'))[0].n === 0, 'inactive user sees nothing');
await as('owner'); await q(`select set_profile_active('${U.velu}', true)`);
await as(null);
const sec = await (async () => { await db.exec('reset role'); return (await q(`select value from app_secrets where key='ingest'`))[0].value; })();
await as(null);
ok((await fails(`select ingest_leads('wrong','[{"ext_key":"z1"}]')`)) !== false, 'wrong secret rejected');
ok((await q(`select ingest_leads('${sec}','[{"ext_key":"z1","name":"Zed","service":"Logo"},{"ext_key":"z2","name":"Zee"}]') n`))[0].n === 2, 'ingest adds 2');
ok((await q(`select ingest_leads('${sec}','[{"ext_key":"z1","name":"Zed"},{"ext_key":"z3","name":"New"}]') n`))[0].n === 1, 'ingest skips duplicates');
ok((await fails(`select * from app_secrets`)) !== false, 'anon cannot read secrets');
await as('owner');
ok((await fails(`select * from app_secrets`)) !== false, 'owner role cannot read secrets via API');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
