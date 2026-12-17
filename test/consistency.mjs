// Vérifie que le recalcul de la liste "Audio Usage" redonne celle des fichiers réels,
// puis applique une série de modifications et vérifie que le fichier produit se relit correctement.
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path';
const require = createRequire(import.meta.url); const C = require('../src/bol-core.js');
const files = process.argv.slice(2).flatMap((p) => fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter((f) => f.endsWith('.bol')).map((f) => path.join(p, f)) : [p]);
let bad = 0;
for (const f of files) {
  const cfg = await C.load(new Uint8Array(fs.readFileSync(f)));
  for (const e of [...cfg.profiles.list, ...cfg.beltpacks.list]) {
    const rebuilt = C.rebuildAudioUsage(e.audio, e.keys);
    if (JSON.stringify(rebuilt) !== JSON.stringify(e.audio)) { bad++; console.log('DIFF audio', path.basename(f), e.name, JSON.stringify(e.audio), '=>', JSON.stringify(rebuilt)); }
  }
  // modifications
  const pl = C.addPartyline(cfg.partylines.list.length < 12 ? cfg : (C.removePartyline(cfg, cfg.partylines.list.at(-1).id), cfg), 'TEST PL');
  const pr = C.addProfile(cfg, 'TEST PROFIL', 0);
  const keys = C.emptyKeys(cfg.v11);
  keys[0] = { func: C.funcCode(cfg, 'tal'), mode: 2, prio: 0, group: 0, action: 1, dests: [{ type: C.DEST.PARTYLINE, id: pl.id }] };
  C.setKeys(cfg, pr, keys);
  if (cfg.beltpacks.list[0]) C.applyProfileToBeltpack(cfg, cfg.beltpacks.list[0], pr.id);
  const nsa = C.addIoDevice(cfg, 'NSA TEST');
  C.setPairMode(cfg, nsa.id, 0, 2, '4W TEST'); C.setPairMode(cfg, nsa.id, 1, 1, 'SPLIT'); C.setPairMode(cfg, nsa.id, 2, 3, 'IN'); C.setPairMode(cfg, nsa.id, 3, 4, 'OUT');
  const out = await C.save(cfg);
  const back = await C.load(out);
  const ok = back.warnings.length === 0 && back.partylines.list.some((p) => p.name === 'TEST PL') && back.profiles.list.some((p) => p.name === 'TEST PROFIL')
    && back.io.list.some((n) => n.name === 'NSA TEST') && back.audio.list.filter((c) => c.dev === nsa.id).length === 5 && C.eq(C.serializeRaw(back), back.originalRaw);
  console.log(ok ? 'OK  ' : 'FAIL', 'modifs', path.basename(f), back.warnings);
  if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
