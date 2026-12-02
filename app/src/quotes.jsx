import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { parseRequest, quoteTotals, fmtMoney, fmtDateDMY } from './quote.js';
import { Icon, Field } from './ui.jsx';

const NAVY = '#1a1450', ORANGE = '#e07b00';
const FONT = 'Helvetica, Arial, "Liberation Sans", "Noto Sans", "DejaVu Sans", sans-serif';

// ---------------------------------------------------------------- the quotation page (same layout as the sample PDF)
export function QuoteDoc({ q, settings }) {
  const t = quoteTotals(q.items, q.discount);
  const lines = s => String(s || '').split('\n').filter(Boolean);
  const pay = lines(settings.payment_lines).map(l => l.split('|'));
  const th = (a, w) => ({ background: NAVY, color: '#fff', fontWeight: 700, fontSize: 12, padding: '10px 10px', textAlign: a, width: w });
  return (
    <div style={{ width: 794, minHeight: 1123, background: '#fff', color: '#111', fontFamily: FONT, padding: '48px 44px 40px', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <img src="./logo-full.png" alt="Brandstro" style={{ height: 68, width: 'auto', display: 'block' }} />
        <div style={{ fontSize: 38, fontWeight: 700, color: NAVY, letterSpacing: .5 }}>QUOTATION</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 34, fontSize: 13 }}>
        <div style={{ width: 260 }}><div style={{ fontSize: 11, fontWeight: 700, color: '#777', letterSpacing: .5 }}>FROM</div>
          <div style={{ fontWeight: 700, fontSize: 15, margin: '6px 0 4px' }}>{settings.from_name || 'Brandstro'}</div>
          {lines(settings.from_lines).map((l, i) => <div key={i} style={{ lineHeight: 1.5 }}>{l}</div>)}</div>
        <div style={{ width: 230 }}><div style={{ fontSize: 11, fontWeight: 700, color: '#777', letterSpacing: .5 }}>BILL TO</div>
          <div style={{ fontWeight: 700, fontSize: 15, margin: '6px 0 4px' }}>{q.client}</div>
          {q.business && <div style={{ lineHeight: 1.5 }}>{q.business}</div>}
          {q.phone && <div style={{ lineHeight: 1.5 }}>{L.fmtPhone(q.phone) || q.phone}</div>}</div>
        <div style={{ textAlign: 'right', fontWeight: 700, fontSize: 12.5, lineHeight: 1.9 }}><div>QUOTATION NO: {q.number}</div><div>DATE: {fmtDateDMY(q.date)}</div></div>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 44, fontSize: 13.5 }}>
        <thead><tr><th style={th('left')}>DESCRIPTION</th><th style={th('center', 60)}>QTY</th><th style={th('right', 120)}>RATE (INR)</th><th style={th('right', 140)}>AMOUNT (INR)</th></tr></thead>
        <tbody>{q.items.map((i, k) => (
          <tr key={k} style={{ verticalAlign: 'top' }}>
            <td style={{ padding: '16px 10px 4px' }}><div>{i.desc}</div>{i.detail && <div style={{ fontSize: 9.5, color: '#666', marginTop: 3, lineHeight: 1.35 }}>{i.detail}</div>}</td>
            <td style={{ padding: '16px 10px 4px', textAlign: 'center' }}>{i.qty}</td>
            <td style={{ padding: '16px 10px 4px', textAlign: 'right' }}>{fmtMoney(i.rate)}</td>
            <td style={{ padding: '16px 10px 4px', textAlign: 'right' }}>{fmtMoney(i.qty * i.rate)}</td></tr>))}</tbody>
      </table>
      <div style={{ borderTop: '2px dotted #bbb', marginTop: 18 }} />
      <div style={{ width: 300, marginLeft: 'auto', marginTop: 12, fontSize: 13, color: '#666' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 10px' }}><span>Subtotal</span><span>₹{fmtMoney(t.sub)}</span></div>
        {t.discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 10px' }}><span>Discount</span><span>-₹{fmtMoney(t.discount)}</span></div>}
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 10px' }}><span>Tax</span><span>₹0.00</span></div>
      </div>
      <div style={{ borderTop: `3px solid ${NAVY}`, marginTop: 14 }} />
      <div style={{ textAlign: 'right', fontWeight: 700, fontSize: 18, padding: '14px 10px 0' }}>Total ₹{fmtMoney(t.total)}</div>
      <div style={{ marginTop: 34, fontWeight: 700, fontSize: 13.5, color: ORANGE }}>PAYMENT STATUS: PENDING</div>
      <div style={{ marginTop: 20, fontSize: 12, color: '#888', lineHeight: 1.6 }}>{lines(settings.thanks).map((l, i) => <div key={i}>{l}</div>)}</div>
      {q.notes && <div style={{ marginTop: 16, fontSize: 12, color: '#333', lineHeight: 1.5 }}><b>Notes:</b> {q.notes}</div>}
      <div style={{ marginTop: 34, fontWeight: 700, fontSize: 14 }}>{settings.payment_title || 'Payment Details'}</div>
      <div style={{ marginTop: 12, fontSize: 12.5 }}>{pay.map(([a, b], i) => <div key={i} style={{ display: 'flex', marginBottom: 6, lineHeight: 1.4 }}><div style={{ width: 150, fontWeight: 700 }}>{a}</div><div>{b}</div></div>)}</div>
      <div style={{ marginTop: 22, fontSize: 12.5 }}>{settings.footer}</div>
    </div>
  );
}

// ---------------------------------------------------------------- PDF
export async function makePdf(node, title) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const canvas = await html2canvas(node, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
  const pageHpx = Math.floor(canvas.width * ph / pw);
  if (canvas.height > pageHpx && canvas.height <= pageHpx * 1.2 && !node.querySelector('[data-blk]')) {   // slight overflow: shrink to one page
    const k = pageHpx / canvas.height; pdf.addImage(canvas.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, pw * k, ph);
    pdf.setProperties({ title }); return pdf.output('blob');
  }
  // optional: elements marked data-blk are never cut in half across pages
  const nr = node.getBoundingClientRect(), ratio = (nr.width / node.offsetWidth) || 1, sf = canvas.width / node.offsetWidth;
  const blks = [...node.querySelectorAll('[data-blk]')].map(e => (e.getBoundingClientRect().bottom - nr.top) / ratio * sf);
  for (let y = 0, n = 0; y < canvas.height - 2;) {
    let cut = Math.min(y + pageHpx, canvas.height);
    if (blks.length && y + pageHpx < canvas.height - 2) { const ok = blks.filter(b => b > y + pageHpx * 0.4 && b <= y + pageHpx); if (ok.length) cut = Math.max(...ok); }
    const h = Math.max(1, Math.round(cut - y)), part = document.createElement('canvas');
    part.width = canvas.width; part.height = h;
    const ctx = part.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, part.width, h); ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    if (n) pdf.addPage();
    pdf.addImage(part.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, pw, h * pw / canvas.width);
    y += h; n++;
  }
  pdf.setProperties({ title });
  return pdf.output('blob');
}
const fileName = q => `Brandstro-Quotation-${q.number}-${String(q.client).replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')}.pdf`;

