// Brandstro Arena: work. compete. grow. beyond.
// Everything shown here is worked out in the database (arena.sql). Other people's data is limited to
// display name, rank and league points; my own details come from arena_me; the owner's tools from arena_admin.
import React, { useEffect, useState, useCallback, useRef } from 'react';
import * as api from './api.js';
import * as L from './logic.js';
import { Icon, Field } from './ui.jsx';
import { CheckinCards, TeamReportCard, RoleToday } from './work.jsx';
import { OwnerLeadTiles, StatsPdfButton } from './owner.jsx';
import { OpsToday } from './ops.jsx';
import { confettiCannons, confettiRain, sparkBurst, fireworks, coinsTo, screenGlow, shake, bigFxOn, setBigFx } from './fx-engine.js';

const pct = a => (a === null || a === undefined ? null : Math.round(Number(a) * 100));
const initialsOf = s => (String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] || '').join('') || '?').toUpperCase();
const fmtWeek = ymd => { if (!ymd) return ''; const e = L.addDaysYmd(ymd, 6); return `${L.fmtDay(ymd).slice(4)} – ${L.fmtDay(e).slice(4)}`; };
const ago = iso => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m || 1} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const arenaTabFor = role => ({ designer: 'today', lead: 'assign', head: 'assign', crm: 'discovery' }[role]);

// ------------------------------------------------------------------ small pieces
export function Bar({ value, gold }) {
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  return <div className={'ar-bar' + (gold ? ' gold' : '')} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}><i style={{ width: `${v * 100}%` }} /></div>;
}
function rankLine(week) {
  if (!week) return '';
  if (week.provisional) { const d = week.detail || {}; return `Provisional · ${d.eligible_days || 0} of ${d.min_days || 3} working days so far`; }
  if (!week.public) return 'Private · you are not on the shared board';
  if (!week.rank) return 'Not ranked yet';
  return `Rank #${week.rank} of ${week.ranked}`;
}
function gapLine(week) {
  if (!week || week.provisional || !week.rank) return '';
  if (week.rank === 1 && !week.gap_up) return week.ranked > 1 ? 'You lead this week' : '';
  if (week.gap_up) return `${week.gap_up} pts to move up` + (week.gap_tie ? ` · ${week.gap_tie} to tie` : '');
  return '';
}

