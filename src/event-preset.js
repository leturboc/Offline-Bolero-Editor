/*
 * Bolero Offline Editor — assistant « événement » (captation, conférence, spectacle…)
 * Fabrique une demande (même format que l'import tableur) à partir de quelques chiffres :
 * nombre de postes par service, réal / top / vision, IEM présentateur via NSA.
 * La demande est ensuite appliquée avec SheetIO.applyRequest (partylines, profils, NSA, plan d'appairage).
 */
(function (root) {
  'use strict';

  const DEFAULTS = {
    name: 'CONFERENCE',
    real: true, top: true, vision: true, dirtech: true,
    cams: 4, son: 2, light: 2, video: 2, plateau: 1,
    iem: 1, iemReal: true, iemTop: true, iemPlateau: false,
  };
  const MAX_KEYS = 6, MAX_PL = 12, MAX_IEM = 6;

  // nombre de beltpacks demandés
  function count(o) {
    return (o.real ? 1 : 0) + (o.top ? 1 : 0) + (o.vision ? 1 : 0) + (o.dirtech ? 1 : 0) + (+o.cams || 0) + (+o.son || 0) + (+o.light || 0) + (+o.video || 0) + (+o.plateau || 0);
  }

  function build(opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    for (const k of ['cams', 'son', 'light', 'video', 'plateau']) o[k] = Math.max(0, Math.min(99, parseInt(o[k], 10) || 0));
    o.iem = Math.max(0, Math.min(MAX_IEM, parseInt(o.iem, 10) || 0));
    const warnings = [];
    const req = { network: { name: String(o.name || 'EVENEMENT').trim().slice(0, 32) || 'EVENEMENT' }, partylines: [], profiles: [], nsa: [], beltpacks: [], ignored: [], warnings };

    // ---- partylines : GENERAL + une par service présent
    const capta = o.cams > 0 || o.vision || o.real || o.top;
    const PL = { GENERAL: true, CAPTA: capta, SON: o.son > 0, LIGHT: o.light > 0, VIDEO: o.video > 0, PLATEAU: o.plateau > 0 };
    for (const n of Object.keys(PL)) if (PL[n]) req.partylines.push({ name: n, enabled: true, showOnReply: true, ref: 'Assistant' });
    if (req.partylines.length > MAX_PL) warnings.push('Plus de 12 partylines : les dernières ne seront pas créées.');

    // ---- NSA : IEM présentateur en Output only (une NSA-002A = 6 paires)
    const iemNames = [];
    for (let i = 0; i < o.iem; i++) {
      const n = o.iem === 1 ? 'IEM PRES' : 'IEM PRES ' + (i + 1);
      iemNames.push(n);
      req.nsa.push({ name: 'NSA IEM', ip: '', pair: i + 1, type: 'Output only', nameA: n, nameB: '', ref: 'Assistant, NSA IEM paire ' + (i + 1) });
    }
    const iemKeys = iemNames.map((n) => 'Talk ' + n + ' (momentary)');

    // ---- profils : touches par ordre d'importance, coupées à 6
    const tal = (n) => (PL[n] ? ['TAL ' + n] : []);
    const prof = [];
    const add = (name, wanted, n) => {
      if (!n) return;
      const keys = wanted.flat().filter(Boolean);
      if (keys.length > MAX_KEYS) warnings.push(`Profil ${name} : ${keys.length} touches voulues, 6 max — sans touche : ${keys.slice(MAX_KEYS).map((k) => k.replace(/^(TAL|Talk) /, '').replace(/ \(momentary\)$/, '')).join(', ')}.`);
      prof.push({ name, keys: keys.slice(0, MAX_KEYS), n });
    };
    add('REAL', [tal('CAPTA'), tal('GENERAL'), o.iemReal ? iemKeys : [], tal('SON'), tal('LIGHT'), tal('VIDEO'), o.top ? [] : tal('PLATEAU')], o.real ? 1 : 0);
    add('TOP', [tal('CAPTA'), tal('GENERAL'), o.iemTop ? iemKeys : [], tal('PLATEAU'), tal('SON'), tal('VIDEO'), o.real ? [] : tal('LIGHT')], o.top ? 1 : 0);
    add('VISION', [tal('CAPTA'), tal('GENERAL'), tal('LIGHT'), tal('VIDEO')], o.vision ? 1 : 0);
    add('CADREUR', [tal('CAPTA'), tal('GENERAL')], o.cams);
    add('SON', [tal('SON'), tal('GENERAL'), tal('PLATEAU')], o.son);
    add('LIGHT', [tal('LIGHT'), tal('GENERAL'), tal('PLATEAU')], o.light);
    add('VIDEO', [tal('VIDEO'), tal('GENERAL'), tal('PLATEAU')], o.video);
    add('PLATEAU', [tal('PLATEAU'), tal('GENERAL'), o.iemPlateau ? iemKeys : [], tal('SON'), tal('LIGHT'), tal('VIDEO')], o.plateau);
    add('DIR TECH', [tal('GENERAL'), tal('CAPTA'), tal('SON'), tal('LIGHT'), tal('VIDEO'), tal('PLATEAU')], o.dirtech ? 1 : 0);
    if (o.iem && !o.iemReal && !o.iemTop && !o.iemPlateau) warnings.push('IEM présentateur : personne n\'a de touche pour lui parler.');
    for (const p of prof) {
      const keys = p.keys.concat(Array(MAX_KEYS - p.keys.length).fill('None'));
      req.profiles.push({ name: p.name, bpName: '', keys, reply: null, ref: 'Assistant, profil ' + p.name, cols: [] });
    }

    // ---- plan d'appairage : un beltpack par personne, IDs 1..N dans l'ordre
    let uid = 1;
    for (const p of prof) {
      const base = p.name === 'CADREUR' ? 'CAM' : p.name;
      for (let i = 0; i < p.n; i++) {
        const name = p.name === 'CADREUR' || p.n > 1 ? base + ' ' + (i + 1) : base;
        req.beltpacks.push({ name, uid: uid++, profile: p.name, serial: '', note: '', ref: 'Assistant, ' + name });
      }
    }
    return req;
  }

  const api = { DEFAULTS, build, count, MAX_IEM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EventPreset = api;
})(typeof window !== 'undefined' ? window : globalThis);
