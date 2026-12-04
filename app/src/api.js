import { createClient } from '@supabase/supabase-js';

const cfg = () => window.BRANDSTRO || {};
let sb = null;
export const configured = () => /^https?:\/\//.test(cfg().SUPABASE_URL || '') && !!cfg().SUPABASE_ANON_KEY && !/PASTE_/.test(cfg().SUPABASE_ANON_KEY);
const client = () => sb || (sb = createClient(cfg().SUPABASE_URL, cfg().SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } }));
const emailFor = u => `${String(u).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')}@${cfg().LOGIN_DOMAIN || 'brandstro.team'}`;
const unwrap = ({ data, error }) => { if (error) throw new Error(friendly(error.message)); return data; };
function friendly(m) {
  m = String(m || '');
  if (/Invalid login credentials/i.test(m)) return 'Wrong username or password';
  if (/JWT|expired/i.test(m)) return 'Your session ended. Please log in again.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'No internet. Please try again.';
  return m.replace(/^.*?(Only the|Not allowed|Balance|Client|Service|Total|Advance|Amount|Unknown|Enter|Note|Over)/, '$1');
}

export async function currentProfile() {
  const { data: { session } } = await client().auth.getSession();
  if (!session) return null;
  const { data, error } = await client().from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error) throw new Error(friendly(error.message));
  return data && data.active ? data : { id: session.user.id, none: true };
}
export async function signIn(username, password) {
  unwrap(await client().auth.signInWithPassword({ email: emailFor(username), password }));
  return currentProfile();
}
export const signOut = () => client().auth.signOut();

// Everything a role may see comes back already filtered by the database rules.
export async function loadAll(role) {
  const c = client(), money = role === 'owner' || role === 'crm', leadsOk = money || role === 'sales';
  const get = async (q) => unwrap(await q);
  const [stages, profiles, projects, feedback] = await Promise.all([
    get(c.from('stages').select('*').order('pos')),
    get(c.from('profiles').select('*').order('name')),
    role === 'sales' ? [] : get(c.from('projects').select('*').order('created_at', { ascending: false }).limit(2000)),
    role === 'sales' ? [] : get(c.from('feedback').select('project_id,kind').limit(20000))
  ]);
  const since = new Date(Date.now() - 30 * 86400000 + 19800000).toISOString().slice(0, 10), work = !['sales', 'hr'].includes(role);
  const [reports, briefs, discovery] = await Promise.all([
    work ? get(c.from('work_reports').select('*').gte('day', since).order('day', { ascending: false }).limit(3000)) : [],
    work ? get(c.from('project_log').select('*').eq('type', 'BRIEF').order('at', { ascending: false }).limit(60)) : [],
    work ? get(c.from('discovery').select('*').limit(3000)) : []
  ]);
  let leadCount = null;   // how many leads existed at load time; the app compares against this to spot new ones
  const [totals, payments, leads] = await Promise.all([
    money ? get(c.from('project_money').select('*').limit(5000)) : [],
    money ? get(c.from('payments').select('project_id,amount,at,kind').limit(20000)) : [],
    leadsOk ? (async () => { const r = await c.from('leads').select('*', { count: 'exact' }).order('received_at', { ascending: false }).limit(1500); leadCount = r.count ?? null; return unwrap(r); })() : []
  ]);
  const soft = q => get(q).catch(() => []);   // tables from newer SQL files: the app still opens if one is missing
  const [checklist, extras, templates, workItems, tracks, deadlines] = await Promise.all([
    money ? get(c.from('client_checklist').select('*').limit(20000)) : [],
    soft(c.from('profile_extra').select('*').limit(500)),
    soft(c.from('discovery_templates').select('version,sections,note,published_at').order('version')),
    role === 'sales' || role === 'hr' ? [] : soft(c.from('work_items').select('*').order('created_at', { ascending: false }).limit(2000)),
    soft(c.from('staff_track').select('person,track')),
    money ? soft(c.from('project_deadlines').select('*').order('at', { ascending: false }).limit(3000)) : []
  ]);
  return { stages, profiles, projects, feedback, totals, payments, leads, leadCount, reports: reports.map(r => ({ ...r, day: String(r.day).slice(0, 10) })), briefs, discovery, checklist, templates, workItems, deadlines,
    tracks: Object.fromEntries((tracks || []).map(x => [x.person, x.track])),
    avatars: Object.fromEntries((extras || []).map(x => [x.person, x.avatar])) };
}
// Cheap check (no rows, just the number) used every minute to notice new leads.
export async function leadCount() {
  const { count, error } = await client().from('leads').select('id', { count: 'exact', head: true });
  if (error) throw new Error(friendly(error.message));
  return count;
}
export async function loadProjectDetail(id, money) {
  const c = client();
  const [log, feedback, payments] = await Promise.all([
    unwrap(await c.from('project_log').select('*').eq('project_id', id).order('at', { ascending: false }).limit(200)),
    unwrap(await c.from('feedback').select('*').eq('project_id', id).order('at', { ascending: false })),
    money ? unwrap(await c.from('payments').select('*').eq('project_id', id).order('at', { ascending: false })) : []
  ]);
  return { log, feedback, payments };
}
export async function loadLeadEvents(id) {
  return unwrap(await client().from('lead_events').select('*').eq('lead_id', id).order('at', { ascending: false }).limit(100));
}

