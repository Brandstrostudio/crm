// Monthly report: who completed which projects this month, and what is waiting for the client's payment.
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

export function MonthlyReportView({ role, today }) {
  const first = today.slice(0, 8) + '01';
  const [month, setMonth] = useState(first), [r, setR] = useState(null), [err, setErr] = useState('');
  useEffect(() => { setR(null); setErr(''); api.monthlyReport(month).then(setR).catch(e => setErr(e.message)); }, [month]);
  const money = r && r.money;
  const tot = r ? r.people.reduce((a, p) => ({ n: a.n + p.completed, v: a.v + (p.value || 0), c: a.c + (p.collected || 0), pe: a.pe + (p.pending || 0) }), { n: 0, v: 0, c: 0, pe: 0 }) : null;
  return (
    <div className="dash">
      <MonthPicker month={month} setMonth={setMonth} max={first} />
      {err && <div className="warnbox">{err}</div>}
      {!r && !err && <div className="ar-skel" style={{ height: 160 }} />}
      {r && <>
        <div className="tiles wk-tiles">
          <div className="tile wk-tile"><div className="ic"><Icon n="check" /></div><b>{tot.n}</b><span>Projects completed</span></div>
          {money && <div className="tile wk-tile"><div className="ic"><Icon n="rupee" /></div><b>{L.inr(tot.v)}</b><span>Value of completed work</span></div>}
          {money && <div className="tile wk-tile"><div className="ic"><Icon n="rupee" /></div><b>{L.inr(tot.c)}</b><span>Collected on them</span></div>}
          {money && <div className="tile wk-tile urgent"><div className="ic"><Icon n="alert" /></div><b>{L.inr(tot.pe)}</b><span>Still to collect</span></div>}
          <div className="tile wk-tile"><div className="ic"><Icon n="clock" /></div><b>{r.waiting_payment.length}</b><span>Waiting for final payment now</span></div>
        </div>
        <h2>By person</h2>
        <div className="box">
          {!r.people.length && <div className="fine">Nothing was completed in {monthLabel(month)} yet.</div>}
          {r.people.length > 0 && <div className="mo-scroll"><table className="t"><thead><tr><th>Person</th><th>Completed</th>{money && <><th>Value</th><th>Collected</th><th>Pending</th></>}{!money && <th>Payment pending</th>}</tr></thead><tbody>
            {r.people.map(p => <tr key={p.name}><td><b>{p.name}</b></td><td>{p.completed}</td>{money ? <><td>{L.inr(p.value)}</td><td>{L.inr(p.collected)}</td><td>{p.pending > 0 ? <b className="due">{L.inr(p.pending)}</b> : '—'}</td></> : <td>{p.payment_pending || '—'}</td>}</tr>)}
          </tbody></table></div>}
        </div>
        <h2>Completed projects</h2>
        <div className="box">
          {!r.completed.length && <div className="fine">None yet this month.</div>}
          {r.completed.map(x => (
            <div className="att" key={x.code + x.done_at}><div><b>{x.client} <span className="dim">· {x.code}</span></b><small className="dim">{x.service} · {x.designer || 'No designer'} · {L.fmtDay(L.todayIST(new Date(x.done_at).getTime()))}</small></div>
              <span className={'pill ' + (x.status === 'Paid' ? 'Won' : 'due')}>{x.status}{money && x.pending > 0 ? ` · ${L.inr(x.pending)}` : ''}</span></div>))}
        </div>
        <h2>Waiting for the final payment</h2>
        <div className="box">
          {!r.waiting_payment.length && <div className="fine">No project is waiting for payment.</div>}
          {r.waiting_payment.map(x => (
            <div className="att" key={x.code}><div><b>{x.client} <span className="dim">· {x.code}</span></b><small className="dim">{x.service} · {x.designer || 'No designer'} · waiting since {L.fmtDay(x.since)}</small></div>
              <span className="pill due">{money ? `${L.inr(x.pending)} pending` : 'Payment pending'}</span></div>))}
        </div>
        <div className="fine">Completed = moved to Delivered or Closed in {monthLabel(month)}. {money ? 'Amounts are shown to the Owner, Client Manager and Creative Head only.' : 'Amounts are not shown in your role.'}</div>
      </>}
    </div>
  );
}
