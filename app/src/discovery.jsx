import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { makePdf } from './quotes.jsx';
import { Icon } from './ui.jsx';
import { sectionsFor, progress, openPoints, answered, OPEN_TAG, REACT_LABEL, STATUS_LABEL, isPackage, latestVersion } from './discovery.js';
const verOf = d => (d && d.started_at ? d.template_version : latestVersion());
import { fmtDateDMY } from './quote.js';
import { isActive } from './team.jsx';

const NAVY = '#1a1450';
const FONT = 'Helvetica, Arial, "Liberation Sans", "Noto Sans", "Noto Sans Tamil", "DejaVu Sans", sans-serif';
const isLogoWork = s => /logo|brand/i.test(s || '');

// ---------------------------------------------------------------- the one-page Brief Confirmation (facts only, no design direction)
export function BriefDoc({ p, d }) {
  const secs = sectionsFor(p.service, verOf(d)), ans = d.answers || {}, reacts = (d.reactions || []).filter(r => r.r);
  const open = openPoints(p.service, ans, d.reactions, verOf(d));
  const date = fmtDateDMY(String(d.ended_at || d.updated_at || new Date().toISOString()).slice(0, 10));
  const lab = { fontSize: 11, fontWeight: 700, color: '#777', letterSpacing: .5 };
  return (
    <div style={{ width: 794, minHeight: 1123, background: '#fff', color: '#111', fontFamily: FONT, padding: '44px 44px 36px', boxSizing: 'border-box', fontSize: 13.5, lineHeight: 1.55 }}>
      <div data-blk style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <img src="./logo-full.png" alt="Brandstro" style={{ height: 62, width: 'auto', display: 'block' }} />
        <div style={{ textAlign: 'right' }}><div style={{ fontSize: 28, fontWeight: 700, color: NAVY }}>BRIEF CONFIRMATION</div><div style={{ fontSize: 12, color: '#555', marginTop: 4 }}>Date: {date}</div></div>
      </div>
      <div data-blk style={{ display: 'flex', gap: 24, marginTop: 26, paddingBottom: 16, borderBottom: '2px solid ' + NAVY }}>
        <div style={{ flex: 1 }}><div style={lab}>CLIENT</div><div style={{ fontWeight: 700, fontSize: 15 }}>{p.client}</div>{p.brand && <div>{p.brand}</div>}</div>
        <div style={{ flex: 1 }}><div style={lab}>PROJECT</div><div style={{ fontWeight: 700, fontSize: 15 }}>{p.service}</div><div>{p.code}</div></div>
      </div>
      <p data-blk style={{ margin: '16px 0 6px' }}>Thank you for the discovery call. This page records only what you told us, so we start from the right facts. Please read it and correct anything that is not right.</p>
      {secs.map(s => {
        const rows = s.qs.filter(q => !q.react && (ans[q.id] && ((ans[q.id].a || '').trim() || ans[q.id].c === 'unknown')));
        const showReact = s.qs.some(q => q.react) && reacts.length > 0, dm = s.qs.some(q => q.decision) && (d.decision_maker || '').trim();
        if (!rows.length && !showReact && !dm) return null;
        return (
          <div key={s.key} style={{ marginTop: 18 }}>
            <div data-blk style={{ fontSize: 15, fontWeight: 700, color: NAVY, borderBottom: '1px solid #ddd', paddingBottom: 4 }}>{s.brief}</div>
            {rows.map(q => { const a = ans[q.id]; return (
              <div data-blk key={q.id} style={{ padding: '7px 0', borderBottom: '1px solid #f0f0f4' }}>
                <div style={{ fontSize: 11.5, color: '#666' }}>{q.t}</div>
                <div style={{ fontWeight: 600, whiteSpace: 'pre-wrap' }}>{a.c === 'unknown' && !(a.a || '').trim() ? 'Not known yet' : a.a}{a.c === 'stated' && <span style={{ fontWeight: 400, fontSize: 11, color: '#8a5a00', marginLeft: 8 }}>(client-stated)</span>}</div>
              </div>); })}
            {showReact && <div data-blk style={{ padding: '7px 0' }}>
              <div style={{ fontSize: 11.5, color: '#666', marginBottom: 4 }}>Reference logos: your reactions</div>
              {reacts.map((r, i) => <div key={i} style={{ display: 'flex', gap: 10, padding: '3px 0', fontSize: 13 }}><b style={{ width: 70 }}>{REACT_LABEL[r.r]}</b><span style={{ width: 170, color: '#444' }}>{r.ref || 'Logo ' + (i + 1)}</span><span style={{ flex: 1 }}>{r.why}</span></div>)}
            </div>}
            {dm && <div data-blk style={{ padding: '7px 0' }}><div style={{ fontSize: 11.5, color: '#666' }}>The one person who approves the final design</div><div style={{ fontWeight: 600 }}>{d.decision_maker}</div></div>}
          </div>);
      })}
      {open.length > 0 && <div data-blk style={{ marginTop: 18, background: '#fff6e5', border: '1px solid #f1d49a', borderRadius: 8, padding: '10px 14px' }}>
        <div style={{ fontWeight: 700, color: '#8a5a00', marginBottom: 4 }}>Open points {OPEN_TAG}</div>
        {open.map((t, i) => <div key={i} style={{ fontSize: 12.5 }}>&bull; {t}</div>)}
        <div style={{ fontSize: 12, color: '#6b5200', marginTop: 4 }}>Please send us these when you can.</div>
      </div>}
      <div data-blk style={{ marginTop: 22, background: '#f3f2fb', borderRadius: 8, padding: '12px 16px' }}>
        <div style={{ fontWeight: 700, color: NAVY, marginBottom: 4 }}>What happens next</div>
        <div>Please check this page and reply <b>Confirmed</b> on WhatsApp within 48 hours. A corrected fact is fine. A new design direction is not needed from you: our team will research your business and choose the direction.{isLogoWork(p.service) ? ' You will receive three concepts by day 7 after the brief is confirmed.' : ''}</div>
        <div style={{ fontSize: 11.5, color: '#666', marginTop: 6 }}>If we do not hear from you after 48 hours, the days are added to the project timeline.</div>
      </div>
      <div data-blk style={{ marginTop: 20, fontSize: 11.5, color: '#777' }}>Brandstro &mdash; Build. Brand. Beyond.</div>
    </div>
  );
}

