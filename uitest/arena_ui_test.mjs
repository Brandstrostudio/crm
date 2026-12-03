// Brandstro CRM (upgrade) + Arena: browser tests against the local fake server started with ARENA_DEMO=1.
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
  await p.click('button:has-text("Sign in")'); await p.waitForSelector('.side', { timeout: 15000 }); await p.waitForTimeout(1200);
  await clearFx(p);
  return p;
}
// close any celebration overlay that would cover the page
async function clearFx(p) { for (let i = 0; i < 6; i++) { const m = p.locator('.ar-moment, .ar-banner').first(); if (!(await m.count())) { await p.waitForTimeout(300); if (!(await p.locator('.ar-moment, .ar-banner').count())) return; continue; } await m.click({ force: true }).catch(() => {}); await p.waitForTimeout(350); } }
async function nav(p, label) {
  await clearFx(p);
  const menu = p.locator('.mtop button[aria-label="Open menu"]');
  if (await menu.isVisible()) { await menu.click(); await p.waitForTimeout(250); }
  await p.locator(`.side-nav button:has-text("${label}")`).first().click(); await p.waitForTimeout(700); await clearFx(p);
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const tabs = async p => (await p.locator('.side-nav button span').allInnerTexts());
const rpc = (p, fn, body = {}) => p.evaluate(async ([fn, body, API]) => {
  const k = Object.keys(localStorage).find(k => k.includes('auth-token')); const s = JSON.parse(localStorage.getItem(k));
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: 'x', authorization: 'Bearer ' + s.access_token }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.text() };
}, [fn, body, API]);
const noOverflow = p => p.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth + 1);

// Smith opens the CRM once first (so later team wins count as new for him)
const sm = await login('smith');

// ---- every role lands on Arena, sidebar order
const d = await login('velu');
check(JSON.stringify(await tabs(d)) === '["Arena","My day","Projects","Monthly report"]', `designer menu (got ${await tabs(d)})`);
check(await d.evaluate(() => location.hash) === '#arena' && await d.locator('.wk-card').count() === 2, 'designer lands on Arena with two check-in cards');
await shot(d, 'designer-arena-390');

// ---- check-in: draft, submit, separate from project updates
await d.locator('.wk-card').first().locator('button').click(); await d.waitForSelector('.wk-panel');
check(await d.locator('.wk-panel .wk-row').count() >= 1, 'check-in lists my assigned projects');
await d.locator('.wk-panel .wk-row textarea').first().fill('Refined the logo curves');
const rowsN = await d.locator('.wk-panel .wk-row').count();
for (let i = 1; i < rowsN; i++) await d.locator('.wk-panel .wk-row textarea').nth(i).fill('Colour options');
await d.click('.wk-panel button:has-text("Save draft")'); await d.waitForTimeout(900);
check((await d.innerText('.wk-cards')).includes('Draft saved'), 'draft is saved and shown');
await d.locator('.wk-panel button.save').click(); await d.waitForTimeout(1300); await clearFx(d);
check(await d.locator('.wk-panel').count() === 0 && /Submitted/.test(await d.innerText('.wk-cards')), 'pre-lunch check-in submitted');
const ck = JSON.parse((await rpc(d, 'my_checkins')).body);
check(ck.items.some(x => x.slot === 'am' && x.status === 'submitted'), 'server has the submitted check-in');
check(JSON.parse((await rpc(d, 'save_team_report', { p: { achievements: 'x' }, p_submit: true })).status) >= 400, 'designer cannot post a team report');

// ---- project update from My day: XP, sparks, review state
await nav(d, 'My day');
check(await d.locator('.ar-strip').count() === 1, 'Arena strip on My day');
const xp0 = JSON.parse((await rpc(d, 'arena_me')).body).xp_total;
const card = d.locator('.rcard').first();
await card.locator('textarea').fill('Two logo concepts ready for review, cleaned up the curves');
await card.locator('.chip2:has-text("Sent for review")').click();
await card.locator('button.save').click();
await d.waitForSelector('.ar-burst', { timeout: 6000 }).catch(() => {});
check(await d.locator('.ar-burst').count() === 1, 'XP burst shows after a real save');
check(await d.locator('.ar-mission.ticking').count() >= 1, 'the finished mission ticks off with an animation');
const me = JSON.parse((await rpc(d, 'arena_me')).body);
check(me.xp_total > xp0, `XP went up after the save (${xp0} -> ${me.xp_total})`);
await d.waitForTimeout(500); await clearFx(d);
check((await d.innerText('.reports')).includes('Waiting for review'), 'report card shows waiting for review');
check(!(await d.innerText('body')).includes('₹'), 'designer sees no money');

