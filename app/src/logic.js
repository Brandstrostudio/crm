// Pure business logic (no network). Same rules as the Client Manager portal.
export const DAY_MS = 86400000;

export const ROLE_LABEL = { owner: 'Founder', crm: 'Client Manager', sales: 'Sales', head: 'Creative Team Head', lead: 'Team Lead', designer: 'Designer', hr: 'HR' };
// Job title shown to people: designers are titled by their team
export function titleOf(role, team) {
  if (role === 'designer' || role === 'lead') {
    const t = String(team || '').toLowerCase();
    if (t === 'logo') return role === 'lead' ? 'Team Lead · Brand Designers' : 'Brand Designer';
    if (t === 'packaging') return role === 'lead' ? 'Team Lead · Packaging Designers' : 'Packaging Designer';
    if (t.startsWith('r&d') || t === 'rd') return role === 'lead' ? 'R&D Head' : 'R&D & Sketch';
  }
  return ROLE_LABEL[role] || role;
}
export const SERVICES = ['Logo', 'Brand Identity Package', 'Packaging', 'Label design', 'Brochure', 'Visiting card', 'T-shirt', 'Other'];
export const LOGO_LIMITS = { concept: 3, correction: 5 };

export function ymdToDays(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS) : null;
}
export function daysToYmd(n) {
  const d = new Date(n * DAY_MS), p = x => (x < 10 ? '0' : '') + x;
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}
export const addDaysYmd = (ymd, n) => { const d = ymdToDays(ymd); return d === null ? '' : daysToYmd(d + n); };
export function fmtDay(ymd) {
  const d = ymdToDays(ymd); if (d === null) return '';
  const dt = new Date(d * DAY_MS);
  const W = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${W[dt.getUTCDay()]} ${dt.getUTCDate()} ${M[dt.getUTCMonth()]}`;
}
// Today in India (UTC+5:30), as YYYY-MM-DD, whatever the phone's own time zone is.
export function todayIST(now = Date.now()) { return daysToYmd(Math.floor((now + 19800000) / DAY_MS)); }
export const dayNumber = (startYmd, todayYmd) => {
  const a = ymdToDays(startYmd), b = ymdToDays(todayYmd);
  return a === null || b === null ? 0 : Math.max(0, b - a + 1);
};

export function inr(n) {
  n = Math.round(Number(n) || 0);
  const neg = n < 0 ? '-' : ''; let s = String(Math.abs(n));
  if (s.length > 3) { const last3 = s.slice(-3), rest = s.slice(0, -3); s = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3; }
  return neg + '₹' + s;
}

export function normalizePhone(raw) {
  if (raw === null || raw === undefined) return '';
  const digits = String(raw).trim().replace(/\.0+$/, '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return /^[6-9]/.test(digits) ? '91' + digits : '';
  if (digits.length === 11 && digits[0] === '0') { const r = digits.slice(1); return /^[6-9]/.test(r) ? '91' + r : ''; }
  return digits.length >= 11 && digits.length <= 15 ? digits : '';
}
export const fmtPhone = p => { const n = normalizePhone(p); return n.length === 12 && n.startsWith('91') ? `+91 ${n.slice(2, 7)} ${n.slice(7)}` : (n ? '+' + n : ''); };
export const waLink = (phone, text) => { const n = normalizePhone(phone); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text || '')}` : ''; };
export const cleanText = (raw, max = 80) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const cleanBrand = raw => { const s = cleanText(raw, 60); return /https?:\/\/|www\./i.test(s) ? '' : s; };

export function categoryOf(service) {
  const s = String(service || '').toLowerCase();
  if (/identity|branding|brand book|brand package|brand kit/.test(s)) return 'package';
  if (/pack|label/.test(s)) return 'other';
  if (/logo/.test(s)) return 'logo';
  return 'other';
}

const dueOf = (def, cat) => Number(def[cat + '_due']) || 0;
export const stageByKey = (stages, key) => stages.find(s => s.key === key) || stages[0];

