// Existing CRM browser tests on the redesigned app. Windows changes as before, plus: the old top menu (.nav) is now the sidebar,
// so "click .nav button X" becomes "click the sidebar entry X" (done in the page, as on phones the menu is a drawer).
import { spawn, spawnSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const [,, repo, out, ...tests] = process.argv;
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const stub = fs.readFileSync(new URL('./pdfstub.py', import.meta.url), 'utf8');
for (const t of tests) {
  let src = fs.readFileSync(path.join(repo, 'uitest', t), 'utf8').split("'/usr/bin/google-chrome'").join(`r'${chrome}'`)
    .split('\n').map(l => l.includes("['pdfinfo'") ? l.replace(/print\(subprocess\.run\(\['pdfinfo'.*$/, "print('pdf saved, page count skipped on Windows')") : l).join('\n');
  src = src.replace(/(\w+)\.click\('\.nav button:has-text\("([^"]+)"\)'\)/g, (m, v, name) => `${v}.evaluate("""() => { for (const b of document.querySelectorAll('.side-nav button')) if ((b.querySelector('span') || b).innerText.trim() === '${name}') b.click(); }""")`)
           .replace(/wait_for_selector\('\.nav'\)/g, "wait_for_selector('.side')")
           // everyone now lands on Arena: after login go to the page the old test expects first
           .replace(/(\w+)\.click\('button:has-text\("Sign in"\)'\)/g, (m, v) => `${m}; ${v}.wait_for_function("() => document.querySelector('.side') || document.querySelector('.warnbox')"); ${v}.evaluate("""u => { if (!document.querySelector('.side')) return; const m = {akhil:'discovery', zameel:'home', ajays:'assign', raashith:'assign', prabha:'assign', velu:'today', ajayr:'today', smith:'today', newdes:'today', sales1:'leads'}; if (m[u]) location.hash = '#' + m[u]; }""", u); ${v}.wait_for_timeout(500)`)
           .replace(/(\w+)\.locator\('\.nav button\.on'\)\.inner_text\(\)/g, (m, v) => `${v}.evaluate("document.querySelector('.side-nav button.on span').innerText")`)
           .replace(/inner_text\('\.nav'\)/g, "inner_text('.side-nav')")
           .replace(/(\w+)\.click\('#shade'\)/g, (m, v) => `${v}.evaluate("document.querySelector('#shade').click()")`)
           .replace(/(\w+)\.click\('button\.round\[aria-label=Refresh\]'\)/g, (m, v) => `${v}.evaluate("document.querySelector('.side-tools button[aria-label=Refresh]').click()")`);
  const copy = path.join(out, t); fs.writeFileSync(copy, stub + src);
  const fake = spawn('node', ['fake_supabase.mjs'], { cwd: path.join(repo, 'uitest'), env: { ...process.env, ARENA_DEMO: '' } });
  await new Promise((res, rej) => { fake.stdout.on('data', d => /fake supabase on/.test(d) && res()); fake.on('exit', c => rej(new Error('fake exited ' + c))); });
  const r = spawnSync('py', [copy], { encoding: 'utf8', timeout: 300000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  const lines = (r.stdout + r.stderr).trim().split('\n').filter(l => !/^\s+(File|return|raise|result|with|self|hp)/.test(l));
  console.log(`===== ${t} (exit ${r.status})\n` + lines.slice(-25).join('\n'));
  fake.kill(); await new Promise(r => setTimeout(r, 800));
}