const fileName = p => `Brandstro-Brief-${String(p.client).replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')}.pdf`;
const saveBlob = (blob, name) => { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); };

// ---------------------------------------------------------------- dictation (Chrome: Tamil or English speech to text, from the microphone)
const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
function useDictation(onText) {
  const [on, setOn] = useState(null), [lang, setLang] = useState('ta-IN'), rec = useRef(null);
  const stop = useCallback(() => { try { rec.current && rec.current.stop(); } catch (e) { /* ignore */ } rec.current = null; setOn(null); }, []);
  const start = useCallback(qid => {
    if (!SR) return;
    stop(); const r = new SR(); r.lang = lang; r.continuous = true; r.interimResults = false;
    r.onresult = e => { let t = ''; for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) t += e.results[i][0].transcript + ' '; if (t.trim()) onText(qid, t.trim()); };
    r.onend = () => { if (rec.current === r) { rec.current = null; setOn(null); } }; r.onerror = () => { rec.current = null; setOn(null); };
    rec.current = r; setOn(qid); try { r.start(); } catch (e) { setOn(null); }
  }, [lang, onText, stop]);
  useEffect(() => stop, [stop]);
  return { on, start, stop, lang, setLang, ok: !!SR };
}

// ---------------------------------------------------------------- the page
export function DiscoveryView({ pid, projects, data, role, say, reload, act, onBack }) {
  const p = projects.find(x => x.id === pid), row = (data.discovery || []).find(x => x.project_id === pid);
  const canEdit = role === 'owner' || role === 'crm';
  const [d, setD] = useState(() => ({
    meet_link: row ? row.meet_link : '', answers: row ? row.answers || {} : {}, reactions: row ? row.reactions || [] : [],
    decision_maker: row ? row.decision_maker : '', status: row ? row.status : 'draft', ended_at: row && row.ended_at, updated_at: row && row.updated_at, started_at: row && row.started_at, template_version: row ? row.template_version : null
  }));
  const [started, setStarted] = useState(!!row), [dirty, setDirty] = useState(false), [saveMsg, setSaveMsg] = useState('');
  const [openSec, setOpenSec] = useState(null), [pdfBusy, setPdfBusy] = useState(false), [confirmAsk, setConfirmAsk] = useState(false);
  const pdfRef = useRef(null), prevRef = useRef(null), innerRef = useRef(null), [scale, setScale] = useState(0.45), [innerH, setInnerH] = useState(1123), pre = useRef({ key: null, r: null }), [, tick] = useState(0);
  const dRef = useRef(d); dRef.current = d;
  const locked = d.status === 'confirmed' || !canEdit, calling = d.status === 'draft' && canEdit;
  const secs = useMemo(() => p ? sectionsFor(p.service, verOf(d)) : [], [p && p.service, d && d.template_version, d && d.started_at]);   // eslint-disable-line
  const pr = p ? progress(p.service, d.answers, d.reactions, verOf(d)) : { done: 0, total: 0 };

  const change = fn => { setD(x => ({ ...fn(x) })); setDirty(true); setSaveMsg(''); };
  const setAns = (id, patch) => change(x => ({ ...x, answers: { ...x.answers, [id]: { a: '', c: '', ...(x.answers[id] || {}), ...patch } } }));
  const dict = useDictation((qid, t) => {
    if (qid.startsWith('REACT:')) { const i = +qid.slice(6); change(x => ({ ...x, reactions: x.reactions.map((r, j) => j === i ? { ...r, why: ((r.why || '') + ' ' + t).trim() } : r) })); }
    else if (qid === 'MEET') return;
    else change(x => { const cur = x.answers[qid] || { a: '', c: '' }; return { ...x, answers: { ...x.answers, [qid]: { ...cur, a: ((cur.a || '') + ' ' + t).trim() } } }; });
  });

  const save = useCallback(async () => {
    const x = dRef.current;
    try { await api.saveDiscovery(pid, { meet: x.meet_link, answers: x.answers, reactions: x.reactions, decision: x.decision_maker }); setDirty(false); setStarted(true); setSaveMsg('Saved'); return true; }
    catch (e) { setSaveMsg('Not saved'); say(e.message); return false; }
  }, [pid, say]);
  useEffect(() => { if (!dirty || locked) return; const t = setTimeout(save, 1500); return () => clearTimeout(t); }, [dirty, d, locked, save]);   // autosave
  const back = async () => { dict.stop(); if (dirty && !locked) await save(); onBack(); };

  const setStatus = async (st, msg) => { dict.stop(); if (dirty && !locked && !(await save())) return; const ok = await act(() => api.discoveryStatus(pid, st), msg); if (ok) { setD(x => ({ ...x, status: st, ended_at: x.ended_at || (st === 'ended' ? new Date().toISOString() : x.ended_at) })); } };

  // preview + pre-built PDF (phones only allow sharing straight after a tap, so the file is made in advance)
  useEffect(() => { const f = () => { if (prevRef.current) setScale(Math.min(1, prevRef.current.clientWidth / 794)); if (innerRef.current) setInnerH(innerRef.current.offsetHeight || 1123); }; f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, [d.status, d.answers, d.reactions, d.decision_maker]);
  const showBrief = d.status !== 'draft' || !canEdit;
  useEffect(() => {
    if (!showBrief || !p) { pre.current = { key: null, r: null }; return; }
    const key = JSON.stringify([d.answers, d.reactions, d.decision_maker, d.status]); let dead = false; pre.current = { key, r: null }; tick(n => n + 1);
    const t = setTimeout(async () => { try { const blob = await makePdf(pdfRef.current, 'Brandstro Brief - ' + p.client); if (!dead) { pre.current = { key, r: { blob, file: new File([blob], fileName(p), { type: 'application/pdf' }) } }; tick(n => n + 1); } } catch (e) { /* ignore */ } }, 900);
    return () => { dead = true; clearTimeout(t); };
  }, [showBrief, d.answers, d.reactions, d.decision_maker, d.status]);   // eslint-disable-line
  const ready = () => pre.current.r;
  const download = () => { const r = ready(); if (!r) { say('Getting the PDF ready... tap again in a second.'); return; } saveBlob(r.blob, r.file.name); say('PDF downloaded'); };
  const msg = p ? `Hi ${p.client}, thank you for the discovery call. Please find the Brief Confirmation attached as a PDF. Kindly check the PDF and reply "Confirmed" within 48 hours (or tell us what to correct). Thank you!` : '';
  const share = () => {
    const r = ready(); if (!r) { say('Getting the PDF ready... tap again in a second.'); return; }
    if (navigator.canShare && navigator.canShare({ files: [r.file] })) navigator.share({ files: [r.file], text: msg, title: r.file.name }).catch(e => { if (!e || e.name !== 'AbortError') { saveBlob(r.blob, r.file.name); say('Sharing was blocked, so the PDF was downloaded.'); } });
    else { saveBlob(r.blob, r.file.name); const w = L.waLink(p.phone, msg); if (w) window.open(w, '_blank'); say('PDF downloaded. Attach it in WhatsApp (the message is ready).'); }
  };

  if (!p) return <div className="empty">Project not found.</div>;
  if (!canEdit && !row) return <div className="dash"><button className="back" onClick={onBack}>&larr; Back</button><div className="empty">The client brief is not ready yet.</div></div>;

  const meetInvite = L.waLink(p.phone, `Hi ${p.client}, our discovery call is on Google Meet: ${d.meet_link}`);
  const renderQ = q => {
    const a = d.answers[q.id] || { a: '', c: '' };
    return (
      <div key={q.id} className={'dq' + (answered(a) ? ' ok' : '')}>
        <div className="dqh"><span className={'kb ' + q.k}>{q.k === 'must' ? 'MUST' : q.k === 'if' ? 'IF TIME' : 'PACKAGE'}</span><span className="dqt">{q.t}</span></div>
        <div className="fine">{q.use}</div>
        {q.react ? renderReactions() : <>
          <textarea rows={2} disabled={locked} value={a.a} placeholder="Type or dictate the client's answer" onChange={e => setAns(q.id, { a: e.target.value })} />
          {q.decision && <input type="text" disabled={locked} value={d.decision_maker} placeholder="Name of the one person who approves" onChange={e => change(x => ({ ...x, decision_maker: e.target.value }))} />}
          {!locked && <div className="dqtools">
            <button className={'chip' + (a.c === 'stated' ? ' on' : '')} onClick={() => setAns(q.id, { c: a.c === 'stated' ? '' : 'stated' })}>Client-stated</button>
            <button className={'chip' + (a.c === 'unknown' ? ' on' : '')} onClick={() => setAns(q.id, { c: a.c === 'unknown' ? '' : 'unknown' })}>Not known</button>
            {dict.ok && <button className={'chip mic' + (dict.on === q.id ? ' on' : '')} onClick={() => dict.on === q.id ? dict.stop() : dict.start(q.id)}><Icon n="chat" size={14} /> {dict.on === q.id ? 'Listening... tap to stop' : 'Dictate'}</button>}
          </div>}
        </>}
      </div>);
  };
  const renderReactions = () => (
    <div className="reacts">
      {d.reactions.map((r, i) => (
        <div className="react" key={i}>
          <input type="text" disabled={locked} value={r.ref || ''} placeholder={'Logo ' + (i + 1) + ' (name or note)'} onChange={e => change(x => ({ ...x, reactions: x.reactions.map((y, j) => j === i ? { ...y, ref: e.target.value } : y) }))} />
          <div className="chips">{['like', 'neutral', 'dislike'].map(k => <button key={k} disabled={locked} className={'chip' + (r.r === k ? ' on ' + k : '')} onClick={() => change(x => ({ ...x, reactions: x.reactions.map((y, j) => j === i ? { ...y, r: y.r === k ? '' : k } : y) }))}>{REACT_LABEL[k]}</button>)}</div>
          <div className="why"><input type="text" disabled={locked} value={r.why || ''} placeholder="One sentence: why?" onChange={e => change(x => ({ ...x, reactions: x.reactions.map((y, j) => j === i ? { ...y, why: e.target.value } : y) }))} />
            {!locked && dict.ok && <button className={'chip mic' + (dict.on === 'REACT:' + i ? ' on' : '')} onClick={() => dict.on === 'REACT:' + i ? dict.stop() : dict.start('REACT:' + i)}>{dict.on === 'REACT:' + i ? 'Stop' : 'Dictate'}</button>}
            {!locked && <button className="chip" onClick={() => change(x => ({ ...x, reactions: x.reactions.filter((_, j) => j !== i) }))}>Remove</button>}</div>
        </div>))}
      {!locked && d.reactions.length < 10 && <button className="btn ghost" onClick={() => change(x => ({ ...x, reactions: [...x.reactions, { ref: '', r: '', why: '' }] }))}>+ Add a reference logo</button>}
      <div className="fine">Look for repeated reasons across the answers, not the number of likes.</div>
    </div>);

  return (
    <div className="dash disc">
      <button className="back" onClick={back}>&larr; Back to project</button>
      <div className="box">
        <div className="dtop"><div><b>{p.client}</b><div className="fine">{p.service} · {p.code}</div></div><span className={'dstat ' + d.status}>{STATUS_LABEL[d.status]}</span></div>
        {canEdit && <div className="pbar"><i style={{ width: (pr.total ? pr.done / pr.total * 100 : 0) + '%' }} /></div>}
        {canEdit && <div className="fine">{pr.done} of {pr.total} must-ask questions done{!locked && saveMsg ? ' · ' + saveMsg : ''}</div>}
      </div>

      {canEdit && <div className="box">
        <b>Google Meet</b>
        <div className="fine">Start the call, then share this screen in Meet. Ask the questions below and fill the answers as the client speaks.</div>
        <input type="text" disabled={locked} value={d.meet_link} placeholder="Paste the Meet link (meet.google.com/...)" onChange={e => change(x => ({ ...x, meet_link: e.target.value }))} />
        <div className="qbtns">
          <a className="btn save" href="https://meet.new" target="_blank" rel="noreferrer">Start a new Google Meet</a>
          {d.meet_link && <a className="btn upd" href={/^https?:/.test(d.meet_link) ? d.meet_link : 'https://' + d.meet_link} target="_blank" rel="noreferrer">Join this Meet</a>}
          {d.meet_link && meetInvite && <a className="btn wa" href={meetInvite} target="_blank" rel="noreferrer">Send the link to the client</a>}
        </div>
        {dict.ok && !locked && <div className="fine" style={{ marginTop: 8 }}>Dictation language: <button className={'chip' + (dict.lang === 'ta-IN' ? ' on' : '')} onClick={() => dict.setLang('ta-IN')}>Tamil</button> <button className={'chip' + (dict.lang === 'en-IN' ? ' on' : '')} onClick={() => dict.setLang('en-IN')}>English</button> It listens through this device's microphone, so use it after the client speaks, or repeat the answer in your own words.</div>}
        {!dict.ok && !locked && <div className="fine" style={{ marginTop: 8 }}>Dictation works in Google Chrome. You can always type.</div>}
      </div>}

      {calling && secs.map(s => {
        const mine = s.qs.filter(q => q.k === 'must' || q.k === 'pkg'), dn = mine.filter(q => q.react ? d.reactions.filter(r => r.r).length >= 3 : answered(d.answers[q.id])).length;
        const op = openSec === s.key || (openSec === null && s.key === (secs.find(z => z.qs.some(q => (q.k === 'must' || q.k === 'pkg') && !(q.react ? d.reactions.filter(r => r.r).length >= 3 : answered(d.answers[q.id])))) || secs[0]).key);
        return (
          <div className="box dsec" key={s.key}>
            <button className="dsh" onClick={() => setOpenSec(op ? '-' : s.key)}><b>{s.title}</b><span className="fine">{s.mins ? s.mins + ' min · ' : ''}{dn}/{mine.length} must-ask</span></button>
            {op && s.qs.map(q => renderQ(q))}
          </div>);
      })}
      {calling && <div className="box"><b>Ready to close the call?</b><div className="fine">Say: "Within 24 hours Akhil will send you a one-page summary. Please check it and reply Confirmed within 48 hours. Who is the one person who will approve the design?"</div>
        <button className="btn save" style={{ width: '100%', marginTop: 10 }} onClick={() => setStatus('ended', 'Brief is ready')}>End call and build the brief</button>
        {pr.done < pr.total && <div className="fine" style={{ marginTop: 6 }}>{pr.total - pr.done} must-ask question(s) are still empty. They will be listed as {OPEN_TAG} in the brief.</div>}</div>}

      {showBrief && <div className="box">
        <b>{canEdit ? 'Brief Confirmation for the client' : 'Client brief (confirmed)'}</b>
        {d.status === 'confirmed' && <div className="note" style={{ marginTop: 8 }}>The client confirmed this brief. {canEdit ? 'It is with the creative head now.' : 'Use it as the starting point for research. It is locked.'}</div>}
        <div className="qbtns">
          <button className="btn save" onClick={download}>Download PDF</button>
          {canEdit && <button className="btn upd" onClick={share}>Share PDF</button>}
          {canEdit && L.waLink(p.phone, msg) && <button className="btn wa" onClick={share}>WhatsApp client (with PDF)</button>}
        </div>
        {canEdit && d.status === 'ended' && <button className="btn save" style={{ width: '100%', marginTop: 8 }} onClick={() => setStatus('sent', 'Marked as sent')}>I have sent it to the client</button>}
        {canEdit && d.status === 'sent' && !confirmAsk && <button className="btn save" style={{ width: '100%', marginTop: 8 }} onClick={() => setConfirmAsk(true)}>Client replied "Confirmed"</button>}
        {canEdit && d.status === 'sent' && confirmAsk && <div className="warnbox" style={{ marginTop: 8 }}>Only tap this when the client has replied Confirmed. The brief locks and goes to the creative head.
          <div className="qbtns"><button className="btn save" onClick={() => { setConfirmAsk(false); setStatus('confirmed', 'Sent to the creative head'); }}>Yes, the client confirmed</button><button className="btn ghost" onClick={() => setConfirmAsk(false)}>Not yet</button></div></div>}
        {canEdit && (d.status === 'ended' || d.status === 'sent') && <button className="btn ghost" style={{ width: '100%', marginTop: 8 }} onClick={() => setStatus('draft', 'Reopened for corrections')}>Correct an answer</button>}
        <div className="qprev" ref={prevRef} style={{ height: innerH * scale, overflow: 'hidden' }}><div ref={innerRef} style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: 794 }}><BriefDoc p={p} d={d} /></div></div>
        <div style={{ position: 'fixed', left: -10000, top: 0 }}><div ref={pdfRef}><BriefDoc p={p} d={d} /></div></div>
      </div>}
    </div>
  );
}

