// Brandstro Arena celebration engine: confetti, fireworks, sparks, flying coins, screen glow and shake.
// One full-screen canvas that only exists while something is moving. No libraries, no sound.
// Off when the person prefers reduced motion, or switched "Big celebrations" off on this device.
const PALETTE = ['#d9f200', '#5b4be0', '#8f7ff0', '#e9cf7a', '#c9a23a', '#ffffff', '#ff7aa8', '#38d39f'];
const GOLD = ['#fff3c4', '#e9cf7a', '#c9a23a', '#ffffff'];
let canvas = null, ctx = null, parts = [], raf = 0, last = 0, W = 0, H = 0;

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const bigFxOn = () => { try { return localStorage.getItem('arena_bigfx') !== 'off'; } catch (e) { return true; } };
export const setBigFx = on => { try { localStorage.setItem('arena_bigfx', on ? 'on' : 'off'); } catch (e) { /* private mode */ } };
export const fxEnabled = () => !reduced() && bigFxOn();
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];

function ensure() {
  if (canvas) return;
  canvas = document.createElement('canvas');
  canvas.className = 'ar-fxcanvas'; canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas); ctx = canvas.getContext('2d'); size();
  window.addEventListener('resize', size);
}
function size() {
  if (!canvas) return;
  const d = Math.min(window.devicePixelRatio || 1, 2); W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * d; canvas.height = H * d; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  ctx.setTransform(d, 0, 0, d, 0, 0);
}
function stop() {
  window.removeEventListener('resize', size);
  if (canvas) canvas.remove();
  canvas = null; ctx = null; parts = []; raf = 0; last = 0;
}
function loop(t) {
  if (!ctx) return;
  const dt = Math.min(0.034, last ? (t - last) / 1000 : 0.016); last = t;
  ctx.clearRect(0, 0, W, H);
  const next = [];
  for (const p of parts) if (p.step(dt)) { p.draw(ctx); next.push(p); }
  parts = next.concat(spawnQueue.splice(0));
  if (parts.length) raf = requestAnimationFrame(loop); else stop();
}
const spawnQueue = [];
function add(list) { if (!fxEnabled()) return; ensure(); parts.push(...list); if (!raf) raf = requestAnimationFrame(loop); }

// ---------------------------------------------------------------- particles
function confettiPiece(x, y, vx, vy, colors = PALETTE) {
  const shape = pick(['rect', 'rect', 'ribbon', 'circle']);
  let rot = rnd(0, Math.PI * 2), spin = rnd(-12, 12), age = 0; const life = rnd(2.6, 4.2), w = rnd(6, 11), h = rnd(8, 15), c = pick(colors), wob = rnd(0, 10);
  return {
    step(dt) {
      age += dt; vy += 820 * dt; vx *= Math.pow(0.35, dt); vy *= Math.pow(0.55, dt);
      x += (vx + Math.sin(age * 6 + wob) * 40) * dt; y += vy * dt; rot += spin * dt;
      return age < life && y < H + 40;
    },
    draw(g) {
      const fade = Math.min(1, (life - age) * 2);
      g.save(); g.globalAlpha = fade; g.translate(x, y); g.rotate(rot); g.fillStyle = c;
      const sx = Math.cos(age * 9 + wob);
      if (shape === 'circle') { g.beginPath(); g.arc(0, 0, w / 2, 0, Math.PI * 2); g.fill(); }
      else if (shape === 'ribbon') { g.scale(1, sx); g.fillRect(-w / 4, -h, w / 2, h * 2); }
      else { g.scale(sx, 1); g.fillRect(-w / 2, -h / 2, w, h); }
      g.restore();
    }
  };
}
function spark(x, y, angle, speed, colors = GOLD, life = rnd(0.5, 0.9), gravity = 260) {
  let vx = Math.cos(angle) * speed, vy = Math.sin(angle) * speed, age = 0, px = x, py = y; const c = pick(colors), w = rnd(1.5, 3);
  return {
    step(dt) { age += dt; px = x; py = y; vx *= Math.pow(0.2, dt); vy = vy * Math.pow(0.2, dt) + gravity * dt; x += vx * dt; y += vy * dt; return age < life; },
    draw(g) {
      const a = 1 - age / life; g.save(); g.globalAlpha = a; g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round';
      g.shadowColor = c; g.shadowBlur = 10; g.beginPath(); g.moveTo(px, py); g.lineTo(x + (x - px) * 2, y + (y - py) * 2); g.stroke(); g.restore();
    }
  };
}
function rocket(x, apexY, colors, onBurst) {
  let y = H + 10, vy = -Math.sqrt(2 * 900 * (H + 10 - apexY)), age = 0, done = false; const trail = [];
  return {
    step(dt) {
      age += dt; vy += 900 * dt; y += vy * dt; trail.push([x + rnd(-1, 1), y]); if (trail.length > 10) trail.shift();
      if (vy >= 0 && !done) { done = true; onBurst(x, y, colors); return false; }
      return true;
    },
    draw(g) {
      g.save(); for (let i = 0; i < trail.length; i++) { g.globalAlpha = i / trail.length; g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(trail[i][0], trail[i][1], 2.2, 0, Math.PI * 2); g.fill(); } g.restore();
    }
  };
}

