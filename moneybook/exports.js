/* Money book: reads Uploadify's own Excel exports (invoices, purchases) in the browser, without a library. */
var MBExports = (function () {
  var u16 = function (d, i) { return d.getUint16(i, true); }, u32 = function (d, i) { return d.getUint32(i, true); };
  async function unzip(buf) {     // name -> function that gives its text
    var d = new DataView(buf), e = buf.byteLength - 22, o = {};
    while (e >= 0 && u32(d, e) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This isn’t an Excel file from Uploadify.');
    for (var i = 0, p = u32(d, e + 16), n = u16(d, e + 10); i < n; i++) {
      var nl = u16(d, p + 28), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl));
      (function (m, size, at, nm) {
        o[nm] = async function () {
          var s = at + 30 + u16(d, at + 26) + u16(d, at + 28), raw = new Uint8Array(buf, s, size);
          if (m === 0) return new TextDecoder().decode(raw);
          if (m !== 8 || typeof DecompressionStream === 'undefined') throw new Error('This browser can’t open the file. Update it, or try on your computer.');
          return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
        };
      })(u16(d, p + 10), u32(d, p + 20), u32(d, p + 42), name);
      p += 46 + nl + u16(d, p + 30) + u16(d, p + 32);
    }
    return o;
  }
  var xml = function (t) { return new DOMParser().parseFromString(t, 'application/xml'); };
  async function table(z, sheet) {
    var wb = xml(await z['xl/workbook.xml']()), s = [].find.call(wb.getElementsByTagName('sheet'), function (x) { return x.getAttribute('name') === sheet; }); if (!s) return null;
    var id = s.getAttribute('r:id'), rel = [].find.call(xml(await z['xl/_rels/workbook.xml.rels']()).getElementsByTagName('Relationship'), function (x) { return x.getAttribute('Id') === id; });
    var path = rel.getAttribute('Target').replace(/^\//, ''); if (path.indexOf('xl/') !== 0) path = 'xl/' + path;
    var text = function (x) { return [].map.call(x.getElementsByTagName('t'), function (t) { return t.textContent; }).join(''); };
    var str = z['xl/sharedStrings.xml'] ? [].map.call(xml(await z['xl/sharedStrings.xml']()).getElementsByTagName('si'), text) : [];
    var rows = [].map.call(xml(await z[path]()).getElementsByTagName('row'), function (r) {
      var o = {}; [].forEach.call(r.getElementsByTagName('c'), function (c) { var v = c.getElementsByTagName('v')[0], t = c.getAttribute('t'); o[c.getAttribute('r').replace(/\d+/g, '')] = t === 's' ? str[+v.textContent] : t === 'inlineStr' ? text(c) : v ? v.textContent : ''; }); return o; });
    var head = rows.shift() || {}; return rows.map(function (r) { var o = {}; for (var k in head) o[head[k]] = r[k] == null ? '' : r[k]; return o; });
  }
  /* file -> {kind, rows:[{id, no, name, total, due, date}]} */
  async function read(f) {
    var z = await unzip(await f.arrayBuffer()); if (!z['xl/workbook.xml']) throw new Error('This isn’t an Excel file from Uploadify.');
    var kind = 'invoice', t = await table(z, 'Invoices'); if (!t) { kind = 'purchase'; t = await table(z, 'Purchases'); }
    if (!t) throw new Error('This file has no Invoices or Purchases sheet. Use the Export link in Uploadify’s Accounting page.');
    var p = kind === 'invoice' ? 'invoice' : 'intake', who = kind === 'invoice' ? 'customer_name' : 'supplier_name';
    var rows = t.filter(function (r) { return r[p + '_id'] !== '' && r[p + '_type'] === kind; }).map(function (r) {
      var d = /^(\d\d)-(\d\d)-(\d{4})$/.exec(r.created_date_formatted), tot = Number(r.amount_total), due = Number(r.amount_due);
      if (!d || r.amount_total === '' || r.amount_due === '' || !isFinite(tot) || !isFinite(due)) throw new Error('Uploadify changed this file’s layout, so it can’t be read safely. Nothing was changed.');
      return { id: String(r[p + '_id']), no: String(r[p + '_name']).replace(/^(Invoice|Purchase)\s+/i, ''), name: String(r[who]).replace(/\s+/g, ' ').trim(), total: tot, due: due, date: d[3] + '-' + d[1] + '-' + d[2] };
    });
    if (!rows.length) throw new Error('This file has no ' + kind + 's in it.');
    return { kind: kind, rows: rows };
  }
  return { read: read };
})();