// ---- Back button and browser back/forward
await nav(d, 'Projects');
const pc = d.locator('.card.tap').first();
if (await pc.count()) {
  await pc.click(); await d.waitForSelector('#sheet .backbtn');
  check(await d.locator('#sheet .backbtn').isVisible(), 'project detail has a Back button');
  await d.goBack(); await d.waitForTimeout(500);
  check(!(await d.locator('#sheet').isVisible()), 'browser Back closes the detail and stays on Projects');
  check(await d.evaluate(() => location.hash) === '#projects', 'still on Projects after Back');
}
await d.goBack(); await d.waitForTimeout(600);
check(await d.evaluate(() => location.hash) === '#today', 'browser Back returns to the previous page (My day)');
await d.goForward(); await d.waitForTimeout(600);
check(await d.evaluate(() => location.hash) === '#projects', 'browser Forward works');

// ---- Arena game part
await nav(d, 'Arena');
check(await d.locator('.ar-podium').count() === 1, 'podium shown');
check((await d.innerText('.ar-explain')).includes('check-ins'), 'score explained (check-ins)');
check(await noOverflow(d), 'Arena fits a 390 px phone');
const b = JSON.parse((await rpc(d, 'arena_board')).body);
check(b.rows.length >= 3 && b.rows.every(r => JSON.stringify(Object.keys(r).sort()) === '["avatar","displayName","leaguePoints","rank"]'), 'board rows: displayName, photo, rank, leaguePoints only');
check(!b.rows.some(r => /Ajay S|Raashith/.test(r.displayName)), 'team leads are not on the individual board');
check((await rpc(d, 'arena_admin')).status >= 400 && (await rpc(d, 'team_reports_list')).status >= 400 && (await rpc(d, 'checkins_for')).status >= 400, 'designer: no owner controls, no team reports, no other check-ins');

// ---- team lead: team report (private), review queue, reports page
const t = await login('ajays', 1366, 900);
check(JSON.stringify(await tabs(t)) === '["Arena","Assign","My day","Projects","Reports","Monthly report"]', `lead menu (got ${await tabs(t)})`);
check((await t.innerText('body')).includes('Team battle'), 'lead sees the team battle');
await t.locator('.wk-card button').first().click(); await t.waitForSelector('.wk-panel');
await t.locator('.wk-panel textarea').first().fill('Two logo concepts approved by the client');
await t.locator('.wk-panel button.save').click(); await t.waitForTimeout(1200); await clearFx(t);
check(/Submitted/.test(await t.innerText('.wk-card')), 'team report submitted');
await shot(t, 'lead-arena-1366');
await nav(t, 'Assign');
check((await t.innerText('body')).includes('Waiting for your review'), 'lead sees the review queue');
const rev = t.locator('.ar-rev:has-text("Velu")').first();
await rev.locator('button:has-text("Accept")').click(); await t.waitForTimeout(1300); await clearFx(t);
check(await t.locator('.ar-rev:has-text("Velu")').count() === 0, 'accepted review leaves the queue');
await nav(t, 'Reports');
check((await t.innerText('body')).includes('Velu') && (await t.innerText('body')).includes('Two logo concepts approved'), 'lead Reports: own team check-ins and own team report');
check(!(await t.innerText('body')).includes('₹'), 'lead sees no money');

// team celebration reaches others; Velu gets "while you were away"
await sm.reload(); await sm.waitForSelector('.ar-card', { timeout: 15000 }).catch(() => {});
check((await sm.locator('.ar-card').allInnerTexts()).some(x => x.includes("Velu's work was accepted in review")), 'team pop-up: Smith sees the win of Velu');
await d.reload(); await d.waitForSelector('.ar-card', { timeout: 15000 }).catch(() => {});
check((await d.locator('.ar-card').allInnerTexts()).some(x => x.startsWith('While you were away: +25 XP')), 'Velu sees "While you were away: +25 XP"');

