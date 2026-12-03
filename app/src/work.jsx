// Daily work: two check-ins for designers, the Team Lead's daily team report, the management Reports page,
// and the "today" block of each role's Arena home. Everything is saved and checked in the database (upgrade1.sql).
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon, Field } from './ui.jsx';
import { isActive } from './team.jsx';
import { RemindersBox } from './crm.jsx';

const SLOT = { am: ['Pre-lunch check-in', 'What you did / plan this morning, and anything blocking you.'], pm: ['End-of-day check-in', 'What you finished, what is in progress, and tomorrow\'s next step.'] };
const PROGRESS = [['started', 'Started'], ['in_progress', 'In progress'], ['review', 'Sent for review'], ['done', 'Done'], ['blocked', 'Blocked'], ['waiting', 'Waiting for client']];
const hm = t => { if (!t) return ''; const [h, m] = String(t).split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`; };
const timeOf = iso => iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
const past = (now, due) => String(now || '') > String(due || '99');

// status of one slot for display: pending / overdue / submitted / late / draft / excused / off-day
export function slotState(row, due, info) {
  if (info && info.off) return { k: 'excused', label: 'Day off', cls: 'old' };
  if (info && info.workday === false) return { k: 'na', label: 'Not a working day', cls: 'old' };
  if (row && row.status === 'submitted') return row.late ? { k: 'late', label: `Submitted late · ${timeOf(row.submitted_at)}`, cls: 'due' } : { k: 'ok', label: `Submitted · ${timeOf(row.submitted_at)}`, cls: 'okc' };
  if (info && past(info.now, due)) return { k: 'overdue', label: row ? 'Draft saved · overdue' : 'Overdue', cls: 'late' };
  return { k: 'pending', label: row ? `Draft saved · due ${hm(due)}` : `Due ${hm(due)}`, cls: '' };
}

// ------------------------------------------------------------------ designer: two check-in cards
export function CheckinCards({ profile, projects, act, openKey, onOpened }) {
  const [info, setInfo] = useState(null), [open, setOpen] = useState(null), [err, setErr] = useState('');
  const load = useCallback(() => api.myCheckins().then(x => { setInfo(x); setErr(''); }).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (openKey && info) { setOpen(openKey); onOpened && onOpened(); } }, [openKey, info]);   // eslint-disable-line
  if (err) return <div className="warnbox">{err} <button className="lnk" onClick={load}>Try again</button></div>;
  if (!info) return <div className="ar-skel" style={{ height: 120 }} aria-label="Loading" />;
  const today = (info.items || []).filter(x => x.day === info.today), row = s => today.find(x => x.slot === s);
  const mine = projects.filter(p => isActive(p) && p.designer_id === profile.id);
  return (<>
    <div className="wk-cards">
      {['am', 'pm'].map(s => {
        const r = row(s), due = s === 'am' ? info.settings.am_due : info.settings.pm_due, st = slotState(r, due, info);
        return (
          <div key={s} className={'wk-card ' + st.k}>
            <div className="wk-top"><span className="wk-ic"><Icon n={s === 'am' ? 'clock' : 'check'} size={18} /></span><div><b>{SLOT[s][0]}</b><small>{SLOT[s][1]}</small></div></div>
            <div className={'wk-state ' + st.cls}>{st.label}</div>
            {!['excused', 'na'].includes(st.k) && <button className={'btn ' + (r && r.status === 'submitted' ? 'ghost' : 'upd')} onClick={() => setOpen(s)}>{r && r.status === 'submitted' ? 'View / edit' : r ? 'Continue' : 'Start check-in'}</button>}
          </div>);
      })}
    </div>
    {open && <CheckinForm slot={open} row={row(open)} projects={mine} act={act} onClose={() => setOpen(null)} onSaved={() => { load(); }} />}
  </>);
}

function CheckinForm({ slot, row, projects, act, onClose, onSaved }) {
  const init = () => projects.map(p => { const e = row && (row.entries || []).find(x => x.project_id === p.id); return { project_id: p.id, client: p.client, stage: p.st.stageName, progress: e ? e.progress : 'in_progress', note: e ? e.note : '', next: e ? e.next : '', blocker: e ? e.blocker : '', include: row ? !!e : true }; });
  const [rows, setRows] = useState(init), [note, setNote] = useState(row ? row.note : ''), [noWork, setNoWork] = useState(row ? row.no_work : projects.length === 0), [busy, setBusy] = useState(false);
  const set = (i, k, v) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const entries = noWork ? [] : rows.filter(r => r.include).map(({ project_id, progress, note, next, blocker }) => ({ project_id, progress, note, next, blocker }));
  const ready = noWork ? note.trim().length >= 3 : (entries.length > 0 && entries.every(e => e.note.trim().length >= 3)) || note.trim().length >= 10;
  const save = async submit => { setBusy(true); const ok = await act(() => api.saveCheckin(slot, entries, note, noWork, submit), submit ? `${SLOT[slot][0]} submitted` : 'Draft saved'); setBusy(false); if (ok) { onSaved(); if (submit) onClose(); } };
  return (
    <div className="wk-overlay" role="dialog" aria-modal="true" aria-label={SLOT[slot][0]}>
      <div className="wk-panel">
        <div className="wk-panelhead"><button className="backbtn" onClick={onClose}><Icon n="back" size={16} /> Back</button><h3>{SLOT[slot][0]}</h3></div>
        <p className="fine" style={{ marginTop: 0 }}>{SLOT[slot][1]} This is your daily check-in; it does not change the project itself. Update a project from My day when its status really changes.</p>
        {!noWork && rows.map((r, i) => (
          <div key={r.project_id} className={'wk-row' + (r.include ? '' : ' off')}>
            <label className="chk" style={{ marginTop: 0 }}><input type="checkbox" checked={r.include} onChange={e => set(i, 'include', e.target.checked)} /> <b>{r.client}</b><span className="dim">&nbsp;· {r.stage}</span></label>
            {r.include && <>
              <div className="chips">{PROGRESS.map(([k, l]) => <button key={k} type="button" className={'chip2' + (r.progress === k ? ' on' : '')} onClick={() => set(i, 'progress', k)}>{l}</button>)}</div>
              <textarea rows={2} value={r.note} onChange={e => set(i, 'note', e.target.value)} placeholder="What did you do / what is happening?" aria-label={`Progress note for ${r.client}`} />
              <div className="ar-row2"><input type="text" value={r.next} onChange={e => set(i, 'next', e.target.value)} placeholder="Next step" aria-label="Next step" /><input type="text" value={r.blocker} onChange={e => set(i, 'blocker', e.target.value)} placeholder="Blocker (if any)" aria-label="Blocker" /></div>
            </>}
          </div>))}
        {!projects.length && <div className="note">No project is assigned to you right now.</div>}
        <label className="chk"><input type="checkbox" checked={noWork} onChange={e => setNoWork(e.target.checked)} /> No assigned work / I am blocked today</label>
        <Field label={noWork ? 'What are you doing, or what is blocking you?' : 'Anything else (optional)'}><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} /></Field>
        {row && row.status === 'submitted' && <div className="fine">Submitted at {timeOf(row.submitted_at)}{row.late ? ' (late)' : ''}. Edits are recorded.</div>}
        <div className="ar-row2"><button className="btn ghost" disabled={busy} onClick={() => save(false)}>Save draft</button><button className="btn save" style={{ marginTop: 0 }} disabled={busy || !ready} onClick={() => save(true)}>{row && row.status === 'submitted' ? 'Update' : 'Submit'}</button></div>
        {!ready && <div className="fine">Write at least a few words for each ticked project, or tick "No assigned work" and say why.</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Team Lead: daily team report (private: lead, Creative Head, Founder)
const TR_FIELDS = [['achievements', 'Team achievements today'], ['deliverables', 'Completed / ongoing deliverables'], ['issues', 'Assignment or workload issues'], ['delays', 'Delays'], ['blockers', 'Blockers'], ['support', 'Support needed'], ['tomorrow', 'Tomorrow\'s priorities']];
export function TeamReportCard({ act, openKey, onOpened }) {
  const [data, setData] = useState(null), [open, setOpen] = useState(false), [err, setErr] = useState(''), [info, setInfo] = useState(null);
  const load = useCallback(() => Promise.all([api.teamReports(), api.myCheckins()]).then(([t, m]) => { setData(t); setInfo(m); setErr(''); }).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (openKey && data) { setOpen(true); onOpened && onOpened(); } }, [openKey, data]);   // eslint-disable-line
  if (err) return <div className="warnbox">{err}</div>;
  if (!data || !info) return <div className="ar-skel" style={{ height: 110 }} aria-label="Loading" />;
  const mine = (data.items || []).find(x => x.day === data.today), st = slotState(mine && mine.status === 'submitted' ? mine : (mine ? { ...mine, status: 'draft' } : null), info.settings.lead_due, info);
  const c = data.counts_now || {};
  return (<>
    <div className={'wk-card wide ' + st.k}>
      <div className="wk-top"><span className="wk-ic"><Icon n="users" size={18} /></span><div><b>Team daily report</b><small>Private: only you, the Creative Head and the Founder see it.</small></div></div>
      <div className="wk-counts"><span><b>{c.active ?? '–'}</b> active</span><span><b>{c.unassigned ?? '–'}</b> unassigned</span><span><b>{c.in_review ?? '–'}</b> with client</span><span><b>{c.reports_today ?? '–'}</b> updates today</span><span><b>{c.delivered_today ?? '–'}</b> delivered today</span></div>
      <div className={'wk-state ' + st.cls}>{st.label}</div>
      {!['excused', 'na'].includes(st.k) && <button className={'btn ' + (mine && mine.status === 'submitted' ? 'ghost' : 'upd')} onClick={() => setOpen(true)}>{mine && mine.status === 'submitted' ? 'View / edit' : mine ? 'Continue' : 'Write team report'}</button>}
    </div>
    {open && <TeamReportForm row={mine} act={act} onClose={() => setOpen(false)} onSaved={load} />}
  </>);
}
function TeamReportForm({ row, act, onClose, onSaved }) {
  const [v, setV] = useState(() => Object.fromEntries(TR_FIELDS.map(([k]) => [k, row ? row[k] || '' : '']))), [busy, setBusy] = useState(false);
  const ready = (v.achievements + v.deliverables).trim().length >= 5;
  const save = async submit => { setBusy(true); const ok = await act(() => api.saveTeamReport(v, submit), submit ? 'Team report submitted' : 'Draft saved'); setBusy(false); if (ok) { onSaved(); if (submit) onClose(); } };
  return (
    <div className="wk-overlay" role="dialog" aria-modal="true" aria-label="Team daily report">
      <div className="wk-panel">
        <div className="wk-panelhead"><button className="backbtn" onClick={onClose}><Icon n="back" size={16} /> Back</button><h3>Team daily report</h3></div>
        <p className="fine" style={{ marginTop: 0 }}>Counts (active, unassigned, delivered…) are added from the CRM automatically. The Client Manager cannot see this report.</p>
        {TR_FIELDS.map(([k, l]) => <Field key={k} label={l}><textarea rows={2} value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></Field>)}
        <div className="ar-row2"><button className="btn ghost" disabled={busy} onClick={() => save(false)}>Save draft</button><button className="btn save" style={{ marginTop: 0 }} disabled={busy || !ready} onClick={() => save(true)}>{row && row.status === 'submitted' ? 'Update' : 'Submit'}</button></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Reports page: Founder, Creative Head, Team Leads
export function ReportsView({ role, projects, today }) {
  const [day, setDay] = useState(today), [ck, setCk] = useState(null), [tr, setTr] = useState(null), [openP, setOpenP] = useState(null), [openR, setOpenR] = useState(null), [err, setErr] = useState('');
  useEffect(() => { setCk(null); api.checkinsFor(day).then(setCk).catch(e => setErr(e.message)); }, [day]);
  useEffect(() => { api.teamReports(L.addDaysYmd(today, -14), today).then(setTr).catch(e => setErr(e.message)); }, [today]);
  const pname = useMemo(() => new Map(projects.map(p => [p.id, p.client])), [projects]);
  const S = (r, due) => slotState(r, due, { now: day === today ? new Date(Date.now() + 19800000).toISOString().slice(11, 19) : (day < today ? '99' : '00'), workday: true });
  const eligible = ck ? ck.people.filter(p => p.workday && !p.off) : [];
  const done = slot => eligible.filter(p => p[slot] && p[slot].status === 'submitted').length;
  return (
    <div className="dash">
      {err && <div className="warnbox">{err}</div>}
      <div className="wk-daybar">
        <button className="round" aria-label="Previous day" onClick={() => setDay(L.addDaysYmd(day, -1))}><Icon n="back" /></button>
        <input type="date" value={day} max={today} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Day" />
        <button className="round" aria-label="Next day" disabled={day >= today} onClick={() => setDay(L.addDaysYmd(day, 1))}><Icon n="fwd" /></button>
        {ck && <span className="fine" style={{ margin: 0 }}>Pre-lunch {done('am')}/{eligible.length} · End of day {done('pm')}/{eligible.length}</span>}
      </div>
      <h2>Designer check-ins · {L.fmtDay(day)}</h2>
      <div className="box">
        {!ck && <div className="ar-skel" style={{ height: 120 }} />}
        {ck && !ck.people.length && <div className="fine">Nobody to show.</div>}
        {ck && ck.people.map(p => {
          const off = p.off || !p.workday;
          return (
            <div key={p.person} className="wk-person">
              <button className="wk-prow" onClick={() => setOpenP(openP === p.person ? null : p.person)} aria-expanded={openP === p.person}>
                <span className="wk-pn"><b>{p.name}</b><small>{p.team || '—'}</small></span>
                {off ? <span className="pill old">{p.off ? 'Day off' : 'Not a working day'}</span> : ['am', 'pm'].map(s => { const st = S(p[s], s === 'am' ? ck.settings.am_due : ck.settings.pm_due); return <span key={s} className={'pill wk-pill ' + st.k}>{s === 'am' ? 'Pre-lunch' : 'Evening'}: {st.k === 'ok' ? '✓' : st.k === 'late' ? 'late' : st.k === 'overdue' ? 'missing' : st.k === 'pending' ? 'pending' : st.label}</span>; })}
              </button>
              {openP === p.person && ['am', 'pm'].map(s => p[s] && (
                <div key={s} className="wk-detail"><div className="lbl">{SLOT[s][0]}{p[s].status !== 'submitted' ? ' (draft)' : ''}</div>
                  {p[s].no_work && <div className="note">No assigned work / blocked: {p[s].note}</div>}
                  {(p[s].entries || []).map((e, i) => <div className="att" key={i}><div><b>{pname.get(e.project_id) || 'Project'} <span className="pill">{(PROGRESS.find(x => x[0] === e.progress) || [, e.progress])[1]}</span></b><small className="dim">{e.note}{e.next ? ` · Next: ${e.next}` : ''}{e.blocker ? ` · Blocker: ${e.blocker}` : ''}</small></div></div>)}
                  {!p[s].no_work && p[s].note && <div className="fine">{p[s].note}</div>}
                </div>))}
            </div>);
        })}
      </div>
      <h2>Team Lead reports (last 14 days)</h2>
      <div className="box">
        {!tr && <div className="ar-skel" style={{ height: 80 }} />}
        {tr && !tr.items.length && <div className="fine">No team reports yet.</div>}
        {tr && tr.items.map(r => (
          <div key={r.id} className="wk-person">
            <button className="wk-prow" onClick={() => setOpenR(openR === r.id ? null : r.id)} aria-expanded={openR === r.id}>
              <span className="wk-pn"><b>{r.lead_name} · {r.team}</b><small>{L.fmtDay(r.day)}{r.status !== 'submitted' ? ' · draft' : r.late ? ' · late' : ''}{r.achievements ? ' · ' + r.achievements.slice(0, 90) + (r.achievements.length > 90 ? '…' : '') : ''}</small></span>
              <span className="pill">{(r.counts || {}).active ?? 0} active · {(r.counts || {}).delivered_today ?? 0} delivered</span>
            </button>
            {openR === r.id && <div className="wk-detail">{TR_FIELDS.filter(([k]) => r[k]).map(([k, l]) => <div key={k}><div className="lbl">{l}</div><div className="note">{r[k]}</div></div>)}</div>}
          </div>))}
      </div>
      {role === 'lead' && <div className="fine">You see your own team's designers, the shared R&D team, and your own team reports.</div>}
    </div>
  );
}

// ------------------------------------------------------------------ "today" block for roles without check-ins
export function RoleToday({ role, projects, data, setTab, setSheet, act }) {
  const [tc, setTc] = useState(null);
  useEffect(() => { if (['owner', 'crm', 'head'].includes(role)) api.toCollect().then(setTc).catch(() => setTc(null)); }, [role]);
  const collectTile = tc ? <button key="tc" className={'tile wk-tile' + (tc.total > 0 ? ' urgent' : '')} onClick={() => setTab('monthly')}><div className="ic"><Icon n="rupee" /></div><b>{L.inr(tc.total)}</b><span>Still to collect · {tc.count} client(s)</span></button> : null;
  const active = projects.filter(isActive);
  const tile = (label, n, tab, ic, urgent) => <button key={label} className={'tile wk-tile' + (urgent && n ? ' urgent' : '')} onClick={() => setTab(tab)}><div className="ic"><Icon n={ic} /></div><b>{n}</b><span>{label}</span></button>;
  if (role === 'crm' || role === 'owner') {
    const disc = active.filter(p => !p.meeting_at).length, wait = active.filter(p => p.st.owner === 'Client' && p.stage !== 'payment').length;
    const pay = projects.filter(p => p.stage === 'payment').length, late = active.filter(p => p.st.state === 'late').length, silent = active.filter(p => p.st.state === 'silent').length;
    return <><div className="tiles wk-tiles">{tile('Discovery calls pending', disc, 'discovery', 'phone', true)}{tile('Client silent — follow up', silent, 'projects', 'chat', true)}{tile('Waiting for client', wait, 'projects', 'clock')}{tile('Payment follow-up', pay, 'projects', 'rupee')}{tile('Late projects', late, 'projects', 'alert', true)}{collectTile}</div>
      {role === 'crm' && <><h2>Follow-ups</h2><RemindersBox projects={projects} data={data} act={act} setSheet={setSheet} today={L.todayIST()} /></>}</>;
  }
  if (role === 'head') {
    const need = active.filter(p => !p.designer_id && p.meeting_at).length, late = active.filter(p => p.st.state === 'late').length, wait = active.filter(p => !p.meeting_at).length;
    return <div className="tiles wk-tiles">{tile('Need a designer', need, 'assign', 'users', true)}{tile('Late projects', late, 'projects', 'alert', true)}{tile('Waiting for discovery', wait, 'assign', 'phone')}{tile('Check-ins & team reports', '›', 'reports', 'note')}{collectTile}</div>;
  }
  if (role === 'sales') {
    const leads = data.leads || [], today = L.todayIST();
    return <div className="tiles wk-tiles">{tile('Leads to call', leads.filter(l => l.status === 'new').length, 'leads', 'phone', true)}{tile('Follow-ups due', leads.filter(l => l.next_follow_up && l.next_follow_up <= today && !['won', 'lost'].includes(l.status)).length, 'leads', 'clock', true)}{tile('Quotes waiting for reply', leads.filter(l => l.status === 'quote_sent').length, 'leads', 'doc')}</div>;
  }
  return null;
}
