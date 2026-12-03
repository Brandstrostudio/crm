import React, { useState, useMemo } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon, Field } from './ui.jsx';
import { ReviewQueue } from './arena.jsx';
import { MyRndTasks } from './ops.jsx';

export const WORK_STATUS = { working: 'Working on it', review: 'Sent for review', done: 'Completed', blocked: 'Stuck', waiting: 'Waiting for client' };
const teamOf = p => (p.category === 'logo' ? 'Logo' : null);
const agoLabel = iso => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m || 1} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
export const isActive = p => !['done', 'off'].includes(p.st.state);

// designers listed with how busy they are; people of the matching team come first
export function designerOptions(data, projects, project) {
  const load = new Map();
  projects.filter(isActive).forEach(p => p.designer_id && load.set(p.designer_id, (load.get(p.designer_id) || 0) + 1));
  const want = project ? (project.category === 'logo' ? 'Logo' : (project.leadName === 'Raashith' ? 'Packaging' : '')) : '';
  return data.profiles.filter(x => x.active && ['designer', 'lead'].includes(x.role))
    .map(x => ({ ...x, load: load.get(x.id) || 0, pref: want && x.team === want ? 0 : 1 }))
    .sort((a, b) => a.pref - b.pref || a.load - b.load || a.name.localeCompare(b.name));
}