// ---- Creative Head: reports with team report; CRM: no reports
const h = await login('prabha', 1440, 900);
check(JSON.stringify(await tabs(h)) === '["Arena","Assign","Projects","Reports","Monthly report"]', `Creative Head menu (got ${await tabs(h)})`);
check((await h.innerText('body')).includes('Need a designer') && (await h.innerText('body')).includes('private progress'), 'Creative Head Arena: work tiles + private progress');
await nav(h, 'Reports');
check((await h.innerText('body')).includes('Two logo concepts approved'), 'Creative Head reads the team report');
check(!(await h.innerText('body')).includes('₹'), 'Creative Head sees no money');
await shot(h, 'head-reports-1440');
const c = await login('akhil', 1366, 900);
check(JSON.stringify(await tabs(c)) === '["Arena","Discovery","Projects","Leads","Quotes","Monthly report"]', `CRM menu (got ${await tabs(c)})`);
check((await c.innerText('body')).includes('Discovery calls pending'), 'CRM Arena shows client work queues');
check((await rpc(c, 'team_reports_list')).status >= 400 && (await rpc(c, 'checkins_for')).status >= 400, 'CRM cannot read team reports or check-ins (API)');
await c.goto(BASE + '#reports'); await c.waitForTimeout(1200);
check(await c.evaluate(() => location.hash) === '#arena' && !(await c.innerText('body')).includes('Two logo concepts approved'), 'CRM direct link to Reports goes back to Arena, nothing shown');
const sal = await login('sales1');
check((await tabs(sal))[0] === 'Arena' && (await sal.innerText('body')).includes('Leads to call'), 'Sales lands on Arena with its own tasks');

// ---- owner: overview tiles, controls, switch off and on
const o = await login('zameel', 1440, 900);
const ot = await o.innerText('body');
for (const k of ['Pre-lunch check-ins today', 'Team reports today', 'Team battle', 'ARENA CONTROL CENTER', 'Point rules', 'Celebrate wins with the whole team']) check(ot.includes(k), 'owner sees ' + k);
check(await noOverflow(o), 'owner Arena fits 1440');
await shot(o, 'owner-arena-1440');
await o.locator('label.chk:has-text("Arena switched on") input').uncheck(); await o.click('button:has-text("Save settings")'); await o.waitForTimeout(1200);
const d2 = await login('velu');
check((await tabs(d2))[0] === 'Arena' && await d2.locator('.wk-card').count() === 2 && await d2.locator('.ar-hero').count() === 0, 'Arena off: work (check-ins) stays, game part hidden');
await o.locator('label.chk:has-text("Arena switched on") input').check(); await o.click('button:has-text("Save settings")'); await o.waitForTimeout(1000);