// ---------------------------------------------------------------- "discovery call done" when it happened outside the portal
const HOW = ['Phone call', 'Google Meet (outside the portal)', 'In person', 'WhatsApp / voice note', 'Other'];
export function DiscDoneForm({ p, submit }) {
  const [how, setHow] = useState(HOW[0]), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  return (
    <div><h3>Discovery call done</h3><div className="sub">{p.client} · goes to the Creative Head and team lead to assign</div>
      <div className="lbl">How was it done?</div>
      <div className="chips">{HOW.map(h => <button key={h} className={'chip' + (how === h ? ' on' : '')} onClick={() => setHow(h)}>{h}</button>)}</div>
      <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Anything the team should know from the call (optional). If you have the full brief, add it later with 'Brief for team'." />
      <div className="fine">No brief PDF is made when the call is done outside the portal.</div>
      <button className="btn save" disabled={busy} onClick={async () => { setBusy(true); await submit(how + (note.trim() ? '. ' + note.trim() : '')); setBusy(false); }}>Confirm discovery call done</button>
    </div>);
}
export function DiscDoneSheet({ id, projects, act, onClose }) {
  const p = projects.find(x => x.id === id);
  if (!p) return <div className="empty">Project not found.</div>;
  return <DiscDoneForm p={p} submit={async note => { const ok = await act(() => api.meetingDone(id, note), 'Sent to the creative team'); if (ok) onClose(); }} />;
}