// stages: rows of the stages table. p: { start_date, stage, stage_since, service }
export function projectState(p, stages, todayYmd) {
  const def = stageByKey(stages, p.stage), cat = categoryOf(p.service);
  const day = dayNumber(p.start_date, todayYmd);
  const finalDue = dueOf(stageByKey(stages, 'revisions'), cat);
  const r = { day, cat, finalDue, stageName: def.name, owner: def.owner, state: 'ok', label: '', over: 0, waited: 0 };
  if (def.owner === 'Off') { r.state = 'off'; r.label = def.name; return r; }
  if (def.owner === 'Done') { r.state = 'done'; r.label = def.key === 'delivered' ? 'Delivered - review pending' : 'Closed'; return r; }
  if (def.owner === 'Client') {
    const since = p.stage_since || todayYmd;
    const waited = Math.max(0, (ymdToDays(todayYmd) || 0) - (ymdToDays(since) || 0));
    r.waited = waited;
    const what = def.key === 'payment' ? 'Waiting for payment' : 'Waiting for client';
    if (def.max_wait && waited > def.max_wait) { r.state = 'silent'; r.over = waited - def.max_wait; r.label = `${what} ${waited} days. Follow up now`; }
    else if (def.max_wait && waited === def.max_wait) { r.state = 'due'; r.label = `${what} ${waited} days. Follow up today`; }
    else { r.state = 'wait'; r.label = what + (waited ? ` ${waited} day${waited > 1 ? 's' : ''}` : ' since today'); }
    return r;
  }
  const due = dueOf(def, cat);
  if (!due) { r.label = def.name; return r; }
  if (day > due) { r.state = 'late'; r.over = day - due; r.label = `${r.over} day${r.over > 1 ? 's' : ''} late. ${def.name} was due Day ${due}`; }
  else if (day === due) { r.state = 'due'; r.label = `${def.name} due today (Day ${due})`; }
  else { const left = due - day; r.label = `${def.name} due Day ${due} (in ${left} day${left > 1 ? 's' : ''})`; }
  return r;
}

const STATE_ORDER = { late: 0, silent: 1, due: 2, ok: 3, wait: 4, done: 5, off: 6 };
export function compareProjects(a, b) {
  const d = STATE_ORDER[a.st.state] - STATE_ORDER[b.st.state];
  return d || (b.st.over - a.st.over) || (b.st.day - a.st.day);
}

// Logo revision counts against the included limits (3 concepts, 5 corrections).
export function revisionStatus(category, feedbackRows) {
  const concepts = feedbackRows.filter(f => f.kind === 'concept').length;
  const corrections = feedbackRows.filter(f => f.kind === 'correction').length;
  const capped = category === 'logo';
  const over = capped && (concepts > LOGO_LIMITS.concept || corrections > LOGO_LIMITS.correction);
  const atLimit = capped && !over && (concepts === LOGO_LIMITS.concept || corrections === LOGO_LIMITS.correction);
  return { concepts, corrections, capped, over, atLimit };
}

