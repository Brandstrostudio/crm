/**
 * Brandstro - new ManyChat leads -> Brandstro app (Leads tab)
 *
 * Reads the ManyChat leads sheet READ-ONLY (never writes to it) and sends new rows
 * to the Brandstro database. Runs by itself every 5 minutes once installTrigger() has been run.
 *
 * Version 2 (Dec 2026): every run re-sends the bottom RECENT_ROWS rows of the sheet (whatever their date) plus
 * any row dated in the last DAYS_BACK days. The database ignores rows it already has (same ext_key), so nothing
 * is added twice. ManyChat often adds rows with an OLDER date at the bottom; version 1 skipped those forever.
 * To update an old script: keep your own CONFIG block (it has the secret) and replace everything below it.
 * Columns are found by their header names (falls back to A..F). Run checkSetup() to see what is wrong.
 */
var CONFIG = {
  LEADS_SHEET_ID: '102hG6bk3xEoNjs3XNAkxEdA8byxsQ8tI8ugkDYJgNSI',   // ManyChat leads sheet (read only)
  SUPABASE_URL: 'https://cgryircxhtkhrsfdajzb.supabase.co',
  SUPABASE_KEY: 'sb_publishable_JpCxIMvnyqYuo3rOBYcogQ_WSOjE-NU',  // public key, safe
  SECRET: 'PUT-INGEST-SECRET-HERE',                                              // must match the secret saved in Supabase
  DAYS_BACK: 7,        // only rows from the last 7 days are sent (older ones are history)
  TZ: 'Asia/Kolkata',
  BATCH: 100
};
// Optional settings (old CONFIG blocks without them keep working)
var SHEET_NAME = CONFIG.SHEET_NAME || '';     // tab ManyChat writes to; empty = the first tab
var SCAN_ROWS = CONFIG.SCAN_ROWS || 1500;     // how many rows from the bottom are looked at each run
var RECENT_ROWS = CONFIG.RECENT_ROWS || 100;  // the bottom rows are always sent, even with an old date (new rows land at the bottom)

function clean_(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function ist_(y, mo, d, h, mi, s) { return new Date(Date.UTC(y, mo - 1, d, h || 0, mi || 0, s || 0) - 330 * 60000); }

// Understands: real date cells, sheet serial numbers, 2026-12-03 10:45(:12)(+05:30/Z), 03/12/2026 10:45 am, Dec 3, 2026 10:45 AM
function toDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number') return v > 20000 && v < 80000 ? new Date(Math.round((v - 25569) * 86400000) - 330 * 60000) : null;
  var s = clean_(v), m;
  if (!s) return null;
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (m) {
    if (m[7]) { var z = new Date(s.replace(' ', 'T')); if (!isNaN(z.getTime())) return z; }
    return ist_(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]);     // no zone given: sheet times are IST
  }
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i.exec(s);
  if (m) {
    var a = +m[1], b = +m[2], day = a, mon = b;                 // India: day/month, unless that is impossible
    if (b > 12 && a <= 12) { day = b; mon = a; }
    var h = +m[4] || 0;
    if (m[7]) h = h % 12 + (/pm/i.test(m[7]) ? 12 : 0);
    return ist_(+m[3], mon, day, h, +m[5], +m[6]);
  }
  var t = Date.parse(s);
  return isNaN(t) ? null : new Date(t);
}

// Finds the columns by header name. Falls back to the original layout A..F: Date, Name, Service, Phone, Brand, Instagram
function columns_(header) {
  var h = header.map(function (x) { return clean_(x).toLowerCase(); }), taken = [], col = {};
  var rules = [['brand', /brand|business|company/], ['ig', /insta|^ig\b|handle|user ?name/], ['phone', /phone|mobile|whats ?app|contact|number/],
               ['service', /service|requirement|need|looking|interest/], ['date', /date|time|stamp|created/], ['name', /name/]];
  rules.forEach(function (r) {
    col[r[0]] = -1;
    for (var i = 0; i < h.length; i++) if (taken.indexOf(i) < 0 && r[1].test(h[i])) { col[r[0]] = i; taken.push(i); break; }
  });
  if (col.date < 0 || col.phone < 0) return { date: 0, name: 1, service: 2, phone: 3, brand: 4, ig: 5, byHeader: false };
  col.byHeader = true;
  return col;
}

function sheet_() {
  var ss = SpreadsheetApp.openById(CONFIG.LEADS_SHEET_ID);
  var sh = SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
  if (!sh) throw new Error('No tab called "' + SHEET_NAME + '" in the leads sheet');
  return sh;
}

