/*
 * bol-core.js — lecture / écriture des fichiers de configuration Riedel Bolero (.bol, "Net Config").
 *
 * Format reconstitué par rétro-ingénierie (aucune documentation officielle) :
 *
 *   Fichier  = [u16 CRC16-XMODEM des octets 2..fin][u8 version=2][u32 taille décompressée][flux zlib]
 *   Contenu  = [u16 format=6][u8 nb blocs=9][u32 ts][u32 dev][u32 dev][u32 ts][u32 ts]
 *              puis 9 blocs : [u32 ts modif][u32 id appareil][u16 version bloc][u32 longueur][données]
 *
 *   Bloc 0 : Network Space (nom + réglages réseau)
 *   Bloc 1 : Partylines
 *   Bloc 2 : Profiles
 *   Bloc 3 : Beltpacks (appareils enregistrés, avec leur clé d'appairage)
 *   Bloc 4/5 : inconnus (conservés tels quels)
 *   Bloc 6 : IO Devices (configurations NSA-002A)
 *   Bloc 7 : Audio Channels (canaux des NSA)
 *   Bloc 8 : Triggers (GPIO des NSA)
 *
 * Tout octet non compris est conservé tel quel ("raw") pour que la relecture/réécriture d'un fichier
 * non modifié redonne exactement les mêmes octets.
 *
 * Fonctionne dans le navigateur (CompressionStream) et dans Node >= 18.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- utilitaires octets
  const te = new TextEncoder();
  const td = new TextDecoder('utf-8', { fatal: true });

  function crc16xmodem(bytes) {
    let crc = 0;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i] << 8;
      for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    return crc;
  }

  class Reader {
    constructor(bytes, pos = 0, end = bytes.length) { this.b = bytes; this.p = pos; this.end = end; }
    need(n) { if (this.p + n > this.end) throw new Error('Fin de données inattendue @' + this.p); }
    u8() { this.need(1); return this.b[this.p++]; }
    u16() { this.need(2); const v = (this.b[this.p] << 8) | this.b[this.p + 1]; this.p += 2; return v; }
    u32() { this.need(4); const v = ((this.b[this.p] << 24) >>> 0) + (this.b[this.p + 1] << 16) + (this.b[this.p + 2] << 8) + this.b[this.p + 3]; this.p += 4; return v; }
    bytes(n) { this.need(n); const v = this.b.slice(this.p, this.p + n); this.p += n; return v; }
    str8() { const n = this.u8(); return td.decode(this.bytes(n)); }
    str16() { const n = this.u16(); return td.decode(this.bytes(n)); }
    varint() { let v = 0, s = 0, x; do { x = this.u8(); v += (x & 0x7f) * Math.pow(2, s); s += 7; } while (x & 0x80); return v; }
    get left() { return this.end - this.p; }
  }

  class Writer {
    constructor() { this.parts = []; this.len = 0; }
    push(arr) { this.parts.push(arr); this.len += arr.length; }
    u8(v) { this.push(Uint8Array.of(v & 0xff)); }
    u16(v) { this.push(Uint8Array.of((v >> 8) & 0xff, v & 0xff)); }
    u32(v) { this.push(Uint8Array.of((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff)); }
    bytes(a) { this.push(a instanceof Uint8Array ? a : Uint8Array.from(a)); }
    str8(s) { const e = te.encode(s); if (e.length > 255) throw new Error('Texte trop long : ' + s); this.u8(e.length); this.push(e); }
    str16(s) { const e = te.encode(s); this.u16(e.length); this.push(e); }
    varint(v) { do { let x = v % 128; v = Math.floor(v / 128); if (v > 0) x |= 0x80; this.u8(x); } while (v > 0); }
    out() { const o = new Uint8Array(this.len); let p = 0; for (const a of this.parts) { o.set(a, p); p += a.length; } return o; }
  }

  const eq = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
  const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
  const fromHex = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
  const nowTs = () => Math.floor(Date.now() / 1000);
  const isTs = (v) => v === 0 || (v >= 0x58000000 && v <= 0x80000000);

  // ---------------------------------------------------------------- compression
  async function streamAll(stream, input) {
    const s = new Blob([input]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function inflate(bytes) {
    if (typeof DecompressionStream !== 'undefined') return streamAll(new DecompressionStream('deflate'), bytes);
    return new Uint8Array(require('zlib').inflateSync(bytes));
  }
  async function deflate(bytes) {
    if (typeof CompressionStream !== 'undefined') return streamAll(new CompressionStream('deflate'), bytes);
    return new Uint8Array(require('zlib').deflateSync(bytes));
  }

  async function unpackContainer(file) {
    if (file.length < 9) throw new Error('Fichier trop court');
    const crc = (file[0] << 8) | file[1];
    const calc = crc16xmodem(file.subarray(2));
    if (crc !== calc) throw new Error("Checksum invalide : ce n'est pas un fichier .bol valide (ou il est corrompu)");
    const ver = file[2];
    const size = new Reader(file, 3).u32();
    const raw = await inflate(file.subarray(7));
    if (raw.length !== size) throw new Error('Taille décompressée incohérente');
    return { containerVersion: ver, raw };
  }

  async function packContainer(raw, containerVersion = 2) {
    const z = await deflate(raw);
    // en-tête zlib identique à celui des antennes (78 01). L'octet FLEVEL est purement informatif (RFC 1950) :
    // les données compressées et la somme Adler-32 ne changent pas, (0x78 << 8 | 0x01) % 31 === 0 reste valide.
    if (z[0] === 0x78 && !(z[1] & 0x20)) z[1] = 0x01;
    const out = new Uint8Array(7 + z.length);
    out[2] = containerVersion;
    out[3] = (raw.length >>> 24) & 0xff; out[4] = (raw.length >>> 16) & 0xff; out[5] = (raw.length >>> 8) & 0xff; out[6] = raw.length & 0xff;
    out.set(z, 7);
    const crc = crc16xmodem(out.subarray(2));
    out[0] = crc >> 8; out[1] = crc & 0xff;
    return out;
  }

  // ---------------------------------------------------------------- énumérations (intitulés de la page web Riedel)
  // Fonctions de touche. Format "ancien" (blocs v0x10, firmware 3.1) = liste exacte du manuel 3.1.
  const KEY_FUNCS_V10 = ['None', 'Talk', 'Talk - Always Listen', 'Talk & Listen', 'Listen', 'Monitor', 'Monitor Select',
    'Notification / Beep Select', 'Reply', 'Menu Shortcut', 'Toggle', 'Monitor Trigger', 'Set Trigger', 'Volume Increase', 'Volume Decrease'];
  // Format "récent" (blocs v0x11) : une fonction a été ajoutée avant Reply (Reply passe de 8 à 9).
  const KEY_FUNCS_V11 = ['None', 'Talk', 'Talk - Always Listen', 'Talk & Listen', 'Listen', 'Monitor', 'Monitor Select',
    'Notification / Beep', 'Notification / Beep Select', 'Reply', 'Menu Shortcut', 'Toggle', 'Monitor Trigger', 'Set Trigger', 'Volume Increase', 'Volume Decrease'];
  // Fonctions éditables en toute sécurité dans l'éditeur (code -> v10, v11)
  const SAFE_FUNCS = [
    { id: 'none', label: 'None', v10: 0, v11: 0, dest: false },
    { id: 'talk', label: 'Talk', v10: 1, v11: 1, dest: true },
    { id: 'tal', label: 'Talk - Always Listen', v10: 2, v11: 2, dest: true },
    { id: 'tl', label: 'Talk & Listen', v10: 3, v11: 3, dest: true },
    { id: 'listen', label: 'Listen', v10: 4, v11: 4, dest: true },
    { id: 'monitor', label: 'Monitor', v10: 5, v11: 5, dest: true },
    { id: 'monsel', label: 'Monitor Select', v10: 6, v11: 6, dest: false },
    { id: 'montrig', label: 'Monitor Trigger', v10: 11, v11: 12, dest: true },
    { id: 'settrig', label: 'Set Trigger', v10: 12, v11: 13, dest: true },
    { id: 'beep', label: 'Notification / Beep Select', v10: 7, v11: 8, dest: false },
    { id: 'reply', label: 'Reply', v10: 8, v11: 9, dest: false },
  ];
  const KEY_MODES = ['Momentary', 'Latching', 'Auto'];
  const KEY_PRIOS = ['Standard', 'High', 'Low'];
  // Destinations de type 4 (Menu Shortcut, Toggle, Volume +/-) : valeurs vues sur antenne 3.4.1, liste incomplète
  const MENU_ITEMS = { 4: 'Audio', 88: 'Silent Mode', 128: 'Main' };
  const KEY_ACTIONS = ['Keep Mute State', 'Unmute', 'Momentary Unmute'];
  // Types de destination
  const DEST = { NONE: 0, BELTPACK: 1, PARTYLINE: 2, FOURWIRE: 3, INPUT: 5, OUTPUT: 6, TRIG_IN: 7, TRIG_OUT: 8 };
  const DEST_LABEL = { 1: 'Beltpack', 2: 'Partyline', 3: '4-Wire', 5: 'Input', 6: 'Output', 7: 'Trigger In', 8: 'Trigger Out' };
  // Modes des paires audio NSA (page IO Devices > Audio Channels > Pair)
  const PAIR_MODES = ['Unused', '4-Wire split', '4-Wire', 'Input only', 'Output only'];
  const TRIGGER_FORCE = ['Normal', 'Force On', 'Force Off'];
  const PIN_MODES = ['Off', 'Normal', 'Latching', 'Toggle', 'Auto'];

  // ---------------------------------------------------------------- bloc 1 : Partylines
  function parsePartylines(b) {
    const r = new Reader(b);
    const tomb = []; const nt = r.u16();
    for (let i = 0; i < nt; i++) tomb.push({ id: r.u16(), ts: r.u32() });
    const list = []; const n = r.u8();
    for (let i = 0; i < n; i++) list.push({ id: r.u16(), name: r.str16(), enabled: r.u8(), ts: r.u32(), showOnReply: r.u8() });
    if (r.left) throw new Error('Partylines : octets en trop');
    return { tomb, list };
  }
  function writePartylines(d) {
    const w = new Writer();
    w.u16(d.tomb.length); for (const t of d.tomb) { w.u16(t.id); w.u32(t.ts); }
    w.u8(d.list.length);
    for (const p of d.list) { w.u16(p.id); w.str16(p.name); w.u8(p.enabled ? 1 : 0); w.u32(p.ts); w.u8(p.showOnReply ? 1 : 0); }
    return w.out();
  }

  // ---------------------------------------------------------------- touches + liste "Audio Usage"
  // Entrée : type, id, z (u16, sans doute un volume), flags (u8), puis un octet par bit levé dans flags
  // (vu sur antenne 3.4.1 : flags 0x04 → 1 octet, 0x05 → 2, 0x81 → 2, 0x01 → 1).
  const popcount = (x) => { let n = 0; for (; x; x >>= 1) n += x & 1; return n; };
  function readAudioUsage(r) {
    const n = r.u16(); const list = [];
    for (let i = 0; i < n; i++) {
      const e = { type: r.u8(), id: r.u16(), z: r.u16(), flags: r.u8() };
      e.vals = Array.from(r.bytes(popcount(e.flags)));
      list.push(e);
    }
    return list;
  }
  // valeurs par bit (ordre croissant des bits), 1 par défaut pour un bit nouvellement levé
  // force : valeurs imposées par bit (ex. nombre de touches), sinon on garde l'ancienne valeur (1 par défaut)
  function fitVals(e, oldFlags, oldVals, force) {
    const byBit = {}; let j = 0;
    for (let b = 0; b < 8; b++) if (oldFlags & (1 << b)) byBit[b] = (oldVals || [])[j++];
    const vals = [];
    for (let b = 0; b < 8; b++) if (e.flags & (1 << b)) vals.push((force && force[b]) || (byBit[b] ?? 1));
    e.vals = vals; return e;
  }
  function writeAudioUsage(w, list) {
    w.u16(list.length);
    for (const e of list) {
      const vals = e.vals && e.vals.length === popcount(e.flags) ? e.vals : fitVals(Object.assign({}, e), 0, []).vals;
      w.u8(e.type); w.u16(e.id); w.u16(e.z); w.u8(e.flags); w.bytes(vals);
    }
  }
  function readKeys(r, v11) {
    const keys = [];
    for (let k = 0; k < 7; k++) {
      // func, mode, priorité (0 Standard, 1 High, 2 Low), key group (0 Off, 1-5),
      // action touche mutée (0 Keep Mute State, 1 Unmute, 2 Momentary Unmute), puis UNE destination
      const key = { func: r.u8(), mode: r.u8(), prio: r.u8(), group: r.u8(), action: r.u8(), dests: [] };
      const t = v11 ? r.u16() : r.u8();
      key.dests.push(t ? { type: t, id: r.u16() } : { type: 0, id: 0 });
      if (key.mode > 2 || key.prio > 2 || key.group > 5 || key.action > 2 || t > 8) throw new Error('touche ' + (k + 1) + ' illisible');
      keys.push(key);
    }
    return keys;
  }
  function writeKeys(w, keys, v11) {
    for (const k of keys) {
      const d = (k.dests && k.dests[0]) || { type: 0, id: 0 };
      w.u8(k.func); w.u8(k.mode); w.u8(k.prio || 0); w.u8(k.group || 0); w.u8(k.action ?? 1);
      if (v11) w.u16(d.type); else w.u8(d.type); if (d.type) w.u16(d.id);
    }
  }
  // Recalcule la liste "Audio Usage" à partir des touches (comme le fait l'interface Riedel) :
  //  bit 0 = utilisé par une touche, bit 7 = écoute permanente (Talk - Always Listen), autres bits conservés.
  const AUDIO_DEST_TYPES = [1, 2, 3, 5, 6]; // vu sur antenne : Menu (4) et Triggers (7, 8) n'entrent pas dans la liste
  function rebuildAudioUsage(oldList, keys) {
    const map = new Map();
    const old = new Map();
    for (const e of oldList) { old.set(e.type + ':' + e.id, e); map.set(e.type + ':' + e.id, Object.assign({}, e, { flags: e.flags & ~0x81 })); }
    for (const k of keys) {
      if (!k.func) continue;
      for (const d of k.dests) {
        if (!AUDIO_DEST_TYPES.includes(d.type)) continue;
        const key = d.type + ':' + d.id;
        let e = map.get(key);
        if (!e) { e = { type: d.type, id: d.id, z: 0, flags: 0 }; map.set(key, e); }
        e.flags |= 0x01; e.nk = (e.nk || 0) + 1;
        if (k.func === 2 && d.type === DEST.PARTYLINE) { e.flags |= 0x80; e.nt = (e.nt || 0) + 1; }
      }
    }
    // vu sur antenne : la valeur des bits 0x01 / 0x80 = nombre de touches (TaL) qui visent cette destination
    for (const [key, e] of map) { const o = old.get(key); fitVals(e, o ? o.flags : 0, o ? o.vals : [], { 0: e.nk, 7: e.nt }); delete e.nk; delete e.nt; }
    return [...map.values()].filter((e) => e.flags !== 0)
      .sort((a, b) => a.type - b.type || a.id - b.id);
  }
  function emptyKeys(v11) {
    const keys = [];
    for (let i = 0; i < 7; i++) keys.push({ func: i === 6 ? (v11 ? 9 : 8) : 0, mode: 0, prio: 0, group: 0, action: 1, dests: [{ type: 0, id: 0 }] });
    return keys;
  }

  // ---------------------------------------------------------------- bloc 2 : Profiles
  function looksLikeProfileStart(b, q, end) {
    if (q >= end) return q === end;
    try {
      const r = new Reader(b, q, end);
      const n = r.str8(); r.u16(); const bp = r.str8();
      return n.length > 0 && !/[\x00-\x1f]/.test(n + bp);
    } catch (e) { return false; }
  }
  function parseProfiles(b, v11) {
    const r = new Reader(b);
    const tomb = []; const nt = r.u16();
    for (let i = 0; i < nt; i++) tomb.push({ id: r.u16(), ts: r.u32() });
    const n = r.u8(); const list = [];
    for (let i = 0; i < n; i++) {
      const start = r.p;
      // fin de l'entrée : "00 01 00" + horodatage, suivi de l'entrée suivante (ou fin du bloc)
      let end = -1;
      for (let q = start + 20; q + 7 <= b.length; q++) {
        if (b[q] === 0 && b[q + 1] === 1 && b[q + 2] === 0) {
          const ts = new Reader(b, q + 3).u32();
          if (isTs(ts) && (i === n - 1 ? q + 7 === b.length : looksLikeProfileStart(b, q + 7, b.length))) { end = q + 7; break; }
        }
      }
      if (end < 0) throw new Error('Profiles : impossible de délimiter le profil n°' + (i + 1));
      const raw = b.slice(start, end);
      const e = { raw };
      try {
        const er = new Reader(b, start, end - 7);
        e.name = er.str8(); e.id = er.u16(); e.bpName = er.str8(); e.flagA = er.u8(); e.flagB = er.u8();
        e.audio = readAudioUsage(er); e.keys = readKeys(er, v11);
        e.rest = er.bytes(er.left);
        e.tail = b.slice(end - 7, end);
        e.ts = new Reader(e.tail, 3).u32();
        if (!eq(writeProfileEntry(e, v11), raw)) throw new Error('relecture différente');
        e.ok = true;
      } catch (err) {
        e.ok = false; e.err = String(err.message || err);
        const er = new Reader(b, start, end); e.name = er.str8(); e.id = er.u16(); e.bpName = er.str8();
      }
      list.push(e);
      r.p = end;
    }
    if (r.left) throw new Error('Profiles : octets en trop');
    return { tomb, list };
  }
  function writeProfileEntry(e, v11) {
    if (!e.ok && e.raw) return e.raw;
    const w = new Writer();
    w.str8(e.name); w.u16(e.id); w.str8(e.bpName); w.u8(e.flagA); w.u8(e.flagB);
    writeAudioUsage(w, e.audio); writeKeys(w, e.keys, v11); w.bytes(e.rest);
    const t = e.tail.slice(); t[3] = (e.ts >>> 24) & 0xff; t[4] = (e.ts >>> 16) & 0xff; t[5] = (e.ts >>> 8) & 0xff; t[6] = e.ts & 0xff;
    w.bytes(t);
    return w.out();
  }
  function writeProfiles(d, v11) {
    const w = new Writer();
    w.u16(d.tomb.length); for (const t of d.tomb) { w.u16(t.id); w.u32(t.ts); }
    w.u8(d.list.length); for (const e of d.list) w.bytes(writeProfileEntry(e, v11));
    return w.out();
  }

  // ---------------------------------------------------------------- bloc 3 : Beltpacks
  // Un beltpack se termine par 17 octets : 00 + id antenne (4) + 3 horodatages.
  function bpTailBefore(b, q) {
    if (q < 17 || b[q - 17] !== 0) return false;
    for (const o of [12, 8, 4]) { const v = ((b[q - o] << 24) >>> 0) + (b[q - o + 1] << 16) + (b[q - o + 2] << 8) + b[q - o + 3]; if (!isTs(v)) return false; }
    return true;
  }
  // L'en-tête d'un beltpack commence par son identifiant interne (u16) : croissant, mais pas forcément
  // continu (0,1,2… dans un réseau neuf ; 6,7,8,10… après des suppressions). Les touches "Beltpack" y font référence.
  function looksLikeBpStart(b, q, prevSlot, lenient, v11) {
    if (!lenient && !bpTailBefore(b, q)) return false;
    try {
      const r = new Reader(b, q);
      const slot = r.u16(); if (slot <= prevSlot || slot > prevSlot + 1000) return false;
      r.bytes(8); r.bytes(32); r.u16(); const name = r.str8(); r.u16(); readAudioUsage(r);
      if (!lenient) readKeys(r, v11); // touches plausibles (lève une erreur sinon)
      return !/[\x00-\x1f]/.test(name) && (!lenient || name.length > 0);
    } catch (e) { return false; }
  }
  // Essai strict (fin de beltpack = 17 octets reconnus), puis tolérant (firmware plus récent : fin différente).
  function parseBeltpacks(b, v11) {
    try { return parseBeltpacksImpl(b, v11, false); } catch (e) {
      try { const d = parseBeltpacksImpl(b, v11, true); d.lenient = true; return d; } catch (e2) { throw e; }
    }
  }
  function parseBeltpacksImpl(b, v11, lenient) {
    const r = new Reader(b);
    const n = r.u16();
    // liste finale de "tombstones" (u16 n + n × (u16 id, u32 ts)), cherchée depuis la fin
    let tombStart = -1;
    for (let k = 0; 2 + 6 * k <= b.length - 2; k++) {
      const q = b.length - 2 - 6 * k;
      if (((b[q] << 8) | b[q + 1]) !== k) continue;
      let okTs = true;
      for (let j = 0; j < k; j++) if (!isTs(new Reader(b, q + 2 + 6 * j + 2).u32())) { okTs = false; break; }
      if (!okTs) continue;
      if (n === 0 ? q === 2 : (lenient ? q > 2 + 60 * n : bpTailBefore(b, q))) { tombStart = q; break; }
    }
    if (tombStart < 0) throw new Error('Beltpacks : fin de bloc introuvable');
    const tomb = []; { const tr = new Reader(b, tombStart); const k = tr.u16(); for (let j = 0; j < k; j++) tomb.push({ id: tr.u16(), ts: tr.u32() }); }
    const list = [];
    for (let i = 0; i < n; i++) {
      const start = r.p;
      const slot = (b[start] << 8) | b[start + 1];
      let end = -1;
      if (i === n - 1) end = tombStart;
      else for (let q = start + 60; q < tombStart; q++) if (looksLikeBpStart(b, q, slot, lenient, v11)) { end = q; break; }
      if (end < 0) throw new Error('Beltpacks : impossible de délimiter le beltpack n°' + (i + 1));
      const raw = b.slice(start, end);
      const e = { raw, slot };
      const er = new Reader(b, start, end);
      er.u16(); e.dev = er.bytes(8); e.key = er.bytes(32); e.profile = er.u16(); e.name = er.str8(); e.uid = er.u16();
      try {
        e.audio = readAudioUsage(er); e.keys = readKeys(er, v11); e.rest = er.bytes(er.left);
        if (!eq(writeBpEntry(e, v11), raw)) throw new Error('relecture différente');
        e.ok = true;
      } catch (err) { e.ok = false; e.err = String(err.message || err); e.tailRaw = b.slice(start + 2 + 8 + 32 + 2 + 1 + te.encode(e.name).length + 2, end); }
      list.push(e);
      r.p = end;
    }
    return { list, tomb };
  }
  function writeBpEntry(e, v11) {
    const w = new Writer();
    w.u16(e.slot); w.bytes(e.dev); w.bytes(e.key); w.u16(e.profile); w.str8(e.name); w.u16(e.uid);
    if (e.ok === false) { w.bytes(e.tailRaw); return w.out(); }
    writeAudioUsage(w, e.audio); writeKeys(w, e.keys, v11); w.bytes(e.rest);
    return w.out();
  }
  function writeBeltpacks(d, v11) {
    const w = new Writer();
    w.u16(d.list.length);
    d.list.forEach((e) => w.bytes(writeBpEntry(e, v11)));
    w.u16(d.tomb.length); for (const t of d.tomb) { w.u16(t.id); w.u32(t.ts); }
    return w.out();
  }

  // ---------------------------------------------------------------- bloc 6 : IO Devices (NSA-002A)
  function parseIoDevices(b, v6) {
    const r = new Reader(b); const n = r.u8(); const list = [];
    for (let i = 0; i < n; i++) {
      const e = { id: r.u8(), type: r.u8(), name: r.str8(), description: r.str8(), stream1: r.bytes(6), stream2: r.bytes(6), pairs: [] };
      const np = r.u8();
      for (let k = 0; k < np; k++) {
        if (v6) { const idx = r.u8(), mode = r.u8(), inCh = r.u8(), outCh = r.u8(), x = r.bytes(4); e.pairs.push({ idx, mode, inCh, outCh, x }); }
        else { const lead = r.u8(), mode = r.u8(), inCh = r.u8(), outCh = r.u8(); e.pairs.push({ lead, mode, inCh, outCh }); }
      }
      const ni = r.u8(); e.trigIn = Array.from(r.bytes(ni));
      const no = r.u8(); e.trigOut = Array.from(r.bytes(no));
      e.extra = r.bytes(2); e.hw = r.bytes(6); e.ts = r.u32();
      list.push(e);
    }
    if (r.left) throw new Error('IO Devices : octets en trop');
    return { list };
  }
  function writeIoDevices(d, v6) {
    const w = new Writer(); w.u8(d.list.length);
    for (const e of d.list) {
      w.u8(e.id); w.u8(e.type); w.str8(e.name); w.str8(e.description || ''); w.bytes(e.stream1); w.bytes(e.stream2);
      w.u8(e.pairs.length);
      for (const p of e.pairs) {
        if (v6) { w.u8(p.idx); w.u8(p.mode); w.u8(p.inCh); w.u8(p.outCh); w.bytes(p.x); }
        else { w.u8(p.lead); w.u8(p.mode); w.u8(p.inCh); w.u8(p.outCh); }
      }
      w.u8(e.trigIn.length); w.bytes(e.trigIn); w.u8(e.trigOut.length); w.bytes(e.trigOut);
      w.bytes(e.extra); w.bytes(e.hw); w.u32(e.ts);
    }
    return w.out();
  }

  // ---------------------------------------------------------------- bloc 7 : Audio Channels
  // Réglages d'un canal (décodés sur antenne 3.4.1) :
  //  tête 4 octets : flags (bit0 Enabled, bit3 Mute Input, bit4 Mute Output), Input Gain, Output Gain, Priority Dim (dB signés)
  //  liste "Audio Usage" (u8 n × entrée comme celles des beltpacks ; z = volume)
  //  5 onglets de fonctions (Always-On, Trigger, On-Incoming Talk, On-Notification/Beep, On-VOX) : u8 n × {func, prio, type, id u16}
  //   (la fonction 7, Notification/Beep, porte 5 octets de plus)
  //  queue 10 octets : VOX Mode, Threshold (dB), ?, ?, Hold (ms u16), Release (ms u16), 00 01
  const CH_TABS = ['Always-On', 'Trigger', 'On-Incoming Talk', 'On-Notification/Beep', 'On-VOX'];
  const FX_EXTRA = { 7: 5 };
  // Onglets de fonctions : 5 listes u8 n × entrée. Onglet Trigger : l'entrée commence par le trigger source (type u8 + id u16).
  // Entrée : func, prio, type, id u16 (+ 5 octets pour la fonction 7, Notification / Beep).
  function readFxTabs(r) {
    const tabs = [];
    for (let t = 0; t < 5; t++) {
      const l = []; const n = r.u8();
      for (let i = 0; i < n; i++) {
        const fx = {};
        if (t === 1) fx.src = { type: r.u8(), id: r.u16() };
        fx.func = r.u8(); fx.prio = r.u8(); fx.type = r.u8(); fx.id = r.u16(); fx.extra = r.bytes(FX_EXTRA[fx.func] || 0);
        if (fx.func > 15 || fx.prio > 2 || fx.type > 8) throw new Error('fonction illisible');
        l.push(fx);
      }
      tabs.push(l);
    }
    return tabs;
  }
  function writeFxTabs(w, tabs) {
    tabs.forEach((l, t) => { w.u8(l.length); for (const fx of l) { if (t === 1) { w.u8(fx.src.type); w.u16(fx.src.id); } w.u8(fx.func); w.u8(fx.prio); w.u8(fx.type); w.u16(fx.id); w.bytes(fx.extra || []); } });
  }
  function readChannelSettings(r) {
    const start = r.p;
    r.bytes(4);
    const nu = r.u8(); for (let i = 0; i < nu; i++) { r.u8(); r.u16(); r.u16(); const f = r.u8(); r.bytes(popcount(f)); }
    readFxTabs(r);
    r.bytes(10);
    return r.b.slice(start, r.p);
  }
  // Profils et beltpacks : le bloc "rest" (après les touches) commence par les 5 onglets de fonctions.
  function fxSplit(rest) {
    try { const r = new Reader(rest); const tabs = readFxTabs(r); return { tabs, after: rest.slice(r.p) }; } catch (e) { return null; }
  }
  function fxJoin(tabs, after) { const w = new Writer(); writeFxTabs(w, tabs); w.bytes(after); return w.out(); }
  // Écoute permanente : fonctions Listen de l'onglet Always-On (profil ou canal NSA). Vu sur antenne :
  // Listen › beltpack dans l'Always-On d'un canal Output = entrée {func 4, prio 0, type, id} + Audio Usage bit 0x02.
  function aoListOf(cfg, tabs) { const code = funcCode(cfg, 'listen'); return tabs[0].filter((x) => x.func === code).map((x) => ({ type: x.type, id: x.id })); }
  function aoApply(cfg, tabs, usage, dests) {
    const code = funcCode(cfg, 'listen'); const seen = new Set();
    const add = dests.filter((d) => [1, 2, 3, 5].includes(d.type) && !seen.has(d.type + ':' + d.id) && seen.add(d.type + ':' + d.id))
      .map((d) => ({ func: code, prio: 0, type: d.type, id: d.id, extra: new Uint8Array(0) }));
    tabs[0] = tabs[0].filter((x) => x.func !== code).concat(add);
    // bit 0x02 de l'Audio Usage = destination présente dans l'onglet Always-On
    const ao = new Map(); tabs[0].forEach((x) => { const k = x.type + ':' + x.id; ao.set(k, (ao.get(k) || 0) + 1); });
    const map = new Map(usage.map((e) => [e.type + ':' + e.id, e]));
    for (const k of ao.keys()) if (!map.has(k)) { const [t, id] = k.split(':').map(Number); if (AUDIO_DEST_TYPES.includes(t)) map.set(k, { type: t, id, z: 0, flags: 0, vals: [] }); }
    return [...map.entries()].map(([k, e]) => { const n = Object.assign({}, e, { flags: (e.flags & ~0x02) | (ao.has(k) ? 0x02 : 0) }); return fitVals(n, e.flags, e.vals, { 1: ao.get(k) }); })
      .filter((e) => e.flags !== 0).sort((a, b) => a.type - b.type || a.id - b.id);
  }
  function alwaysOnListen(cfg, p) { const f = p && p.ok && fxSplit(p.rest); return f ? aoListOf(cfg, f.tabs) : null; }
  function setAlwaysOnListen(cfg, p, dests) {
    const f = fxSplit(p.rest); if (!f) throw new Error(`Profil « ${p.name} » : onglets de fonctions non lisibles`);
    p.audio = aoApply(cfg, f.tabs, p.audio, dests.filter((d) => d.type !== 1));
    p.rest = fxJoin(f.tabs, f.after);
  }
  // canal NSA (Output, 4-Wire) : la partyline écoutée en permanence sort sur ce canal
  function channelAlwaysOn(cfg, ch) { const d = ch && ch.settings && chDecode(ch.settings); return d ? aoListOf(cfg, d.tabs) : null; }
  function setChannelAlwaysOn(cfg, ch, dests) {
    const d = chDecode(ch.settings); if (!d) throw new Error(`Canal « ${ch.name} » : réglages non lisibles`);
    d.usage = aoApply(cfg, d.tabs, d.usage, dests); ch.settings = chEncode(d);
  }
  // bits de l'Audio Usage posés par les onglets (vus sur antenne : 0x02 Always-On, 0x08 Trigger, 0x40 On-VOX ; 0x10 et 0x20 supposés)
  const FX_BITS = 0x02 | 0x08 | 0x10 | 0x20 | 0x40;
  // Onglet Audio (profil / beltpack) : positions dans la partie qui suit les onglets de fonctions (antenne 3.4.1).
  // 16 = Headset (sur un beltpack : volume actuel, non recopié depuis le profil).
  // Les positions >= 76 sont données pour un Quick Menu de 5 entrées (défaut) : la liste du Quick Menu
  // (@70 : nombre puis un octet par entrée) a une longueur variable et décale tout ce qui suit.
  const PROF_AUDIO_COPY = [17, 18, 19, 20, 21, 24, 25, 26, 27, 28, 29, 31, 32, 63, 82, 83, 86, 87, 88, 89, 90, 91, 92, 95, 96];
  const QM_AT = 70, QM_DEF = 5;
  // repère la mise en page 3.4.1 ; renvoie { shift, qm } ou null (autre firmware : on ne touche à rien)
  function profAudioLayout(after) {
    if (!after || after.length < 100) return null;
    const n = after[QM_AT], e = QM_AT + 1 + n;
    if (n > 40 || after.length < e + 30) return null;
    // derrière la liste : 02 00 ff ff ff ff puis VOX micro (mode 0/1) ... VOX BT (mode 0/1)
    if (after[e] !== 2 || after[e + 1] !== 0 || after[e + 6] > 1 || after[e + 15] > 1) return null;
    return { shift: n - QM_DEF, qm: Array.from(after.slice(QM_AT + 1, e)) };
  }
  function profAudioPos(lay, o) { return o >= QM_AT + 1 + QM_DEF ? o + lay.shift : o; }
  function copyProfileAudio(p, bp) {
    const pf = fxSplit(p.rest), bf = fxSplit(bp.rest);
    const pl = pf && profAudioLayout(pf.after), bl = bf && profAudioLayout(bf.after);
    if (!pl || !bl) return;
    const po = p.rest.length - pf.after.length, bo = bp.rest.length - bf.after.length;
    for (const o of PROF_AUDIO_COPY) bp.rest[bo + profAudioPos(bl, o)] = p.rest[po + profAudioPos(pl, o)];
  }
  // décode les réglages d'un canal ; null si le format n'est pas reconnu
  function chDecode(s) {
    try {
      const r = new Reader(s); const head = r.bytes(4); const usage = [];
      const nu = r.u8(); for (let i = 0; i < nu; i++) { const e = { type: r.u8(), id: r.u16(), z: r.u16(), flags: r.u8() }; e.vals = Array.from(r.bytes(popcount(e.flags))); usage.push(e); }
      const tabs = readFxTabs(r);
      const tail = r.bytes(10);
      if (r.left || tail[9] !== 1) return null;
      return { head, usage, tabs, tail };
    } catch (e) { return null; }
  }
  function chEncode(d) {
    const w = new Writer(); w.bytes(d.head);
    w.u8(d.usage.length); for (const e of d.usage) { w.u8(e.type); w.u16(e.id); w.u16(e.z); w.u8(e.flags); w.bytes(e.vals); }
    writeFxTabs(w, d.tabs);
    w.bytes(d.tail); return w.out();
  }
  // retire les fonctions et l'Audio Usage d'un canal (pour une copie vers un autre réseau)
  function chStripFx(s) { const d = chDecode(s); if (!d) return s.slice(); d.usage = []; d.tabs = d.tabs.map(() => []); return chEncode(d); }
  function parseAudioChannels(b, v6) {
    const r = new Reader(b); const tomb = []; const nt = r.u16();
    for (let i = 0; i < nt; i++) tomb.push({ dev: r.u8(), ts: r.u32() });
    const n = r.u16(); const list = [];
    for (let i = 0; i < n; i++) {
      const e = { type: r.u8(), dev: r.u8(), ch: r.u8(), ts: r.u32() };
      e.link = r.bytes(v6 ? 8 : 5);
      e.name = r.str8();
      e.settings = readChannelSettings(r);
      list.push(e);
    }
    if (r.left) throw new Error('Audio Channels : octets en trop');
    return { tomb, list };
  }
  function writeAudioChannels(d) {
    const w = new Writer(); w.u16(d.tomb.length); for (const t of d.tomb) { w.u8(t.dev); w.u32(t.ts); }
    w.u16(d.list.length);
    for (const e of d.list) { w.u8(e.type); w.u8(e.dev); w.u8(e.ch); w.u32(e.ts); w.bytes(e.link); w.str8(e.name); w.bytes(e.settings); }
    return w.out();
  }

  // ---------------------------------------------------------------- bloc 8 : Triggers
  function parseTriggers(b) {
    const r = new Reader(b); const tomb = []; const nt = r.u16();
    for (let i = 0; i < nt; i++) tomb.push({ dev: r.u8(), ts: r.u32() });
    const n = r.u16(); const list = [];
    for (let i = 0; i < n; i++) {
      const e = { type: r.u8(), dev: r.u8(), idx: r.u8(), ts: r.u32(), dev2: r.u8(), idx2: r.u8(), enabled: r.u8(), name: r.str8(), force: r.u8() };
      list.push(e);
    }
    if (r.left) throw new Error('Triggers : octets en trop');
    return { tomb, list };
  }
  function writeTriggers(d) {
    const w = new Writer(); w.u16(d.tomb.length); for (const t of d.tomb) { w.u8(t.dev); w.u32(t.ts); }
    w.u16(d.list.length);
    for (const e of d.list) { w.u8(e.type); w.u8(e.dev); w.u8(e.idx); w.u32(e.ts); w.u8(e.dev2); w.u8(e.idx2); w.u8(e.enabled ? 1 : 0); w.str8(e.name); w.u8(e.force); }
    return w.out();
  }

  // ---------------------------------------------------------------- bloc 0 : Network Space
  // Après le nom : octets bruts. Champs identifiés (décalages relatifs à la fin du nom) :
  const NET_FIELDS = { dscpPtp: 65, dscpRtp: 66, dscpControl: 67, ttl: 68 };
  function parseNetwork(b) {
    const r = new Reader(b); const name = r.str8(); const rest = r.bytes(r.left);
    const net = { name, rest };
    for (const k in NET_FIELDS) net[k] = rest[NET_FIELDS[k]];
    return net;
  }
  function writeNetwork(n) {
    const w = new Writer(); w.str8(n.name);
    const rest = n.rest.slice();
    for (const k in NET_FIELDS) if (typeof n[k] === 'number') rest[NET_FIELDS[k]] = n[k];
    w.bytes(rest); return w.out();
  }

  // ---------------------------------------------------------------- fichier complet
  const BLOCK_NAMES = ['Network Space', 'Partylines', 'Profiles', 'Beltpacks', 'Bloc 4', 'Bloc 5', 'IO Devices', 'Audio Channels', 'Triggers'];

  function parseRaw(raw) {
    const r = new Reader(raw);
    const cfg = { format: r.u16(), nblocks: r.u8(), header: r.bytes(20), blocks: [], warnings: [] };
    if (cfg.format !== 6 || cfg.nblocks !== 9) cfg.warnings.push('Version de format inattendue (' + cfg.format + '/' + cfg.nblocks + ') : édition limitée.');
    for (let i = 0; i < cfg.nblocks; i++) {
      const ts = r.u32(), dev = r.u32(), ver = r.u16(), len = r.u32();
      cfg.blocks.push({ ts, dev, ver, data: r.bytes(len), dirty: false });
    }
    if (r.left) throw new Error('Octets en trop en fin de fichier');
    const B = cfg.blocks;
    cfg.v11 = B[2] && B[2].ver >= 0x11; // touches : destination sur 2 octets, fonction "Reply" = 9
    cfg.io6 = B[6] && B[6].ver >= 6;
    const tryParse = (i, fn) => { try { return fn(); } catch (e) { cfg.warnings.push(BLOCK_NAMES[i] + ' : ' + e.message + ' (bloc conservé tel quel, non éditable)'); return null; } };
    // chaque bloc doit se réécrire à l'identique, sinon il reste en lecture seule (conservé tel quel)
    const chk = (i, parse, write) => tryParse(i, () => {
      const d = parse(B[i].data);
      if (!eq(write(d), B[i].data)) throw new Error('relecture différente');
      return d;
    });
    cfg.network = chk(0, parseNetwork, writeNetwork);
    cfg.partylines = chk(1, parsePartylines, writePartylines);
    cfg.profiles = chk(2, (b) => parseProfiles(b, cfg.v11), (d) => writeProfiles(d, cfg.v11));
    cfg.beltpacks = chk(3, (b) => parseBeltpacks(b, cfg.v11), (d) => writeBeltpacks(d, cfg.v11));
    cfg.io = chk(6, (b) => parseIoDevices(b, cfg.io6), (d) => writeIoDevices(d, cfg.io6));
    cfg.audio = chk(7, (b) => parseAudioChannels(b, cfg.io6), writeAudioChannels);
    cfg.triggers = chk(8, parseTriggers, writeTriggers);
    cfg.blockVersions = B.map((x) => x.ver);
    for (const p of (cfg.profiles ? cfg.profiles.list : [])) if (!p.ok) cfg.warnings.push('Profil "' + p.name + '" : contenu avancé non reconnu (' + p.err + '), conservé tel quel.');
    for (const p of (cfg.beltpacks ? cfg.beltpacks.list : [])) if (!p.ok) cfg.warnings.push('Beltpack "' + p.name + '" : contenu avancé non reconnu (' + p.err + '), touches non éditables.');
    return cfg;
  }

  function serializeRaw(cfg) {
    const B = cfg.blocks;
    const gen = [
      () => cfg.network && writeNetwork(cfg.network),
      () => cfg.partylines && writePartylines(cfg.partylines),
      () => cfg.profiles && writeProfiles(cfg.profiles, cfg.v11),
      () => cfg.beltpacks && writeBeltpacks(cfg.beltpacks, cfg.v11),
      () => null, () => null,
      () => cfg.io && writeIoDevices(cfg.io, cfg.io6),
      () => cfg.audio && writeAudioChannels(cfg.audio),
      () => cfg.triggers && writeTriggers(cfg.triggers),
    ];
    const w = new Writer();
    w.u16(cfg.format); w.u8(B.length); w.bytes(cfg.header);
    B.forEach((blk, i) => {
      const d = (gen[i] && gen[i]()) || blk.data;
      if (!eq(d, blk.data)) blk.dirty = true;
      blk.data = d;
      w.u32(blk.ts); w.u32(blk.dev); w.u16(blk.ver); w.u32(d.length); w.bytes(d);
    });
    return w.out();
  }

  async function load(fileBytes) {
    const { containerVersion, raw } = await unpackContainer(fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes));
    const cfg = parseRaw(raw);
    cfg.containerVersion = containerVersion;
    cfg.originalRaw = raw;
    return cfg;
  }

  // Copie indépendante (essais à blanc) : garde ce qui vient du fichier d'origine
  function clone(cfg) {
    const c = parseRaw(serializeRaw(cfg));
    c.containerVersion = cfg.containerVersion; c.originalRaw = cfg.originalRaw;
    c.warnings = cfg.warnings.slice(); if (cfg.template) c.template = cfg.template;
    return c;
  }
  // Sauvegarde : met à jour les horodatages des blocs modifiés et de l'en-tête.
  async function save(cfg, { touchTimestamps = true } = {}) {
    let raw = serializeRaw(cfg);
    if (touchTimestamps && !(cfg.originalRaw && eq(raw, cfg.originalRaw))) {
      const ts = nowTs();
      cfg.blocks.forEach((blk) => { if (blk.dirty) blk.ts = Math.max(ts, blk.ts + 1); });
      cfg.header[0] = (ts >>> 24) & 0xff; cfg.header[1] = (ts >>> 16) & 0xff; cfg.header[2] = (ts >>> 8) & 0xff; cfg.header[3] = ts & 0xff;
      raw = serializeRaw(cfg);
    }
    return packContainer(raw, cfg.containerVersion || 2);
  }

  // ---------------------------------------------------------------- opérations de haut niveau
  function funcCode(cfg, id) { const f = SAFE_FUNCS.find((x) => x.id === id); return f ? (cfg.v11 ? f.v11 : f.v10) : 0; }
  function funcInfo(cfg, code) {
    const f = SAFE_FUNCS.find((x) => (cfg.v11 ? x.v11 : x.v10) === code);
    if (f) return f;
    const names = cfg.v11 ? KEY_FUNCS_V11 : KEY_FUNCS_V10;
    return { id: 'raw' + code, label: (names[code] || 'Fonction ' + code) + ' (conservée)', raw: true, dest: true };
  }

  function nextFreeId(list, key = 'id', start = 1, max = 0xffff) {
    const used = new Set(list.map((x) => x[key]));
    for (let i = start; i <= max; i++) if (!used.has(i)) return i;
    throw new Error('Plus d\'identifiant libre');
  }

  function addPartyline(cfg, name) {
    const pl = cfg.partylines;
    if (pl.list.length >= 12) throw new Error('Maximum 12 Partylines (limite Riedel)');
    const id = nextFreeId(pl.list, 'id', 1, 12);
    pl.tomb = pl.tomb.filter((t) => t.id !== id);
    const p = { id, name, enabled: 1, ts: 0, showOnReply: 1 };
    pl.list.push(p); pl.list.sort((a, b) => a.id - b.id);
    return p;
  }
  function removeRefs(cfg, pred) {
    const scrub = (e) => {
      if (!e.ok) return;
      for (const k of e.keys) if (k.dests.some((d) => d.type && pred(d))) { k.func = 0; k.mode = 0; k.prio = 0; k.group = 0; k.action = 1; k.dests = [{ type: 0, id: 0 }]; }
      e.audio = e.audio.filter((a) => !pred(a));
      const fx = fxSplit(e.rest); const hit = (x) => (x.type && pred(x)) || (x.src && pred(x.src));
      if (fx && fx.tabs.some((l) => l.some(hit))) e.rest = fxJoin(fx.tabs.map((l) => l.filter((x) => !hit(x))), fx.after);
    };
    if (cfg.profiles) cfg.profiles.list.forEach(scrub);
    if (cfg.beltpacks) cfg.beltpacks.list.forEach(scrub);
    // fonctions des canaux audio (Always-On, Trigger…) qui visaient l'élément supprimé
    if (cfg.audio) for (const c of cfg.audio.list) {
      const d = chDecode(c.settings); if (!d) continue;
      const hit = (x) => x.type && pred(x);
      if (!d.usage.some(hit) && !d.tabs.some((l) => l.some(hit))) continue;
      d.usage = d.usage.filter((x) => !hit(x)); d.tabs = d.tabs.map((l) => l.filter((x) => !hit(x)));
      c.settings = chEncode(d);
    }
  }
  function removePartyline(cfg, id) {
    const pl = cfg.partylines;
    pl.list = pl.list.filter((p) => p.id !== id);
    pl.tomb = pl.tomb.filter((t) => t.id !== id); pl.tomb.push({ id, ts: nowTs() }); pl.tomb.sort((a, b) => a.id - b.id);
    removeRefs(cfg, (d) => d.type === DEST.PARTYLINE && d.id === id);
  }

  function setKeys(cfg, entry, keys) {
    entry.keys = keys;
    entry.audio = rebuildAudioUsage(entry.audio, keys);
  }

  function addProfile(cfg, name, copyFromId) {
    const P = cfg.profiles;
    const src = P.list.find((p) => p.id === copyFromId && p.ok) || P.list.find((p) => p.id === 0 && p.ok) || P.list.find((p) => p.ok) || (cfg.template && cfg.template.profile);
    if (!src) throw new Error('Aucun profil modèle disponible');
    const id = nextFreeId(P.list, 'id', 1, 255);
    const p = {
      ok: true, name, id, bpName: src.bpName, flagA: src.flagA, flagB: src.flagB,
      audio: src.audio.map((a) => Object.assign({}, a)), keys: JSON.parse(JSON.stringify(src.keys)),
      rest: src.rest.slice(), tail: src.tail.slice(), ts: nowTs(),
    };
    P.tomb = P.tomb.filter((t) => t.id !== id);
    P.list.push(p);
    return p;
  }
  function removeProfile(cfg, id) {
    if (id === 0) throw new Error('Le "Default Profile" ne peut pas être supprimé');
    const P = cfg.profiles;
    P.list = P.list.filter((p) => p.id !== id);
    P.tomb = P.tomb.filter((t) => t.id !== id); P.tomb.push({ id, ts: nowTs() }); P.tomb.sort((a, b) => a.id - b.id);
    if (cfg.beltpacks) cfg.beltpacks.list.forEach((b) => { if (b.profile === id) b.profile = 0; });
  }
  // "Change Profile" : comme dans la page web, applique les touches du profil au beltpack
  function applyProfileToBeltpack(cfg, bp, profileId) {
    bp.profile = profileId;
    const p = cfg.profiles && cfg.profiles.list.find((x) => x.id === profileId);
    if (p && p.ok && bp.ok) {
      bp.keys = JSON.parse(JSON.stringify(p.keys));
      const pf = fxSplit(p.rest), bf = fxSplit(bp.rest);
      if (pf && bf) {
        bp.rest = fxJoin(JSON.parse(JSON.stringify(pf.tabs, (k, v) => (v instanceof Uint8Array ? Array.from(v) : v))), bf.after);
        // Audio Usage : bits des onglets repris du profil, autres bits (appel entrant…) gardés
        const m = new Map();
        for (const a of bp.audio) { const f = a.flags & ~FX_BITS; if (f) m.set(a.type + ':' + a.id, fitVals(Object.assign({}, a, { flags: f }), a.flags, a.vals)); }
        for (const a of p.audio) {
          const f = a.flags & FX_BITS; if (!f) continue;
          const k = a.type + ':' + a.id, o = m.get(k);
          if (o) { const of = o.flags, ov = o.vals; o.flags |= f; o.z = a.z; fitVals(o, of, ov); } else m.set(k, fitVals(Object.assign({}, a, { flags: f }), a.flags, a.vals));
        }
        bp.audio = [...m.values()];
      }
      bp.audio = rebuildAudioUsage(bp.audio, bp.keys);
      copyProfileAudio(p, bp);
    }
  }
  function propagateProfile(cfg, profile) {
    if (!cfg.beltpacks) return 0; let n = 0;
    for (const bp of cfg.beltpacks.list) if (bp.profile === profile.id && bp.ok) { applyProfileToBeltpack(cfg, bp, profile.id); n++; }
    return n;
  }
  // "Deregister" : retire le beltpack ; les touches qui l'appelaient (par son identifiant interne) sont vidées.
  function removeBeltpack(cfg, index) {
    const B = cfg.beltpacks; const bp = B.list[index];
    B.list.splice(index, 1);
    removeRefs(cfg, (d) => d.type === DEST.BELTPACK && d.id === bp.slot);
    B.tomb = B.tomb.filter((t) => t.id !== bp.slot); B.tomb.push({ id: bp.slot, ts: nowTs() }); B.tomb.sort((a, b) => a.id - b.id);
    return bp;
  }
  function setIoMulticast(cfg, dev, ipStr) {
    const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ipStr.trim());
    if (!m || m.slice(1).some((x) => +x > 255) || +m[1] < 224 || +m[1] > 239) throw new Error('Adresse multicast invalide (224.0.0.0 – 239.255.255.255)');
    const e = cfg.io.list.find((x) => x.id === dev);
    for (let i = 0; i < 4; i++) { e.stream1[i] = +m[i + 1]; e.stream2[i] = +m[i + 1]; }
  }

  // ----- NSA
  function channelTypeForMode(mode) { return mode === 2 ? [DEST.FOURWIRE] : mode === 1 ? [DEST.INPUT, DEST.OUTPUT] : mode === 3 ? [DEST.INPUT] : mode === 4 ? [DEST.OUTPUT] : []; }
  const DEFAULT_CH_SETTINGS = {
    3: '070000ec000000000000' + '01e8fd0401900190' + '0001',
    5: '030000ec000000000000' + '01e8fd0401900190' + '0001',
    6: '050000ec000000000000' + '00fafd0101900000' + '0001',
  };
  function makeLink(cfg, dev, ch, mode, type) {
    const inCh = type === DEST.OUTPUT ? 0xff : ch, outCh = type === DEST.INPUT ? 0xff : ch;
    if (cfg.io6) return Uint8Array.of(dev, ch, inCh, outCh, inCh === 0xff ? 0 : 1, inCh, outCh === 0xff ? 0 : 1, outCh);
    return Uint8Array.of(1, dev, ch, inCh, outCh);
  }
  function makePair(cfg, idx, mode) {
    const inCh = mode === 0 || mode === 4 ? 0xff : idx, outCh = mode === 0 || mode === 3 ? 0xff : idx;
    if (cfg.io6) return { idx, mode, inCh, outCh, x: Uint8Array.of(inCh === 0xff ? 0 : 1, inCh, outCh === 0xff ? 0 : 1, outCh) };
    return { lead: 1, mode, inCh, outCh };
  }
  function addIoDevice(cfg, name) {
    const io = cfg.io;
    const id = nextFreeId(io.list, 'id', 1, 250);
    const ip = Uint8Array.of(239, 124, 239, (100 + id) & 0xff);
    const e = {
      id, type: 1, name, description: '',
      stream1: Uint8Array.of(...ip, 0xa0, 0x2d), stream2: Uint8Array.of(...ip, 0x9c, 0x45),
      pairs: [], trigIn: [1, 1, 1], trigOut: [1, 1, 1], extra: Uint8Array.of(0, 0), hw: new Uint8Array(6), ts: nowTs(),
    };
    for (let i = 0; i < 6; i++) e.pairs.push(makePair(cfg, i, 0));
    io.list.push(e);
    // triggers par défaut "TI x/1..3" / "TO x/1..3"
    for (const [type, pre] of [[7, 'TI'], [8, 'TO']]) for (let k = 0; k < 3; k++)
      cfg.triggers.list.push({ type, dev: id, idx: k, ts: nowTs(), dev2: id, idx2: k, enabled: 1, name: pre + ' ' + id + '/' + (k + 1), force: 0 });
    cfg.triggers.list.sort((a, b) => a.type - b.type || a.dev - b.dev || a.idx - b.idx);
    return e;
  }
  function setPairMode(cfg, dev, idx, mode, name) {
    const e = cfg.io.list.find((x) => x.id === dev);
    const old = e.pairs[idx];
    e.pairs[idx] = Object.assign(makePair(cfg, idx, mode), cfg.io6 ? { idx: old.idx } : {});
    const want = channelTypeForMode(mode);
    const A = cfg.audio.list;
    const existing = A.filter((c) => c.dev === dev && c.ch === idx);
    // supprime les canaux qui ne correspondent plus
    for (const c of existing) if (!want.includes(c.type)) {
      A.splice(A.indexOf(c), 1);
      removeRefs(cfg, (d) => d.type === c.type && d.id === ((dev << 8) | idx));
    }
    for (const t of want) {
      let c = A.find((x) => x.dev === dev && x.ch === idx && x.type === t);
      const base = name || ((t === DEST.FOURWIRE ? '4-Wire' : t === DEST.INPUT ? 'Input' : 'Output') + ' Cfg ' + dev + '/Ch ' + (idx + 1));
      if (!c) {
        c = { type: t, dev, ch: idx, ts: nowTs(), name: base, settings: fromHex(DEFAULT_CH_SETTINGS[t]) };
        A.push(c);
      }
      c.link = makeLink(cfg, dev, idx, mode, t);
    }
    A.sort((a, b) => a.dev - b.dev || a.ch - b.ch || a.type - b.type);
  }
  function removeIoDevice(cfg, dev) {
    cfg.io.list = cfg.io.list.filter((e) => e.id !== dev);
    cfg.audio.list = cfg.audio.list.filter((c) => c.dev !== dev);
    cfg.triggers.list = cfg.triggers.list.filter((t) => t.dev !== dev);
    cfg.audio.tomb = cfg.audio.tomb.filter((t) => t.dev !== dev); cfg.audio.tomb.push({ dev, ts: nowTs() });
    cfg.triggers.tomb = cfg.triggers.tomb.filter((t) => t.dev !== dev); cfg.triggers.tomb.push({ dev, ts: nowTs() });
    removeRefs(cfg, (d) => d.type >= 3 && d.type <= 8 && d.type !== 4 && (d.id >> 8) === dev);
  }
  function ipToStr(b) { return b[0] + '.' + b[1] + '.' + b[2] + '.' + b[3]; }

  // ---------------------------------------------------------------- texte lisible d'une touche (fiche, comparaison)
  function destName(cfg, d) {
    if (!d || !d.type) return '';
    if (d.type === DEST.PARTYLINE) { const p = cfg.partylines && cfg.partylines.list.find((x) => x.id === d.id); return p ? p.name : 'PL ' + d.id; }
    if (d.type === DEST.BELTPACK) { const b = cfg.beltpacks && cfg.beltpacks.list.find((x) => x.slot === d.id); return b ? b.name : 'BP ' + d.id; }
    if (d.type === DEST.TRIG_IN || d.type === DEST.TRIG_OUT) { const t = cfg.triggers && cfg.triggers.list.find((x) => x.type === d.type && ((x.dev << 8) | x.idx) === d.id); return t ? t.name : (d.type === 7 ? 'TI ' : 'TO ') + (d.id >> 8) + '/' + ((d.id & 0xff) + 1); }
    if (d.type === 4) return MENU_ITEMS[d.id] || 'Réglage n°' + d.id;
    const c = cfg.audio && cfg.audio.list.find((x) => x.type === d.type && ((x.dev << 8) | x.ch) === d.id);
    return c ? c.name : (DEST_LABEL[d.type] || 'Type ' + d.type) + ' ' + (d.id >> 8) + '/' + ((d.id & 0xff) + 1);
  }
  function keyText(cfg, k) {
    const fi = funcInfo(cfg, k.func);
    if (fi.id === 'none') return '';
    const label = fi.raw ? fi.label.replace(' (conservée)', '') : fi.label;
    const dests = k.dests.filter((d) => d.type).map((d) => destName(cfg, d));
    return dests.length ? label + ' › ' + dests.join(', ') : label;
  }

  // ---------------------------------------------------------------- importer depuis un autre fichier
  // sel = { partylines:[id], profiles:[id], io:[id] }. Les Partylines et IO Devices utilisés par les profils importés
  // sont repris automatiquement (Partylines rapprochées par nom). Retourne un compte rendu.
  function importFrom(cfg, src, sel) {
    const rep = { partylines: [], profiles: [], io: [], cleared: [] };
    const plMap = new Map(), audioMap = new Map();
    const plFor = (srcId) => {
      if (plMap.has(srcId)) return plMap.get(srcId);
      const sp = src.partylines.list.find((p) => p.id === srcId); if (!sp) return null;
      let tp = cfg.partylines.list.find((p) => p.name.trim().toUpperCase() === sp.name.trim().toUpperCase());
      if (!tp) {
        if (cfg.partylines.list.length >= 12) { plMap.set(srcId, null); return null; }
        tp = addPartyline(cfg, sp.name); tp.enabled = sp.enabled; tp.showOnReply = sp.showOnReply; rep.partylines.push(sp.name);
      }
      plMap.set(srcId, tp.id); return tp.id;
    };
    const ioFor = (srcDev) => {
      const se = src.io && src.io.list.find((x) => x.id === srcDev); if (!se || !cfg.io || !cfg.audio || !cfg.triggers) return null;
      if (rep.io.some((x) => x.src === srcDev)) return rep.io.find((x) => x.src === srcDev).dst;
      const e = addIoDevice(cfg, se.name); e.description = se.description || '';
      const ip = ipToStr(se.stream1);
      if (!cfg.io.list.some((x) => x !== e && ipToStr(x.stream1) === ip)) for (let i = 0; i < 4; i++) { e.stream1[i] = se.stream1[i]; e.stream2[i] = se.stream2[i]; }
      se.pairs.forEach((p, i) => { if (p.mode) setPairMode(cfg, e.id, i, p.mode); });
      for (const c of src.audio.list.filter((x) => x.dev === srcDev)) {
        const t = cfg.audio.list.find((x) => x.dev === e.id && x.ch === c.ch && x.type === c.type);
        if (t) { t.name = c.name; t.settings = chStripFx(c.settings); { const d = chDecode(c.settings); if (d && (d.usage.length || d.tabs.some((l) => l.length))) rep.cleared.push(c.name + ' : fonctions du canal (Always-On, Trigger…) non copiées'); } audioMap.set(c.type + ':' + ((srcDev << 8) | c.ch), (e.id << 8) | c.ch); }
      }
      e.trigIn = se.trigIn.slice(0, e.trigIn.length).concat(e.trigIn.slice(se.trigIn.length));
      e.trigOut = se.trigOut.slice(0, e.trigOut.length).concat(e.trigOut.slice(se.trigOut.length));
      for (const t of (src.triggers ? src.triggers.list : []).filter((x) => x.dev === srcDev)) {
        const tt = cfg.triggers.list.find((x) => x.dev === e.id && x.type === t.type && x.idx === t.idx);
        if (tt) { tt.name = t.name; tt.enabled = t.enabled; tt.force = t.force; }
      }
      rep.io.push({ src: srcDev, dst: e.id, name: se.name });
      return e.id;
    };
    for (const id of sel.partylines || []) plFor(id);
    for (const id of sel.io || []) ioFor(id);
    for (const id of sel.profiles || []) {
      const sp = src.profiles.list.find((p) => p.id === id && p.ok); if (!sp) continue;
      if (src.v11 !== cfg.v11) throw new Error('Profils : les deux fichiers ne viennent pas de la même génération de firmware, import des profils impossible.');
      let name = sp.name; let n = 2; while (cfg.profiles.list.some((p) => p.name === name)) name = sp.name.slice(0, 20) + ' ' + n++;
      const p = addProfile(cfg, name, 0);
      p.bpName = sp.bpName; p.flagA = sp.flagA; p.flagB = sp.flagB; p.rest = sp.rest.slice(); p.tail = sp.tail.slice();
      const keys = JSON.parse(JSON.stringify(sp.keys));
      for (const [ki, k] of keys.entries()) {
        if (!k.func) continue;
        let ok = true;
        for (const d of k.dests) {
          if (!d.type) continue;
          if (d.type === DEST.PARTYLINE) { const t = plFor(d.id); if (t == null) ok = false; else d.id = t; }
          else if (d.type === DEST.BELTPACK) ok = false;
          else if (d.type >= 3 && d.type <= 6) {
            if (!audioMap.has(d.type + ':' + d.id)) ioFor(d.id >> 8);
            const t = audioMap.get(d.type + ':' + d.id); if (t == null) ok = false; else d.id = t;
          } else ok = false;
        }
        if (!ok) { keys[ki] = { func: 0, mode: 0, prio: 0, group: 0, action: 1, dests: [{ type: 0, id: 0 }] }; rep.cleared.push(name + ' : ' + (ki === 6 ? 'Reply' : 'Key ' + (ki + 1))); }
      }
      p.audio = [];
      setKeys(cfg, p, keys);
      rep.profiles.push(name);
    }
    return rep;
  }

  // ---------------------------------------------------------------- modèle de départ par services
  // depts = ['SON','LUMIERE',...] ; crée GENERAL + une Partyline par service, un profil par service
  // (Key 1 : Talk - Always Listen GENERAL, Key 2 : Talk - Always Listen service) et un profil REGIE qui parle à tous.
  function starterPack(cfg, depts, regieName = 'REGIE') {
    const plId = (name) => { const p = cfg.partylines.list.find((x) => x.name.toUpperCase() === name.toUpperCase()); return p ? p.id : addPartyline(cfg, name).id; };
    const gen = plId('GENERAL');
    const made = [];
    const tal = funcCode(cfg, 'tal');
    const key = (plid, mode = 2) => ({ func: tal, mode, prio: 0, group: 0, action: 1, dests: [{ type: DEST.PARTYLINE, id: plid }] });
    const mk = (name, keysFn) => {
      if (cfg.profiles.list.some((p) => p.name.toUpperCase() === name.toUpperCase())) return;
      const p = addProfile(cfg, name, 0); const keys = JSON.parse(JSON.stringify(p.keys));
      keysFn(keys); setKeys(cfg, p, keys); made.push(name);
    };
    const ids = depts.map((d) => [d, plId(d)]);
    for (const [d, id] of ids) mk(d, (k) => { k[0] = key(gen); k[1] = key(id); });
    if (regieName) mk(regieName, (k) => { k[0] = key(gen); ids.slice(0, 5).forEach(([, id], i) => { k[i + 1] = key(id); }); });
    return made;
  }

  // ---------------------------------------------------------------- comparaison de deux configurations
  // opts.byName : partylines et profils associés par leur nom (comparaison avec une demande réimportée)
  function diffConfigs(a, b, opts = {}) {
    const rows = [];
    const add = (section, item, va, vb) => { if (String(va) !== String(vb)) rows.push({ section, item, a: va === undefined ? '—' : va, b: vb === undefined ? '—' : vb }); };
    add('Network Space', 'Name', a.network && a.network.name, b.network && b.network.name);
    if (a.network && b.network) for (const k of ['dscpPtp', 'dscpRtp', 'dscpControl', 'ttl']) add('Network Space', k, a.network[k], b.network[k]);
    const byKey = (la, lb, kf, section, label, fields) => {
      const ma = new Map((la || []).map((x) => [kf(x), x])), mb = new Map((lb || []).map((x) => [kf(x), x]));
      for (const k of new Set([...ma.keys(), ...mb.keys()])) {
        const xa = ma.get(k), xb = mb.get(k);
        if (!xa || !xb) { add(section, label(xa || xb), xa ? 'présent' : 'absent', xb ? 'présent' : 'absent'); continue; }
        for (const [fname, f] of fields) add(section, label(xa) + ' · ' + fname, f(xa, a), f(xb, b));
      }
    };
    const L = (c, k) => (c[k] ? c[k].list : []);
    const extra = (k) => { const t = []; if (k.prio) t.push(KEY_PRIOS[k.prio] || 'prio ' + k.prio); if (k.group) t.push('Key Group ' + k.group); if ((k.action ?? 1) !== 1) t.push(KEY_ACTIONS[k.action] || 'action ' + k.action); return t.length ? ' [' + t.join(', ') + ']' : ''; };
    const keysF = (i) => [i === 6 ? 'Reply' : 'Key ' + (i + 1), (x, c) => (x.ok ? (keyText(c, x.keys[i]) || 'None') + extra(x.keys[i]) : '(non lisible)')];
    const K = [0, 1, 2, 3, 4, 5, 6].map(keysF);
    byKey(L(a, 'partylines'), L(b, 'partylines'), opts.byName ? (x) => x.name.trim().toUpperCase() : (x) => x.id, 'Partylines', (x) => x.id + ' ' + x.name, [['Name', (x) => x.name], ['Enabled', (x) => (x.enabled ? 'oui' : 'non')], ['Show on Reply', (x) => (x.showOnReply ? 'oui' : 'non')]]);
    byKey(L(a, 'profiles'), L(b, 'profiles'), opts.byName ? (x) => x.name.trim().toUpperCase() : (x) => x.id, 'Profiles', (x) => x.name, [['Name', (x) => x.name], ['Name (BP)', (x) => x.bpName], ...K, ['Autres réglages (audio, menus…)', (x) => (x.ok ? 'empreinte ' + hash(x.rest) : '')]]);
    const prName = (c, id) => { const p = L(c, 'profiles').find((x) => x.id === id); return p ? p.name : id; };
    byKey(L(a, 'beltpacks'), L(b, 'beltpacks'), (x) => hex(x.dev), 'Beltpacks', (x) => x.name, [['Name', (x) => x.name], ['ID', (x) => x.uid], ['Profile', (x, c) => prName(c, x.profile)], ...K]);
    byKey(L(a, 'io'), L(b, 'io'), (x) => x.id, 'IO Devices', (x) => x.name, [['Name', (x) => x.name], ['Multicast IP', (x) => ipToStr(x.stream1)], ['Pairs', (x) => x.pairs.map((p) => PAIR_MODES[p.mode] || p.mode).join(' / ')], ['Hardware', (x) => hex(x.hw).toUpperCase()]]);
    byKey(L(a, 'audio'), L(b, 'audio'), (x) => x.type + ':' + x.dev + ':' + x.ch, 'Audio Channels', (x) => x.name, [['Name', (x) => x.name], ['Réglages', (x) => hex(x.settings)]]);
    byKey(L(a, 'triggers'), L(b, 'triggers'), (x) => x.type + ':' + x.dev + ':' + x.idx, 'Triggers', (x) => x.name, [['Name', (x) => x.name], ['Enabled', (x) => (x.enabled ? 'oui' : 'non')], ['Mode', (x) => TRIGGER_FORCE[x.force] || x.force]]);
    return rows;
  }
  function hash(bytes) { let h = 2166136261; for (const x of bytes) { h ^= x; h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0').slice(0, 6); }

  // ---------------------------------------------------------------- nouveau fichier depuis un modèle
  async function newFromTemplate(templateBytes, netName) {
    const cfg = await load(templateBytes);
    cfg.network.name = netName;
    cfg.originalRaw = new Uint8Array(0); // force la mise à jour des horodatages à l'enregistrement
    return cfg;
  }
  // Fabrique un modèle vierge à partir d'un fichier existant (sans partylines, profils perso, beltpacks, NSA).
  async function makeBlankTemplate(fileBytes, netName = 'NOUVEAU RESEAU') {
    const cfg = await load(fileBytes);
    cfg.network.name = netName;
    cfg.partylines = { tomb: [], list: [] };
    const def = cfg.profiles.list.find((p) => p.id === 0) || cfg.profiles.list[0];
    def.name = 'Default Profile'; def.keys = emptyKeys(cfg.v11); def.audio = []; def.ts = 0;
    cfg.profiles = { tomb: [], list: [def] };
    cfg.beltpacks = { list: [], tomb: [] };
    cfg.io = { list: [] }; cfg.audio = { tomb: [], list: [] }; cfg.triggers = { tomb: [], list: [] };
    return save(cfg);
  }

  const api = {
    crc16xmodem, unpackContainer, packContainer, parseRaw, serializeRaw, clone, load, save, newFromTemplate, makeBlankTemplate,
    KEY_FUNCS_V10, KEY_FUNCS_V11, SAFE_FUNCS, KEY_MODES, KEY_PRIOS, KEY_ACTIONS, DEST, DEST_LABEL, PAIR_MODES, TRIGGER_FORCE, PIN_MODES, BLOCK_NAMES,
    CH_TABS, chDecode, chEncode, chStripFx, fxSplit, fxJoin, alwaysOnListen, setAlwaysOnListen, channelAlwaysOn, setChannelAlwaysOn, profAudioLayout, profAudioPos,
    funcCode, funcInfo, addPartyline, removePartyline, addProfile, removeProfile, setKeys, applyProfileToBeltpack,
    propagateProfile, removeBeltpack, setIoMulticast, addIoDevice, removeIoDevice, setPairMode, channelTypeForMode, rebuildAudioUsage,
    emptyKeys, nextFreeId, hex, fromHex, ipToStr, eq, nowTs,
    destName, keyText, importFrom, starterPack, diffConfigs,
    _internals: { parseBeltpacksImpl, writeBeltpacks },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BolCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