// ---------- WhatsApp message templates ----------
export const SUGGEST = { brief: 'welcome', direction: 'direction', concepts: 'concepts', withclient: 'reminder', revisions: 'feedback', payment: 'payment', delivered: 'delivered', closed: 'review' };
export const TEMPLATES = [
  ['welcome', 'Kick-off', 'Hi {name}, this is Brandstro 👋 Thank you, we have received your advance of {paid} for {service}{brandPart}. Your project starts now. You will get our research and creative direction by {directionDate}. To begin, please reply with anything else you want us to know about your business.'],
  ['direction', 'Direction ready', 'Hi {name}, our research and creative direction for {brandName} is ready. Please check it and reply "Approved", or tell us what you would change, so we can start the designs.'],
  ['concepts', 'Concepts ready', 'Hi {name}, the concepts for {brandName} are ready. We share them in black and white first, so you can judge the idea and structure before colour. Please tell us which one feels closest and why.'],
  ['feedback', 'Feedback received', 'Hi {name}, thank you for your feedback on {brandName}. We have noted your changes and will share the updated version soon.'],
  ['reminder', 'Gentle reminder', 'Hi {name}, a gentle reminder about {brandName}. We are waiting for your feedback to move ahead and keep your delivery date. Could you reply when you get a minute? If it is easier, tell us a time and we will call.'],
  ['payment', 'Balance payment', 'Hi {name}, your final files for {brandName} are ready. The balance of {balance} is pending. As soon as it is received we will send the final files right away. Thank you!'],
  ['delivered', 'Files delivered', 'Hi {name}, thank you for the payment. Your final files for {brandName} are attached. It was a pleasure working with you! 🙏'],
  ['review', 'Ask for review', 'Hi {name}, we hope you are happy with {brandName}. If you liked working with us, a short review would mean a lot. And if you know someone who needs branding, we would love to help them too.']
];
// v: { client, brand, service, paid, balance, start_date, stages }
export function fillTemplate(text, v) {
  const name = cleanText(v.client, 40) || 'there', brand = cleanBrand(v.brand), cat = categoryOf(v.service);
  const dayDate = key => { const d = dueOf(stageByKey(v.stages, key), cat); return d && v.start_date ? fmtDay(addDaysYmd(v.start_date, d - 1)) : 'soon'; };
  const map = {
    name, brandName: brand || 'your project', brandPart: brand ? ' for ' + brand : '', service: cleanText(v.service, 40) || 'your project',
    paid: inr(v.paid), balance: inr(v.balance), directionDate: dayDate('direction'), conceptsDate: dayDate('concepts'), finalDate: dayDate('revisions')
  };
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m)).trim();
}

