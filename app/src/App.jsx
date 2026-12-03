import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Sheet, Toast, Icon, Field, useWide } from './ui.jsx';
import { ProjectSheet, AddProjectSheet, LeadSheet, ClosedDealSheet } from './sheets.jsx';
import { Dashboard, TeamView, SalesView } from './views.jsx';
import { AssignView, MyDay, isActive } from './team.jsx';
import { QuotesView } from './quotes.jsx';
import { DiscoveryView, DiscoveryList, DiscDoneSheet } from './discovery.jsx';
import { ArenaStrip, ArenaView, XpBurst, useArenaFx, MomentQueue, FxCards } from './arena.jsx';
import { confettiRain } from './fx-engine.js';
import { Shell } from './shell.jsx';
import { ReportsView } from './work.jsx';
import { MonthlyReportView } from './monthly.jsx';
import { HrView } from './hr.jsx';
import { ProfilePanel } from './profile.jsx';
import { StatsPdfButton } from './owner.jsx';
import { setTemplates } from './discovery.js';
import { useNotifications, Bell, Inbox, ProjectFlags, QuestionEditor } from './ops.jsx';

const PAGE = {
  home: ['Overview', 'How Brandstro is doing today.'],
  projects: ['Projects', 'Every client project, its stage and deadline, in one place.'],
  leads: ['Leads', 'New enquiries from Instagram. Call the newest first.'],
  sales: ['My sales', 'Deals you have won.'],
  discovery: ['New discovery calls', 'New clients waiting for their discovery call.'],
  quotes: ['Quotations', 'Type what the client wants. The quotation builds itself.'],
  assign: ['Assign & track', 'Give each project a designer and see who is working on what.'],
  today: ['My day', 'Your projects and today\'s work report.'],
  team: ['Team', 'Everyone who can log in, and what they can see.'],
  hr: ['HR & Admin', 'Attendance, leave, cash book and salaries.'],
  monthly: ['Monthly report', 'Projects onboarded and the balance pending on them, work completed, payments, and the KPIs.'],
  arena: ['Arena', 'Your day, your progress and the league.'],
  reports: ['Reports', 'Daily check-ins and Team Lead reports.']
};
const initials = s => (String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] || '').join('') || '?').toUpperCase().normalize('NFKC');

// ------------------------------------------------------------------ login
function Login({ onDone }) {
  const [u, setU] = useState(''), [p, setP] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try { onDone(await api.signIn(u, p)); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <form className="login" onSubmit={go}>
      <img className="biglogo" src="./logo-full.png" alt="Brandstro" />
      <p className="muted">Sign in with your username and password</p>
      <Field label="Username"><input type="text" autoCapitalize="none" autoComplete="username" value={u} onChange={e => setU(e.target.value)} /></Field>
      <Field label="Password"><input type="password" autoComplete="current-password" value={p} onChange={e => setP(e.target.value)} /></Field>
      {err && <div className="warnbox">{err}</div>}
      <button className="btn save" disabled={busy || !u || !p}>{busy ? 'Signing in...' : 'Sign in'}</button>
    </form>
  );
}