// ---------------------------------------------------------------- effects the app uses
// confetti shot from both bottom corners
export function confettiCannons(n = 150) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const left = i % 2 === 0, a = (left ? -62 : -118) * Math.PI / 180 + rnd(-0.28, 0.28), s = rnd(900, 1500);
    list.push(confettiPiece(left ? -10 : (window.innerWidth + 10), window.innerHeight * 0.92, Math.cos(a) * s, Math.sin(a) * s));
  }
  add(list);
}
// confetti falling from the top across the whole screen, spread over time
export function confettiRain(n = 120, seconds = 1.6, colors = PALETTE) {
  if (!fxEnabled()) return;
  const per = Math.ceil(n / 8);
  for (let k = 0; k < 8; k++) setTimeout(() => {
    const list = []; for (let i = 0; i < per; i++) list.push(confettiPiece(rnd(0, window.innerWidth), rnd(-60, -10), rnd(-120, 120), rnd(60, 260), colors));
    add(list);
  }, k * seconds * 125);
}
// a star-burst of sparks at a point (e.g. where "+20 XP" appears)
export function sparkBurst(x, y, n = 34, colors = GOLD) {
  const list = []; for (let i = 0; i < n; i++) list.push(spark(x, y, (i / n) * Math.PI * 2 + rnd(-0.1, 0.1), rnd(380, 720), colors, rnd(0.45, 0.8), 120));
  add(list);
}
// fireworks: rockets rise and burst into coloured rings
export function fireworks(count = 5, seconds = 2) {
  if (!fxEnabled()) return;
  const sets = [['#d9f200', '#ffffff'], ['#e9cf7a', '#c9a23a', '#fff3c4'], ['#8f7ff0', '#5b4be0', '#ffffff'], ['#ff7aa8', '#ffffff'], ['#38d39f', '#d9f200']];
  for (let i = 0; i < count; i++) setTimeout(() => {
    const x = rnd(0.15, 0.85) * window.innerWidth, apex = rnd(0.14, 0.42) * window.innerHeight;
    add([rocket(x, apex, pick(sets), (bx, by, cols) => {
      const list = [], n = 70;
      for (let j = 0; j < n; j++) list.push(spark(bx, by, (j / n) * Math.PI * 2, rnd(300, 560), cols, rnd(0.9, 1.5), 300));
      for (let j = 0; j < 18; j++) list.push(spark(bx, by, rnd(0, Math.PI * 2), rnd(60, 200), ['#ffffff'], rnd(0.6, 1.1), 200));
      spawnQueue.push(...list);
    })]);
  }, i * (seconds * 1000 / count) + rnd(0, 150));
}
// gold coins fly from one point into an element (the points counter), which then "bumps"
export function coinsTo(fromX, fromY, target, n = 8) {
  if (!fxEnabled() || !target) return;
  const r = target.getBoundingClientRect(); const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div'); c.className = 'ar-coin'; c.setAttribute('aria-hidden', 'true'); document.body.appendChild(c);
    const mx = (fromX + tx) / 2 + rnd(-160, 160), my = Math.min(fromY, ty) - rnd(60, 180);
    const anim = c.animate([
      { transform: `translate(${fromX}px, ${fromY}px) scale(.4)`, opacity: 0 },
      { transform: `translate(${fromX + rnd(-40, 40)}px, ${fromY - rnd(20, 60)}px) scale(1)`, opacity: 1, offset: 0.15 },
      { transform: `translate(${mx}px, ${my}px) scale(1.1) rotate(180deg)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${tx}px, ${ty}px) scale(.5) rotate(360deg)`, opacity: 0.9 }
    ], { duration: 950 + i * 70, easing: 'cubic-bezier(.4,0,.2,1)', delay: i * 45, fill: 'forwards' });
    anim.onfinish = () => { c.remove(); if (i === n - 1) { target.classList.remove('ar-bump'); void target.offsetWidth; target.classList.add('ar-bump'); } };
  }
}
// soft full-screen glow
export function screenGlow(color = 'rgba(217,242,0,.35)') {
  if (!fxEnabled()) return;
  const g = document.createElement('div'); g.className = 'ar-glow'; g.style.setProperty('--glow', color); g.setAttribute('aria-hidden', 'true');
  document.body.appendChild(g); setTimeout(() => g.remove(), 1400);
}
// a short, light shake of the page (only for the biggest moments)
export function shake() {
  if (!fxEnabled()) return;
  const el = document.getElementById('root'); if (!el || !el.animate) return;
  el.animate([{ transform: 'none' }, { transform: 'translate(-4px, 2px)' }, { transform: 'translate(4px, -2px)' }, { transform: 'translate(-3px, 1px)' }, { transform: 'translate(2px, 0)' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
}
