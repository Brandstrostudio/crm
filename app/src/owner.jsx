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

// Founder report: any date range ("from – to"), all KPIs, risk summary and suggestions worked out from the numbers.
export function StatsPdfButton({ today, say, projects }) {
  const first = today.slice(0, 8) + '01';
  const [from, setFrom] = useState(first), [to, setTo] = useState(today), [busy, setBusy] = useState(false);
  const preset = k => {
    if (k === 'month') { setFrom(first); setTo(today); }
    if (k === 'last') { const f = shiftMonth(first, -1); setFrom(f); setTo(L.addDaysYmd(first, -1)); }
    if (k === 'q') { setFrom(shiftMonth(first, -2)); setTo(today); }
    if (k === 'year') { setFrom(today.slice(0, 5) + '01-01'); setTo(today); }
  };
  const go = async () => {
    setBusy(true);
    try { const s = await api.ownerStats(from, to); await makePdf(s, `${L.fmtDay(from)} – ${L.fmtDay(to)}`, projects || []); }
    catch (e) { say(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="pdfbar">
      <select defaultValue="" onChange={e => { preset(e.target.value); e.target.value = ''; }} aria-label="Quick dates"><option value="" disabled>Quick dates</option><option value="month">This month</option><option value="last">Last month</option><option value="q">Last 3 months</option><option value="year">This year</option></select>
      <input type="date" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} aria-label="From" />
      <input type="date" value={to} min={from} max={today} onChange={e => e.target.value && setTo(e.target.value)} aria-label="To" />
      <button className="cta" disabled={busy || to < from} onClick={go}><Icon n="doc" /><span>{busy ? 'Making PDF…' : 'Download founder report'}</span></button>
    </div>
  );
}

// suggestions from simple, visible rules (no guessing): each one names the number it comes from
export function insightsOf(s) {
  const out = [], m = s.money, p = s.projects, l = s.leads, r = s.reporting;
  const conv = l.received ? Math.round(l.won / l.received * 100) : null;
  const income = Number(m.collected) + Number(m.other_income), profit = income - Number(m.expenses);
  const ob = s.onboarded, ag = s.ageing;
  if (ob && ob.pending > 0) out.push(`${rs(ob.pending)} is still pending on ${ob.with_pending} project(s) onboarded in this period (${ob.collected_pct ?? 0}% of their value is paid).`);
  if (ob && ob.no_advance > 0) out.push(`${ob.no_advance} project(s) started with no payment at all. Take the advance before Day 1.`);
  if (ob && ob.advance_pct !== null && ob.count >= 3 && ob.advance_pct < 50) out.push(`Advance at the start averaged ${ob.advance_pct}% of the value. Asking for 50% up front protects cash flow.`);
  if (ag && ag.d61_90.amount + ag.d90.amount > 0) out.push(`${rs(ag.d61_90.amount + ag.d90.amount)} has been pending for more than 60 days (${ag.d61_90.n + ag.d90.n} project(s)). Old balances get harder to collect every week.`);
  if (ag && ag.delivered_unpaid.amount > 0) out.push(`${rs(ag.delivered_unpaid.amount)} is pending on ${ag.delivered_unpaid.n} project(s) already delivered.`);
  if (l.not_called > 0) out.push(`${l.not_called} open leads were never called. Calling new leads within the first hour is the cheapest way to win more deals.`);
  if (l.quote_no_reply > 0) out.push(`${l.quote_no_reply} quotations have had no reply for 3+ days. A follow-up round this week (call + WhatsApp) can recover some of them.`);
  if (conv !== null && l.received >= 10 && conv < 15) out.push(`Only ${conv}% of leads became deals (${l.won} of ${l.received}). Check which source sends the best leads and spend ads money there.`);
  if (Number(m.outstanding) > Number(m.collected) && Number(m.outstanding) > 0) out.push(`${rs(m.outstanding)} is still to collect, more than was collected in this period. Ask for the balance before final files go out, and follow up "Final payment" projects first.`);
  if (income > 0 && Number(m.expenses) / income > 0.7) out.push(`Expenses were ${Math.round(Number(m.expenses) / income * 100)}% of money received. Look at the biggest expense lines below before adding new costs.`);
  if (profit > 0) out.push(`Money left after expenses: ${rs(profit)}. Keep part of it as a reserve for slow months.`);
  if (p.late_now > 0) out.push(`${p.late_now} projects are late right now. Ask the Team Leads for a new date on each one today.`);
  if (p.client_deadline_missed > 0) out.push(`${p.client_deadline_missed} projects missed the date promised to the client. Late delivery hurts referrals the most.`);
  if (p.unassigned > 0) out.push(`${p.unassigned} projects have no designer yet. Work cannot start until the Creative Head assigns them.`);
  if (p.discovery_pending > 3) out.push(`${p.discovery_pending} clients are waiting for their discovery call. Each waiting day pushes delivery out.`);
  if (p.avg_days_to_deliver && p.avg_days_to_deliver > 14) out.push(`Average time to deliver was ${p.avg_days_to_deliver} days. The plan is 7 days for a logo and 12 for a package: find where projects wait.`);
  if (r.checkins_due > 0 && r.checkins_submitted / r.checkins_due < 0.8) out.push(`Designers sent ${Math.round(r.checkins_submitted / r.checkins_due * 100)}% of their daily check-ins. Below 80% the dashboard is guessing; ask the Team Leads to follow up.`);
  const weeks = Math.max(1, Math.round(s.days / 7));
  if (s.days >= 7 && r.trainings < weeks) out.push(`${r.trainings} trainings were held in about ${weeks} weeks (target: 1 a week).`);
  if (r.reviews_returned > r.reviews_accepted && r.reviews_returned > 2) out.push(`More work was sent back (${r.reviews_returned}) than accepted (${r.reviews_accepted}) at review. A short training on the common mistakes would help.`);
  if (s.designers.length) out.push(`Top designer this period: ${s.designers[0].name} (${s.designers[0].completed} completed). A personal word from you goes a long way.`);
  if (!out.length) out.push('Nothing needs attention from these numbers. Keep the same rhythm.');
  return out;
}

async function makePdf(s, period, projects) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), M = 44;
  let y = 0, page = 1;
  const gen = new Date(s.generated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const ink = () => pdf.setTextColor(28, 26, 58), grey = () => pdf.setTextColor(110, 108, 140);
  const header = () => {
    pdf.setFillColor(26, 20, 80); pdf.rect(0, 0, W, 70, 'F');
    pdf.setTextColor(217, 242, 0); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(18); pdf.text('Brandstro', M, 42);
    pdf.setTextColor(255, 255, 255); pdf.setFontSize(11); pdf.setFont('helvetica', 'normal'); pdf.text(`Founder report · ${period}`, W - M, 42, { align: 'right' });
    ink(); y = 100;
  };
  const footer = () => { pdf.setFontSize(8.5); grey(); pdf.text(`Generated ${gen} IST · ${s.from} to ${s.to} · Founder only, do not share`, M, H - 24); pdf.text(`Page ${page}`, W - M, H - 24, { align: 'right' }); ink(); };
  const need = h => { if (y + h > H - 50) { footer(); pdf.addPage(); page++; header(); } };
  const h2 = t => { need(44); y += 4; pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13); pdf.text(t, M, y); y += 8; pdf.setDrawColor(230, 230, 243); pdf.line(M, y, W - M, y); y += 18; pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10.5); };
  const row = (k, v, note) => { need(18); pdf.text(String(k), M, y); pdf.setFont('helvetica', 'bold'); pdf.text(String(v), W - M - 120, y, { align: 'right' }); pdf.setFont('helvetica', 'normal'); if (note) { grey(); pdf.setFontSize(9); pdf.text(String(note), W - M - 110, y); pdf.setFontSize(10.5); ink(); } y += 18; };
  const para = (t, bullet) => { const lines = pdf.splitTextToSize(t, W - 2 * M - (bullet ? 14 : 0)); need(lines.length * 14 + 4); if (bullet) pdf.text('•', M, y); pdf.text(lines, M + (bullet ? 14 : 0), y); y += lines.length * 14 + 4; };
  const m = s.money, p = s.projects, l = s.leads, r = s.reporting;
  const income = Number(m.collected) + Number(m.other_income), profit = income - Number(m.expenses);
  const conv = l.received ? Math.round(l.won / l.received * 100) + '%' : 'n/a';
  const ckPct = r.checkins_due ? Math.round(r.checkins_submitted / r.checkins_due * 100) + '%' : 'n/a';
  header();
  // key numbers as boxes
  const kpis = [['Collected', rs(m.collected)], ['Money left after expenses', rs(profit)], ['Still to collect', rs(m.outstanding)], ['New projects', `${p.new} (${rs(p.new_value)})`], ['Completed', `${p.delivered} (${rs(p.delivered_value)})`], ['Lead to deal', conv], ['Check-ins sent', ckPct], ['Late now', p.late_now]];
  const bw = (W - 2 * M - 3 * 10) / 4;
  if (s.onboarded) kpis.splice(3, 1, ['Onboarded', `${s.onboarded.count} (${rs(s.onboarded.value)})`]);
  kpis.forEach((k, i) => { const x = M + (i % 4) * (bw + 10), yy = y + Math.floor(i / 4) * 62; pdf.setFillColor(243, 242, 252); pdf.roundedRect(x, yy, bw, 52, 8, 8, 'F'); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12.5); pdf.text(String(k[1]), x + 10, yy + 22, { maxWidth: bw - 16 }); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5); grey(); pdf.text(k[0], x + 10, yy + 40); ink(); });
  y += 2 * 62 + 10; pdf.setFontSize(10.5);
  h2('What to do next (from these numbers)');
  insightsOf(s).forEach(t => para(t, true));
  h2('Money');
  row('Client payments received', rs(m.collected)); row('Other cash in (cash book)', rs(m.other_income)); row('Expenses (cash book)', rs(m.expenses)); row('of which salaries', rs(m.salaries));
  row('Money left (in − out)', rs(profit)); row('Still to collect (all open projects)', rs(m.outstanding), 'now'); row('Collected since the CRM started', rs(m.collected_all_time));
  Object.entries(m.expense_by_category || {}).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => row('   ' + k, rs(v)));
  h2('Projects');
  row('New projects', p.new, `value ${rs(p.new_value)}`); row('Completed (Delivered / Closed)', p.delivered, `value ${rs(p.delivered_value)}`);
  row('Average days to deliver', p.avg_days_to_deliver ?? 'n/a'); row('Cancelled', p.cancelled);
  row('Active now', p.active, 'now'); row('Urgent now', p.urgent, 'now'); row('Late now', p.late_now, 'now'); row('Client deadline passed, not delivered', p.client_deadline_missed, 'now');
  row('Waiting for the discovery call', p.discovery_pending, 'now'); row('Active, no designer yet', p.unassigned, 'now'); row('Delete requests waiting for you', s.pending_deletes, 'now');
  if (s.onboarded) {
    const ob = s.onboarded, ag = s.ageing;
    h2('Projects onboarded in the period (Day 1 in the period)');
    row('Projects onboarded', ob.count, `value ${rs(ob.value)}`); row('Average project value', ob.avg_value ? rs(ob.avg_value) : 'n/a');
    row('Advance taken at the start', rs(ob.advance), ob.advance_pct !== null ? ob.advance_pct + '% of value' : '');
    row('Paid so far on them', rs(ob.paid), ob.collected_pct !== null ? ob.collected_pct + '% of value' : '');
    row('Balance still pending on them', rs(ob.pending), `${ob.with_pending} project(s)`);
    row('Fully paid', `${ob.fully_paid} / ${ob.count - ob.cancelled}`); row('Started with no payment', ob.no_advance);
    row('Delivered', ob.delivered, ob.delivered_unpaid ? `${ob.delivered_unpaid} with balance open` : ''); row('Still in progress', ob.in_progress);
    row('Delivered on time (client deadline)', ob.with_deadline ? `${ob.on_time} / ${ob.with_deadline}` : 'n/a'); row('Cancelled', ob.cancelled, ob.cancelled ? rs(ob.cancelled_value) : '');
    Object.entries(ob.by_service || {}).sort((a, b) => b[1].n - a[1].n).forEach(([k, v]) => row('   ' + k, v.n, `${rs(v.value)} · pending ${rs(v.pending)}`));
    Object.entries(ob.by_source || {}).sort((a, b) => b[1].n - a[1].n).forEach(([k, v]) => row('   from ' + k, v.n, rs(v.value)));
    if (ag) { h2('All pending balances by age (now)');
      [['0-30 days', ag.d0_30], ['31-60 days', ag.d31_60], ['61-90 days', ag.d61_90], ['Over 90 days', ag.d90]].forEach(([k, b]) => row(k, rs(b.amount), `${b.n} project(s)`));
      row('Total pending', rs(ag.total), `${ag.count} project(s)`); row('of which already delivered', rs(ag.delivered_unpaid.amount), `${ag.delivered_unpaid.n} project(s)`); }
  }
  h2('Projects by stage (now)');
  Object.keys(STAGE).forEach(k => row(STAGE[k], p.by_stage[k] || 0));
  const live = projects.filter(x => !['done', 'off'].includes(x.st.state) && x.risk);
  const band = b => live.filter(x => x.risk.band === b).length;
  h2('Risk (now)');
  row('Critical', band('Critical')); row('High', band('High')); row('Watch', band('Watch')); row('Low', band('Low'));
  live.filter(x => ['Critical', 'High'].includes(x.risk.band)).sort((a, b) => b.risk.score - a.risk.score).slice(0, 8)
    .forEach(x => para(`${x.client} (${x.code}) - ${x.risk.band}: ${(x.risk.reasons[0] || {}).text || ''}. Next: ${(x.risk.reasons[0] || {}).who || ''}, ${(x.risk.reasons[0] || {}).next || ''}`, true));
  h2('Leads and sales');
  row('Leads received', l.received); row('Quotations made', l.quotes, `value ${rs(l.quotes_value)}`); row('Deals won', l.won, `value ${rs(l.won_value)}`); row('Leads lost', l.lost); row('Lead to deal', conv);
  row('Open leads never called', l.not_called, 'now'); row('Open leads with no WhatsApp', l.no_whatsapp, 'now'); row('Quotes with no reply for 3+ days', l.quote_no_reply, 'now');
  h2('Team and reporting');
  row('Designer check-ins sent', `${r.checkins_submitted} / ${r.checkins_due}`, ckPct); row('Sent on time', r.checkins_on_time);
  row('Team Lead reports', r.team_reports); row('Trainings held', r.trainings, `target 1 a week`); row('Work accepted at review', r.reviews_accepted); row('Work sent back at review', r.reviews_returned);
  h2('Completed projects by designer');
  if (!s.designers.length) row('No completed projects in this period', '');
  s.designers.forEach(d => row(d.name, d.completed));
  y += 10; need(60); pdf.setFontSize(8.5); grey();
  pdf.text(pdf.splitTextToSize('Definitions: Completed = moved to Delivered or Closed in the period. Collected = client payments entered in the CRM in the period. Money left = client payments + other cash in − cash-book expenses (expenses not entered in the cash book are not counted). Still to collect = agreed total minus payments entered, all open projects. Risk = rules on deadlines, assignment, reviews, client replies and payment. "now" = the position on the day the report was made.', W - 2 * M), M, y);
  footer();
  pdf.save(`Brandstro-founder-report-${s.from}-to-${s.to}.pdf`);
}
