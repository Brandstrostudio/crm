// Local review page for the Arena animations. Not part of the app build (only index.html is built), no database calls.
// Open with the dev server: npm run dev -> /arena-preview.html
import React, { useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import './base.css';
import './extra.css';
import './skin.css';
import './arena.css';
import { Icon } from './ui.jsx';
import { XpBurst, MissionList, LevelUp, FxCards, Podium, Bar } from './arena.jsx';

const MISSIONS = [
  { key: 'a', title: 'Send Rifuto Elevators for review when it is ready', sub: 'Revisions', xp: 30, urgent: false },
  { key: 'b', title: "Post today's work reports", sub: '1 of 2 done', xp: 20, urgent: true },
  { key: 'c', title: 'Send Nila Jewels for review when it is ready', sub: 'Concepts', xp: 30, urgent: false }];
const BOARD = [{ displayName: 'Giyafrin', rank: 1, leaguePoints: 1000 }, { displayName: 'Ajay', rank: 2, leaguePoints: 960 }, { displayName: 'Velu', rank: 3, leaguePoints: 889 }];
const TEAM = ["Velu's work was accepted in review", 'Akhil delivered final files to a client', 'Giyafrin is #1 this week', 'Smith reached Level 5 · Explorer', 'Ajay won the week of 30 Nov'];
const wait = ms => new Promise(r => setTimeout(r, ms));

// defined outside Preview so the content is not rebuilt (and animations not replayed) on every click
function Sec({ id, n, title, who, children, onPlay }) {
  return (
    <section className="pv-sec" id={'s-' + id}>
      <div className="pv-head"><span className="pv-n">{n}</span><div><h3>{title}</h3><small>{who}</small></div><button className="btn upd small" onClick={onPlay}>Play</button></div>
      {children}
    </section>);
}

function Preview() {
  const [burst, setBurst] = useState(0), [bk, setBk] = useState(0);
  const [ticking, setTicking] = useState([]), [missions, setMissions] = useState(MISSIONS);
  const [lvl, setLvl] = useState(null);
  const [rank, setRank] = useState(null), [rk, setRk] = useState(0);
  const [cards, setCards] = useState([]);
  const [pk, setPk] = useState(0);
  const [bar, setBar] = useState(0.35);
  const [skel, setSkel] = useState(false);
  const [now, setNow] = useState('');
  const busy = useRef(false);
  const push = c => setCards(cs => [...cs.slice(-2), { ...c, id: Date.now() + Math.random() }]);

  const play = {
    xp: () => { setBurst(30); setBk(k => k + 1); },
    tick: () => { const m = missions[0]; if (!m) { setMissions(MISSIONS); return; } setTicking([m]); setTimeout(() => { setTicking([]); setMissions(ms => ms.slice(1)); }, 1900); },
    level: () => setLvl({ from: 4, to: 5 }),
    rank: () => { setRank({ from: 5, to: 4 }); setRk(k => k + 1); push({ kind: 'rank', icon: 'up', title: 'You moved up: #5 → #4', text: 'Nice climb, keep going' }); setTimeout(() => setRank(null), 9000); },
    away: () => push({ kind: 'away', icon: 'bolt', title: 'While you were away: +45 XP', text: 'Your work was accepted in review +25 · All due daily reports posted +20' }),
    team: async () => { for (const t of TEAM.slice(0, 3)) { push({ kind: 'team', icon: /#1|won/.test(t) ? 'crown' : /Level/.test(t) ? 'bolt' : 'star', title: t }); await wait(900); } },
    podium: () => setPk(k => k + 1),
    bar: () => setBar(b => (b > 0.6 ? 0.35 : 0.85)),
    skel: () => { setSkel(true); setTimeout(() => setSkel(false), 2200); }
  };
  const all = async () => {
    if (busy.current) return; busy.current = true;
    const steps = [['xp', '+XP pop-up', 3000], ['tick', 'Mission tick', 2600], ['bar', 'Progress bar slide', 1500], ['podium', 'Podium rise', 2600], ['rank', 'Rank-up badge', 3500],
      ['away', 'While you were away', 3500], ['team', 'Team celebrations', 4000], ['skel', 'Loading shimmer', 2600], ['level', 'Level up', 5200]];
    for (const [k, label, ms] of steps) { setNow(label); document.getElementById('s-' + k)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); await wait(500); await play[k](); await wait(ms); }
    setNow(''); busy.current = false;
  };


  return (
    <div className="dash ar pv">
      <section className="ar-hero">
        <div className="ar-hero-l"><div className="ar-kicker">BRANDSTRO ARENA · ANIMATION REVIEW</div><h2>Every animation, one by one</h2><small>Local review page only. Sample names, no database, nothing is saved.</small></div>
        <div className="pv-all"><button className="ar-open" onClick={all}>{now ? `Playing: ${now}` : '▶ Play all'}</button></div>
      </section>

      <Sec onPlay={() => play.xp()} id="xp" n="1" title="+XP pop-up" who="When a save earns points · only that person">
        <p className="fine">Shows at the bottom of the screen, counts up, disappears after about 3 seconds.</p>
      </Sec>

      <Sec onPlay={() => play.tick()} id="tick" n="2" title="Mission tick" who="When a mission is finished · only that person">
        <div className="box"><MissionList missions={missions} ticking={ticking} setTab={() => {}} /></div>
        <p className="fine">Green tick draws itself, the line is crossed out, then it slides away. Press Play again for the next one.</p>
      </Sec>

      <Sec onPlay={() => play.bar()} id="bar" n="3" title="Progress bar slide" who="Level and score bars when XP changes · only that person">
        <div className="box"><div className="ar-lvhead"><div className="ar-lvbadge">4</div><div><b>Rookie</b><small>Level progress</small><Bar value={bar} gold /></div></div></div>
      </Sec>

      <Sec onPlay={() => play.podium()} id="podium" n="4" title="Podium rise" who="When the leaderboard opens · everyone">
        <div className="ar-board"><Podium key={pk} rows={BOARD} isMe={r => r.displayName === 'Velu'} /></div>
      </Sec>

      <Sec onPlay={() => play.rank()} id="rank" n="5" title="Rank-up badge" who="When your rank goes up · only that person">
        <div className="ar-strip" style={{ margin: 0 }}><div className="ar-strip-top">
          <div className="ar-tag">ARENA</div>
          <div className="ar-stat main"><b>889</b><span>league pts</span></div>
          <div className="ar-stat"><b>#4{rank && <span key={rk} className="ar-rankup"><Icon n="up" size={12} />#{rank.from}→#{rank.to}</span>}</b><span>this week</span></div>
        </div></div>
        <p className="fine">The badge pulses a few times and a card slides in at the top right (bottom on phones).</p>
      </Sec>

      <Sec onPlay={() => play.away()} id="away" n="6" title="While you were away" who="First visit after points came in while you were not using the app · only that person" />

      <Sec onPlay={() => play.team()} id="team" n="7" title="Team celebrations" who="Someone's work accepted, files delivered, brief confirmed, new title, top 3 / #1, week winner · EVERYONE in the CRM">
        <div className="box">{TEAM.map(t => <div className="fine" key={t} style={{ margin: '4px 0' }}>• {t}</div>)}</div>
        <p className="fine">Only the board name and the win. Never points, clients or money. Each person can switch off their own; the owner can switch off all.</p>
      </Sec>

      <Sec onPlay={() => play.skel()} id="skel" n="8" title="Loading shimmer" who="While the leaderboard or controls load · everyone">
        {skel ? <div className="ar-skel" /> : <div className="box fine">Press Play to see the loading shimmer.</div>}
      </Sec>

      <Sec onPlay={() => play.level()} id="level" n="9" title="Level up" who="New level, also on the next login if it happened while away · only that person">
        <p className="fine">Gold badge spins in with soft rays. Tap anywhere or wait 4 seconds.</p>
      </Sec>

      <p className="fine">If a phone has "reduce motion" switched on, these play without movement. No sounds anywhere.</p>
      {burst > 0 && <XpBurst key={bk} amount={burst} onDone={() => setBurst(0)} />}
      {lvl && <LevelUp from={lvl.from} to={lvl.to} onDone={() => setLvl(null)} />}
      {cards.length > 0 && <FxCards cards={cards} onClose={id => setCards(cs => cs.filter(c => c.id !== id))} />}
    </div>
  );
}

const css = document.createElement('style');
css.textContent = `.pv{max-width:900px;margin:0 auto;padding-top:16px}.pv-all{display:flex;justify-content:flex-end}.pv-sec{margin-top:18px;scroll-margin:90px}
.pv-head{display:flex;align-items:center;gap:12px;margin:0 2px 10px}.pv-head h3{margin:0;font-size:16px}.pv-head small{color:var(--mut);font-size:12.5px}.pv-head>div{flex:1;min-width:0}
.pv-head .btn{width:auto;height:40px;padding:0 18px}.pv-n{flex:none;width:30px;height:30px;border-radius:50%;background:var(--navy);color:var(--volt);font-weight:800;display:flex;align-items:center;justify-content:center;font-size:13px}`;
document.head.appendChild(css);
createRoot(document.getElementById('root')).render(<Preview />);
