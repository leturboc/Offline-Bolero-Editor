// Créateur de config : modèles au hasard (partylines, NSA, profils, touches) -> config valide qui se relit sans avertissement.
// Usage : node test/event-preset.cjs [graine]
const fs = require('fs');
const path = require('path');
const C = require('../src/bol-core.js');
const S = require('../src/sheet-io.js');
const E = require('../src/event-preset.js');
let seed = +(process.argv[2] || 1);
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const tpl = new Uint8Array(fs.readFileSync(path.join(__dirname, '../src/template-blank.bol')));
function randomTemplate(n) {
  const t = { title: 'T' + n, network: 'NET ' + n, partylines: [], nsa: [], profiles: [] };
  const npl = 1 + Math.floor(rnd() * 12);
  for (let i = 0; i < npl; i++) t.partylines.push({ name: 'PL' + i });
  const nn = Math.floor(rnd() * 8);
  for (let i = 0; i < nn; i++) { const x = { nsa: 'NSA ' + (i < 6 ? 'A' : 'B'), pair: (i % 6) + 1, type: pick(E.PAIR_TYPES), name: 'CH' + i, out: 'CHO' + i }; if (x.type !== 'Input only' && rnd() < 0.5) x.ao = [pick(t.partylines).name]; t.nsa.push(x); }
  const np = 1 + Math.floor(rnd() * 10);
  for (let r = 0; r < np; r++) {
    const keys = E.blankKeys();
    for (let i = 0; i < 6; i++) {
      const f = pick(E.FUNCS);
      if (!f || E.NO_DEST[f]) { keys[i] = E.K(f); continue; }
      const ok = E.destinations(t).filter((d) => E.ALLOWED[f].includes(d.kind));
      keys[i] = ok.length ? E.K(f, pick(ok).name, rnd() < 0.3 ? Math.floor(rnd() * 3) : null) : E.K();
    }
    keys[6] = E.K(pick(['', 'reply', 'beep']));
    const pr = { name: 'P' + r, bpName: rnd() < 0.3 ? 'BP' + r : '', count: Math.floor(rnd() * 6), keys };
    // écoute permanente (onglet Always-On) au hasard
    if (rnd() < 0.4) { const ok = E.destinations(t).filter((d) => E.ALLOWED.listen.includes(d.kind)); pr.ao = ok.filter(() => rnd() < 0.5).map((d) => d.name); }
    t.profiles.push(pr);
  }
  // touches communes au hasard, dont « son service » (partyline au nom du profil)
  t.common = E.blankCommon();
  if (rnd() < 0.5) { E.addServicePartylines(t); t.common[1] = E.K(pick(['tal', 'tl', 'listen']), E.SERVICE); }
  if (rnd() < 0.5) t.common[0] = E.K('tal', t.partylines[0].name, pick([null, 0, 1]));
  if (rnd() < 0.5) t.common[6] = E.K(pick(['', 'reply', 'beep']));
  return t;
}
(async () => {
  let fails = 0; const all = E.BUILTINS.map((b) => b());
  for (let n = 0; n < 200; n++) all.push(randomTemplate(n));
  for (const t0 of all) {
    try {
      const t = E.sanitize(JSON.parse(JSON.stringify(t0)));
      const w = E.check(t); if (w.length) throw new Error('check : ' + w.join(' ; '));
      const req = E.toRequest(t);
      const cfg = await C.newFromTemplate(tpl, req.network.name);
      const rep = S.applyRequest(C, cfg, req);
      if (rep.errors.length) throw new Error(rep.errors.join(' ; '));
      if (rep.plan.length !== E.count(t)) throw new Error('plan');
      const c = await C.load(await C.save(cfg));
      if (c.warnings.length) throw new Error(c.warnings.join());
      // aller-retour : config -> modèle -> mêmes touches
      const back = E.fromConfig(C, c);
      for (const p of t.profiles) {
        const q = back.profiles.find((x) => x.name === p.name);
        if (!q) { if (E.effKeys(t, p).slice(0, 6).some((k) => k.f)) throw new Error('profil perdu ' + p.name); continue; }
        const qk = E.effKeys(back, q);
        E.effKeys(t, p).forEach((k, i) => { if (E.cell(k) !== E.cell(qk[i])) throw new Error(`${p.name} key ${i + 1} : ${E.cell(k)} != ${E.cell(qk[i])}`); });
        const A = (x) => (x.ao || []).map((n) => n.toUpperCase()).sort().join('|');
        if (A(p) !== A(q)) throw new Error(`${p.name} écoute permanente : ${A(p)} != ${A(q)}`);
        // Audio Usage : bit 0x02 posé exactement sur les destinations écoutées en permanence
        const cp = c.profiles.list.find((x) => x.name === p.name); const ao = C.alwaysOnListen(c, cp);
        for (const e of cp.audio) if (!!(e.flags & 2) !== ao.some((d) => d.type === e.type && d.id === e.id)) throw new Error(`${p.name} : bit Always-On faux sur ${e.type}:${e.id}`);
        for (const d of ao) if (!cp.audio.some((e) => e.type === d.type && e.id === d.id)) throw new Error(`${p.name} : ${d.type}:${d.id} absent de l'Audio Usage`);
      }
      // sorties NSA : la partyline sortie en permanence revient à l'identique
      for (const x of t.nsa) {
        const y = back.nsa.find((z) => z.nsa === x.nsa && z.pair === x.pair);
        const A = (v) => (v && v.type !== 'Input only' ? (v.ao || []).join('|').toUpperCase() : '');
        if (!y || A(x) !== A(y)) throw new Error(`${x.nsa} paire ${x.pair} : sortie ${A(x)} != ${y ? A(y) : '(perdu)'}`);
      }
    } catch (e) { fails++; console.log('ÉCHEC', t0.title, e.message); }
  }
  console.log(fails ? fails + ' échec(s)' : all.length + ' modèles OK');
  process.exit(fails ? 1 : 0);
})();
