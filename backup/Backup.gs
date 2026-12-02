// BRANDSTRO DAILY BACKUP -> your Google Drive. New standalone Apps Script project.
var CFG = {
  URL: 'https://cgryircxhtkhrsfdajzb.supabase.co',
  KEY: 'sb_publishable_JpCxIMvnyqYuo3rOBYcogQ_WSOjE-NU',
  SECRET: 'PUT-BACKUP-SECRET-HERE',
  FOLDER: 'Brandstro Backups',
  KEEP_DAYS: 90
};
var TABLES = ['profiles','stages','leads','lead_events','projects','project_money','payments','project_log','feedback','work_reports'];

function backupNow() {
  var res = UrlFetchApp.fetch(CFG.URL + '/rest/v1/rpc/export_backup', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: CFG.KEY, Authorization: 'Bearer ' + CFG.KEY },
    payload: JSON.stringify({ p_secret: CFG.SECRET })
  });
  if (res.getResponseCode() !== 200) throw new Error('Backup failed: ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 200));
  var text = res.getContentText(), data = JSON.parse(text);
  var it = DriveApp.getFoldersByName(CFG.FOLDER), folder = it.hasNext() ? it.next() : DriveApp.createFolder(CFG.FOLDER);
  var day = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  var name = 'brandstro-backup-' + day + '.json';
  var old = folder.getFilesByName(name); while (old.hasNext()) old.next().setTrashed(true);
  folder.createFile(name, text, 'application/json');

  // a readable copy (one tab per table) that is overwritten every day
  var sn = 'Brandstro Backup (readable copy)', f = folder.getFilesByName(sn), ss = f.hasNext() ? SpreadsheetApp.open(f.next()) : SpreadsheetApp.create(sn);
  if (!f.hasNext() && ss.getId()) { var file = DriveApp.getFileById(ss.getId()); folder.addFile ? folder.addFile(file) : file.moveTo(folder); }
  TABLES.forEach(function (t) {
    var rows = data[t] || [], sh = ss.getSheetByName(t) || ss.insertSheet(t); sh.clear();
    if (!rows.length) { sh.getRange(1, 1).setValue('(empty)'); return; }
    var cols = Object.keys(rows[0]);
    var vals = rows.map(function (r) { return cols.map(function (c) { var v = r[c]; return v === null || v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : v); }); });
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.getRange(2, 1, vals.length, cols.length).setValues(vals);
  });
  var s1 = ss.getSheetByName('Sheet1'); if (s1 && ss.getSheets().length > 1) ss.deleteSheet(s1);

  // keep the last KEEP_DAYS daily files
  var cutoff = Date.now() - CFG.KEEP_DAYS * 86400000, all = folder.getFiles();
  while (all.hasNext()) { var x = all.next(); if (/^brandstro-backup-.*\.json$/.test(x.getName()) && x.getDateCreated().getTime() < cutoff) x.setTrashed(true); }
  Logger.log('Backup saved: ' + name + ' (' + (data.projects || []).length + ' projects, ' + (data.leads || []).length + ' leads)');
}

// run this ONCE to schedule the backup every night
function setupDailyBackup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'backupNow') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('backupNow').timeBased().everyDays(1).atHour(2).create();
  backupNow();
}
