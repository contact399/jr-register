/* Money book: reads bank statement files (CSV through bank.js, PDF here). Same PDF reader as the Register. */
var MBStatements = (function () {
var C = JRReg;
var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
function loadPdfJs(){
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (loadPdfJs.p) return loadPdfJs.p;
  return (loadPdfJs.p = new Promise(function(ok, no){ var s = document.createElement('script'); s.src = PDFJS + 'pdf.min.js';
    s.onload = function(){ window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(window.pdfjsLib); };
    s.onerror = function(){ loadPdfJs.p = null; no(new Error('Couldn’t load the PDF reader. Check the connection and try again.')); }; document.head.appendChild(s); }));
}
function pdfLines(buf){                             // text of every page, rebuilt line by line (left to right)
  return loadPdfJs().then(function(lib){ return lib.getDocument({ data: buf }).promise; }).then(function(doc){
    var pages = []; for (var p = 1; p <= doc.numPages; p++) pages.push(doc.getPage(p).then(function(pg){ return pg.getTextContent(); }));
    return Promise.all(pages).then(function(cs){ var out = [];
      cs.forEach(function(c){ var rows = {};
        c.items.forEach(function(it){ if (!String(it.str).trim()) return; var y = Math.round(it.transform[5] / 2.5); (rows[y] = rows[y] || []).push({ x: it.transform[4], w: it.width || 0, s: it.str }); });
        Object.keys(rows).map(Number).sort(function(a, b){ return b - a; }).forEach(function(y){
          var its = rows[y].sort(function(a, b){ return a.x - b.x; }), line = '', end = null;
          its.forEach(function(it){ line += (end != null && it.x - end > 6 ? '  ' : (end != null && it.x - end > 0.5 ? ' ' : '')) + it.s; end = it.x + it.w; });
          out.push(line.replace(/\s+$/, '')); }); });
      return out; }); });
}
var MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
function longDate(s){ var m = String(s).match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/); if (!m || !MONTHS[m[1].toLowerCase()]) return ''; return m[3] + '-' + ('0' + MONTHS[m[1].toLowerCase()]).slice(-2) + '-' + ('0' + m[2]).slice(-2); }
function readPdfStatement(lines, fileName){
  var out = { format: 'pdf_bank', label: 'Bank statement (PDF)', lines: [], balance: null, problems: [], fileName: fileName }, all = lines.join('\n');
  var bank = /bank of america/i.test(all) ? 'bofa' : /chase|jpmorgan/i.test(all) ? 'chase' : '';
  out.format = 'pdf_' + (bank || 'bank'); out.label = (bank === 'chase' ? 'Chase' : bank === 'bofa' ? 'Bank of America' : 'Bank') + ' statement (PDF)';
  var acc = all.match(/account\s*(?:number|no\.?|#)\s*:?\s*([\dXx*•\- ]{4,30})/i), dg = acc ? acc[1].replace(/[^\d]/g, '') : ''; if (dg.length >= 4) out.last4 = dg.slice(-4);
  var per = all.match(/([A-Z][a-z]+ \d{1,2}, \d{4})\s*(?:through|thru|to|-|–)\s*([A-Z][a-z]+ \d{1,2}, \d{4})/), endD = per ? longDate(per[2]) : '', startD = per ? longDate(per[1]) : '';
  var endY = endD ? +endD.slice(0, 4) : new Date().getFullYear(), endM = endD ? +endD.slice(5, 7) : 12;
  function dateOf(mo, d, y){ return (y ? (y.length === 2 ? 2000 + +y : +y) : (+mo > endM ? endY - 1 : endY)) + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2); }
  var sec = null, money = /\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?-?/g, curL4 = '', seenL4 = {};
  lines.forEach(function(raw){
    var line = raw.trim(), L = line.toLowerCase();
    var an = line.match(/account\s*(?:number|no\.?|#)\s*:?\s*([\dXx*•\- ]{4,30})/i);       // a combined statement starts each account with its number
    if (an) { var d4 = an[1].replace(/[^\d]/g, ''); if (d4.length >= 4) { curL4 = d4.slice(-4); seenL4[curL4] = 1; sec = null; } }
    var eb = line.match(/ending balance\s*(?:on [A-Za-z]+ \d{1,2}, \d{4})?\s*\$?\s*(-?[\d,]+\.\d{2})/i); if (eb && !out.balance) out.balance = { amount: C.num(eb[1]), date: endD };
    if (eb && curL4) (out.balances = out.balances || {})[curL4] = { amount: C.num(eb[1]), date: endD };
    if (/^(deposits and additions|deposits and other (additions|credits)|deposits|other credits|credits|additions)\b/.test(L)) { sec = 'in'; return; }
    if (/^(checks paid|checks\b|withdrawals|other withdrawals|withdrawals and other (subtractions|debits)|electronic withdrawals|atm\s*(&|and)\s*debit|card purchases|debits|other debits|fees|service fees|other subtractions)/.test(L)) { sec = 'out'; return; }
    if (/^transaction detail/.test(L)) { sec = 'sign'; return; }
    if (/^daily (ending |ledger )?balance|^service charge summary|^overdraft|^interest/.test(L)) { sec = null; return; }
    if (!sec || /^total\b|beginning balance|ending balance|^date\b/.test(L)) return;
    var cks = sec === 'out' && C.checkRow(line);
    if (cks) { cks.forEach(function(k){ out.lines.push({ date: dateOf(k.date[0], k.date[1], k.date[2]), amount: -k.amount, description: 'Check #' + k.no, bankType: '', checkNo: k.no, acctL4: curL4 }); }); return; }
    var m = line.match(/^(?:(\d{3,7})\s+[\^*]?\s*)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(.*)$/); if (!m) return;
    var toks = [], t; money.lastIndex = 0; while ((t = money.exec(m[5]))) toks.push({ s: t[0], i: t.index });
    if (!toks.length) return;
    var amtTok = sec === 'sign' && toks.length >= 2 ? toks[toks.length - 2] : toks[toks.length === 1 ? 0 : (sec === 'sign' ? toks.length - 2 : toks.length - 1)];
    if (sec !== 'sign' && toks.length >= 2 && bank === 'chase') amtTok = toks[toks.length - 1];
    var v = C.num(amtTok.s.replace(/[$()]/g, '').replace(/-$/, '')), neg = /^\(|^-|-$/.test(amtTok.s); if (!isFinite(v)) return; v = Math.abs(v);
    var desc = m[5].slice(0, toks[0].i).replace(/\s+/g, ' ').trim();
    out.lines.push({ date: dateOf(m[2], m[3], m[4]), amount: sec === 'in' ? (neg ? -v : v) : sec === 'out' ? -v : (neg ? -v : v),
      description: (m[1] ? 'Check #' + m[1] + (desc ? ' ' + desc : '') : desc), bankType: '', checkNo: m[1] || '', acctL4: curL4 });
  });
  if (startD) out.period = [startD, endD];
  out.accountsL4 = Object.keys(seenL4);
  if (!out.lines.length) out.problems.push(lines.join('').trim().length < 40 ? 'This PDF has no readable text (it’s probably a scan). Download the CSV, or the statement PDF from the bank’s website.' : 'Couldn’t find transactions in this PDF. Send Claude the file so the reader can be taught this layout, or use the CSV.');
  return out;
}

/* file -> Promise of { fileName, label, lines:[{date, amount, description, checkNo, acctL4}], balance, last4, accountsL4, problems } */
function read(f){
  return new Promise(function(ok){
    var rd = new FileReader(), pdf = /\.pdf$/i.test(f.name) || /pdf/.test(f.type), bad = function(e){ ok({ fileName: f.name, lines: [], label: 'File', problems: [(e && e.message) || 'Couldn’t open this file.'] }); };
    rd.onerror = bad;
    rd.onload = function(){
      if (!pdf) { try { ok(C.readFile(String(rd.result), f.name)); } catch (e) { bad(e); } return; }
      pdfLines(new Uint8Array(rd.result)).then(function(ls){ var o = readPdfStatement(ls, f.name); o.pdf = true; ok(o); }).catch(bad);
    };
    if (pdf) rd.readAsArrayBuffer(f); else rd.readAsText(f);
  });
}
return { read: read, parsePdfText: readPdfStatement };
})();
