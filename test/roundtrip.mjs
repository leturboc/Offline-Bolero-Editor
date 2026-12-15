// Usage : node test/roundtrip.mjs dossier_ou_fichiers.bol...
// Vérifie que chaque .bol est relu puis réécrit à l'identique (sans modification).
import { createRequire } from 'module';
import fs from 'fs'; import path from 'path';
const require = createRequire(import.meta.url);
const C = require('../src/bol-core.js');
let files = process.argv.slice(2).flatMap((p) => fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter((f) => f.endsWith('.bol')).map((f) => path.join(p, f)) : [p]);
let fail = 0;
for (const f of files) {
  const bytes = new Uint8Array(fs.readFileSync(f));
  const cfg = await C.load(bytes);
  const raw = C.serializeRaw(cfg);
  const same = C.eq(raw, cfg.originalRaw);
  const prof = cfg.profiles ? cfg.profiles.list.length : '-', bps = cfg.beltpacks ? cfg.beltpacks.list.length : '-';
  console.log((same ? 'OK  ' : 'FAIL') + ' ' + path.basename(f), `v11=${cfg.v11} PL=${cfg.partylines?.list.length} profils=${prof} BP=${bps} NSA=${cfg.io?.list.length} canaux=${cfg.audio?.list.length} triggers=${cfg.triggers?.list.length}`);
  if (cfg.warnings.length) console.log('   avertissements:', cfg.warnings);
  if (!same) fail++;
  // re-sauvegarde complète puis relecture
  const out = await C.save(cfg, { touchTimestamps: false });
  const back = await C.load(out);
  if (!C.eq(back.originalRaw, cfg.originalRaw)) { console.log('   FAIL conteneur'); fail++; }
}
process.exit(fail ? 1 : 0);