const rpc = async (fn, args) => unwrap(await client().rpc(fn, args));
export const createProject = a => rpc('create_project', { p_client: a.client, p_phone: a.phone || '', p_brand: a.brand || '', p_service: a.service, p_total: a.total, p_advance: a.advance, p_start: a.start, p_designer: a.designer || null, p_lead: a.lead || null, p_instagram: a.instagram || '', p_source_lead: a.sourceLead || null });
export const moveStage = (id, stage, note, override) => rpc('move_stage', { pid: id, p_stage: stage, p_note: note || '', p_override: !!override });
export const addPayment = (id, amount, kind, note) => rpc('add_payment', { pid: id, p_amount: amount, p_kind: kind || 'payment', p_note: note || '' });
export const addFeedback = (id, kind, note) => rpc('add_feedback', { pid: id, p_kind: kind, p_note: note || '' });
export const addNote = (id, note) => rpc('add_note', { pid: id, p_note: note });
export const logMessage = (id, note) => rpc('log_message', { pid: id, p_note: note || 'WhatsApp opened' });
export const editProject = (id, a) => rpc('edit_project', { pid: id, p_designer: a.designer || null, p_lead: a.lead || null, p_start: a.start || null, p_drive: a.drive ?? null, p_notes: a.notes ?? null });
export const assignDesigner = (id, a) => rpc('assign_designer', { pid: id, p_designer: a.designer || null, p_lead: a.lead || null, p_note: a.note || '' });
export const addWorkReport = (id, status, note) => rpc('add_work_report', { pid: id, p_status: status, p_note: note });
export const addBrief = (id, note) => rpc('add_brief', { pid: id, p_note: note });
export const leadEvent = (id, type, note) => rpc('lead_event', { p_lead: id, p_type: type, p_note: note || '' });
export const setLeadStatus = (id, status, amount, followUp, advance) => rpc('set_lead_status', { p_lead: id, p_status: status, p_amount: amount || 0, p_follow_up: followUp || null, p_advance: advance || 0 });
export const meetingDone = (id, note) => rpc('meeting_done', { pid: id, p_note: note || '' });
export const createQuote = a => rpc('create_quote', { p_client: a.client, p_phone: a.phone || '', p_brand: a.brand || '', p_business: a.business || '', p_items: a.items.map(i => ({ desc: i.desc, detail: i.detail || '', qty: Number(i.qty), rate: Number(i.rate) })), p_discount: Number(a.discount) || 0, p_notes: a.notes || '', p_lead: a.lead || null });
export async function loadQuoteBase() {
  const c = client(), get = async q => unwrap(await q);
  const [prices, settings, quotes] = await Promise.all([
    get(c.from('price_list').select('*').order('pos')), get(c.from('quote_settings').select('*')),
    get(c.from('quotes').select('*').order('created_at', { ascending: false }).limit(300))]);
  return { prices: prices.filter(p => p.active), settings: Object.fromEntries(settings.map(x => [x.key, x.value])), quotes };
}
export const saveDiscovery = (id, a) => rpc('save_discovery', { pid: id, p_meet: a.meet || '', p_answers: a.answers || {}, p_reactions: a.reactions || [], p_decision: a.decision || '' });
export const discoveryStatus = (id, status) => rpc('discovery_status', { pid: id, p_status: status });
export const addClosedDeal = a => rpc('add_closed_deal', { p_name: a.name || '', p_phone: a.phone || '', p_brand: a.brand || '', p_service: a.service || '', p_source: a.source || 'Other', p_amount: a.amount, p_advance: a.advance || 0, p_note: a.note || '', p_by: a.by || null });
export const salesSummary = (from, to) => rpc('sales_summary', { p_from: from, p_to: to });