// "+20 XP" after a save. Counts up unless the person prefers less motion. No sound.
export function XpBurst({ amount, onDone }) {
  const [shown, setShown] = useState(reducedMotion() ? amount : 0), ref = useRef(null);
  useEffect(() => {
    let raf, t0;
    const r = ref.current && ref.current.getBoundingClientRect();
    if (r) {
      sparkBurst(r.left + r.width / 2, r.top + r.height / 2, 30);
      const target = document.querySelector('.ar-strip .ar-stat.lvl b, .ar-hero-stats > div:nth-child(2) b, .ar-stat.main b');
      if (target) coinsTo(r.left + r.width / 2, r.top + r.height / 2, target, Math.min(10, 4 + Math.round(amount / 10)));
    }
    if (!reducedMotion()) {
      const step = t => { t0 = t0 || t; const k = Math.min(1, (t - t0) / 650); setShown(Math.round(amount * k)); if (k < 1) raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    }
    const t = setTimeout(onDone, 2600);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [amount]);   // eslint-disable-line
  return <div ref={ref} className="ar-burst" role="status" aria-live="polite"><Icon n="bolt" /> +{shown} XP</div>;
}

// ------------------------------------------------------------------ compact status on each person's normal first screen
export function ArenaStrip({ arena, setTab, setSheet, fx }) {
  if (!arena || !arena.enabled) return null;
  const rankUp = fx && fx.rankUp, ticking = (fx && fx.ticking) || [];
  const lv = L.levelOf(arena.xp_total), w = arena.week;
  const todo = (arena.missions || []).filter(m => !m.done).sort((a, b) => Number(b.urgent) - Number(a.urgent)).slice(0, 3);
  return (
    <section className="ar-strip" aria-label="Your Arena progress">
      <div className="ar-strip-top">
        <div className="ar-tag">ARENA</div>
        {arena.competes && w && !w.provisional && w.score !== null ? <>
          <div className="ar-stat main"><b>{w.score}</b><span>league pts</span></div>
          <div className="ar-stat"><b>{w.rank ? `#${w.rank}` : 'Private'}{rankUp && <span className="ar-rankup" aria-label={`Moved up from ${rankUp.from} to ${rankUp.to}`}><Icon n="up" size={12} />#{rankUp.from}→#{rankUp.to}</span>}</b><span>{w.rank ? (gapLine(w) || 'this week') : 'not on the shared board'}</span></div>
        </> : arena.competes ? (
          <div className="ar-stat main"><b>{(w && w.detail && w.detail.eligible_days) || 0}/{(w && w.detail && w.detail.min_days) || 3}</b><span>working days to get ranked</span></div>
        ) : <div className="ar-stat main"><b>{arena.xp_week}</b><span>XP this week</span></div>}
        <div className="ar-stat lvl"><b>Lv {lv.level}</b><span>{lv.title}</span><Bar value={lv.progress} /></div>
        {arena.competes && <div className="ar-stat"><b><Icon n="flame" size={16} /> {arena.streak}</b><span>day streak</span></div>}
        <button className="ar-open" onClick={() => setTab('arena')}>Open Arena</button>
      </div>
      {(todo.length > 0 || ticking.length > 0) && <MissionList missions={todo} ticking={ticking} setTab={setTab} setSheet={setSheet} compact />}
    </section>
  );
}

export function MissionList({ missions, ticking = [], setTab, setSheet, compact, onAction }) {
  const tk = new Set(ticking.map(m => m.key));
  if (!missions.length && !ticking.length) return <div className="fine">Nothing is due right now.</div>;
  return (
    <div className={'ar-missions' + (compact ? ' compact' : '')}>
      {ticking.map(m => (
        <div key={'t' + m.key} className="ar-mission ticking" role="status" aria-label={`Done: ${m.title}`}>
          <span className="ar-check" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg></span>
          <span className="ar-mt"><b>{m.title}</b>{m.sub && <small>{m.sub}</small>}</span>
          {m.xp > 0 && <span className="ar-xp">Done!</span>}
        </div>))}
      {missions.filter(m => !tk.has(m.key)).map(m => (
        <button key={m.key} className={'ar-mission' + (m.done ? ' done' : '') + (m.urgent && !m.done ? ' urgent' : '')}
          onClick={() => { if (m.action && onAction) onAction(m.action); else if (m.tab === 'projects' && m.project_id && setSheet) setSheet({ kind: 'project', id: m.project_id }); else setTab(m.tab); }}>
          <span className="ar-check" aria-hidden="true">{m.done ? <Icon n="check" size={14} /> : null}</span>
          <span className="ar-mt"><b>{m.title}</b>{m.sub && <small>{m.sub}</small>}</span>
          {m.xp > 0 && <span className="ar-xp">{m.done ? 'Earned' : `+${m.xp} XP`}</span>}
        </button>))}
    </div>
  );
}

// ------------------------------------------------------------------ review queue (team lead / Creative Head / owner), shown on the Assign page
export function ReviewQueue({ act }) {
  const [list, setList] = useState(null), [openId, setOpenId] = useState(null), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(() => api.arenaReviewQueue().then(setList).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);
  if (!list || !list.length) return null;
  const decide = async (id, accept) => {
    setBusy(true);
    const ok = await act(() => api.arenaReview(id, accept, note), accept ? 'Accepted' : 'Sent back to the designer');
    setBusy(false); if (ok) { setOpenId(null); setNote(''); load(); }
  };
  return (<>
    <h2>Waiting for your review <span className="ar-count">{list.length}</span></h2>
    <div className="box ar-reviews">
      {list.map(r => (
        <div className="ar-rev" key={r.id}>
          <div className="ar-rev-top"><div><b>{r.designer} · {r.client}</b><small>{r.stage} · {r.service} · sent {ago(r.submitted_at)}</small></div></div>
          <div className="note">{r.note}</div>
          {openId === r.id ? (<>
            <Field label="What needs to change?"><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Be specific, e.g. thicker strokes, try the green palette" /></Field>
            <div className="ar-row2"><button className="btn ghost" disabled={busy} onClick={() => { setOpenId(null); setNote(''); }}>Cancel</button>
              <button className="btn upd" disabled={busy || !note.trim()} onClick={() => decide(r.id, false)}>Send back</button></div>
          </>) : (
            <div className="ar-row2"><button className="btn ghost" disabled={busy} onClick={() => { setOpenId(r.id); setNote(''); }}>Send back</button>
              <button className="btn save" style={{ marginTop: 0 }} disabled={busy} onClick={() => decide(r.id, true)}>Accept</button></div>)}
        </div>))}
    </div>
  </>);
}

// ------------------------------------------------------------------ leaderboard
export function Podium({ rows, isMe }) {
  const top = rows.filter(r => r.rank <= 3).slice(0, 3);
  if (!top.length) return null;
  const order = [top[1], top[0], top[2]];   // 2nd left, 1st centre, 3rd right
  return (
    <div className="ar-podium" role="list" aria-label="Top three this week">
      {order.map((r, i) => r ? (
        <div key={i} role="listitem" className={`ar-step p${r.rank === 1 ? 1 : i === 0 ? 2 : 3}${isMe(r) ? ' ar-me' : ''}`} aria-label={`Rank ${r.rank}: ${r.displayName}, ${r.leaguePoints} points`}>
          {r.rank === 1 && <span className="ar-crown" aria-hidden="true"><Icon n="crown" size={22} /></span>}
          <div className="ar-av">{r.avatar ? <img src={r.avatar} alt="" /> : initialsOf(r.displayName)}</div>
          <b className="ar-pn">{r.displayName}{isMe(r) ? ' (you)' : ''}</b>
          <span className="ar-pts">{r.leaguePoints}</span>
          <div className="ar-block"><span>{r.rank}</span></div>
        </div>) : <div key={i} className="ar-step empty" aria-hidden="true" />)}
    </div>
  );
}

function Leaderboard({ arena }) {
  const [which, setWhich] = useState('this'), [board, setBoard] = useState(null), [err, setErr] = useState(''), [tick, setTick] = useState(0);
  const thisWeek = arena.week_start || L.weekStart(L.todayIST()), lastWeek = L.addDaysYmd(thisWeek, -7);
  const week = which === 'this' ? thisWeek : lastWeek;
  useEffect(() => { setBoard(null); setErr(''); api.arenaBoard(week).then(setBoard).catch(e => setErr(e.message)); }, [week, arena.xp_total, tick]);
  const mw = which === 'this' ? arena.week : null;
  const isMe = r => !!(r && mw && mw.rank && r.rank === mw.rank && r.leaguePoints === mw.score && r.displayName === mw.display);
  return (
    <div className="ar-board">
      <div className="ar-boardhead">
        <div><h3>Weekly league</h3><small>{fmtWeek(week)}{board && board.final ? ' · final' : board ? ' · live' : ''}</small></div>
        <div className="ar-seg" role="tablist">{[['this', 'This week'], ['last', 'Last week']].map(([k, l]) => <button key={k} role="tab" aria-selected={which === k} className={which === k ? 'on' : ''} onClick={() => setWhich(k)}>{l}</button>)}</div>
      </div>
      {err && <div className="warnbox">{err} <button className="lnk" onClick={() => setTick(t => t + 1)}>Try again</button></div>}
      {!board && !err && <div className="ar-skel" aria-label="Loading" />}
      {board && !board.rows.length && <div className="empty">No ranks yet. People appear after {arena.week && arena.week.detail ? arena.week.detail.min_days : 3} working days of real work in the week.</div>}
      {board && board.rows.length > 0 && <>
        <Podium key={week} rows={board.rows} isMe={isMe} />
        <ol className="ar-list">
          {board.rows.map((r, i) => <li key={i} className={isMe(r) ? 'ar-me' : ''}><span className="ar-rk">{r.rank}</span>{r.avatar ? <img className="ar-li-av" src={r.avatar} alt="" /> : <span className="ar-li-av">{initialsOf(r.displayName)}</span>}<span className="ar-nm">{r.displayName}</span><b>{r.leaguePoints}</b></li>)}
        </ol>
        <div className="fine">Shared board shows only name, rank and points. Ties share a rank. Updated {ago(board.computed_at)}.</div>
      </>}
    </div>
  );
}

// ------------------------------------------------------------------ my score, explained
function ScoreExplained({ week }) {
  if (!week || !week.detail) return null;
  const d = week.detail;
  const rows = [
    ['CRM updates', d.updates, `${d.updates.reports_done || 0} of ${d.updates.reports_due || 0} check-ins on working days (late ones count half)`],
    ['Work on time', d.work, 'Your projects in team stages that are not late (client waiting is not counted)'],
    ['Quality', d.quality, d.quality.reviewed ? `${d.quality.accepted} of ${d.quality.reviewed} reviews accepted` : 'No reviews decided yet'],
    ['Teamwork', d.teamwork, 'Not measured yet']];
  return (
    <div className="box ar-explain">
      <h3>How your points are worked out</h3>
      <p className="fine" style={{ marginTop: 4 }}>Points = 1000 × your completion in each part that applies to you. Doing your own work fully counts the same whether you have 2 projects or 7.</p>
      {rows.map(([name, c, help]) => (
        <div className="ar-cat" key={name}>
          <div className="ar-cat-top"><b>{name}</b><span>{c.weight}%</span><b className="ar-cat-v">{pct(c.attainment) === null ? 'Not counted' : pct(c.attainment) + '%'}</b></div>
          <Bar value={c.attainment} /><small>{help}</small>
        </div>))}
      <div className="fine">{week.provisional ? `Provisional until you have ${d.min_days} working days with work due this week (${d.eligible_days} so far).` : `Based on ${d.eligible_days} working days this week.`} Holidays and days off are skipped.</div>
    </div>
  );
}

function LevelJourney({ xp }) {
  const lv = L.levelOf(xp);
  return (
    <div className="box ar-journey">
      <h3>Level journey</h3>
      <div className="ar-lvhead"><div className="ar-lvbadge">{lv.level}</div><div><b>{lv.title}</b><small>{lv.xp.toLocaleString('en-IN')} XP{lv.next !== null ? ` · ${lv.toNext.toLocaleString('en-IN')} XP to level ${lv.level + 1}` : ' · top level reached'}</small><Bar value={lv.progress} gold /></div></div>
      <div className="ar-titles">{L.LEVEL_TITLES.map(([l, t]) => <span key={l} className={lv.level >= l ? 'on' : ''}>{t}<small>Lv {l} · {L.LEVELS[l - 1].toLocaleString('en-IN')} XP</small></span>)}</div>
      <div className="fine">Levels are personal progress only. They never reset and are not a job grade.</div>
    </div>
  );
}

function History({ items }) {
  const [all, setAll] = useState(false);
  return (
    <div className="box">
      <h3>My XP history</h3>
      {!items.length && <div className="fine">No points yet. They appear here as soon as your work is saved.</div>}
      {items.length > 10 && <button className="lnk" style={{ padding: 0 }} onClick={() => setAll(a => !a)}>{all ? 'Show latest 10' : `Show all ${items.length}`}</button>}
      {(all ? items : items.slice(0, 10)).map((x, i) => <div className="att" key={i}><div><b>{x.label}</b><small className="dim">{x.project ? x.project + ' · ' : ''}{ago(x.at)}{x.note ? ' · ' + x.note : ''}</small></div><b className={x.xp < 0 ? 'ar-neg' : 'ar-pos'}>{x.xp > 0 ? '+' : ''}{x.xp}</b></div>)}
    </div>
  );
}

function MySettings({ arena, act }) {
  const [pub, setPub] = useState(arena.player.public), [alias, setAlias] = useState(arena.player.alias || ''), [msg, setMsg] = useState(''), [cel, setCel] = useState(arena.player.celebrate !== false);
  const changed = pub !== arena.player.public || alias !== (arena.player.alias || '') || cel !== (arena.player.celebrate !== false);
  return (
    <div className="box">
      <h3>My leaderboard settings</h3>
      <label className="chk"><input type="checkbox" checked={pub} onChange={e => setPub(e.target.checked)} /> Show me on the shared leaderboard</label>
      {arena.celebrations && <label className="chk"><input type="checkbox" checked={cel} onChange={e => setCel(e.target.checked)} /> Celebrate my wins with the team (a short pop-up for everyone)</label>}
      <Field label="Name on the board (optional)"><input type="text" maxLength={24} value={alias} onChange={e => setAlias(e.target.value)} placeholder={arena.name ? arena.name.split(' ')[0] : ''} /></Field>
      <button className="btn save" disabled={!changed} onClick={() => act(() => api.arenaSetMe(pub, alias, cel), 'Saved')}>Save</button>
      <div className="fine">Others only ever see your board name, rank and points{arena.celebrations ? ', plus a short "well done" pop-up when you reach a new title, move into the top 3, or your work is accepted' : ''}. Your XP, streak and score details stay private.</div>
      <BigFxSwitch />
      <h3 style={{ marginTop: 22 }}>Something looks wrong?</h3>
      <Field label="Ask the owner to check your points"><textarea rows={2} value={msg} onChange={e => setMsg(e.target.value)} placeholder="e.g. My Tuesday report is not counted" /></Field>
      <button className="btn upd" disabled={!msg.trim()} onClick={async () => { if (await act(() => api.arenaAppeal(arena.week_start, msg), 'Sent to the owner')) setMsg(''); }}>Send privately</button>
      {(arena.appeals || []).map(a => <div className="fine" key={a.id}>{L.fmtDay(String(a.created_at).slice(0, 10))}: {a.message} — {a.status === 'open' ? 'waiting' : (a.status === 'fixed' ? 'fixed' : 'checked, no change')}{a.answer ? ` (${a.answer})` : ''}</div>)}
    </div>
  );
}

// ------------------------------------------------------------------ the Arena tab = every role's home page
// Top: today's real work for that role (check-ins, team report, queues). Below: Arena progress (when Arena is on).
const LEAGUE_NOTE = { lead: 'Team Leads compete through their team (Logo vs Packaging), not on the individual board.', head: 'The Creative Head has private progress only; no public rank.', crm: 'The Client Manager has private progress only; no public rank.', sales: 'Private progress only.', hr: 'Private progress only.' };

export function TeamBoard({ arena }) {
  const [t, setT] = useState(null);
  useEffect(() => { api.arenaTeamBoard(arena.week_start).then(setT).catch(() => setT({ teams: [] })); }, [arena.week_start, arena.xp_total]);
  if (!t) return <div className="ar-skel" style={{ height: 110 }} />;
  const teams = t.teams || [];
  return (
    <div className="ar-board ar-teams">
      <div className="ar-boardhead"><div><h3>Team battle</h3><small>Average weekly points of each team's ranked designers</small></div></div>
      <div className="ar-vs">
        {['Logo', 'Packaging'].map((name, i) => { const x = teams.find(y => y.team === name) || {}; return (
          <React.Fragment key={name}>
            {i === 1 && <span className="ar-vs-x" aria-hidden="true">VS</span>}
            <div className={'ar-team' + (x.rank === 1 ? ' lead' : '')}>
              {x.rank === 1 && <Icon n="crown" size={18} />}
              <b>{name === 'Logo' ? 'Logo team' : 'Packaging team'}</b>
              <span className="ar-team-pts">{x.provisional || x.points == null ? '—' : x.points}</span>
              <small>{x.provisional ? 'Not enough ranked designers yet' : x.rank ? `Rank #${x.rank}` : ''}</small>
            </div>
          </React.Fragment>); })}
      </div>
    </div>
  );
}

function OwnerToday({ setTab }) {
  const [c, setC] = useState(null), [t, setT] = useState(null);
  useEffect(() => { api.checkinsFor().then(setC).catch(() => setC(null)); api.teamReports().then(setT).catch(() => setT(null)); }, []);
  const el = c ? c.people.filter(p => p.workday && !p.off) : [];
  const n = s => el.filter(p => p[s] && p[s].status === 'submitted').length;
  const tr = t ? t.items.filter(x => x.day === t.today && x.status === 'submitted').length : null;
  return (
    <div className="tiles wk-tiles">
      <button className="tile wk-tile" onClick={() => setTab('reports')}><div className="ic"><Icon n="clock" /></div><b>{c ? `${n('am')}/${el.length}` : '…'}</b><span>Pre-lunch check-ins today</span></button>
      <button className="tile wk-tile" onClick={() => setTab('reports')}><div className="ic"><Icon n="check" /></div><b>{c ? `${n('pm')}/${el.length}` : '…'}</b><span>End-of-day check-ins today</span></button>
      <button className="tile wk-tile" onClick={() => setTab('reports')}><div className="ic"><Icon n="users" /></div><b>{tr === null ? '…' : `${tr}/2`}</b><span>Team reports today</span></button>
    </div>
  );
}

export function ArenaView({ arena, role, profile, projects, data, act, say, setTab, setSheet, reloadArena, fx, today }) {
  const [openKey, setOpenKey] = useState(null);
  const on = !!(arena && arena.enabled);
  const lv = on ? L.levelOf(arena.xp_total) : null, w = on ? arena.week : null;
  const missions = on ? [...(arena.missions || [])].sort((a, b) => Number(a.done) - Number(b.done) || Number(b.urgent) - Number(a.urgent)) : [];
  const onAction = k => setOpenKey(k);
  return (
    <div className="dash ar">
      <h2 className="wk-h">Today</h2>
      {role === 'designer' && <CheckinCards profile={profile} projects={projects} act={act} openKey={openKey && openKey.startsWith('checkin:') ? openKey.slice(8) : null} onOpened={() => setOpenKey(null)} />}
      {role === 'lead' && <TeamReportCard act={act} openKey={openKey === 'teamreport' ? 1 : null} onOpened={() => setOpenKey(null)} />}
      {['crm', 'head', 'sales', 'owner'].includes(role) && <RoleToday role={role} projects={projects} data={data} setTab={setTab} setSheet={setSheet} act={act} />}
      {role === 'owner' && <><OwnerToday setTab={setTab} /><h2>Leads and projects</h2><OwnerLeadTiles setTab={setTab} /><StatsPdfButton today={today} say={say} projects={projects} /></>}
      <OpsToday role={role} profile={profile} projects={projects} data={data} act={act} setSheet={setSheet} today={today} />
      {role === 'hr' && <div className="tiles wk-tiles"><button className="tile wk-tile" onClick={() => setTab('hr')}><div className="ic"><Icon n="clock" /></div><b>›</b><span>Today's attendance</span></button><button className="tile wk-tile" onClick={() => setTab('hr')}><div className="ic"><Icon n="rupee" /></div><b>›</b><span>Cash book & salaries</span></button><button className="tile wk-tile" onClick={() => setTab('hr')}><div className="ic"><Icon n="list" /></div><b>›</b><span>Accounts</span></button><button className="tile wk-tile" onClick={() => setTab('hr')}><div className="ic"><Icon n="bell" /></div><b>›</b><span>Remind the Founder</span></button></div>}

      {role !== 'owner' && !arena && <div className="box fine">Arena progress could not load. Your work above is not affected. <button className="lnk" onClick={reloadArena}>Try again</button></div>}
      {on && role !== 'owner' && <>
        <section className="ar-hero" style={{ marginTop: 20 }}>
          <div className="ar-hero-l"><div className="ar-kicker">BRANDSTRO ARENA</div><h2>Work. Compete. Grow. Beyond.</h2><small>Week of {fmtWeek(arena.week_start)} · your real work earns points</small></div>
          <div className="ar-hero-stats">
            {arena.competes && <div><b>{w && !w.provisional && w.score !== null ? w.score : '—'}{fx && fx.rankUp && <span className="ar-rankup"><Icon n="up" size={12} />#{fx.rankUp.from}→#{fx.rankUp.to}</span>}</b><span>League points</span><small>{rankLine(w)}{gapLine(w) ? ' · ' + gapLine(w) : ''}</small></div>}
            <div><b>Lv {lv.level}</b><span>{lv.title}</span><small>{lv.xp.toLocaleString('en-IN')} XP total</small></div>
            <div><b>+{arena.xp_today}</b><span>XP today</span><small>{arena.xp_week} this week</small></div>
            {arena.competes && <div><b>{arena.streak}</b><span>Day streak</span><small>working days with both check-ins</small></div>}
          </div>
        </section>
        {LEAGUE_NOTE[role] && <div className="fine">{LEAGUE_NOTE[role]}</div>}
        <div className="ar-grid">
          <div>
            <h2>Missions</h2>
            <div className="box"><MissionList missions={missions} ticking={(fx && fx.ticking) || []} setTab={setTab} setSheet={setSheet} onAction={onAction} /></div>
            {arena.competes && <><h2>My week</h2><ScoreExplained week={w} /></>}
          </div>
          <div>{['lead', 'head', 'owner'].includes(role) && <><h2>Teams</h2><TeamBoard arena={arena} /></>}<h2>Designer league</h2><Leaderboard arena={arena} /></div>
        </div>
        <div className="ar-grid">
          <div><LevelJourney xp={arena.xp_total} /><History items={arena.recent || []} /></div>
          <div><MySettings key={`${arena.player.public}${arena.player.alias}${arena.player.celebrate}`} arena={arena} act={act} /></div>
        </div>
      </>}
      {role === 'owner' && <>
        {on && <div className="ar-grid"><div><h2>Teams</h2><TeamBoard arena={arena} /></div><div><h2>Designer league</h2><Leaderboard arena={arena} /></div></div>}
        <h2>Arena controls</h2>
        <ArenaControl act={act} say={say} reloadArena={reloadArena} />
      </>}
    </div>
  );
}

// ------------------------------------------------------------------ owner: Arena Control Center
const DOW = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
const ROLE = { designer: 'Designer', lead: 'Team Lead', head: 'Creative Head', crm: 'Client Manager', owner: 'Founder', sales: 'Sales', hr: 'HR' };

export function ArenaControl({ act, reloadArena }) {
  const [a, setA] = useState(null), [err, setErr] = useState('');
  const load = useCallback(() => api.arenaAdmin().then(x => { setA(x); setErr(''); }).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const run = async (fn, msg) => { const ok = await act(fn, msg); if (ok) { await load(); reloadArena && reloadArena(); } return ok; };
  if (err) return <div className="warnbox">{err} <button className="lnk" onClick={load}>Try again</button></div>;
  if (!a) return <div className="ar-skel" aria-label="Loading" />;
  const s = a.settings, ad = a.adoption;
  const rate = ad.reports_due ? Math.round(ad.reports_done / ad.reports_due * 100) : null;
  return (
    <>
      <section className="ar-hero owner">
        <div className="ar-hero-l"><div className="ar-kicker">ARENA CONTROL CENTER</div><h2>{s.enabled ? 'Arena is ON' : 'Arena is OFF'}</h2><small>{s.pilot_start ? `Pilot started ${L.fmtDay(L.todayIST(new Date(s.pilot_start).getTime()))}` : 'Set a pilot start date, then switch on'} · only you see this page</small></div>
        <div className="ar-hero-stats">
          <div><b>{rate === null ? '—' : rate + '%'}</b><span>Reports done</span><small>{ad.reports_done} of {ad.reports_due} due this week</small></div>
          <div><b>{ad.reviews_waiting}</b><span>Reviews waiting</span><small>{ad.accepted_week} of {ad.reviews_week} accepted this week</small></div>
          <div><b>{ad.xp_week}</b><span>XP this week</span><small>all people</small></div>
          <div><b>{a.errors}</b><span>Processing errors</span><small>last 7 days</small></div>
        </div>
      </section>
      <div className="ar-grid">
        <div><Settings s={s} run={run} /><Rules rules={a.rules} run={run} /></div>
        <div><Players players={a.players} run={run} /><DaysOff list={a.days_off} players={a.players} run={run} /></div>
      </div>
      <div className="ar-grid">
        <div><Appeals list={a.appeals} run={run} /></div>
        <div><RecentXp list={a.recent_xp} run={run} />
          <div className="box"><h3>Fix missed points</h3><p className="fine" style={{ marginTop: 4 }}>Goes through every CRM action since the pilot start and adds any points that were missed. Safe to run again; nothing is ever given twice.</p>
            <button className="btn ghost" onClick={() => run(() => api.arenaReconcile().then(n => `${n} missed point entr${n === 1 ? 'y' : 'ies'} added`), 'Checked')}>Check now</button>
            {a.audit.length > 0 && <><div className="lbl">Recent changes</div>{a.audit.slice(0, 8).map((x, i) => <div className="fine" key={i}>{ago(x.at)} · {x.name || '—'} · {x.action}</div>)}</>}
          </div>
        </div>
      </div>
    </>
  );
}

function Settings({ s, run }) {
  const [on, setOn] = useState(s.enabled), [start, setStart] = useState(s.pilot_start ? new Date(new Date(s.pilot_start).getTime() + 19800000).toISOString().slice(0, 10) : '');
  const [days, setDays] = useState(s.work_days), [min, setMin] = useState(s.min_days), [sla, setSla] = useState(s.assign_sla_hours), [note, setNote] = useState(s.min_note), [cel, setCel] = useState(s.celebrations !== false);
  const save = () => run(() => api.arenaSettingsSet({ enabled: on, pilot_start: start ? `${start}T00:00:00+05:30` : '', work_days: days, min_days: Number(min), assign_sla_hours: Number(sla), min_note: Number(note), celebrations: cel }), 'Arena settings saved');
  return (
    <div className="box">
      <h3>Settings</h3>
      <label className="chk"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} /> Arena switched on for the team</label>
      <label className="chk"><input type="checkbox" checked={cel} onChange={e => setCel(e.target.checked)} /> Celebrate wins with the whole team (pop-ups in everyone's CRM)</label>
      <Field label="Pilot start (points count from this day)"><input type="date" value={start} onChange={e => setStart(e.target.value)} /></Field>
      <div className="lbl">Working days</div>
      <div className="chips">{DOW.map(([n, l]) => <button type="button" key={n} className={'chip2' + (days.includes(n) ? ' on' : '')} aria-pressed={days.includes(n)} onClick={() => setDays(d => d.includes(n) ? d.filter(x => x !== n) : [...d, n].sort())}>{l}</button>)}</div>
      <div className="ar-row3">
        <Field label="Days before ranked"><input type="number" min={1} max={7} value={min} onChange={e => setMin(e.target.value)} /></Field>
        <Field label="Assign within (hours)"><input type="number" min={1} value={sla} onChange={e => setSla(e.target.value)} /></Field>
        <Field label="Report min. letters"><input type="number" min={1} value={note} onChange={e => setNote(e.target.value)} /></Field>
      </div>
      <button className="btn save" disabled={on && !start} onClick={save}>Save settings</button>
      {on && !start && <div className="fine">Choose a pilot start date to switch Arena on.</div>}
    </div>
  );
}

function Rules({ rules, run }) {
  const [edit, setEdit] = useState({});
  return (
    <div className="box">
      <h3>Point rules</h3>
      <p className="fine" style={{ marginTop: 4 }}>A change applies from now on. Points already earned keep their old value.</p>
      <table className="t ar-rules"><thead><tr><th>Action</th><th>Who</th><th>XP</th><th>On</th><th /></tr></thead><tbody>
        {rules.map(r => { const e = edit[r.key] || { xp: r.xp, active: r.active }; const dirty = Number(e.xp) !== r.xp || e.active !== r.active;
          return <tr key={r.key}><td>{r.label}{r.daily_cap ? <div className="dim">max {r.daily_cap} a day</div> : null}</td><td>{r.roles.map(x => ROLE[x] || x).join(', ')}</td>
            <td><input aria-label={`XP for ${r.label}`} type="number" min={0} max={500} value={e.xp} onChange={ev => setEdit({ ...edit, [r.key]: { ...e, xp: ev.target.value } })} /></td>
            <td><input aria-label={`${r.label} on`} type="checkbox" checked={e.active} onChange={ev => setEdit({ ...edit, [r.key]: { ...e, active: ev.target.checked } })} /></td>
            <td>{dirty && <button className="btn small upd" onClick={() => run(() => api.arenaRuleSet(r.key, e.xp, e.active), 'Rule updated')}>Save</button>}</td></tr>; })}
      </tbody></table>
    </div>
  );
}

function Players({ players, run }) {
  const [open, setOpen] = useState(null);
  const list = players.filter(p => p.role !== 'owner');
  return (
    <div className="box">
      <h3>People</h3>
      <table className="t"><thead><tr><th>Person</th><th>Week</th><th>XP week</th><th>XP total</th><th>In</th></tr></thead><tbody>
        {list.map(p => { const w = p.week; return (<React.Fragment key={p.id}>
          <tr className="tap" onClick={() => setOpen(open === p.id ? null : p.id)}>
            <td><b>{p.name}</b><div className="dim">{ROLE[p.role] || p.role}{!p.public ? ' · private' : ''}{p.alias ? ` · "${p.alias}"` : ''}</div></td>
            <td>{w ? (w.provisional ? <span className="dim">prov.</span> : <>{w.score}{w.rank ? <span className="dim"> #{w.rank}</span> : ''}</>) : <span className="dim">—</span>}</td>
            <td>{p.xp_week}</td><td>{p.xp_total}</td>
            <td onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`${p.name} takes part`} checked={!p.excluded} onChange={e => run(() => api.arenaPlayerSet(p.id, !e.target.checked), e.target.checked ? 'Added to Arena' : 'Left out of Arena')} /></td>
          </tr>
          {open === p.id && w && w.detail && <tr><td colSpan={5}><div className="ar-mini">{[['Updates', w.detail.updates], ['On time', w.detail.work], ['Quality', w.detail.quality]].map(([n, c]) => <span key={n}>{n}: <b>{pct(c.attainment) === null ? 'n/a' : pct(c.attainment) + '%'}</b></span>)}<span>Days: <b>{w.detail.eligible_days}</b></span></div></td></tr>}
        </React.Fragment>); })}
      </tbody></table>
      <div className="fine">Tap a person to see how their week is worked out. Founder, Sales and HR logins are left out by default.</div>
    </div>
  );
}

function DaysOff({ list, players, run }) {
  const [day, setDay] = useState(''), [who, setWho] = useState(''), [note, setNote] = useState('');
  return (
    <div className="box">
      <h3>Holidays and days off</h3>
      <p className="fine" style={{ marginTop: 4 }}>These days are skipped: no report is expected and streaks do not break. No reasons are stored.</p>
      <div className="ar-row3">
        <Field label="Date"><input type="date" value={day} onChange={e => setDay(e.target.value)} /></Field>
        <Field label="Who"><select value={who} onChange={e => setWho(e.target.value)}><option value="">Everyone (holiday)</option>{players.filter(p => ['designer', 'lead', 'head', 'crm'].includes(p.role)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Label"><input type="text" maxLength={40} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Pongal" /></Field>
      </div>
      <button className="btn upd" disabled={!day} onClick={async () => { if (await run(() => api.arenaDayOff(day, who, note, false), 'Added')) { setDay(''); setNote(''); } }}>Add</button>
      {list.map(o => <div className="att" key={o.id}><div><b>{L.fmtDay(o.day)}</b><small className="dim">{o.name || 'Everyone'}{o.note ? ' · ' + o.note : ''}</small></div>
        <button className="lnk" onClick={() => run(() => api.arenaDayOff(o.day, players.find(p => p.name === o.name)?.id || null, '', true), 'Removed')}>Remove</button></div>)}
    </div>
  );
}

function Appeals({ list, run }) {
  const [ans, setAns] = useState({});
  const open = list.filter(x => x.status === 'open');
  return (
    <div className="box">
      <h3>Score checks asked {open.length > 0 && <span className="ar-count">{open.length}</span>}</h3>
      {!list.length && <div className="fine">Nobody has asked for a check.</div>}
      {list.map(x => (
        <div className="ar-appeal" key={x.id}>
          <b>{x.name}</b><small className="dim"> · {ago(x.created_at)}</small>
          <div className="note">{x.message}</div>
          {x.status === 'open' ? (<>
            <input type="text" value={ans[x.id] || ''} onChange={e => setAns({ ...ans, [x.id]: e.target.value })} placeholder="Short answer for them" />
            <div className="ar-row2"><button className="btn ghost" onClick={() => run(() => api.arenaAppealAnswer(x.id, 'no_change', ans[x.id]), 'Answered')}>Checked, no change</button>
              <button className="btn upd" onClick={() => run(() => api.arenaAppealAnswer(x.id, 'fixed', ans[x.id]), 'Answered')}>Fixed</button></div>
          </>) : <div className="fine">{x.status === 'fixed' ? 'Fixed' : 'No change'}{x.answer ? ': ' + x.answer : ''}</div>}
        </div>))}
    </div>
  );
}

function RecentXp({ list, run }) {
  const [why, setWhy] = useState({}), [open, setOpen] = useState(null);
  return (
    <div className="box">
      <h3>Latest points</h3>
      {!list.length && <div className="fine">No points yet.</div>}
      {list.slice(0, 15).map(x => (
        <div key={x.id}>
          <div className="att"><div><b>{x.name}: {x.rule.replace(/_/g, ' ')}</b><small className="dim">{ago(x.at)}{x.note ? ' · ' + x.note : ''}{x.reversed ? ' · corrected' : ''}</small></div>
            <b className={x.xp < 0 ? 'ar-neg' : 'ar-pos'}>{x.xp > 0 ? '+' : ''}{x.xp}</b>
            {x.kind === 'award' && !x.reversed && <button className="lnk" onClick={() => setOpen(open === x.id ? null : x.id)}>Correct</button>}</div>
          {open === x.id && <div className="ar-row2"><input type="text" value={why[x.id] || ''} onChange={e => setWhy({ ...why, [x.id]: e.target.value })} placeholder="Reason (they will see it)" />
            <button className="btn upd" disabled={!(why[x.id] || '').trim()} onClick={() => run(() => api.arenaXpReverse(x.id, why[x.id]), 'Points corrected')}>Take back</button></div>}
        </div>))}
    </div>
  );
}

// ------------------------------------------------------------------ effects: +XP, level up, rank up, missions ticking, "while you were away"
// Works out what changed between two loads of my Arena status. Remembers (per person, on this device) the last XP seen,
// level and rank, so a visit after time away can say what happened.
export function useArenaFx(arena, uid, pushCard, pushMoment) {
  const prev = useRef(null);
  const [gain, setGain] = useState(0), [rankUp, setRankUp] = useState(null), [ticking, setTicking] = useState([]);
  const levelMoment = (from, to) => { const t0 = L.titleForLevel(from), t1 = L.titleForLevel(to); pushMoment({ big: true, kind: 'level', kicker: 'LEVEL UP', badge: to, title: t0 !== t1 ? `You are now ${t1}!` : `Level ${to}!`, sub: t0 !== t1 ? `${t0} → ${t1} · Level ${to}` : `Level ${from} → Level ${to} · ${t1}` }); };
  const reviewMoment = () => pushMoment({ kind: 'review', icon: 'check', title: 'Your work was accepted!', sub: '+25 XP · great job' });
  useEffect(() => {
    if (!arena || !arena.enabled || !uid) { prev.current = null; return; }
    const p = prev.current; prev.current = arena;
    const k = n => `arena_${n}_${uid}`;
    const get = n => { try { return localStorage.getItem(k(n)); } catch (e) { return null; } };
    const set = (n, v) => { try { localStorage.setItem(k(n), String(v)); } catch (e) { /* private mode */ } };
    const lv = L.levelOf(arena.xp_total).level;
    if (p) {
      const g = Number(arena.xp_total) - Number(p.xp_total); if (g > 0) setGain(g);
      const plv = L.levelOf(p.xp_total).level; if (lv > plv) levelMoment(plv, lv);
      const pAt = Math.max(0, ...(p.recent || []).map(x => Date.parse(x.at)));
      if ((arena.recent || []).some(x => x.rule === 'review_accepted' && x.xp > 0 && Date.parse(x.at) > pAt)) reviewMoment();
      const now = new Map((arena.missions || []).map(m => [m.key, m]));
      const done = (p.missions || []).filter(m => !m.done && (!now.has(m.key) || now.get(m.key).done));
      if (done.length) { setTicking(done.slice(0, 3)); setTimeout(() => setTicking([]), 1900); }
      if (done.some(m => m.key === 'daily' || m.key === 'checkin:pm')) pushMoment({ kind: 'day', icon: 'flame', title: 'All reports done today!', sub: arena.streak > 1 ? `${arena.streak}-day streak · keep it going` : 'Great start' });
    } else {
      const seen = get('seen'), seenLv = Number(get('level')) || 0;
      if (seen) {
        const items = (arena.recent || []).filter(x => x.xp > 0 && Date.parse(x.at) > Date.parse(seen));
        if (items.some(x => x.rule === 'review_accepted')) reviewMoment();
        if (items.length) pushCard({ kind: 'away', icon: 'bolt', title: `While you were away: +${items.reduce((s, x) => s + x.xp, 0)} XP`, text: items.slice(0, 3).map(x => `${x.label} +${x.xp}`).join(' · ') });
      }
      if (seenLv && lv > seenLv) levelMoment(seenLv, lv);
      const champKey = 'champ_' + L.addDaysYmd(arena.week_start, -7);
      if (arena.last_week_rank === 1 && !get(champKey)) { set(champKey, 1); pushMoment({ big: true, kind: 'champion', kicker: 'WEEK CHAMPION', icon: 'trophy', title: 'You won last week!', sub: `Week of ${L.fmtDay(L.addDaysYmd(arena.week_start, -7)).slice(4)} · #1 in the Brandstro league` }); }
    }
    const w = arena.week, rank = w && !w.provisional && w.public ? w.rank : null, was = Number(get('rank_' + arena.week_start)) || null;
    if (rank && was && rank < was) {
      setRankUp({ from: was, to: rank }); setTimeout(() => setRankUp(null), 9000);
      if (rank === 1) pushMoment({ big: true, kind: 'rank1', kicker: 'YOU ARE #1', icon: 'trophy', title: 'Top of the league!', sub: `#${was} → #1 this week` });
      else if (rank <= 3) pushMoment({ big: true, kind: 'top3', kicker: 'ON THE PODIUM', badge: `#${rank}`, title: `You are #${rank} this week!`, sub: `Up from #${was}` });
      else pushMoment({ kind: 'rank', icon: 'up', title: `You moved up: #${was} → #${rank}`, sub: 'Nice climb, keep going' });
    }
    if (rank) set('rank_' + arena.week_start, rank);
    const newest = (arena.recent || [])[0]; set('seen', newest ? newest.at : new Date().toISOString());
    set('level', lv);
  }, [arena, uid]);   // eslint-disable-line
  return { gain, clearGain: () => setGain(0), rankUp, ticking };
}

// ------------------------------------------------------------------ celebrations
// "Big celebrations" on this device (stored in the browser). Reduced-motion phones never get the moving parts.
function BigFxSwitch() {
  const [on, setOn] = useState(bigFxOn());
  return <label className="chk"><input type="checkbox" checked={on} onChange={e => { setOn(e.target.checked); setBigFx(e.target.checked); }} /> Big celebrations on this device (confetti, fireworks)</label>;
}

// The whole screen celebrates: spotlight, turning rays, fireworks, confetti rain, a light shake, a shining badge.
// m = { kind: 'level' | 'top3' | 'rank1' | 'champion' | 'team-big', kicker, badge, icon, title, sub }
export function BigMoment({ m, onDone }) {
  useEffect(() => {
    const huge = m.kind === 'champion' || m.kind === 'rank1';
    screenGlow(m.kind === 'level' ? 'rgba(233,207,122,.45)' : 'rgba(217,242,0,.4)');
    fireworks(huge ? 8 : 5, huge ? 2.6 : 2);
    const t1 = setTimeout(() => confettiRain(huge ? 220 : 150, 1.8), 450), t2 = setTimeout(() => shake(), 650);
    const t3 = setTimeout(onDone, m.ms || (huge ? 6000 : 5200));
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, []);   // eslint-disable-line
  return (
    <div className={'ar-moment ' + m.kind} role="status" aria-live="assertive" onClick={onDone}>
      <div className="ar-moment-rays" aria-hidden="true" />
      <div className="ar-moment-body">
        <div className="ar-moment-kicker">{m.kicker}</div>
        <div className="ar-moment-badge">{m.icon ? <Icon n={m.icon} size={64} /> : m.badge}<i className="ar-shine" aria-hidden="true" /></div>
        <h2 className="ar-moment-title">{m.title}</h2>
        {m.sub && <p>{m.sub}</p>}
        <small>Tap anywhere to continue</small>
      </div>
    </div>
  );
}

// Middle-size: confetti from both corners and a big banner for 2.8 seconds. Does not stop work (tap to close).
// m = { kind: 'day' | 'review' | 'rank' | 'team', icon, title, sub }
export function Banner({ m, onDone }) {
  useEffect(() => {
    if (m.kind === 'team') confettiRain(70, 1.2); else { confettiCannons(m.kind === 'day' ? 170 : 130); screenGlow('rgba(91,75,224,.28)'); }
    const t = setTimeout(onDone, m.ms || 2900); return () => clearTimeout(t);
  }, []);   // eslint-disable-line
  return (
    <button className={'ar-banner ' + m.kind} onClick={onDone} aria-live="polite">
      <span className="ar-banner-ic" aria-hidden="true"><Icon n={m.icon || 'star'} size={26} /></span>
      <span><b>{m.title}</b>{m.sub && <small>{m.sub}</small>}</span>
    </button>
  );
}

// Shows one celebration at a time from the queue.
export function MomentQueue({ moments, onDone }) {
  const m = moments[0];
  if (!m) return null;
  return m.big ? <BigMoment key={m.id} m={m} onDone={onDone} /> : <Banner key={m.id} m={m} onDone={onDone} />;
}

// Small cards that slide in at the top: team wins, my rank going up, what happened while I was away.
export function FxCards({ cards, onClose }) {
  return (
    <div className="ar-cards" aria-live="polite">
      {cards.map(c => <FxCard key={c.id} c={c} onClose={() => onClose(c.id)} />)}
    </div>
  );
}
function FxCard({ c, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, c.kind === 'away' ? 7000 : 5500); return () => clearTimeout(t); }, []);   // eslint-disable-line
  return (
    <button className={'ar-card ' + c.kind} onClick={onClose}>
      <span className="ar-card-ic" aria-hidden="true"><Icon n={c.icon || 'star'} size={18} /></span>
      <span className="ar-card-t"><b>{c.title}</b>{c.text && <small>{c.text}</small>}</span>
    </button>
  );
}
