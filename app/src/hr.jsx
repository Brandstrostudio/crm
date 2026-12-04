// HR cum Admin: attendance (in / out from the WhatsApp messages), leave, office cash book, salaries and monthly payroll, holidays.
// HR and the Owner only. HR works as the Founder's PA: since 4 Dec 2026 (owner decision) HR also sees the company accounts,
// including client payments, and can send the Founder reminders.
import React, { useEffect, useState, useCallback } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon, Field } from './ui.jsx';
import { MonthPicker, monthLabel } from './monthly.jsx';

const STATUS = [['present', 'Present'], ['absent', 'Absent'], ['half_day', 'Half day'], ['leave', 'Leave'], ['wfh', 'Work from home'], ['holiday', 'Holiday']];
const CATS_OUT = ['Office expense', 'Tea & snacks', 'Rent', 'Electricity', 'Internet & recharge', 'Stationery', 'Equipment', 'Software', 'Ads', 'Printing', 'Travel', 'Salary', 'Rewards & celebration', 'EMI', 'Loan & debt', 'Refund', 'Personal (Founder)', 'Repairs', 'Other'];
// 'Client payment' = a client's money reaching the account (the Client Manager also enters it on the project; it is counted once)
const CATS_IN = ['Client payment', 'Owner transfer', 'Petty cash top-up', 'Refund received', 'Other'];
const hm = t => (t ? String(t).slice(0, 5) : '');

export function HrView({ act, today }) {
  const [tab, setTab] = useState('att');
  const T = [['att', 'Attendance'], ['leave', 'Leave'], ['cash', 'Cash book'], ['pay', 'Salaries'], ['acc', 'Accounts'], ['remind', 'Remind the Founder'], ['set', 'Holidays & settings']];
  return (
    <div className="dash">
      <div className="ar-seg hr-seg" role="tablist">{T.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'att' && <Attendance act={act} today={today} />}
      {tab === 'leave' && <Leaves act={act} today={today} />}
      {tab === 'cash' && <Cash act={act} today={today} />}
      {tab === 'pay' && <Payroll act={act} today={today} />}
      {tab === 'acc' && <Accounts today={today} />}
      {tab === 'remind' && <RemindFounder act={act} today={today} />}
      {tab === 'set' && <HrSettings act={act} today={today} />}
    </div>
  );
}

function useLoad(fn, deps) {
  const [v, setV] = useState(null), [err, setErr] = useState('');
  const load = useCallback(() => fn().then(x => { setV(x); setErr(''); }).catch(e => setErr(e.message)), deps);   // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  return [v, load, err];
}

function Attendance({ act, today }) {
  const [day, setDay] = useState(today);
  const [a, load, err] = useLoad(() => api.hrAttendance(day), [day]);
  const run = async (fn, msg) => { if (await act(fn, msg)) load(); };
  const unmarked = a ? a.people.filter(p => !p.status) : [];
  return (<>
    <div className="wk-daybar">
      <button className="round" aria-label="Previous day" onClick={() => setDay(L.addDaysYmd(day, -1))}><Icon n="back" /></button>
      <input type="date" value={day} max={today} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Day" />
      <button className="round" aria-label="Next day" disabled={day >= today} onClick={() => setDay(L.addDaysYmd(day, 1))}><Icon n="fwd" /></button>
      {a && !a.workday && <span className="pill old">Not a working day</span>}{a && a.holiday && <span className="pill old">Holiday: {a.holiday}</span>}
    </div>
    {err && <div className="warnbox">{err}</div>}
    {a && <>
      <div className="fine">Office starts {hm(a.settings.office_start)}; after {a.settings.grace_min} minutes it counts as late. Enter the in / out times from the WhatsApp messages.</div>
      {unmarked.length > 0 && <button className="btn ghost" style={{ marginTop: 8 }} onClick={() => run(() => Promise.all(unmarked.map(p => api.hrAttendanceSet(p.person, day, p.on_leave ? 'leave' : 'present', null, null, ''))), `${unmarked.length} marked`)}>Mark the other {unmarked.length} as present</button>}
      <div className="box" style={{ marginTop: 10 }}>{a.people.map(p => <AttRow key={p.person + day} p={p} day={day} run={run} />)}</div>
    </>}
    {!a && !err && <div className="ar-skel" style={{ height: 160 }} />}
  </>);
}
function AttRow({ p, day, run }) {
  const [st, setSt] = useState(p.status || ''), [tin, setIn] = useState(hm(p.in_time)), [tout, setOut] = useState(hm(p.out_time)), [note, setNote] = useState(p.note || '');
  const changed = st !== (p.status || '') || tin !== hm(p.in_time) || tout !== hm(p.out_time) || note !== (p.note || '');
  const needTime = ['present', 'half_day', 'wfh'].includes(st);
  return (
    <div className="hr-row">
      <div className="hr-who"><b>{p.name}</b><small>{L.titleOf(p.role, p.team)}{p.on_leave ? ' · on leave' : ''}{p.late ? ' · late' : ''}</small></div>
      <select value={st} onChange={e => setSt(e.target.value)} aria-label={`Status for ${p.name}`}><option value="">Not marked</option>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {needTime && <><input type="time" value={tin} onChange={e => setIn(e.target.value)} aria-label="In time" /><input type="time" value={tout} onChange={e => setOut(e.target.value)} aria-label="Out time" /></>}
      <input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="Note" aria-label="Note" />
      <button className="btn upd small" disabled={!changed} onClick={() => run(() => api.hrAttendanceSet(p.person, day, st || null, needTime ? tin : null, needTime ? tout : null, note), 'Saved')}>Save</button>
    </div>
  );
}

