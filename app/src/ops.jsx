// Upgrade 3 screens: notification bell and inbox, client deadline and urgent flag, delete requests with founder approval,
// R&D tasks, project risk, Creative Head weekly training, staff tracks and the discovery question editor.
import React, { useState, useEffect, useCallback } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon, Field } from './ui.jsx';
import { sectionsOf, latestVersion } from './discovery.js';
import { DataChecks, ImportOverview } from './checks.jsx';

const isActiveP = p => !['done', 'off'].includes(p.st.state);
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; };
export const RISK_CLS = { Critical: 'warn', High: 'due', Watch: 'Contacted', Low: '', Unknown: 'old' };
export const KIND_LABEL = { research: 'Research', naming: 'Name selection', sketch: 'Sketch', moodboard: 'Moodboard' };
const WI_LABEL = { todo: 'To do', doing: 'Working on it', review: 'Waiting for review', accepted: 'Accepted', returned: 'Changes asked' };

// ------------------------------------------------------------------ notifications
// The database makes the alerts (events + a scan every 15 minutes). Here: read them every minute, show a bell,
// and, if the person turned it on, a phone / desktop alert while the CRM is open (also in a background tab).
export function useNotifications(profile) {
  const [n, setN] = useState({ unread: 0, items: [] });
  const uid = profile ? profile.id : null;
  const load = useCallback(async () => {
    if (!uid) return;
    try {
      const r = await api.myNotifications(40);
      if (!r) return;
      const key = 'notif_seen_' + uid, seen = Number(ls(key) || 0), max = Math.max(0, ...(r.items || []).map(i => i.id));
      if (seen && ls('notif_on') === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        (r.items || []).filter(i => i.id > seen && !i.read).slice(0, 3).forEach(i => { try { new Notification(i.title, { body: i.body || '', icon: './mark.png', tag: 'brandstro-' + i.id }); } catch (e) { /* phones without a service worker: the bell still shows it */ } });
      }
      if (max > seen) ls(key, String(max));
      setN(r);
    } catch (e) { /* offline, or the database is not upgraded yet */ }
  }, [uid]);
  useEffect(() => {
    if (!uid) return;
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible' || ls('notif_on') === '1') load(); }, 60000);
    return () => clearInterval(t);
  }, [uid, load]);
  const markRead = useCallback(async ids => { try { await api.notificationsRead(ids); } catch (e) { /* ignore */ } load(); }, [load]);
  return { unread: n.unread || 0, items: n.items || [], load, markRead };
}

export function Bell({ notes, onOpen, dark }) {
  return (
    <button className={'round bell' + (dark ? ' dark' : '')} onClick={onOpen} aria-label={notes.unread ? `Alerts: ${notes.unread} unread` : 'Alerts'} title="Alerts">
      <Icon n="bell" />{notes.unread > 0 && <em>{notes.unread > 99 ? '99+' : notes.unread}</em>}
    </button>
  );
}

function AlertsSwitch() {
  const sup = typeof Notification !== 'undefined';
  const [perm, setPerm] = useState(sup ? Notification.permission : 'unsupported'), [on, setOn] = useState(ls('notif_on') === '1');
  if (!sup) return <div className="fine">This browser cannot show phone / desktop alerts. The bell still collects everything.</div>;
  const active = on && perm === 'granted';
  const toggle = async () => {
    if (active) { ls('notif_on', '0'); setOn(false); return; }
    const p = perm === 'granted' ? 'granted' : await Notification.requestPermission();
    setPerm(p); if (p === 'granted') { ls('notif_on', '1'); setOn(true); try { new Notification('Brandstro alerts are on', { body: 'You will see new alerts here while the CRM is open.', icon: './mark.png' }); } catch (e) { /* ignore */ } }
  };
  return (
    <div className="nt-switch">
      <button className={'btn ' + (active ? 'ghost' : 'upd')} onClick={toggle} disabled={perm === 'denied'}>{active ? 'Turn off phone / desktop alerts' : 'Turn on phone / desktop alerts'}</button>
      <div className="fine">{perm === 'denied' ? 'Alerts are blocked in this browser. Allow them in the browser settings for this site.' : 'Alerts pop up while the CRM is open, even in a background tab. Keep one tab open during work.'}</div>
    </div>
  );
}