// ---------------------------------------------------------------- Quotes page (Sales / Owner)
export function QuotesView({ role, profile, data, say, reload, qPrefill, clearPrefill }) {
  const [base, setBase] = useState(null);
  const [f, setF] = useState({ client: '', business: '', phone: '', lead: null });
  const [prompt, setPrompt] = useState(''), [items, setItems] = useState([]), [discount, setDiscount] = useState(''), [notes, setNotes] = useState(''), [warn, setWarn] = useState([]);
  const [saved, setSaved] = useState(null), [busy, setBusy] = useState(false), [pdfBusy, setPdfBusy] = useState(false);
  const pdfRef = useRef(null), prevRef = useRef(null), [scale, setScale] = useState(0.45);
  const loadBase = () => api.loadQuoteBase().then(setBase).catch(e => say(e.message));
  useEffect(() => { loadBase(); }, []);   // eslint-disable-line
  useEffect(() => {
    const f2 = () => { if (prevRef.current) setScale(Math.min(1, prevRef.current.clientWidth / 794)); };
    f2(); window.addEventListener('resize', f2); return () => window.removeEventListener('resize', f2);
  }, [saved]);

  const build = (text, prices) => {
    const r = parseRequest(text, prices || base.prices);
    setItems(r.items); setWarn(r.warnings);
    const sub = r.items.reduce((a, i) => a + i.qty * i.rate, 0);
    setDiscount(r.discountPct ? String(Math.round(sub * r.discountPct / 100)) : r.discount ? String(r.discount) : '');
    if (r.phone) setF(x => ({ ...x, phone: x.phone || r.phone }));
  };
  // coming from a lead: fill the client and build the first draft from what they asked for
  useEffect(() => {
    if (!qPrefill || !base) return;
    const l = qPrefill;
    setSaved(null); setF({ client: l.name && l.name !== '(no name)' ? l.name : '', business: l.brand || '', phone: l.phone || '', lead: l.id });
    const txt = [l.service, l.requirement].filter(Boolean).join(' . '); setPrompt(txt); build(txt, base.prices); clearPrefill();
  }, [qPrefill, base]);   // eslint-disable-line

  const tot = useMemo(() => quoteTotals(items, discount), [items, discount]);
  const setItem = (i, k, v) => setItems(a => a.map((x, j) => j === i ? { ...x, [k]: v } : x));
  const addFromList = key => { const p = base.prices.find(x => x.key === key); if (p) setItems(a => [...a, { key: p.key, desc: p.name, detail: p.detail, qty: 1, rate: Number(p.price) }]); };
  const valid = f.client.trim() && items.length && items.every(i => i.desc.trim() && Number(i.qty) > 0 && Number(i.rate) >= 0);

  const create = async () => {
    setBusy(true);
    try {
      const r = await api.createQuote({ ...f, items, discount: tot.discount, notes });
      setSaved({ number: r.number, date: r.date, client: f.client.trim(), business: f.business, phone: f.phone, items: items.map(i => ({ ...i, qty: Number(i.qty), rate: Number(i.rate) })), discount: tot.discount, notes });
      loadBase(); reload();
    } catch (e) { say(e.message); } finally { setBusy(false); }
  };
  const reset = () => { setSaved(null); setF({ client: '', business: '', phone: '', lead: null }); setPrompt(''); setItems([]); setDiscount(''); setNotes(''); setWarn([]); };
  const buildPdf = async () => {
    const blob = await makePdf(pdfRef.current, `Brandstro Quotation - ${saved.client}`);
    return { blob, file: new File([blob], fileName(saved), { type: 'application/pdf' }) };
  };
  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const { blob, file } = await buildPdf();
      const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      say('PDF downloaded');
    } catch (e) { say('Could not make the PDF: ' + e.message); } finally { setPdfBusy(false); }
  };
  // iPad/iPhone Safari only allows sharing straight after a tap, so the PDF is prepared in advance
  const pre = useRef({ key: null, r: null }), [, setPreTick] = useState(0);
  useEffect(() => {
    if (!saved) { pre.current = { key: null, r: null }; return; }
    let dead = false; pre.current = { key: saved.number, r: null }; setPreTick(n => n + 1);
    const t = setTimeout(async () => { try { const r = await buildPdf(); if (!dead) { pre.current = { key: saved.number, r }; setPreTick(n => n + 1); } } catch (e) { /* ignore */ } }, 900);
    return () => { dead = true; clearTimeout(t); };
  }, [saved]);   // eslint-disable-line
  const shareText = () => `Hi ${saved.client}, please find your quotation ${saved.number} from Brandstro attached as a PDF. Kindly check the PDF and let us know if you have any questions. Thank you!`;
  const saveBlob = (blob, name) => { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); };
  const sharePdf = toWa => {
    const r = pre.current.key === saved.number ? pre.current.r : null;
    if (!r) { say('Getting the PDF ready... tap again in a second.'); return; }
    const text = shareText();
    if (navigator.canShare && navigator.canShare({ files: [r.file] })) {
      navigator.share({ files: [r.file], text, title: r.file.name }).catch(e => { if (!e || e.name !== 'AbortError') { saveBlob(r.blob, r.file.name); say('Sharing was blocked, so the PDF was downloaded. Attach it in WhatsApp.'); } });
    } else {
      saveBlob(r.blob, r.file.name);
      const wa = toa(); if (toWa && wa) window.open(wa, '_blank');
      say('PDF downloaded. Attach it in WhatsApp (the message is ready).');
    }
  };
  const toa = () => L.waLink(saved.phone, shareText());
  const open = row => setSaved({ number: row.number, date: row.quote_date, client: row.client, business: row.business || row.brand, phone: row.phone, items: row.items, discount: Number(row.discount), notes: row.notes });

  if (!base) return <div id="load">Loading...</div>;

  if (saved) {
    const st = quoteTotals(saved.items, saved.discount);
    const wa = L.waLink(saved.phone, `Hi ${saved.client}, here is your quotation ${saved.number} from Brandstro. Total: Rs ${fmtMoney(st.total)}. I am sending the PDF now.`);
    return (
      <div className="dash quotes">
        <div className="box qdone"><b>Quotation {saved.number} is ready</b><div className="fine">{saved.client} · ₹{fmtMoney(st.total)}</div>
          <div className="qbtns">
            <button className="btn save" disabled={pdfBusy} onClick={downloadPdf}>{pdfBusy ? 'Making PDF...' : 'Download PDF'}</button>
            <button className="btn upd" disabled={pdfBusy} onClick={() => sharePdf(false)}>Share PDF</button>
            {wa && <button className="btn wa" disabled={pdfBusy} onClick={() => sharePdf(true)}>WhatsApp client (with PDF)</button>}
            <button className="btn ghost" onClick={reset}>New quotation</button>
          </div></div>
        <div className="qprev" ref={prevRef} style={{ height: 1123 * scale }}><div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: 794 }}><QuoteDoc q={saved} settings={base.settings} /></div></div>
        <div style={{ position: 'fixed', left: -10000, top: 0 }}><div ref={pdfRef}><QuoteDoc q={saved} settings={base.settings} /></div></div>
      </div>
    );
  }
  return (
    <div className="dash quotes">
      <div className="box">
        <h4 className="qh">Client</h4>
        <Field label="Client name"><input type="text" value={f.client} onChange={e => setF({ ...f, client: e.target.value })} placeholder="e.g. Abhishek" /></Field>
        <div className="two"><Field label="Business (optional)"><input type="text" value={f.business} onChange={e => setF({ ...f, business: e.target.value })} placeholder="e.g. Real Estate" /></Field>
          <Field label="Phone (optional)"><input type="tel" inputMode="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} placeholder="9876543210" /></Field></div>
      </div>
      <div className="box">
        <h4 className="qh">What does the client want?</h4>
        <textarea rows={3} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={'Type it like a message, e.g.\nlogo, brand name selection, 3 labels and 2 variants, 10% discount'} />
        <button className="btn upd" style={{ width: '100%', marginTop: 10 }} disabled={!prompt.trim()} onClick={() => build(prompt)}>Build quotation items</button>
        <div className="fine">Understands: logo, brand identity, tagline, brand name, brochure (pages), label, packaging, T-shirt, business card, "variants", "for 6000" (custom price), "10% discount".</div>
        {warn.map((w, i) => <div className="warnbox" key={i}>{w}</div>)}
      </div>
      <div className="box">
        <h4 className="qh">Items</h4>
        {!items.length && <div className="fine">No items yet. Build them from the message above, or add from the price list.</div>}
        {items.map((i, k) => (
          <div className="qitem" key={k}>
            <div className="qtop"><input type="text" className="qdesc" value={i.desc} onChange={e => setItem(k, 'desc', e.target.value)} /><button className="qx" aria-label="Remove" onClick={() => setItems(a => a.filter((_, j) => j !== k))}>×</button></div>
            <div className="qnums"><label>Qty<input type="number" inputMode="numeric" min="1" value={i.qty} onChange={e => setItem(k, 'qty', e.target.value)} /></label>
              <label>Rate (₹)<input type="number" inputMode="numeric" min="0" value={i.rate} onChange={e => setItem(k, 'rate', e.target.value)} /></label>
              <div className="qamt"><span>Amount</span><b>₹{fmtMoney((Number(i.qty) || 0) * (Number(i.rate) || 0))}</b></div></div>
            {i.listRate != null && Number(i.rate) !== i.listRate && <div className="fine">List price ₹{fmtMoney(i.listRate)}; you changed it.</div>}
          </div>))}
        <select value="" onChange={e => { if (e.target.value === '_custom') setItems(a => [...a, { desc: '', detail: '', qty: 1, rate: 0 }]); else if (e.target.value) addFromList(e.target.value); }}>
          <option value="">+ Add item from price list</option>{base.prices.map(p => <option key={p.key} value={p.key}>{p.name} - ₹{fmtMoney(p.price)}</option>)}<option value="_custom">Custom item...</option></select>
        <div className="two" style={{ marginTop: 12 }}><Field label="Discount (₹)"><input type="number" inputMode="numeric" min="0" value={discount} onChange={e => setDiscount(e.target.value)} /></Field>
          <Field label="Note on quotation (optional)"><input type="text" value={notes} onChange={e => setNotes(e.target.value)} /></Field></div>
        <div className="qtot"><div><span>Subtotal</span><b>₹{fmtMoney(tot.sub)}</b></div>{tot.discount > 0 && <div><span>Discount</span><b>-₹{fmtMoney(tot.discount)}</b></div>}<div className="g"><span>Total</span><b>₹{fmtMoney(tot.total)}</b></div></div>
        <button className="btn save" disabled={!valid || busy} onClick={create}>{busy ? 'Creating...' : 'Create quotation'}</button>
        <div className="fine">Creating gives it the next quotation number and today's date.</div>
      </div>
      <h2>Past quotations</h2>
      <div className="box">
        {!base.quotes.length && <div className="fine">No quotations yet.</div>}
        {base.quotes.slice(0, 40).map(r => <div className="att tap" key={r.id} onClick={() => open(r)}><div><b>{r.number} · {r.client}</b><small>{fmtDateDMY(r.quote_date)}{r.business ? ' · ' + r.business : ''}</small></div><b>₹{fmtMoney(r.total)}</b></div>)}
      </div>
    </div>
  );
}
