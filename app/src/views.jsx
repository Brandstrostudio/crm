import React, { useState, useEffect, useMemo } from 'react';
import { PersonHistory } from './checks.jsx';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon, Field } from './ui.jsx';
import { ReportFeed, WORK_STATUS, isActive } from './team.jsx';
import { TrackBox } from './ops.jsx';

const istStartISO = ymd => new Date(L.ymdToDays(ymd) * L.DAY_MS - 19800000).toISOString();
const istMonthStart = today => today.slice(0, 8) + '01';
const istDayOf = iso => L.daysToYmd(Math.floor((new Date(iso).getTime() + 19800000) / L.DAY_MS));

// ------------------------------------------------------------------ owner home
export function Dashboard({ projects, data, today, setSheet }) {
  const [sales, setSales] = useState(null);
  const monthStart = istMonthStart(today);
  useEffect(() => { api.salesSummary(istStartISO(monthStart), istStartISO(L.addDaysYmd(today, 1))).then(setSales).catch(() => setSales([])); }, [today]);   // eslint-disable-line
  const active = projects.filter(p => !['done', 'off'].includes(p.st.state));
  const late = active.filter(p => p.st.state === 'late'), silent = active.filter(p => p.st.state === 'silent');
  const owing = projects.filter(p => p.st.state !== 'off' && p.balance > 0);
  const balance = owing.reduce((a, p) => a + p.balance, 0);
  const collected = data.payments.filter(x => istDayOf(x.at) >= monthStart).reduce((a, x) => a + Number(x.amount), 0);
  const waiting = data.leads.filter(l => l.status === 'new' && Date.now() - new Date(l.received_at).getTime() < 14 * 86400000).length;
  const wonTotal = (sales || []).reduce((a, r) => a + Number(r.won_total), 0), wonCount = (sales || []).reduce((a, r) => a + Number(r.won_count), 0);
  const attention = [...late, ...silent].sort(L.compareProjects).slice(0, 8);
  const byLead = useMemo(() => {
    const m = new Map();
    active.forEach(p => { const k = p.leadName || 'No team lead'; const r = m.get(k) || { name: k, active: 0, late: 0 }; r.active++; if (p.st.state === 'late') r.late++; m.set(k, r); });
    return [...m.values()].sort((a, b) => b.late - a.late);
  }, [projects]);   // eslint-disable-line
  const noDesigner = active.filter(p => !p.designer_id && p.meeting_at), meetPending = active.filter(p => !p.meeting_at);
  const names = new Map(data.profiles.map(x => [x.id, x.name])), projName = new Map(projects.map(p => [p.id, p]));
  const repToday = data.reports.filter(r => r.day === today), repWho = new Set(repToday.map(r => r.who));
  const crew = data.profiles.filter(x => x.active && ['designer', 'lead'].includes(x.role)).map(x => {
    const mine = active.filter(p => p.designer_id === x.id), wk = new Set(data.reports.filter(r => r.who === x.id && r.day >= L.addDaysYmd(today, -6)).map(r => r.day)).size;
    return { x, n: mine.length, late: mine.filter(p => p.st.state === 'late').length, today: repWho.has(x.id), wk };
  }).filter(r => r.n || r.x.role === 'designer').sort((a, b) => b.n - a.n);
  const workers = crew.filter(r => r.n), reported = workers.filter(r => r.today).length;
  const monthLeads = data.leads.filter(l => istDayOf(l.received_at) >= monthStart);
  const funnel = [['Received', monthLeads.length], ['Still to call', monthLeads.filter(l => l.status === 'new').length], ['Quote sent', monthLeads.filter(l => l.status === 'quote_sent').length], ['Won', monthLeads.filter(l => l.status === 'won').length], ['Lost', monthLeads.filter(l => l.status === 'lost').length]];
  const delivered = projects.filter(p => ['delivered', 'closed'].includes(p.stage) && (p.stage_since || '') >= monthStart).length;
  const topOwing = [...owing].sort((a, b) => b.balance - a.balance).slice(0, 6);
  const K = ({ ic, v, l, hero, small }) => <div className={'kpi' + (hero ? ' hero' : '')}><div className="ic"><Icon n={ic} /></div><span className="kl">{l}</span><b style={{ '--n': String(v).length }}>{v}</b>{small && <small>{small}</small>}</div>;
  // money collected in each of the last 6 months (from the payments the owner can see)
  const months = useMemo(() => {
    const out = []; let y = +today.slice(0, 4), m = +today.slice(5, 7);
    for (let i = 0; i < 6; i++) { out.unshift(`${y}-${String(m).padStart(2, '0')}`); m--; if (m === 0) { m = 12; y--; } }
    const sum = new Map(out.map(k => [k, 0]));
    data.payments.forEach(x => { const k = istDayOf(x.at).slice(0, 7); if (sum.has(k)) sum.set(k, sum.get(k) + Number(x.amount)); });
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return out.map(k => ({ k, label: MN[+k.slice(5) - 1], v: sum.get(k) }));
  }, [data, today]);   // eslint-disable-line
  const maxM = Math.max(1, ...months.map(x => x.v));
  const stageRows = useMemo(() => {
    const m = new Map(); active.forEach(p => m.set(p.st.stageName, (m.get(p.st.stageName) || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [projects]);   // eslint-disable-line
  const maxS = Math.max(1, ...stageRows.map(r => r[1]));
  return (
    <div className="dash">
      <div className="kpis">
        <K hero ic="rupee" v={L.inr(balance)} l="Balance to collect" small={`${owing.length} projects`} />
        <K ic="rupee" v={L.inr(collected)} l="Collected this month" />
        <K ic="list" v={active.length} l="Active projects" />
        <K ic="clock" v={late.length} l="Late (red)" />
        <K ic="chat" v={silent.length} l="Client silent" />
        <K ic="phone" v={waiting} l="Leads not contacted" />
        <K ic="star" v={wonCount} l="Deals won this month" small={sales ? L.inr(wonTotal) : ''} />
        <K ic="alert" v={noDesigner.length} l="Need a designer" small={noDesigner.length ? 'Not assigned yet' : 'All assigned'} />
        <K ic="phone" v={meetPending.length} l="Discovery calls pending" small="Before assigning" />
        <K ic="doc" v={`${reported} / ${workers.length}`} l="Reports today" small="Designers who reported" />
        <K ic="list" v={delivered} l="Delivered this month" />
      </div>
      <div className="charts">
        <div className="cc"><h4>Money collected, last 6 months</h4><div className="big">{L.inr(months.reduce((a, x) => a + x.v, 0))}</div>
          <div className="bars">{months.map(x => <div key={x.k} title={`${x.label}: ${L.inr(x.v)}`}><i style={{ height: Math.max(3, Math.round(x.v / maxM * 100)) + '%' }} /><span>{x.label}</span></div>)}</div></div>
        <div className="cc"><h4>Active projects by stage</h4><div className="big">{active.length}</div>
          <div className="hbars">{stageRows.map(([n, c]) => <div key={n}><span>{n}</span><u><i style={{ width: Math.round(c / maxS * 100) + '%' }} /></u><b>{c}</b></div>)}</div></div>
      </div>
      <div className="dgrid"><div><h2>Needs attention</h2>
      <div className="box">
        {!attention.length && <div className="fine">Nothing is late or silent.</div>}
        {attention.map(p => <div className="att tap" key={p.id} onClick={() => setSheet({ kind: 'project', id: p.id })}><div><b>{p.client}</b><small>{p.st.label}</small></div></div>)}
      </div>
      </div><div><h2>By team lead</h2>
      <div className="box"><table className="t"><thead><tr><th>Team lead</th><th>Active</th><th>Late</th></tr></thead><tbody>{byLead.map(r => <tr key={r.name}><td>{r.name}</td><td>{r.active}</td><td>{r.late}</td></tr>)}</tbody></table></div></div></div>
      <div className="dgrid"><div><h2>Team workload</h2><div className="box"><table className="t"><thead><tr><th>Person</th><th>Active</th><th>Late</th><th>Today</th><th>Week</th></tr></thead><tbody>
        {crew.map(r => <tr key={r.x.id}><td><b>{r.x.name}</b><div className="dim">{L.titleOf(r.x.role, r.x.team)}</div></td><td>{r.n}</td><td>{r.late || '-'}</td><td>{r.n ? (r.today ? <span className="okc">Reported</span> : <span className="dim">Not yet</span>) : '-'}</td><td>{r.n ? `${r.wk}/7` : '-'}</td></tr>)}
      </tbody></table></div></div>
      <div><h2>Today's work reports</h2><ReportFeed reports={repToday} names={names} projName={projName} setSheet={setSheet} empty="No reports yet today." /></div></div>
      <div className="dgrid"><div><h2>Leads this month</h2><div className="box"><table className="t"><tbody>{funnel.map(([k, v]) => <tr key={k}><td>{k}</td><td style={{ textAlign: 'right' }}><b>{v}</b></td></tr>)}<tr><td>Conversion</td><td style={{ textAlign: 'right' }}><b>{monthLeads.length ? Math.round(funnel[3][1] / monthLeads.length * 100) : 0}%</b></td></tr></tbody></table></div></div>
      <div><h2>Biggest pending payments</h2><div className="box">{!topOwing.length && <div className="fine">Nothing pending.</div>}{topOwing.map(p => <div className="att tap" key={p.id} onClick={() => setSheet({ kind: 'project', id: p.id })}><div><b>{p.client}</b><small>{p.stageName || p.st.stageName}</small></div><b className="due">{L.inr(p.balance)}</b></div>)}</div></div></div>
      {noDesigner.length > 0 && <><h2>Projects without a designer</h2><div className="box">{noDesigner.slice(0, 10).map(p => <div className="att tap" key={p.id} onClick={() => setSheet({ kind: 'project', id: p.id })}><div><b>{p.client}</b><small>{p.service} · TL {p.leadName || 'none'} · Day {p.st.day}</small></div></div>)}{noDesigner.length > 10 && <div className="fine">+{noDesigner.length - 10} more. Open the Assign tab.</div>}</div></>}
      <div className="fine">Delivered projects with a pending balance are included in "Balance to collect". Old imported projects may show as late until their real stage is confirmed.</div>
    </div>
  );
}

// ------------------------------------------------------------------ sales numbers
export function SalesView({ role, data, today }) {
  const [period, setPeriod] = useState('month');
  const [rows, setRows] = useState(null);
  useEffect(() => {
    const from = period === 'today' ? today : period === 'week' ? L.addDaysYmd(today, -6) : istMonthStart(today);
    setRows(null);
    api.salesSummary(istStartISO(from), istStartISO(L.addDaysYmd(today, 1))).then(setRows).catch(() => setRows([]));
  }, [period, today]);
  const total = (rows || []).reduce((a, r) => a + Number(r.won_total), 0), count = (rows || []).reduce((a, r) => a + Number(r.won_count), 0);
  const waiting = data.leads.filter(l => l.status === 'new').length, quotes = data.leads.filter(l => l.status === 'quote_sent');
  return (
    <div className="dash">
      <div className="per">{[['today', 'Today'], ['week', '7 days'], ['month', 'This month']].map(([k, l]) => <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}</div>
      <div className="kpis">
        <div className="kpi hero"><div className="ic"><Icon n="rupee" /></div><b>{rows ? L.inr(total) : '...'}</b><span>Won {role === 'sales' ? 'by you' : 'in total'}</span><small>{count} deals</small></div>
        <div className="kpi"><div className="ic"><Icon n="phone" /></div><b>{waiting}</b><span>Leads to call</span></div>
        <div className="kpi"><div className="ic"><Icon n="doc" /></div><b>{quotes.length}</b><span>Quotes waiting</span><small>{L.inr(quotes.reduce((a, l) => a + Number(l.quote_amount), 0))}</small></div>
      </div>
      {role !== 'sales' && rows && rows.length > 0 && <><h2>By person</h2><div className="box"><table className="t"><thead><tr><th>Person</th><th>Deals</th><th>Won</th></tr></thead><tbody>{rows.map(r => <tr key={r.person}><td>{r.person}</td><td>{r.won_count}</td><td>{L.inr(r.won_total)}</td></tr>)}</tbody></table></div></>}
      <div className="fine">You only see your own sales numbers. Project payments are not shown here.</div>
    </div>
  );
}

// ------------------------------------------------------------------ team (owner only)
export function TeamView({ data, act, say, reload, profile }) {
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', username: '', password: '', role: 'designer', team: '' });
  const [made, setMade] = useState(null), [busy, setBusy] = useState(false);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const ok = f.name.trim() && /^[a-z0-9._-]{3,}$/i.test(f.username) && f.password.length >= 8;
  const create = async () => {
    setBusy(true);
    try { await api.addTeamMember({ ...f, username: f.username.toLowerCase() }); setMade({ username: f.username.toLowerCase(), password: f.password, name: f.name }); setF({ name: '', username: '', password: '', role: 'designer', team: '' }); setAdding(false); await reload(); }
    catch (e) { say(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="dash">
      {made && <div className="box" style={{ marginBottom: 12 }}><b>{made.name} is added.</b><div className="fine">Share these with them. Ask them to keep the password private.</div><div className="note">Username: {made.username}{'\n'}Password: {made.password}</div><button className="lnk" onClick={() => setMade(null)}>Done</button></div>}
      {!adding && <button className="btn upd" style={{ width: '100%' }} onClick={() => { setAdding(true); setMade(null); }}>Add a person</button>}
      {adding && <div className="box">
        <Field label="Full name"><input type="text" value={f.name} onChange={set('name')} /></Field>
        <Field label="Username (letters and numbers)"><input type="text" autoCapitalize="none" value={f.username} onChange={set('username')} /></Field>
        <Field label="Password (at least 8 characters)"><input type="text" value={f.password} onChange={set('password')} /></Field>
        <div className="two"><Field label="Role"><select value={f.role} onChange={set('role')}>{['crm', 'sales', 'head', 'lead', 'designer', 'hr', 'owner'].map(r => <option key={r} value={r}>{L.ROLE_LABEL[r]}</option>)}</select></Field>
          <Field label="Team"><select value={f.team} onChange={set('team')}><option value="">None</option><option>Logo</option><option>Packaging</option><option>R&amp;D</option></select></Field></div>
        <button className="btn save" disabled={!ok || busy} onClick={create}>{busy ? 'Adding...' : 'Add person'}</button>
        <button className="lnk" onClick={() => setAdding(false)}>Cancel</button>
      </div>}
      <h2>Team</h2>
      <div className="persons">
        {data.profiles.map(p => (
          <div className={'person' + (p.active ? '' : ' off')} key={p.id}>
            <div className="av">{(p.name[0] || '?').toUpperCase()}</div>
            <div className="who"><div className="nm">{p.name}</div><div className="brand">{L.titleOf(p.role, p.team)} · {p.username}</div></div>
            {p.id !== profile.id && <button className="switch" onClick={() => act(() => api.setActive(p.id, !p.active), p.active ? 'Switched off' : 'Switched on')}>{p.active ? 'Switch off' : 'Switch on'}</button>}
          </div>))}
      </div>
      <div className="fine">Switching someone off blocks their login at once. Their history stays.</div>
      <TrackBox data={data} act={act} />
      <PersonHistory data={data} />
    </div>
  );
}
