// Brandstro Arena: database tests (scoring, XP, fairness, privacy, safety). Run: node uitest/arena_sql_test.mjs
import { freshDb, asUser, uid } from './arena_db.mjs';

let passed = 0; const fails = [];
const check = (c, m) => { if (c) passed++; else { fails.push(m); console.log('FAIL:', m); } };
const lit = v => v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : Array.isArray(v) && v.length && v.every(x => typeof x === 'string') ? `'{${v.map(x => '"' + x.replace(/[^A-Za-z0-9_. -]/g, '') + '"').join(',')}}'` : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : `'${String(v).replace(/'/g, "''")}'`;
const call = (db, who, fn, args = {}) => asUser(db, uid(who), tx => tx.query(`select ${fn}(${Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(', ')}) as r`)).then(r => r.rows[0].r);
const fails_ = async (p, re) => { try { await p; return false; } catch (e) { return re ? re.test(e.message) : true; } };
const one = async (db, q, p = []) => (await db.query(q, p)).rows[0];
const xpOf = async (db, n) => Number((await one(db, 'select coalesce(sum(xp),0) s from arena_xp where person=$1', [uid(n)])).s);
const istDay = (off = 0) => new Date(Date.now() + 19800000 + off * 86400000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const mondayOf = ymd => { const d = new Date(ymd + 'T00:00:00Z'); return addDays(ymd, -((d.getUTCDay() + 6) % 7)); };
// same formula as arena_points, written separately so the test checks it
const formula = (u, w, q, t) => { const c = [[40, u], [35, w], [15, q], [10, t]].filter(x => x[1] !== null); const den = c.reduce((a, x) => a + x[0], 0); return den ? Math.round(1000 * c.reduce((a, x) => a + x[0] * Math.min(1, Math.max(0, x[1])), 0) / den) : null; };

const PEOPLE = [[1, 'zameel', 'Zameel', 'owner', ''], [2, 'akhil', 'Akhil', 'crm', ''], [3, 'sales1', 'Zameel Sales', 'sales', ''], [4, 'prabha', 'Prabha', 'head', ''],
  [5, 'ajays', 'Ajay S', 'lead', 'Logo'], [6, 'raashith', 'Raashith', 'lead', 'Packaging'], [7, 'velu', 'Velu', 'designer', 'Logo'], [8, 'ajayr', 'Ajay R', 'designer', 'Packaging'],
  [9, 'smith', 'Smith', 'designer', 'Logo'], [10, 'giya', 'Giyafrin', 'designer', 'Logo'], [11, 'test', 'Test Account', 'designer', 'Logo'], [12, 'jeni', 'Jeni', 'designer', 'R&D'], [13, 'liza', 'Liza', 'hr', '']];
async function seedPeople(db) {
  for (const [n, u, name, role, team] of PEOPLE) { await db.query('insert into auth.users values ($1)', [uid(n)]); await db.query('insert into profiles(id,username,name,role,team) values ($1,$2,$3,$4,$5)', [uid(n), u, name, role, team]); }
}
let pc = 0;
async function project(db, { service = 'Logo', designer = null, lead = 5, stage = 'revisions', start, since, meeting = '2000-01-01', total = 10000, paid = 0 }) {
  pc++;
  const r = await one(db, `insert into projects(code,client,service,start_date,stage,stage_since,designer_id,lead_id,meeting_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [`P-${String(pc).padStart(4, '0')}`, `Client ${pc}`, service, start, stage, since || start, designer && uid(designer), lead && uid(lead), meeting]);
  await db.query('insert into project_money values ($1,$2)', [r.id, total]);
  if (paid) await db.query(`insert into payments(project_id,amount,kind,note) values ($1,$2,'advance','Advance')`, [r.id, paid]);
  return r.id;
}
// a daily report written on a past day (as the app would have saved it that day at noon IST)
const report = (db, n, pid, day, status = 'working', note = 'Worked on the concepts today') =>
  db.query(`insert into work_reports(project_id,who,day,status,note,updated_at) values ($1,$2,$3,$4,$5, ($3::date::timestamp + interval '12 hours') at time zone 'Asia/Kolkata')
            on conflict (project_id,who,day) do update set status=excluded.status, note=excluded.note, updated_at=excluded.updated_at`, [pid, uid(n), day, status, note]);

// a check-in submitted on a past day (11:00 IST, or late)
const checkin = (db, n, day, slot, late = false) => db.query(`insert into daily_checkins(person, day, slot, entries, note, status, submitted_at, late)
  values ($1, $2, $3, '[]', 'Worked on the concepts', 'submitted', ($2::date::timestamp + interval '11 hours') at time zone 'Asia/Kolkata', $4) on conflict do nothing`, [uid(n), day, slot, late]);
const both = async (db, n, days) => { for (const d of days) { await checkin(db, n, d, 'am'); await checkin(db, n, d, 'pm'); } };

// =====================================================================================================
// PART A: a finished week in the past (score, fairness, days off, ties, snapshot, privacy)
// =====================================================================================================
{
  const db = await freshDb();
  await seedPeople(db);
  const W = mondayOf(addDays(istDay(), -14)), D = i => addDays(W, i);   // Mon..Sun = D(0)..D(6)
  await db.query(`update arena_settings set enabled = true, pilot_start = ($1::date::timestamp at time zone 'Asia/Kolkata') where id = 1`, [W]);
  await db.query(`update arena_rules set effective_from = '1999-01-01' where key = 'daily_reports' and version = 2`);   // the old per-project daily rule is off for this test week too
  check((await one(db, `select arena_points(0.9, 0.8, 1, 1) p`)).p === 890, 'published example: 90/80/100/100 = 890');
  check((await one(db, `select arena_points(1, 1, null, null) p`)).p === 1000 && (await one(db, `select arena_points(0, 0, 0, 0) p`)).p === 0, '0% and 100% cases');
  check((await one(db, `select arena_points(null, null, null, null) p`)).p === null, 'no applicable work = no score');
  check((await one(db, `select arena_points(1.5, -1, null, null) p`)).p === formula(1, 0, null, null), 'attainment is capped to 0..1');

  // Velu: 7 logo projects, all on time. Ajay R: 2 packaging projects. Smith: 2 logo projects, one late. Giyafrin: assigned on Friday. Jeni: opted out. Test account: excluded.
  const velu = []; for (let i = 0; i < 7; i++) velu.push(await project(db, { designer: 7, start: D(-1) }));
  const ajayr = [await project(db, { service: 'Packaging', designer: 8, lead: 6, start: D(0) }), await project(db, { service: 'Packaging', designer: 8, lead: 6, start: D(0) })];
  const smithOk = await project(db, { designer: 9, start: D(-1) }), smithLate = await project(db, { designer: 9, stage: 'concepts', start: D(-10), since: D(0) });
  const giya = await project(db, { designer: null, start: D(-1) });
  const jeni = await project(db, { designer: 12, start: D(-1) });
  const test = await project(db, { designer: 11, start: D(-1) });
  const oldLate = await project(db, { designer: 9, stage: 'revisions', start: D(-60), since: D(-20) });   // already late before the pilot: must not count
  await db.query(`update arena_proj_hist set valid_from = '-infinity'`);
  await db.query(`insert into arena_proj_hist(project_id, valid_from, designer_id, lead_id, stage, stage_since, start_date, service, meeting_at)
                  select id, ($2::date::timestamp at time zone 'Asia/Kolkata') - interval '1 hour', $3, lead_id, stage, stage_since, start_date, service, meeting_at from projects where id = $1`, [giya, D(4), uid(10)]);
  await db.query(`insert into arena_days_off(day, person, note) values ($1, null, 'Holiday'), ($2, $3, ''), ($4, $5, ''), ($6, $5, ''), ($7, $5, '')`, [D(1), D(2), uid(7), D(0), uid(10), D(2), D(3)]);
  await db.query(`insert into arena_players(person, public) values ($1, false)`, [uid(12)]);
  await db.query(`insert into arena_players(person, excluded) values ($1, true)`, [uid(11)]);

  await report(db, 7, velu[0], D(-1));                                   // before the pilot: nothing
  for (const d of [0, 3, 4, 5]) for (const p of velu) await report(db, 7, p, D(d));   // Tue holiday, Wed off, Sun not a work day
  await report(db, 7, velu[0], D(0), 'working', 'Changed the note again, same day');   // a re-save earns nothing more
  for (const d of [0, 2, 3, 4, 5]) for (const p of ajayr) await report(db, 8, p, D(d));
  for (const d of [0, 2, 3, 4, 5]) { await report(db, 9, smithOk, D(d), d === 5 ? 'review' : 'working'); if (d !== 2) await report(db, 9, smithLate, D(d), d === 5 ? 'review' : 'working'); await report(db, 9, oldLate, D(d)); }
  await report(db, 10, giya, D(4), 'working', 'ok');                     // too short to count
  await report(db, 10, giya, D(5));
  for (const d of [0, 2, 3, 4, 5]) { await report(db, 12, jeni, D(d)); await report(db, 11, test, D(d)); }
  await both(db, 7, [D(0), D(3), D(4), D(5)]);
  await both(db, 8, [D(0), D(2), D(3), D(4), D(5)]);
  await both(db, 9, [D(0), D(3), D(4), D(5)]); await checkin(db, 9, D(2), 'am');   // Smith: Wednesday evening check-in missing
  await both(db, 10, [D(4), D(5)]); await both(db, 12, [D(0), D(2), D(3), D(4), D(5)]); await both(db, 11, [D(0), D(2), D(3), D(4), D(5)]);
  await db.query(`update arena_reviews set status = 'accepted', reviewed_at = ($2::date::timestamp + interval '15 hours') at time zone 'Asia/Kolkata', reviewer = $3 where project_id = $1`, [smithOk, D(5), uid(5)]);
  await db.query(`update arena_reviews set status = 'returned', reviewed_at = ($2::date::timestamp + interval '15 hours') at time zone 'Asia/Kolkata', reviewer = $3, review_note = 'Thicker strokes' where project_id = $1`, [smithLate, D(5), uid(5)]);

  check(await xpOf(db, 7) === 4 * (6 * 5 + 20), `Velu: 4 days x (6 project updates capped x 5 + 2 check-ins x 10) = 200 (got ${await xpOf(db, 7)})`);
  check((await one(db, `select count(*)::int n from arena_xp where person = $1 and arena_day_of(at) = $2`, [uid(7), D(-1)])).n === 0, 'no XP before the pilot start');
  check(await xpOf(db, 9) === 70 + 60 + 90, `Smith: 14 project updates x5 + 2 reviews x30 + 9 check-ins x10 = 220 (got ${await xpOf(db, 9)})`);
  check(await xpOf(db, 10) === 45, `Giyafrin: a 2-character project note earns nothing, a real one +5, 4 check-ins +40 (got ${await xpOf(db, 10)})`);
  check(await xpOf(db, 11) === 0, 'excluded test account earns nothing');

  const sc = async n => (await one(db, `select arena_score($1, $2, $3) s`, [uid(n), W, D(6)])).s;
  const sv = await sc(7), sa = await sc(8), ss = await sc(9), sg = await sc(10), sj = await sc(12);
  check(sv.score === 1000 && sv.eligible_days === 4, `Velu (7 projects, holiday + day off skipped): 1000 over 4 days (got ${sv.score}/${sv.eligible_days})`);
  check(sa.score === 1000, `Ajay R (2 projects) scores the same as Velu (7 projects) for the same completeness (got ${sa.score})`);
  const expSmith = formula(4.5 / 5, 4 / 8, 1 / 2, null);   // Wednesday: only the pre-lunch check-in
  check(ss.score === expSmith, `Smith: updates 90%, on time 50%, quality 50% = ${expSmith} (got ${ss.score} ${JSON.stringify([ss.updates.attainment, ss.work.attainment, ss.quality.attainment])})`);
  check(Number(ss.work.attainment) === 0.5, 'a project already late before the pilot is left out; sent-for-review days are left out');
  check(sg.provisional === true && sg.eligible_days === 2, 'Giyafrin: only 2 eligible days -> provisional');
  check(sj.score === 1000, 'Jeni (opted out) still gets her own score');
  check((await one(db, `select arena_streak($1, $2) n`, [uid(7), D(6)])).n === 4, 'streak skips Sunday, the holiday and the day off');
  await db.query(`update daily_checkins set late = true where person = $1 and day = $2 and slot = 'pm'`, [uid(8), D(5)]);
  check(Number((await sc(8)).updates.attainment) === Number(((4 + 0.75) / 5).toFixed(4)), 'a late check-in counts half');
  await db.query(`update daily_checkins set late = false where person = $1 and day = $2 and slot = 'pm'`, [uid(8), D(5)]);

  // client waiting: one of Ajay R's projects goes to the client from Wednesday -> not due, no penalty
  await db.query(`insert into arena_proj_hist(project_id, valid_from, designer_id, lead_id, stage, stage_since, start_date, service, meeting_at)
                  select id, ($2::date::timestamp at time zone 'Asia/Kolkata') - interval '1 hour', designer_id, lead_id, 'withclient', $2::date, start_date, service, meeting_at from projects where id = $1`, [ajayr[1], D(2)]);
  await db.query(`delete from work_reports where project_id = $1 and day >= $2`, [ajayr[1], D(2)]);
  check((await sc(8)).score === 1000, 'waiting for the client does not lower the designer\'s score');

  // ranking, ties, provisional, opt-out, excluded; the week is finalized because it ended more than 2 days ago
  const board = await call(db, 7, 'arena_board', { p_week: W });
  const names = board.rows.map(r => r.displayName);
  check(board.final === true, 'past week is final');
  check(JSON.stringify(board.rows.map(r => [r.displayName, r.rank])) === JSON.stringify([['Ajay', 1], ['Velu', 1], ['Smith', 3]]), `ties share rank 1, next is 3 (got ${JSON.stringify(board.rows)})`);
  check(!names.includes('Giyafrin') && !names.includes('Jeni') && !names.includes('Test'), 'provisional, opted-out and excluded people are not on the board');
  check(board.rows.every(r => JSON.stringify(Object.keys(r).sort()) === '["avatar","displayName","leaguePoints","rank"]'), 'board rows carry ONLY displayName, photo, rank, leaguePoints');
  check(JSON.stringify(Object.keys(board).sort()) === '["computed_at","enabled","final","rows","week_end","week_start"]', 'board has no other top-level data');
  const teams = await call(db, 4, 'arena_team_board', { p_week: W });
  const logo = teams.teams.find(t => t.team === 'Logo'), pack = teams.teams.find(t => t.team === 'Packaging');
  check(logo.points === Math.round((1000 + ss.score) / 2) && logo.rank === 1, `Logo team = average of its ranked designers (got ${JSON.stringify(logo)})`);
  check(pack.provisional === true && pack.points === null, 'a team with fewer than 2 ranked designers is provisional (no points shown)');
  check(teams.teams.every(t => JSON.stringify(Object.keys(t).sort()) === '["points","provisional","rank","team"]'), 'team board: team, rank, points only');
  check(!board.rows.some(r => r.displayName === 'Ajay S'), 'team leads are not on the individual board');
  await report(db, 9, smithOk, D(2), 'done', 'Late edit after the week was final');
  const board2 = await call(db, 7, 'arena_board', { p_week: W });
  check(JSON.stringify(board2.rows) === JSON.stringify(board.rows), 'final week snapshot does not change afterwards');
  const champs = (await db.query("select text from arena_feed where kind = 'champion' order by text")).rows.map(r => r.text);
  check(champs.length === 2 && champs.every(t => /won the week of/.test(t)), 'both week winners are celebrated: ' + champs.join(' / '));

  // privacy at the database layer
  check(await fails_(asUser(db, uid(7), tx => tx.query('select * from arena_xp'))), 'designer cannot read the XP ledger directly');
  check(await fails_(asUser(db, uid(7), tx => tx.query('select * from arena_week_snap'))), 'designer cannot read score snapshots directly');
  check(await fails_(asUser(db, uid(7), tx => tx.query(`select arena_award('${uid(7)}','daily_reports','x','x','hack', now())`))), 'designer cannot call the internal award function');
  check(await fails_(asUser(db, uid(7), tx => tx.query(`select arena_score('${uid(9)}','${W}','${D(6)}')`))), 'designer cannot read another person\'s score breakdown');
  check(await fails_(call(db, 7, 'arena_admin'), /Owner/), 'designer cannot open the owner controls');
  check(await fails_(call(db, 4, 'arena_admin'), /Owner/), 'Creative Head cannot open the owner controls');
  const adm = await call(db, 1, 'arena_admin');
  check(adm.players.some(p => p.name === 'Smith'), 'owner sees each person in the control center');
  check(await fails_(asUser(db, null, tx => tx.query(`select arena_board()`))), 'not logged in: no leaderboard');
  console.log('part A done');
}

// =====================================================================================================
// PART B: today, through the same functions the app calls (reviews, CRM, assignment, rules, safety)
// =====================================================================================================
{
  const db = await freshDb();
  await seedPeople(db);
  const T = istDay();
  await db.query(`update arena_settings set enabled = true, pilot_start = now() - interval '2 days', work_days = '{1,2,3,4,5,6,7}' where id = 1`);
  const p1 = await project(db, { designer: 7, start: addDays(T, -2) });
  const p2 = await project(db, { designer: 5, start: addDays(T, -2) });             // Ajay S designs this one himself
  const p3 = await project(db, { designer: 9, start: addDays(T, -2) });
  await db.query(`update arena_proj_hist set valid_from = '-infinity'`);

  await call(db, 7, 'add_work_report', { pid: p1, p_status: 'review', p_note: 'Three concepts ready for review' });
  check(await xpOf(db, 7) === 35, `report sent for review: 30 + project update 5 = 35 (got ${await xpOf(db, 7)})`);
  await call(db, 7, 'add_work_report', { pid: p1, p_status: 'review', p_note: 'Three concepts ready for review' });
  await call(db, 7, 'add_work_report', { pid: p1, p_status: 'review', p_note: 'Three concepts ready, small fix' });
  check(await xpOf(db, 7) === 35, 'saving again / double click earns nothing more');
  const rq = await call(db, 5, 'arena_review_queue');
  check(rq.length === 1 && rq[0].designer === 'Velu', 'team lead sees the waiting review');
  check((await call(db, 6, 'arena_review_queue')).length === 0, 'the other team\'s lead does not see it');
  check(await fails_(call(db, 7, 'arena_review', { p_id: rq[0].id, p_accept: true }), /team lead|Creative Head/), 'designer cannot approve');
  check(await fails_(call(db, 6, 'arena_review', { p_id: rq[0].id, p_accept: true }), /team lead|Creative Head/), 'other team lead cannot approve');
  check(await fails_(call(db, 5, 'arena_review', { p_id: rq[0].id, p_accept: false, p_note: '' }), /Write what needs to change/), 'sending back needs a reason');
  await call(db, 5, 'arena_review', { p_id: rq[0].id, p_accept: true, p_note: 'Nice' });
  check(await xpOf(db, 7) === 60 && await xpOf(db, 5) === 15, 'accept: designer +25, reviewer +15');
  check(await fails_(call(db, 5, 'arena_review', { p_id: rq[0].id, p_accept: true }), /already/), 'cannot review twice');
  check((await one(db, `select count(*)::int n from project_log where project_id = $1 and note like 'Review accepted by Ajay S%'`, [p1])).n === 1, 'review shows in the project history');
  const feedOther = await call(db, 8, 'arena_feed', { p_after: 0 });
  check(feedOther.events.some(e => e.text === "Velu's work was accepted in review"), 'the team sees the review win of Velu');
  check(feedOther.events.every(e => JSON.stringify(Object.keys(e).sort()) === '["at","id","kind","text"]'), 'feed items carry only id, time, kind and text');
  check(!(await call(db, 7, 'arena_feed', { p_after: 0 })).events.some(e => /^Velu/.test(e.text)), 'you do not get your own win as a team pop-up');
  check(!JSON.stringify(feedOther).includes('Client'), 'no client names in celebrations');
  check((await call(db, 8, 'arena_feed', {})).events.length === 0, 'first visit: nothing old pops up');

  await call(db, 5, 'add_work_report', { pid: p2, p_status: 'review', p_note: 'My own logo concepts' });
  const own = (await call(db, 5, 'arena_review_queue'));
  check(own.length === 0, 'a lead does not get his own work to review');
  const ownId = (await one(db, `select id from arena_reviews where project_id = $1`, [p2])).id;
  check(await fails_(call(db, 5, 'arena_review', { p_id: ownId, p_accept: true }), /own work/), 'no self-approval');
  await call(db, 4, 'arena_review', { p_id: ownId, p_accept: false, p_note: 'Try a bolder mark' });
  const me5 = await call(db, 5, 'arena_me');
  check(me5.missions.some(m => m.title.startsWith('Changes asked')), 'sent back work shows as a mission for the designer');
  check((await one(db, `select count(*)::int n from project_log where note like 'Sent back for changes by Prabha: Try a bolder mark'`)).n === 1, 'send-back reason goes to the project history');

  // CRM: discovery, brief, handover, payment, delivery, closing and moving back
  const p4 = await project(db, { designer: null, start: T, meeting: null, total: 8000, paid: 4000 });
  await call(db, 2, 'save_discovery', { pid: p4, p_meet: 'meet.google.com/x', p_answers: {}, p_reactions: [], p_decision: '' });
  for (const st of ['ended', 'sent', 'confirmed']) await call(db, 2, 'discovery_status', { pid: p4, p_status: st });
  check(await xpOf(db, 2) === 70, `discovery 25 + brief sent 20 + handover 25 = 70 (got ${await xpOf(db, 2)})`);
  await call(db, 2, 'meeting_done', { pid: p4 });
  check(await xpOf(db, 2) === 70, 'handover is not paid twice');
  await call(db, 2, 'add_payment', { pid: p4, p_amount: 4000, p_kind: 'payment' });
  await call(db, 2, 'add_payment', { pid: p4, p_amount: 500, p_kind: 'refund' });
  check(await xpOf(db, 2) === 90, 'payment entered +20, refund +0');
  await call(db, 2, 'add_payment', { pid: p4, p_amount: 500, p_kind: 'payment' });
  await call(db, 2, 'move_stage', { pid: p4, p_stage: 'delivered' });
  await call(db, 2, 'move_stage', { pid: p4, p_stage: 'closed' });
  const before = await xpOf(db, 2);
  check(before === 90 + 20 + 30 + 20, `delivered +30, closed +20 (got ${before})`);
  await call(db, 2, 'move_stage', { pid: p4, p_stage: 'revisions' });
  check(await xpOf(db, 2) === before - 50, 'moving a closed project back takes those points back (audited reversal rows)');
  check((await one(db, `select count(*)::int n from arena_xp where kind = 'reversal'`)).n === 2, 'two reversal rows, nothing deleted');

  // assignment on time (first designer only)
  const p5 = await project(db, { designer: null, start: T, meeting: new Date(Date.now() - 3600000).toISOString() });
  const h0 = await xpOf(db, 4);
  await call(db, 4, 'assign_designer', { pid: p5, p_designer: uid(9) });
  check(await xpOf(db, 4) === h0 + 20, 'Creative Head: project assigned within 24 hours +20');
  await call(db, 4, 'assign_designer', { pid: p5, p_designer: uid(7) });
  check(await xpOf(db, 4) === h0 + 20, 'changing the designer earns nothing');
  const p6 = await project(db, { designer: null, start: T, meeting: new Date(Date.now() - 5 * 86400000).toISOString() });
  const l0 = await xpOf(db, 5);
  await call(db, 5, 'assign_designer', { pid: p6, p_designer: uid(7) });
  check(await xpOf(db, 5) === l0, 'late assignment earns nothing (and loses nothing)');
  await call(db, 1, 'assign_designer', { pid: p6, p_designer: uid(9) });
  check(await xpOf(db, 1) === 0, 'the founder never earns Arena points');

  // own settings, aliases, appeals, days off
  check(await fails_(call(db, 9, 'arena_set_me', { p_public: true, p_alias: 'x'.repeat(30) }), /24/), 'alias max 24 characters');
  await call(db, 9, 'arena_set_me', { p_public: true, p_alias: 'Pixel King' });
  check((await call(db, 9, 'arena_me')).player.alias === 'Pixel King', 'alias saved');
  await call(db, 9, 'arena_appeal', { p_week: T, p_message: 'My Monday report is missing' });
  check((await call(db, 1, 'arena_admin')).appeals.length === 1, 'owner sees the appeal');
  check(await fails_(call(db, 7, 'arena_day_off_set', { p_day: T }), /Owner or HR/), 'designer cannot add days off');
  await call(db, 13, 'arena_day_off_set', { p_day: addDays(T, 1), p_note: 'Diwali' });
  check((await one(db, 'select count(*)::int n from arena_days_off')).n === 1, 'HR can add a holiday');

  // celebrations: level titles, opt-out, owner switch
  await call(db, 9, 'arena_set_me', { p_public: true, p_alias: 'Pixel King', p_celebrate: false });
  await db.query(`insert into arena_xp(person, rule_key, rule_version, xp, source, idem) values ($1,'daily_reports',1,600,'test','t-smith'), ($2,'daily_reports',1,600,'test','t-giya')`, [uid(9), uid(10)]);
  const lv = (await db.query("select text from arena_feed where kind = 'level'")).rows.map(r => r.text);
  check(lv.includes('Giyafrin reached Level 5 · Explorer'), 'new level title is celebrated: ' + lv.join(' / '));
  check(!lv.some(t => /Pixel|Smith/.test(t)), 'someone who switched celebrations off is not announced');
  await call(db, 1, 'arena_settings_set', { p: { celebrations: false } });
  check((await call(db, 8, 'arena_feed', { p_after: 0 })).events.length === 0, 'owner switch: celebrations off for everyone');
  await call(db, 1, 'arena_settings_set', { p: { celebrations: true } });
  check(await fails_(asUser(db, uid(8), tx => tx.query('select * from arena_feed'))), 'feed table cannot be read directly');

  // two daily check-ins (separate from project updates) and the private Team Lead report
  const v0 = await xpOf(db, 9);
  check(await fails_(call(db, 9, 'save_checkin', { p_slot: 'am', p_entries: [{ project_id: p1, progress: 'in_progress', note: 'not mine' }], p_submit: true }), /not yours/), 'cannot report on someone else\'s project');
  check(await fails_(call(db, 9, 'save_checkin', { p_slot: 'am', p_entries: [{ project_id: p3, progress: 'in_progress', note: '' }], p_submit: true }), /Write a line/), 'an empty check-in cannot be submitted');
  await call(db, 9, 'save_checkin', { p_slot: 'am', p_entries: [{ project_id: p3, progress: 'in_progress', note: 'Sketching concepts' }], p_submit: false });
  check(await xpOf(db, 9) === v0, 'a draft earns nothing');
  const am = await call(db, 9, 'save_checkin', { p_slot: 'am', p_entries: [{ project_id: p3, progress: 'in_progress', note: 'Sketching concepts', next: 'Colour' }], p_submit: true });
  check(am.status === 'submitted' && await xpOf(db, 9) === v0 + 10, 'pre-lunch check-in +10');
  await call(db, 9, 'save_checkin', { p_slot: 'am', p_entries: [{ project_id: p3, progress: 'review', note: 'Edited after submitting' }], p_submit: true });
  const am2 = (await call(db, 9, 'my_checkins', {})).items.find(x => x.slot === 'am');
  check(am2.edits === 1 && am2.submitted_at === am.submitted_at && await xpOf(db, 9) === v0 + 10, 'editing keeps the first submission time, counts the edit, no extra XP');
  await db.query(`update work_settings set pm_due = '00:00:01'`);
  const pm = await call(db, 9, 'save_checkin', { p_slot: 'pm', p_entries: [], p_note: 'No assigned work today, helped with mockups', p_no_work: true, p_submit: true });
  check(pm.late === true && await xpOf(db, 9) === v0 + 20, 'end-of-day check-in after the due time is marked late (still +10)');
  check((await one(db, `select count(*)::int n from work_reports where who = $1 and day = ist_today()`, [uid(9)])).n === 0, 'check-ins do not create project updates');
  check(await fails_(call(db, 5, 'save_checkin', { p_slot: 'am', p_entries: [], p_note: 'lead trying', p_no_work: true, p_submit: true }), /Only designers/), 'team leads do not post designer check-ins');
  const view = await call(db, 4, 'checkins_for', {});
  check(view.people.some(p => p.name === 'Smith' && p.am && p.pm), 'Creative Head sees the check-ins');
  const lv5 = await call(db, 6, 'checkins_for', {});
  check(!lv5.people.some(p => p.team === 'Logo') && lv5.people.some(p => p.team === 'R&D'), 'Packaging lead sees own team and shared R&D, not Logo');
  check(await fails_(call(db, 2, 'checkins_for', {}), /Not allowed/), 'the Client Manager cannot read designer check-ins');
  check(await fails_(call(db, 5, 'save_team_report', { p: { achievements: '' }, p_submit: true }), /achieved/), 'empty team report cannot be submitted');
  const tr = await call(db, 5, 'save_team_report', { p: { achievements: 'Two logos approved', tomorrow: 'Start Kanz' }, p_submit: true });
  check(tr.status === 'submitted' && tr.counts && typeof tr.counts.active === 'number', 'team report saved with counts from the CRM');
  check((await one(db, `select coalesce(sum(xp),0)::int s from arena_xp where person = $1 and rule_key = 'team_report'`, [uid(5)])).s === 15, 'team report +15 for the lead');
  check((await call(db, 4, 'team_reports_list', {})).items.some(x => x.achievements === 'Two logos approved'), 'Creative Head reads the team report');
  check((await call(db, 1, 'team_reports_list', {})).items.length === 1, 'Founder reads the team report');
  check((await call(db, 6, 'team_reports_list', {})).items.length === 0, 'the other Team Lead does not see it');
  check(await fails_(call(db, 2, 'team_reports_list', {}), /Not allowed/), 'the Client Manager cannot read team reports');
  check(await fails_(asUser(db, uid(2), tx => tx.query('select * from team_reports'))), 'the Client Manager cannot read the table directly either');
  check(await fails_(call(db, 7, 'team_reports_list', {}), /Not allowed/), 'designers cannot read team reports');
  check(await fails_(call(db, 2, 'work_settings_set', { p: { am_due: '09:00' } }), /Owner/), 'only the Owner changes report times');

  // ---- upgrade 2: client checklist, profile, monthly report, founder stats, HR
  await call(db, 2, 'checklist_mark', { pid: p4, p_step: 'agreement', p_done: true, p_note: 'Sent on WhatsApp' });
  check((await one(db, `select count(*)::int n from client_checklist where project_id = $1 and step = 'agreement'`, [p4])).n === 1, 'Client Manager ticks "Agreement shared"');
  check((await one(db, `select count(*)::int n from project_log where project_id = $1 and note like 'Checklist: Agreement shared%'`, [p4])).n === 1, 'the tick goes to the project history');
  check(await fails_(call(db, 7, 'checklist_mark', { pid: p4, p_step: 'agreement', p_done: true })), 'a designer cannot tick the client checklist');
  check(await fails_(asUser(db, uid(7), tx => tx.query('select * from client_checklist')).then(r => { if (!r.rows.length) throw new Error('none'); })), 'designers do not see the checklist');
  check(await fails_(call(db, 9, 'set_my_profile', { p_name: 'X' }), /2 to 40/), 'name must be 2-40 letters');
  check(await fails_(call(db, 9, 'set_my_profile', { p_name: null, p_avatar: 'javascript:alert(1)' }), /JPG/), 'only real image data is accepted');
  await call(db, 9, 'set_my_profile', { p_name: 'Smith K', p_avatar: 'data:image/jpeg;base64,AAAA' });
  check((await one(db, `select name from profiles where id = $1`, [uid(9)])).name === 'Smith K', 'own name updated');
  await call(db, 2, 'move_stage', { pid: p4, p_stage: 'closed' });
  const p4code = (await one(db, 'select code from projects where id = $1', [p4])).code;
  const mr = await call(db, 1, 'monthly_report', {});
  check(mr.money === true && mr.completed.some(x => x.code === p4code && x.value === 8000 && x.status === 'Paid'), 'Founder monthly report: completed project with value and Paid');
  const mrh = await call(db, 4, 'monthly_report', {});
  check(mrh.money === false && mrh.collect === true && mrh.completed.some(x => x.code === p4code && x.value === null && x.pending === 0 && x.status === 'Paid'), 'Creative Head monthly report: pending only, no project values');
  const mrl = await call(db, 5, 'monthly_report', {});
  check(mrl.money === false && mrl.completed.every(x => x.value === null && x.paid === null) && JSON.stringify(mrl).indexOf('"value":1') < 0, 'Team Lead monthly report: no amounts');
  check((await call(db, 9, 'monthly_report', {})).completed.every(x => x.designer === 'Smith K'), 'designer sees only own projects');
  check(await fails_(call(db, 3, 'monthly_report', {})), 'sales has no monthly project report');
  const os = await call(db, 1, 'owner_stats', {});
  check(os.projects && os.money && os.leads && typeof os.leads.not_called === 'number' && os.reporting.checkins_due >= 0, 'founder statistics');
  check(await fails_(call(db, 4, 'owner_stats', {}), /Owner/) && await fails_(call(db, 13, 'owner_stats', {}), /Owner/), 'only the founder gets company statistics');
  // HR: attendance, leave (excuses check-ins), salary, payroll, cash book
  const T0 = istDay();
  await call(db, 13, 'hr_attendance_set', { p_person: uid(7), p_day: T0, p_status: 'present', p_in: '09:55', p_out: '18:30' });
  const att = await call(db, 13, 'hr_attendance', { p_day: T0 });
  check(att.people.some(p => p.name === 'Velu' && p.status === 'present' && p.late === true), 'HR marks attendance; 9:55 shows late');
  check(!att.people.some(p => p.role === 'owner'), 'the founder is not in the attendance list');
  check(await fails_(call(db, 13, 'hr_attendance_set', { p_person: uid(7), p_day: T0, p_status: 'present', p_in: '18:00', p_out: '09:00' }), /before in time/), 'out before in is refused');
  const lid = await call(db, 13, 'hr_leave_add', { p_person: uid(8), p_from: T0, p_to: addDays(T0, 1), p_kind: 'sick' });
  check((await one(db, `select count(*)::int n from arena_days_off where person = $1 and note = 'Leave'`, [uid(8)])).n === 2, 'leave marks the days off (check-ins excused)');
  await call(db, 13, 'hr_pay_set', { p_person: uid(7), p_salary: 30000 });
  await call(db, 13, 'hr_attendance_set', { p_person: uid(7), p_day: addDays(T0, -1), p_status: 'absent' });
  const pr = await call(db, 13, 'hr_payroll', {});
  const vp = pr.rows.find(r => r.name === 'Velu');
  check(vp && vp.base === 30000 && vp.deduction > 0 && vp.net === vp.base - vp.deduction, `payroll from attendance (absent day deducted): ${vp && vp.net}`);
  await call(db, 13, 'hr_payroll_set', { p_id: vp.id, p_adjustment: 500, p_note: 'Bonus' });
  await call(db, 13, 'hr_payroll_pay', { p_id: vp.id, p_mode: 'bank' });
  check(await fails_(call(db, 13, 'hr_payroll_set', { p_id: vp.id, p_adjustment: 1 }), /draft/), 'a paid payslip cannot be changed');
  const cid = await call(db, 13, 'hr_cash_add', { p_day: T0, p_direction: 'out', p_category: 'Tea & snacks', p_amount: 250, p_mode: 'cash' });
  await call(db, 13, 'hr_cash_add', { p_day: T0, p_direction: 'in', p_category: 'Petty cash top-up', p_amount: 2000 });
  await call(db, 13, 'hr_cash_remove', { p_id: cid, p_reason: 'Typed twice' });
  const cb = await call(db, 13, 'hr_cash_list', {});
  check(cb.items.some(i => i.category === 'Salary' && i.amount === vp.net + 500) && cb.cash_in === 2000 && cb.cash_out === vp.net + 500, 'salary payment goes to the cash book; removed entries do not count');
  check(await fails_(call(db, 2, 'hr_cash_list', {}), /HR or the Owner/) && await fails_(call(db, 7, 'hr_payroll', {}), /HR or the Owner/), 'Client Manager and designers cannot open HR money');
  check(await fails_(asUser(db, uid(13), tx => tx.query('select * from payments'))).valueOf() || (await asUser(db, uid(13), tx => tx.query('select * from payments'))).rows.length === 0, 'HR does not see client payments');
  check((await call(db, 1, 'hr_cash_list', {})).cash_in === 2000, 'the Owner sees the cash book');

  // rule change applies from now on only
  await call(db, 1, 'arena_rule_set', { p_key: 'payment_entered', p_xp: 40, p_active: true });
  const p7 = await project(db, { designer: null, start: T, total: 5000 });
  await call(db, 2, 'add_payment', { pid: p7, p_amount: 1000, p_kind: 'advance' });
  check((await one(db, `select xp from arena_xp where person = $1 and rule_key = 'payment_entered' order by at desc, id desc limit 1`, [uid(2)])).xp === 40, 'new rule version used for new events');
  check((await one(db, `select count(*)::int n from arena_xp where rule_key = 'payment_entered' and xp = 20`)).n === 2, 'earlier points keep the old value');
  check(await fails_(call(db, 4, 'arena_rule_set', { p_key: 'payment_entered', p_xp: 400, p_active: true }), /Owner/), 'only the owner changes rules');

  // reconcile is safe to repeat
  await call(db, 1, 'arena_reconcile');
  check((await call(db, 1, 'arena_reconcile')) === 0, 'second reconcile adds nothing');

  // a broken Arena never blocks CRM work
  await db.query('alter table arena_xp rename to arena_xp_off');
  const ok = await call(db, 9, 'add_work_report', { pid: p3, p_status: 'working', p_note: 'Still saves when Arena breaks' }).then(() => true, () => false);
  await db.query('alter table arena_xp_off rename to arena_xp');
  check(ok, 'CRM report saves even if Arena processing fails');
  check((await one(db, 'select count(*)::int n from arena_errors')).n >= 1, 'the failure is written to arena_errors');

  // switched off: CRM works, Arena is quiet
  await call(db, 1, 'arena_settings_set', { p: { enabled: false } });
  const xpBefore = await xpOf(db, 9);
  await call(db, 9, 'add_work_report', { pid: p3, p_status: 'review', p_note: 'Arena off, report still saved' });
  check(await xpOf(db, 9) === xpBefore, 'no points while Arena is off');
  check((await call(db, 9, 'arena_me')).enabled === false && (await call(db, 9, 'arena_board')).enabled === false, 'Arena screens report "off"');
  check((await one(db, `select count(*)::int n from work_reports where project_id = $1 and note like 'Arena off%'`, [p3])).n === 1, 'the report itself is saved');
  check(await fails_(call(db, 1, 'arena_settings_set', { p: { enabled: true, pilot_start: '' } }), /pilot start/), 'cannot switch on without a pilot start');
  check((await one(db, `select count(*)::int n from arena_audit where action = 'settings'`)).n >= 1, 'settings changes are audited');
  console.log('part B done');
}

// =====================================================================================================
// PART C: upgrade 3 — notifications, deadlines, urgent, delete approval, R&D routing, training, questions, HR accounts
// =====================================================================================================
{
  const db = await freshDb();
  await seedPeople(db);
  const T = istDay();
  await db.query(`update arena_settings set enabled = true, pilot_start = now() - interval '2 days', work_days = '{1,2,3,4,5,6,7}' where id = 1`);
  await db.query(`insert into staff_track(person, track) values ($1, 'rnd'), ($2, 'intern')`, [uid(12), uid(8)]);
  const notes = async n => (await one(db, `select coalesce(jsonb_agg(title order by id), '[]'::jsonb) t from notifications where person = $1`, [uid(n)])).t;
  const pA = await project(db, { designer: null, start: addDays(T, -1) });
  await call(db, 4, 'assign_designer', { pid: pA, p_designer: uid(7) });
  check((await notes(7)).some(x => x.startsWith('New project for you')), 'designer is told about a new project');
  const mine = await call(db, 7, 'my_notifications', {});
  check(mine.unread >= 1 && mine.items.every(x => JSON.stringify(Object.keys(x).sort()) === '["body","created_at","id","kind","project_id","read","severity","tab","title"]'), 'own inbox, safe fields');
  check((await asUser(db, uid(7), tx => tx.query('select * from notifications'))).rows.every(r => r.person === uid(7)), 'nobody reads other people\'s notifications');
  await call(db, 7, 'notifications_read', {});
  check((await call(db, 7, 'my_notifications', {})).unread === 0, 'mark all read');
  check(await fails_(asUser(db, uid(7), tx => tx.query("select notify_scan()"))), 'the scan is not callable by staff');

  // scheduled checks: stage due yesterday / two days ago, check-in not posted
  const pLate = await project(db, { designer: 9, stage: 'concepts', start: addDays(T, -7) });     // logo concepts due day 7 -> yesterday
  const pLate2 = await project(db, { designer: 9, stage: 'concepts', start: addDays(T, -8) });    // due 2 days ago -> escalation
  await db.query(`update work_settings set am_due = '00:00:01'`);
  await db.query("select notify_scan()");
  check((await notes(9)).some(x => x.startsWith('Late: ')), 'designer gets a late alert');
  check((await notes(2)).some(x => x.startsWith('Late: ')), 'Client Manager gets the late alert too');
  check((await notes(4)).some(x => x.startsWith('Still late (+1 day)')) && (await notes(1)).some(x => x.startsWith('Still late (+1 day)')), '+1 day: Creative Head and Founder are alerted');
  check((await notes(9)).some(x => x === 'Pre-lunch check-in not posted'), 'missing check-in alert');
  const n0 = (await one(db, 'select count(*)::int n from notifications')).n; await db.query("select notify_scan()");
  check((await one(db, 'select count(*)::int n from notifications')).n === n0, 'running the scan again repeats nothing');

  // client deadline and urgent
  check(await fails_(call(db, 7, 'set_client_deadline', { pid: pA, p_date: addDays(T, 10) })), 'designer cannot change the client deadline');
  await call(db, 2, 'set_client_deadline', { pid: pA, p_date: addDays(T, 10) });
  check(await fails_(call(db, 2, 'set_client_deadline', { pid: pA, p_date: addDays(T, 12) }), /why/), 'changing a set deadline needs a reason');
  await call(db, 2, 'set_client_deadline', { pid: pA, p_date: addDays(T, 12), p_reason: 'Client added a variant' });
  check((await one(db, 'select count(*)::int n from project_deadlines where project_id = $1', [pA])).n === 2 && (await notes(7)).some(x => x.startsWith('Client deadline changed')), 'deadline history kept; designer told');
  check(await fails_(call(db, 2, 'set_urgent', { pid: pA, p_on: true, p_note: '' }), /urgent/), 'urgent needs a note');
  await call(db, 2, 'set_urgent', { pid: pA, p_on: true, p_note: 'Client launch moved to Monday' });
  check((await notes(7)).some(x => x.startsWith('URGENT')) && (await notes(4)).some(x => x.startsWith('URGENT')) && (await notes(1)).some(x => x.startsWith('URGENT')), 'urgent reaches designer, Creative Head and Founder');

  // delete request -> founder approval -> archived (kept)
  check(await fails_(call(db, 7, 'request_delete', { pid: pA, p_reason: 'mistake entry' }), /Client Manager/), 'only the Client Manager can ask to delete');
  const rid = await call(db, 2, 'request_delete', { pid: pA, p_reason: 'Created twice by mistake' });
  check(await fails_(call(db, 2, 'request_delete', { pid: pA, p_reason: 'again please' }), /already/), 'no duplicate requests');
  check((await notes(1)).some(x => x.startsWith('Delete request')), 'Founder is told');
  check(await fails_(call(db, 2, 'decide_delete', { p_id: rid, p_approve: true }), /Founder/), 'Client Manager cannot approve');
  await call(db, 1, 'decide_delete', { p_id: rid, p_approve: true, p_note: 'OK' });
  check((await asUser(db, uid(7), tx => tx.query('select id from projects where id = $1', [pA]))).rows.length === 0, 'archived project disappears for the team');
  check((await asUser(db, uid(1), tx => tx.query('select archived_at from projects where id = $1', [pA]))).rows[0].archived_at !== null, 'the Founder still sees it (archived, not erased)');
  check((await one(db, 'select count(*)::int n from project_log where project_id = $1', [pA])).n > 0, 'history kept');
  await call(db, 1, 'restore_project', { pid: pA });
  check((await asUser(db, uid(7), tx => tx.query('select id from projects where id = $1', [pA]))).rows.length === 1, 'Founder can restore');

  // R&D routing: only the Client Manager assigns R&D tasks to R&D people
  const pN = await project(db, { service: 'Naming', designer: null, lead: null, start: T });
  check(await fails_(call(db, 5, 'rnd_assign', { pid: pN, p_kind: 'naming', p_title: '10 name options', p_assignee: uid(12) }), /Client Manager/), 'a Team Lead cannot assign R&D work');
  check(await fails_(call(db, 1, 'rnd_assign', { pid: pN, p_kind: 'naming', p_title: '10 name options', p_assignee: uid(12) }), /Client Manager/), 'not even the Owner (no bypass)');
  check(await fails_(call(db, 2, 'rnd_assign', { pid: pN, p_kind: 'naming', p_title: '10 name options', p_assignee: uid(7) }), /R&D team/), 'R&D work goes to R&D people only');
  const wi = await call(db, 2, 'rnd_assign', { pid: pN, p_kind: 'research', p_title: 'Competitor research', p_assignee: uid(12), p_due: addDays(T, 2) });
  check((await asUser(db, uid(12), tx => tx.query('select id from projects where id = $1', [pN]))).rows.length === 1, 'the R&D person can open the project');
  await call(db, 12, 'work_item_update', { p_id: wi, p_status: 'review', p_note: 'Done', p_output: 'drive link' });
  check(await fails_(call(db, 7, 'work_item_update', { p_id: wi, p_status: 'doing' }), /not yours/), 'others cannot move the task');
  await call(db, 4, 'work_item_review', { p_id: wi, p_accept: true });
  check((await one(db, `select coalesce(sum(xp),0)::int s from arena_xp where person = $1 and rule_key = 'rnd_research'`, [uid(12)])).s === 20, 'accepted research +20 XP');
  check((await notes(2)).some(x => x.startsWith('R&D accepted')), 'Client Manager told to hand over');
  const pL = await project(db, { designer: null, start: T });
  check(await fails_(call(db, 5, 'assign_designer', { pid: pL, p_designer: uid(12) }), /R&D/), 'Team Lead cannot make R&D staff the main designer');
  check(await fails_(call(db, 5, 'assign_designer', { pid: pL, p_designer: uid(8) }), /other team/), 'an intern of the other team cannot be assigned');

  // weekly training
  await call(db, 4, 'log_training', { p_day: T, p_title: 'Logo grids', p_attendees: [uid(7), uid(9)] });
  await call(db, 4, 'log_training', { p_day: T, p_title: 'Colour theory' });
  check((await one(db, `select coalesce(sum(xp),0)::int s from arena_xp where person = $1 and rule_key = 'training_conducted'`, [uid(4)])).s === 50, 'training +50 once per week for the Creative Head');
  check((await one(db, `select coalesce(sum(xp),0)::int s from arena_xp where person = $1 and rule_key = 'training_attended'`, [uid(7)])).s === 10, 'attendee +10');
  check(await fails_(call(db, 7, 'log_training', { p_day: T, p_title: 'x' })), 'designers do not log trainings');

  // editable discovery questions: versions pinned on new calls
  const secs = [{ key: 'business', title: 'Business', brief: 'Business', qs: [{ id: 'b1', t: 'What does your business do?', k: 'must' }, { id: 'n1', t: 'New question: launch date?', k: 'if' }] }];
  check(await fails_(call(db, 7, 'discovery_template_publish', { p_sections: secs })), 'designers cannot edit the questions');
  check(await fails_(call(db, 2, 'discovery_template_publish', { p_sections: [{ key: 'x', title: 'X', qs: [{ id: 'a', t: 'one?', k: 'must' }, { id: 'a', t: 'two?', k: 'must' }] }] }), /same id/), 'duplicate question ids refused');
  const v = await call(db, 2, 'discovery_template_publish', { p_sections: secs, p_note: 'added launch date' });
  const pD = await project(db, { designer: null, start: T, meeting: null });
  await call(db, 2, 'save_discovery', { pid: pD, p_meet: '', p_answers: {}, p_reactions: [], p_decision: '' });
  check((await one(db, 'select template_version v from discovery where project_id = $1', [pD])).v === v, 'a new discovery call uses the published version');

  // HR accounts and reminders; founder stats with a date range
  const acc = await call(db, 13, 'hr_accounts', {});
  check(typeof acc.client_income === 'number' && Array.isArray(acc.receivables), 'HR sees the accounts (client income, receivables)');
  check(await fails_(call(db, 2, 'hr_accounts', {})) && await fails_(call(db, 4, 'hr_accounts', {})), 'others cannot open the accounts');
  await call(db, 13, 'hr_remind', { p_title: 'Pay the electricity bill', p_due: addDays(T, 2) });
  check((await notes(1)).some(x => x === 'Pay the electricity bill'), 'HR reminder reaches the Founder');
  const st = await call(db, 1, 'owner_stats', { p_from: addDays(T, -30), p_to: T });
  check(st.days === 31 && 'expenses' in st.money && 'collected_all_time' in st.money && 'trainings' in st.reporting, 'founder statistics for any date range');
  check(await fails_(call(db, 1, 'owner_stats', { p_from: T, p_to: addDays(T, -1) }), /before/), 'end before start refused');
  // monthly report: projects onboarded this month, their pending balance, KPIs, trend
  await call(db, 2, 'create_project', { p_client: 'Onboard Test', p_phone: '', p_brand: 'OT', p_service: 'Logo', p_total: 10000, p_advance: 3000, p_start: T, p_designer: uid(9), p_lead: uid(5) });
  const mo = await call(db, 1, 'monthly_report', {});
  const row = mo.onboarded.find(x => x.client === 'Onboard Test');
  check(!!row && row.value === 10000 && row.advance === 3000 && row.pending === 7000 && row.status === 'Balance pending' && row.work === 'In progress', 'monthly report lists a project onboarded this month with its pending balance');
  check(mo.onboard.count >= 1 && mo.onboard.pending >= 7000 && mo.onboard.advance >= 3000 && mo.onboard.by_service.Logo && typeof mo.onboard.collected_pct === 'number', 'onboarded KPIs: count, value, advance, pending, service mix');
  check(mo.trend.length === 6 && mo.trend[5].onboarded === mo.onboard.count && mo.ageing && mo.ageing.total >= 7000 && typeof mo.cash.received === 'number' && mo.cash.from_new >= 3000, '6-month trend, balance ageing and cash received');
  check(mo.prev && typeof mo.prev.count === 'number', 'last month for comparison');
  for (const who of [2, 4]) {   // Client Manager and Creative Head: only what is still to be collected (owner decision 4 Dec 2026)
    const mc = await call(db, who, 'monthly_report', {});
    const rc = mc.onboarded.find(x => x.client === 'Onboard Test');
    const founderOnly = ['value', 'advance', 'paid', 'avg_value', 'advance_pct', 'collected_pct', 'cancelled_value', 'by_source'].filter(k => k in mc.onboard);
    check(mc.money === false && mc.collect === true && rc.pending === 7000 && rc.value === null && rc.advance === null && rc.paid === null && !founderOnly.length
      && mc.onboard.pending >= 7000 && Object.values(mc.onboard.by_service).every(v => !('value' in v) && 'pending' in v) && mc.cash === null && mc.ageing.total >= 7000
      && mc.trend.every(t => t.value === null && t.received === null && t.pending !== null) && mc.people.every(p => p.value === null && p.collected === null) && !('value' in mc.prev),
      `${who === 2 ? 'Client Manager' : 'Creative Head'}: pending balances only, no money received or project values`);
  }
  const tc = await call(db, 2, 'to_collect', {});
  const tci = tc.items.find(x => x.client === 'Onboard Test');
  check(tc.total >= 7000 && tci && tci.pending === 7000 && !('total' in tci) && !('paid' in tci) && typeof tc.cleared_this_month === 'number', 'to-collect list: client by client, pending only');
  check((await call(db, 4, 'to_collect', {})).count === tc.count, 'Creative Head gets the same to-collect list');
  check(await fails_(call(db, 5, 'to_collect', {})) && await fails_(call(db, 7, 'to_collect', {})) && await fails_(call(db, 13, 'to_collect', {})), 'Team Leads, designers and HR do not get the to-collect list');
  const mol = await call(db, 5, 'monthly_report', {});
  check(mol.onboarded.some(x => x.client === 'Onboard Test') && mol.onboarded.every(x => x.value === null && x.pending === null) && !('pending' in mol.onboard) && !('by_service' in mol.onboard) && mol.ageing === null && mol.cash === null && mol.trend.every(x => x.value === null), 'Team Lead sees onboarded work and counts, never amounts');
  check(!(await call(db, 7, 'monthly_report', {})).onboarded.some(x => x.client === 'Onboard Test'), 'a designer sees only own onboarded projects');
  const os2 = await call(db, 1, 'owner_stats', { p_from: addDays(T, -30), p_to: T });
  check(os2.onboarded.count >= 1 && os2.onboarded.pending >= 7000 && os2.ageing.total >= 7000, 'founder statistics include onboarded projects and balance ageing');
  check(await fails_(call(db, 1, 'onboard_kpis', { p_from: T, p_to: T })) && await fails_(call(db, 1, 'balance_ageing', {})), 'the KPI helpers cannot be called from the app');
  console.log('part C done');
}

// ---------------------------------------------------------------- part D: old-sheet import, "please confirm" checks, cash book balance
{
  const db = await freshDb();
  await seedPeople(db);
  const T = istDay();
  const p1 = await project(db, { start: addDays(T, -20), total: 20000, paid: 12000 });
  const p2 = await project(db, { start: addDays(T, -20), total: 10000 });
  await db.query(`insert into payments(project_id, amount, kind, note, who) values ($1, 12000, 'payment', 'typed twice', $2)`, [p1, uid(2)]);
  const dup = (await one(db, 'select id from payments where project_id = $1 and who is not null', [p1])).id;
  const mk = (key, role, pid, choices, rec) => db.query(`insert into data_checks(key, batch, role, project_id, title, choices, recommended) values ($1, 'b1', $2, $3, $4, $5::jsonb, $6)`, [key, role, pid, 'Check ' + key, JSON.stringify(choices), rec]);
  await mk('dup', 'crm', p1, [{ key: 'remove', label: 'Remove', actions: [{ op: 'remove_payment', payment: String(dup) }] }, { key: 'keep', label: 'Keep' }], 'remove');
  await mk('pay', 'crm', p2, [{ key: 'add', label: 'Add', actions: [{ op: 'add_payment', project: p2, amount: 3000, kind: 'advance', at: '2026-11-26T12:00:00+05:30' }, { op: 'set_total', project: p2, total: 9000 }, { op: 'set_stage', project: p2, stage: 'payment' }] }], 'add');
  await mk('del', 'crm', p2, [{ key: 'del', label: 'Delete', actions: [{ op: 'delete_project', project: p2, reason: 'Duplicate of another project' }] }], 'del');
  await mk('sal', 'hr', null, [{ key: 'm', label: 'Save', actions: [{ op: 'set_salary', person: uid(7), amount: 12000 }] }], 'm');
  await db.query("select data_checks_notify('b1')");
  check(Number((await one(db, "select count(*) n from notifications where kind = 'check'")).n) === 2, 'one alert each for the Client Manager and HR');
  const m2 = await call(db, 2, 'data_checks_mine', {});
  check(m2.total === 3 && m2.open.length === 3 && m2.open.every(c => c.choices.every(x => !('actions' in x))), 'Client Manager sees own 3 checks, without the internal actions');
  check((await call(db, 1, 'data_checks_mine', {})).total === 4 && (await call(db, 13, 'data_checks_mine', {})).total === 1 && (await call(db, 7, 'data_checks_mine', {})).total === 0, 'Founder sees all, HR own, designers none');
  check(await fails_(call(db, 13, 'data_check_answer', { p_id: m2.open[0].id, p_choice: 'remove' }), /someone else/), 'HR cannot answer the Client Manager checks');
  check(await fails_(call(db, 2, 'data_check_answer', { p_id: m2.open[0].id, p_choice: 'nope' }), /Pick one/), 'an unknown answer is refused');
  const idOf = k => one(db, 'select id from data_checks where key = $1', [k]).then(r => r.id);
  await call(db, 2, 'data_check_answer', { p_id: await idOf('dup'), p_choice: 'remove', p_note: 'typed twice' });
  check(Number((await one(db, 'select sum(amount) s from payments where project_id = $1', [p1])).s) === 12000, 'duplicate payment removed');
  check(await fails_(call(db, 2, 'data_check_answer', { p_id: await idOf('dup'), p_choice: 'keep' }), /Already answered/), 'a check cannot be answered twice');
  await call(db, 2, 'data_check_answer', { p_id: await idOf('pay'), p_choice: 'add' });
  const pr2 = await one(db, 'select p.stage, m.total, (select sum(amount) from payments where project_id = p.id) paid, (select count(*) from payments where project_id = p.id and who is null) nowho from projects p join project_money m on m.project_id = p.id where p.id = $1', [p2]);
  check(pr2.stage === 'payment' && Number(pr2.total) === 9000 && Number(pr2.paid) === 3000 && Number(pr2.nowho) === 1, 'confirmed answer adds the payment, fixes the value and the stage');
  check(Number((await one(db, "select count(*) n from arena_xp where person = $1 and kind = 'award'", [uid(2)])).n) === 0, 'confirming old data earns no Arena points');
  await call(db, 2, 'data_check_answer', { p_id: await idOf('del'), p_choice: 'del' });
  check((await one(db, 'select archived_at from projects where id = $1', [p2])).archived_at === null && Number((await one(db, "select count(*) n from delete_requests where project_id = $1 and status = 'pending'", [p2])).n) === 1, 'Client Manager delete answer only asks the Founder');
  await call(db, 13, 'data_check_answer', { p_id: await idOf('sal'), p_choice: 'm' });
  check(Number((await one(db, 'select monthly_salary s from staff_pay where person = $1', [uid(7)])).s) === 12000, 'HR confirms a salary');
  const ov = await call(db, 1, 'data_checks_overview', {});
  check(ov.by_role.crm.done === 3 && ov.by_role.hr.done === 1 && ov.answered.length === 4 && ov.answered.some(a => a.answer_note === 'typed twice'), 'Founder overview: progress and answers with notes');
  check(await fails_(call(db, 2, 'data_checks_overview', {})) && await fails_(call(db, 2, 'data_check_do', { a: {}, c: null })), 'overview is Founder only; the action runner cannot be called');
  // cash book: client receipts are not counted twice; account balance
  await db.query(`insert into cashbook(day, direction, category, amount, mode, note, src) values ($1, 'in', 'Client payment', 5000, 'bank', 'x', 's1'), ($1, 'in', 'Owner transfer', 2000, 'bank', 'x', 's2'), ($1, 'out', 'Rent', 1500, 'bank', 'x', 's3')`, [T]);
  const a = await call(db, 13, 'hr_accounts', { p_from: T, p_to: T });
  check(Number(a.other_income) === 2000 && Number(a.expenses) === 1500 && Number(a.account_balance) === 5500, 'accounts: client receipts not other income; office account balance');
  const c = await call(db, 13, 'hr_cash_list', { p_month: T });
  check(Number(c.balance) === 5500 && Number(c.cash_in) === 7000 && c.items.some(i => i.by === 'old sheet'), 'cash book: balance at month end, imported lines marked');
  check(Number((await call(db, 1, 'owner_stats', { p_from: T, p_to: T })).money.other_income) === 2000, 'founder statistics: client receipts not counted twice');
  // history from the old sheets
  await db.query(`insert into sheet_archive(kind, person, person_name, month, day, project_id, data, src) values ('work', $1, 'Velu', $2, $3, $4, '{"task":"Logo"}', 'w1'), ('brief_form', null, 'Client', $2, $3, $4, '{"form":"f","answers":[]}', 'f1')`, [uid(7), T.slice(0, 7) + '-01', T, p1]);
  check((await call(db, 7, 'sheet_history', {})).length === 1 && await fails_(call(db, 8, 'sheet_history', { p_person: uid(7) })), 'a designer sees own old work reports, not another person\'s');
  check((await call(db, 2, 'sheet_history', { p_project: p1 })).length === 2 && (await call(db, 1, 'sheet_history', { p_person: uid(7) })).length === 1, 'project page shows old work + brief form; Founder sees a person\'s history');
  check(await fails_(asUser(db, uid(2), tx => tx.query('select * from data_checks'))) && await fails_(asUser(db, uid(2), tx => tx.query('select * from sheet_archive'))), 'the tables cannot be read directly');
  console.log('part D done');
}

console.log(`${passed} checks passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