function Leaves({ act, today }) {
  const [list, load, err] = useLoad(() => api.hrLeaves(), []);
  const [people] = useLoad(() => api.hrAttendance(today), [today]);
  const [f, setF] = useState({ person: '', from: today, to: today, kind: 'casual', note: '' });
  const add = async () => { if (await act(() => api.hrLeaveAdd(f.person, f.from, f.to, f.kind, f.note), 'Leave added')) { setF({ ...f, note: '' }); load(); } };
  return (<>
    <div className="box">
      <h3>Add leave</h3>
      <p className="fine" style={{ marginTop: 0 }}>Leave days are marked in attendance and excused from the daily check-ins (no lost streak).</p>
      <div className="ar-row3">
        <Field label="Person"><select value={f.person} onChange={e => setF({ ...f, person: e.target.value })}><option value="">Choose</option>{people && people.people.map(p => <option key={p.person} value={p.person}>{p.name}</option>)}</select></Field>
        <Field label="From"><input type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={f.to} min={f.from} onChange={e => setF({ ...f, to: e.target.value })} /></Field>
      </div>
      <div className="chips" style={{ marginTop: 10 }}>{[['casual', 'Casual'], ['sick', 'Sick'], ['paid', 'Paid'], ['unpaid', 'Unpaid']].map(([k, l]) => <button key={k} type="button" className={'chip2' + (f.kind === k ? ' on' : '')} onClick={() => setF({ ...f, kind: k })}>{l}</button>)}</div>
      <Field label="Note (optional)"><input type="text" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="e.g. leave mail on 2 Dec" /></Field>
      <button className="btn save" disabled={!f.person || !f.from || !f.to} onClick={add}>Add leave</button>
    </div>
    <h2>Recent and upcoming leave</h2>
    <div className="box">
      {err && <div className="warnbox">{err}</div>}
      {list && !list.length && <div className="fine">No leave recorded.</div>}
      {list && list.map(l => <div className="att" key={l.id}><div><b>{l.name}</b><small className="dim">{L.fmtDay(l.from_day)}{l.to_day !== l.from_day ? ' – ' + L.fmtDay(l.to_day) : ''} · {l.kind}{l.note ? ' · ' + l.note : ''}</small></div>
        <button className="lnk" onClick={async () => { if (await act(() => api.hrLeaveRemove(l.id), 'Leave removed')) load(); }}>Remove</button></div>)}
    </div>
  </>);
}

