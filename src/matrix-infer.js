/* Déduction d'une config Bolero à partir d'une matrice « qui parle à qui ».
 * Entrée : les feuilles lues par SheetIO (readSpreadsheet). Sortie : une demande au même format que
 * SheetIO.requestFromSheets (partylines, profils + touches, NSA, plan d'appairage) + un rapport lisible.
 *
 * Principe :
 *  - chaque ligne = un poste (une personne, ou un groupe « POURSUITE x3 ») ;
 *  - une colonne qui est aussi une ligne = un poste ; une colonne « GENERAL / TOUS / PL … » = partyline imposée ;
 *    une autre colonne (PRGM, ORDRE HP, MATRICE…) = source/destination externe = canal NSA ;
 *  - les postes qui doivent s'entendre mutuellement sont regroupés en partylines (recouvrement par cliques :
 *    personne n'entend quelqu'un qu'il ne doit pas entendre), le moins de partylines possible ;
 *  - les liaisons à sens unique deviennent des touches Talk (sans écoute) ;
 *  - les touches sont rangées : partylines (Talk - Always Listen), écoute, parole, externes. 6 touches max.
 */
(function (root) {
  'use strict';
  const MAX_PL = 12, MAX_KEYS = 6, NSA_CH = 6;
  const norm = (s) => String(s ?? '').trim();
  const lc = (s) => norm(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const K = (s) => lc(s).replace(/[^a-z0-9]+/g, ' ').trim();

  // ---------------------------------------------------------------- lecture des cases
  function parseMark(v) {
    const l = lc(v).replace(/\s+/g, '');
    if (!l) return null;
    if (/^(-|—|–|non|no|n|0|nc|\/)$/.test(l)) return null;
    if (/^(tl|t\/l|t&l|t\+l|tal|p\/e|pe|p\+e|parle\/ecoute|both|<->|↔|⇄|2)$/.test(l)) return 'both';
    if (/^(x|✓|✔|✅|oui|yes|y|o|1|•|●|ok|v|true|vrai)$/.test(l)) return 'x';
    if (/^(t|p|talk|parle|→|->|>|tx|emet)$/.test(l)) return 'talk';
    if (/^(l|e|listen|ecoute|←|<-|<|rx|recoit)$/.test(l)) return 'listen';
    return '?';
  }
  const TAG_RE = /[([]\s*(nsa|4 ?fils|4 ?-?w(?:ire)?|ext(?:erne)?|entree|sortie|input|output|in|out)\s*[)\]]/i;
  function parseName(raw) {
    let s = norm(raw).replace(/\s+/g, ' '), count = 1, tag = null;
    s = s.replace(TAG_RE, (m, t) => { tag = lc(t); return ''; }).trim();
    let m = /^(.*?)\s*\(?\s*[x×]\s*(\d{1,3})\s*\)?$/i.exec(s) || /^(.*?)\s*\((\d{1,3})\)$/.exec(s);
    if (m && m[1].trim()) { s = m[1].trim(); count = Math.max(1, +m[2]); }
    else if ((m = /^(\d{1,3})\s*[x×]\s+(.+)$/i.exec(s))) { count = Math.max(1, +m[1]); s = m[2].trim(); }
    return { name: s, count, tag };
  }
  const GROUP_RE = /^(general|generale|tous|tout le monde|all|everyone|everybody|ensemble)$|^(pl|partyline|party line|conf|conference|groupe|canal)\b/;
  const EXT_RE = /(prgm|programme|program\b|\bhp\b|ordre|4 ?fils|\b4 ?w\b|talkie|radio|\bhf\b|ifb|telephone|\btel\b|\bext\b|nsa|entree|sortie|input|output|duplex|matrice|clear ?com|mixette|sono|oreillette)/;
  const LISTEN_RE = /(prgm|programme|program\b|retour|ambiance|son salle|mix\b|input|entree)/;
  const TALK_RE = /(ordre|\bhp\b|annonce|sono|appel|output|sortie|oreillette)/;
  const META = [
    ['count', /^(nb|nbre|nombre|qte|quantite|qty|count|quantity|nb bp|nb de bp|beltpacks?)$/],
    ['dept', /^(service|dept|departement|equipe|team|pole)$/],
    ['type', /^(type|nature)$/],
    ['person', /^(nom|name|personne|qui|prenom|contact|titulaire)$/],
    ['note', /^(note|notes|commentaire|commentaires|remarque|remarques|obs|observation)/],
  ];
  const metaOf = (h) => { const l = K(h); for (const [k, re] of META) if (re.test(l)) return k; return null; };
  const LIST_HDR = /(parle|talk|ecoute|listen|entend|communique|avec qui|a qui)/;

  // ---------------------------------------------------------------- repérage des tableaux
  function findBlocks(sheets) {
    const out = [];
    for (const sh of sheets) {
      if (/lisez|read ?me|aide|help|legende|legend|notice/i.test(lc(sh.name))) continue;
      const rows = (sh.rows || []).map((r) => (r || []).map(norm));
      for (let h = 0; h < Math.min(25, rows.length - 1); h++) {
        const hdr = rows[h]; if (hdr.filter(Boolean).length < 2 || hdr.some((x) => x.length > 40)) continue;
        // corps : lignes suivantes jusqu'à deux lignes vides
        const body = []; let blank = 0;
        for (let i = h + 1; i < rows.length; i++) { if (!rows[i].some(Boolean)) { if (++blank >= 2) break; continue; } blank = 0; body.push({ row: rows[i], line: i + 1 }); }
        if (body.length < 2) continue;
        // colonne des libellés : la première colonne qui contient du texte sur la plupart des lignes
        const width = Math.max(hdr.length, ...body.map((b) => b.row.length));
        let lcol = -1;
        for (let c = 0; c < width && lcol < 0; c++) { const filled = body.filter((b) => b.row[c] && parseMark(b.row[c]) === '?').length; if (filled >= body.length * 0.6) lcol = c; }
        if (lcol < 0) continue;
        const meta = {}; const markCols = []; const listCols = [];
        for (let c = lcol + 1; c < width; c++) {
          const name = hdr[c]; if (!name) continue;
          const m = metaOf(name); if (m) { if (!(m in meta)) meta[m] = c; continue; }
          markCols.push(c);
        }
        // forme « liste » : Poste | Parle avec | Écoute…
        const lst = markCols.filter((c) => LIST_HDR.test(K(hdr[c])) && body.some((b) => /[a-z]{2}/i.test(b.row[c] || '') && parseMark(b.row[c]) === '?') && body.every((b) => (b.row[c] || '').split(/[,;\n+/]/).every((n) => n.trim().length <= 30)));
        if (lst.length) { out.push({ kind: 'list', sheet: sh.name, h, hdr, body, lcol, meta, cols: lst }); break; }
        let marks = 0, other = 0;
        for (const b of body) for (const c of markCols) { const m = parseMark(b.row[c]); if (m === '?') other++; else if (m) marks++; }
        if (markCols.length >= 1 && marks >= 2 && marks >= (marks + other) * 0.6) { out.push({ kind: 'matrix', sheet: sh.name, h, hdr, body, lcol, meta, cols: markCols }); break; }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- graphe
  function buildGraph(blocks) {
    const ent = new Map(); // clé -> poste / groupe / externe
    const warn = [];
    const get = (raw, from, chanCol) => {
      const p = parseName(raw); const k = (chanCol ? 'g:' : '') + K(p.name); if (!k || k === 'g:') return null;
      let e = ent.get(k);
      if (!e) { e = { key: k, name: p.name, count: 1, tag: null, row: false, col: false, dept: '', people: [], type: '' }; ent.set(k, e); }
      if (p.tag) e.tag = p.tag;
      if (from === 'row') { e.row = true; e.count = Math.max(e.count, p.count); } else e.col = true;
      return e;
    };
    const cells = []; // {r, c, mark, ref}
    for (const b of blocks) {
      // colonnes = postes (matrice carrée) ou colonnes = partylines / sources (aucun ou peu de noms en commun avec les lignes)
      if (b.kind === 'matrix') {
        const rk = new Set(b.body.map(({ row }) => K(parseName(row[b.lcol]).name)).filter(Boolean));
        const ck = b.cols.map((c) => K(parseName(b.hdr[c]).name));
        const common = ck.filter((k) => rk.has(k)).length;
        b.chanCols = common < Math.max(2, 0.5 * Math.min(rk.size, ck.length));
      }
      for (const { row, line } of b.body) {
        const r = get(row[b.lcol], 'row'); if (!r) continue;
        const ref = `${b.sheet}, ligne ${line}`;
        if (b.meta.count != null && /^\d+$/.test(row[b.meta.count] || '')) r.count = Math.max(1, +row[b.meta.count]);
        if (b.meta.dept != null && row[b.meta.dept]) r.dept = row[b.meta.dept];
        if (b.meta.type != null && row[b.meta.type]) r.type = lc(row[b.meta.type]);
        if (b.meta.person != null && row[b.meta.person]) r.people.push(...row[b.meta.person].split(/\s*[,;\n/]\s*/).filter(Boolean));
        if (b.kind === 'matrix') {
          for (const c of b.cols) {
            const m = parseMark(row[c]); if (!m) continue;
            const ce = get(b.hdr[c], 'col', b.chanCols); if (!ce) continue;
            if (b.chanCols) ce.chan = true;
            if (m === '?') warn.push(`${ref} : « ${row[c]} » (colonne ${b.hdr[c]}) compris comme X`);
            cells.push({ r, c: ce, mark: m === '?' ? 'x' : m, ref });
          }
        } else {
          for (const c of b.cols) {
            const h = K(b.hdr[c]);
            const mark = /(ecoute|listen|entend)/.test(h) ? 'listen' : /(uniquement|seulement|only|annonce|sans retour)/.test(h) ? 'talk' : 'both';
            for (const n of (row[c] || '').split(/\s*(?:[,;\n+/]|\bet\b|\band\b)\s*/i).map(norm).filter(Boolean)) {
              if (/^(tous|tout le monde|all|everyone|everybody)$/i.test(lc(n))) { cells.push({ r, all: true, mark, ref }); continue; }
              const ce = get(n, 'col'); if (ce) cells.push({ r, c: ce, mark, ref });
            }
          }
        }
      }
    }
    // rôle de chaque entrée
    const rows = [...ent.values()].filter((e) => e.row);
    const isExtTag = (e) => !!e.tag || /^(nsa|4 ?fils|ext|externe|entree|sortie|input|output|audio)/.test(e.type);
    for (const e of ent.values()) {
      if (e.row) e.role = isExtTag(e) ? 'ext' : 'person';
      else if (e.tag) e.role = 'ext';
      else if (GROUP_RE.test(K(e.name))) e.role = 'group';
      else if (e.chan && !EXT_RE.test(K(e.name))) e.role = 'group';
      else e.role = 'ext';
    }
    // « X » : dans les deux sens si le tableau n'est rempli qu'à moitié (triangle), sinon de la ligne vers la colonne
    const pp = cells.filter((x) => x.c && x.r.role === 'person' && x.c.role === 'person' && x.r !== x.c);
    const seen = new Set(pp.map((x) => x.r.key + '>' + x.c.key));
    const full = pp.some((x) => seen.has(x.c.key + '>' + x.r.key));
    const xMode = full ? 'dir' : 'mutual';
    const persons = rows.filter((e) => e.role === 'person');
    // liaisons
    const talk = new Map(persons.map((p) => [p.key, new Set()])); // a parle à b
    const addTalk = (a, b) => { if (a !== b && talk.has(a.key) && talk.has(b.key)) talk.get(a.key).add(b.key); };
    const groups = new Map(); // nom -> {name, tal:Set, listen:Set, talk:Set}
    const exts = new Map(); // clé -> {e, users: Map(personKey -> {talk, listen})}
    const extUse = (x, p, t, l) => {
      let g = exts.get(x.key); if (!g) { g = { e: x, users: new Map() }; exts.set(x.key, g); }
      const u = g.users.get(p.key) || { talk: false, listen: false }; u.talk = u.talk || t; u.listen = u.listen || l; g.users.set(p.key, u);
    };
    const extDefault = (x) => {
      const t = x.tag || ''; const n = K(x.name);
      if (/^(entree|input|in)$/.test(t)) return 'listen'; if (/^(sortie|output|out)$/.test(t)) return 'talk';
      if (/^(entree|input)/.test(x.type)) return 'listen'; if (/^(sortie|output)/.test(x.type)) return 'talk';
      if (LISTEN_RE.test(n)) return 'listen'; if (TALK_RE.test(n)) return 'talk'; return 'both';
    };
    for (const x of cells) {
      const r = x.r;
      if (x.all) { for (const p of persons) if (p !== r) { if (x.mark !== 'listen') addTalk(r, p); if (x.mark !== 'talk') addTalk(p, r); } continue; }
      const c = x.c;
      if (r.role === 'person' && c.role === 'person') {
        if (r === c) { r.selfMark = true; continue; }
        const m = x.mark === 'x' ? (xMode === 'mutual' ? 'both' : 'talk') : x.mark;
        if (m === 'both' || m === 'talk') addTalk(r, c);
        if (m === 'both' || m === 'listen') addTalk(c, r);
      } else if (r.role === 'person' && c.role === 'group') {
        let g = groups.get(c.key); if (!g) { g = { name: c.name, tal: new Set(), listen: new Set(), talk: new Set(), forced: true }; groups.set(c.key, g); }
        (x.mark === 'listen' ? g.listen : x.mark === 'talk' ? g.talk : g.tal).add(r.key);
      } else if (r.role === 'person' && c.role === 'ext') {
        const m = x.mark === 'x' ? extDefault(c) : x.mark;
        extUse(c, r, m !== 'listen', m !== 'talk');
      } else if (r.role === 'ext' && c.role === 'person') {
        const m = x.mark === 'x' ? extDefault(r) : x.mark === 'talk' ? 'listen' : x.mark === 'listen' ? 'talk' : x.mark;
        extUse(r, c, m !== 'listen', m !== 'talk');
      }
    }
    return { persons, talk, groups, exts, xMode, warn, ent };
  }

  // ---------------------------------------------------------------- regroupement des postes identiques (POURSUITE 1, 2, 3 -> POURSUITE x3)
  function mergePersons(G) {
    const base = (n) => n.replace(/[\s\-_#.]*(\d+|[a-z])$/i, '').trim() || n;
    const sig = (p, family) => {
      const f = (k) => (family.has(k) ? '@' : k);
      const out = [...G.talk.get(p.key)].map(f).sort().join(',');
      const inn = G.persons.filter((q) => G.talk.get(q.key).has(p.key)).map((q) => f(q.key)).sort().join(',');
      const gr = [...G.groups.values()].map((g) => (g.tal.has(p.key) ? 'T' : g.listen.has(p.key) ? 'L' : g.talk.has(p.key) ? 'P' : '-')).join('');
      const ex = [...G.exts.values()].map((x) => { const u = x.users.get(p.key); return u ? (u.talk ? 't' : '') + (u.listen ? 'l' : '') : '-'; }).join('');
      return [out, inn, gr, ex, lc(p.dept)].join('|');
    };
    const fam = new Map();
    for (const p of G.persons) { const b = K(base(p.name)); if (!fam.has(b)) fam.set(b, []); fam.get(b).push(p); }
    const nodes = []; const of = new Map();
    for (const [, list] of fam) {
      const keys = new Set(list.map((p) => p.key));
      const bySig = new Map();
      for (const p of list) { const s = sig(p, keys); if (!bySig.has(s)) bySig.set(s, []); bySig.get(s).push(p); }
      for (const [, same] of bySig) {
        const merged = same.length > 1;
        const n = {
          name: merged ? base(same[0].name) : same[0].name,
          count: same.reduce((a, p) => a + p.count, 0),
          people: merged ? same.flatMap((p) => (p.people.length ? p.people : p.count > 1 ? Array.from({ length: p.count }, (_, i) => p.name + ' ' + (i + 1)) : [p.name])) : same[0].people,
          dept: same[0].dept, keys: same.map((p) => p.key),
          self: merged ? same.some((p) => same.some((q) => q !== p && G.talk.get(p.key).has(q.key) && G.talk.get(q.key).has(p.key))) || same.length > 1 : (same[0].count > 1),
        };
        nodes.push(n); for (const p of same) of.set(p.key, n);
      }
    }
    // liaisons entre nœuds
    for (const n of nodes) { n.out = new Set(); n.inn = new Set(); }
    for (const p of G.persons) for (const k of G.talk.get(p.key)) { const a = of.get(p.key), b = of.get(k); if (a !== b) { a.out.add(b); b.inn.add(a); } }
    return { nodes, of };
  }

  // ---------------------------------------------------------------- cliques (Bron–Kerbosch avec pivot)
  function maximalCliques(nodes, adj, limit = 20000) {
    const res = [];
    const bk = (R, P, X) => {
      if (res.length >= limit) return;
      if (!P.length && !X.length) { res.push(R); return; }
      const u = [...P, ...X].reduce((best, v) => (P.filter((w) => adj.get(v).has(w)).length > P.filter((w) => adj.get(best).has(w)).length ? v : best), [...P, ...X][0]);
      for (const v of P.filter((w) => !adj.get(u).has(w))) {
        bk([...R, v], P.filter((w) => adj.get(v).has(w)), X.filter((w) => adj.get(v).has(w)));
        P = P.filter((w) => w !== v); X = [...X, v];
      }
    };
    bk([], nodes.slice(), []);
    return res;
  }

  // ---------------------------------------------------------------- déduction
  function infer(sheets, opts = {}) {
    const blocks = findBlocks(sheets);
    if (!blocks.length) return null;
    const G = buildGraph(blocks);
    if (G.persons.length < 1) return null;
    const warnings = G.warn.slice();
    const { nodes, of } = mergePersons(G);
    const plBudget = Math.max(0, MAX_PL - (opts.existingPartylines || 0));
    const pls = []; // {name, tal:Set(node), listen:Set(node), talk:Set(node), forced}
    // 1. partylines imposées par le tableau (colonnes GENERAL, PL …)
    for (const g of G.groups.values()) {
      const S = (set) => new Set([...set].map((k) => of.get(k)));
      pls.push({ name: g.name, tal: S(g.tal), listen: S(g.listen), talk: S(g.talk), forced: true });
    }
    // 2. conversations (dans les deux sens) -> partylines par recouvrement en cliques
    const adj = new Map(nodes.map((n) => [n, new Set([...n.out].filter((m) => m.out.has(n)))]));
    const ekey = (a, b) => (nodes.indexOf(a) < nodes.indexOf(b) ? nodes.indexOf(a) + '-' + nodes.indexOf(b) : nodes.indexOf(b) + '-' + nodes.indexOf(a));
    const covered = new Set(); const selfOk = new Set();
    const cover = (members) => { const m = [...members]; for (const a of m) { if (a.self) selfOk.add(a); for (const b of m) if (a !== b) covered.add(ekey(a, b)); } };
    // une partyline imposée (GENERAL…) ne remplace pas les conversations demandées case par case,
    // mais elle suffit pour qu'une équipe (POURSUITE x3) s'entende
    for (const p of pls) for (const n of p.tal) if (n.self) selfOk.add(n);
    const need = () => { let e = 0; for (const [a, s] of adj) for (const b of s) if (!covered.has(ekey(a, b))) e++; return e / 2 + nodes.filter((n) => n.self && !selfOk.has(n)).length; };
    const cliques = maximalCliques(nodes, adj);
    const gainOf = (Q) => { let g = 0; for (let i = 0; i < Q.length; i++) { if (Q[i].self && !selfOk.has(Q[i])) g++; for (let j = i + 1; j < Q.length; j++) if (!covered.has(ekey(Q[i], Q[j]))) g++; } return g; };
    const dropped = [];
    while (need() > 0) {
      let best = null, bg = 0;
      for (const Q of cliques) { const g = gainOf(Q); if (g > bg || (g === bg && g > 0 && Q.length > best.length)) { best = Q; bg = g; } }
      if (!best) break;
      // on retire les postes qui n'apportent rien à cette partyline (évite des touches inutiles)
      let Q = best.slice(); let changed = true;
      while (changed && Q.length > 1) {
        changed = false;
        for (const v of Q) {
          const contrib = (v.self && !selfOk.has(v) ? 1 : 0) + Q.filter((w) => w !== v && !covered.has(ekey(v, w))).length;
          if (!contrib) { Q = Q.filter((w) => w !== v); changed = true; break; }
        }
      }
      if (pls.length >= plBudget) { dropped.push(Q); cover(Q); continue; }
      pls.push({ name: '', tal: new Set(Q), listen: new Set(), talk: new Set(), forced: false });
      cover(Q);
    }
    for (const Q of dropped) warnings.push(`Plus de partyline disponible (${MAX_PL} max) : ${Q.map((n) => n.name).join(' ↔ ')} ne pourront pas se parler`);
    // 3. liaisons à sens unique -> touche Talk vers une partyline existante, sinon partyline d'annonce
    const reach = (n) => new Set([...n.out]);
    const annonce = new Map(); // ensemble cible -> pl
    for (const a of nodes) {
      const heard = new Set(); for (const p of pls) if (!p.forced && p.tal.has(a)) for (const m of p.tal) heard.add(m);
      let left = new Set([...a.out].filter((b) => !heard.has(b)));
      const ok = reach(a); ok.add(a);
      while (left.size) {
        let best = null, bg = 0;
        for (const p of pls) {
          if (p.tal.has(a) || p.talk.has(a)) continue;
          const mem = [...p.tal, ...p.listen]; if (!mem.length || mem.some((m) => !ok.has(m))) continue;
          const g = mem.filter((m) => left.has(m)).length; if (g > bg) { best = p; bg = g; }
        }
        if (!best) break;
        best.talk.add(a); for (const m of [...best.tal, ...best.listen]) left.delete(m);
      }
      if (left.size) {
        const id = [...left].map((n) => nodes.indexOf(n)).sort((x, y) => x - y).join(',');
        let p = annonce.get(id);
        if (!p) {
          if (pls.length >= plBudget) { warnings.push(`Plus de partyline disponible : ${a.name} → ${[...left].map((n) => n.name).join(', ')} (sens unique) non créé`); continue; }
          p = { name: '', tal: new Set(), listen: new Set(left), talk: new Set(), forced: false, annonce: true }; pls.push(p); annonce.set(id, p);
        }
        p.talk.add(a);
      }
    }
    // 4. noms des partylines
    const used = new Set(pls.filter((p) => p.forced).map((p) => K(p.name)));
    const membership = new Map(nodes.map((n) => [n, pls.filter((p) => p.tal.has(n) || p.listen.has(n)).length]));
    const short = (n) => { if (n.length <= 11) return n; const w = n.split(/\s+/); return w.length > 1 && w[0].length <= 11 ? w[0] + ' ' + w.slice(1).map((x) => x[0].toUpperCase()).join('') : n.slice(0, 11); };
    const uniq = (n) => { let s = n.slice(0, 24).trim(), i = 2; while (used.has(K(s))) s = n.slice(0, 21).trim() + ' ' + i++; used.add(K(s)); return s; };
    for (const p of pls) {
      if (p.forced) continue;
      const mem = [...p.tal, ...p.listen];
      if (p.annonce) { p.name = uniq('ANNONCE ' + [...p.talk].map((n) => n.name).join('+')); continue; }
      if (mem.length === nodes.length && nodes.length >= 3) { p.name = uniq('GENERAL'); continue; }
      const min = Math.min(...mem.map((n) => membership.get(n)));
      const spec = mem.filter((n) => membership.get(n) === min);
      const depts = [...new Set(spec.map((n) => n.dept).filter(Boolean))];
      p.name = uniq(depts.length === 1 && spec.every((n) => n.dept) ? depts[0] : spec.length === 1 ? spec[0].name : spec.length === 2 ? spec.map((n) => short(n.name)).join(' / ') : short(spec[0].name) + ' +' + (spec.length - 1));
    }
    // 5. externes -> canaux NSA (6 par NSA)
    const chans = [];
    for (const x of G.exts.values()) {
      const us = [...x.users.entries()].map(([k, u]) => ({ node: of.get(k), u })).filter((y) => y.node);
      if (!us.length) continue;
      const anyT = us.some((y) => y.u.talk), anyL = us.some((y) => y.u.listen);
      const type = anyT && anyL ? '4-Wire' : anyL ? 'Input only' : 'Output only';
      chans.push({ name: x.e.name.slice(0, 24), type, users: us });
    }
    // 6. touches par profil
    const profiles = [];
    for (const n of nodes) {
      const keys = [];
      const size = (p) => p.tal.size + p.listen.size;
      for (const p of pls.filter((p) => p.tal.has(n)).sort((a, b) => size(b) - size(a))) keys.push({ t: 'TAL ' + p.name, why: 'partyline' });
      for (const p of pls.filter((p) => p.listen.has(n))) keys.push({ t: 'Listen ' + p.name, why: 'écoute seule' });
      for (const p of pls.filter((p) => p.talk.has(n))) keys.push({ t: 'Talk ' + p.name, why: 'parole seule' });
      for (const c of chans) for (const y of c.users) if (y.node === n) keys.push({ t: (y.u.talk && y.u.listen ? 'T&L ' : y.u.talk ? 'Talk ' : 'Listen ') + c.name, why: 'externe' });
      if (keys.length > MAX_KEYS) warnings.push(`${n.name} : ${keys.length} touches nécessaires pour ${MAX_KEYS} disponibles, non placées : ${keys.slice(MAX_KEYS).map((k) => k.t).join(', ')}`);
      profiles.push({ node: n, keys: keys.slice(0, MAX_KEYS), all: keys });
    }
    // noms de profils uniques (24 caractères)
    const pUsed = new Set();
    for (const pr of profiles) { let s = pr.node.name.slice(0, 24), i = 2; while (pUsed.has(K(s))) s = pr.node.name.slice(0, 21) + ' ' + i++; pUsed.add(K(s)); pr.name = s; }
    const ref = (s) => `${blocks[0].sheet} (déduit)` + (s ? ' · ' + s : '');
    // 7. demande au format SheetIO
    const req = { network: null, partylines: [], profiles: [], nsa: [], beltpacks: [], ignored: [] };
    for (const p of pls) req.partylines.push({ name: p.name, enabled: true, showOnReply: true, ref: ref('Partyline ' + p.name) });
    chans.forEach((c, i) => req.nsa.push({ name: 'NSA ' + (Math.floor(i / NSA_CH) + 1), ip: '', pair: (i % NSA_CH) + 1, type: c.type, nameA: c.name, nameB: '', ref: ref('NSA ' + c.name) }));
    for (const pr of profiles) {
      const k = pr.keys.map((x) => x.t); while (k.length < MAX_KEYS) k.push('');
      req.profiles.push({ name: pr.name, bpName: pr.node.name.slice(0, 24), keys: k, reply: 'Reply', ref: ref('Profil ' + pr.name), cols: [] });
    }
    let uid = (opts.firstUid || 1);
    for (const pr of profiles) {
      const n = pr.node;
      for (let i = 0; i < n.count; i++) {
        const nm = n.people[i] || (n.count > 1 ? `${n.name} ${i + 1}` : n.name);
        req.beltpacks.push({ name: nm.slice(0, 24), uid: uid++, profile: pr.name, serial: '', note: n.count > 1 ? `${n.name} ${i + 1}/${n.count}` : '', ref: ref('Beltpack ' + nm) });
      }
    }
    const report = {
      sheets: [...new Set(blocks.map((b) => b.sheet))], kind: blocks[0].kind, xMode: G.xMode,
      persons: nodes.map((n) => ({ name: n.name, count: n.count, people: n.people })),
      partylines: pls.map((p) => ({ name: p.name, tal: [...p.tal].map((n) => n.name), listen: [...p.listen].map((n) => n.name), talk: [...p.talk].map((n) => n.name), forced: p.forced })),
      nsa: chans.map((c, i) => ({ name: c.name, type: c.type, nsa: 'NSA ' + (Math.floor(i / NSA_CH) + 1), pair: (i % NSA_CH) + 1, users: c.users.map((y) => y.node.name + (y.u.talk && y.u.listen ? '' : y.u.talk ? ' (parle)' : ' (écoute)')) })),
      profiles: profiles.map((p) => ({ name: p.name, count: p.node.count, keys: p.all.map((k) => k.t) })),
      warnings,
    };
    return { req, report };
  }

  // modèle de matrice à remplir
  function templateSheets() {
    const who = ['REGIE', 'SON x2', 'LUMIERE x3', 'POURSUITE x3', 'PLATEAU', 'VIDEO'];
    const cols = ['REGIE', 'SON', 'LUMIERE', 'POURSUITE', 'PLATEAU', 'VIDEO', 'GENERAL', 'PRGM', 'ORDRE HP', 'MATRICE (4 fils)'];
    const X = {
      'REGIE': ['', 'X', 'X', 'X', 'X', '', 'X', 'L', 'T', 'X'],
      'SON x2': ['', '', '', '', 'X', '', 'X', 'L', '', ''],
      'LUMIERE x3': ['', '', '', 'X', '', '', 'X', '', '', ''],
      'POURSUITE x3': ['', '', '', '', '', '', 'X', '', '', ''],
      'PLATEAU': ['', '', '', '', '', '', 'X', 'L', '', ''],
      'VIDEO': ['', '', '', '', '', '', 'X', 'L', '', ''],
    };
    return [
      { name: 'Matrice', widths: [22, 9, 9, 10, 11, 10, 9, 10, 9, 11, 16], rows: [['Qui \\ À qui', ...cols], ...who.map((w) => [w, ...X[w]])] },
      { name: 'Lisez-moi', header: false, widths: [26, 110], rows: [
        ['Matrice « qui parle à qui »', ''],
        ['Lignes', 'Un poste par ligne. « LUMIERE x3 » = 3 beltpacks avec le même profil. Une colonne Nb / Qté marche aussi, ainsi qu\'une colonne Nom (noms des personnes, séparés par des virgules).'],
        ['Colonnes postes', 'Les mêmes noms que les lignes. Remplir une seule moitié du tableau suffit : X = les deux se parlent et s\'entendent.'],
        ['', 'Si les deux moitiés sont remplies, X = la ligne parle à la colonne (sens unique si la case symétrique est vide).'],
        ['Colonnes partylines', 'GENERAL, TOUS, ou un nom commençant par PL / Partyline / Conf : X = le poste est sur cette partyline.'],
        ['Colonnes externes', 'Les autres colonnes (PRGM, ORDRE HP, MATRICE, CAMERA…) deviennent des canaux NSA. Précise au besoin (4 fils), (entrée) ou (sortie) après le nom.'],
        ['Cases', 'X, oui, 1 = parle et écoute · T ou P = parle seulement · L ou E = écoute seulement · vide ou - = rien.'],
        ['Résultat', 'L\'outil déduit les partylines (le moins possible, personne n\'entend quelqu\'un qu\'il ne doit pas entendre), les profils, les touches (6 max), les NSA et le plan d\'appairage. Tu vois tout avant d\'importer.'],
        ['Format', 'Une forme liste marche aussi : Poste | Parle avec | Écoute, avec des noms séparés par des virgules (ou « tous »).'],
      ], italic: [] },
    ];
  }

  const api = { infer, findBlocks, parseMark, parseName, templateSheets };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MatrixInfer = api;
})(typeof window !== 'undefined' ? window : globalThis);
