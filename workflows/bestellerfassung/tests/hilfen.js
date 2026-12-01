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

module.exports = { JPEG, latin1, objekt, bild, pdf, beispiel, testdaten };
