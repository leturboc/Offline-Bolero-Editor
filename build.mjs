// Construit le fichier unique hors ligne : Bolero-Offline-Editor.html
// Usage : node build.mjs
import fs from 'fs';
const core = fs.readFileSync('src/bol-core.js', 'utf8');
const sheetio = fs.readFileSync('src/sheet-io.js', 'utf8');
const matrix = fs.readFileSync('src/matrix-infer.js', 'utf8');
const pdf = fs.readFileSync('src/pdf-table.js', 'utf8');
const ev = fs.readFileSync('src/event-preset.js', 'utf8');
const tpl = fs.readFileSync('src/template-blank.bol').toString('base64');
let html = fs.readFileSync('src/app.html', 'utf8');
html = html.replace('/*__CORE__*/', () => core).replace('/*__SHEETIO__*/', () => sheetio).replace('/*__MATRIX__*/', () => matrix).replace('/*__PDF__*/', () => pdf).replace('/*__EVENT__*/', () => ev).replace('__TEMPLATE_B64__', tpl);
fs.writeFileSync('Bolero-Offline-Editor.html', html);
console.log('OK Bolero-Offline-Editor.html', html.length, 'octets');