// ------------------------------------------------------------------ app
export default function App() {
  const [profile, setProfile] = useState(undefined);   // undefined = checking, null = signed out
  const [data, setData] = useState(null);
  const [tab, setTabState] = useState(() => decodeURIComponent((window.location.hash || '').slice(1)));
  const scrolls = useRef({}), backPending = useRef(false), afterBack = useRef([]);
  const whenSettled = useCallback(fn => { if (backPending.current) afterBack.current.push(fn); else fn(); }, []);
  const setTab = useCallback(t => whenSettled(() => {
    setTabState(cur => { scrolls.current[cur] = window.scrollY; return t; });
    if (window.location.hash.slice(1) !== t) window.history.pushState({ tab: t }, '', '#' + t);
  }), [whenSettled]);
  const [sheet, setSheet] = useState(null);             // { kind, ... }
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [qPrefill, setQPrefill] = useState(null);     // lead being quoted
  const [disc, setDisc] = useState(null);               // project whose discovery page is open
  const [selected, setSelected] = useState(null);       // project open in the side panel (laptop / desktop)
  const [arena, setArena] = useState(null);
  const [profOpen, setProfOpen] = useState(false);             // my Arena status (null = off or not loaded; never blocks the CRM)
  const wide = useWide(1100);
  const say = useCallback(m => { setToast(m); clearTimeout(say.t); say.t = setTimeout(() => setToast(''), 3200); }, []);

  useEffect(() => {
    if (!api.configured()) { setProfile(null); return; }
    api.currentProfile().then(setProfile).catch(() => setProfile(null));
  }, []);

  const role = profile && !profile.none ? profile.role : null;
  const arenaOn = !!(arena && arena.enabled);
  // Arena is first and the landing page for every role
  const tabs = useMemo(() => ({
    owner: [['arena', 'Arena'], ['home', 'Overview'], ['discovery', 'Discovery'], ['projects', 'Projects'], ['leads', 'Leads'], ['quotes', 'Quotes'], ['assign', 'Assign'], ['reports', 'Reports'], ['monthly', 'Monthly report'], ['hr', 'HR & Admin'], ['team', 'Team']],
    crm: [['arena', 'Arena'], ['discovery', 'Discovery'], ['projects', 'Projects'], ['leads', 'Leads'], ['quotes', 'Quotes'], ['monthly', 'Monthly report']],
    sales: [['arena', 'Arena'], ['leads', 'Leads'], ['quotes', 'Quotes'], ['sales', 'My sales']],
    head: [['arena', 'Arena'], ['assign', 'Assign'], ['projects', 'Projects'], ['reports', 'Reports'], ['monthly', 'Monthly report']],
    lead: [['arena', 'Arena'], ['assign', 'Assign'], ['today', 'My day'], ['projects', 'Projects'], ['reports', 'Reports'], ['monthly', 'Monthly report']],
    designer: [['arena', 'Arena'], ['today', 'My day'], ['projects', 'Projects'], ['monthly', 'Monthly report']],
    hr: [['arena', 'Arena'], ['hr', 'HR & Admin']]
  }[role] || []), [role]);
  // a link to a page this role cannot open (or no link): go to Arena, without adding a Back step
  useEffect(() => { if (role && tabs.length && !tabs.some(t => t[0] === tab)) { setTabState(tabs[0][0]); window.history.replaceState({ tab: tabs[0][0] }, '', '#' + tabs[0][0]); } }, [role, tabs, tab]);
  // browser Back / Forward: close an open sheet or discovery page first, then move between pages
  useEffect(() => {
    const f = () => {
      setSheet(null); setDisc(null); setTabState(decodeURIComponent(window.location.hash.slice(1)));
      backPending.current = false; afterBack.current.splice(0).forEach(fn => fn());
    };
    window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f);
  }, []);
  useEffect(() => { const y = scrolls.current[tab] || 0; requestAnimationFrame(() => window.scrollTo(0, y)); }, [tab]);

  const reloadArena = useCallback(() => api.arenaMe().then(setArena).catch(() => setArena(null)), []);
  const reload = useCallback(async () => {
    if (!role) return;
    setLoading(true); setLoadErr('');
    reloadArena();   // separate call: if Arena fails, the CRM still loads
    try { const d = await api.loadAll(role); setTemplates(d.templates); setData(d); } catch (e) { setLoadErr(e.message); } finally { setLoading(false); }
  }, [role, reloadArena]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {   // refresh when the phone comes back to the app
    const f = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f);
  }, [reload]);
  // new leads (ManyChat sheet -> Supabase every 5 min): check the lead count every minute and refresh when it grows
  const dataRef = useRef(null), loadingRef = useRef(false);
  dataRef.current = data; loadingRef.current = loading;
  useEffect(() => {
    if (!['owner', 'crm', 'sales'].includes(role)) return;
    let busy = false;
    const check = async () => {
      const base = dataRef.current && dataRef.current.leadCount;
      if (busy || loadingRef.current || base == null || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const n = await api.leadCount();
        if (n > base && dataRef.current && dataRef.current.leadCount === base) { const k = n - base; say(k === 1 ? 'New lead received' : `${k} new leads received`); await reload(); }
      } catch (e) { /* offline or session ended: the next normal refresh shows it */ } finally { busy = false; }
    };
    const t = setInterval(check, 60000);
    return () => clearInterval(t);
  }, [role, reload, say]);

  // run an action, show a message, refresh
  const act = useCallback(async (fn, okMsg) => {
    try { const r = await fn(); if (okMsg) say(typeof r === 'string' && r ? r : okMsg); await reload(); return true; }
    catch (e) { say(e.message); return false; }
  }, [reload, say]);

  const [cards, setCards] = useState([]);   // pop-up cards: team wins, rank up, while you were away
  const pushCard = useCallback(c => setCards(cs => [...cs.slice(-2), { ...c, id: Date.now() + Math.random() }]), []);
  const [moments, setMoments] = useState([]);   // one celebration at a time
  const pushMoment = useCallback(m => setMoments(ms => ms.length > 4 ? ms : [...ms, { ...m, id: Date.now() + Math.random() }]), []);
  const fx = useArenaFx(arena, profile && !profile.none ? profile.id : null, pushCard, pushMoment);
  const notes = useNotifications(role ? profile : null);
  const [inbox, setInbox] = useState(false), [qEdit, setQEdit] = useState(false);
  // team wins: check every 30 seconds while the app is open (everyone in the CRM, if the owner has celebrations on)
  const celebrate = !!(arena && arena.enabled && arena.celebrations);
  useEffect(() => {
    if (!celebrate || !profile || profile.none) return;
    const key = 'arena_feed_' + profile.id; let stop = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const last = localStorage.getItem(key);
        const r = await api.arenaFeed(last === null ? null : Number(last));
        if (stop || !r) return;
        if (r.max_id !== null && r.max_id !== undefined) localStorage.setItem(key, r.max_id);
        (r.events || []).forEach(e => {
          const big = e.kind === 'champion' || (e.kind === 'rank' && /#1/.test(e.text));
          if (big) pushMoment({ big: true, kind: 'team-big', kicker: e.kind === 'champion' ? 'WEEK CHAMPION' : 'NEW #1', icon: 'trophy', title: e.text, sub: 'Give them a shout-out!', ms: 4500 });
          else { pushCard({ kind: 'team', icon: e.kind === 'rank' ? 'crown' : e.kind === 'level' ? 'bolt' : 'star', title: e.text }); confettiRain(60, 1.2); }
        });
      } catch (e) { /* offline: try again next time */ }
    };
    tick(); const t = setInterval(tick, 30000);
    return () => { stop = true; clearInterval(t); };
  }, [celebrate, profile, pushCard, pushMoment]);
  const today = L.todayIST();
  const money = role === 'owner' || role === 'crm';

  const allProjects = useMemo(() => {
    if (!data) return [];
    const tot = new Map(data.totals.map(t => [t.project_id, Number(t.total)]));
    const paid = new Map();
    data.payments.forEach(p => paid.set(p.project_id, (paid.get(p.project_id) || 0) + Number(p.amount)));
    const fb = new Map();
    data.feedback.forEach(f => { (fb.get(f.project_id) || fb.set(f.project_id, []).get(f.project_id)).push(f); });
    const names = new Map(data.profiles.map(p => [p.id, p.name]));
    const rctx = { today, workItems: data.workItems || [], money: role === 'owner' || role === 'crm' };
    return data.projects.map(p => {
      const st = L.projectState(p, data.stages, today);
      const total = tot.get(p.id) || 0, pd = paid.get(p.id) || 0;
      const x = { ...p, st, total, paid: pd, balance: total - pd, rev: L.revisionStatus(p.category, fb.get(p.id) || []),
        designerName: names.get(p.designer_id) || '', leadName: names.get(p.lead_id) || '' };
      x.risk = L.riskOf(x, rctx);
      return x;
    });
  }, [data, today, role]);
  const live = useMemo(() => allProjects.filter(p => !p.archived_at), [allProjects]);   // archived (deleted) projects: Owner only, kept apart

  if (profile === undefined) return <div id="load">Loading...</div>;
  if (!api.configured()) return <div className="login"><img className="biglogo" src="./logo-full.png" alt="Brandstro" /><h1>Setup needed</h1><p className="muted">Open config.js and paste your Supabase URL and key.</p></div>;
  if (!profile) return <Login onDone={p => { setData(null); setArena(null); setProfile(p); }} />;
  if (profile.none) return <div className="login"><img className="biglogo" src="./logo-full.png" alt="Brandstro" /><h1>Almost there</h1><p className="muted">Your login works, but your role is not set yet. Ask the owner to add you.</p><button className="btn ghost" onClick={async () => { await api.signOut(); setProfile(null); }}>Sign out</button></div>;

  // sheets and the discovery page add a browser history step, so Back closes them and returns to the same list and scroll
  const openSheet = s => {
    if (!s) { closeSheet(); return; }
    if (s && s.kind === 'project' && wide) { setSelected(s.id); setTab('projects'); window.scrollTo({ top: 0 }); return; }
    whenSettled(() => { if (!(window.history.state && window.history.state.sheet)) window.history.pushState({ tab: window.location.hash.slice(1), sheet: 1 }, '', window.location.hash); setSheet(s); });
  };
  function closeSheet() { if (window.history.state && window.history.state.sheet) { if (!backPending.current) { backPending.current = true; window.history.back(); } } else setSheet(null); }
  const openQuote = l => whenSettled(() => { setSheet(null); setQPrefill(l); setTab('quotes'); window.scrollTo({ top: 0 }); });
  const openDiscovery = pid => whenSettled(() => { setSheet(null); window.history.pushState({ tab: window.location.hash.slice(1), disc: 1 }, '', window.location.hash); setDisc(pid); window.scrollTo({ top: 0 }); });
  const closeDiscovery = () => { if (window.history.state && window.history.state.disc) window.history.back(); else setDisc(null); reload(); };
  const signOut = async () => { await api.signOut(); setProfile(null); setData(null); setArena(null); setSelected(null); };
  const projects = live, archived = allProjects.filter(p => p.archived_at);
  const goNote = n => { setInbox(false); if (n.project_id && allProjects.some(p => p.id === n.project_id)) openSheet({ kind: 'project', id: n.project_id }); else setTab(tabs.some(t => t[0] === n.tab) ? n.tab : 'arena'); };
  const ctx = { openDiscovery, role, profile, data, projects, archived, today, money, act, say, reload, arena, reloadArena, fx, setTab, setSheet: openSheet, wide, selected, setSelected, openQuote, qPrefill, clearPrefill: () => setQPrefill(null) };
  const waitingDisc = projects.filter(p => isActive(p) && !p.meeting_at).length;
  const pg = PAGE[tab] || ['', ''];
  const open = sheet && sheet.kind;
  return (
    <Shell tabs={tabs} tab={tab} setTab={k => { setDisc(null); setSheet(null); setTab(k); }} name={profile.name} title={L.titleOf(role, profile.team)} avatar={data && data.avatars ? data.avatars[profile.id] : null} onProfile={() => setProfOpen(true)} badges={{ discovery: waitingDisc }} bell={<Bell notes={notes} onOpen={() => setInbox(true)} />} onRefresh={() => { reload(); notes.load(); }} onSignOut={signOut}>
      {!disc && <div className="pagehead">
        <div><h2>{pg[0]}</h2><p>{pg[1]}</p></div>
        {(role === 'owner' || role === 'crm') && tab === 'projects' && <button className="cta" onClick={() => openSheet({ kind: 'add' })}><Icon n="plus" /><span>Add project</span></button>}
        {role === 'owner' && tab === 'home' && <StatsPdfButton today={today} say={say} projects={projects} />}
        {(role === 'owner' || role === 'crm') && tab === 'discovery' && <button className="cta ghostcta" onClick={() => setQEdit(true)}><Icon n="note" /><span>Edit questions</span></button>}
        {(role === 'owner' || role === 'crm') && tab === 'leads' && <button className="cta" onClick={() => openSheet({ kind: 'closed' })}><Icon n="plus" /><span>Add closed deal</span></button>}
      </div>}
      {loadErr && <div className="warnbox" style={{ margin: '8px 16px' }}>{loadErr}</div>}
      {data && !disc && arenaOn && role === 'designer' && tab === 'today' && <ArenaStrip arena={arena} setTab={setTab} setSheet={openSheet} fx={fx} />}
      {!data && !loadErr && <div id="load">Loading...</div>}
      {data && !disc && tab === 'home' && <Dashboard {...ctx} />}
      {data && !disc && tab === 'projects' && <ProjectsView {...ctx} />}
      {data && !disc && tab === 'discovery' && <DiscoveryList {...ctx} />}
      {data && !disc && tab === 'quotes' && <QuotesView {...ctx} />}
      {data && !disc && tab === 'assign' && <AssignView {...ctx} />}
      {data && !disc && tab === 'today' && <MyDay {...ctx} />}
      {data && !disc && tab === 'leads' && <LeadsView {...ctx} />}
      {data && !disc && tab === 'sales' && <SalesView {...ctx} />}
      {data && !disc && tab === 'team' && <TeamView {...ctx} />}
      {data && !disc && tab === 'arena' && <ArenaView {...ctx} />}
      {data && !disc && tab === 'reports' && <ReportsView {...ctx} />}
      {data && !disc && tab === 'monthly' && <MonthlyReportView {...ctx} />}
      {data && !disc && tab === 'hr' && <HrView {...ctx} />}
      {profOpen && <ProfilePanel profile={profile} avatar={data && data.avatars ? data.avatars[profile.id] : null} act={act} onClose={async saved => { setProfOpen(false); if (saved) setProfile(await api.currentProfile()); }} />}
      {inbox && <Inbox notes={notes} onGo={goNote} onClose={() => setInbox(false)} />}
      {qEdit && <QuestionEditor act={act} onClose={() => setQEdit(false)} />}
      {data && disc && <DiscoveryView {...ctx} pid={disc} onBack={closeDiscovery} />}
      {loading && data && <div className="spin" />}
      <Sheet open={!!open} onClose={closeSheet}>
        {open === 'project' && <ProjectSheet {...ctx} projects={allProjects} id={sheet.id} onClose={closeSheet} />}
        {open === 'add' && <AddProjectSheet {...ctx} lead={sheet.lead} onClose={closeSheet} />}
        {open === 'closed' && <ClosedDealSheet {...ctx} setSheet={setSheet} onClose={closeSheet} />}
        {open === 'discdone' && <DiscDoneSheet {...ctx} id={sheet.id} onClose={closeSheet} />}
        {open === 'lead' && <LeadSheet {...ctx} id={sheet.id} onClose={closeSheet} />}
      </Sheet>
      <Toast text={toast} />
      {fx.gain > 0 && <XpBurst key={arena && arena.xp_total} amount={fx.gain} onDone={fx.clearGain} />}
      <MomentQueue moments={moments} onDone={() => setMoments(ms => ms.slice(1))} />
      {cards.length > 0 && <FxCards cards={cards} onClose={id => setCards(cs => cs.filter(c => c.id !== id))} />}
    </Shell>
  );
}

