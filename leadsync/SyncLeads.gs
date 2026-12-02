/**
 * Brandstro - new ManyChat leads -> Brandstro app (Leads tab)
 *
 * Reads the ManyChat leads sheet READ-ONLY (never writes to it) and sends new rows
 * to the Brandstro database. Runs by itself every 5 minutes once installTrigger() has been run.
 */
var CONFIG = {
  LEADS_SHEET_ID: '102hG6bk3xEoNjs3XNAkxEdA8byxsQ8tI8ugkDYJgNSI',   // ManyChat leads sheet (read only)
  SUPABASE_URL: 'https://cgryircxhtkhrsfdajzb.supabase.co',
  SUPABASE_KEY: 'sb_publishable_JpCxIMvnyqYuo3rOBYcogQ_WSOjE-NU',  // public key, safe
  SECRET: 'PUT-INGEST-SECRET-HERE',                                              // must match the secret saved in Supabase
  DAYS_BACK: 7,        // first run only brings leads from the last 7 days (older ones are history)
  TZ: 'Asia/Kolkata',
  BATCH: 100
};

function clean_(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }

function toDate_(v) {
  if (v instanceof Date) return v;
  var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(clean_(v));
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - 330 * 60000); // sheet times are IST
}

function syncLeads() {
  var props = PropertiesService.getScriptProperties();
  var sh = SpreadsheetApp.openById(CONFIG.LEADS_SHEET_ID).getSheets()[0];
  var last = sh.getLastRow();
  if (last < 2) return 'no rows';
  var vals = sh.getRange(2, 1, last - 1, 6).getValues();            // A..F: Date, Name, Service, Phone, Brand, Instagram
  var since = +props.getProperty('lastSynced') || (Date.now() - CONFIG.DAYS_BACK * 86400000);
  var rows = [], newest = since;
  for (var i = 0; i < vals.length; i++) {
    var v = vals[i], d = toDate_(v[0]);
    if (!d || d.getTime() <= since) continue;
    var phone = clean_(v[3]).replace(/[^\d+]/g, '');
    var stamp = Utilities.formatDate(d, CONFIG.TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
    rows.push({
      ext_key: 'mc:' + stamp + ':' + phone,
      received_at: stamp,
      name: clean_(v[1]),
      phone: phone,
      brand: clean_(v[4]),
      service: clean_(v[2]),
      requirement: clean_(v[2]) + (clean_(v[5]) ? ' | IG: @' + clean_(v[5]) : '')
    });
    if (d.getTime() > newest) newest = d.getTime();
  }
  var added = 0;
  for (var j = 0; j < rows.length; j += CONFIG.BATCH) {
    var res = UrlFetchApp.fetch(CONFIG.SUPABASE_URL + '/rest/v1/rpc/ingest_leads', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { apikey: CONFIG.SUPABASE_KEY },
      payload: JSON.stringify({ p_secret: CONFIG.SECRET, p_rows: rows.slice(j, j + CONFIG.BATCH) })
    });
    if (res.getResponseCode() >= 300) throw new Error('Supabase said ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    added += +res.getContentText() || 0;
  }
  if (rows.length) props.setProperty('lastSynced', String(newest));   // only after a fully successful send
  Logger.log('Checked ' + vals.length + ' rows, sent ' + rows.length + ', new in app ' + added);
  return added;
}

/** Run this ONCE: makes the sync run by itself every 5 minutes. */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'syncLeads') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncLeads').timeBased().everyMinutes(5).create();
  syncLeads();
}