function Cash({ act, today }) {
  const first = today.slice(0, 8) + '01';
  const [month, setMonth] = useState(first);
  const [c, load, err] = useLoad(() => api.hrCash(month), [month]);
  const [f, setF] = useState({ day: today, dir: 'out', cat: 'Office expense', amount: '', mode: 'cash', note: '' });
  const cats = f.dir === 'out' ? CATS_OUT : CATS_IN;
  const add = async () => { if (await act(() => api.hrCashAdd(f.day, f.dir, f.cat, f.amount, f.mode, f.note), 'Saved in the cash book')) { setF({ ...f, amount: '', note: '' }); load(); } };
  return (<>
    <div className="box">
      <h3>New entry</h3>
      <div className="chips">{[['out', 'Cash out (expense)'], ['in', 'Cash in']].map(([k, l]) => <button key={k} type="button" className={'chip2' + (f.dir === k ? ' on' : '')} onClick={() => setF({ ...f, dir: k, cat: (k === 'out' ? CATS_OUT : CATS_IN)[0] })}>{l}</button>)}</div>
      <div className="ar-row3">
        <Field label="Date"><input type="date" value={f.day} max={today} onChange={e => setF({ ...f, day: e.target.value })} /></Field>
        <Field label="Category"><select value={f.cat} onChange={e => setF({ ...f, cat: e.target.value })}>{cats.map(x => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Amount (Rs)"><input type="number" inputMode="numeric" min={1} value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></Field>
      </div>
      <div className="chips" style={{ marginTop: 10 }}>{[['cash', 'Cash'], ['upi', 'UPI'], ['bank', 'Bank']].map(([k, l]) => <button key={k} type="button" className={'chip2' + (f.mode === k ? ' on' : '')} onClick={() => setF({ ...f, mode: k })}>{l}</button>)}</div>
      <Field label="Note"><input type="text" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="What was it for?" /></Field>
      <button className="btn save" disabled={!(Number(f.amount) > 0)} onClick={add}>Save entry</button>
    </div>
    <MonthPicker month={month} setMonth={setMonth} max={first} />
    {err && <div className="warnbox">{err}</div>}
    {c && <>
      <div className="tiles wk-tiles">
        <div className="tile wk-tile"><div className="ic"><Icon n="plus" /></div><b>{L.inr(c.cash_in)}</b><span>Cash in · {monthLabel(month)}</span></div>
        <div className="tile wk-tile urgent"><div className="ic"><Icon n="rupee" /></div><b>{L.inr(c.cash_out)}</b><span>Cash out</span></div>
        <div className="tile wk-tile"><div className="ic"><Icon n="list" /></div><b>{L.inr(c.cash_in - c.cash_out)}</b><span>Difference</span></div>
        {c.balance !== undefined && <div className="tile wk-tile"><div className="ic"><Icon n="rupee" /></div><b>{L.inr(c.balance)}</b><span>In the account at month end (start {L.inr(c.opening)})</span></div>}
      </div>
      {Object.keys(c.by_category).length > 0 && <div className="fine">{Object.entries(c.by_category).map(([k, v]) => `${k} ${L.inr(v)}`).join(' · ')}</div>}
      <div className="box">
        {!c.items.length && <div className="fine">No entries this month.</div>}
        {c.items.map(i => <div className={'att' + (i.removed ? ' hr-removed' : '')} key={i.id}><div><b>{i.category} <span className="dim">· {i.mode}</span></b><small className="dim">{L.fmtDay(i.day)}{i.note ? ' · ' + i.note : ''}{i.by ? ' · ' + i.by : ''}{i.removed ? ` · removed: ${i.removed_reason}` : ''}</small></div>
          <b className={i.direction === 'in' ? 'ar-pos' : 'ar-neg'}>{i.direction === 'in' ? '+' : '−'}{L.inr(i.amount)}</b>
          {!i.removed && <button className="lnk" onClick={async () => { const why = window.prompt('Why remove this entry?'); if (why && await act(() => api.hrCashRemove(i.id, why), 'Removed')) load(); }}>Remove</button>}</div>)}
      </div>
    </>}
  </>);
}

function Payroll({ act, today }) {
  const first = today.slice(0, 8) + '01';
  const [month, setMonth] = useState(first);
  const [r, load, err] = useLoad(() => api.hrPayroll(month), [month]);
  return (<>
    <MonthPicker month={month} setMonth={setMonth} max={first} />
    {err && <div className="warnbox">{err}</div>}
    {r && <>
      <div className="fine">Worked out from attendance: absent days, half days and leave beyond {r.settings.paid_leaves} paid day(s) are deducted{Number(r.settings.late_deduction) > 0 ? `, plus ${L.inr(r.settings.late_deduction)} per late day` : ''}. Change the adjustment for bonus / advance. Paid payslips are locked and added to the cash book.</div>
      <div className="box mo-scroll" style={{ marginTop: 10 }}>
        <table className="t hr-pay"><thead><tr><th>Person</th><th>Monthly salary</th><th>Days</th><th>Unpaid</th><th>Late</th><th>Deduction</th><th>Adjustment</th><th>Net</th><th /></tr></thead><tbody>
          {r.rows.map(x => <PayRow key={x.id + x.status + x.base} x={x} act={act} load={load} />)}
        </tbody></table>
      </div>
      <div className="fine">Total net for {monthLabel(month)}: <b>{L.inr(r.total)}</b></div>
    </>}
  </>);
}
function PayRow({ x, act, load }) {
  const [sal, setSal] = useState(String(x.salary)), [adj, setAdj] = useState(String(x.adjustment)), [note, setNote] = useState(x.note || '');
  const paid = x.status === 'paid';
  const run = async (fn, m) => { if (await act(fn, m)) load(); };
  return (
    <tr>
      <td><b>{x.name}</b><div className="dim">{x.role}</div></td>
      <td><input type="number" value={sal} onChange={e => setSal(e.target.value)} aria-label={`Monthly salary for ${x.name}`} />{Number(sal) !== Number(x.salary) && <button className="lnk" onClick={() => run(() => api.hrPaySet(x.person, sal), 'Salary saved')}>Save</button>}</td>
      <td>{x.present}/{x.working_days}</td><td>{x.unpaid_days}</td><td>{x.late_count}</td><td>{L.inr(x.deduction)}</td>
      <td>{paid ? L.inr(x.adjustment) : <><input type="number" value={adj} onChange={e => setAdj(e.target.value)} aria-label={`Adjustment for ${x.name}`} /><input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="Reason" aria-label="Reason" />{(Number(adj) !== Number(x.adjustment) || note !== (x.note || '')) && <button className="lnk" onClick={() => run(() => api.hrPayrollSet(x.id, adj, note), 'Updated')}>Save</button>}</>}</td>
      <td><b>{L.inr(x.net)}</b></td>
      <td>{paid ? <span className="pill Won">Paid</span> : <button className="btn upd small" disabled={!(x.net > 0)} onClick={() => window.confirm(`Mark ${L.inr(x.net)} as paid to ${x.name}?`) && run(() => api.hrPayrollPay(x.id, 'bank'), 'Marked as paid')}>Mark paid</button>}</td>
    </tr>
  );
}

function HrSettings({ act, today }) {
  const [a, load] = useLoad(() => api.hrAttendance(today), [today]);
  const [s, setS] = useState(null), [h, setH] = useState({ day: '', note: '' });
  useEffect(() => { if (a && !s) setS({ office_start: hm(a.settings.office_start), grace_min: a.settings.grace_min, late_deduction: a.settings.late_deduction, paid_leaves: a.settings.paid_leaves }); }, [a]);   // eslint-disable-line
  if (!a || !s) return <div className="ar-skel" style={{ height: 120 }} />;
  return (<>
    <div className="box">
      <h3>Office holidays</h3>
      <p className="fine" style={{ marginTop: 0 }}>Holidays are skipped for attendance, salary days and the daily check-ins.</p>
      <div className="ar-row3"><Field label="Date"><input type="date" value={h.day} onChange={e => setH({ ...h, day: e.target.value })} /></Field><Field label="Label"><input type="text" value={h.note} onChange={e => setH({ ...h, note: e.target.value })} placeholder="e.g. Pongal" /></Field></div>
      <button className="btn upd" disabled={!h.day} onClick={async () => { if (await act(() => api.arenaDayOff(h.day, null, h.note, false), 'Holiday added')) { setH({ day: '', note: '' }); load(); } }}>Add holiday</button>
      {a.holidays.map(x => <div className="att" key={x.day}><div><b>{L.fmtDay(x.day)}</b><small className="dim">{x.note}</small></div><button className="lnk" onClick={async () => { if (await act(() => api.arenaDayOff(x.day, null, '', true), 'Removed')) load(); }}>Remove</button></div>)}
    </div>
    <div className="box">
      <h3>Attendance and salary rules</h3>
      <div className="ar-row3">
        <Field label="Office start"><input type="time" value={s.office_start} onChange={e => setS({ ...s, office_start: e.target.value })} /></Field>
        <Field label="Late after (minutes)"><input type="number" min={0} value={s.grace_min} onChange={e => setS({ ...s, grace_min: e.target.value })} /></Field>
        <Field label="Cut per late day (Rs)"><input type="number" min={0} value={s.late_deduction} onChange={e => setS({ ...s, late_deduction: e.target.value })} /></Field>
      </div>
      <Field label="Paid leave days per month"><input type="number" min={0} step="0.5" value={s.paid_leaves} onChange={e => setS({ ...s, paid_leaves: e.target.value })} /></Field>
      <button className="btn save" onClick={() => act(() => api.hrSettingsSet(s), 'Rules saved')}>Save rules</button>
    </div>
  </>);
}

// ------------------------------------------------------------------ company accounts (any date range)
function Accounts({ today }) {
  const first = today.slice(0, 8) + '01';
  const [from, setFrom] = useState(first), [to, setTo] = useState(today), [show, setShow] = useState('recv');
  const [a, , err] = useLoad(() => api.hrAccounts(from, to), [from, to]);
  const income = a ? Number(a.client_income) + Number(a.other_income) : 0, net = a ? income - Number(a.expenses) : 0;
  const recvTotal = a ? a.receivables.reduce((t, r) => t + Number(r.balance), 0) : 0;
  return (<>
    <div className="wk-daybar">
      <Field label="From"><input type="date" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} /></Field>
      <Field label="To"><input type="date" value={to} min={from} max={today} onChange={e => e.target.value && setTo(e.target.value)} /></Field>
    </div>
    {err && <div className="warnbox">{err}</div>}
    {a && <>
      <div className="tiles wk-tiles">
        <div className="tile wk-tile"><div className="ic"><Icon n="rupee" /></div><b>{L.inr(a.client_income)}</b><span>Client payments received</span></div>
        <div className="tile wk-tile"><div className="ic"><Icon n="plus" /></div><b>{L.inr(a.other_income)}</b><span>Other cash in</span></div>
        <div className="tile wk-tile urgent"><div className="ic"><Icon n="out" /></div><b>{L.inr(a.expenses)}</b><span>Expenses (salaries {L.inr(a.salaries)})</span></div>
        <div className={'tile wk-tile' + (net < 0 ? ' urgent' : '')}><div className="ic"><Icon n="list" /></div><b>{L.inr(net)}</b><span>Money left (in − out)</span></div>
        <div className="tile wk-tile"><div className="ic"><Icon n="clock" /></div><b>{L.inr(recvTotal)}</b><span>Still to collect from clients</span></div>
        {a.account_balance !== undefined && <div className="tile wk-tile"><div className="ic"><Icon n="list" /></div><b>{L.inr(a.account_balance)}</b><span>In the office account on {L.fmtDay(a.to)}</span></div>}
      </div>
      {Object.keys(a.expense_by_category).length > 0 && <div className="fine">Expenses: {Object.entries(a.expense_by_category).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${L.inr(v)}`).join(' · ')}</div>}
      <div className="ar-seg hr-seg">{[['recv', `To collect (${a.receivables.length})`], ['paid', `Payments received (${a.payments.length})`]].map(([k, l]) => <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}</button>)}</div>
      <div className="box">
        {show === 'recv' && (!a.receivables.length ? <div className="fine">Nothing to collect.</div> : a.receivables.map(r => <div className="att" key={r.code}><div><b>{r.client}</b><small className="dim">{r.code} · {r.stage} · paid {L.inr(r.paid)} of {L.inr(r.total)}</small></div><b className="ar-neg">{L.inr(r.balance)}</b></div>))}
        {show === 'paid' && (!a.payments.length ? <div className="fine">No client payments in these dates.</div> : a.payments.map((y, i) => <div className="att" key={i}><div><b>{y.client}</b><small className="dim">{y.code} · {y.kind} · {L.fmtDay(String(y.at).slice(0, 10))}</small></div><b className={y.kind === 'refund' ? 'ar-neg' : 'ar-pos'}>{L.inr(y.amount)}</b></div>))}
      </div>
      <div className="fine">Client payments come from what the Client Manager enters on each project. Other cash in and expenses come from the cash book (client payments written in the cash book are not counted twice).</div>
    </>}
  </>);
}

// ------------------------------------------------------------------ HR reminds the Founder (shows in the Founder's alerts)
function RemindFounder({ act, today }) {
  const [f, setF] = useState({ title: '', body: '', due: '' });
  const send = async () => { if (await act(() => api.hrRemind(f.title.trim(), f.body.trim(), f.due || null), 'Reminder sent to the Founder')) setF({ title: '', body: '', due: '' }); };
  return (
    <div className="box">
      <h3>Remind the Founder</h3>
      <div className="fine">It goes to the Founder's alerts (bell) at once, and pops up on the phone or laptop if alerts are on.</div>
      <Field label="Reminder"><input type="text" maxLength={150} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="e.g. Sign the rent agreement renewal" /></Field>
      <Field label="Details (optional)"><textarea value={f.body} onChange={e => setF({ ...f, body: e.target.value })} /></Field>
      <Field label="By (optional)"><input type="date" min={today} value={f.due} onChange={e => setF({ ...f, due: e.target.value })} /></Field>
      <div className="chips">{['Pay rent', 'GST filing due', 'Salary day', 'Client meeting', 'Renew software'].map(x => <button key={x} type="button" className="chip2" onClick={() => setF({ ...f, title: x })}>{x}</button>)}</div>
      <button className="btn save" disabled={f.title.trim().length < 3} onClick={send}>Send reminder</button>
    </div>
  );
}