// Reads the sheet and returns the rows to send, plus counts for checkSetup()
function collect_() {
  var sh = sheet_(), last = sh.getLastRow(), width = Math.max(sh.getLastColumn(), 6);
  var out = { sheet: sh, rows: [], seen: 0, noDate: 0, future: 0, old: 0, backDated: 0, samples: [] };
  if (last < 2) return out;
  out.header = sh.getRange(1, 1, 1, width).getValues()[0];
  out.col = columns_(out.header);
  var first = Math.max(2, last - SCAN_ROWS + 1);
  var vals = sh.getRange(first, 1, last - first + 1, width).getValues();
  var now = Date.now(), since = now - CONFIG.DAYS_BACK * 86400000, c = out.col;
  var get = function (v, i) { return i >= 0 ? clean_(v[i]) : ''; };
  for (var i = 0; i < vals.length; i++) {
    var v = vals[i];
    if (!v.join('').trim()) continue;                        // empty row
    out.seen++;
    var d = toDate_(v[c.date]);
    if (i >= vals.length - 3) out.samples.push({ row: first + i, raw: v[c.date], type: v[c.date] instanceof Date ? 'date' : typeof v[c.date], parsed: d });
    if (!d) { out.noDate++; continue; }
    if (d.getTime() > now + 86400000) { out.future++; continue; }
    if (d.getTime() < since) {
      if (first + i <= last - RECENT_ROWS) { out.old++; continue; }
      out.backDated++;                                       // near the bottom but dated earlier: still send it
    }
    var phone = get(v, c.phone).replace(/[^\d+]/g, ''), name = get(v, c.name);
    if (!phone && !name) continue;
    var stamp = Utilities.formatDate(d, CONFIG.TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
    var service = get(v, c.service), ig = get(v, c.ig).replace(/^@/, '');
    out.rows.push({
      ext_key: 'mc:' + stamp + ':' + phone,                  // same key as version 1, so nothing is added twice
      received_at: stamp, name: name, phone: phone, brand: get(v, c.brand), service: service,
      requirement: service + (ig ? ' | IG: @' + ig : '')
    });
  }
  return out;
}

function send_(rows) {
  var res = UrlFetchApp.fetch(CONFIG.SUPABASE_URL + '/rest/v1/rpc/ingest_leads', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: CONFIG.SUPABASE_KEY },
    payload: JSON.stringify({ p_secret: CONFIG.SECRET, p_rows: rows })
  });
  var code = res.getResponseCode(), text = res.getContentText();
  if (code >= 300) throw new Error(/Not allowed/.test(text) ? 'Supabase refused the SECRET (it does not match the one saved in Supabase)' : 'Supabase said ' + code + ': ' + text.slice(0, 200));
  return +text || 0;
}

function syncLeads() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return 0;                          // the previous run is still busy
  try {
    var got = collect_(), added = 0;
    for (var j = 0; j < got.rows.length; j += CONFIG.BATCH) added += send_(got.rows.slice(j, j + CONFIG.BATCH));
    PropertiesService.getScriptProperties().deleteProperty('lastSynced');   // version 1 bookmark, no longer used
    console.log('Checked ' + got.seen + ' rows, sent ' + got.rows.length + ', new in app ' + added +
      (got.noDate ? ', unreadable dates ' + got.noDate : '') + (got.future ? ', future dates ' + got.future : ''));
    return added;
  } finally { lock.releaseLock(); }
}

/** Run this ONCE: makes the sync run by itself every 5 minutes. */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'syncLeads') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncLeads').timeBased().everyMinutes(5).create();
  syncLeads();
}

/** Run this when leads stop coming: it prints what is wrong in the Execution log. Changes nothing. */
function checkSetup() {
  var say = function (s) { console.log(s); };
  var ss = SpreadsheetApp.openById(CONFIG.LEADS_SHEET_ID);
  say('Sheet: ' + ss.getName() + ' | tabs: ' + ss.getSheets().map(function (s) { return s.getName() + ' (' + s.getLastRow() + ' rows)'; }).join(', '));
  var got = collect_(), c = got.col || {};
  say('Reading tab: "' + got.sheet.getName() + '" (change SHEET_NAME in CONFIG if ManyChat writes to another tab)');
  if (got.header) {
    say('Header row: ' + got.header.map(clean_).join(' | '));
    say('Columns used (' + (c.byHeader ? 'found by header' : 'fixed A..F') + '): date=' + c.date + ' name=' + c.name + ' service=' + c.service + ' phone=' + c.phone + ' brand=' + c.brand + ' instagram=' + c.ig + ' (0 = column A)');
  }
  got.samples.forEach(function (s) {
    say('Row ' + s.row + ' date cell: "' + s.raw + '" (' + s.type + ') -> ' + (s.parsed ? Utilities.formatDate(s.parsed, CONFIG.TZ, 'dd MMM yyyy HH:mm') + ' IST' : 'CANNOT READ THIS DATE'));
  });
  say('Rows looked at: ' + got.seen + ' | to send: ' + got.rows.length + ' (' + got.backDated + ' of them are in the bottom ' + RECENT_ROWS + ' rows but dated over ' + CONFIG.DAYS_BACK + ' days ago) | older, skipped: ' + got.old + ' | unreadable date: ' + got.noDate + ' | future date: ' + got.future);
  var old = +PropertiesService.getScriptProperties().getProperty('lastSynced');
  if (old) say('Old version-1 bookmark: ' + Utilities.formatDate(new Date(old), CONFIG.TZ, 'dd MMM yyyy HH:mm') + (old > Date.now() ? '  <-- IN THE FUTURE: this is why new leads were skipped' : ''));
  if (/PUT-INGEST-SECRET-HERE/.test(CONFIG.SECRET)) say('SECRET: NOT FILLED IN. Put the ingest secret in CONFIG.SECRET.');
  else { try { send_([]); say('SECRET: OK, Supabase accepts it.'); } catch (e) { say('SECRET: ' + e.message); } }
  var t = ScriptApp.getProjectTriggers().filter(function (x) { return x.getHandlerFunction() === 'syncLeads'; });
  say('Automatic run every 5 min: ' + (t.length ? 'ON' : 'OFF  <-- run installTrigger once'));
}
