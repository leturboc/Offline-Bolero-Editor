/*
 * Bolero Offline Editor — tableurs (sans dépendance, hors ligne)
 * Lecture : .xlsx (Excel, Google Sheets), .ods (LibreOffice Calc), .csv
 * Écriture : .xlsx
 * + conversion "demande intercom" (tableur) <-> configuration Bolero
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- zip
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const s = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function unzip(bytes) {
    let e = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (u32(bytes, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Fichier non reconnu (pas un .xlsx / .ods valide)');
    const n = u16(bytes, e + 10); let p = u32(bytes, e + 16);
    const files = {};
    const td = new TextDecoder();
    for (let k = 0; k < n; k++) {
      if (u32(bytes, p) !== 0x02014b50) throw new Error('Archive endommagée');
      const method = u16(bytes, p + 10), csize = u32(bytes, p + 20), nl = u16(bytes, p + 28), xl = u16(bytes, p + 30), cl = u16(bytes, p + 32), lo = u32(bytes, p + 42);
      const name = td.decode(bytes.subarray(p + 46, p + 46 + nl));
      const ds = lo + 30 + u16(bytes, lo + 26) + u16(bytes, lo + 28);
      const raw = bytes.subarray(ds, ds + csize);
      files[name] = { method, raw };
      p += 46 + nl + xl + cl;
    }
    return {
      has: (name) => name in files,
      async text(name) {
        const f = files[name]; if (!f) return null;
        const data = f.method === 0 ? f.raw : f.method === 8 ? await inflateRaw(f.raw) : null;
        if (!data) throw new Error('Compression non gérée dans ' + name);
        return td.decode(data);
      },
    };
  }
  let CRC_T = null;
  function crc32(b) {
    if (!CRC_T) { CRC_T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0; } }
    let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function zip(entries) { // entries: [[name, string]] (stockés sans compression)
    const te = new TextEncoder(); const parts = []; const central = []; let off = 0;
    const le = (n, size) => { const a = new Uint8Array(size); for (let i = 0; i < size; i++) a[i] = (n >>> (8 * i)) & 0xff; return a; };
    for (const [name, text] of entries) {
      const nb = te.encode(name), data = te.encode(text), crc = crc32(data);
      const common = [le(20, 2), le(0x0800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc, 4), le(data.length, 4), le(data.length, 4), le(nb.length, 2), le(0, 2)];
      const local = [le(0x04034b50, 4), ...common, nb, data];
      central.push([le(0x02014b50, 4), le(20, 2), ...common, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4), nb]);
      for (const x of local) { parts.push(x); off += x.length; }
    }
    let cdSize = 0; const cdOff = off;
    for (const c of central) for (const x of c) { parts.push(x); cdSize += x.length; }
    parts.push(le(0x06054b50, 4), le(0, 2), le(0, 2), le(entries.length, 2), le(entries.length, 2), le(cdSize, 4), le(cdOff, 4), le(0, 2));
    const total = parts.reduce((s, x) => s + x.length, 0); const out = new Uint8Array(total); let q = 0;
    for (const x of parts) { out.set(x, q); q += x.length; }
    return out;
  }

  // ---------------------------------------------------------------- XML minimal
  const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    const l = e.toLowerCase();
    if (l[0] === '#') return String.fromCodePoint(l[1] === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[l];
  });
  const xesc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  const attr = (tag, name) => { const m = new RegExp('\\b' + name + '="([^"]*)"').exec(tag); return m ? unxml(m[1]) : null; };
  const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const colName = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

  // ---------------------------------------------------------------- lecture
  async function readXlsx(bytes) {
    const z = await unzip(bytes);
    const wb = await z.text('xl/workbook.xml'); if (!wb) throw new Error('Classeur Excel introuvable');
    const rels = (await z.text('xl/_rels/workbook.xml.rels')) || '';
    const relMap = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) relMap[attr(m[0], 'Id')] = attr(m[0], 'Target');
    const ss = []; const sst = await z.text('xl/sharedStrings.xml');
    if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) ss.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unxml(x[1])).join(''));
    const sheets = [];
    for (const m of wb.matchAll(/<sheet\b[^>]*\/?>/g)) {
      const name = attr(m[0], 'name'), rid = attr(m[0], 'r:id');
      let target = relMap[rid] || ''; target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
      const xml = await z.text('xl/' + target); if (!xml) continue;
      const rows = [];
      for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
        const r = (+attr('<x ' + rm[1] + '>', 'r') || rows.length + 1) - 1; const row = [];
        for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const a = '<c ' + cm[1] + '>', ref = attr(a, 'r'), t = attr(a, 't'), body = cm[2] || '';
          let v = '';
          if (t === 'inlineStr') v = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unxml(x[1])).join('');
          else { const vm = /<v>([\s\S]*?)<\/v>/.exec(body); v = vm ? unxml(vm[1]) : ''; if (t === 's') v = ss[+v] ?? ''; else if (t === 'b') v = v === '1' ? 'oui' : 'non'; }
          row[ref ? colIndex(ref) : row.length] = v;
        }
        rows[r] = Array.from(row, (x) => x ?? '');
      }
      sheets.push({ name, rows: Array.from(rows, (x) => x || []) });
    }
    return sheets;
  }
  async function readOds(bytes) {
    const z = await unzip(bytes);
    const xml = await z.text('content.xml'); if (!xml) throw new Error('Classeur LibreOffice introuvable');
    const sheets = [];
    for (const tm of xml.matchAll(/<table:table\b([^>]*)>([\s\S]*?)<\/table:table>/g)) {
      const name = attr('<x ' + tm[1] + '>', 'table:name'); const rows = [];
      for (const rm of tm[2].matchAll(/<table:table-row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:table-row>)/g)) {
        const rrep = Math.min(+attr('<x ' + rm[1] + '>', 'table:number-rows-repeated') || 1, 1000); const row = [];
        for (const cm of (rm[2] || '').matchAll(/<table:(?:covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g)) {
          const a = '<x ' + cm[1] + '>'; const rep = Math.min(+attr(a, 'table:number-columns-repeated') || 1, 200);
          let v = '';
          const paras = [...(cm[2] || '').matchAll(/<text:p\b[^>]*>([\s\S]*?)<\/text:p>|<text:p\b[^>]*\/>/g)].map((p) => unxml((p[1] || '').replace(/<text:s\b[^>]*c="(\d+)"[^>]*\/>/g, (m, c) => ' '.repeat(+c)).replace(/<text:s\b[^>]*\/>/g, ' ').replace(/<text:tab\/>/g, '\t').replace(/<[^>]+>/g, '')));
          v = paras.join('\n');
          if (!v) { const ov = attr(a, 'office:value') ?? attr(a, 'office:boolean-value') ?? attr(a, 'office:string-value'); if (ov != null) v = ov; }
          for (let k = 0; k < rep; k++) row.push(v);
        }
        while (row.length && row[row.length - 1] === '') row.pop();
        for (let k = 0; k < rrep; k++) rows.push(row.slice());
      }
      while (rows.length && !rows[rows.length - 1].length) rows.pop();
      sheets.push({ name, rows });
    }
    return sheets;
  }
  function readCsv(text, name = 'CSV') {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
    const count = (c) => (first.match(new RegExp(c === '\t' ? '\t' : '\\' + c, 'g')) || []).length;
    const sep = [';', ',', '\t'].sort((a, b) => count(b) - count(a))[0];
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
      if (ch === '"') q = true;
      else if (ch === sep) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return [{ name, rows }];
  }
  async function readSpreadsheet(bytes, fileName = '') {
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) { // %PDF
      const P = (typeof PdfTable !== 'undefined' && PdfTable) || (typeof require === 'function' ? require('./pdf-table.js') : null);
      if (!P) throw new Error('Lecture PDF indisponible');
      return P.read(bytes);
    }
    if (ext === 'csv' || ext === 'txt' || ext === 'tsv') return readCsv(new TextDecoder().decode(bytes), fileName);
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('Format non reconnu : utilise .xlsx, .ods, .csv ou .pdf');
    const z = await unzip(bytes);
    if (z.has('xl/workbook.xml')) return readXlsx(bytes);
    if (z.has('content.xml')) return readOds(bytes);
    throw new Error('Classeur non reconnu : utilise .xlsx, .ods ou .csv');
  }

  // ---------------------------------------------------------------- écriture .xlsx
  function writeXlsx(sheets) { // sheets: [{name, rows:[[...]], widths:[...], header:true}]
    const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const files = [];
    files.push(['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>']);
    files.push(['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
    files.push(['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${NS}" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${xesc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`]);
    files.push(['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`]);
    files.push(['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${NS}"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2F74DB"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
    sheets.forEach((s, i) => {
      const cols = (s.widths || []).map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('');
      const data = s.rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => {
        if (v === '' || v == null) return '';
        const ref = colName(c) + (r + 1); const st = r === 0 && s.header !== false ? ' s="1"' : (s.italic && s.italic.includes(r) ? ' s="2"' : '');
        return typeof v === 'number' ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
      }).join('')}</row>`).join('');
      const pane = s.header !== false ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
      files.push([`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${NS}">${pane}${cols ? '<cols>' + cols + '</cols>' : ''}<sheetData>${data}</sheetData></worksheet>`]);
    });
    return zip(files);
  }

  // ---------------------------------------------------------------- demande intercom <-> config
  const norm = (s) => String(s ?? '').trim();
  const key = (s) => norm(s).toUpperCase().replace(/\s+/g, ' ');
  const lc = (s) => norm(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const yes = (s, def) => { const v = lc(s); if (!v) return def; return ['oui', 'o', 'yes', 'y', 'x', '1', 'true', 'vrai', 'on', '✓'].includes(v); };
  const FUNC_ALIASES = [ // ordre important (plus long d'abord)
    ['tal', ['talk - always listen', 'talk-always listen', 'talk always listen', 'talk/always listen', 'tal']],
    ['tl', ['talk & listen', 'talk&listen', 'talk and listen', 'talk + listen', 't&l', 'tl']],
    ['beep', ['notification / beep select', 'notification/beep', 'notification', 'beep']],
    ['talk', ['talk', 'parle']],
    ['listen', ['listen', 'ecoute']],
    ['monitor', ['monitor', 'mon']],
    ['reply', ['reply']],
    ['none', ['none', 'aucune', 'vide', '-', '—']],
  ];
  const MODE_ALIASES = { momentary: 0, momentane: 0, latching: 1, verrouille: 1, auto: 2 };
  const SHORT = { tal: 'TAL', tl: 'T&L', talk: 'Talk', listen: 'Listen', monitor: 'Monitor', beep: 'Beep', reply: 'Reply' };
  const DEFAULT_MODE = { tal: 2 };
  function parseKeyCell(text) {
    let t = norm(text); if (!t) return { fid: 'none' };
    if (/^\(?conserv/i.test(t)) return { keep: true };
    let mode = null;
    const mm = /\(([^)]*)\)\s*$/.exec(t);
    if (mm && lc(mm[1]) in MODE_ALIASES) { mode = MODE_ALIASES[lc(mm[1])]; t = t.slice(0, mm.index).trim(); }
    const l = lc(t);
    for (const [fid, al] of FUNC_ALIASES) for (const a of al) {
      if (l === a || l.startsWith(a + ' ') || l.startsWith(a + ':') || l.startsWith(a + '›') || l.startsWith(a + '>') || l.startsWith(a + '→') || l.startsWith(a + '-') && fid !== 'none') {
        const dest = t.slice(a.length).replace(/^[\s:›>→\-]+/, '').trim();
        return { fid, dest, mode };
      }
    }
    // pas de fonction écrite : le nom seul (« Show Call ») -> fonction choisie selon la destination
    if (/[a-z0-9]/i.test(t) && t.length <= 40) return { fid: 'auto', dest: t, mode };
    return { error: 'fonction non reconnue' };
  }
  // en-têtes acceptés pour la touche n (Key 1, Touche 1, Bouton 1, K1, Key A…)
  const KEY_HDR = (n) => { const L = 'abcdef'[n - 1]; return ['key ' + n, 'key' + n, 'touche ' + n, 'touche' + n, 'bouton ' + n, 'btn ' + n, 'k' + n, 'key ' + L, 'touche ' + L]; };
  // reconnaît le rôle d'un tableau d'après sa ligne d'en-tête
  function classify(header, sheetName) {
    const h = header.map(lc); const has = (x) => h.some((c) => c === x || c.startsWith(x));
    const sn = lc(sheetName);
    if (KEY_HDR(1).some((x) => has(x))) return 'profiles';
    if (has('pair') || has('paire')) return 'nsa';
    if (has('show on reply') || has('enabled') || has('actif') || (h[0] && (h[0].startsWith('partyline') || h[0] === 'pl')) || sn.startsWith('partyline')) return 'partylines';
    if ((has('id') || has('user id')) && has('profile') || has('serial') || sn.startsWith('beltpack') || sn.includes('appairage')) return 'beltpacks';
    if (h[0] && (h[0].startsWith('reseau') || h[0].startsWith('network'))) return 'network';
    return null;
  }
  // découpe chaque feuille en blocs (séparés par des lignes vides) et range les lignes par rôle
  function requestFromSheets(sheets) {
    const req = { network: null, partylines: [], profiles: [], nsa: [], beltpacks: [], ignored: [] };
    for (const sh of sheets) {
      let i = 0; const rows = sh.rows.map((r) => (r || []).map(norm));
      while (i < rows.length) {
        while (i < rows.length && !rows[i].some(Boolean)) i++;
        if (i >= rows.length) break;
        const header = rows[i]; const role = classify(header, sh.name); const start = i; i++;
        const body = []; while (i < rows.length && rows[i].some(Boolean)) { body.push({ row: rows[i], line: i + 1 }); i++; }
        if (!role) { if (!/lisez|read ?me|aide|legend/i.test(sh.name)) req.ignored.push(`${sh.name} (ligne ${start + 1})`); continue; }
        const col = (...names) => header.findIndex((c) => names.some((n) => lc(c) === n || lc(c).startsWith(n)));
        const ref = (line) => `${sh.name}, ligne ${line}`;
        if (role === 'network') { const v = header[1] || (body[0] && body[0].row[1]); if (v) req.network = { name: v }; continue; }
        if (role === 'partylines') {
          const cN = Math.max(0, col('name', 'nom', 'partyline')), cE = col('enabled', 'active', 'actif'), cR = col('show on reply', 'reply');
          body.forEach(({ row, line }) => { if (row[cN]) req.partylines.push({ name: row[cN], enabled: cE >= 0 ? yes(row[cE], true) : true, showOnReply: cR >= 0 ? yes(row[cR], true) : true, ref: ref(line) }); });
        } else if (role === 'profiles') {
          const cN = Math.max(0, col('profile', 'profil', 'name', 'nom')), cB = col('name (bp)', 'nom (bp)', 'nom des bp', 'bp name');
          const kc = [1, 2, 3, 4, 5, 6].map((k) => col(...KEY_HDR(k))); const cR = col('reply');
          body.forEach(({ row, line }) => { if (row[cN]) req.profiles.push({ name: row[cN], bpName: cB >= 0 ? row[cB] : '', keys: kc.map((c) => (c >= 0 ? row[c] || '' : '')), reply: cR >= 0 ? row[cR] : null, ref: ref(line), cols: kc.map((c) => (c >= 0 ? colName(c) : '')) }); });
        } else if (role === 'nsa') {
          const cN = Math.max(0, col('nsa', 'io device', 'config')), cIp = col('multicast'), cP = col('pair', 'paire'), cT = col('type', 'mode');
          const cA = col('name', 'nom', 'input name', 'nom entree'), cB = col('output name', 'nom sortie', 'name 2', 'nom 2', 'name (output)');
          let last = '';
          body.forEach(({ row, line }) => {
            const n = row[cN] || last; last = n; if (!n) return;
            req.nsa.push({ name: n, ip: cIp >= 0 ? row[cIp] : '', pair: cP >= 0 ? parseInt(row[cP], 10) : NaN, type: cT >= 0 ? row[cT] : '', nameA: cA >= 0 && cA !== cN ? row[cA] : '', nameB: cB >= 0 && cB !== cA ? row[cB] : '', ref: ref(line) });
          });
        } else if (role === 'beltpacks') {
          const cN = Math.max(0, col('name', 'nom', 'personne', 'poste')), cI = col('id', 'user id'), cP = col('profile', 'profil'), cS = col('serial', 'id materiel', 'numero de serie'), cNo = col('note', 'commentaire');
          body.forEach(({ row, line }) => { if (row[cN] || (cI >= 0 && row[cI])) req.beltpacks.push({ name: row[cN] || '', uid: cI >= 0 && row[cI] !== '' ? parseInt(row[cI], 10) : '', profile: cP >= 0 ? row[cP] : '', serial: cS >= 0 ? row[cS] : '', note: cNo >= 0 ? row[cNo] : '', ref: ref(line) }); });
        }
      }
    }
    return req;
  }
  const PAIR_ALIASES = [[1, ['4-wire split', '4 wire split', '4w split', 'split']], [2, ['4-wire', '4 wire', '4w', '4fils', '4 fils']], [3, ['input only', 'input', 'entree']], [4, ['output only', 'output', 'sortie']], [0, ['unused', 'aucun', 'off', '']]];
  const pairMode = (t) => { const l = lc(t); for (const [m, al] of PAIR_ALIASES) if (al.some((a) => l === a || (a && l.startsWith(a)))) return m; return -1; };

  // applique une demande à la configuration (crée ou met à jour, ne supprime rien)
  function applyRequest(C, cfg, req) {
    const rep = { created: [], updated: [], errors: [], plan: [] };
    const err = (ref, msg) => rep.errors.push(ref + ' : ' + msg);
    if (req.network && req.network.name && cfg.network) { if (cfg.network.name !== req.network.name) { cfg.network.name = req.network.name.slice(0, 32); rep.updated.push('Nom du réseau'); } }
    // Partylines
    if (req.partylines.length && !cfg.partylines) err('Partylines', 'partie du fichier non lisible');
    else for (const p of req.partylines) {
      let pl = cfg.partylines.list.find((x) => key(x.name) === key(p.name));
      if (!pl) { if (cfg.partylines.list.length >= 12) { err(p.ref, `« ${p.name} » : maximum 12 Partylines`); continue; } pl = C.addPartyline(cfg, p.name.slice(0, 32)); rep.created.push('Partyline ' + pl.name); }
      else if (pl.enabled !== (p.enabled ? 1 : 0) || pl.showOnReply !== (p.showOnReply ? 1 : 0)) rep.updated.push('Partyline ' + pl.name);
      pl.enabled = p.enabled ? 1 : 0; pl.showOnReply = p.showOnReply ? 1 : 0;
    }
    // NSA
    const nsaOk = cfg.io && cfg.audio && cfg.triggers;
    const byName = new Map();
    for (const r of req.nsa) {
      if (!nsaOk) { err(r.ref, 'IO Devices non lisibles dans ce fichier'); continue; }
      let e = byName.get(key(r.name)) || cfg.io.list.find((x) => key(x.name) === key(r.name));
      if (!e) { e = C.addIoDevice(cfg, r.name.slice(0, 24)); rep.created.push('NSA ' + e.name); }
      else if (!byName.has(key(r.name))) rep.updated.push('NSA ' + e.name);
      byName.set(key(r.name), e);
      if (r.ip) { try { C.setIoMulticast(cfg, e.id, r.ip); } catch (x) { err(r.ref, x.message); } }
      if (!isNaN(r.pair)) {
        if (r.pair < 1 || r.pair > e.pairs.length) { err(r.ref, `Pair ${r.pair} : doit être entre 1 et ${e.pairs.length}`); continue; }
        const m = pairMode(r.type); if (m < 0) { err(r.ref, `type « ${r.type} » inconnu (4-Wire, 4-Wire split, Input only, Output only, Unused)`); continue; }
        const idx = r.pair - 1;
        if (e.pairs[idx].mode !== m) C.setPairMode(cfg, e.id, idx, m);
        const ch = cfg.audio.list.filter((c) => c.dev === e.id && c.ch === idx);
        const setN = (type, v) => { const c = ch.find((x) => x.type === type); if (c && v) c.name = v.slice(0, 24); };
        if (m === 1) { setN(5, r.nameA); setN(6, r.nameB || r.nameA); } else if (m === 2) setN(3, r.nameA); else if (m === 3) setN(5, r.nameA); else if (m === 4) setN(6, r.nameA || r.nameB);
      }
    }
    // Profils
    const plId = (name) => { const p = cfg.partylines && cfg.partylines.list.find((x) => key(x.name) === key(name)); return p ? p.id : null; };
    const findDest = (fid, name) => {
      if (!name) return null; const K = key(name);
      const pl = plId(name); if (pl != null) return { type: 2, id: pl };
      const ac = (cfg.audio ? cfg.audio.list : []).filter((c) => key(c.name) === K);
      const pref = fid === 'listen' || fid === 'monitor' ? [5, 3, 6] : [6, 3, 5];
      for (const t of pref) { const c = ac.find((x) => x.type === t); if (c) return { type: t, id: (c.dev << 8) | c.ch }; }
      const bp = (cfg.beltpacks ? cfg.beltpacks.list : []).find((b) => key(b.name) === K); if (bp) return { type: 1, id: bp.slot };
      return null;
    };
    // canaux NSA qui sortent une partyline en permanence (onglet Always-On du canal : Listen › partyline)
    for (const r of req.nsa) {
      if (!Array.isArray(r.alwaysOn) || isNaN(r.pair)) continue;
      const io = (cfg.io ? cfg.io.list : []).find((x) => key(x.name) === key(r.name)); if (!io) continue;
      const out = (cfg.audio ? cfg.audio.list : []).filter((c) => c.dev === io.id && c.ch === r.pair - 1 && (c.type === 6 || c.type === 3));
      if (!out.length) { if (r.alwaysOn.length) err(r.ref, 'écoute permanente : seulement sur un canal Output ou 4-Wire'); continue; }
      const ds = [];
      for (const name of r.alwaysOn) { const d = findDest('listen', name); if (!d || ![2, 3, 5].includes(d.type)) err(r.ref + ', sortie', `« ${name} » introuvable (partyline, 4-Wire ou Input)`); else ds.push(d); }
      for (const c of out) {
        const cur = C.channelAlwaysOn(cfg, c); if (!cur) { err(r.ref, `canal « ${c.name} » : réglages non lisibles`); continue; }
        if (cur.length === ds.length && cur.every((d, j) => d.type === ds[j].type && d.id === ds[j].id)) continue;
        C.setChannelAlwaysOn(cfg, c, ds); c.ts = C.nowTs(); rep.updated.push('Canal ' + c.name);
      }
    }
    const allowed = { tal: [2], talk: [1, 2, 3, 6], tl: [1, 2, 3], listen: [1, 2, 3, 5], monitor: [1, 2, 3, 5] };
    if (req.profiles.length && !cfg.profiles) err('Profiles', 'partie du fichier non lisible');
    else for (const r of req.profiles) {
      let p = cfg.profiles.list.find((x) => key(x.name) === key(r.name));
      if (p && !p.ok) { err(r.ref, `profil « ${p.name} » non modifiable (contenu non reconnu)`); continue; }
      const isNew = !p;
      if (!p) { p = C.addProfile(cfg, r.name.slice(0, 24), 0); rep.created.push('Profil ' + p.name); }
      const bpNameChanged = !!r.bpName && p.bpName !== r.bpName.slice(0, 24);
      if (bpNameChanged) p.bpName = r.bpName.slice(0, 24);
      const keys = JSON.parse(JSON.stringify(p.keys));
      const cells = r.keys.concat(r.reply == null ? [null] : [r.reply]);
      cells.forEach((cell, i) => {
        if (cell == null) return;
        const where = `${r.ref}, ${i === 6 ? 'Reply' : 'Key ' + (i + 1)}`;
        const k = parseKeyCell(cell);
        if (k.keep) return;
        if (k.error) { err(where, `« ${cell} » : ${k.error}`); return; }
        if (k.fid === 'none') { keys[i] = { func: 0, mode: 0, prio: 0, group: 0, action: 1, dests: [{ type: 0, id: 0 }] }; return; }
        if (k.fid === 'reply' || k.fid === 'beep') { keys[i] = { func: C.funcCode(cfg, k.fid), mode: k.mode ?? 0, prio: 0, group: 0, action: 1, dests: [{ type: 0, id: 0 }] }; return; }
        if (i === 6) { err(where, 'la touche Reply n\'accepte que Reply ou None'); return; }
        if (!k.dest) { err(where, `« ${cell} » : destination manquante`); return; }
        let d = findDest(k.fid === 'auto' ? 'tal' : k.fid, k.dest);
        // destination inconnue : on crée la partyline (le client l'a citée sans la déclarer)
        const canPL = k.fid === 'auto' || allowed[k.fid].includes(2);
        if (!d && cfg.partylines && canPL) {
          if (cfg.partylines.list.length >= 12) { err(where, `« ${k.dest} » introuvable, et plus de partyline disponible (12 max)`); return; }
          const pl = C.addPartyline(cfg, k.dest.slice(0, 24)); rep.created.push('Partyline ' + pl.name + ' (citée dans ' + where + ')'); d = { type: 2, id: pl.id };
        }
        if (!d) { err(where, `destination « ${k.dest} » introuvable (ni Partyline, ni canal NSA, ni beltpack)`); return; }
        if (k.fid === 'auto') k.fid = d.type === 2 ? 'tal' : d.type === 5 ? 'listen' : d.type === 6 ? 'talk' : 'tl';
        if (!allowed[k.fid].includes(d.type)) { err(where, `${SHORT[k.fid]} n'est pas possible vers ${C.DEST_LABEL[d.type]} « ${k.dest} »`); return; }
        keys[i] = { func: C.funcCode(cfg, k.fid), mode: k.mode ?? DEFAULT_MODE[k.fid] ?? 0, prio: keys[i].prio || 0, group: keys[i].group || 0, action: keys[i].action ?? 1, dests: [d] };
      });
      // profil identique : on n'y touche pas (sinon les réglages propres à chaque beltpack seraient écrasés)
      const same = (a, b) => a.func === b.func && a.mode === b.mode && a.dests.length === b.dests.length && a.dests.every((d, j) => d.type === b.dests[j].type && (d.type === 0 || d.id === b.dests[j].id));
      // écoute permanente (onglet Always-On) : seulement si la demande la précise (modèles)
      let ao = null, aoChanged = false;
      if (Array.isArray(r.alwaysOn)) {
        ao = [];
        for (const name of r.alwaysOn) { const d = findDest('listen', name); if (!d || ![2, 3, 5].includes(d.type)) err(r.ref + ', écoute permanente', `« ${name} » introuvable (partyline, 4-Wire ou Input)`); else ao.push(d); }
        const cur = C.alwaysOnListen(cfg, p);
        if (!cur) { err(r.ref, 'écoute permanente impossible (onglets de fonctions non lisibles)'); ao = null; }
        else aoChanged = cur.length !== ao.length || cur.some((d, j) => d.type !== ao[j].type || d.id !== ao[j].id);
      }
      const changed = keys.some((k, i) => !same(k, p.keys[i]));
      if (!changed && !bpNameChanged && !isNew && !aoChanged) continue;
      if (!isNew) rep.updated.push('Profil ' + p.name);
      C.setKeys(cfg, p, keys); if (ao) C.setAlwaysOnListen(cfg, p, ao); p.ts = C.nowTs(); C.propagateProfile(cfg, p);
    }
    // Beltpacks : plan d'appairage (+ mise à jour des beltpacks déjà enregistrés, reconnus par leur numéro de série)
    for (const r of req.beltpacks) {
      if (r.profile && cfg.profiles && !cfg.profiles.list.some((p) => key(p.name) === key(r.profile))) err(r.ref, `profil « ${r.profile} » introuvable`);
      if (r.uid !== '' && (isNaN(r.uid) || r.uid < 0 || r.uid > 999)) err(r.ref, 'ID entre 0 et 999');
      const ser = norm(r.serial).toUpperCase().replace(/[^0-9A-F]/g, '');
      const bp = ser && cfg.beltpacks && cfg.beltpacks.list.find((b) => C.hex(b.dev).slice(8, 14).toUpperCase() === ser);
      if (bp) {
        let ch = false;
        if (r.name && bp.name !== r.name.slice(0, 24)) { bp.name = r.name.slice(0, 24); ch = true; }
        if (r.uid !== '' && !isNaN(r.uid) && bp.uid !== r.uid) { bp.uid = r.uid; ch = true; }
        const pr = r.profile && cfg.profiles && cfg.profiles.list.find((p) => key(p.name) === key(r.profile));
        if (pr && pr.id !== bp.profile) { C.applyProfileToBeltpack(cfg, bp, pr.id); ch = true; }
        if (ch) rep.updated.push('Beltpack ' + bp.name);
      }
      rep.plan.push({ name: r.name, uid: r.uid, profile: r.profile ? ((cfg.profiles && cfg.profiles.list.find((p) => key(p.name) === key(r.profile))) || { name: r.profile }).name : '', serial: ser, note: r.note || '' });
    }
    return rep;
  }

  // config -> classeur (même format que l'import : export, modification dans le tableur, réimport)
  function sheetsFromConfig(C, cfg, plan = []) {
    const L = (k) => (cfg[k] ? cfg[k].list : []);
    const cellOf = (k) => {
      const fi = C.funcInfo(cfg, k.func);
      if (fi.id === 'none') return '';
      if (fi.raw || !SHORT[fi.id]) return '(conservé) ' + C.keyText(cfg, k);
      const dest = k.dests.filter((d) => d.type).map((d) => C.destName(cfg, d)).join(', ');
      const def = DEFAULT_MODE[fi.id] ?? 0;
      return SHORT[fi.id] + (dest ? ' ' + dest : '') + (k.mode !== def && C.KEY_MODES[k.mode] ? ' (' + C.KEY_MODES[k.mode] + ')' : '');
    };
    const readme = [
      ['Demande intercom Bolero — mode d\'emploi'],
      [''],
      ['Remplis les onglets puis importe le fichier dans Bolero Offline Editor (⚙ › Importer un tableur). Excel, LibreOffice Calc et Google Sheets (Fichier › Télécharger › .xlsx) fonctionnent.'],
      ['L\'import crée ou met à jour (il ne supprime rien). Les noms font le lien entre les onglets : écris-les à l\'identique (majuscules/minuscules indifférentes).'],
      [''],
      ['Onglet Partylines', 'Name, Enabled (oui/non), Show on Reply (oui/non). 12 Partylines maximum.'],
      ['Onglet NSA', 'Une ligne par paire audio : NSA (nom de la config), Multicast IP (facultatif, unique par NSA), Pair (1 à 6), Type, Name, Output Name (seulement pour 4-Wire split).'],
      ['', 'Type : 4-Wire · 4-Wire split · Input only · Output only · Unused'],
      ['Onglet Profiles', 'Une ligne par profil : Profile, Name (BP) = nom de base des beltpacks, Key 1 à Key 6, Reply.'],
      ['', 'Une touche = fonction + destination. Exemples : TAL SON · Talk ORDRE HP · T&L MATRICE · Listen PRGM · Monitor PLATEAU'],
      ['', 'TAL = Talk - Always Listen (Partyline uniquement) · Talk · T&L = Talk & Listen · Listen · Monitor. Case vide = None.'],
      ['', 'Mode facultatif à la fin : (Momentary) · (Latching) · (Auto). Par défaut : Auto pour TAL, Momentary pour le reste.'],
      ['', 'Destination = nom d\'une Partyline, d\'un canal NSA (Name de l\'onglet NSA) ou d\'un beltpack déjà enregistré.'],
      ['', 'Reply : « Reply » ou vide. « (conservé) … » = touche avancée gardée telle quelle.'],
      ['Onglet Beltpacks', 'Plan d\'appairage : Name, ID (0–999), Profile, Serial (facultatif), Note. Un Serial qui correspond à un beltpack déjà enregistré met à jour son nom, son ID et son profil.'],
      ['Onglet Réseau', 'Nom du Network Space (facultatif).'],
    ];
    const pl = [['Name', 'Enabled', 'Show on Reply'], ...L('partylines').map((p) => [p.name, p.enabled ? 'oui' : 'non', p.showOnReply ? 'oui' : 'non'])];
    const pr = [['Profile', 'Name (BP)', 'Key 1', 'Key 2', 'Key 3', 'Key 4', 'Key 5', 'Key 6', 'Reply'], ...L('profiles').filter((p) => p.ok).map((p) => [p.name, p.bpName, ...p.keys.slice(0, 7).map(cellOf)])];
    const nsa = [['NSA', 'Multicast IP', 'Pair', 'Type', 'Name', 'Output Name']];
    for (const n of L('io')) n.pairs.forEach((p, i) => {
      const ch = L('audio').filter((c) => c.dev === n.id && c.ch === i); const nm = (t) => (ch.find((c) => c.type === t) || {}).name || '';
      const a = p.mode === 1 ? nm(5) : p.mode === 2 ? nm(3) : p.mode === 3 ? nm(5) : p.mode === 4 ? nm(6) : '';
      nsa.push([n.name, i === 0 ? C.ipToStr(n.stream1) : '', i + 1, C.PAIR_MODES[p.mode] || '', a, p.mode === 1 ? nm(6) : '']);
    });
    const bpRows = L('beltpacks').map((b) => [b.name, b.uid, ((L('profiles').find((p) => p.id === b.profile)) || {}).name || '', C.hex(b.dev).slice(8, 14).toUpperCase(), 'enregistré']);
    for (const r of plan) if (!bpRows.some((x) => x[0] === r.name && x[1] === r.uid)) bpRows.push([r.name, r.uid === '' ? '' : +r.uid, r.profile || '', r.serial || '', r.note || '']);
    return [
      { name: 'Lisez-moi', rows: readme, widths: [20, 120], header: false, italic: [] },
      { name: 'Réseau', rows: [['Réseau', cfg.network ? cfg.network.name : '']], widths: [16, 30] },
      { name: 'Partylines', rows: pl, widths: [28, 10, 14] },
      { name: 'NSA', rows: nsa, widths: [22, 16, 6, 14, 22, 22] },
      { name: 'Profiles', rows: pr, widths: [22, 12, 24, 24, 24, 24, 24, 24, 10] },
      { name: 'Beltpacks', rows: [['Name', 'ID', 'Profile', 'Serial', 'Note'], ...bpRows], widths: [26, 6, 22, 12, 30] },
    ];
  }

  const api = { unzip, zip, crc32, readXlsx, readOds, readCsv, readSpreadsheet, writeXlsx, parseKeyCell, requestFromSheets, applyRequest, sheetsFromConfig };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SheetIO = api;
})(typeof window !== 'undefined' ? window : globalThis);
