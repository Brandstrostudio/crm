// Local review page for the Arena celebrations. Not part of the app build (only index.html is built), no database calls.
// Open with the dev server: npm run dev -> /arena-preview.html
import React, { useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import './base.css';
import './extra.css';
import './skin.css';
import './arena.css';
import { Icon } from './ui.jsx';
import { XpBurst, MissionList, MomentQueue, FxCards, Podium, Bar } from './arena.jsx';
import { confettiRain, bigFxOn, setBigFx } from './fx-engine.js';

const MISSIONS = [
  { key: 'a', title: 'Send Rifuto Elevators for review when it is ready', sub: 'Revisions', xp: 30 },
  { key: 'daily', title: "Post today's work reports", sub: '1 of 2 done', xp: 20, urgent: true },
  { key: 'c', title: 'Send Nila Jewels for review when it is ready', sub: 'Concepts', xp: 30 }];
const BOARD = [{ displayName: 'Giyafrin', rank: 1, leaguePoints: 1000 }, { displayName: 'Ajay', rank: 2, leaguePoints: 960 }, { displayName: 'Velu', rank: 3, leaguePoints: 889 }];
const wait = ms => new Promise(r => setTimeout(r, ms));

function Sec({ id, n, tier, title, who, children, onPlay }) {
  return (
    <section className="pv-sec" id={'s-' + id}>
      <div className="pv-head"><span className={'pv-n ' + tier}>{n}</span><div><h3>{title} <span className={'pv-tier ' + tier}>{tier}</span></h3><small>{who}</small></div><button className="btn upd small" onClick={onPlay}>Play</button></div>
      {children}
    </section>);
}

function Preview() {
  const [burst, setBurst] = useState(0), [bk, setBk] = useState(0);
  const [ticking, setTicking] = useState([]), [missions, setMissions] = useState(MISSIONS);
  const [moments, setMoments] = useState([]), [cards, setCards] = useState([]);
  const [rank, setRank] = useState(null), [rk, setRk] = useState(0), [pk, setPk] = useState(0), [bar, setBar] = useState(0.35);
  const [now, setNow] = useState(''), [big, setBig] = useState(bigFxOn());
  const busy = useRef(false);
  const moment = m => setMoments(ms => [...ms, { ...m, id: Date.now() + Math.random() }]);
  const card = c => setCards(cs => [...cs.slice(-2), { ...c, id: Date.now() + Math.random() }]);

  const play = {
    xp: () => { setBurst(30); setBk(k => k + 1); setBar(b => Math.min(0.95, b + 0.12)); },
    tick: () => { const m = missions[0] || MISSIONS[0]; if (!missions.length) setMissions(MISSIONS); setTicking([m]); setTimeout(() => { setTicking([]); setMissions(ms => ms.filter(x => x.key !== m.key)); }, 1900); },
    day: () => moment({ kind: 'day', icon: 'flame', title: 'All reports done today!', sub: '10-day streak · keep it going' }),
    review: () => moment({ kind: 'review', icon: 'check', title: 'Your work was accepted!', sub: '+25 XP · great job' }),
    rank: () => { setRank({ from: 6, to: 5 }); setRk(k => k + 1); moment({ kind: 'rank', icon: 'up', title: 'You moved up: #6 → #5', sub: 'Nice climb, keep going' }); setTimeout(() => setRank(null), 8000); },
    podium: () => { setPk(k => k + 1); },
    top3: () => moment({ big: true, kind: 'top3', kicker: 'ON THE PODIUM', badge: '#3', title: 'You are #3 this week!', sub: 'Up from #5' }),
    level: () => moment({ big: true, kind: 'level', kicker: 'LEVEL UP', badge: 5, title: 'You are now Explorer!', sub: 'Rookie → Explorer · Level 5' }),
    rank1: () => moment({ big: true, kind: 'rank1', kicker: 'YOU ARE #1', icon: 'trophy', title: 'Top of the league!', sub: '#3 → #1 this week' }),
    champion: () => moment({ big: true, kind: 'champion', kicker: 'WEEK CHAMPION', icon: 'trophy', title: 'You won last week!', sub: 'Week of 30 Nov · #1 in the Brandstro league' }),
    team: async () => { for (const t of ["Velu's work was accepted in review", 'Akhil delivered final files to a client', 'Smith reached Level 5 · Explorer']) { card({ kind: 'team', icon: /Level/.test(t) ? 'bolt' : 'star', title: t }); confettiRain(60, 1.2); await wait(1100); } },
    teamBig: () => moment({ big: true, kind: 'team-big', kicker: 'WEEK CHAMPION', icon: 'trophy', title: 'Giyafrin won the week of 30 Nov', sub: 'Give them a shout-out!', ms: 4500 })
  };
  const order = [['xp', 3200], ['tick', 2400], ['day', 3600], ['review', 3600], ['rank', 3600], ['podium', 2800], ['team', 4200], ['top3', 6200], ['level', 6200], ['teamBig', 5400], ['rank1', 7000], ['champion', 7000]];
  const all = async () => {
    if (busy.current) return; busy.current = true;
    for (const [k, ms] of order) { setNow(k); document.getElementById('s-' + k)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); await wait(600); await play[k](); await wait(ms); }
    setNow(''); busy.current = false;
  };
  const S = (id, n, tier, title, who, children) => <Sec id={id} n={n} tier={tier} title={title} who={who} onPlay={() => play[id]()}>{children}</Sec>;

  return (
    <div className="dash ar pv">
      <section className="ar-hero">
        <div className="ar-hero-l"><div className="ar-kicker">BRANDSTRO ARENA · CELEBRATION REVIEW</div><h2>Small, medium and BIG wins</h2><small>Local review page only. Sample names, no database, nothing is saved.</small></div>
        <div className="pv-all">
          <button className="ar-open" onClick={all}>{now ? `Playing ${order.findIndex(o => o[0] === now) + 1} of ${order.length}…` : '▶ Play all (about 60 s)'}</button>
          <label className="chk" style={{ color: '#d8d4fb' }}><input type="checkbox" checked={big} onChange={e => { setBig(e.target.checked); setBigFx(e.target.checked); }} /> Big celebrations on this device</label>
        </div>
      </section>

      <div className="ar-strip" style={{ margin: '14px 0 0' }}><div className="ar-strip-top">
        <div className="ar-tag">ARENA</div>
        <div className="ar-stat main"><b>889</b><span>league pts</span></div>
        <div className="ar-stat"><b>#5{rank && <span key={rk} className="ar-rankup"><Icon n="up" size={12} />#{rank.from}→#{rank.to}</span>}</b><span>this week</span></div>
        <div className="ar-stat lvl"><b>Lv 4</b><span>Rookie</span><Bar value={bar} /></div>
        <div className="ar-stat"><b><Icon n="flame" size={16} /> 10</b><span>day streak</span></div>
      </div></div>

      {S('xp', '1', 'small', '+XP with sparks and flying coins', 'Every save that earns points · only that person',
        <p className="fine">Sparks burst where "+30 XP" appears, gold coins fly into the level counter above, it bumps and the bar moves.</p>)}
      {S('tick', '2', 'small', 'Mission tick', 'A mission is finished · only that person',
        <div className="box"><MissionList missions={missions} ticking={ticking} setTab={() => {}} /></div>)}
      {S('day', '3', 'medium', 'All reports done today', 'Last daily report of the day · only that person',
        <p className="fine">Confetti cannons from both bottom corners + a big banner with the streak.</p>)}
      {S('review', '4', 'medium', 'Your work was accepted', 'Lead / Creative Head accepts your work · that designer (shown on the next screen if they were away)', null)}
      {S('rank', '5', 'medium', 'Rank went up', 'Moved up, but not into the top 3 · only that person', null)}
      {S('podium', '6', 'small', 'Podium rise', 'Leaderboard opens · everyone',
        <div className="ar-board"><Podium key={pk} rows={BOARD} isMe={r => r.displayName === 'Velu'} /></div>)}
      {S('team', '7', 'team', "Someone else's win", 'Work accepted, files delivered, brief confirmed, new title · EVERYONE in the CRM',
        <p className="fine">A card slides in and light confetti falls. Only the board name and the win, never points, clients or money.</p>)}
      {S('top3', '8', 'BIG', 'Into the top 3', 'Your rank enters the podium · only that person',
        <p className="fine">Whole screen: spotlight, turning rays, fireworks, confetti rain, a light shake, a shining badge. Tap to close, or it closes by itself.</p>)}
      {S('level', '9', 'BIG', 'Level up', 'New level, also on the next login if it happened while away · only that person', null)}
      {S('teamBig', '10', 'BIG', 'Team: new #1 / week champion', 'Someone becomes #1 or wins the week · EVERYONE in the CRM', null)}
      {S('rank1', '11', 'BIG', 'You are #1', 'You reach #1 this week · only that person', null)}
      {S('champion', '12', 'BIG', 'Week champion', 'Monday morning, for last week\'s winner · only that person', null)}

      <p className="fine">Each person can switch big celebrations off on their own device (Arena tab → My leaderboard settings). Phones set to "reduce motion" get calm versions. No sounds.</p>
      {burst > 0 && <XpBurst key={bk} amount={burst} onDone={() => setBurst(0)} />}
      <MomentQueue moments={moments} onDone={() => setMoments(ms => ms.slice(1))} />
      {cards.length > 0 && <FxCards cards={cards} onClose={id => setCards(cs => cs.filter(c => c.id !== id))} />}
    </div>
  );
}

