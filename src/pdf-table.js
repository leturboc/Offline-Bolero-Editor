/* Lecture des tableaux d'un PDF (tableur exporté en PDF), hors ligne, sans dépendance.
 * Extrait les textes et leur position (polices Type0/Identity-H, TrueType, Type1, ToUnicode),
 * puis reconstitue lignes et colonnes. Un PDF scanné (image) n'a pas de texte : il n'est pas lisible ici.
 * read(bytes) -> [{ name: 'PDF p1', rows: [[...]] }, ...]
 */
(function (root) {
  'use strict';
  const latin1 = (u8, a = 0, b = u8.length) => { let s = ''; for (let i = a; i < b; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(b, i + 8192))); return s; };

  async function inflate(u8) {
    // zlib (FlateDecode) ; on tolère une fin tronquée
    const ds = new DecompressionStream('deflate');
    const w = ds.writable.getWriter(); w.write(u8).catch(() => {}); w.close().catch(() => {});
    const r = ds.readable.getReader(); const parts = []; let n = 0;
    try { for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); n += value.length; } } catch (e) { if (!n) throw e; }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
  }

  // ---------------------------------------------------------------- lexique PDF
  const WS = /[\x00\t\n\f\r ]/, DELIM = /[()<>[\]{}/%]/;
  class Lexer {
    constructor(s, p = 0) { this.s = s; this.p = p; }
    skip() { const s = this.s; for (;;) { while (this.p < s.length && WS.test(s[this.p])) this.p++; if (s[this.p] === '%') { while (this.p < s.length && s[this.p] !== '\n' && s[this.p] !== '\r') this.p++; } else return; } }
    // renvoie {t:'num'|'name'|'str'|'hex'|'arr'|'dict'|'op'|'ref'|'eof', v}
    next() {
      this.skip(); const s = this.s; if (this.p >= s.length) return { t: 'eof' };
      const c = s[this.p];
      if (c === '/') { let j = this.p + 1; while (j < s.length && !WS.test(s[j]) && !DELIM.test(s[j])) j++; const v = s.slice(this.p + 1, j).replace(/#([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))); this.p = j; return { t: 'name', v }; }
      if (c === '(') { this.p++; let depth = 1, out = ''; while (this.p < s.length) { const ch = s[this.p++]; if (ch === '\\') { const e = s[this.p++]; const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }; if (e in map) out += map[e]; else if (/[0-7]/.test(e)) { let o = e; while (o.length < 3 && /[0-7]/.test(s[this.p])) o += s[this.p++]; out += String.fromCharCode(parseInt(o, 8) & 255); } else if (e === '\r') { if (s[this.p] === '\n') this.p++; } else if (e !== '\n') out += e; } else if (ch === '(') { depth++; out += ch; } else if (ch === ')') { if (--depth === 0) break; out += ch; } else out += ch; } return { t: 'str', v: out }; }
      if (c === '<' && s[this.p + 1] === '<') { this.p += 2; const d = {}; for (;;) { this.skip(); if (s[this.p] === '>' && s[this.p + 1] === '>') { this.p += 2; break; } const k = this.next(); if (k.t === 'eof') break; if (k.t !== 'name') continue; d[k.v] = this.value(); } return { t: 'dict', v: d }; }
      if (c === '<') { const j = s.indexOf('>', this.p); const h = s.slice(this.p + 1, j).replace(/\s+/g, ''); this.p = j + 1; let out = ''; for (let i = 0; i < h.length; i += 2) out += String.fromCharCode(parseInt((h[i] + (h[i + 1] || '0')), 16)); return { t: 'str', v: out, hex: true }; }
      if (c === '[') { this.p++; const a = []; for (;;) { this.skip(); if (s[this.p] === ']') { this.p++; break; } if (this.p >= s.length) break; a.push(this.value()); } return { t: 'arr', v: a }; }
      if (c === ']' || c === '>' || c === ')' || c === '{' || c === '}') { this.p++; return this.next(); }
      let j = this.p; while (j < s.length && !WS.test(s[j]) && !DELIM.test(s[j])) j++;
      const w = s.slice(this.p, j); this.p = j;
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) return { t: 'num', v: parseFloat(w) };
      return { t: 'op', v: w };
    }
    // valeur avec références « n g R »
    value() {
      const a = this.next();
      if (a.t === 'num' && Number.isInteger(a.v)) {
        const save = this.p; const b = this.next();
        if (b.t === 'num' && Number.isInteger(b.v)) { const c = this.next(); if (c.t === 'op' && c.v === 'R') return { t: 'ref', v: a.v }; }
        this.p = save;
      }
      return a;
    }
  }
  const plain = (x) => {
    if (!x) return x;
    if (x.t === 'dict') { const o = { __dict: true }; for (const k in x.v) o[k] = plain(x.v[k]); return o; }
    if (x.t === 'arr') return x.v.map(plain);
    if (x.t === 'ref') return { __ref: x.v };
    if (x.t === 'op') return x.v === 'true' ? true : x.v === 'false' ? false : x.v === 'null' ? null : x.v;
    return x.t === 'name' ? '/' + x.v : x.v;
  };

  // ---------------------------------------------------------------- objets
  async function loadObjects(u8) {
    const s = latin1(u8); const objs = new Map();
    const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
    while ((m = re.exec(s))) {
      const num = +m[1]; const lx = new Lexer(s, re.lastIndex);
      let val; try { val = plain(lx.value()); } catch (e) { continue; }
      const o = { val };
      lx.skip();
      if (s.startsWith('stream', lx.p)) {
        let a = lx.p + 6; if (s[a] === '\r') a++; if (s[a] === '\n') a++;
        let len = val && typeof val.Length === 'number' ? val.Length : -1;
        let b = len >= 0 && s.startsWith('endstream', skipWs(s, a + len)) ? a + len : s.indexOf('endstream', a);
        if (b < 0) b = s.length;
        o.raw = u8.subarray(a, b); re.lastIndex = b;
      }
      objs.set(num, o); // la dernière définition l'emporte (mises à jour incrémentales)
    }
    // flux d'objets (PDF 1.5+)
    for (const [, o] of [...objs]) {
      if (!o.raw || !o.val || o.val.Type !== '/ObjStm') continue;
      try {
        const data = latin1(await decodeStream(objs, o)); const n = o.val.N, first = o.val.First;
        const lx = new Lexer(data); const idx = [];
        for (let i = 0; i < n; i++) idx.push([lx.next().v, lx.next().v]);
        for (const [num, off] of idx) if (!objs.has(num)) { const l2 = new Lexer(data, first + off); objs.set(num, { val: plain(l2.value()) }); }
      } catch (e) { /* ignoré */ }
    }
    return objs;
  }
  const skipWs = (s, p) => { while (p < s.length && WS.test(s[p])) p++; return p; };
  const deref = (objs, v) => { let n = 0; while (v && v.__ref != null && n++ < 20) { const o = objs.get(v.__ref); v = o ? o.val : null; } return v; };
  async function decodeStream(objs, o) {
    if (o.dec) return o.dec;
    let f = deref(objs, o.val && o.val.Filter); if (!Array.isArray(f)) f = f ? [f] : [];
    let d = o.raw;
    for (const x of f) { if (x === '/FlateDecode' || x === '/Fl') d = await inflate(d); else throw new Error('filtre non géré ' + x); }
    o.dec = d; return d;
  }
  const objOf = (objs, v) => (v && v.__ref != null ? objs.get(v.__ref) : null);

  // ---------------------------------------------------------------- polices
  const WIN = (() => { const m = {}; const hi = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'; for (let i = 0; i < 32; i++) m[0x80 + i] = hi[i]; return m; })();
  const GLYPH = { space: ' ', hyphen: '-', period: '.', comma: ',', colon: ':', semicolon: ';', slash: '/', parenleft: '(', parenright: ')', ampersand: '&', quotesingle: "'", quoteright: '’', underscore: '_', question: '?', exclam: '!', plus: '+', equal: '=', numbersign: '#', at: '@', eacute: 'é', egrave: 'è', ecircumflex: 'ê', agrave: 'à', acircumflex: 'â', ccedilla: 'ç', ocircumflex: 'ô', ugrave: 'ù', ucircumflex: 'û', idieresis: 'ï', icircumflex: 'î', Eacute: 'É', Egrave: 'È', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
  async function loadFont(objs, ref) {
    const f = deref(objs, ref) || {};
    const font = { two: false, map: null, widths: {}, dw: 1000, enc: {} };
    if (f.Subtype === '/Type0') {
      font.two = true; font.dw = 1000;
      const df = deref(objs, (deref(objs, f.DescendantFonts) || [])[0]) || {};
      if (typeof df.DW === 'number') font.dw = df.DW;
      const W = deref(objs, df.W) || [];
      for (let i = 0; i < W.length;) {
        const a = W[i], b = deref(objs, W[i + 1]);
        if (Array.isArray(b)) { b.forEach((w, k) => { font.widths[a + k] = w; }); i += 2; } else { for (let c = a; c <= b; c++) font.widths[c] = W[i + 2]; i += 3; }
      }
    } else {
      font.dw = 500;
      const fc = f.FirstChar || 0; const ws = deref(objs, f.Widths) || [];
      ws.forEach((w, k) => { font.widths[fc + k] = deref(objs, w); });
      const enc = deref(objs, f.Encoding);
      if (enc && enc.Differences) { let c = 0; for (const d of enc.Differences) { if (typeof d === 'number') c = d; else { const g = String(d).slice(1); font.enc[c++] = GLYPH[g] || (g.length === 1 ? g : /^uni([0-9A-F]{4})$/.test(g) ? String.fromCharCode(parseInt(g.slice(3), 16)) : ''); } } }
    }
    const tu = objOf(objs, f.ToUnicode);
    if (tu && tu.raw) { try { font.map = parseCMap(latin1(await decodeStream(objs, tu))); if (font.map.bytes === 2 && f.Subtype !== '/Type0') font.two = true; } catch (e) { /* sans table */ } }
    return font;
  }
  function parseCMap(s) {
    const map = new Map(); let bytes = 1;
    const hex = (h) => h.replace(/[<>\s]/g, '');
    const uni = (h) => { h = hex(h); let o = ''; for (let i = 0; i + 3 < h.length + 0; i += 4) o += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); if (h.length === 2) o = String.fromCharCode(parseInt(h, 16)); return o; };
    const cs = /begincodespacerange([\s\S]*?)endcodespacerange/.exec(s); if (cs) { const m = /<([0-9a-f]+)>/i.exec(cs[1]); if (m) bytes = m[1].length / 2; }
    for (const blk of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]*)>/gi)) map.set(parseInt(m[1], 16), uni(m[2]));
    for (const blk of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const m of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(<[0-9a-f]*>|\[[^\]]*\])/gi)) {
        const lo = parseInt(m[1], 16), hi = parseInt(m[2], 16);
        if (m[3][0] === '[') { const list = [...m[3].matchAll(/<([0-9a-f]*)>/gi)].map((x) => uni(x[1])); for (let c = lo; c <= hi && c - lo < list.length; c++) map.set(c, list[c - lo]); }
        else { const base = hex(m[3]); const last = parseInt(base.slice(-4), 16); const pre = base.length > 4 ? uni(base.slice(0, -4)) : ''; for (let c = lo; c <= hi && c - lo < 65536; c++) map.set(c, pre + String.fromCharCode(last + c - lo)); }
      }
    }
    return { map, bytes };
  }
  function decodeText(font, str) {
    const out = []; const two = font.two || (font.map && font.map.bytes === 2);
    for (let i = 0; i < str.length; i += two ? 2 : 1) {
      const code = two ? (str.charCodeAt(i) << 8) | (str.charCodeAt(i + 1) || 0) : str.charCodeAt(i);
      let ch = font.map && font.map.map.has(code) ? font.map.map.get(code) : null;
      if (ch == null) ch = font.enc[code] != null ? font.enc[code] : two ? '' : (WIN[code] || String.fromCharCode(code));
      const w = font.widths[code] != null ? font.widths[code] : font.dw;
      out.push({ ch, w, space: !two && code === 32 });
    }
    return out;
  }

  // ---------------------------------------------------------------- contenu des pages
  const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  async function runContent(objs, data, resources, ctm0, items, depth = 0) {
    if (depth > 6) return;
    const res = deref(objs, resources) || {};
    const fontsDict = deref(objs, res.Font) || {}; const xo = deref(objs, res.XObject) || {};
    const fonts = {};
    const getFont = async (n) => { if (!(n in fonts)) fonts[n] = await loadFont(objs, fontsDict[n]); return fonts[n]; };
    const lx = new Lexer(data);
    let gs = { ctm: ctm0 }; const stack = [];
    let tm = [1, 0, 0, 1, 0, 0], tlm = tm, font = null, size = 1, tc = 0, tw = 0, th = 1, tl = 0, rise = 0;
    const ops = [];
    const show = (str) => {
      if (!font) return;
      const glyphs = decodeText(font, str);
      let text = '';
      const m0 = mul([size * th, 0, 0, size, 0, rise], mul(tm, gs.ctm));
      const start = apply(m0, 0, 0);
      let adv = 0;
      for (const g of glyphs) { text += g.ch; adv += (g.w / 1000) * size + tc + (g.space ? tw : 0); }
      tm = mul([1, 0, 0, 1, adv * th, 0], tm);
      const end = apply(mul([size * th, 0, 0, size, 0, rise], mul([1, 0, 0, 1, 0, 0], mul(tm, gs.ctm))), 0, 0);
      const hgt = Math.abs(apply(m0, 0, 1)[1] - start[1]) || size;
      if (text.trim()) items.push({ x: Math.min(start[0], end[0]), x1: Math.max(start[0], end[0]), y: start[1], h: hgt, text });
      else if (text) items.push({ x: Math.min(start[0], end[0]), x1: Math.max(start[0], end[0]), y: start[1], h: hgt, text: ' ', blank: true });
    };
    for (;;) {
      const tok = lx.value(); if (tok.t === 'eof') break;
      if (tok.t !== 'op') { ops.push(tok); continue; }
      const op = tok.v; const a = ops.splice(0); const n = (i) => (a[i] ? a[i].v : 0);
      switch (op) {
        case 'q': stack.push(gs); gs = { ctm: gs.ctm.slice() }; break;
        case 'Q': gs = stack.pop() || gs; break;
        case 'cm': gs.ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], gs.ctm); break;
        case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break;
        case 'Tf': font = await getFont(a[0] && a[0].v); size = n(1); break;
        case 'Tc': tc = n(0); break; case 'Tw': tw = n(0); break; case 'Tz': th = n(0) / 100; break; case 'TL': tl = n(0); break; case 'Ts': rise = n(0); break;
        case 'Td': tm = tlm = mul([1, 0, 0, 1, n(0), n(1)], tlm); break;
        case 'TD': tl = -n(1); tm = tlm = mul([1, 0, 0, 1, n(0), n(1)], tlm); break;
        case 'Tm': tm = tlm = [n(0), n(1), n(2), n(3), n(4), n(5)]; break;
        case 'T*': tm = tlm = mul([1, 0, 0, 1, 0, -tl], tlm); break;
        case 'Tj': show(a[0] ? a[0].v : ''); break;
        case "'": tm = tlm = mul([1, 0, 0, 1, 0, -tl], tlm); show(a[0] ? a[0].v : ''); break;
        case '"': tw = n(0); tc = n(1); tm = tlm = mul([1, 0, 0, 1, 0, -tl], tlm); show(a[2] ? a[2].v : ''); break;
        case 'TJ': {
          for (const el of (a[0] && a[0].t === 'arr' ? a[0].v : [])) {
            if (el.t === 'num') { const d = (-el.v / 1000) * size * th; if (-el.v > 250 && items.length) items.push({ gap: true }); tm = mul([1, 0, 0, 1, d, 0], tm); }
            else show(el.v);
          }
          break;
        }
        case 'Do': {
          const x = objOf(objs, xo[a[0] && a[0].v]);
          if (x && x.val && x.val.Subtype === '/Form' && x.raw) {
            const mt = Array.isArray(x.val.Matrix) ? x.val.Matrix : [1, 0, 0, 1, 0, 0];
            try { await runContent(objs, latin1(await decodeStream(objs, x)), x.val.Resources || resources, mul(mt, gs.ctm), items, depth + 1); } catch (e) { /* ignoré */ }
          }
          break;
        }
        case 'BI': { const j = lx.s.indexOf('EI', lx.p); lx.p = j < 0 ? lx.s.length : j + 2; break; }
        default: break;
      }
    }
  }

  // ---------------------------------------------------------------- texte -> tableau
  function toRows(items) {
    // fusion des morceaux d'un même mot / d'une même cellule
    const its = []; let cut = false;
    for (const it of items) { if (it.gap) { cut = true; continue; } const p = its[its.length - 1]; const h = Math.max(it.h, 1);
      if (p && !cut && Math.abs(p.y - it.y) < h * 0.35 && it.x - p.x1 < h * 0.08 && it.x - p.x1 > -h * 0.5) { p.text += (it.x - p.x1 > h * 0.12 && !/\s$/.test(p.text) && !it.blank ? ' ' : '') + it.text; p.x1 = Math.max(p.x1, it.x1); }
      else its.push(Object.assign({}, it)); cut = false; }
    const words = its.filter((i) => i.text.trim()).map((i) => Object.assign(i, { text: i.text.replace(/\s+/g, ' ').trim() }));
    if (!words.length) return [];
    // lignes : regroupement par hauteur
    words.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const w of words) { const l = lines[lines.length - 1]; if (l && Math.abs(l.y - w.y) < Math.max(w.h, l.h) * 0.5) l.items.push(w); else lines.push({ y: w.y, h: w.h, items: [w] }); }
    // colonnes : bandes verticales occupées (lignes d'au moins deux cellules)
    const iv = lines.filter((l) => l.items.length >= 2).flatMap((l) => l.items.map((w) => [w.x, w.x1])).sort((a, b) => a[0] - b[0]);
    const bands = [];
    for (const [a, b] of iv) { const l = bands[bands.length - 1]; if (l && a <= l[1] + 0.5) l[1] = Math.max(l[1], b); else bands.push([a, b]); }
    if (!bands.length) return lines.map((l) => [l.items.map((w) => w.text).join(' ')]);
    // deux bandes voisines jamais occupées sur la même ligne = une seule colonne (en-tête centré, chiffres alignés à droite…)
    const hAvg = words.reduce((x, w) => x + w.h, 0) / words.length;
    const bandOf = (w, B) => { const c = (w.x + w.x1) / 2; let best = 0, bd = Infinity; B.forEach(([a, b], i) => { const d = c < a ? a - c : c > b ? c - b : 0; if (d < bd) { bd = d; best = i; } }); return best; };
    for (let changed = true; changed;) {
      changed = false;
      const occ = lines.map((l) => new Set(l.items.map((w) => bandOf(w, bands))));
      for (let i = 0; i + 1 < bands.length; i++) {
        if (bands[i + 1][0] - bands[i][1] > hAvg * 1.5) continue;
        if (occ.some((o) => o.has(i) && o.has(i + 1))) continue;
        bands.splice(i, 2, [bands[i][0], bands[i + 1][1]]); changed = true; break;
      }
    }
    const col = (w) => { const c = (w.x + w.x1) / 2; let best = 0, bd = Infinity; bands.forEach(([a, b], i) => { const d = c < a ? a - c : c > b ? c - b : 0; if (d < bd) { bd = d; best = i; } }); return best; };
    const rows = []; let prevY = null, prevH = 0;
    for (const l of lines) {
      if (prevY != null && prevY - l.y > Math.max(prevH, l.h) * 3.2) rows.push([]); // grand espace = séparation de tableaux
      const r = new Array(bands.length).fill('');
      for (const w of l.items.sort((a, b) => a.x - b.x)) { const c = col(w); r[c] = r[c] ? r[c] + ' ' + w.text : w.text; }
      rows.push(r); prevY = l.y; prevH = l.h;
    }
    return rows;
  }

  async function read(u8) {
    if (/\/Encrypt\s/.test(latin1(u8, Math.max(0, u8.length - 65536))) || /\/Encrypt\s+\d+\s+\d+\s+R/.test(latin1(u8, 0, Math.min(u8.length, 4096))))
      throw new Error('PDF protégé (chiffré) : son texte n\'est pas lisible ici. Ouvre-le et « imprime-le en PDF », ou demande le fichier tableur d\'origine.');
    const objs = await loadObjects(u8);
    // pages dans l'ordre de l'arbre
    const pages = [];
    const trailerRoot = (() => { const s = latin1(u8, Math.max(0, u8.length - 4096)); const m = /\/Root\s+(\d+)\s+\d+\s+R/.exec(s) || /\/Root\s+(\d+)\s+\d+\s+R/.exec(latin1(u8)); return m ? +m[1] : null; })();
    const walk = (node, inherited, depth = 0) => {
      const d = deref(objs, node); if (!d || depth > 30) return;
      const res = d.Resources || inherited;
      if (d.Type === '/Page' || (!d.Kids && d.Contents)) pages.push({ d, res });
      else for (const k of deref(objs, d.Kids) || []) walk(k, res, depth + 1);
    };
    const rootObj = trailerRoot != null ? deref(objs, { __ref: trailerRoot }) : null;
    if (rootObj && rootObj.Pages) walk(rootObj.Pages, null);
    if (!pages.length) for (const [, o] of objs) if (o.val && o.val.Type === '/Page') pages.push({ d: o.val, res: o.val.Resources });
    const sheets = [];
    for (let i = 0; i < pages.length; i++) {
      const { d, res } = pages[i];
      let cont = deref(objs, d.Contents); const refs = Array.isArray(cont) ? cont : [d.Contents];
      let data = '';
      for (const r of refs) { const o = objOf(objs, r); if (o && o.raw) { try { data += latin1(await decodeStream(objs, o)) + '\n'; } catch (e) { /* flux illisible */ } } }
      const items = [];
      await runContent(objs, data, res, [1, 0, 0, 1, 0, 0], items);
      const rows = toRows(items);
      if (rows.length) sheets.push({ name: 'PDF p' + (i + 1), rows });
    }
    // tableau trop large imprimé sur plusieurs pages : la page suivante porte la suite des colonnes, mêmes lignes
    const full = (rows) => rows.filter((r) => r.some(Boolean));
    const looksLikeLabels = (rows) => rows.slice(1).filter((r) => /[a-z]{3}/i.test(r[0] || '') && !/^(tal|tl|listen|talk|mon|x|oui)$/i.test((r[0] || '').trim())).length >= (rows.length - 1) * 0.6;
    for (let i = sheets.length - 1; i > 0; i--) {
      const A = full(sheets[i - 1].rows), B = full(sheets[i].rows);
      if (A.length >= 2 && A.length === B.length && !looksLikeLabels(B) && looksLikeLabels(A)) {
        sheets[i - 1] = { name: sheets[i - 1].name + '+' + (i + 1), rows: A.map((r, k) => r.concat(B[k])) };
        sheets.splice(i, 1);
      }
    }
    if (!sheets.length) throw new Error('Aucun texte dans ce PDF (document scanné ?). Demande le fichier tableur d\'origine, ou recopie la matrice dans le modèle.');
    return sheets;
  }

  const api = { read, _toRows: toRows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PdfTable = api;
})(typeof window !== 'undefined' ? window : globalThis);
