/* ======================= MOD_BOOK — Money book (Karan only) =======================
 * Part of the private "JR Register" Apps Script project. Own tabs in the same Google Sheet:
 *   "MB entries"  one row per entry (the json column is what the app reads; the rest is for reading in the Sheet)
 *   "MB lines"    bank lines from uploaded statements
 *   "MB settings" opening balances, account list, ticked-off Uploadify jobs
 * Reads the Register's People and Accounts tabs. Updates UplInvoices (the copy of Uploadify's invoice and purchase list) only from an uploaded Uploadify export. Entries are never deleted, only marked void.
 */
var MOD_BOOK = (function () {
  var E = 'MB entries', L = 'MB lines', G = 'MB settings';
  var EC = ['id', 'date', 'type', 'who', 'amount', 'summary', 'json', 'rev', 'status', 'created', 'updated'];
  var LC = ['hash', 'date', 'account', 'amount', 'description', 'ref', 'file', 'skip', 'added'];
  var GC = ['key', 'json', 'updated'];
  var TYPES = ['in', 'out', 'loan', 'swap', 'move', 'deal', 'shift', 'use', 'open'];
  var ID = /^E[a-z0-9]{8,30}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;

  function now_() { return Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd HH:mm:ss'); }
  function lock_(fn) { var l = LockService.getScriptLock(); l.waitLock(25000); try { return fn(); } finally { l.releaseLock(); } }
  function tab_(name, cols) {
    var ss = SpreadsheetApp.openById(JR_REGPAY_SHEET_), sh = ss.getSheetByName(name);
    if (!sh) { sh = ss.insertSheet(name, ss.getNumSheets()); sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold'); sh.setFrozenRows(1); }
    return sh;
  }
  // a date cell is read in the Sheet's own time zone, so it comes out exactly as the Sheet shows it
  var zone = ''; function zone_() { return zone || (zone = SpreadsheetApp.openById(JR_REGPAY_SHEET_).getSpreadsheetTimeZone()); }
  function str_(v, c) { return v instanceof Date ? Utilities.formatDate(v, zone_(), c === 'date' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm:ss') : v == null ? '' : String(v); }
  function read_(name, cols) {
    var sh = tab_(name, cols), n = sh.getLastRow() - 1;
    return { sh: sh, rows: n < 1 ? [] : sh.getRange(2, 1, n, cols.length).getValues().map(function (r, i) {
      var o = { _row: i + 2 }; cols.forEach(function (c, j) { o[c] = str_(r[j], c); }); return o; }) };
  }
  // every cell is stored as plain text, so nothing typed can run as a formula and dates stay as typed
  function put_(sh, row, objs, cols) {
    if (!objs.length) return;
    var need = row + objs.length - 1 - sh.getMaxRows(); if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
    sh.getRange(row, 1, objs.length, cols.length).setNumberFormat('@').setValues(objs.map(function (o) { return cols.map(function (c) { return (o[c] == null ? '' : String(o[c])).replace(/^=/, ' ='); }); }));
  }
  function txt_(v, n) { return String(v == null ? '' : v).slice(0, n).trim(); }
  function out_(r) { var e = JSON.parse(r.json); e.id = r.id; e.rev = Number(r.rev); return e; }

  function settings_() { var o = {}; read_(G, GC).rows.forEach(function (r) { try { var v = JSON.parse(r.json); if (r.key.indexOf('done:') === 0) { if (v) (o.done = o.done || {})[r.key.slice(5)] = v; } else o[r.key] = v; } catch (e) {} }); return o; }
  function setting_(key, val) {
    var t = read_(G, GC), cur = t.rows.filter(function (r) { return r.key === key; })[0], j = JSON.stringify(val);
    if (j.length > 45000) throw new Error('That is too much to save in one go.');
    put_(t.sh, cur ? cur._row : t.sh.getLastRow() + 1, [{ key: key, json: j, updated: now_() }], GC);
  }

  function boot() {
    var inv = read_('UplInvoices', JR_UCOLS_).rows.filter(function (u) { return u.number; }).map(function (u) {
      return { no: String(u.number), kind: u.kind === 'purchase' ? 'purchase' : 'invoice', party: String(u.party || ''), contact: String(u.contact || ''), total: Number(u.total) || 0,
        due: Number(u.due) || 0, date: u.date.slice(0, 10), at: u.refreshed }; });
    var ppl = read_('People', JR_PCOLS_).rows.filter(function (p) { return String(p.name || '').trim(); }).map(function (p) {
      return { name: String(p.name).trim(), aliases: String(p.aliases || '').split(',').map(function (s) { return s.trim(); }).filter(String) }; });
    var accts = read_('Accounts', ['key', 'name', 'bank', 'kind', 'personal']).rows.filter(function (a) { return a.key && a.bank && a.personal !== 'yes' && ['checking', 'savings', 'wallet', 'cash', 'card'].indexOf(a.kind) >= 0; })
      .map(function (a) { return { key: a.key, bank: a.bank, kind: a.kind }; });
    return {
      entries: read_(E, EC).rows.filter(function (r) { return r.id && r.status !== 'void'; }).map(out_),
      lines: read_(L, LC).rows.filter(function (r) { return r.hash; }).map(function (r) { return { hash: r.hash, date: r.date, account: r.account, amount: Number(r.amount), description: r.description, ref: r.ref, file: r.file, skip: r.skip === '1' }; }),
      settings: settings_(), accounts: accts, invoices: inv, people: ppl, now: now_()
    };
  }

  function check_(e) {
    if (!e || !ID.test(String(e.id || ''))) throw new Error('Bad entry.');
    if (TYPES.indexOf(e.t) < 0) throw new Error('Unknown kind of entry.');
    if (!DAY.test(String(e.date || ''))) throw new Error('Pick a date.');
    var o = JSON.parse(JSON.stringify(e)); delete o.id; delete o.rev; delete o.sum;
    var j = JSON.stringify(o); if (j.length > 20000) throw new Error('This entry is too long to save.');
    return j;
  }
  /* list: entries. rev 0 or none = new; otherwise the rev the page last saw. All are saved, or none. Safe to send twice. */
  function save(list) {
    list = Array.isArray(list) ? list : [list];
    if (!list.length || list.length > 2000) throw new Error('Nothing to save.');
    return lock_(function () {
      var t = read_(E, EC), by = {}, at = now_(), next = t.sh.getLastRow() + 1, fresh = [], edits = [], seen = {}; t.rows.forEach(function (r) { by[r.id] = r; });
      var done = list.map(function (e) {
        var j = check_(e), c = by[e.id], rev = Number(e.rev) || 0;
        if (seen[e.id]) throw new Error('The same entry was sent twice.'); seen[e.id] = 1;
        if (c && c.json === j && c.status !== 'void') return out_(c);
        if (c ? Number(c.rev) !== rev : rev) throw new Error('This was changed on another device. Press Refresh, then try again.');
        var row = { id: e.id, date: e.date, type: e.t, who: txt_(e.who || e.name || (e.from ? e.from + ' to ' + e.to : ''), 160), amount: txt_(e.amt || e.gave || e.got || '', 30), summary: txt_(e.sum, 400),
          json: j, rev: rev + 1, status: 'active', created: c ? c.created : at, updated: at };
        if (c) { row._row = c._row; edits.push(row); } else fresh.push(row);
        return out_(row);
      });
      edits.forEach(function (r) { put_(t.sh, r._row, [r], EC); });
      put_(t.sh, next, fresh, EC);
      return done;
    });
  }
  function remove(id, rev) {
    return lock_(function () {
      var t = read_(E, EC), c = t.rows.filter(function (r) { return r.id === String(id); })[0];
      if (!c || c.status === 'void') return true;
      if (Number(c.rev) !== Number(rev)) throw new Error('This was changed on another device. Press Refresh, then try again.');
      c.status = 'void'; c.rev = Number(c.rev) + 1; c.updated = now_(); put_(t.sh, c._row, [c], EC); return true;
    });
  }
  function restore(id) {
    return lock_(function () {
      var t = read_(E, EC), c = t.rows.filter(function (r) { return r.id === String(id); })[0];
      if (!c) throw new Error('Entry not found.');
      if (c.status === 'void') { c.status = 'active'; c.rev = Number(c.rev) + 1; c.updated = now_(); put_(t.sh, c._row, [c], EC); }
      return out_(c);
    });
  }
  /* meta: {account, file, balance:{amount,date}}. A line whose code is already there is not added again. */
  function addLines(meta, lines) {
    meta = meta || {}; var acct = txt_(meta.account, 60); if (!acct) throw new Error('Pick the account this file is for.');
    if (!Array.isArray(lines) || lines.length > 5000) throw new Error('That file is too big. Pick a shorter date range.');
    return lock_(function () {
      var t = read_(L, LC), have = {}, at = now_(), add = []; t.rows.forEach(function (r) { have[r.hash] = 1; });
      lines.forEach(function (l) {
        var a = Math.round(Number(l.amount) * 100) / 100, h = txt_(l.hash, 80);
        if (!h || !DAY.test(String(l.date)) || !isFinite(a) || !a) throw new Error('A line in this file could not be read. Nothing was added.');
        if (have[h]) return; have[h] = 1;
        add.push({ hash: h, date: l.date, account: acct, amount: a, description: txt_(l.description, 600), ref: txt_(l.ref, 60), file: txt_(meta.file, 100), skip: '', added: at });
      });
      put_(t.sh, t.sh.getLastRow() + 1, add, LC);
      var b = settings_().bank || {}, old = b[acct] || {};
      var bal = meta.balance && DAY.test(String(meta.balance.date)) && isFinite(Number(meta.balance.amount)) ? { amount: Number(meta.balance.amount), date: meta.balance.date } : null;
      b[acct] = { at: at, file: txt_(meta.file, 100), amount: old.amount == null ? null : old.amount, date: old.date || '' };
      if (bal && (!old.date || bal.date >= old.date)) { b[acct].amount = bal.amount; b[acct].date = bal.date; }
      setting_('bank', b);
      return { added: add.map(function (r) { return { hash: r.hash, date: r.date, account: r.account, amount: r.amount, description: r.description, ref: r.ref, file: r.file, skip: false }; }), bank: b };
    });
  }
  function skipLine(hash, on) {
    return lock_(function () {
      var t = read_(L, LC), r = t.rows.filter(function (x) { return x.hash === String(hash); })[0]; if (!r) throw new Error('Bank line not found.');
      r.skip = on ? '1' : ''; put_(t.sh, r._row, [r], LC); return true;
    });
  }
  /* key 'setup' (start date, accounts, opening balances) or 'alias' (other names for a person) */
  function saveSetting(key, val) {
    if (['setup', 'alias', 'count'].indexOf(key) < 0 || !val || typeof val !== 'object') throw new Error('Unknown setting.');
    return lock_(function () { setting_(key, val); return val; });
  }
  /* Uploadify jobs ticked off: the time is kept, so a later refresh of the invoice list knows the payment is already in it */
  function mark(key, on) {
    key = txt_(key, 200); if (!key) throw new Error('Nothing to tick.');
    return lock_(function () { setting_('done:' + key, on ? now_() : ''); return settings_().done || {}; });
  }
  /* kind 'invoice' or 'purchase'; list: every row of that Uploadify export as {id, no, name, total, due, date}.
   * Known ones get new amounts and keep their company name; new ones are added. One that is gone from a complete export was deleted in Uploadify, so it is dropped. */
  function saveInvoices(kind, list) {
    if (kind !== 'invoice' && kind !== 'purchase') throw new Error('Unknown list.');
    if (!Array.isArray(list) || !list.length || list.length > 5000) throw new Error('That file has no ' + kind + 's in it.');
    return lock_(function () {
      var C = JR_UCOLS_, t = read_('UplInvoices', C), at = now_().slice(0, 16), isP = function (r) { return r.kind === 'purchase' || /^P/.test(r.uplId); };
      var all = t.rows.filter(function (r) { return r.uplId; }), mine = all.filter(function (r) { return isP(r) === (kind === 'purchase'); }), rest = all.filter(function (r) { return mine.indexOf(r) < 0; });
      var by = {}, seen = {}, n = { added: 0, changed: 0, dropped: 0, kept: 0 }, r2 = function (v) { return Math.round(Number(v) * 100) / 100; }; mine.forEach(function (r) { by[r.uplId] = r; });
      var out = [];
      list.forEach(function (x) {
        var num = String(x.id), id = (kind === 'purchase' ? 'P' : '') + num, tot = r2(x.total), due = r2(x.due), old = by[id];
        if (!/^\d{1,12}$/.test(num) || !DAY.test(String(x.date)) || !isFinite(tot) || !isFinite(due)) throw new Error('A row in this file could not be read. Nothing was changed.');
        if (seen[id]) throw new Error('This file lists the same ' + kind + ' twice. Nothing was changed.'); seen[id] = 1;
        if (!old && !tot && !due) return;
        if (!old) n.added++; else if (r2(old.total) !== tot || r2(old.due) !== due) n.changed++;
        out.push({ uplId: id, number: txt_(x.no, 40), party: old ? old.party : txt_(x.name, 160), contact: old ? old.contact : '', total: tot, paid: r2(tot - due), due: due, date: x.date, refreshed: at, kind: kind });
      });
      var gone = mine.filter(function (r) { return !seen[r.uplId]; });
      if (gone.length > 5) throw new Error('This file is missing ' + gone.length + ' ' + kind + 's the book knows, so it looks like only part of the list. Export it again without any filter. Nothing was changed.');
      var linked = {}; read_('Allocs', JR_ACOLS_).rows.forEach(function (a) { if (a.state !== 'void') linked[a.uplId] = 1; });
      gone.forEach(function (r) { if (linked[r.uplId]) { n.kept++; out.push(r); } else n.dropped++; });
      var day = function (r) { return String(r.date).slice(0, 10); };
      out.sort(function (a, b) { return day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0; });
      var rows = (kind === 'invoice' ? out.concat(rest) : rest.concat(out)).map(function (r) { return C.map(function (c) { return c === 'total' || c === 'paid' || c === 'due' ? r2(r[c]) || 0 : String(r[c] == null ? '' : r[c]).replace(/^=/, ' ='); }); });
      var sh = t.sh, had = sh.getLastRow() - 1, need = rows.length + 1 - sh.getMaxRows(); if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
      var fmt = C.map(function (c) { return c === 'total' || c === 'paid' || c === 'due' ? '0.00' : '@'; });
      sh.getRange(2, 1, rows.length, C.length).setNumberFormats(rows.map(function () { return fmt; })).setValues(rows);
      if (had > rows.length) sh.getRange(rows.length + 2, 1, had - rows.length, C.length).clearContent();
      n.total = out.length; n.open = out.filter(function (r) { return Number(r.due) > 0; }).length; n.due = r2(out.reduce(function (s, r) { return s + Number(r.due); }, 0)); return n;
    });
  }
  return { saveInvoices: saveInvoices, boot: boot, save: save, remove: remove, restore: restore, addLines: addLines, skipLine: skipLine, saveSetting: saveSetting, mark: mark };
})();
var JR_BOOK_PUB_ = ['boot', 'save', 'remove', 'restore', 'addLines', 'skipLine', 'saveSetting', 'mark', 'saveInvoices'];