const css = document.createElement('style');
css.textContent = `.pv{max-width:900px;margin:0 auto;padding-top:16px}.pv-all{display:flex;flex-direction:column;align-items:flex-end;gap:6px}.pv-sec{margin-top:18px;scroll-margin:90px}
.pv-head{display:flex;align-items:center;gap:12px;margin:0 2px 10px}.pv-head h3{margin:0;font-size:16px}.pv-head small{color:var(--mut);font-size:12.5px}.pv-head>div{flex:1;min-width:0}
.pv-head .btn{width:auto;height:40px;padding:0 18px}.pv-n{flex:none;width:30px;height:30px;border-radius:50%;background:var(--navy);color:var(--volt);font-weight:800;display:flex;align-items:center;justify-content:center;font-size:13px}
.pv-tier{font-size:10.5px;font-weight:900;letter-spacing:1px;text-transform:uppercase;border-radius:999px;padding:2px 8px;vertical-align:middle;margin-left:6px;background:#ece9fb;color:var(--navy)}
.pv-tier.medium{background:#e6e3fb;color:var(--violet2)}.pv-tier.BIG{background:linear-gradient(150deg,var(--gold2),var(--gold));color:var(--gold-ink)}.pv-tier.team{background:var(--volt);color:var(--navy)}`;
document.head.appendChild(css);
createRoot(document.getElementById('root')).render(<Preview />);