// Owner adds a person: create the login with a throw-away client (so the Owner stays signed in), then register the profile.
export async function addTeamMember({ username, password, name, role, team }) {
  const temp = createClient(cfg().SUPABASE_URL, cfg().SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await temp.auth.signUp({ email: emailFor(username), password });
  if (error) throw new Error(/already/i.test(error.message) ? 'That username is already taken' : friendly(error.message));
  if (!data.user) throw new Error('Could not create the login');
  await rpc('register_profile', { p_id: data.user.id, p_username: username, p_name: name, p_role: role, p_team: team || '' });
}
export const setActive = (id, active) => rpc('set_profile_active', { p_id: id, p_active: active });

// ---------- Brandstro Arena (all worked out in the database; the app only shows it) ----------
export const arenaMe = () => rpc('arena_me', {});
export const arenaBoard = week => rpc('arena_board', { p_week: week || null });
export const arenaReviewQueue = () => rpc('arena_review_queue', {});
export const arenaReview = (id, accept, note) => rpc('arena_review', { p_id: id, p_accept: !!accept, p_note: note || '' });
export const arenaSetMe = (isPublic, alias, celebrate) => rpc('arena_set_me', { p_public: !!isPublic, p_alias: alias || '', p_celebrate: celebrate !== false });
export const arenaFeed = after => rpc('arena_feed', { p_after: after ?? null });
export const arenaAppeal = (week, message) => rpc('arena_appeal', { p_week: week, p_message: message });
export const arenaAdmin = () => rpc('arena_admin', {});
export const arenaSettingsSet = p => rpc('arena_settings_set', { p });
export const arenaRuleSet = (key, xp, active) => rpc('arena_rule_set', { p_key: key, p_xp: Number(xp), p_active: !!active });
export const arenaPlayerSet = (id, excluded) => rpc('arena_player_set', { p_person: id, p_excluded: !!excluded });
export const arenaDayOff = (day, person, note, remove) => rpc('arena_day_off_set', { p_day: day, p_person: person || null, p_note: note || '', p_remove: !!remove });
export const arenaAppealAnswer = (id, status, answer) => rpc('arena_appeal_answer', { p_id: id, p_status: status, p_answer: answer || '' });
export const arenaXpReverse = (id, reason) => rpc('arena_xp_reverse', { p_id: id, p_reason: reason });
export const arenaReconcile = () => rpc('arena_reconcile', {});

// ---------- Daily check-ins and team reports (upgrade 1) ----------
export const myCheckins = from => rpc('my_checkins', { p_from: from || null });
export const saveCheckin = (slot, entries, note, noWork, submit) => rpc('save_checkin', { p_slot: slot, p_entries: entries || [], p_note: note || '', p_no_work: !!noWork, p_submit: !!submit });
export const checkinsFor = day => rpc('checkins_for', { p_day: day || null });
export const saveTeamReport = (p, submit) => rpc('save_team_report', { p, p_submit: !!submit });
export const teamReports = (from, to) => rpc('team_reports_list', { p_from: from || null, p_to: to || null });
export const workSettingsSet = p => rpc('work_settings_set', { p });
export const arenaTeamBoard = week => rpc('arena_team_board', { p_week: week || null });

// ---------- Upgrade 2: checklist, profile, monthly report, founder statistics, HR ----------
export const checklistMark = (pid, step, done, note) => rpc('checklist_mark', { pid, p_step: step, p_done: !!done, p_note: note || '' });
export const setMyProfile = (name, avatar, clear) => rpc('set_my_profile', { p_name: name ?? null, p_avatar: avatar ?? null, p_clear_avatar: !!clear });
export const monthlyReport = month => rpc('monthly_report', { p_month: month || null });
export const ownerStats = (from, to) => rpc('owner_stats', { p_from: from || null, p_to: to || null });
export const hrAttendance = day => rpc('hr_attendance', { p_day: day || null });
export const hrAttendanceSet = (person, day, status, tin, tout, note) => rpc('hr_attendance_set', { p_person: person, p_day: day, p_status: status || null, p_in: tin || null, p_out: tout || null, p_note: note || '' });
export const hrLeaveAdd = (person, from, to, kind, note) => rpc('hr_leave_add', { p_person: person, p_from: from, p_to: to, p_kind: kind, p_note: note || '' });
export const hrLeaveRemove = id => rpc('hr_leave_remove', { p_id: id });
export const hrLeaves = from => rpc('hr_leaves_list', { p_from: from || null });
export const hrSettingsSet = p => rpc('hr_settings_set', { p });
export const hrPaySet = (person, salary) => rpc('hr_pay_set', { p_person: person, p_salary: Number(salary) });
export const hrPayroll = (month, recalc = true) => rpc('hr_payroll', { p_month: month || null, p_recalc: !!recalc });
export const hrPayrollSet = (id, adj, note) => rpc('hr_payroll_set', { p_id: id, p_adjustment: Number(adj) || 0, p_note: note || '' });
export const hrPayrollPay = (id, mode) => rpc('hr_payroll_pay', { p_id: id, p_mode: mode || 'bank' });
export const hrCashAdd = (day, dir, cat, amount, mode, note) => rpc('hr_cash_add', { p_day: day, p_direction: dir, p_category: cat, p_amount: Number(amount), p_mode: mode || 'cash', p_note: note || '' });
export const hrCashRemove = (id, reason) => rpc('hr_cash_remove', { p_id: id, p_reason: reason });
export const hrCash = month => rpc('hr_cash_list', { p_month: month || null });

// ---------- upgrade 3: notifications, deadlines, urgent, delete approval, R&D tasks, training, question editor, HR accounts
export const myNotifications = limit => rpc('my_notifications', { p_limit: limit || 40 });
export const notificationsRead = ids => rpc('notifications_read', { p_ids: ids && ids.length ? ids : null });
export const setClientDeadline = (id, date, reason) => rpc('set_client_deadline', { pid: id, p_date: date, p_reason: reason || '' });
export const setUrgent = (id, on, note) => rpc('set_urgent', { pid: id, p_on: !!on, p_note: note || '' });
export const requestDelete = (id, reason) => rpc('request_delete', { pid: id, p_reason: reason });
export const decideDelete = (id, approve, note) => rpc('decide_delete', { p_id: id, p_approve: !!approve, p_note: note || '' });
export const restoreProject = id => rpc('restore_project', { pid: id });
export const deleteRequests = () => rpc('delete_requests_list', {});
export const rndAssign = (id, a) => rpc('rnd_assign', { pid: id, p_kind: a.kind, p_title: a.title, p_assignee: a.assignee, p_due: a.due || null, p_complexity: a.complexity || 'standard', p_note: a.note || '' });
export const workItemUpdate = (id, status, note, output) => rpc('work_item_update', { p_id: id, p_status: status, p_note: note || '', p_output: output || '' });
export const workItemReview = (id, accept, note) => rpc('work_item_review', { p_id: id, p_accept: !!accept, p_note: note || '' });
export const setStaffTrack = (person, track) => rpc('set_staff_track', { p_person: person, p_track: track });
export const logTraining = (day, title, topic, attendees, notes) => rpc('log_training', { p_day: day, p_title: title, p_topic: topic || '', p_attendees: attendees || [], p_notes: notes || '' });
export const trainings = from => rpc('trainings_list', { p_from: from || null });
export const publishQuestions = (sections, note) => rpc('discovery_template_publish', { p_sections: sections, p_note: note || '' });
export const hrAccounts = (from, to) => rpc('hr_accounts', { p_from: from || null, p_to: to || null });
export const hrRemind = (title, body, due) => rpc('hr_remind', { p_title: title, p_body: body || '', p_due: due || null });
export const toCollect = () => rpc('to_collect', {});
// old-sheet import: "please confirm" checks and history
export const dataChecks = () => rpc('data_checks_mine', {});
export const dataCheckAnswer = (id, choice, note) => rpc('data_check_answer', { p_id: id, p_choice: choice, p_note: note || '' });
export const dataChecksOverview = () => rpc('data_checks_overview', {});
export const sheetHistory = (person, project) => rpc('sheet_history', { p_person: person || null, p_project: project || null });