// the small form used both in the Assign page and in a project's detail
export function AssignForm({ p, data, projects, role, act, onDone, compact }) {
  const opts = useMemo(() => designerOptions(data, projects, p), [data, projects, p.id]);   // eslint-disable-line
  const leads = data.profiles.filter(x => x.active && x.role === 'lead');
  const [d, setD] = useState(p.designer_id || ''), [l, setL] = useState(p.lead_id || ''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const canLead = role === 'owner' || role === 'head';
  const go = async () => { setBusy(true); const ok = await act(() => api.assignDesigner(p.id, { designer: d, lead: canLead ? l : null, note }), d ? 'Assigned' : 'Designer removed'); setBusy(false); if (ok && onDone) onDone(); };
  return (
    <div className={'assignform' + (compact ? ' compact' : '')}>
      {canLead && <Field label="Team lead"><select value={l} onChange={e => setL(e.target.value)}><option value="">Not set</option>{leads.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
      <Field label="Designer"><select value={d} onChange={e => setD(e.target.value)}><option value="">Choose a designer</option>{opts.map(x => <option key={x.id} value={x.id}>{x.name} ({x.load} active)</option>)}</select></Field>
      <Field label="Instruction for the designer (optional)"><input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Start with 3 concepts, client likes bold colours" /></Field>
      <button className="btn save" disabled={busy || (!d && !p.designer_id)} onClick={go}>{busy ? 'Saving...' : d ? (p.designer_id ? 'Change designer' : 'Assign') : 'Remove designer'}</button>
    </div>
  );
}

const todayReports = (data, today) => data.reports.filter(r => r.day === today);

// ------------------------------------------------------------------ Assign page (team lead / creative head / owner)
export function AssignView({ role, profile, data, projects, today, act, setSheet, arena }) {
  const active = projects.filter(isActive);
  const mine = role === 'lead' ? active.filter(p => p.lead_id === profile.id) : active;
  const need = mine.filter(p => !p.designer_id && p.meeting_at).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const waitingMeet = mine.filter(p => !p.meeting_at);
  const [openId, setOpenId] = useState(null);
  const names = new Map(data.profiles.map(x => [x.id, x.name]));
  const projName = new Map(projects.map(p => [p.id, p]));
  const people = data.profiles.filter(x => x.active && ['designer', 'lead'].includes(x.role) && (role !== 'lead' || x.team === profile.team || x.id === profile.id));
  const reports = todayReports(data, today);
  const reported = new Set(reports.map(r => r.who));
  const rows = people.map(x => ({ x, mine: active.filter(p => p.designer_id === x.id), late: active.filter(p => p.designer_id === x.id && p.st.state === 'late').length, done: reported.has(x.id) }))
    .filter(r => r.mine.length || r.x.role === 'designer').sort((a, b) => b.mine.length - a.mine.length);
  const briefs = data.briefs.filter(b => Date.now() - new Date(b.at).getTime() < 7 * 86400000 && (role !== 'lead' || projName.has(b.project_id)));
  return (
    <div className="dash">
      {arena && arena.enabled && <ReviewQueue act={act} />}
      {need.length > 0 && <div className="emerg"><Icon n="alert" /><div><b>{need.length} project{need.length > 1 ? 's' : ''} need{need.length > 1 ? '' : 's'} a designer</b><small>Nobody is working on these yet. Assign them below.</small></div></div>}
      <h2>Needs assigning</h2>
      <div className="box">
        {!need.length && <div className="fine">Every active project has a designer. 👍</div>}
        {need.map(p => (
          <div className="needrow" key={p.id}>
            <div className="needtop"><div className="tap" onClick={() => setSheet({ kind: 'project', id: p.id })}><b>{p.client}</b><small>{p.service} · Day {p.st.day}{p.leadName ? ' · TL ' + p.leadName : ' · no team lead'}</small></div>
              <button className="btn upd small" onClick={() => setOpenId(openId === p.id ? null : p.id)}>{openId === p.id ? 'Close' : 'Assign'}</button></div>
            {openId === p.id && <AssignForm p={p} data={data} projects={projects} role={role} act={act} onDone={() => setOpenId(null)} compact />}
          </div>))}
      </div>
      {waitingMeet.length > 0 && <><h2>Waiting for the discovery call</h2><div className="box"><div className="fine">These come to you to assign as soon as the Client Manager marks the meeting done.</div>
        {waitingMeet.slice(0, 8).map(p => <div className="att tap" key={p.id} onClick={() => setSheet({ kind: 'project', id: p.id })}><div><b>{p.client}</b><small>{p.service} · Day {p.st.day}</small></div></div>)}</div></>}
      {briefs.length > 0 && <><h2>New client briefs</h2><div className="box">
        {briefs.slice(0, 8).map(b => { const p = projName.get(b.project_id); return p && <div className="att tap" key={b.id} onClick={() => setSheet({ kind: 'project', id: p.id })}><div><b>{p.client}</b><small>{b.note.slice(0, 140)}{b.note.length > 140 ? '...' : ''}</small><small className="dim">{agoLabel(b.at)} · {names.get(b.who) || ''}</small></div></div>; })}
      </div></>}
      <h2>Who is working on what</h2>
      <div className="box">
        <table className="t"><thead><tr><th>Person</th><th>Projects</th><th>Late</th><th>Today</th></tr></thead><tbody>
          {rows.map(r => <tr key={r.x.id}><td><b>{r.x.name}</b><div className="dim">{L.titleOf(r.x.role, r.x.team)}</div></td>
            <td>{r.mine.length ? r.mine.map(p => <button key={p.id} className={'chip ' + p.st.state} onClick={() => setSheet({ kind: 'project', id: p.id })}>{p.client}</button>) : <span className="dim">None</span>}</td>
            <td>{r.late || '-'}</td><td>{r.mine.length ? (r.done ? <span className="okc">Reported</span> : <span className="dim">Not yet</span>) : '-'}</td></tr>)}
        </tbody></table>
      </div>
      <h2>Today's work reports</h2>
      <ReportFeed reports={reports} names={names} projName={projName} setSheet={setSheet} empty="No reports yet today." />
    </div>
  );
}

export function ReportFeed({ reports, names, projName, setSheet, empty }) {
  return (
    <div className="box">
      {!reports.length && <div className="fine">{empty}</div>}
      {reports.slice(0, 30).map(r => { const p = projName.get(r.project_id); return (
        <div className="att tap" key={r.id} onClick={() => p && setSheet({ kind: 'project', id: p.id })}>
          <div><b>{names.get(r.who) || 'Someone'} <span className={'pill st-' + r.status}>{WORK_STATUS[r.status]}</span></b>
            <small>{p ? p.client : ''}: {r.note}</small></div></div>); })}
    </div>
  );
}

// ------------------------------------------------------------------ designer's own day
export function MyDay({ profile, data, projects, today, act, arena }) {
  const mine = projects.filter(p => isActive(p) && p.designer_id === profile.id).sort(L.compareProjects);
  const mineRep = new Map(data.reports.filter(r => r.who === profile.id && r.day === today).map(r => [r.project_id, r]));
  const week = new Set(data.reports.filter(r => r.who === profile.id && r.day >= L.addDaysYmd(today, -6)).map(r => r.day)).size;
  const done = mine.filter(p => mineRep.has(p.id)).length;
  return (
    <div className="dash">
      <div className="kpis three">
        <div className="kpi hero"><div className="ic"><Icon n="list" /></div><span className="kl">My projects</span><b>{mine.length}</b></div>
        <div className="kpi"><div className="ic"><Icon n="doc" /></div><span className="kl">Reported today</span><b>{done} / {mine.length}</b></div>
        <div className="kpi"><div className="ic"><Icon n="clock" /></div><span className="kl">Days reported this week</span><b>{week} / 7</b></div>
      </div>
      <MyRndTasks data={data} profile={profile} projects={projects} act={act} />
      {!mine.length && !(data.workItems || []).some(w => w.assignee === profile.id && w.status !== 'accepted') && <div className="empty">No project is assigned to you right now. Your team lead will assign work.</div>}
      {mine.length > 0 && <h2>Today's report</h2>}
      <div className="reports">{mine.map(p => <ReportCard key={p.id} p={p} existing={mineRep.get(p.id)} history={data.reports.filter(r => r.project_id === p.id && r.who === profile.id && r.day !== today).slice(0, 2)} act={act}
        review={arena && arena.enabled ? (arena.my_reviews || []).find(v => v.project_id === p.id && v.stage === p.stage) : null} minNote={arena && arena.enabled ? Number(arena.min_note) || 0 : 0} />)}</div>
    </div>
  );
}

const REVIEW_LABEL = { waiting: 'Waiting for review', accepted: 'Review accepted ✓', returned: 'Sent back for changes' };
function ReportCard({ p, existing, history, act, review, minNote }) {
  const [status, setStatus] = useState(existing ? existing.status : 'working'), [note, setNote] = useState(existing ? existing.note : ''), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); await act(() => api.addWorkReport(p.id, status, note), 'Report saved'); setBusy(false); };
  const changed = !existing || existing.status !== status || existing.note !== note;
  return (
    <div className={'rcard' + (existing ? ' reported' : '')}>
      <div className="rtop"><div><b>{p.client}</b><small>{p.service} · {p.st.stageName}</small></div><span className={'pill st-' + p.st.state}>{existing ? 'Reported ✓' : p.st.label.split('.')[0]}</span></div>
      <div className={'status ' + p.st.state}>{p.st.label}</div>
      {review && <div className={'ar-revstate ' + review.status}><b>{REVIEW_LABEL[review.status]}</b>{review.status === 'returned' && review.review_note ? <span>{review.review_note}</span> : null}</div>}
      <div className="chips">{Object.entries(WORK_STATUS).map(([k, v]) => <button key={k} type="button" className={'chip2' + (status === k ? ' on' : '')} onClick={() => setStatus(k)}>{v}</button>)}</div>
      <textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="What did you do today? Anything stuck or ready for review?" />
      {minNote > 0 && note.trim().length > 0 && note.trim().length < minNote && <div className="fine">Write a little more ({minNote}+ letters) so this report counts.</div>}
      <button className="btn save" disabled={busy || !note.trim() || !changed} onClick={save}>{busy ? 'Saving...' : existing ? 'Update report' : 'Submit report'}</button>
      {history.map(r => <div className="fine" key={r.id}>{L.fmtDay(r.day)} · {WORK_STATUS[r.status]}: {r.note}</div>)}
    </div>
  );
}