// ---------- first WhatsApp message to a new lead (English, signed Brandstro) ----------
export const LEAD_TEMPLATES = {
  logo: 'Hi {name}, this is Brandstro 👋 Thanks for your enquiry about a logo{brandPart}. Quick question so we suggest the right direction: is this for a new business, or are you redesigning an existing logo? Reply here, or tell us a good time and we will call.',
  packaging: 'Hi {name}, this is Brandstro 👋 Thanks for your enquiry about packaging design{brandPart}. Quick question: what is the product, and is this a new pack or a redesign of an existing one? Reply here, or tell us a good time and we will call.',
  branding: 'Hi {name}, this is Brandstro 👋 Thanks for your enquiry about a complete brand identity{brandPart}. Quick question: is the business just starting, or already running and looking to rebrand? Reply here, or tell us a good time and we will call.',
  naming: 'Hi {name}, this is Brandstro 👋 Thanks for your enquiry about a brand name{brandPart}. Quick question: what does the business do, and who are your customers? Reply here, or tell us a good time and we will call.',
  general: 'Hi {name}, this is Brandstro 👋 Thanks for contacting us{brandPart}. Could you tell us a little about your business and what you need? Reply here, or tell us a good time and we will call.'
};
export function leadMessage(lead) {
  const s = `${lead.service} ${lead.requirement}`.toLowerCase();
  const key = /pack|label/.test(s) ? 'packaging' : /identity|branding|brand book|\ball\b/.test(s) ? 'branding' : /name|naming/.test(s) ? 'naming' : /logo/.test(s) ? 'logo' : 'general';
  const first = cleanText(lead.name, 40).split(' ')[0];
  const name = !first || /^\(?no\s*name\)?$/i.test(cleanText(lead.name, 40)) || /[^\x00-ɏ]/.test(first) ? 'there' : first;
  const brand = cleanBrand(lead.brand);
  return LEAD_TEMPLATES[key].replace('{name}', name).replace('{brandPart}', brand ? ' for ' + brand : '');
}
// Minutes-aware age of a lead for display
export function ageLabel(iso, now = Date.now()) {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${m} min`; if (m < 1440) return `${Math.floor(m / 60)} h`; return `${Math.floor(m / 1440)} d`;
}

// ---------- Brandstro Arena: lifetime XP levels (personal progress, never a job grade) ----------
// Anchors from the Arena plan; levels in between are spread evenly and rounded to 10 XP.
const LEVEL_ANCHORS = [[1, 0], [5, 500], [10, 1500], [15, 3000], [20, 5000], [25, 8000], [30, 12000]];
export const LEVEL_TITLES = [[1, 'Rookie'], [5, 'Explorer'], [10, 'Creator'], [15, 'Creative Pro'], [20, 'Master'], [25, 'Champion'], [30, 'Brandstro Legend']];
export const LEVELS = (() => {
  const out = [];
  for (let i = 0; i < LEVEL_ANCHORS.length - 1; i++) {
    const [l0, x0] = LEVEL_ANCHORS[i], [l1, x1] = LEVEL_ANCHORS[i + 1];
    for (let l = l0; l < l1; l++) out.push(l === l0 ? x0 : Math.round((x0 + (x1 - x0) * (l - l0) / (l1 - l0)) / 10) * 10);
  }
  out.push(LEVEL_ANCHORS[LEVEL_ANCHORS.length - 1][1]);
  return out;   // out[n-1] = XP needed for level n
})();
export const titleForLevel = lv => LEVEL_TITLES.reduce((t, [l, name]) => (lv >= l ? name : t), 'Rookie');
// Level 30 is the top for now: XP keeps counting, the title stays.
export function levelOf(xp) {
  const x = Math.max(0, Number(xp) || 0);
  let lv = 1; while (lv < LEVELS.length && x >= LEVELS[lv]) lv++;
  const floor = LEVELS[lv - 1], next = lv < LEVELS.length ? LEVELS[lv] : null;
  return { level: lv, title: titleForLevel(lv), xp: x, floor, next, toNext: next === null ? 0 : next - x, progress: next === null ? 1 : (x - floor) / (next - floor) };
}
// Monday of the week (IST date in, IST date out)
export const weekStart = ymd => { const d = ymdToDays(ymd); if (d === null) return ''; const dow = (new Date(d * DAY_MS).getUTCDay() + 6) % 7; return daysToYmd(d - dow); };

// ---------- Client Manager checklist: what to do for each client, and when it is due ----------
// kind: 'tick' = the Client Manager ticks it; 'auto' = the CRM knows it from the project (discovery, payment, delivery).
// when(p) returns the date (YYYY-MM-DD) the step becomes due, or null if it does not apply yet.
const stageIn = (p, ...s) => s.includes(p.stage);
// welcome / agreement / call / discovery only for projects started in the last 21 days (old imported projects would only add noise)
const early = (p, today) => p.start_date && !stageIn(p, 'closed', 'cancelled', 'hold') && (!today || ymdToDays(today) - ymdToDays(p.start_date) <= 21);
export const CHECKLIST = [
  { key: 'welcome', label: 'Welcome message sent', hint: 'Advance received: thank them and explain the next steps.', kind: 'tick', template: 'welcome', when: (p, d, t) => (early(p, t) ? p.start_date : null) },
  { key: 'agreement', label: 'Agreement shared', hint: 'Share the agreement / terms with the client.', kind: 'tick', when: (p, d, t) => (early(p, t) ? p.start_date : null) },
  { key: 'agreement_ok', label: 'Agreement confirmed by the client', hint: 'Client replied OK to the agreement.', kind: 'tick', when: (p, done) => (done.agreement ? addDaysYmd(String(done.agreement).slice(0, 10), 2) : null) },
  { key: 'call', label: 'Kick-off call done', hint: 'Call the client, explain how the project will go.', kind: 'tick', when: (p, d, t) => (early(p, t) ? addDaysYmd(p.start_date, 1) : null) },
  { key: 'discovery', label: 'Discovery call done', kind: 'auto', done: p => !!p.meeting_at, when: (p, d, t) => (early(p, t) ? addDaysYmd(p.start_date, 1) : null) },
  { key: 'shared', label: 'Work shared with the client', hint: 'Send the direction / concepts and ask for feedback.', kind: 'tick', template: 'concepts', when: p => (stageIn(p, 'withclient') ? p.stage_since : null) },
  { key: 'feedback', label: 'Client feedback collected', hint: 'Get the client\'s comments and pass them to the team.', kind: 'tick', template: 'reminder', when: p => (stageIn(p, 'withclient') ? addDaysYmd(p.stage_since, 1) : null) },
  { key: 'payment_ask', label: 'Balance payment requested', hint: 'Send the balance reminder.', kind: 'tick', template: 'payment', when: p => (stageIn(p, 'payment') ? p.stage_since : null) },
  { key: 'payment', label: 'Final payment received', kind: 'auto', done: p => p.total > 0 && p.balance <= 0, when: p => (stageIn(p, 'payment') ? addDaysYmd(p.stage_since, 2) : null) },
  { key: 'delivered', label: 'Final files delivered', kind: 'auto', done: p => stageIn(p, 'delivered', 'closed'), when: p => (stageIn(p, 'payment') && p.total > 0 && p.balance <= 0 ? p.stage_since : null) },
  { key: 'review', label: 'Review requested', hint: 'Thank the client and ask for a review.', kind: 'tick', template: 'review', when: p => (stageIn(p, 'delivered') ? addDaysYmd(p.stage_since, 1) : null) }
];
// one project's checklist: each step with done / due / overdue / later
export function checklistFor(p, rows, today) {
  const done = {}; (rows || []).forEach(r => { done[r.step] = r.done_at || true; });
  return CHECKLIST.map(s => {
    const isDone = s.kind === 'auto' ? !!s.done(p) : !!done[s.key];
    const due = s.when(p, done, today);
    const days = due ? (ymdToDays(today) - ymdToDays(due)) : null;
    const state = isDone ? 'done' : due === null ? 'later' : days > 0 ? 'overdue' : days === 0 ? 'due' : 'upcoming';
    return { ...s, done: isDone, doneAt: s.kind === 'tick' && done[s.key] !== true ? done[s.key] : null, due, late: days > 0 ? days : 0, state };
  });
}
// all reminders for the Client Manager: steps due today or overdue, worst first
export function crmReminders(projects, rows, today) {
  const by = new Map(); (rows || []).forEach(r => { (by.get(r.project_id) || by.set(r.project_id, []).get(r.project_id)).push(r); });
  const out = [];
  projects.filter(p => !stageIn(p, 'closed', 'cancelled', 'hold')).forEach(p => {
    checklistFor(p, by.get(p.id), today).filter(s => s.state === 'overdue' || s.state === 'due').forEach(s => out.push({ project: p, step: s }));
  });
  return out.sort((a, b) => b.step.late - a.step.late || String(a.project.client).localeCompare(b.project.client));
}

// ---------- Project risk: explainable rules, not a prediction ----------
// Five factors (weights 30/20/20/15/15), each 0..1, score 0..100 over the factors we have data for.
// A milestone already late more than 2 days is at least High (75 = Critical when the client deadline also passed).
export const RISK_BANDS = [[75, 'Critical'], [50, 'High'], [25, 'Watch'], [0, 'Low']];
export function riskOf(p, ctx = {}) {
  const today = ctx.today || todayIST();
  if (!p.start_date || !p.st) return { score: null, band: 'Unknown', reasons: [{ text: 'Start date missing', kind: 'data' }] };
  if (['done', 'off'].includes(p.st.state)) return { score: 0, band: 'Low', reasons: [] };
  const R = [], add = (w, f, text, kind, who, next) => { if (f > 0) R.push({ w, f, text, kind, who, next }); return w * f; };
  let num = 0, den = 0;
  // 1 deadline pressure (30)
  den += 30;
  const dueLeft = p.due_date ? ymdToDays(p.due_date) - ymdToDays(today) : null;
  if (p.st.state === 'late') num += add(30, 1, `${p.st.over} day${p.st.over > 1 ? 's' : ''} late (${p.st.stageName})`, 'internal', 'Team lead', 'Check with the designer and agree a new day today');
  else if (dueLeft !== null && dueLeft < 0) num += add(30, 1, `Client deadline passed ${-dueLeft} day${dueLeft < -1 ? 's' : ''} ago`, 'internal', 'Client Manager', 'Tell the client the new date and push the team');
  else if (dueLeft !== null && dueLeft <= 2 && ['brief', 'direction', 'concepts'].includes(p.stage)) num += add(30, 0.7, `Client deadline in ${dueLeft} day${dueLeft === 1 ? '' : 's'} but still in ${p.st.stageName}`, 'internal', 'Creative Head', 'Re-plan the work or agree a new date with the client');
  else if (p.st.state === 'due') num += add(30, 0.4, `${p.st.stageName} due today`, 'internal', 'Designer', 'Finish and send for review today');
  // 2 assignment / dependency (20)
  den += 20;
  const rnd = (ctx.workItems || []).filter(w => w.project_id === p.id && !['accepted'].includes(w.status));
  const rndLate = rnd.filter(w => w.due_date && w.due_date < today);
  if (p.meeting_at && !p.designer_id && !['payment'].includes(p.stage)) num += add(20, 1, 'No designer assigned', 'dependency', 'Creative Head', 'Assign a designer');
  else if (rndLate.length) num += add(20, 0.8, `R&D task overdue (${rndLate[0].kind})`, 'dependency', 'Client Manager', 'Chase the R&D task or re-plan');
  else if (!p.meeting_at) num += add(20, 0.3, 'Discovery call not done yet', 'dependency', 'Client Manager', 'Book the discovery call');
  // 3 review / revision pressure (20)
  den += 20;
  if (p.rev && p.rev.over) num += add(20, 1, 'Over the included corrections', 'client', 'Client Manager', 'Agree extra corrections (and price) with the client');
  else if (p.rev && p.rev.atLimit) num += add(20, 0.6, 'At the included corrections limit', 'client', 'Client Manager', 'Tell the client this is the last included round');
  else if ((ctx.waitingReviews || []).some(r => r.project_id === p.id)) num += add(20, 0.5, 'Work waiting for internal review', 'internal', 'Team lead', 'Review it today');
  // 4 client dependency (15)
  den += 15;
  if (p.st.state === 'silent') num += add(15, p.st.over >= 3 ? 1 : 0.7, `Client silent ${p.st.waited} days`, 'client', 'Client Manager', 'Call the client today');
  // 5 delivery / payment readiness (15) — only where the money is known
  if (ctx.money) {
    den += 15;
    if (p.stage === 'payment' && p.balance > 0 && p.st.waited > 2) num += add(15, 1, 'Final payment pending', 'client', 'Client Manager', 'Send the balance reminder');
  }
  let score = Math.round(100 * num / den);
  if (p.st.state === 'late' && p.st.over > 2) score = Math.max(score, dueLeft !== null && dueLeft < 0 ? 75 : 50);
  if (p.urgent) score = Math.max(score, 50);
  const band = RISK_BANDS.find(b => score >= b[0])[1];
  R.sort((a, b) => b.w * b.f - a.w * a.f);
  if (p.urgent) R.unshift({ text: 'Marked urgent' + (p.urgent_note ? ': ' + p.urgent_note : ''), kind: 'client', who: 'Client Manager', next: 'Handle today' });
  return { score, band, reasons: R.map(({ text, kind, who, next }) => ({ text, kind, who, next })) };
}
