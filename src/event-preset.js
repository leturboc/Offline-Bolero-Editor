/*
 * Bolero Offline Editor — créateur de config par modèles (captation, conférence, congrès ITC…)
 *
 * Un modèle décrit une config type, entièrement modifiable :
 *   { title, network, partylines:[{name}], nsa:[{nsa, pair, type, name, out, ao:[partyline sortie en permanence]}],
 *     profiles:[{name, bpName, count, keys:[7 × {f, d, m}], ao:[noms écoutés en permanence (onglet Always-On)]}] }
 *   f = '' | tal | talk | tl | listen | monitor | reply | beep ; d = destination (nom) ; m = null (défaut) | 0 Momentary | 1 Latching | 2 Auto
 * toRequest() le transforme en demande (même format que l'import tableur), appliquée par SheetIO.applyRequest.
 */
(function (root) {
  'use strict';

  const MAX_KEYS = 6, MAX_PL = 12, MAX_IEM = 6;
  const FUNCS = ['', 'tal', 'talk', 'tl', 'listen', 'monitor', 'reply', 'beep'];
  const FUNC_LABEL = { '': '—', tal: 'TAL', talk: 'Talk', tl: 'T&L', listen: 'Listen', monitor: 'Monitor', reply: 'Reply', beep: 'Beep' };
  const FUNC_LONG = { '': 'None', tal: 'Talk - Always Listen', talk: 'Talk', tl: 'Talk & Listen', listen: 'Listen', monitor: 'Monitor', reply: 'Reply', beep: 'Notification / Beep' };
  const NO_DEST = { '': 1, reply: 1, beep: 1 };
  const MODES = ['momentary', 'latching', 'auto'];
  const PAIR_TYPES = ['Input only', 'Output only', '4-Wire', '4-Wire split'];
  const defMode = (f) => (f === 'tal' ? 2 : 0);

  const K = (f = '', d = '', m = null) => ({ f, d, m });
  // destination spéciale des touches communes : la partyline qui porte le nom du profil (ou de ses beltpacks)
  const SERVICE = '@service';
  const blankCommon = () => [K(), K(), K(), K(), K(), K(), K()];
  const blankKeys = () => [K(), K(), K(), K(), K(), K(), K('reply')];
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const up = (s) => String(s || '').trim().toUpperCase();

  // ------------------------------------------------------------ demande (format import) <- modèle
  function cell(k) {
    if (!k || !k.f) return 'None';
    if (NO_DEST[k.f]) return k.f === 'reply' ? 'Reply' : 'Beep';
    if (!String(k.d || '').trim()) return 'None';
    const m = k.m == null ? null : +k.m;
    return FUNC_LABEL[k.f] + ' ' + String(k.d).trim() + (m != null && m !== defMode(k.f) ? ' (' + MODES[m] + ')' : '');
  }
  // touches réelles d'un profil : touches communes du modèle par-dessus, « son service » résolu
  function serviceOf(t, p) {
    const pl = t.partylines.find((x) => up(x.name) && (up(x.name) === up(p.name) || (up(p.bpName) && up(x.name) === up(p.bpName))));
    return pl ? pl.name.trim() : '';
  }
  function effKeys(t, p) {
    const com = t.common || [];
    return p.keys.map((k, i) => {
      const c = com[i] && com[i].f ? com[i] : k;
      if (c.d !== SERVICE) return c;
      const d = serviceOf(t, p); return d ? K(c.f, d, c.m) : K();
    });
  }
  function plan(t) {
    const rows = []; let uid = 1;
    for (const p of t.profiles) {
      const n = Math.max(0, parseInt(p.count, 10) || 0); const base = String(p.bpName || p.name).trim() || p.name;
      for (let i = 0; i < n; i++) rows.push({ name: (n > 1 ? base + ' ' + (i + 1) : base).slice(0, 24), uid: uid++, profile: p.name });
    }
    return rows;
  }
  function toRequest(t) {
    const req = { network: { name: String(t.network || 'EVENEMENT').trim().slice(0, 32) || 'EVENEMENT' }, partylines: [], profiles: [], nsa: [], beltpacks: [], ignored: [], warnings: check(t) };
    for (const p of t.partylines) if (String(p.name || '').trim()) req.partylines.push({ name: p.name.trim(), enabled: p.enabled !== false, showOnReply: p.showOnReply !== false, ref: 'Modèle, Partyline ' + p.name });
    for (const x of t.nsa) if (String(x.nsa || '').trim()) { const n = { name: x.nsa.trim(), ip: '', pair: +x.pair, type: x.type, nameA: x.name || '', nameB: x.out || '', ref: `Modèle, ${x.nsa} paire ${x.pair}` }; if (Array.isArray(x.ao) && x.type !== 'Input only') n.alwaysOn = x.ao.map((v) => String(v || '').trim()).filter(Boolean); req.nsa.push(n); }
    for (const p of t.profiles) {
      if (!String(p.name || '').trim()) continue;
      const ek = effKeys(t, p);
      const pr = { name: p.name.trim(), bpName: String(p.bpName || '').trim(), keys: ek.slice(0, MAX_KEYS).map(cell), reply: cell(ek[6]), ref: 'Modèle, profil ' + p.name, cols: [] };
      if (Array.isArray(p.ao)) pr.alwaysOn = p.ao.map((x) => String(x || '').trim()).filter(Boolean);
      req.profiles.push(pr);
    }
    for (const r of plan(t)) req.beltpacks.push({ name: r.name, uid: r.uid, profile: r.profile, serial: '', note: '', ref: 'Modèle, ' + r.name });
    return req;
  }
  // destinations proposées : partylines puis canaux NSA (avec leur sens)
  function destinations(t) {
    const out = t.partylines.filter((p) => String(p.name || '').trim()).map((p) => ({ name: p.name.trim(), kind: 'Partyline' }));
    for (const x of t.nsa) {
      if (x.type === 'Input only' && x.name) out.push({ name: x.name, kind: 'Input' });
      else if (x.type === 'Output only' && x.name) out.push({ name: x.name, kind: 'Output' });
      else if (x.type === '4-Wire' && x.name) out.push({ name: x.name, kind: '4-Wire' });
      else if (x.type === '4-Wire split') { if (x.name) out.push({ name: x.name, kind: 'Input' }); if (x.out) out.push({ name: x.out, kind: 'Output' }); }
    }
    return out;
  }
  const ALLOWED = { tal: ['Partyline'], talk: ['Partyline', '4-Wire', 'Output'], tl: ['Partyline', '4-Wire'], listen: ['Partyline', '4-Wire', 'Input'], monitor: ['Partyline', '4-Wire', 'Input'] };
  // contrôles avant création (en clair, par ligne)
  function check(t) {
    const w = [];
    const pls = t.partylines.map((p) => up(p.name)).filter(Boolean);
    if (pls.length > MAX_PL) w.push(`${pls.length} partylines : 12 maximum.`);
    [...new Set(pls.filter((n, i) => pls.indexOf(n) !== i))].forEach((n) => w.push(`Partyline « ${n} » en double.`));
    const seen = new Set();
    for (const x of t.nsa) {
      const k = up(x.nsa) + '#' + x.pair;
      if (!up(x.nsa)) { w.push('Une ligne NSA sans nom.'); continue; }
      if (!(x.pair >= 1 && x.pair <= MAX_IEM)) w.push(`${x.nsa} : paire ${x.pair} (1 à 6).`);
      if (seen.has(k)) w.push(`${x.nsa} : paire ${x.pair} utilisée deux fois.`); seen.add(k);
      if (!String(x.name || '').trim()) w.push(`${x.nsa} paire ${x.pair} : canal sans nom.`);
      (x.ao || []).forEach((n) => { if (!t.partylines.some((p) => up(p.name) === up(n))) w.push(`${x.nsa} paire ${x.pair} : la partyline « ${n} » à sortir n'existe pas.`); });
    }
    const dests = destinations(t); const names = new Set(t.profiles.map((p) => up(p.name)));
    if (names.size !== t.profiles.filter((p) => up(p.name)).length) w.push('Deux profils ont le même nom.');
    for (const p of t.profiles) {
      if (!up(p.name)) { w.push('Un profil sans nom.'); continue; }
      effKeys(t, p).forEach((k, i) => {
        if (!k.f || NO_DEST[k.f]) return;
        const where = `${p.name}, ${i === 6 ? 'Reply' : 'Key ' + (i + 1)}`;
        if (i === 6) { w.push(`${where} : seulement Reply, Beep ou rien.`); return; }
        if (!String(k.d || '').trim()) { w.push(`${where} : choisis une destination.`); return; }
        const ds = dests.filter((d) => up(d.name) === up(k.d));
        if (!ds.length) w.push(`${where} : « ${k.d} » n'existe pas (ni partyline ni canal NSA).`);
        else if (!ds.some((d) => ALLOWED[k.f].includes(d.kind))) w.push(`${where} : ${FUNC_LONG[k.f]} impossible vers ${ds[0].kind} « ${k.d} ».`);
      });
      (p.ao || []).forEach((n) => { if (!dests.some((d) => up(d.name) === up(n) && ALLOWED.listen.includes(d.kind))) w.push(`${p.name}, écoute permanente : « ${n} » n'existe pas (partyline, 4-Wire ou Input).`); });
    }
    (t.common || []).forEach((k, i) => {
      if (!k.f || NO_DEST[k.f]) return;
      const where = `Touches communes, ${i === 6 ? 'Reply' : 'Key ' + (i + 1)}`;
      if (i === 6) w.push(`${where} : seulement Reply, Beep ou rien.`);
      else if (!String(k.d || '').trim()) w.push(`${where} : choisis une destination.`);
    });
    const n = plan(t).length; if (n > 999) w.push('Plus de 999 beltpacks.');
    return w;
  }
  // informations (pas des erreurs) : profils sans partyline de service
  function infos(t) {
    const out = [];
    (t.common || []).forEach((k, i) => {
      if (k.d !== SERVICE || !k.f) return;
      const none = t.profiles.filter((p) => up(p.name) && !serviceOf(t, p)).map((p) => p.name);
      if (none.length) out.push(`Key ${i + 1} « son service » : pas de partyline à leur nom pour ${none.join(', ')} (touche vide).`);
    });
    return out;
  }
  // une partyline par profil (pour la touche « son service »)
  function addServicePartylines(t) {
    let n = 0;
    for (const p of t.profiles) {
      if (!up(p.name) || serviceOf(t, p) || t.partylines.filter((x) => up(x.name)).length >= MAX_PL) continue;
      t.partylines.push({ name: p.name.trim() }); n++;
    }
    return n;
  }
  // renommer une partyline / un canal : les touches suivent
  function renameDest(t, from, to) {
    if (!up(from) || up(from) === up(to)) return;
    for (const k of [].concat(...t.profiles.map((p) => p.keys), t.common || [])) if (k.d !== SERVICE && up(k.d) === up(from)) k.d = to;
    for (const p of [...t.profiles, ...t.nsa]) if (p.ao) p.ao = p.ao.map((n) => (up(n) === up(from) ? to : n));
  }

  // ------------------------------------------------------------ modèle <- config ouverte (.bol)
  function fromConfig(C, cfg, planRows = []) {
    const L = (k) => (cfg[k] ? cfg[k].list : []);
    const t = { title: (cfg.network ? cfg.network.name : 'Modèle'), network: cfg.network ? cfg.network.name : '', partylines: [], nsa: [], profiles: [], common: blankCommon(), skipped: [] };
    for (const p of L('partylines')) t.partylines.push({ name: p.name, enabled: !!p.enabled, showOnReply: !!p.showOnReply });
    for (const n of L('io')) n.pairs.forEach((pr, i) => {
      if (!pr.mode) return;
      const ch = L('audio').filter((c) => c.dev === n.id && c.ch === i); const nm = (ty) => (ch.find((c) => c.type === ty) || {}).name || '';
      const type = C.PAIR_MODES[pr.mode];
      const name = pr.mode === 1 ? nm(5) : pr.mode === 2 ? nm(3) : pr.mode === 3 ? nm(5) : nm(6);
      const outCh = L('audio').find((c) => c.dev === n.id && c.ch === i && (c.type === 6 || c.type === 3));
      const ao = ((outCh && C.channelAlwaysOn(cfg, outCh)) || []).filter((d) => d.type === 2).map((d) => C.destName(cfg, d)).filter(Boolean);
      t.nsa.push(Object.assign({ nsa: n.name, pair: i + 1, type, name, out: pr.mode === 1 ? nm(6) : '' }, ao.length ? { ao } : {}));
    });
    const bps = L('beltpacks');
    for (const p of L('profiles')) {
      if (!p.ok) { t.skipped.push(`profil ${p.name} (non lisible)`); continue; }
      const used = p.keys.slice(0, 6).some((k) => C.funcInfo(cfg, k.func).id !== 'none' && C.funcInfo(cfg, k.func).id !== 'reply');
      if (p.id === 0 && !used) continue; // Default Profile vide : déjà dans le modèle vierge
      const nBp = bps.filter((b) => b.profile === p.id).length || planRows.filter((r) => up(r.profile) === up(p.name)).length;
      const keys = p.keys.slice(0, 7).map((k, i) => {
        const fi = C.funcInfo(cfg, k.func);
        if (fi.id === 'none') return K();
        if (fi.raw || !FUNCS.includes(fi.id)) { t.skipped.push(`${p.name} ${i === 6 ? 'Reply' : 'Key ' + (i + 1)} (${C.keyText(cfg, k)})`); return K(); }
        if (NO_DEST[fi.id]) return K(fi.id, '', k.mode === 0 ? null : k.mode);
        const d = k.dests.find((x) => x.type); if (!d) return K();
        if (d.type === 1) { t.skipped.push(`${p.name} Key ${i + 1} → beltpack (propre au réseau)`); return K(); }
        return K(fi.id, C.destName(cfg, d), k.mode === defMode(fi.id) ? null : k.mode);
      });
      while (keys.length < 7) keys.push(K());
      const ao = (C.alwaysOnListen(cfg, p) || []).map((d) => C.destName(cfg, d)).filter(Boolean);
      t.profiles.push(Object.assign({ name: p.name, bpName: p.bpName && up(p.bpName) !== up(p.name) ? p.bpName : '', count: nBp || 1, keys }, ao.length ? { ao } : {}));
    }
    detectCommon(t);
    return t;
  }
  // touches identiques sur tous les profils -> touches communes (dont « son service »)
  function detectCommon(t) {
    t.common = blankCommon();
    const P = t.profiles; if (P.length < 2) return t;
    for (let i = 0; i < 7; i++) {
      const k0 = P[0].keys[i]; if (!k0.f) continue;
      if (P.every((p) => cell(p.keys[i]) === cell(k0) && p.keys[i].f === k0.f)) { t.common[i] = clone(k0); continue; }
      if (!NO_DEST[k0.f] && P.every((p) => p.keys[i].f === k0.f && p.keys[i].m === k0.m && serviceOf(t, p) && up(p.keys[i].d) === up(serviceOf(t, p)))) t.common[i] = K(k0.f, SERVICE, k0.m);
    }
    return t;
  }

  // ------------------------------------------------------------ modèles fournis
  function captation() {
    const tal = (d, m = null) => K('tal', d, m);
    const P = (name, count, keys) => ({ name, bpName: name === 'CADREUR' ? 'CAM' : '', count, keys: keys.concat(Array(6 - keys.length).fill(0).map(() => K())).concat([K('reply')]) });
    return {
      title: 'Captation / conférence', network: 'CONFERENCE', common: blankCommon(),
      partylines: ['GENERAL', 'CAPTA', 'SON', 'LIGHT', 'VIDEO', 'PLATEAU'].map((name) => ({ name })),
      nsa: [{ nsa: 'NSA IEM', pair: 1, type: 'Output only', name: 'IEM PRES', out: '' }],
      profiles: [
        P('REAL', 1, [tal('CAPTA'), tal('GENERAL'), K('talk', 'IEM PRES'), tal('SON'), tal('LIGHT'), tal('VIDEO')]),
        P('TOP', 1, [tal('CAPTA'), tal('GENERAL'), K('talk', 'IEM PRES'), tal('PLATEAU'), tal('SON'), tal('VIDEO')]),
        P('VISION', 1, [tal('CAPTA'), tal('GENERAL'), tal('LIGHT'), tal('VIDEO')]),
        P('CADREUR', 4, [tal('CAPTA'), tal('GENERAL')]),
        P('SON', 2, [tal('SON'), tal('GENERAL'), tal('PLATEAU')]),
        P('LIGHT', 2, [tal('LIGHT'), tal('GENERAL'), tal('PLATEAU')]),
        P('VIDEO', 2, [tal('VIDEO'), tal('GENERAL'), tal('PLATEAU')]),
        P('PLATEAU', 1, [tal('PLATEAU'), tal('GENERAL'), tal('SON'), tal('LIGHT'), tal('VIDEO')]),
        P('DIR TECH', 1, [tal('GENERAL'), tal('CAPTA'), tal('SON'), tal('LIGHT'), tal('VIDEO'), tal('PLATEAU')]),
      ],
    };
  }
  // congrès avec régie ITC : ALL en Key 1, service en Key 2, ligne ITC en Key 5, retour PRGM en Key 6
  function congres() {
    const tal = (d, m = null) => K('tal', d, m);
    const tail = () => [K('tl', 'ITC'), K('listen', 'PRGM'), K('reply')];
    const P = (name, count, k1to4) => ({ name, bpName: '', count, keys: k1to4.concat(Array(4 - k1to4.length).fill(0).map(() => K())).concat(tail()) });
    return {
      title: 'Congrès (régie ITC)', network: 'CONGRES', common: [K(), K(), K(), K(), K('tl', 'ITC'), K('listen', 'PRGM'), K('reply')],
      partylines: ['ALL', 'SON', 'LIGHT', 'VIDEO', 'REAL', 'TOP', 'CAMERA', 'POURSUITE', 'ITC'].map((name) => ({ name })),
      nsa: [{ nsa: 'REGIE', pair: 1, type: 'Input only', name: 'PRGM', out: '' }, { nsa: 'REGIE', pair: 2, type: 'Output only', name: 'TO PRESENTATEUR', out: '' }],
      profiles: [
        P('ITC', 1, [tal('ALL'), tal('SON'), tal('LIGHT'), tal('VIDEO')]),
        P('SON', 2, [tal('ALL', 0), tal('SON')]),
        P('LIGHT', 2, [tal('ALL', 0), tal('LIGHT')]),
        P('VIDEO', 2, [tal('ALL', 0), tal('VIDEO')]),
        P('PROD', 1, [tal('ALL')]),
        P('REAL', 1, [tal('ALL', 0), tal('CAMERA'), tal('TOP'), K('talk', 'TO PRESENTATEUR')]),
        P('TOP', 1, [tal('ALL', 0), tal('TOP'), K(), K('talk', 'TO PRESENTATEUR')]),
        P('CAMERA', 3, [tal('ALL'), tal('CAMERA')]),
        P('POURSUITE', 2, [tal('ALL'), tal('POURSUITE')]),
      ],
    };
  }
  // congrès, variante chef ITC : chaque partyline sort sur un canal NSA (Output) vers une petite console de monitoring ;
  // le beltpack du chef sert à parler
  function congresChef() {
    const t = congres();
    t.title = 'Congrès + chef ITC (monitoring des partylines sur NSA)';
    const itc = t.profiles.find((p) => p.name === 'ITC');
    itc.name = 'CHEF ITC'; itc.bpName = 'CHEF ITC';
    itc.keys = [K('tal', 'ALL'), K('talk', 'SON'), K('talk', 'LIGHT'), K('talk', 'VIDEO'), K('tl', 'ITC'), K('listen', 'PRGM'), K('reply')];
    t.partylines.forEach((p, i) => t.nsa.push({ nsa: i < 6 ? 'MONITOR 1' : 'MONITOR 2', pair: (i % 6) + 1, type: 'Output only', name: ('MON ' + p.name).slice(0, 24), out: '', ao: [p.name] }));
    return t;
  }
  const BUILTINS = [captation, congres, congresChef];
  function empty() { return { title: 'Nouveau modèle', network: 'EVENEMENT', common: blankCommon(), partylines: [{ name: 'GENERAL' }], nsa: [], profiles: [{ name: 'POSTE', bpName: '', count: 1, keys: [K('tal', 'GENERAL')].concat([K(), K(), K(), K(), K(), K('reply')]) }] }; }

  // nettoie un modèle importé (fichier .json) : champs manquants, types
  function sanitize(x) {
    if (!x || typeof x !== 'object' || !Array.isArray(x.profiles)) throw new Error('Ce fichier n\'est pas un modèle Bolero Offline Editor.');
    const s = (v, n = 32) => String(v ?? '').slice(0, n);
    const key = (k) => { k = k || {}; const f = FUNCS.includes(k.f) ? k.f : ''; const m = k.m == null || k.m === '' ? null : Math.max(0, Math.min(2, parseInt(k.m, 10) || 0)); return K(f, s(k.d), m); };
    return {
      title: s(x.title || 'Modèle importé', 60), network: s(x.network || 'EVENEMENT'),
      common: (() => { const c = (Array.isArray(x.common) ? x.common : []).slice(0, 7).map(key); while (c.length < 7) c.push(K()); return c; })(),
      partylines: (x.partylines || []).slice(0, 32).map((p) => ({ name: s(p && p.name) })),
      nsa: (x.nsa || []).slice(0, 60).map((n) => Object.assign({ nsa: s(n.nsa, 24), pair: Math.max(1, Math.min(6, parseInt(n.pair, 10) || 1)), type: PAIR_TYPES.includes(n.type) ? n.type : 'Output only', name: s(n.name, 24), out: s(n.out, 24) }, Array.isArray(n.ao) ? { ao: n.ao.slice(0, 4).map((v) => s(v, 24)).filter(Boolean) } : {})),
      profiles: x.profiles.slice(0, 60).map((p) => { const keys = (Array.isArray(p.keys) ? p.keys : []).slice(0, 7).map(key); while (keys.length < 7) keys.push(K()); const o = { name: s(p.name, 24), bpName: s(p.bpName, 24), count: Math.max(0, Math.min(999, parseInt(p.count, 10) || 0)), keys }; if (Array.isArray(p.ao)) o.ao = p.ao.slice(0, 32).map((n) => s(n, 24)).filter(Boolean); return o; }),
    };
  }
  const count = (t) => plan(t).length;

  const api = { SERVICE, blankCommon, effKeys, serviceOf, infos, addServicePartylines, detectCommon, MAX_KEYS, MAX_PL, MAX_IEM, FUNCS, FUNC_LABEL, FUNC_LONG, NO_DEST, MODES, PAIR_TYPES, defMode, K, blankKeys, clone, toRequest, plan, count, check, destinations, renameDest, fromConfig, BUILTINS, empty, sanitize, cell, ALLOWED };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EventPreset = api;
})(typeof window !== 'undefined' ? window : globalThis);
