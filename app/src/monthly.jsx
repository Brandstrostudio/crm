// Monthly report: projects onboarded in the month (and the balance still pending on them), who completed which projects,
// what is waiting for the client's payment, and the KPIs around it with a 6-month trend.
// Owner decision 4 Dec 2026: money earned / received and project values are Founder only (r.money). The Client Manager and
// Creative Head see only what is still to be collected (r.collect), client by client, so they can bring it in fast.
// Amounts only reach Owner, Client Manager and Creative Head (worked out in the database); others see "Paid" / "Payment pending".
import React, { useEffect, useState } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon } from './ui.jsx';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = ymd => { const [y, m] = String(ymd).split('-'); return `${MON[+m - 1]} ${y}`; };
export const shiftMonth = (ymd, n) => { const [y, m] = String(ymd).split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 10); };
export function MonthPicker({ month, setMonth, max }) {
  return (
    <div className="wk-daybar">
      <button className="round" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><Icon n="back" /></button>
      <b className="mo-label">{monthLabel(month)}</b>
      <button className="round" aria-label="Next month" disabled={month >= max} onClick={() => setMonth(shiftMonth(month, 1))}><Icon n="fwd" /></button>
    </div>
  );
}

const pctTxt = v => (v === null || v === undefined ? '—' : v + '%');
const delta = (now, before, fmt = x => x) => { if (before === null || before === undefined || now === null || now === undefined) return ''; const d = Number(now) - Number(before); return d === 0 ? 'same as last month' : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} vs last month`; };
const PAY_CLS = { Paid: 'Won', 'Balance pending': 'due', 'No payment yet': 'warn', Cancelled: 'old' };

export function MonthlyReportView({ role, today, setSheet }) {
  const first = today.slice(0, 8) + '01';
  const [month, setMonth] = useState(first), [r, setR] = useState(null), [err, setErr] = useState(''), [seg, setSeg] = useState(role === 'crm' || role === 'head' ? 'collect' : 'onboard'), [pf, setPf] = useState('all');
  useEffect(() => { setR(null); setErr(''); api.monthlyReport(month).then(setR).catch(e => setErr(e.message)); }, [month]);
  const money = r && r.money, collect = r && r.collect;
  const tot = r ? r.people.reduce((a, p) => ({ n: a.n + p.completed, v: a.v + (p.value || 0), c: a.c + (p.collected || 0), pe: a.pe + (p.pending || 0) }), { n: 0, v: 0, c: 0, pe: 0 }) : null;
  const ob = r && r.onboard, onb = r ? (r.onboarded || []) : [];
  const shown = onb.filter(x => pf === 'all' || x.status === pf);
  const tile = (icon, big, label, cls) => <div className={'tile wk-tile' + (cls ? ' ' + cls : '')}><div className="ic"><Icon n={icon} /></div><b>{big}</b><span>{label}</span></div>;
  return (
    <div className="dash">
      <MonthPicker month={month} setMonth={setMonth} max={first} />
      {err && <div className="warnbox">{err}</div>}
      {!r && !err && <div className="ar-skel" style={{ height: 160 }} />}
      {r && <>
        <div className="tiles wk-tiles">
          {tile('plus', ob.count, 'Projects onboarded')}
          {money && tile('rupee', L.inr(ob.value), 'Value onboarded')}
          {collect && tile('alert', L.inr(ob.pending), `Balance pending on them (${ob.with_pending} project${ob.with_pending === 1 ? '' : 's'})`, ob.pending > 0 ? 'urgent' : '')}
          {!money && collect && r.ageing && tile('rupee', L.inr(r.ageing.total), `Still to collect, all clients (${r.ageing.count})`, 'urgent')}
          {!collect && tile('check', ob.delivered, 'Of them delivered')}
          {tile('check', tot.n, 'Projects completed')}
          {money && r.cash && tile('rupee', L.inr(r.cash.received), 'Money received this month')}
          {tile('clock', r.waiting_payment.length, 'Waiting for final payment now')}
        </div>
        <div className="ar-seg hr-seg" role="tablist">
          {[...(collect ? [['collect', 'To collect']] : []), ['onboard', `Onboarded (${onb.length})`], ['done', `Completed (${r.completed.length})`], ['wait', `Waiting for payment (${r.waiting_payment.length})`], ['kpi', 'KPIs & trend']].map(([k, l]) =>
            <button key={k} role="tab" aria-selected={seg === k} className={seg === k ? 'on' : ''} onClick={() => setSeg(k)}>{l}</button>)}
        </div>

        {seg === 'onboard' && <>
          <div className="chips">{[['all', 'All'], ['Balance pending', 'Balance pending'], ['No payment yet', 'No payment yet'], ['Paid', 'Fully paid']].map(([k, l]) =>
            <button key={k} className={'chip2' + (pf === k ? ' on' : '')} onClick={() => setPf(k)}>{l} ({k === 'all' ? onb.length : onb.filter(x => x.status === k).length})</button>)}</div>
          <div className="box">
            {!shown.length && <div className="fine">{onb.length ? 'Nothing in this filter.' : `No project started in ${monthLabel(month)}.`}</div>}
            {shown.map(x => (
              <div className="att mo-ob" key={x.code}>
                <div><b>{x.client} <span className="dim">· {x.code}</span></b>
                  <small className="dim">{x.service} · {x.designer || 'No designer'} · Day 1 {L.fmtDay(x.start_date)}{x.due_date ? ' · client deadline ' + L.fmtDay(x.due_date) : ''}</small>
                  {money && <small className="dim">Value {L.inr(x.value)} · advance {L.inr(x.advance)} · paid {L.inr(x.paid)}</small>}</div>
                <div className="mo-pills"><span className={'pill ' + (x.work === 'Delivered' ? 'Won' : x.work === 'In progress' ? '' : 'old')}>{x.work}</span>
                  <span className={'pill ' + (PAY_CLS[x.status] || '')}>{collect && x.pending > 0 ? `${L.inr(x.pending)} pending` : x.status}</span></div>
              </div>))}
          </div>
          {!money && collect && onb.length > 0 && <div className="fine">Still to collect on these: {L.inr(ob.pending)} from {ob.with_pending} client(s) · {ob.no_advance} started with no payment yet.</div>}
          {money && onb.length > 0 && <div className="fine">Total {L.inr(ob.value)} · advance {L.inr(ob.advance)} ({pctTxt(ob.advance_pct)}) · paid so far {L.inr(ob.paid)} ({pctTxt(ob.collected_pct)}) · pending {L.inr(ob.pending)}{ob.cancelled ? ` · ${ob.cancelled} cancelled (${L.inr(ob.cancelled_value)})` : ''}</div>}
          <div className="fine">Onboarded = the project's Day 1 (start date) is in {monthLabel(month)}. Cancelled projects are not counted in value or pending.</div>
        </>}

        {seg === 'done' && <>
          <h2>By person</h2>
          <div className="box">
            {!r.people.length && <div className="fine">Nothing was completed in {monthLabel(month)} yet.</div>}
            {r.people.length > 0 && <div className="mo-scroll"><table className="t"><thead><tr><th>Person</th><th>Completed</th>{money && <><th>Value</th><th>Collected</th></>}{collect ? <th>Pending</th> : <th>Payment pending</th>}</tr></thead><tbody>
              {r.people.map(p => <tr key={p.name}><td><b>{p.name}</b></td><td>{p.completed}</td>{money && <><td>{L.inr(p.value)}</td><td>{L.inr(p.collected)}</td></>}{collect ? <td>{p.pending > 0 ? <b className="due">{L.inr(p.pending)}</b> : '—'}</td> : <td>{p.payment_pending || '—'}</td>}</tr>)}
            </tbody></table></div>}
          </div>
          <h2>Completed projects</h2>
          <div className="box">
            {!r.completed.length && <div className="fine">None yet this month.</div>}
            {r.completed.map(x => (
              <div className="att" key={x.code + x.done_at}><div><b>{x.client} <span className="dim">· {x.code}</span></b><small className="dim">{x.service} · {x.designer || 'No designer'} · {L.fmtDay(L.todayIST(new Date(x.done_at).getTime()))}</small></div>
                <span className={'pill ' + (x.status === 'Paid' ? 'Won' : 'due')}>{x.status}{collect && x.pending > 0 ? ` · ${L.inr(x.pending)}` : ''}</span></div>))}
          </div>
          <div className="fine">Completed = moved to Delivered or Closed in {monthLabel(month)}.</div>
        </>}

        {seg === 'wait' && <div className="box">
          {!r.waiting_payment.length && <div className="fine">No project is waiting for payment.</div>}
          {r.waiting_payment.map(x => (
            <div className="att" key={x.code}><div><b>{x.client} <span className="dim">· {x.code}</span></b><small className="dim">{x.service} · {x.designer || 'No designer'} · waiting since {L.fmtDay(x.since)}</small></div>
              <span className="pill due">{collect ? `${L.inr(x.pending)} pending` : 'Payment pending'}</span></div>))}
        </div>}

        {seg === 'collect' && collect && <ToCollect setSheet={setSheet} />}
        {seg === 'kpi' && <MonthKpis r={r} money={money} collect={collect} month={month} />}
        <div className="fine">{money ? 'Founder view: all amounts. The Client Manager and Creative Head see only what is still to be collected.' : collect ? 'You see what is still to be collected, client by client. Income and project values are for the Founder only.' : 'Amounts are not shown in your role.'}</div>
      </>}
    </div>
  );
}

// what the numbers say, as plain sentences (rules only)
export function monthNotes(r) {
  const ob = r.onboard, a = r.ageing, out = [];
  if (r.collect && ob.pending > 0) out.push(`${L.inr(ob.pending)} is still pending on ${ob.with_pending} project(s) onboarded this month.`);
  if (ob.no_advance > 0) out.push(`${ob.no_advance} project(s) started with no payment at all. Take the advance before Day 1.`);
  if (ob.delivered_unpaid > 0) out.push(`${ob.delivered_unpaid} project(s) were delivered with a balance still open.`);
  if (r.money && ob.advance_pct !== null && ob.advance_pct < 50 && ob.count > 0) out.push(`Advance taken at the start was ${ob.advance_pct}% of the value. A 50% advance keeps the cash safe.`);
  if (r.collect && a && (a.d61_90.amount + a.d90.amount) > 0) out.push(`${L.inr(a.d61_90.amount + a.d90.amount)} has been pending for more than 60 days (${a.d61_90.n + a.d90.n} project(s)). Follow these up first.`);
  if (r.collect && a && a.delivered_unpaid.amount > 0) out.push(`${L.inr(a.delivered_unpaid.amount)} is pending on projects already delivered (all months).`);
  if (ob.with_deadline > 0 && ob.on_time < ob.with_deadline) out.push(`${ob.with_deadline - ob.on_time} of ${ob.with_deadline} delivered projects missed the client deadline.`);
  if (ob.cancelled > 0) out.push(`${ob.cancelled} project(s) from this month were cancelled${r.money ? ` (${L.inr(ob.cancelled_value)})` : ''}.`);
  if (!out.length) out.push('Nothing needs attention from these numbers.');
  return out;
}

function MonthKpis({ r, money, collect, month }) {
  const ob = r.onboard, pv = r.prev || {}, a = r.ageing;
  const k = (label, val, sub) => <div className="mo-kpi" key={label}><b>{val}</b><span>{label}</span>{sub ? <small>{sub}</small> : null}</div>;
  const svc = Object.entries(ob.by_service || {}).sort((x, y) => y[1].n - x[1].n), src = Object.entries(ob.by_source || {}).sort((x, y) => y[1].n - x[1].n);
  return (<>
    <h2>What the numbers say</h2>
    <div className="box">{monthNotes(r).map((t, i) => <div className="riskline" key={i}>• {t}</div>)}</div>
    <h2>Projects onboarded in {monthLabel(month)}</h2>
    <div className="mo-kpis">
      {k('Onboarded', ob.count, delta(ob.count, pv.count))}
      {money && k('Value onboarded', L.inr(ob.value), delta(ob.value, pv.value, L.inr))}
      {money && k('Average project value', ob.avg_value ? L.inr(ob.avg_value) : '—')}
      {money && k('Advance at the start', pctTxt(ob.advance_pct), L.inr(ob.advance))}
      {money && k('Paid so far', pctTxt(ob.collected_pct), L.inr(ob.paid))}
      {collect && k('Balance pending', L.inr(ob.pending), `${ob.with_pending} project(s)`)}
      {k('Fully paid', `${ob.fully_paid} / ${ob.count - ob.cancelled}`)}
      {k('No payment yet', ob.no_advance)}
      {k('Delivered', ob.delivered, ob.delivered_unpaid ? `${ob.delivered_unpaid} with balance open` : '')}
      {k('Still in progress', ob.in_progress, ob.on_hold ? `${ob.on_hold} on hold` : '')}
      {k('On time (client deadline)', ob.with_deadline ? `${ob.on_time} / ${ob.with_deadline}` : '—')}
      {k('Average days to deliver', ob.avg_days_to_deliver ?? '—')}
      {k('Cancelled', ob.cancelled, money && ob.cancelled ? L.inr(ob.cancelled_value) : '')}
    </div>
    {money && r.cash && <><h2>Money received in {monthLabel(month)}</h2>
      <div className="mo-kpis">{k('Total received', L.inr(r.cash.received))}{k('From this month\'s projects', L.inr(r.cash.from_new))}{k('From older projects', L.inr(r.cash.from_old))}{r.cash.refunds > 0 && k('Refunds', L.inr(r.cash.refunds))}</div></>}
    {collect && svc.length > 0 && <><h2>By service</h2><div className="box mo-scroll"><table className="t"><thead><tr><th>Service</th><th>Projects</th>{money && <th>Value</th>}<th>Pending</th></tr></thead><tbody>
      {svc.map(([n, v]) => <tr key={n}><td>{n}</td><td>{v.n}</td>{money && <td>{L.inr(v.value)}</td>}<td>{v.pending > 0 ? <b className="due">{L.inr(v.pending)}</b> : '—'}</td></tr>)}</tbody></table></div></>}
    {money && src.length > 0 && <><h2>Where they came from</h2><div className="box">{src.map(([n, v]) => <div className="att" key={n}><div><b>{n}</b></div><span className="pill">{v.n} · {L.inr(v.value)}</span></div>)}</div></>}
    {collect && a && <><h2>All pending balances by age</h2><div className="box mo-scroll"><table className="t"><thead><tr><th>Project age (from Day 1)</th><th>Projects</th><th>Pending</th></tr></thead><tbody>
      {[['0–30 days', a.d0_30], ['31–60 days', a.d31_60], ['61–90 days', a.d61_90], ['Over 90 days', a.d90]].map(([l, b]) => <tr key={l}><td>{l}</td><td>{b.n}</td><td>{b.amount > 0 ? <b className={l.startsWith('0') ? '' : 'due'}>{L.inr(b.amount)}</b> : '—'}</td></tr>)}
      <tr><td><b>Total</b></td><td><b>{a.count}</b></td><td><b>{L.inr(a.total)}</b></td></tr>
      <tr><td>of which already delivered</td><td>{a.delivered_unpaid.n}</td><td>{L.inr(a.delivered_unpaid.amount)}</td></tr></tbody></table></div></>}
    <h2>Last 6 months</h2>
    <div className="box mo-scroll"><table className="t"><thead><tr><th>Month</th><th>Onboarded</th><th>Delivered (of them)</th>{money && <th>Value</th>}{collect && <th>Pending now</th>}{money && <th>Money received</th>}</tr></thead><tbody>
      {r.trend.map(t => <tr key={t.month} className={String(t.month).slice(0, 10) === month ? 'mo-cur' : ''}><td>{monthLabel(String(t.month).slice(0, 10))}</td><td>{t.onboarded}</td><td>{t.delivered}</td>
        {money && <td>{L.inr(t.value)}</td>}{collect && <td>{t.pending > 0 ? <b className="due">{L.inr(t.pending)}</b> : '—'}</td>}{money && <td>{L.inr(t.received)}</td>}</tr>)}</tbody></table></div>
    {collect && <div className="fine">"Pending now" = what is still unpaid today on the projects onboarded in that month.{money ? ' Money received = all client payments entered in that month.' : ''}</div>}
  </>);
}

// ------------------------------------------------------------------ what is still to be collected, client by client (Founder, Client Manager, Creative Head)
const STAGE_TXT = { brief: 'Brief', direction: 'Direction', concepts: 'Concepts', withclient: 'With client', revisions: 'Revisions', payment: 'Final payment', delivered: 'Delivered', closed: 'Closed', hold: 'On hold' };
export function ToCollect({ setSheet }) {
  const [c, setC] = useState(null), [err, setErr] = useState(''), [f, setF] = useState('all');
  useEffect(() => { api.toCollect().then(setC).catch(e => setErr(e.message)); }, []);
  if (err) return <div className="warnbox">{err}</div>;
  if (!c) return <div className="ar-skel" style={{ height: 120 }} />;
  const sets = { all: c.items, ready: c.items.filter(x => ['payment', 'delivered', 'closed'].includes(x.stage)), old: c.items.filter(x => x.age > 60), work: c.items.filter(x => !['payment', 'delivered', 'closed'].includes(x.stage)) };
  return (<>
    <div className="mo-kpis">
      <div className="mo-kpi due-k"><b>{L.inr(c.total)}</b><span>Still to collect</span><small>{c.count} client(s)</small></div>
      <div className="mo-kpi"><b>{L.inr(c.final_stage + c.delivered)}</b><span>Ready to collect now</span><small>final payment stage or delivered</small></div>
      <div className="mo-kpi"><b>{L.inr(c.over_60)}</b><span>Pending over 60 days</span><small>chase these first</small></div>
      <div className="mo-kpi"><b>{c.cleared_this_month}</b><span>Clients fully paid this month</span><small>balances cleared</small></div>
    </div>
    <div className="chips">{[['all', 'All'], ['ready', 'Ready to collect'], ['old', 'Over 60 days'], ['work', 'Work still going on']].map(([k, l]) =>
      <button key={k} className={'chip2' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{l} ({sets[k].length})</button>)}</div>
    <div className="box">
      {!sets[f].length && <div className="fine">Nothing here. Good.</div>}
      {sets[f].map(x => (
        <button className="att mo-tc" key={x.id} onClick={() => setSheet && setSheet({ kind: 'project', id: x.id })}>
          <div><b>{x.client} <span className="dim">· {x.code}</span></b>
            <small className="dim">{x.service} · {STAGE_TXT[x.stage] || x.stage} · Day 1 {L.fmtDay(x.start_date)} ({x.age} days){x.last_paid_at ? ' · last payment ' + L.fmtDay(L.todayIST(new Date(x.last_paid_at).getTime())) : ' · no payment yet'}</small></div>
          <b className={x.age > 60 || ['delivered', 'closed'].includes(x.stage) ? 'ar-neg' : ''}>{L.inr(x.pending)}</b>
        </button>))}
    </div>
    <div className="fine">Tap a client to open the project. The Client Manager sends the balance reminder on WhatsApp and enters the payment when it comes. Delivered projects and the final payment stage are listed first.</div>
  </>);
}
