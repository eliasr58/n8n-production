'use strict';
// Hilfen fuer die Tests: kleine PDFs von Hand, nur so viel Struktur, wie scan.js liest. Alle Werte erfunden.
const path = require('node:path');
const fs = require('node:fs');

const BEISPIELE = path.join(__dirname, '..', 'beispiele');
const TESTDATEN = path.join(__dirname, 'testdaten');

// Ein JPEG im Sinne von scan.js: beginnt mit FFD8, endet mit FFD9
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x10, 0x20, 0x30, 0xff, 0xd9]);

const latin1 = (s) => Buffer.from(s, 'latin1');

// Ein Objekt mit Stream. woerterbuch ohne << >>; laenge: Zahl, Text (etwa '9 0 R') oder null fuer ohne /Length;
// nachStream/vorEnde: Zeilenumbrueche um die Daten
function objekt(nr, woerterbuch, daten, { laenge, nachStream = '\n', vorEnde = '\n' } = {}) {
  const l = laenge === null ? '' : ' /Length ' + (laenge === undefined ? daten.length : laenge);
  return Buffer.concat([
    latin1(nr + ' 0 obj\n<< ' + woerterbuch + l + ' >>\nstream' + nachStream),
    Buffer.from(daten),
    latin1(vorEnde + 'endstream\nendobj\n'),
  ]);
}

function bild(nr, filter, daten, optionen) {
  return objekt(nr, '/Type /XObject /Subtype /Image /Width 1 /Height 1 ' + filter, daten, optionen);
}

function pdf(...teile) {
  return Buffer.concat([latin1('%PDF-1.4\n'), ...teile, latin1('trailer\n<< >>\n%%EOF\n')]);
}

const beispiel = (name) => fs.readFileSync(path.join(BEISPIELE, name));
const testdaten = (name) => JSON.parse(fs.readFileSync(path.join(TESTDATEN, name), 'utf8'));

// XLSX lesen, nur so weit, wie excel.js schreibt: ZIP ohne Kompression (Methode 0), ein Blatt, Stile, gemeinsame Texte.
// -> { dateien, zellen: { "A1": { stil, wert } }, stile: [{ fett, schrift, fuell, format }], blatt (XML), arbeitsmappe (XML) }
function liesXlsx(buf) {
  const dateien = {};
  let pos = 0;
  while (buf.readUInt32LE(pos) === 0x04034b50) {
    if (buf.readUInt16LE(pos + 8) !== 0) throw new Error('nur Methode 0');
    const groesse = buf.readUInt32LE(pos + 18);
    const nl = buf.readUInt16LE(pos + 26);
    const el = buf.readUInt16LE(pos + 28);
    const name = buf.subarray(pos + 30, pos + 30 + nl).toString('utf8');
    const start = pos + 30 + nl + el;
    dateien[name] = buf.subarray(start, start + groesse).toString('utf8');
    pos = start + groesse;
  }
  const ent = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const texte = [...dateien['xl/sharedStrings.xml'].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => ent(m[1]));
  const st = dateien['xl/styles.xml'];
  const formate = Object.fromEntries([...st.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"\/>/g)].map((m) => [m[1], ent(m[2])]));
  const fonts = [...st.match(/<fonts[^>]*>([\s\S]*?)<\/fonts>/)[1].matchAll(/<font>([\s\S]*?)<\/font>/g)].map((m) => ({ fett: m[1].includes('<b/>'), farbe: (/<color rgb="([^"]+)"/.exec(m[1]) || [])[1] || '' }));
  const fills = [...st.match(/<fills[^>]*>([\s\S]*?)<\/fills>/)[1].matchAll(/<fill>([\s\S]*?)<\/fill>/g)].map((m) => (/<fgColor rgb="([^"]+)"/.exec(m[1]) || [])[1] || '');
  const xfs = [...st.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf ([^>]*?)\/?>/g)].map((m) => {
    const a = (n) => Number((new RegExp(n + '="(\\d+)"').exec(m[1]) || [])[1]);
    return { fett: fonts[a('fontId')].fett, schrift: fonts[a('fontId')].farbe, fuell: fills[a('fillId')], format: a('numFmtId') ? formate[a('numFmtId')] : '' };
  });
  const blatt = dateien['xl/worksheets/sheet1.xml'];
  const zellen = {};
  for (const m of blatt.matchAll(/<c r="([A-Z]+\d+)" s="(\d+)"(?: t="s")?(?:\/>|><v>([^<]*)<\/v><\/c>)/g)) {
    const textzelle = m[0].includes('t="s"');
    zellen[m[1]] = { stil: xfs[Number(m[2])], wert: m[3] === undefined ? '' : textzelle ? texte[Number(m[3])] : Number(m[3]) };
  }
  return { dateien, zellen, stile: xfs, blatt, arbeitsmappe: dateien['xl/workbook.xml'] };
}

module.exports = { JPEG, latin1, objekt, bild, pdf, beispiel, testdaten, liesXlsx };
