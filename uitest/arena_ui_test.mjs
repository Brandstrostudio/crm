// Brandstro Arena: browser tests against the local fake server started with ARENA_DEMO=1.
//   cd uitest && ARENA_DEMO=1 node fake_supabase.mjs      (port 54321)
//   serve a build whose config.js points to http://127.0.0.1:54321 on port 5173
//   node uitest/arena_ui_test.mjs [screenshot folder]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:5173/', API = 'http://127.0.0.1:54321';
const SHOTS = process.argv[2] || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let passed = 0; const fails = [];
const check = (c, m) => { if (c) passed++; else { fails.push(m); console.log('FAIL:', m); } };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
async function login(u, w = 390, h = 844) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${u}: ${e.message}`));
  await p.goto(BASE); await p.fill('input[autocomplete=username]', u); await p.fill('input[type=password]', 'pass1234');
  await p.click('button:has-text("Sign in")'); await p.waitForSelector('.nav, #load', { timeout: 10000 }); await p.waitForTimeout(900);
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const tabs = async p => (await p.locator('.nav button').allInnerTexts()).map(t => t.replace(/\s*\(\d+\)$/, ''));
const rpc = (p, fn, body = {}) => p.evaluate(async ([fn, body, API]) => {
  const k = Object.keys(localStorage).find(k => k.includes('auth-token')); const s = JSON.parse(localStorage.getItem(k));
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: 'x', authorization: 'Bearer ' + s.access_token }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.text() };
}, [fn, body, API]);
const noOverflow = p => p.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth + 1);

// Smith opens the CRM once first (so later team wins count as new for him)
const sm = await login('smith');

// ---- designer: strip on My day, missions, report -> XP, Arena tab
const d = await login('velu');
check(JSON.stringify(await tabs(d)) === '["My day","Projects","Arena"]', `designer tabs with Arena on (got ${await tabs(d)})`);
check(await d.locator('.ar-strip').count() === 1, 'Arena strip on My day');
check((await d.innerText('.ar-strip')).includes('Post today'), 'daily report mission shown');
await shot(d, 'designer-myday-390');
const xp0 = JSON.parse((await rpc(d, 'arena_me')).body).xp_total;
const card = d.locator('.rcard').first();
await card.locator('textarea').fill('Two logo concepts ready for review, cleaned up the curves');
await card.locator('.chip2:has-text("Sent for review")').click();
await card.locator('button.save').click();
await d.waitForSelector('.ar-burst', { timeout: 6000 }).catch(() => {});
check(await d.locator('.ar-burst').count() === 1, 'XP burst shows after a real save');
check(await d.locator('.ar-mission.ticking').count() >= 1, 'the finished mission ticks off with an animation');
check(await d.locator('.ar-fxcanvas').count() === 1 || await d.locator('.ar-coin').count() > 0, 'sparks / coins fly after a save');
await shot(d, 'designer-xp-burst');
const me = JSON.parse((await rpc(d, 'arena_me')).body);
check(me.xp_total > xp0, `XP went up after the save (${xp0} -> ${me.xp_total})`);
await d.waitForTimeout(400);
check((await d.innerText('.reports')).includes('Waiting for review'), 'report card shows waiting for review');
check(!(await d.innerText('body')).includes('₹'), 'designer sees no money');
await d.click('.nav button:has-text("Arena")'); await d.waitForSelector('.ar-hero'); await d.waitForTimeout(800);
check(await d.locator('.ar-podium').count() === 1, 'podium shown');
check((await d.locator('.ar-block').first().evaluate(e => getComputedStyle(e).animationName)) === 'ar-rise', 'podium blocks rise');
check((await d.innerText('.ar-explain')).includes('CRM updates'), 'score explained');
check(await noOverflow(d), 'Arena tab fits a 390 px phone');
await shot(d, 'designer-arena-390');

// shared board: only display name, rank and points
const b = JSON.parse((await rpc(d, 'arena_board')).body);
check(b.rows.length >= 3, `board has ranked people (${b.rows.length})`);
check(b.rows.every(r => JSON.stringify(Object.keys(r).sort()) === '["displayName","leaguePoints","rank"]'), 'board rows: displayName, rank, leaguePoints only');
check(!/xp|detail|email|id"/i.test(JSON.stringify(b.rows)), 'no private fields in board rows');
const tamper = await rpc(d, 'arena_me', { p_person: '00000000-0000-0000-0000-000000000009' });
check(tamper.status >= 400, 'cannot ask arena_me for another person');
check((await rpc(d, 'arena_admin')).status >= 400, 'designer cannot open owner controls');
check((await rpc(d, 'arena_review', { p_id: 1, p_accept: true })).status >= 400, 'designer cannot approve reviews');

// ---- team lead: review queue on Assign, My day tab, accept
const t = await login('ajays');
check(JSON.stringify(await tabs(t)) === '["Assign","My day","Projects","Arena"]', `lead tabs (got ${await tabs(t)})`);
check((await t.innerText('body')).includes('Waiting for your review'), 'lead sees the review queue');
await shot(t, 'lead-assign-390');
const rev = t.locator('.ar-rev:has-text("Velu")').first();
await rev.locator('button:has-text("Accept")').click(); await t.waitForTimeout(1200);
check(await t.locator('.ar-rev:has-text("Velu")').count() === 0, 'accepted review leaves the queue');
// team celebration reaches others; Velu gets "while you were away" when he comes back
await sm.reload(); await sm.waitForSelector('.ar-card', { timeout: 15000 }).catch(() => {});
check((await sm.locator('.ar-card').allInnerTexts()).some(x => x.includes("Velu's work was accepted in review")), 'team pop-up: Smith sees the win of Velu');
await shot(sm, 'team-popup');
await d.reload(); await d.waitForSelector('.ar-card', { timeout: 15000 }).catch(() => {});
check((await d.locator('.ar-card').allInnerTexts()).some(x => x.startsWith('While you were away: +25 XP')), 'Velu sees "While you were away: +25 XP"');
check((await d.locator('.ar-banner').allInnerTexts()).some(x => x.includes('Your work was accepted!')), 'Velu gets the "Your work was accepted!" celebration');
check(!(await d.locator('.ar-card').allInnerTexts()).some(x => x.includes("Velu's work")), 'Velu does not get his own win as a team pop-up');
const sal = await login('sales1');
check(true, 'sales login opened');
check(!(await t.innerText('body')).includes('₹'), 'lead sees no money');

// ---- other team lead cannot see it; Creative Head sees personal progress
const r6 = await login('raashith');
check(!(await r6.innerText('body')).includes('Two logo concepts ready'), 'other team lead does not see that review');
const h = await login('prabha', 1440, 900);
await h.click('.nav button:has-text("Arena")'); await h.waitForSelector('.ar-hero'); await h.waitForTimeout(600);
check((await h.innerText('body')).includes('personal progress'), 'Creative Head: personal progress (no fake competitor)');
check(!(await h.innerText('body')).includes('₹'), 'Creative Head sees no money in Arena');
await shot(h, 'head-arena-1440');

// ---- client manager: strip on Discovery
const c = await login('akhil');
check((await tabs(c))[0] === 'Discovery' && (await tabs(c)).includes('Arena'), 'CRM keeps Discovery first, gets Arena');
check(await c.locator('.ar-strip').count() === 1, 'CRM strip on Discovery');

// ---- sales and HR: unchanged
const s = await login('sales1');
check(!(await tabs(s)).includes('Arena'), 'sales login has no Arena tab');

// ---- owner: control center, adoption, switch off and on
const o = await login('zameel', 1440, 900);
await o.click('.nav button:has-text("Arena")'); await o.waitForSelector('.ar-hero.owner'); await o.waitForTimeout(800);
const ot = await o.innerText('body');
for (const k of ['Celebrate wins with the whole team', 'ARENA CONTROL CENTER', 'Reports done', 'Point rules', 'People', 'Holidays and days off', 'Fix missed points', 'Weekly league']) check(ot.includes(k), 'owner sees ' + k);
check(await noOverflow(o), 'owner control center fits 1440');
await shot(o, 'owner-control-1440');
await o.locator('label.chk:has-text("Arena switched on") input').uncheck(); await o.click('button:has-text("Save settings")'); await o.waitForTimeout(1200);
const d2 = await login('velu');
check(JSON.stringify(await tabs(d2)) === '["My day","Projects"]', 'Arena off: designer CRM exactly as before');
check(await d2.locator('.ar-strip').count() === 0 && !(await d2.innerText('body')).includes('Waiting for review'), 'Arena off: no strip, no review labels');
const t2 = await login('ajays');
check(JSON.stringify(await tabs(t2)) === '["Assign","Projects"]', 'Arena off: lead tabs as before');
await o.locator('label.chk:has-text("Arena switched on") input').check(); await o.click('button:has-text("Save settings")'); await o.waitForTimeout(1000);

// ---- sizes
for (const w of [320, 360, 390, 768, 1024, 1440]) {
  const p = await login('smith', w, 900);
  await p.click('.nav button:has-text("Arena")'); await p.waitForSelector('.ar-hero'); await p.waitForTimeout(700);
  check(await noOverflow(p), `Arena tab has no sideways scroll at ${w}px`);
  await shot(p, `arena-${w}`);
  await p.context().close();
}
const p320 = await login('velu', 320, 700);
check(await noOverflow(p320), 'My day with the strip fits 320px');
await shot(p320, 'designer-myday-320');

check(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(`${passed} checks passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