// ------------------------------------------------------------------ projects board
function ProjectsView({ role, projects, archived, money, setSheet, wide, selected, setSelected, ...ctx }) {
  const [filter, setFilter] = useState('action');
  const [q, setQ] = useState(''), [archive, setArchive] = useState(false);
  const active = projects.filter(p => !['done', 'off'].includes(p.st.state));
  const sets = {
    action: active.filter(p => ['late', 'silent', 'due'].includes(p.st.state)),
    late: active.filter(p => p.st.state === 'late'),
    silent: active.filter(p => p.st.state === 'silent'),
    pay: projects.filter(p => p.st.state !== 'off' && p.balance > 0 && (p.stage === 'payment' || p.stage === 'delivered')),
    review: projects.filter(p => p.stage === 'delivered'),
    meet: active.filter(p => !p.meeting_at),
    risk: active.filter(p => ['High', 'Critical'].includes(p.risk.band)).sort((a, b) => b.risk.score - a.risk.score),
    urgent: active.filter(p => p.urgent),
    all: active
  };
  const tiles = [['action', 'Needs action', 'alert'], ['risk', 'At risk', 'flame'], ...(sets.urgent.length ? [['urgent', 'Urgent', 'bolt']] : []), ['late', 'Late', 'clock'], ...(money ? [['silent', 'Client silent', 'chat'], ['pay', 'Payment due', 'rupee']] : []), ['review', 'Review pending', 'star'], ...(money ? [['meet', 'Discovery due', 'phone']] : []), ['all', 'All active', 'list']];
  const base = archive ? [...projects, ...(archived || [])] : sets[filter] || sets.action;
  const ql = q.trim().toLowerCase();
  const list = base.filter(p => !ql || `${p.client} ${p.brand} ${p.designerName} ${p.leadName} ${p.code}`.toLowerCase().includes(ql)).sort(filter === 'risk' && !archive ? () => 0 : L.compareProjects);
  useEffect(() => { if (wide && !selected && list.length) setSelected(list[0].id); }, [wide, selected, list.length]);   // eslint-disable-line
  const search = (
    <div className="bar">
      <div className="sbox"><span className="si"><Icon n="search" /></span><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search client, brand, designer" /></div>
      <label><input type="checkbox" checked={archive} onChange={e => setArchive(e.target.checked)} /> Archive</label>
    </div>
  );
  return (
    <>
      <div className="tiles">
        {tiles.map(([k, label, ic]) => (
          <button key={k} className={'tile' + (filter === k && !archive ? ' on' : '')} onClick={() => { setFilter(k); setArchive(false); }}>
            <div className="ic"><Icon n={ic} /></div><b>{sets[k].length}</b><span>{label}</span>
          </button>))}
      </div>
      {wide ? (
        <div className="split">
          <section className="panel dark">
            <div className="phead"><h3>{archive ? 'All projects' : (tiles.find(t => t[0] === filter) || [])[1]}</h3><span className="count">{list.length}</span></div>
            {search}
            <div className="dlist">
              {!list.length && <div className="empty">{archive ? 'Nothing here.' : 'Nothing needs you here. Good.'}</div>}
              {list.slice(0, 150).map(p => <DarkItem key={p.id} p={p} money={money} on={p.id === selected} onClick={() => setSelected(p.id)} />)}
            </div>
          </section>
          <section className="detailpane">
            {selected ? <ProjectSheet key={selected} {...ctx} role={role} projects={[...projects, ...(archived || [])]} money={money} id={selected} onClose={() => setSelected(null)} /> : <div className="empty">Select a project to see its details.</div>}
          </section>
        </div>
      ) : (<>
      {search}
      <div id="list">
        {!list.length && <div className="empty">{archive ? 'Nothing here.' : 'Nothing needs you here. Good.'}</div>}
        {list.slice(0, 150).map(p => <ProjectCard key={p.id} p={p} money={money} role={role} setSheet={setSheet} />)}
        {list.length > 150 && <div className="fine">Showing the first 150. Use search to narrow down.</div>}
      </div>
      </>)}
    </>
  );
}

