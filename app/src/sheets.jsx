import React, { useState, useEffect, useMemo } from 'react';
import * as api from './api.js';
import { DiscDoneForm } from './discovery.jsx';
import * as L from './logic.js';
import { Field } from './ui.jsx';
import { AssignForm, WORK_STATUS, isActive } from './team.jsx';
import { ChecklistBox } from './crm.jsx';
import { SheetHistory } from './checks.jsx';
import { ProjectOpsBox, ProjectFlags, DeadlineForm, UrgentForm, DeleteForm, RndForm } from './ops.jsx';

const fmtAt = iso => { const d = new Date(new Date(iso).getTime() + 19800000); return `${L.fmtDay(L.daysToYmd(Math.floor(d.getTime() / L.DAY_MS)))}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const num = v => { const n = Number(String(v).replace(/[, ]/g, '')); return Number.isFinite(n) ? n : NaN; };
const TYPE_LABEL = { CREATE: 'Added', STAGE: 'Stage', PAYMENT: 'Payment', FEEDBACK: 'Feedback', NOTE: 'Note', MESSAGE: 'Message', EDIT: 'Edited', ASSIGN: 'Assigned', BRIEF: 'Client brief', MEETING: 'Meeting' };

// ------------------------------------------------------------------ project detail
export function ProjectSheet({ id, projects, data, role, money, act, today, onClose, profile, openDiscovery }) {
  const p = projects.find(x => x.id === id), p0 = p;
  const [mode, setMode] = useState('view');
  const [detail, setDetail] = useState(null);
  const names = useMemo(() => new Map(data.profiles.map(x => [x.id, x.name])), [data]);
  const canEdit = role === 'owner' || role === 'crm';
  const canAssign = role === 'owner' || role === 'head' || (role === 'lead' && p0 && p0.lead_id === (profile && profile.id));
  const reloadDetail = () => api.loadProjectDetail(id, money).then(setDetail).catch(() => {});
  useEffect(() => { reloadDetail(); }, [id]);   // eslint-disable-line
  const run = async (fn, msg, then) => { const ok = await act(fn, msg); if (ok) { await reloadDetail(); setMode('view'); if (then) then(); } };
  if (!p) return <div className="empty">Project not found.</div>;
  const s = p.st, reports = data.reports.filter(r => r.project_id === id);

  if (mode !== 'view') return <div><button className="back" onClick={() => setMode('view')}>&larr; Back</button>
    {mode === 'stage' && <StageForm p={p} data={data} role={role} run={run} />}
    {mode === 'payment' && <PaymentForm p={p} run={run} />}
    {mode === 'feedback' && <FeedbackForm p={p} run={run} />}
    {mode === 'note' && <NoteForm p={p} run={run} />}
    {mode === 'message' && <MessageForm p={p} data={data} run={run} />}
    {mode === 'edit' && <EditForm p={p} data={data} run={run} />}
    {mode === 'assign' && <div><h3>{p.designer_id ? 'Change designer' : 'Assign designer'}</h3><div className="sub">{p.client}</div><AssignForm p={p} data={data} projects={projects} role={role} act={act} onDone={() => { reloadDetail(); setMode('view'); }} /></div>}
    {mode === 'brief' && <BriefForm p={p} run={run} />}
    {mode === 'meeting' && <MeetingForm p={p} run={run} />}
    {mode === 'deadline' && <DeadlineForm p={p} run={run} />}
    {mode === 'urgent' && <UrgentForm p={p} run={run} />}
    {mode === 'delete' && <DeleteForm p={p} run={run} />}
    {mode === 'rnd' && <RndForm p={p} data={data} run={run} />}
  </div>;

  const phone = L.normalizePhone(p.phone);
  return (
    <div>
      <h3>{p.client}</h3>
      <div className="sub">{p.brand ? p.brand + ' · ' : ''}{p.service} · {p.code}</div>
      <div className={'status ' + s.state}>{s.stageName}: {s.label}</div>
      {(p.urgent || p.due_date || (p.risk && ['High', 'Critical'].includes(p.risk.band))) && <div className="pills"><ProjectFlags p={p} today={today} /></div>}
      <div className="seg">{data.stages.filter(x => x.owner !== 'Off' && x.key !== 'closed').map(x => <i key={x.key} className={x.key === p.stage ? 'c ' + s.state : (x.pos < data.stages.find(y => y.key === p.stage).pos ? 'd' : '')} />)}</div>

      {money && <div className="moneyrow"><div><b>{L.inr(p.total)}</b><span>Total</span></div><div><b>{L.inr(p.paid)}</b><span>Paid</span></div><div className={p.balance > 0 ? 'due' : ''}><b>{L.inr(p.balance)}</b><span>Balance</span></div></div>}
      {p.service && p.category === 'logo' && <div className="sum"><div><b>{p.rev.concepts} / {L.LOGO_LIMITS.concept}</b><span>Concepts</span></div><div><b>{p.rev.corrections} / {L.LOGO_LIMITS.correction}</b><span>Corrections</span></div><div><b>Day {s.day}</b><span>of {s.finalDue}</span></div></div>}
      {p.rev.over && <div className="warnbox">Over the included revision limit. Agree extra work with the client before doing more.</div>}

      <ProjectOpsBox p={p} data={data} role={role} profile={profile} setMode={setMode} act={act} />
      <div className="lbl">Details</div>
      <div className="inforow"><span>Started (Day 1)</span><span>{L.fmtDay(p.start_date)}</span></div>
      <div className="inforow"><span>Designer</span><span>{p.designerName || 'Not set'}</span></div>
      <div className="inforow"><span>Team lead</span><span>{p.leadName || 'Not set'}</span></div>
      {canEdit && p.phone && <div className="inforow"><span>Phone</span><span>{L.fmtPhone(p.phone) || p.phone}</span></div>}
      {p.drive_link && <div className="inforow"><span>Final files</span><a className="ig" href={p.drive_link} target="_blank" rel="noreferrer">Open Drive folder</a></div>}
      {p.notes && <div className="note">{p.notes}</div>}
      <SheetHistory projectId={p.id} />
      {isActive(p) && !p.meeting_at && <div className="warnbox">Discovery call pending. After the call, the Client Manager taps "Discovery call done" (or confirms the brief) and the project goes to the creative team.</div>}
      {(() => { const dr = (data.discovery || []).find(x => x.project_id === id); return <>
        {canEdit && <button className="btn upd" style={{ width: '100%', margin: '8px 0 4px' }} onClick={() => { onClose(); openDiscovery(id); }}>{!dr ? 'Start discovery call' : dr.status === 'confirmed' ? 'Open confirmed brief' : 'Open discovery call'}</button>}
        {canEdit && dr && <div className="fine">Discovery: {({ draft: 'call in progress', ended: 'brief ready to send', sent: 'sent, waiting for the client', confirmed: 'confirmed by the client' })[dr.status]}</div>}
        {!canEdit && dr && dr.status === 'confirmed' && <button className="btn save" style={{ width: '100%', margin: '8px 0 4px' }} onClick={() => { onClose(); openDiscovery(id); }}>View client brief (PDF)</button>}
      </>; })()}
      {canEdit && !p.meeting_at && <button className="btn save" style={{ width: '100%', margin: '8px 0 4px' }} onClick={() => setMode('meeting')}>Discovery call done (outside the portal)</button>}

      {canEdit ? (
        <div className="sheetbtns">
          <button className="btn upd" onClick={() => setMode('stage')}>Move stage</button>
          <button className="btn wa" onClick={() => setMode('message')}>Message client</button>
          <button className="btn ghost" onClick={() => setMode('payment')}>Add payment</button>
          <button className="btn ghost" onClick={() => setMode('feedback')}>Client feedback</button>
          <button className="btn ghost" onClick={() => setMode('note')}>Add note</button>
          <button className="btn ghost" onClick={() => setMode('edit')}>Edit details</button>
          <button className="btn ghost" onClick={() => setMode('brief')}>Brief for team</button>
          {role === 'owner' && <button className="btn ghost" onClick={() => setMode('assign')}>{p.designer_id ? 'Change designer' : 'Assign designer'}</button>}
          {phone && <a className="btn call" style={{ gridColumn: 'span 2' }} href={`tel:+${phone}`}>Call client</a>}
        </div>
      ) : <div className="sheetbtns">
        {canAssign && <button className="btn upd" style={{ gridColumn: 'span 2' }} onClick={() => setMode('assign')}>{p.designer_id ? 'Change designer' : 'Assign designer'}</button>}
        <button className="btn ghost" style={{ gridColumn: 'span 2' }} onClick={() => setMode('note')}>Add note</button></div>}
      {isActive(p) && !p.designer_id && <div className="warnbox">No designer is assigned to this project yet.</div>}
      {canEdit && <ChecklistBox p={p} rows={(data.checklist || []).filter(r => r.project_id === p.id)} act={act} stages={data.stages} today={today} />}
      {reports.length > 0 && <><div className="lbl">Daily work reports</div><div className="tl">{reports.slice(0, 10).map(r => <div className="tli" key={r.id}><div className="dot NOTE">{(names.get(r.who) || '?')[0]}</div><div><div className="tt">{names.get(r.who) || 'Someone'}: {WORK_STATUS[r.status]}</div><div className="tm">{L.fmtDay(r.day)}</div><div className="tn">{r.note}</div></div></div>)}</div></>}

      <div className="lbl">History</div>
      <div className="tl">
        {!detail && <div className="fine">Loading...</div>}
        {detail && !detail.log.length && <div className="fine">Nothing yet.</div>}
        {detail && detail.log.map(e => (
          <div className="tli" key={e.id}>
            <div className={'dot ' + e.type}>{(TYPE_LABEL[e.type] || '?')[0]}</div>
            <div><div className="tt">{TYPE_LABEL[e.type] || e.type}{e.stage ? ': ' + (data.stages.find(x => x.key === e.stage)?.name || e.stage) : ''}</div>
              <div className="tm">{fmtAt(e.at)} · {names.get(e.who) || 'System'}</div>{e.note && <div className="tn">{e.note}</div>}</div>
          </div>))}
      </div>
    </div>
  );
}

function StageForm({ p, data, role, run }) {
  const [stage, setStage] = useState(p.stage), [note, setNote] = useState(''), [override, setOverride] = useState(false);
  const blocked = ['delivered', 'closed'].includes(stage) && p.balance > 0;
  return (
    <div><h3>Move stage</h3><div className="sub">{p.client}</div>
      <div className="lbl">Stage</div>
      <div className="chips">{data.stages.map(s => <button key={s.key} className={'chip' + (stage === s.key ? ' on' : '')} onClick={() => setStage(s.key)}>{s.name}</button>)}</div>
      {blocked && <div className="warnbox">Balance of {L.inr(p.balance)} is pending. Final files should not go out until it is paid.</div>}
      {blocked && role === 'owner' && <label className="chk"><input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)} /> Owner override: deliver anyway</label>}
      <div className="lbl">Note (optional)</div><textarea value={note} onChange={e => setNote(e.target.value)} />
      <button className="btn save" disabled={stage === p.stage || (blocked && !override)} onClick={() => run(() => api.moveStage(p.id, stage, note, override), 'Stage updated')}>Save</button>
    </div>
  );
}
function PaymentForm({ p, run }) {
  const [amt, setAmt] = useState(p.balance > 0 ? String(p.balance) : ''), [kind, setKind] = useState('payment'), [note, setNote] = useState('');
  const n = num(amt);
  return (
    <div><h3>Add payment</h3><div className="sub">{p.client} · balance {L.inr(p.balance)}</div>
      <div className="lbl">Type</div><div className="chips">{[['payment', 'Payment received'], ['advance', 'Advance'], ['refund', 'Refund']].map(([k, l]) => <button key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{l}</button>)}</div>
      <Field label="Amount (Rs)"><input type="number" inputMode="numeric" value={amt} onChange={e => setAmt(e.target.value)} /></Field>
      <Field label="Note (optional)"><input type="text" value={note} onChange={e => setNote(e.target.value)} /></Field>
      <button className="btn save" disabled={!(n > 0)} onClick={() => run(() => api.addPayment(p.id, n, kind, note), 'Payment saved')}>Save payment</button>
    </div>
  );
}
function FeedbackForm({ p, run }) {
  const [kind, setKind] = useState('correction'), [note, setNote] = useState('');
  const next = (kind === 'concept' ? p.rev.concepts : p.rev.corrections) + 1, lim = L.LOGO_LIMITS[kind];
  return (
    <div><h3>Client feedback</h3><div className="sub">{p.client}</div>
      <div className="lbl">What did the client send?</div>
      <div className="chips">{[['correction', 'Correction'], ['concept', 'Concept feedback']].map(([k, l]) => <button key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{l}</button>)}</div>
      {p.category === 'logo' && <div className={next > lim ? 'warnbox' : 'fine'}>This will be {kind} {next} of {lim} included for a logo.{next > lim ? ' That is over the limit.' : ''}</div>}
      <div className="lbl">What they asked for</div><textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Short summary of the change request" />
      <button className="btn save" disabled={!note.trim()} onClick={() => run(() => api.addFeedback(p.id, kind, note.trim()), 'Feedback logged')}>Save feedback</button>
    </div>
  );
}
function MeetingForm({ p, run }) { return <DiscDoneForm p={p} submit={note => run(() => api.meetingDone(p.id, note), 'Sent to the creative team')} />; }
function BriefForm({ p, run }) {
  const [note, setNote] = useState('');
  return (<div><h3>Brief for the team</h3><div className="sub">{p.client} · goes to the Creative Head and the team</div><textarea value={note} onChange={e => setNote(e.target.value)} placeholder="What did the client say? Their business, style, colours, deadline, anything special." />
    <button className="btn save" disabled={!note.trim()} onClick={() => run(() => api.addBrief(p.id, note.trim()), 'Brief sent to the team')}>Send brief</button></div>);
}
function NoteForm({ p, run }) {
  const [note, setNote] = useState('');
  return (<div><h3>Add note</h3><div className="sub">{p.client}</div><textarea value={note} onChange={e => setNote(e.target.value)} placeholder="What should the team know?" />
    <button className="btn save" disabled={!note.trim()} onClick={() => run(() => api.addNote(p.id, note.trim()), 'Note saved')}>Save note</button></div>);
}
function MessageForm({ p, data, run }) {
  const [key, setKey] = useState(L.SUGGEST[p.stage] || 'reminder');
  const t = L.TEMPLATES.find(x => x[0] === key) || L.TEMPLATES[0];
  const [text, setText] = useState('');
  useEffect(() => { setText(L.fillTemplate(t[2], { client: p.client, brand: p.brand, service: p.service, paid: p.paid, balance: p.balance, start_date: p.start_date, stages: data.stages })); }, [key]);   // eslint-disable-line
  const phone = L.normalizePhone(p.phone);
  return (
    <div><h3>Message client</h3><div className="sub">{p.client}</div>
      <div className="lbl">Message</div><div className="chips">{L.TEMPLATES.map(x => <button key={x[0]} className={'chip' + (key === x[0] ? ' on' : '')} onClick={() => setKey(x[0])}>{x[1]}</button>)}</div>
      <div className="lbl">Edit before sending</div><textarea className="prev" value={text} onChange={e => setText(e.target.value)} />
      {phone ? <a className="btn wa save" target="_blank" rel="noreferrer" href={L.waLink(phone, text)} onClick={() => api.logMessage(p.id, 'WhatsApp: ' + t[1]).catch(() => {})}>Open WhatsApp</a> : <div className="warnbox">No valid phone number on this project. Add it in Edit details.</div>}
    </div>
  );
}
function EditForm({ p, data, run }) {
  const designers = data.profiles.filter(x => x.active && ['designer', 'lead'].includes(x.role)), leads = data.profiles.filter(x => x.active && x.role === 'lead');
  const [d, setD] = useState(p.designer_id || ''), [l, setL] = useState(p.lead_id || ''), [start, setStart] = useState(p.start_date), [drive, setDrive] = useState(p.drive_link || ''), [notes, setNotes] = useState(p.notes || '');
  return (
    <div><h3>Edit details</h3><div className="sub">{p.client}</div>
      <Field label="Designer"><select value={d} onChange={e => setD(e.target.value)}><option value="">Not set</option>{designers.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="Team lead"><select value={l} onChange={e => setL(e.target.value)}><option value="">Not set</option>{leads.map(x => <option key={x.id} value={x.id}>{x.name} ({x.team})</option>)}</select></Field>
      <Field label="Start date (Day 1)"><input type="date" value={start} onChange={e => setStart(e.target.value)} /></Field>
      <Field label="Final files folder (Drive link)"><input type="text" value={drive} onChange={e => setDrive(e.target.value)} placeholder="Paste after the project ends" /></Field>
      <Field label="Notes"><textarea value={notes} onChange={e => setNotes(e.target.value)} /></Field>
      <button className="btn save" onClick={() => run(() => api.editProject(p.id, { designer: d, lead: l, start, drive, notes }), 'Saved')}>Save</button>
    </div>
  );
}

// ------------------------------------------------------------------ add project (optionally from a won lead)
export function AddProjectSheet({ lead, data, today, act, onClose }) {
  const designers = data.profiles.filter(x => x.active && ['designer', 'lead'].includes(x.role)), leads = data.profiles.filter(x => x.active && x.role === 'lead');
  const svc = lead ? (L.SERVICES.find(s => s.toLowerCase() === String(lead.service).toLowerCase()) || (L.categoryOf(lead.service) === 'package' ? 'Brand Identity Package' : L.categoryOf(lead.service) === 'logo' ? 'Logo' : 'Other')) : 'Logo';
  const [f, setF] = useState({ client: lead ? (lead.name === '(no name)' ? '' : lead.name) : '', phone: lead ? lead.phone : '', brand: lead ? lead.brand : '', service: svc, total: lead && lead.won_amount > 0 ? String(lead.won_amount) : '', advance: lead && lead.won_advance > 0 ? String(lead.won_advance) : '', start: today, designer: '', lead: '', instagram: '' });
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  // suggest the team lead: Logo and Brand Identity go to the logo team, everything else to packaging
  const suggested = useMemo(() => { const cat = L.categoryOf(f.service); return leads.find(x => (cat === 'other' ? /pack/i : /logo/i).test(x.team)); }, [f.service, data]);   // eslint-disable-line
  const leadId = f.lead || (suggested ? suggested.id : '');
  const total = num(f.total), adv = f.advance === '' ? 0 : num(f.advance);
  const bad = !f.client.trim() || !(total >= 0) || f.total === '' || !(adv >= 0) || adv > total;
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await act(() => api.createProject({ client: f.client, phone: f.phone, brand: f.brand, service: f.service, total, advance: adv, start: f.start, designer: f.designer, lead: leadId, instagram: f.instagram, sourceLead: lead ? lead.id : null }), 'Project added');
    setBusy(false); if (ok) onClose();
  };
  return (
    <div><h3>{lead ? 'Create project from lead' : 'Add project'}</h3>
      <Field label="Client name"><input type="text" value={f.client} onChange={set('client')} /></Field>
      <div className="two"><Field label="Phone"><input type="tel" value={f.phone} onChange={set('phone')} /></Field><Field label="Brand"><input type="text" value={f.brand} onChange={set('brand')} /></Field></div>
      <Field label="Service"><select value={f.service} onChange={set('service')}>{L.SERVICES.map(s => <option key={s}>{s}</option>)}</select></Field>
      <div className="two"><Field label="Total (Rs)"><input type="number" inputMode="numeric" value={f.total} onChange={set('total')} /></Field><Field label="Advance paid (Rs)"><input type="number" inputMode="numeric" value={f.advance} onChange={set('advance')} /></Field></div>
      {adv > total && f.total !== '' && <div className="warnbox">Advance is more than the total.</div>}
      <Field label="Start date (Day 1)"><input type="date" value={f.start} onChange={set('start')} /></Field>
      <Field label="Team lead"><select value={leadId} onChange={set('lead')}><option value="">Not set</option>{leads.map(x => <option key={x.id} value={x.id}>{x.name} ({x.team})</option>)}</select></Field>
      {f.service === 'Other' && <div className="fine">Name selection, research or sketch-only work: after saving, open the project and tap "Give R&D task".</div>}
      <Field label="Designer (optional)"><select value={f.designer} onChange={set('designer')}><option value="">Not set</option>{designers.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <button className="btn save" disabled={bad || busy} onClick={save}>{busy ? 'Saving...' : 'Add project'}</button>
    </div>
  );
}

// ------------------------------------------------------------------ lead update
export function LeadSheet({ id, data, role, act, today, setSheet, onClose, openQuote }) {
  const l = data.leads.find(x => x.id === id);
  const [status, setStatus] = useState(''), [amount, setAmount] = useState(''), [advance, setAdvance] = useState(''), [follow, setFollow] = useState(l && l.next_follow_up || ''), [note, setNote] = useState('');
  const [events, setEvents] = useState(null);
  const names = useMemo(() => new Map(data.profiles.map(x => [x.id, x.name])), [data]);
  useEffect(() => { if (l) api.loadLeadEvents(l.id).then(setEvents).catch(() => setEvents([])); }, [id]);   // eslint-disable-line
  if (!l) return <div className="empty">Lead not found.</div>;
  const needsAmount = ['quote_sent', 'won'].includes(status);
  const opts = [['spoke', 'Spoke to client'], ['no_answer', 'No answer'], ['quote_sent', 'Quote sent'], ['won', 'Won'], ['lost', 'Lost']];
  const save = async () => {
    const ok = await act(async () => { if (note.trim()) await api.leadEvent(l.id, 'note', note.trim()); await api.setLeadStatus(l.id, status, num(amount) || 0, follow || null, status === 'won' ? (num(advance) || 0) : 0); }, 'Lead updated');
    if (ok) onClose();
  };
  return (
    <div><h3>{l.name || '(no name)'}</h3><div className="sub">{l.brand} {l.service ? '· ' + l.service : ''}</div>
      {l.requirement && <div className="note">{l.requirement}</div>}
      <div className="lbl">What happened?</div>
      <div className="chips">{opts.map(([k, lab]) => <button key={k} className={'chip' + (status === k ? ' on' : '')} onClick={() => setStatus(k)}>{lab}</button>)}</div>
      {needsAmount && <Field label={status === 'won' ? 'Total deal amount (Rs)' : 'Quote amount (Rs)'}><input type="number" inputMode="numeric" value={amount} placeholder={l.quote_amount > 0 ? String(l.quote_amount) : ''} onChange={e => setAmount(e.target.value)} /></Field>}
      {status === 'won' && <>{!amount && l.quote_amount > 0 && <button className="lnk" onClick={() => setAmount(String(l.quote_amount))}>Use the quotation total ({L.inr(l.quote_amount)})</button>}
        <Field label="Advance received (Rs)"><input type="number" inputMode="numeric" value={advance} placeholder="0" onChange={e => setAdvance(e.target.value)} /></Field>
        {num(advance) > num(amount) && <div className="warnbox">Advance is more than the total.</div>}</>}
      <Field label="Follow up on"><input type="date" value={follow} min={today} onChange={e => setFollow(e.target.value)} /></Field>
      <Field label="Note (optional)"><textarea value={note} onChange={e => setNote(e.target.value)} placeholder="What did the client say?" /></Field>
      <button className="btn save" disabled={!status || (needsAmount && !(num(amount) > 0)) || (status === 'won' && num(advance) > num(amount))} onClick={save}>Save</button>
      {['owner', 'sales', 'crm'].includes(role) && !['won', 'lost'].includes(l.status) && <button className="btn upd" style={{ marginTop: 10, width: '100%' }} onClick={() => { onClose(); openQuote(l); }}>Make quotation</button>}
      {l.status === 'won' && <div className="inforow" style={{ marginTop: 10 }}><span>Deal {L.inr(l.won_amount)}</span><span>Advance {L.inr(l.won_advance)}</span></div>}
      {(role === 'owner' || role === 'crm') && l.status === 'won' && !l.project_id && <button className="btn upd save" style={{ marginTop: 10 }} onClick={() => setSheet({ kind: 'add', lead: l })}>Create project from this lead</button>}
      <div className="lbl">History</div>
      <div className="tl">{!events && <div className="fine">Loading...</div>}{events && !events.length && <div className="fine">No calls or messages yet.</div>}
        {events && events.map(e => <div className="tli" key={e.id}><div className="dot">{e.type[0].toUpperCase()}</div><div><div className="tt">{e.type === 'outcome' ? 'Status: ' + e.note.replace('_', ' ') : e.type}</div><div className="tm">{fmtAt(e.at)} · {names.get(e.who) || ''}</div>{e.type === 'note' && e.note && <div className="tn">{e.note}</div>}</div></div>)}</div>
    </div>
  );
}

// ------------------------------------------------------------------ a deal closed outside the sales flow (referral, walk-in, phone...) added by the Client Manager
const SOURCES = ['Referral', 'Walk-in', 'Phone call', 'WhatsApp', 'Instagram', 'Other'];
export function ClosedDealSheet({ data, profile, act, onClose, setSheet }) {
  const sellers = data.profiles.filter(x => x.active && ['sales', 'owner', 'crm'].includes(x.role));
  const [f, setF] = useState({ name: '', phone: '', brand: '', service: 'Logo', source: 'Referral', amount: '', advance: '', by: profile.id, note: '' }), [busy, setBusy] = useState(false);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const amount = num(f.amount), adv = f.advance === '' ? 0 : num(f.advance);
  const bad = (!f.name.trim() && !f.phone.trim()) || !(amount > 0) || !(adv >= 0) || adv > amount;
  const save = async () => {
    setBusy(true); let id = null;
    const ok = await act(async () => { id = await api.addClosedDeal({ ...f, amount, advance: adv }); }, 'Deal added');
    setBusy(false);
    if (ok && id) setSheet({ kind: 'add', lead: { id, name: f.name.trim() || '(no name)', phone: f.phone, brand: f.brand, service: f.service, status: 'won', quote_amount: amount, won_amount: amount, won_advance: adv, project_id: null } });
  };
  return (
    <div><h3>Add a closed deal</h3><div className="sub">A client who said yes outside the normal lead flow. Next you will create the project.</div>
      <Field label="Client name"><input type="text" value={f.name} onChange={set('name')} /></Field>
      <div className="two"><Field label="Phone"><input type="tel" value={f.phone} onChange={set('phone')} /></Field><Field label="Brand"><input type="text" value={f.brand} onChange={set('brand')} /></Field></div>
      <Field label="Service"><select value={f.service} onChange={set('service')}>{L.SERVICES.map(x => <option key={x}>{x}</option>)}</select></Field>
      <div className="lbl">Where did the deal come from?</div>
      <div className="chips">{SOURCES.map(x => <button key={x} className={'chip' + (f.source === x ? ' on' : '')} onClick={() => setF(v => ({ ...v, source: x }))}>{x}</button>)}</div>
      <div className="two"><Field label="Deal amount (₹)"><input type="number" inputMode="numeric" value={f.amount} onChange={set('amount')} /></Field><Field label="Advance received (₹)"><input type="number" inputMode="numeric" value={f.advance} onChange={set('advance')} /></Field></div>
      {adv > amount && amount > 0 && <div className="warnbox">Advance cannot be more than the deal amount.</div>}
      <Field label="Closed by"><select value={f.by} onChange={set('by')}>{sellers.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="Note (optional)"><textarea value={f.note} onChange={set('note')} placeholder="What the client wants, who referred them..." /></Field>
      <button className="btn save" disabled={bad || busy} onClick={save}>{busy ? 'Saving...' : 'Add deal and create project'}</button>
    </div>);
}
