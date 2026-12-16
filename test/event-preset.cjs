// Assistant événement : combinaisons au hasard -> config valide qui se relit sans avertissement.
// Usage : node test/event-preset.cjs [graine]
const fs = require('fs');
const path = require('path');
const C = require('../src/bol-core.js');
const S = require('../src/sheet-io.js');
const E = require('../src/event-preset.js');
let seed = +(process.argv[2] || 1);
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const tpl = new Uint8Array(fs.readFileSync(path.join(__dirname, '../src/template-blank.bol')));
(async () => {
  let fails = 0;
  for (let n = 0; n < 200; n++) {
    const o = { name: 'EV ' + n };
    for (const k of ['real', 'top', 'vision', 'dirtech', 'iemReal', 'iemTop', 'iemPlateau']) o[k] = rnd() < 0.6;
    for (const k of ['cams', 'son', 'light', 'video', 'plateau']) o[k] = Math.floor(rnd() * 6);
    o.iem = Math.floor(rnd() * 8);
    try {
      const req = E.build(o);
      const cfg = await C.newFromTemplate(tpl, req.network.name);
      const rep = S.applyRequest(C, cfg, req);
      if (rep.errors.length) throw new Error(rep.errors.join(' ; '));
      if (rep.plan.length !== E.count(o)) throw new Error('plan ' + rep.plan.length + ' != ' + E.count(o));
      const c = await C.load(await C.save(cfg));
      if (c.warnings.length) throw new Error(c.warnings.join());
      if (c.partylines.list.length > 12) throw new Error('> 12 PL');
      const iem = c.audio.list.filter((a) => a.type === 6).length;
      if (iem !== Math.min(6, o.iem)) throw new Error('IEM ' + iem);
    } catch (e) { fails++; console.log('ÉCHEC', JSON.stringify(o), e.message); }
  }
  console.log(fails ? fails + ' échec(s)' : '200 cas OK');
  process.exit(fails ? 1 : 0);
})();
