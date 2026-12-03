import * as L from './logic.js';
let pass = 0, fail = 0;
const eq = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log('FAIL', m, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const stages = [
 { key: 'brief', name: 'Brief', owner: 'CRM', logo_due: 1, package_due: 1, other_due: 1, max_wait: 0 },
 { key: 'direction', name: 'Direction', owner: 'Team', logo_due: 3, package_due: 3, other_due: 2, max_wait: 0 },
 { key: 'withclient', name: 'With client', owner: 'Client', logo_due: 0, package_due: 0, other_due: 0, max_wait: 3 },
 { key: 'revisions', name: 'Revisions', owner: 'Team', logo_due: 12, package_due: 15, other_due: 6, max_wait: 0 },
 { key: 'payment', name: 'Final payment', owner: 'Client', logo_due: 0, package_due: 0, other_due: 0, max_wait: 2 },
 { key: 'delivered', name: 'Delivered', owner: 'Done', logo_due: 0, package_due: 0, other_due: 0, max_wait: 0 },
 { key: 'cancelled', name: 'Cancelled', owner: 'Off', logo_due: 0, package_due: 0, other_due: 0, max_wait: 0 }];
eq(L.inr(120000), '₹1,20,000', 'inr lakh'); eq(L.inr(287200), '₹2,87,200', 'inr'); eq(L.inr(0), '₹0', 'inr 0');
eq(L.todayIST(Date.UTC(2026, 10, 27, 19, 0)), '2026-11-28', 'IST rolls to next day after 18:30 UTC');
eq(L.todayIST(Date.UTC(2026, 10, 27, 18, 0)), '2026-11-27', 'IST same day before 18:30 UTC');
eq(L.dayNumber('2026-11-20', '2026-11-20'), 1, 'day1'); eq(L.dayNumber('2026-11-20', '2026-11-27'), 8, 'day8'); eq(L.dayNumber('2026-12-01', '2026-11-27'), 0, 'future');
eq(L.categoryOf('Logo'), 'logo', 'cat'); eq(L.categoryOf('Brand Identity Package'), 'package', 'cat'); eq(L.categoryOf('Packaging'), 'other', 'cat'); eq(L.categoryOf('Label design'), 'other', 'cat');
// logo revisions due day 12
let s = L.projectState({ start_date: '2026-11-15', stage: 'revisions', service: 'Logo' }, stages, '2026-11-26'); // day 12
eq([s.state, s.day], ['due', 12], 'day 12 due');
s = L.projectState({ start_date: '2026-11-15', stage: 'revisions', service: 'Logo' }, stages, '2026-11-27'); // day 13
eq([s.state, s.over], ['late', 1], 'day 13 late'); eq(s.label, '1 day late. Revisions was due Day 12', 'late label');
s = L.projectState({ start_date: '2026-11-20', stage: 'revisions', service: 'Brand Identity Package' }, stages, '2026-11-27');
eq(s.state, 'ok', 'package day 8 ok'); eq(s.label, 'Revisions due Day 15 (in 7 days)', 'package label');
s = L.projectState({ start_date: '2026-10-01', stage: 'withclient', stage_since: '2026-11-20', service: 'Logo' }, stages, '2026-11-27');
eq([s.state, s.waited, s.over], ['silent', 7, 4], 'client silent');
s = L.projectState({ start_date: '2026-10-01', stage: 'payment', stage_since: '2026-11-25', service: 'Logo' }, stages, '2026-11-27');
eq(s.state, 'due', 'payment wait limit hit exactly');
eq(L.projectState({ start_date: '2026-10-01', stage: 'delivered', service: 'Logo' }, stages, '2026-11-27').state, 'done', 'done');
eq(L.projectState({ start_date: '2026-10-01', stage: 'cancelled', service: 'Logo' }, stages, '2026-11-27').state, 'off', 'off');
// revisions
const fb = (k, n) => Array.from({ length: n }, () => ({ kind: k }));
eq(L.revisionStatus('logo', [...fb('concept', 3), ...fb('correction', 5)]).over, false, 'at limit not over');
eq(L.revisionStatus('logo', [...fb('concept', 3), ...fb('correction', 5)]).atLimit, true, 'at limit');
eq(L.revisionStatus('logo', fb('correction', 6)).over, true, '6th correction over');
eq(L.revisionStatus('package', fb('correction', 9)).over, false, 'package no cap');
eq(L.revisionStatus('other', fb('concept', 9)).capped, false, 'packaging no cap');
// phone + templates
eq(L.normalizePhone('98765 43210'), '919876543210', 'phone'); eq(L.normalizePhone('12345'), '', 'bad phone');
eq(L.fmtPhone('9876543210'), '+91 98765 43210', 'fmt phone');
const t = L.fillTemplate(L.TEMPLATES[0][2], { client: 'Anand', brand: 'Rifuto', service: 'Logo', paid: 4000, balance: 4000, start_date: '2026-11-20', stages });
eq(t.includes('₹4,000') && t.includes('Rifuto') && t.includes('Sun 22 Nov'), true, 'welcome template fills (direction Day 3 = 22 Nov)');
eq(L.fillTemplate('Hi {name} {unknown}', { client: '', stages }), 'Hi there {unknown}', 'unknown kept');
// sort
const a = { st: { state: 'late', over: 5, day: 20 } }, b = { st: { state: 'late', over: 9, day: 12 } }, c = { st: { state: 'ok', over: 0, day: 3 } };
eq([a, c, b].sort(L.compareProjects).map(x => x.st.over), [9, 5, 0], 'sort worst first');
// Arena levels
eq(L.LEVELS.length, 30, '30 levels'); eq([L.LEVELS[0], L.LEVELS[4], L.LEVELS[9], L.LEVELS[14], L.LEVELS[19], L.LEVELS[24], L.LEVELS[29]], [0, 500, 1500, 3000, 5000, 8000, 12000], 'level anchors');
eq(L.LEVELS.every((x, i) => i === 0 || x > L.LEVELS[i - 1]), true, 'levels always go up');
eq([L.levelOf(0).level, L.levelOf(0).title], [1, 'Rookie'], 'start'); eq(L.levelOf(499).level, 4, 'just below 5'); eq([L.levelOf(500).level, L.levelOf(500).title], [5, 'Explorer'], 'level 5');
eq(L.levelOf(12000).title, 'Brandstro Legend', 'top'); eq([L.levelOf(50000).level, L.levelOf(50000).next, L.levelOf(50000).progress], [30, null, 1], 'above the top: XP counts, level stays 30');
eq(L.levelOf(-5).level, 1, 'negative safe'); eq(L.levelOf(1000).toNext, L.LEVELS[L.levelOf(1000).level] - 1000, 'xp to next level');
eq(L.weekStart('2026-12-03'), '2026-11-30', 'week starts Monday'); eq(L.weekStart('2026-11-30'), '2026-11-30', 'Monday itself'); eq(L.weekStart('2026-12-06'), '2026-11-30', 'Sunday belongs to the week before');
// Client Manager checklist
{
  const today = '2026-12-10';
  const p = { id: 'a', client: 'A', start_date: '2026-12-08', stage: 'brief', stage_since: '2026-12-08', meeting_at: null, total: 10000, balance: 5000 };
  const c = L.checklistFor(p, [], today); const g = k => c.find(x => x.key === k);
  eq([g('welcome').state, g('agreement').state, g('call').state, g('agreement_ok').state, g('shared').state], ['overdue', 'overdue', 'overdue', 'later', 'later'], 'new project: welcome, agreement, call due');
  const c2 = L.checklistFor(p, [{ step: 'agreement', done_at: '2026-12-08T10:00:00Z' }], today);
  eq([c2.find(x => x.key === 'agreement').state, c2.find(x => x.key === 'agreement_ok').state, c2.find(x => x.key === 'agreement_ok').due], ['done', 'due', '2026-12-10'], 'agreement shared -> confirmation due 2 days later');
  const q = { ...p, stage: 'payment', stage_since: '2026-12-09', meeting_at: 'x', balance: 0 };
  const c3 = L.checklistFor(q, [], today); const h = k => c3.find(x => x.key === k);
  eq([h('discovery').state, h('payment').state, h('delivered').state], ['done', 'done', 'overdue'], 'paid in payment stage -> deliver the files');
  eq(L.crmReminders([{ ...p, stage: 'closed' }], [], today).length, 0, 'closed projects give no reminders');
  eq(L.crmReminders([{ ...p, start_date: '2026-09-01' }], [], today).length, 0, 'old imported projects: no welcome/agreement reminders');
  eq(L.crmReminders([p, { ...p, id: 'b', client: 'B', start_date: '2026-12-10', stage_since: '2026-12-10' }], [], today).map(r => r.project.client)[0], 'A', 'most overdue first');
}
// Project risk
{
  const today = '2026-12-10', st = (state, extra = {}) => ({ state, over: 0, waited: 0, stageName: 'Concepts', owner: 'Team', ...extra });
  const base = { id: 'p', start_date: '2026-12-01', stage: 'concepts', meeting_at: 'x', designer_id: 'd', balance: 0, rev: { over: false, atLimit: false } };
  eq(L.riskOf({ ...base, st: st('ok') }, { today }).band, 'Low', 'on track = Low');
  const late = L.riskOf({ ...base, st: st('late', { over: 4 }) }, { today });
  eq([late.band, late.reasons[0].text.startsWith('4 days late')], ['High', true], 'late 4 days = High, explained');
  eq(L.riskOf({ ...base, due_date: '2026-12-08', st: st('late', { over: 4 }) }, { today }).band, 'Critical', 'late and client deadline passed = Critical');
  eq(L.riskOf({ ...base, designer_id: null, st: st('ok') }, { today }).reasons[0].next, 'Assign a designer', 'unassigned -> assign');
  eq(L.riskOf({ ...base, stage: 'payment', balance: 5000, st: st('silent', { over: 3, waited: 5 }) }, { today, money: true }).score > L.riskOf({ ...base, stage: 'payment', balance: 5000, st: st('silent', { over: 3, waited: 5 }) }, { today }).score - 100, true, 'payment factor only with money');
  eq(L.riskOf({ ...base, start_date: null, st: st('ok') }, { today }).band, 'Unknown', 'missing data = Unknown, not Low');
  eq(L.riskOf({ ...base, st: st('done') }, { today }).score, 0, 'delivered = no risk');
}
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
