// "Please confirm" checks from the old-sheet import, the Founder's import overview, and the old work-report / brief-form history.
import React, { useState, useEffect, useCallback } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Field } from './ui.jsx';

const ROLE_NAME = { crm: 'Client Manager', hr: 'HR', head: 'Creative Head', owner: 'Founder' };
const monthName = m => m ? new Date(String(m).slice(0, 7) + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

function CheckCard({ c, role, act, setSheet, onDone }) {
  const [pick, setPick] = useState(c.recommended || ''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const hasCrm = c.facts.some(f => f.crm);
  const save = async () => { setBusy(true); const ok = await act(() => api.dataCheckAnswer(c.id, pick, note.trim()), 'Saved. Thank you.'); setBusy(false); if (ok) onDone(); };
  return (
    <div className="box chk" data-check={c.id}>
      <div className="chk-top"><b>{c.title}</b>{c.project_id && <button className="lnk" onClick={() => setSheet({ kind: 'project', id: c.project_id })}>{c.code} ›</button>}</div>
      {role === 'owner' && <small className="chk-for">For the {ROLE_NAME[c.role]}</small>}
      <div className="fine">{c.detail}</div>
      {c.facts.length > 0 && <table className="chk-facts"><thead><tr><th></th><th>Old sheet</th>{hasCrm && <th>CRM now</th>}</tr></thead>
        <tbody>{c.facts.map((f, i) => <tr key={i}><td>{f.label}</td><td>{f.sheet}</td>{hasCrm && <td>{f.crm}</td>}</tr>)}</tbody></table>}
      <div className="chk-choices" role="radiogroup">
        {c.choices.map(x => <label key={x.key} className={'chk-choice' + (pick === x.key ? ' on' : '')}>
          <input type="radio" name={'chk' + c.id} checked={pick === x.key} onChange={() => setPick(x.key)} />
          <span>{x.label}{x.key === c.recommended && <em className="chk-sug">Suggested</em>}{x.hint && <small>{x.hint}</small>}</span></label>)}
      </div>
      <Field label="Note (optional)"><input type="text" value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="Anything the Founder should know" /></Field>
      <button className="btn save" disabled={!pick || busy} onClick={save}>{busy ? 'Saving...' : 'Confirm'}</button>
    </div>
  );
}

// on each role's Arena page (Founder, Client Manager, Creative Head, HR)
export function DataChecks({ role, act, setSheet }) {
  const [d, setD] = useState(null), [all, setAll] = useState(false);
  const load = useCallback(() => api.dataChecks().then(setD).catch(() => setD(null)), []);
  useEffect(() => { load(); }, [load]);
  if (!d || !d.total) return null;
  const open = d.open, left = open.length, pct = Math.round(100 * d.done / d.total);
  const shown = all ? open : open.slice(0, role === 'owner' ? 4 : 6);
  return (<>
    <h2>Please confirm — from the old sheets</h2>
    <div className="box chk-sum">
      <div className="chk-bar"><i style={{ width: pct + '%' }} /></div>
      <div className="fine">{left ? <><b>{left} left</b> of {d.total}. The old Google Sheets and the CRM did not agree on these. Pick the right answer. Nothing changes until you confirm.</> : <b>All {d.total} confirmed. Thank you!</b>}</div>
    </div>
    {shown.map(c => <CheckCard key={c.id} c={c} role={role} act={act} setSheet={setSheet} onDone={load} />)}
    {open.length > shown.length && <button className="btn ghost" style={{ width: '100%' }} onClick={() => setAll(true)}>Show all {open.length}</button>}
  </>);
}

// Founder: what the import did + who confirmed what
export function ImportOverview() {
  const [o, setO] = useState(null);
  useEffect(() => { api.dataChecksOverview().then(setO).catch(() => setO(null)); }, []);
  if (!o || !o.runs.length) return null;
  const s = o.runs[0].summary || {}, newP = s.projects_new || [], pays = s.payments_added || [];
  const k = (big, label, small) => <div className="mo-kpi"><b>{big}</b><span>{label}</span>{small && <small>{small}</small>}</div>;
  return (<>
    <h2>Old sheets brought into the CRM</h2>
    <div className="mo-kpis">
      {k(newP.length, 'New projects added', newP.map(p => p.client).join(', '))}
      {k(L.inr(pays.reduce((t, p) => t + p.amount, 0)), `${pays.length} payments added`, 'Proved by the office account')}
      {s.cash && k(L.inr(s.cash.balance), 'Office account balance', `${s.cash.lines} cash book lines · ${L.fmtDay(s.cash.from)} – ${L.fmtDay(s.cash.to)}`)}
      {s.attendance && k(s.attendance.days_in_app, 'Attendance days', `${s.attendance.people_in_app} people · ${s.attendance.days_history_only} more days kept as history`)}
      {s.work && k(s.work.rows, 'Work report lines', `${s.work.linked_to_projects} linked to projects`)}
      {s.forms && k((s.forms.linked || 0) + (s.forms.not_linked || 0), 'Client brief forms', `${s.forms.linked || 0} linked to projects`)}
    </div>
    <div className="box">
      {Object.entries(o.by_role).map(([r, x]) => <div className="inforow" key={r}><span>{ROLE_NAME[r]}</span><span><b>{x.done}</b> of {x.open + x.done} confirmed</span></div>)}
      {o.answered.length > 0 && <><div className="lbl">Answers so far</div>
        {o.answered.slice(0, 12).map(a => <div className="att" key={a.id}><div><b>{a.title}</b><small className="dim">{a.answer_label} · {a.answered_by}{a.answer_note ? ' · “' + a.answer_note + '”' : ''}</small></div></div>)}</>}
    </div>
  </>);
}

// project page: old work reports and the client's brief form
export function SheetHistory({ projectId }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { let on = true; api.sheetHistory(null, projectId).then(r => on && setRows(r)).catch(() => on && setRows([])); return () => { on = false; }; }, [projectId]);
  if (!rows || !rows.length) return null;
  const work = rows.filter(r => r.kind === 'work'), forms = rows.filter(r => r.kind === 'brief_form');
  return (<>
    <div className="lbl">From the old sheets</div>
    {forms.map((f, i) => <details className="box chk-hist" key={'f' + i}><summary>Client brief form · {f.data.form}{f.day ? ' · ' + L.fmtDay(f.day) : ''}</summary>
      {f.data.answers.map(([q, a], j) => <div className="chk-qa" key={j}><small>{q}</small><div>{a}</div></div>)}</details>)}
    {work.length > 0 && <details className="box chk-hist"><summary>Old work reports ({work.length})</summary>
      {work.map((w, i) => <div className="att" key={i}><div><b>{w.data.task}</b><small className="dim">{w.name} · {w.day ? L.fmtDay(w.day) : monthName(w.month)}{w.data.status ? ' · ' + w.data.status : ''}{w.data.notes ? ' · ' + w.data.notes : ''}</small></div></div>)}</details>}
  </>);
}

// Team page (Founder): one person's old work reports, by month
export function PersonHistory({ data }) {
  const people = data.profiles.filter(p => p.active && !['owner', 'sales'].includes(p.role));
  const [who, setWho] = useState(''), [rows, setRows] = useState(null);
  useEffect(() => { if (!who) return; setRows(null); api.sheetHistory(who, null).then(setRows).catch(() => setRows([])); }, [who]);
  const byMonth = {}; for (const r of rows || []) (byMonth[r.month] = byMonth[r.month] || []).push(r);
  return (<>
    <h2>Old work reports</h2>
    <div className="box">
      <Field label="Person"><select value={who} onChange={e => setWho(e.target.value)}><option value="">Pick a person</option>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      {who && !rows && <div className="fine">Loading...</div>}
      {rows && !rows.length && <div className="fine">No old work reports for this person.</div>}
      {Object.entries(byMonth).map(([m, list]) => <details className="chk-hist" key={m}><summary>{monthName(m)} · {list.length} tasks · {list.filter(x => x.code).length} linked to projects</summary>
        {list.map((w, i) => <div className="att" key={i}><div><b>{w.data.task}</b><small className="dim">{w.day ? L.fmtDay(w.day) : 'no date'}{w.data.status ? ' · ' + w.data.status : ''}{w.code ? ' · ' + w.code + ' ' + w.client : ''}{w.data.notes ? ' · ' + w.data.notes : ''}</small></div></div>)}</details>)}
    </div>
  </>);
}