// ---- upgrade 2: tiles layout, CRM quotes + checklist + reminders, monthly report money rule, HR, profile photo, founder PDF
await nav(h, 'Arena'); const tileW2 = await h.evaluate(() => Math.min(...[...document.querySelectorAll('.wk-tiles .wk-tile')].map(e => e.getBoundingClientRect().width)));
check(tileW2 > 140, `"Today" tiles are laid out properly (narrowest ${Math.round(tileW2)} px)`);
await nav(h, 'Monthly report');
check((await h.innerText('body')).includes('Waiting for the final payment') && (await h.innerText('body')).includes('₹'), 'Creative Head monthly report shows amounts');
await nav(t, 'Monthly report');
check(!(await t.innerText('body')).includes('₹') && (await t.innerText('body')).includes('Payment pending'), 'Team Lead monthly report: status only, no amounts');
check(JSON.stringify(await tabs(c)).includes('Quotes') && JSON.stringify(await tabs(c)).includes('Monthly report'), 'Client Manager has Quotes and Monthly report');
check((await c.innerText('body')).includes('Follow-ups') && await c.locator('.cl-rem .cl-row').count() > 0, 'Client Manager sees client follow-up reminders');
await nav(c, 'Leads'); await c.locator('.card button:has-text("Update")').first().click(); await c.waitForSelector('#sheet');
check(await c.locator('#sheet button:has-text("Make quotation")').count() === 1, 'Client Manager can make a quotation from a lead');
await c.locator('#sheet .backbtn').click(); await c.waitForTimeout(500);
await nav(c, 'Projects'); await c.locator('.ditem, .card.tap').first().click(); await c.waitForSelector('.cl-box');
const before = await c.locator('.cl-box .cl-tick.on').count();
await c.locator('.cl-box button.cl-tick:not(.on)').first().click(); await c.waitForTimeout(1200);
check(await c.locator('.cl-box .cl-tick.on').count() === before + 1, 'Client Manager ticks a checklist step on the project');
check((await rpc(c, 'hr_cash_list')).status >= 400, 'Client Manager cannot open the HR cash book');
const hr = await login('liza', 1366, 900);
check(JSON.stringify(await tabs(hr)) === '["Arena","HR & Admin"]', `HR menu (got ${await tabs(hr)})`);
await nav(hr, 'HR & Admin');
check(await hr.locator('.hr-row:has-text("Founder")').count() === 0 && (await hr.innerText('body')).includes('Velu'), 'attendance lists staff (not the founder)');
const vr = hr.locator('.hr-row:has-text("Velu")'); await vr.locator('select').selectOption('present'); await vr.locator('input[type=time]').first().fill('09:52'); await vr.locator('input[type=time]').nth(1).fill('18:40');
await vr.locator('button:has-text("Save")').click(); await hr.waitForTimeout(1000);
check((await hr.locator('.hr-row:has-text("Velu")').innerText()).includes('late'), 'HR saves in/out; 9:52 is shown as late');
await hr.click('.hr-seg button:has-text("Cash book")'); await hr.waitForTimeout(800);
await hr.locator('.box input[type=number]').first().fill('350'); await hr.locator('.box button:has-text("Save entry")').click(); await hr.waitForTimeout(1000);
check((await hr.innerText('body')).includes('₹350'), 'HR adds an expense to the cash book');
await hr.click('.hr-seg button:has-text("Salaries")'); await hr.waitForTimeout(1200);
check(await hr.locator('table.hr-pay tbody tr').count() > 5, 'payroll lists staff for the month');
check(!(await hr.innerText('body')).includes('Kanz'), 'HR sees no client projects or client payments');
// profile photo and name
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8Dwn4GBgYGJAQoAIQQC/0p3YeYAAAAASUVORK5CYII=', 'base64');
const pb = (await d.locator('.mtop .side-whobtn').isVisible()) ? d.locator('.mtop .side-whobtn') : d.locator('.side-whobtn').first(); await clearFx(d); await pb.click();
await d.waitForSelector('.pf-pic'); await d.locator('.pf-up input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png }); await d.waitForTimeout(600);
await d.locator('.wk-panel input[type=text]').fill('Velu K'); await d.click('.wk-panel button.save'); await d.waitForTimeout(1500);
const bd = JSON.parse((await rpc(d, 'arena_board')).body);
check(bd.rows.some(r => r.displayName === 'Velu' && /^data:image\/jpeg/.test(r.avatar || '')), 'profile photo shows on the leaderboard');
check(await d.locator('.side img.avatar, .mtop img.avatar').count() >= 1, 'my photo shows in the menu');
// founder PDF
const [dl] = await Promise.all([o.waitForEvent('download', { timeout: 20000 }), o.click('.pdfbar .cta')]);
check(/^Brandstro-statistics-.*\.pdf$/.test(dl.suggestedFilename()), 'founder downloads the statistics PDF');
check((await rpc(h, 'owner_stats')).status >= 400, 'only the founder can get company statistics');

// ---- sizes: no sideways scroll, menu drawer on small screens
for (const w of [320, 375, 390, 768, 1024, 1280, 1440]) {
  const p = await login('smith', w, 900);
  check(await noOverflow(p), `Arena has no sideways scroll at ${w}px`);
  if (w < 1024) { await p.click('.mtop button[aria-label="Open menu"]'); await p.waitForTimeout(300); check(await p.locator('.side.open').count() === 1, `menu drawer opens at ${w}px`); await p.keyboard.press('Escape'); await p.waitForTimeout(300); check(await p.locator('.side.open').count() === 0, `Escape closes the drawer at ${w}px`); }
  else check(await p.locator('.side').isVisible(), `sidebar visible at ${w}px`);
  await shot(p, `arena-${w}`);
  await p.context().close();
}

check(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(`${passed} checks passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