function DarkItem({ p, money, on, onClick }) {
  const s = p.st, cls = ['late', 'silent'].includes(s.state) ? 'late' : s.state === 'due' ? 'due' : s.state === 'done' || s.state === 'off' ? 'old' : 'ok';
  return (
    <button className={'ditem' + (on ? ' on' : '')} onClick={onClick}>
      <div className="av">{initials(p.client)}</div>
      <div className="who"><div className="nm">{p.client}</div><div className={'st ' + cls}>{s.stageName}: {s.label}</div>{isActive(p) && !p.meeting_at && <div className="st due">Discovery pending</div>}{isActive(p) && p.meeting_at && !p.designer_id && <div className="st late">Needs a designer</div>}{(p.urgent || p.archived_at || (p.risk && ['High', 'Critical'].includes(p.risk.band))) && <div className="st late">{p.archived_at ? 'Deleted (archived)' : p.urgent ? 'URGENT' : p.risk.band + ' risk'}</div>}</div>
      <div className="r"><span className="dayp">{s.finalDue ? `Day ${s.day}/${s.finalDue}` : `Day ${s.day}`}</span>{money && p.balance > 0 && <b>{L.inr(p.balance)}</b>}</div>
    </button>
  );
}

function ProjectCard({ p, money, role, setSheet }) {
  const s = p.st, stagesLine = s.finalDue ? `Day ${s.day} of ${s.finalDue}` : `Day ${s.day}`;
  const pill = ['late', 'silent'].includes(s.state) ? 'late' : s.state === 'due' ? 'due' : s.state === 'done' || s.state === 'off' ? 'old' : '';
  return (
    <div className="card tap" onClick={() => setSheet({ kind: 'project', id: p.id })}>
      <div className="row1">
        <div className="av">{initials(p.client)}</div>
        <div className="who"><div className="nm">{p.client}</div><div className="brand">{p.brand || p.service}</div></div>
        <span className={'age ' + pill}>{stagesLine}</span>
      </div>
      <div className={'status ' + s.state}>{s.stageName}: {s.label}</div>
      <div className="pills">
        <span className="pill">{p.service}</span>
        <ProjectFlags p={p} />
        {p.designerName && <span className="pill">{p.designerName}</span>}
        {isActive(p) && !p.meeting_at && <span className="pill warn">Discovery pending</span>}
        {isActive(p) && p.meeting_at && !p.designer_id && <span className="pill due">Needs a designer</span>}
        {p.leadName && role !== 'lead' && <span className="pill">TL {p.leadName}</span>}
        {money && p.balance > 0 && <span className="pill due">{L.inr(p.balance)} due</span>}
        {p.rev.over && <span className="pill warn">Over revision limit</span>}
        {p.rev.atLimit && <span className="pill Contacted">At revision limit</span>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ leads
function LeadsView({ role, data, setSheet, projects }) {
  const [filter, setFilter] = useState('new');
  const [q, setQ] = useState('');
  const today = L.todayIST(), now = Date.now();
  const leads = data.leads;
  const sets = {
    new: leads.filter(l => l.status === 'new' && now - new Date(l.received_at).getTime() < 14 * 86400000),
    follow: leads.filter(l => l.next_follow_up && l.next_follow_up <= today && !['won', 'lost'].includes(l.status)),
    quote: leads.filter(l => l.status === 'quote_sent'),
    won: leads.filter(l => l.status === 'won'),
    all: leads
  };
  const setup = leads.filter(l => l.status === 'won' && !l.project_id);
  const tiles = [['new', 'To call', 'phone'], ['follow', 'Follow-ups', 'clock'], ['quote', 'Quote sent', 'doc'], ['won', 'Won', 'star'], ['all', 'All', 'list']];
  const ql = q.trim().toLowerCase();
  const list = sets[filter].filter(l => !ql || `${l.name} ${l.brand} ${l.service} ${l.requirement}`.toLowerCase().includes(ql));
  const asc = [...list].sort((a, b) => new Date(b.received_at) - new Date(a.received_at));
  return (
    <>
      <div className="tiles">
        {tiles.map(([k, label, ic]) => (
          <button key={k} className={'tile' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>
            <div className="ic"><Icon n={ic} /></div><b>{sets[k].length}</b><span>{label}</span>
          </button>))}
      </div>
      {(role === 'owner' || role === 'crm') && setup.length > 0 && <button className="emerg ok" onClick={() => setFilter('won')}><Icon n="star" /><div><b>{setup.length} won deal{setup.length > 1 ? 's' : ''} waiting for project setup</b><small>Open a won lead and tap "Create project". Sales has already entered the amount and advance.</small></div></button>}
      <div className="bar"><div className="sbox"><span className="si"><Icon n="search" /></span><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, brand, requirement" /></div></div>
      <div id="list">
        {!asc.length && <div className="empty">No leads here.</div>}
        {asc.slice(0, 100).map(l => <LeadCard key={l.id} l={l} role={role} setSheet={setSheet} />)}
        {asc.length > 100 && <div className="fine">Showing the first 100. Use search to narrow down.</div>}
      </div>
    </>
  );
}

function LeadCard({ l, role, setSheet }) {
  const waiting = Date.now() - new Date(l.received_at).getTime();
  const phone = L.normalizePhone(l.phone);
  const canProject = (role === 'owner' || role === 'crm') && l.status === 'won' && !l.project_id;
  return (
    <div className="card">
      <div className="row1 tap" onClick={() => setSheet({ kind: 'lead', id: l.id })}>
        <div className="av">{initials(l.name === '(no name)' ? l.brand : l.name)}</div>
        <div className="who"><div className="nm">{l.name || '(no name)'}</div><div className="brand">{l.brand || l.service}</div></div>
        <span className={'age' + (l.status === 'new' && waiting > 3600000 ? ' late' : l.status !== 'new' ? ' old' : '')}>{l.status === 'new' ? L.ageLabel(l.received_at) : l.status.replace('_', ' ')}</span>
      </div>
      {l.requirement && <div className="sub">{l.requirement}</div>}
      <div className="pills">{l.service && <span className="pill">{l.service}</span>}{l.source && l.source !== 'Instagram' && <span className="pill">{l.source}</span>}{l.quote_amount > 0 && <span className="pill money">Quote {L.inr(l.quote_amount)}</span>}{l.status === 'won' && <span className="pill Won">Won {L.inr(l.won_amount)}</span>}{l.status === 'won' && l.won_advance > 0 && <span className="pill">Advance {L.inr(l.won_advance)}</span>}{l.project_id && <span className="pill">Project created</span>}</div>
      <div className="acts">
        {phone ? <a className="btn call" href={`tel:+${phone}`} onClick={() => api.leadEvent(l.id, 'call').catch(() => {})}>Call</a> : <span className="btn off">Call</span>}
        {phone ? <a className="btn wa" target="_blank" rel="noreferrer" href={L.waLink(phone, L.leadMessage(l))} onClick={() => api.leadEvent(l.id, 'whatsapp').catch(() => {})}>WhatsApp</a> : <span className="btn off">WhatsApp</span>}
        {canProject ? <button className="btn upd" onClick={() => setSheet({ kind: 'add', lead: l })}>Create project</button> : <button className="btn upd" onClick={() => setSheet({ kind: 'lead', id: l.id })}>Update</button>}
      </div>
    </div>
  );
}
