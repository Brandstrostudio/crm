// Client Manager: the client checklist on each project, and the reminders list on the Arena home.
// A tick is only a record of what Akhil did; WhatsApp opens a ready message that he checks and sends himself.
import React, { useMemo, useState } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon } from './ui.jsx';

const ago = d => { if (!d) return ''; const n = L.ymdToDays(L.todayIST()) - L.ymdToDays(String(d).slice(0, 10)); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
const STATE_TXT = { done: 'Done', due: 'Due today', overdue: 'Overdue', upcoming: 'Coming up', later: 'Not yet' };

function waFor(p, step, stages) {
  const t = step.template && L.TEMPLATES.find(x => x[0] === step.template);
  const phone = L.normalizePhone(p.phone);
  if (!t || !phone) return '';
  return L.waLink(phone, L.fillTemplate(t[2], { client: p.client, brand: p.brand, service: p.service, paid: p.paid, balance: p.balance, start_date: p.start_date, stages }));
}

// on a project (Owner / Client Manager)
export function ChecklistBox({ p, rows, act, stages, today }) {
  const steps = useMemo(() => L.checklistFor(p, rows, today), [p, rows, today]);
  const [busy, setBusy] = useState('');
  const tick = async (s, done) => { setBusy(s.key); await act(() => api.checklistMark(p.id, s.key, done), done ? `${s.label} ✓` : 'Un-ticked'); setBusy(''); };
  const open = steps.filter(s => !s.done && s.state !== 'later').length;
  return (
    <div className="cl-box">
      <div className="lbl">Client checklist {open > 0 && <span className="ar-count">{open}</span>}</div>
      {steps.map(s => {
        const wa = !s.done && s.state !== 'later' ? waFor(p, s, stages) : '';
        return (
          <div key={s.key} className={'cl-row ' + s.state}>
            {s.kind === 'tick'
              ? <button className={'cl-tick' + (s.done ? ' on' : '')} disabled={busy === s.key} aria-pressed={s.done} aria-label={(s.done ? 'Un-tick ' : 'Tick ') + s.label} onClick={() => tick(s, !s.done)}>{s.done && <Icon n="check" size={14} />}</button>
              : <span className={'cl-tick auto' + (s.done ? ' on' : '')} title="Worked out from the project" aria-hidden="true">{s.done && <Icon n="check" size={14} />}</span>}
            <div className="cl-t"><b>{s.label}</b><small>{s.done ? (s.doneAt ? `Done ${ago(s.doneAt)}` : s.kind === 'auto' ? 'Done (from the project)' : 'Done') : s.state === 'later' ? (s.hint || 'Not needed yet') : `${STATE_TXT[s.state]}${s.late ? ` · ${s.late} day${s.late > 1 ? 's' : ''} late` : ''}${s.hint ? ' · ' + s.hint : ''}`}</small></div>
            {wa && <a className="btn wa small" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}
          </div>);
      })}
      <div className="fine">Ticks are your record. WhatsApp opens a ready message; nothing is sent until you send it.</div>
    </div>
  );
}

// on the Client Manager's Arena home
export function RemindersBox({ projects, data, act, setSheet, today }) {
  const list = useMemo(() => L.crmReminders(projects, data.checklist || [], today), [projects, data.checklist, today]);
  const [all, setAll] = useState(false);
  if (!list.length) return <div className="box fine" style={{ marginTop: 0 }}>No client reminders right now. 👍</div>;
  const shown = all ? list : list.slice(0, 8);
  return (
    <div className="box cl-rem">
      <div className="cl-remhead"><b>Client reminders</b><span className="ar-count">{list.length}</span></div>
      {shown.map(({ project: p, step: s }) => {
        const wa = waFor(p, s, data.stages);
        return (
          <div key={p.id + s.key} className={'cl-row ' + s.state}>
            {s.kind === 'tick'
              ? <button className="cl-tick" aria-label={`Tick ${s.label} for ${p.client}`} onClick={() => act(() => api.checklistMark(p.id, s.key, true), `${s.label} ✓`)} />
              : <span className="cl-tick auto" aria-hidden="true" />}
            <button className="cl-t tap" onClick={() => setSheet({ kind: 'project', id: p.id })}><b>{s.label}</b><small>{p.client} · {s.late ? `${s.late} day${s.late > 1 ? 's' : ''} overdue` : 'due today'}</small></button>
            {wa && <a className="btn wa small" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}
          </div>);
      })}
      {list.length > 8 && <button className="lnk" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </div>
  );
}