export function Inbox({ notes, onGo, onClose }) {
  useEffect(() => { notes.load(); }, []);   // eslint-disable-line
  const unread = notes.items.filter(i => !i.read);
  return (
    <div className="wk-overlay" role="dialog" aria-modal="true" aria-label="Alerts" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="wk-panel nt-panel">
        <div className="wk-panelhead"><button className="backbtn" onClick={onClose}><Icon n="back" size={16} /> Back</button><h3>Alerts</h3>
          {unread.length > 0 && <button className="lnk" style={{ marginLeft: 'auto', padding: 0 }} onClick={() => notes.markRead(null)}>Mark all read</button>}</div>
        <AlertsSwitch />
        {!notes.items.length && <div className="empty">No alerts yet. Late work, client deadlines, payments, reviews and reminders show up here.</div>}
        <div className="nt-list">
          {notes.items.map(i => (
            <button key={i.id} className={'nt-item ' + i.severity + (i.read ? ' read' : '')} onClick={() => { if (!i.read) notes.markRead([i.id]); onGo(i); }}>
              <span className="nt-dot" aria-hidden="true" />
              <span className="nt-txt"><b>{i.title}</b>{i.body && <small>{i.body}</small>}</span>
              <span className="nt-age">{L.ageLabel(i.created_at)}</span>
            </button>))}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ small project badges
export function ProjectFlags({ p, today }) {
  const left = p.due_date ? L.ymdToDays(p.due_date) - L.ymdToDays(today || L.todayIST()) : null;
  return <>
    {p.urgent && <span className="pill warn">Urgent</span>}
    {p.due_date && isActiveP(p) && <span className={'pill ' + (left < 0 ? 'warn' : left <= 2 ? 'due' : '')}>{left < 0 ? `Client deadline passed (${L.fmtDay(p.due_date)})` : `Client deadline ${L.fmtDay(p.due_date)}`}</span>}
    {p.risk && ['High', 'Critical'].includes(p.risk.band) && <span className={'pill ' + RISK_CLS[p.risk.band]}>{p.risk.band} risk</span>}
  </>;
}

export function RiskBox({ p }) {
  const r = p.risk;
  if (!r || !isActiveP(p) || r.band === 'Low') return null;
  return (
    <div className={'riskbox ' + r.band.toLowerCase()}>
      <div className="riskhead"><b>{r.band === 'Unknown' ? 'Risk unknown' : `${r.band} risk`}</b>{r.score !== null && <span>{r.score}/100</span>}</div>
      {r.reasons.slice(0, 3).map((x, i) => <div key={i} className="riskline"><span>{x.text}</span>{x.next && <small>{x.who}: {x.next}</small>}</div>)}
    </div>
  );
}

// risk list for the Arena page (Founder, Client Manager, Creative Head, Team Leads)
export function RiskList({ projects, setSheet, limit = 8 }) {
  const list = projects.filter(p => isActiveP(p) && p.risk && ['High', 'Critical'].includes(p.risk.band)).sort((a, b) => b.risk.score - a.risk.score);
  const watch = projects.filter(p => isActiveP(p) && p.risk && p.risk.band === 'Watch').length;
  return (
    <div className="box risklist">
      {!list.length && <div className="fine">No project is at high risk right now.{watch ? ` ${watch} to watch.` : ''}</div>}
      {list.slice(0, limit).map(p => (
        <button key={p.id} className="riskrow" onClick={() => setSheet({ kind: 'project', id: p.id })}>
          <span className={'pill ' + RISK_CLS[p.risk.band]}>{p.risk.band}</span>
          <span className="rr-who"><b>{p.client}</b><small>{(p.risk.reasons[0] || {}).text}</small></span>
          <span className="rr-next">{(p.risk.reasons[0] || {}).who}<small>{(p.risk.reasons[0] || {}).next}</small></span>
        </button>))}
      {list.length > limit && <div className="fine">and {list.length - limit} more in Projects → At risk.</div>}
      {list.length > 0 && <div className="fine">Risk is worked out from deadlines, assignment, reviews, client replies{watch ? ` · ${watch} more to watch` : ''}. Each line says who acts next.</div>}
    </div>
  );
}

// ------------------------------------------------------------------ inside the project sheet
export function ProjectOpsBox({ p, data, role, profile, setMode, act }) {
  const crm = role === 'crm', canDeadline = role === 'owner' || role === 'crm';
  const canUrgent = canDeadline;
  const items = (data.workItems || []).filter(w => w.project_id === p.id);
  const names = new Map(data.profiles.map(x => [x.id, x.name]));
  const hist = (data.deadlines || []).filter(d => d.project_id === p.id);
  const canReview = role === 'owner' || role === 'head' || (role === 'lead' && p.lead_id === (profile && profile.id));
  return (<>
    {p.archived_at && <div className="warnbox">Deleted (archived) on {L.fmtDay(String(p.archived_at).slice(0, 10))}. {p.archived_reason}
      {role === 'owner' && <div><button className="btn ghost small" style={{ marginTop: 8 }} onClick={() => act(() => api.restoreProject(p.id), 'Project restored')}>Restore project</button></div>}</div>}
    {p.urgent && <div className="warnbox"><b>URGENT.</b> {p.urgent_note}</div>}
    <RiskBox p={p} />
    <div className="inforow"><span>Client deadline</span><span>{p.due_date ? L.fmtDay(p.due_date) : 'Not set'}{canDeadline && !p.archived_at && <button className="lnk inl" onClick={() => setMode('deadline')}>{p.due_date ? 'Change' : 'Set'}</button>}</span></div>
    {hist.length > 0 && <div className="fine">{hist.slice(0, 3).map(h => `${h.old_date ? L.fmtDay(h.old_date) + ' → ' : ''}${L.fmtDay(h.new_date)}${h.reason ? ' (' + h.reason + ')' : ''}`).join(' · ')}</div>}
    {(items.length > 0 || crm) && <><div className="lbl">R&D tasks</div>
      {!items.length && <div className="fine">None. Research, name selection, sketches and moodboards go to the R&D team from here.</div>}
      {items.map(w => <div className="wi" key={w.id}>
        <div><b>{KIND_LABEL[w.kind]}</b> · {w.title}<small>{names.get(w.assignee) || '—'}{w.due_date ? ' · due ' + L.fmtDay(w.due_date) : ''}{w.output_ref ? ' · ' : ''}{w.output_ref && (/^https?:\/\//.test(w.output_ref) ? <a href={w.output_ref} target="_blank" rel="noreferrer">output</a> : w.output_ref)}</small>
          {w.review_note && <small>Review: {w.review_note}</small>}</div>
        <span className={'pill wi-' + w.status}>{WI_LABEL[w.status]}</span>
        {w.status === 'review' && canReview && w.assignee !== (profile && profile.id) && <RndReviewButtons w={w} act={act} />}
      </div>)}
    </>}
    {!p.archived_at && (crm || canUrgent) && <div className="sheetbtns">
      {crm && <button className="btn ghost" onClick={() => setMode('rnd')}>Give R&D task</button>}
      {canUrgent && <button className="btn ghost" onClick={() => setMode('urgent')}>{p.urgent ? 'Remove urgent' : 'Mark urgent'}</button>}
      {crm && <button className="btn ghost danger" onClick={() => setMode('delete')}>Ask to delete</button>}
    </div>}
  </>);
}

export function DeadlineForm({ p, run }) {
  const [d, setD] = useState(p.due_date || ''), [why, setWhy] = useState('');
  const change = !!p.due_date;
  return (<div><h3>{change ? 'Change client deadline' : 'Set client deadline'}</h3><div className="sub">{p.client} · the date promised to the client for the final files</div>
    <Field label="Deadline"><input type="date" value={d} onChange={e => setD(e.target.value)} /></Field>
    <Field label={change ? 'Why is it changing? (required)' : 'Note (optional)'}><input type="text" value={why} onChange={e => setWhy(e.target.value)} placeholder={change ? 'e.g. Client asked for more time for the name' : ''} /></Field>
    <div className="fine">The designer, Team Lead and Creative Head are told automatically.</div>
    <button className="btn save" disabled={!d || d === p.due_date || (change && why.trim().length < 3)} onClick={() => run(() => api.setClientDeadline(p.id, d, why.trim()), 'Deadline saved')}>Save</button></div>);
}

export function UrgentForm({ p, run }) {
  const [note, setNote] = useState(p.urgent ? '' : '');
  if (p.urgent) return (<div><h3>Remove urgent</h3><div className="sub">{p.client}</div><div className="note">{p.urgent_note}</div>
    <button className="btn save" onClick={() => run(() => api.setUrgent(p.id, false, ''), 'No longer urgent')}>Remove urgent</button></div>);
  return (<div><h3>Mark urgent</h3><div className="sub">{p.client} · an emergency job that jumps the queue</div>
    <Field label="What is the emergency? (required)"><textarea value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Shop opening on Friday, logo needed for the board by Thursday" /></Field>
    <div className="fine">The designer, Team Lead, Creative Head and Founder get an alert at once. Use it for real emergencies only.</div>
    <button className="btn save" disabled={note.trim().length < 5} onClick={() => run(() => api.setUrgent(p.id, true, note.trim()), 'Marked urgent. Everyone is told.')}>Mark urgent</button></div>);
}

export function DeleteForm({ p, run }) {
  const [why, setWhy] = useState('');
  return (<div><h3>Ask to delete this project</h3><div className="sub">{p.client} · {p.code}</div>
    <div className="warnbox">Nothing is erased. The Founder gets the request; if approved, the project is archived and can be restored.</div>
    <Field label="Why should it be deleted? (required)"><textarea value={why} onChange={e => setWhy(e.target.value)} placeholder="e.g. Duplicate entry of the same client, or the client cancelled before the call" /></Field>
    <button className="btn save" disabled={why.trim().length < 5} onClick={() => run(() => api.requestDelete(p.id, why.trim()), 'Sent to the Founder for approval')}>Send request</button></div>);
}

export function RndForm({ p, data, run }) {
  const rnd = data.profiles.filter(x => x.active && (data.tracks || {})[x.id] === 'rnd');
  const [f, setF] = useState({ kind: 'research', title: '', assignee: rnd[0] ? rnd[0].id : '', due: '', complexity: 'standard', note: '' });
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  return (<div><h3>Give an R&D task</h3><div className="sub">{p.client} · research, name selection, sketch or moodboard</div>
    <div className="lbl">Type</div><div className="chips">{Object.entries(KIND_LABEL).map(([k, l]) => <button key={k} className={'chip' + (f.kind === k ? ' on' : '')} onClick={() => setF(x => ({ ...x, kind: k }))}>{l}</button>)}</div>
    <Field label="What needs to be done"><input type="text" value={f.title} onChange={set('title')} placeholder="e.g. 10 name options in Tamil and English" /></Field>
    {!rnd.length ? <div className="warnbox">No one is set as R&D yet. The Founder or Creative Head sets this on the Team page.</div>
      : <Field label="Give to"><select value={f.assignee} onChange={set('assignee')}>{rnd.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
    <div className="two"><Field label="Due date"><input type="date" value={f.due} onChange={set('due')} /></Field>
      <Field label="Size"><select value={f.complexity} onChange={set('complexity')}><option value="small">Small</option><option value="standard">Standard</option><option value="complex">Big</option></select></Field></div>
    <Field label="Notes (optional)"><textarea value={f.note} onChange={set('note')} /></Field>
    <button className="btn save" disabled={!f.title.trim() || !f.assignee} onClick={() => run(() => api.rndAssign(p.id, { ...f, title: f.title.trim() }), 'R&D task given')}>Give task</button></div>);
}

function RndReviewButtons({ w, act }) {
  const [back, setBack] = useState(false), [note, setNote] = useState('');
  if (back) return <div className="wi-back"><input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="What needs to change?" />
    <button className="btn ghost small" disabled={!note.trim()} onClick={() => act(() => api.workItemReview(w.id, false, note.trim()), 'Sent back')}>Send back</button><button className="lnk" onClick={() => setBack(false)}>Cancel</button></div>;
  return <div className="wi-acts"><button className="btn save small" onClick={() => act(() => api.workItemReview(w.id, true, ''), 'Accepted')}>Accept</button><button className="btn ghost small" onClick={() => setBack(true)}>Send back</button></div>;
}

// ------------------------------------------------------------------ R&D: my tasks, and the review queue
export function MyRndTasks({ data, profile, projects, act }) {
  const mine = (data.workItems || []).filter(w => w.assignee === profile.id && w.status !== 'accepted');
  if (!mine.length) return null;
  const pn = new Map(projects.map(p => [p.id, p.client]));
  return (<><h2>My R&D tasks</h2><div className="reports">{mine.map(w => <RndTaskCard key={w.id} w={w} client={pn.get(w.project_id) || 'Project'} act={act} />)}</div></>);
}
function RndTaskCard({ w, client, act }) {
  const [out, setOut] = useState(w.output_ref || ''), [note, setNote] = useState('');
  const late = w.due_date && w.due_date < L.todayIST();
  return (
    <div className="rcard">
      <div className="rtop"><div><b>{client}</b><small>{KIND_LABEL[w.kind]}{w.due_date ? ' · due ' + L.fmtDay(w.due_date) : ''}</small></div><span className={'pill wi-' + w.status + (late ? ' warn' : '')}>{late && w.status !== 'review' ? 'Late' : WI_LABEL[w.status]}</span></div>
      <div className="note">{w.title}{w.note ? '\n' + w.note : ''}</div>
      {w.status === 'returned' && w.review_note && <div className="ar-revstate returned"><b>Changes asked</b><span>{w.review_note}</span></div>}
      {w.status === 'todo' && <button className="btn upd" onClick={() => act(() => api.workItemUpdate(w.id, 'doing'), 'Started')}>Start</button>}
      {['doing', 'returned'].includes(w.status) && <>
        <input type="text" value={out} onChange={e => setOut(e.target.value)} placeholder="Link to your work (Drive / Figma / doc)" />
        <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Short note for the reviewer (optional)" />
        <button className="btn save" disabled={!out.trim()} onClick={() => act(() => api.workItemUpdate(w.id, 'review', note.trim(), out.trim()), 'Sent for review')}>Send for review</button></>}
      {w.status === 'review' && <div className="fine">Waiting for the Creative Head / Team Lead.</div>}
    </div>
  );
}

export function RndReviewQueue({ data, projects, act, profile, role }) {
  const pmap = new Map(projects.map(p => [p.id, p]));
  const q = (data.workItems || []).filter(w => w.status === 'review' && w.assignee !== profile.id && (role !== 'lead' || (pmap.get(w.project_id) || {}).lead_id === profile.id));
  if (!q.length) return null;
  const names = new Map(data.profiles.map(x => [x.id, x.name]));
  return (<><h2>R&D work to review</h2><div className="box">{q.map(w => (
    <div className="wi" key={w.id}>
      <div><b>{(pmap.get(w.project_id) || {}).client || 'Project'}</b> · {KIND_LABEL[w.kind]}: {w.title}<small>{names.get(w.assignee)}{w.output_ref ? ' · ' : ''}{w.output_ref && (/^https?:\/\//.test(w.output_ref) ? <a href={w.output_ref} target="_blank" rel="noreferrer">open the work</a> : w.output_ref)}</small>{w.note && <small>{w.note}</small>}</div>
      <RndReviewButtons w={w} act={act} />
    </div>))}</div></>);
}

// ------------------------------------------------------------------ delete requests: Founder approves, Client Manager sees the answer
export function DeleteQueue({ role, act, setSheet }) {
  const [rows, setRows] = useState(null);
  const load = useCallback(() => api.deleteRequests().then(setRows).catch(() => setRows([])), []);
  useEffect(() => { load(); }, [load]);
  const [note, setNote] = useState({});
  if (!rows) return null;
  const pending = rows.filter(r => r.status === 'pending'), done = rows.filter(r => r.status !== 'pending').slice(0, 5);
  if (!rows.length) return null;
  const run = async (fn, msg) => { if (await act(fn, msg)) load(); };
  return (<><h2>{role === 'owner' ? 'Delete requests' : 'My delete requests'}</h2><div className="box">
    {role === 'owner' && !pending.length && <div className="fine">No delete request is waiting.</div>}
    {pending.map(r => (
      <div className="delreq" key={r.id}>
        <div><b>{r.client}</b> <small>{r.code} · asked by {r.by} · {L.ageLabel(r.requested_at)} ago</small></div>
        <div className="note">{r.reason}</div>
        <div className="fine">Stage {r.impact.stage} · {r.impact.payments} payment(s){role === 'owner' && r.impact.paid ? ` (${L.inr(r.impact.paid)})` : ''} · {r.impact.reports} work report(s) · {r.impact.history} history entries. Nothing is erased; it can be restored.</div>
        {role === 'owner' ? <>
          <input type="text" value={note[r.id] || ''} onChange={e => setNote(n => ({ ...n, [r.id]: e.target.value }))} placeholder="Note to the Client Manager (optional)" />
          <div className="wi-acts"><button className="btn save small" onClick={() => run(() => api.decideDelete(r.id, true, note[r.id] || ''), 'Archived')}>Approve delete</button>
            <button className="btn ghost small" onClick={() => run(() => api.decideDelete(r.id, false, note[r.id] || ''), 'Request rejected')}>Reject</button>
            <button className="lnk" onClick={() => setSheet({ kind: 'project', id: r.project_id })}>Open project</button></div></>
          : <span className="pill due">Waiting for the Founder</span>}
      </div>))}
    {done.length > 0 && <><div className="lbl">Recently decided</div>{done.map(r => (
      <div className="wi" key={r.id}><div><b>{r.client}</b> · {r.status === 'executed' ? 'Deleted (archived)' : 'Rejected'}<small>{r.decision_note}</small></div>
        {role === 'owner' && r.status === 'executed' && <button className="btn ghost small" onClick={() => run(() => api.restoreProject(r.project_id), 'Project restored')}>Restore</button>}</div>))}</>}
  </div></>);
}

// ------------------------------------------------------------------ Creative Head weekly training (4 a month)
export function TrainingCard({ role, data, act, today }) {
  const month = today.slice(0, 8) + '01';
  const [rows, setRows] = useState(null), [open, setOpen] = useState(false);
  const load = useCallback(() => api.trainings(month).then(r => setRows(r || [])).catch(() => setRows([])), [month]);
  useEffect(() => { load(); }, [load]);
  const people = data.profiles.filter(x => x.active && ['designer', 'lead'].includes(x.role));
  const [f, setF] = useState({ day: today, title: '', topic: '', notes: '', att: [] });
  const thisMonth = (rows || []).filter(t => t.held_on >= month);
  const week = L.weekStart(today), doneWeek = thisMonth.some(t => t.held_on >= week);
  const save = async () => { if (await act(() => api.logTraining(f.day, f.title.trim(), f.topic.trim(), f.att, f.notes.trim()), 'Training saved. Points added.')) { setOpen(false); setF({ day: today, title: '', topic: '', notes: '', att: [] }); load(); } };
  return (<><h2>Weekly training</h2><div className="box">
    <div className="tr-top"><div><b>{thisMonth.length} / 4</b><span>trainings this month</span></div>
      {role === 'head' && !open && <button className={'btn ' + (doneWeek ? 'ghost' : 'upd') + ' small'} onClick={() => setOpen(true)}>{doneWeek ? 'Log another training' : "Log this week's training"}</button>}</div>
    {role === 'head' && !doneWeek && !open && <div className="fine">This week's training is not logged yet. Running it earns 50 points; each person who attends gets 10.</div>}
    {open && <div className="tr-form">
      <div className="two"><Field label="Date"><input type="date" value={f.day} max={today} onChange={e => setF(x => ({ ...x, day: e.target.value }))} /></Field>
        <Field label="Title"><input type="text" value={f.title} onChange={e => setF(x => ({ ...x, title: e.target.value }))} placeholder="e.g. Grids in logo design" /></Field></div>
      <Field label="What was taught (optional)"><input type="text" value={f.topic} onChange={e => setF(x => ({ ...x, topic: e.target.value }))} /></Field>
      <div className="lbl">Who attended</div>
      <div className="chips">{people.map(x => <button key={x.id} className={'chip2' + (f.att.includes(x.id) ? ' on' : '')} onClick={() => setF(v => ({ ...v, att: v.att.includes(x.id) ? v.att.filter(i => i !== x.id) : [...v.att, x.id] }))}>{x.name}</button>)}</div>
      <Field label="Notes for the Founder (optional)"><textarea value={f.notes} onChange={e => setF(x => ({ ...x, notes: e.target.value }))} /></Field>
      <button className="btn save" disabled={!f.title.trim() || !f.day} onClick={save}>Save training</button> <button className="lnk" onClick={() => setOpen(false)}>Cancel</button>
    </div>}
    {thisMonth.map(t => <div className="wi" key={t.id}><div><b>{L.fmtDay(t.held_on)} · {t.title}</b><small>{t.by}{t.attendees.length ? ` · ${t.attendees.length} attended: ${t.attendees.join(', ')}` : ''}</small>{t.topic && <small>{t.topic}</small>}{t.notes && <small>Note: {t.notes}</small>}</div></div>)}
    {role === 'owner' && <div className="fine">The Creative Head runs one training a week. The reward for it is yours to give.</div>}
  </div></>);
}

// ------------------------------------------------------------------ staff tracks: designer / intern / R&D
export function TrackBox({ data, act }) {
  const people = data.profiles.filter(x => x.active && ['designer', 'lead'].includes(x.role));
  const tr = data.tracks || {};
  return (<><h2>Designers, interns and R&D</h2><div className="box">
    <div className="fine">R&D people get research, naming and sketch tasks from the Client Manager; Team Leads cannot make them a project's main designer. Interns stay in their own team.</div>
    {people.map(x => <div className="inforow" key={x.id}><span>{x.name}<small className="dim"> · {x.team || x.role}</small></span>
      <select value={tr[x.id] || 'designer'} onChange={e => act(() => api.setStaffTrack(x.id, e.target.value), 'Saved')} aria-label={'Track for ' + x.name}>
        <option value="designer">Designer</option><option value="intern">Intern</option><option value="rnd">R&D</option></select></div>)}
  </div></>);
}

// ------------------------------------------------------------------ everything above, placed on each role's Arena page
export function OpsToday({ role, profile, projects, data, act, setSheet, today }) {
  const risk = ['owner', 'crm', 'head', 'lead'].includes(role);
  return (<>
    {['owner', 'crm', 'head', 'hr'].includes(role) && <DataChecks role={role} act={act} setSheet={setSheet} />}
    {role === 'owner' && <ImportOverview />}
    {role === 'owner' && <DeleteQueue role="owner" act={act} setSheet={setSheet} />}
    <MyRndTasks data={data} profile={profile} projects={projects} act={act} />
    {['head', 'lead', 'owner'].includes(role) && <RndReviewQueue data={data} projects={projects} act={act} profile={profile} role={role} />}
    {risk && <><h2>Projects at risk</h2><RiskList projects={projects} setSheet={setSheet} /></>}
    {role === 'crm' && <DeleteQueue role="crm" act={act} setSheet={setSheet} />}
    {['head', 'owner'].includes(role) && <TrainingCard role={role} data={data} act={act} today={today} />}
    {role === 'head' && <TrackBox data={data} act={act} />}
  </>);
}

// ------------------------------------------------------------------ discovery question editor (Client Manager / Founder)
const K_LABEL = { must: 'MUST', if: 'IF TIME', pkg: 'PACKAGE' };
const newId = () => 'q' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
export function QuestionEditor({ act, onClose }) {
  const ver = latestVersion();
  const [secs, setSecs] = useState(() => JSON.parse(JSON.stringify(sectionsOf(ver))));
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false);
  const edit = fn => { setSecs(s => { const c = JSON.parse(JSON.stringify(s)); fn(c); return c; }); setDirty(true); };
  const move = (si, qi, d) => edit(c => { const qs = c[si].qs, j = qi + d; if (j < 0 || j >= qs.length) return; [qs[qi], qs[j]] = [qs[j], qs[qi]]; });
  const bad = secs.some(s => !s.title.trim() || s.qs.some(q => !q.off && (q.t || '').trim().length < 3));
  const publish = async () => {
    setBusy(true);
    const clean = secs.map(s => ({ ...s, title: s.title.trim(), qs: s.qs.filter(q => !(q.off && q.fresh)).map(({ fresh, ...q }) => ({ ...q, t: q.t.trim() })) }));
    const ok = await act(() => api.publishQuestions(clean, note.trim()), 'New question list published');
    setBusy(false); if (ok) onClose();
  };
  return (
    <div className="wk-overlay" role="dialog" aria-modal="true" aria-label="Edit discovery questions">
      <div className="wk-panel qe-panel">
        <div className="wk-panelhead"><button className="backbtn" onClick={() => { if (!dirty || window.confirm('Leave without publishing? Your changes will be lost.')) onClose(); }}><Icon n="back" size={16} /> Back</button><h3>Discovery questions</h3></div>
        <div className="fine">{ver ? `Version ${ver} is in use.` : 'The built-in guide is in use.'} Calls already started keep the questions they started with. New calls use what you publish here.</div>
        {secs.map((s, si) => (
          <div className="qe-sec" key={s.key}>
            <input className="qe-title" type="text" value={s.title} onChange={e => edit(c => { c[si].title = e.target.value; })} aria-label="Section name" />
            {s.qs.map((q, qi) => (
              <div className={'qe-q' + (q.off ? ' off' : '')} key={q.id}>
                <textarea rows={2} value={q.t} disabled={q.off} onChange={e => edit(c => { c[si].qs[qi].t = e.target.value; })} aria-label="Question" />
                <input type="text" value={q.use || ''} disabled={q.off} onChange={e => edit(c => { c[si].qs[qi].use = e.target.value; })} placeholder="Why we ask (help for the caller)" aria-label="Help text" />
                <div className="qe-row">
                  {s.pkg ? <span className="pill">PACKAGE</span> : ['must', 'if'].map(k => <button key={k} className={'chip2 small' + (q.k === k ? ' on' : '')} disabled={q.off} onClick={() => edit(c => { c[si].qs[qi].k = k; })}>{K_LABEL[k]}</button>)}
                  <span className="qe-sp" />
                  <button className="round sm" aria-label="Move up" disabled={qi === 0} onClick={() => move(si, qi, -1)}><Icon n="up" size={14} /></button>
                  <button className="round sm flip" aria-label="Move down" disabled={qi === s.qs.length - 1} onClick={() => move(si, qi, 1)}><Icon n="up" size={14} /></button>
                  {!q.react && <button className="lnk" onClick={() => edit(c => { c[si].qs[qi].off = !q.off; })}>{q.off ? 'Bring back' : 'Remove'}</button>}
                </div>
              </div>))}
            <button className="lnk" onClick={() => edit(c => { c[si].qs.push({ id: newId(), t: '', k: s.pkg ? 'pkg' : 'if', use: '', fresh: true }); })}>+ Add a question</button>
          </div>))}
        <Field label="What changed? (for the record)"><input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Added a question about the launch budget" /></Field>
        {bad && <div className="warnbox">Every question needs some text, and every section a name.</div>}
        <button className="btn save" disabled={busy || bad || !dirty} onClick={publish}>{busy ? 'Publishing…' : 'Publish new question list'}</button>
      </div>
    </div>
  );
}
