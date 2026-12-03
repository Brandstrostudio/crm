// Founder: lead follow-up tiles and the "Download statistics PDF" report (numbers come from the database, owner only).
import React, { useEffect, useState } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon } from './ui.jsx';
import { monthLabel, shiftMonth } from './monthly.jsx';

const STAGE = { brief: 'Brief', direction: 'Direction', concepts: 'Concepts', withclient: 'With client', revisions: 'Revisions', payment: 'Final payment', delivered: 'Delivered', closed: 'Closed', hold: 'On hold', cancelled: 'Cancelled' };
const rs = n => 'Rs ' + L.inr(n).replace('₹', '');   // the PDF font has no rupee sign

export function OwnerLeadTiles({ setTab }) {
  const [s, setS] = useState(null);
  useEffect(() => { api.ownerStats().then(setS).catch(() => setS(null)); }, []);
  const t = (label, n, tab, ic, urgent) => <button key={label} className={'tile wk-tile' + (urgent && n ? ' urgent' : '')} onClick={() => setTab(tab)}><div className="ic"><Icon n={ic} /></div><b>{s ? n : '…'}</b><span>{label}</span></button>;
  return (
    <div className="tiles wk-tiles">
      {t('Leads not called yet', s && s.leads.not_called, 'leads', 'phone', true)}
      {t('No WhatsApp sent yet', s && s.leads.no_whatsapp, 'leads', 'chat', true)}
      {t('Quotes with no reply (3+ days)', s && s.leads.quote_no_reply, 'leads', 'doc', true)}
      {t('New projects this month', s && s.projects.new, 'projects', 'plus')}
      {t('Active projects', s && s.projects.active, 'projects', 'list')}
      {t('Need a designer', s && s.projects.unassigned, 'assign', 'users', true)}
    </div>
  );
}

export function StatsPdfButton({ today, say }) {
  const first = today.slice(0, 8) + '01';
  const [month, setMonth] = useState(first), [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const to = shiftMonth(month, 1) > today ? today : L.addDaysYmd(shiftMonth(month, 1), -1);
      const s = await api.ownerStats(month, to);
      await makePdf(s, monthLabel(month));
    } catch (e) { say(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="pdfbar">
      <select value={month} onChange={e => setMonth(e.target.value)} aria-label="Report month">
        {Array.from({ length: 12 }, (_, i) => shiftMonth(first, -i)).map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
      </select>
      <button className="cta" disabled={busy} onClick={go}><Icon n="doc" /><span>{busy ? 'Making PDF…' : 'Download statistics PDF'}</span></button>
    </div>
  );
}

async function makePdf(s, period) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), M = 44;
  let y = 0, page = 1;
  const gen = new Date(s.generated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const header = () => {
    pdf.setFillColor(26, 20, 80); pdf.rect(0, 0, W, 70, 'F');
    pdf.setTextColor(217, 242, 0); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(18); pdf.text('Brandstro', M, 42);
    pdf.setTextColor(255, 255, 255); pdf.setFontSize(11); pdf.setFont('helvetica', 'normal'); pdf.text(`Company statistics · ${period}`, W - M, 42, { align: 'right' });
    pdf.setTextColor(28, 26, 58); y = 100;
  };
  const footer = () => { pdf.setFontSize(8.5); pdf.setTextColor(110, 108, 140); pdf.text(`Generated ${gen} IST · ${s.from} to ${s.to} · Founder only, do not share`, M, H - 24); pdf.text(`Page ${page}`, W - M, H - 24, { align: 'right' }); pdf.setTextColor(28, 26, 58); };
  const need = h => { if (y + h > H - 50) { footer(); pdf.addPage(); page++; header(); } };
  const h2 = t => { need(40); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13); pdf.text(t, M, y); y += 8; pdf.setDrawColor(230, 230, 243); pdf.line(M, y, W - M, y); y += 18; pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10.5); };
  const row = (k, v, note) => { need(18); pdf.text(k, M, y); pdf.setFont('helvetica', 'bold'); pdf.text(String(v), W - M - 120, y, { align: 'right' }); pdf.setFont('helvetica', 'normal'); if (note) { pdf.setTextColor(110, 108, 140); pdf.setFontSize(9); pdf.text(note, W - M - 110, y); pdf.setFontSize(10.5); pdf.setTextColor(28, 26, 58); } y += 18; };
  header();
  h2('Projects');
  row('New projects', s.projects.new, `value ${rs(s.projects.new_value)}`);
  row('Completed (moved to Delivered / Closed)', s.projects.delivered);
  row('Active now', s.projects.active);
  row('Waiting for the discovery call', s.projects.discovery_pending);
  row('Active, no designer yet', s.projects.unassigned);
  y += 6; h2('Projects by stage (now)');
  Object.keys(STAGE).forEach(k => row(STAGE[k], s.projects.by_stage[k] || 0));
  y += 6; h2('Money');
  row('Collected in the period', rs(s.money.collected));
  row('Still to collect (all projects, excluding cancelled)', rs(s.money.outstanding));
  y += 6; h2('Leads and sales');
  row('Leads received', s.leads.received); row('Quotations made', s.leads.quotes); row('Deals won', s.leads.won); row('Leads lost', s.leads.lost);
  row('Open leads never called', s.leads.not_called, 'now'); row('Open leads with no WhatsApp', s.leads.no_whatsapp, 'now'); row('Quotes with no reply for 3+ days', s.leads.quote_no_reply, 'now');
  y += 6; h2('Daily reporting');
  const pct = s.reporting.checkins_due ? Math.round(s.reporting.checkins_submitted / s.reporting.checkins_due * 100) + '%' : 'n/a';
  row('Designer check-ins submitted', `${s.reporting.checkins_submitted} / ${s.reporting.checkins_due}`, pct);
  row('Submitted on time', s.reporting.checkins_on_time);
  row('Team Lead reports submitted', s.reporting.team_reports);
  y += 6; h2('Completed projects by designer');
  if (!s.designers.length) row('No completed projects in this period', '');
  s.designers.forEach(d => row(d.name, d.completed));
  y += 10; need(60); pdf.setFontSize(8.5); pdf.setTextColor(110, 108, 140);
  pdf.text(pdf.splitTextToSize('Definitions: Completed = a project moved to Delivered or Closed in the period. Collected = payments entered in the CRM in the period. Still to collect = agreed total minus payments entered, for all non-cancelled projects (imported projects may lack old payment entries). Check-ins due = 2 per designer per working day, excluding holidays and leave.', W - 2 * M), M, y);
  footer();
  pdf.save(`Brandstro-statistics-${s.from}-to-${s.to}.pdf`);
}