// ---------------------------------------------------------------- the "New discovery calls" page (Client Manager / Owner)
export function DiscoveryList({ projects, data, money, setSheet, openDiscovery }) {
  const list = projects.filter(p => isActive(p) && !p.meeting_at).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)) || String(a.created_at).localeCompare(String(b.created_at)));
  const rows = new Map((data.discovery || []).map(x => [x.project_id, x]));
  if (!list.length) return <div className="dash"><div className="empty">No new discovery calls waiting. When a new client's advance is in, they appear here.</div></div>;
  return (
    <div className="dash">
      <div className="box"><b>{list.length} client{list.length > 1 ? 's' : ''} waiting for a discovery call</b><div className="fine">Take the call on Google Meet from here. Or, if you already did it by phone or elsewhere, tap "Discovery done".</div></div>
      {list.map(p => {
        const dr = rows.get(p.id), ph = L.normalizePhone(p.phone);
        return (
          <div className="card" key={p.id}>
            <div className="row1"><div className="who"><div className="nm">{p.client}</div><div className="fine">{p.brand ? p.brand + ' · ' : ''}{p.service} · {p.code}</div></div>
              <span className={'dstat ' + (dr ? dr.status : '')}>{dr ? STATUS_LABEL[dr.status] : 'Not started'}</span></div>
            <div className="pills"><span className="pill">Started {L.fmtDay(p.start_date)}</span>{money && p.paid > 0 && <span className="pill money">Advance {L.inr(p.paid)}</span>}</div>
            <div className="qbtns">
              <button className="btn save" onClick={() => openDiscovery(p.id)}>{dr ? 'Continue discovery call' : 'Start discovery call'}</button>
              <button className="btn upd" onClick={() => setSheet({ kind: 'discdone', id: p.id })}>Discovery done (outside the portal)</button>
              {ph && <a className="btn call" href={`tel:+${ph}`}>Call client</a>}
            </div>
          </div>);
      })}
    </div>
  );
}
