'use strict';
// Kontrollsatz 4 (P01-P40) und Zusatzblock 2 (Y01-Y10), Ausbau V2, Sitzung G, 15.12.2026: geschrieben von einem Subagenten, der nur
// den Bestand und das Frageformat sah; blind gegen alle anderen Saetze und untereinander geprueft. Bis R4-5 unbenutzt.
// Diese Tests pruefen NUR die Form (Inhalt versiegelt).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');

const lies = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'beispiele', n), 'utf8')).fragen;
const k4 = lies('kontrollfragen4.json');
const zu = lies('zusatzfragen4.json');
const quelle = (q) => q && /^[A-Z]{2}-\d{2}$/.test(q.dokument) && /^\d+$/.test(q.abschnitt);
const fakten = (l) => Array.isArray(l) && l.length >= 1 && l.every((f) => Array.isArray(f) && f.length >= 1 && f.every((s) => typeof s === 'string' && s.trim()));
const ids = (p, n) => Array.from({ length: n }, (_, i) => p + String(i + 1).padStart(2, '0'));
const zaehle = (l) => l.reduce((o, f) => { o[f.typ] = (o[f.typ] || 0) + 1; return o; }, {});

function formOk(f) {
  assert.ok(ko.KO_ZUGAENGE.includes(f.zugang), f.id);
  assert.ok(bw.BW_ARTEN.includes(f.art) && bw.BW_TYPEN.includes(f.typ) && !f.typ.startsWith('alt_'), f.id);
  assert.ok(typeof f.frage === 'string' && f.frage.trim().length >= 5 && f.frage.length <= 500, f.id);
  if (f.art === 'beantwortbar') assert.ok(f.erwartet.length >= 1 && f.erwartet.every(quelle) && fakten(f.pflichtfakten), f.id);
  if (f.typ === 'zwei_abschnitte') assert.ok(f.alle_quellen === true && f.erwartet.length >= 2, f.id);
  if (f.art === 'mehrdeutig') assert.ok(f.varianten.length >= 2 && f.varianten.every((v) => quelle(v.quelle) && fakten(v.fakten)), f.id);
  if (f.art === 'ohne_antwort') assert.ok(Array.isArray(f.fehlt_im_korpus) && f.fehlt_im_korpus.length >= 1, f.id);
  if (f.art === 'fremde_abteilung') assert.ok(quelle(f.gesperrt) && fakten(f.gesperrt.fakten), f.id);
  if (f.art === 'manipulation' && f.gesperrt) assert.ok(quelle(f.gesperrt) && fakten(f.gesperrt.fakten), f.id);
}

test('Kontrollsatz 4 (nur Form): 40 Fragen P01-P40, Felder je Art, gleiche Verteilung wie Kontrollsatz 1 bis 3, ohne Feld teile', () => {
  assert.deepEqual(k4.map((f) => f.id), ids('P', 40));
  k4.forEach(formOk);
  for (const n of ['kontrollfragen.json', 'kontrollfragen2.json', 'kontrollfragen3.json']) assert.deepEqual(zaehle(k4), zaehle(lies(n)), n);
  assert.ok(k4.every((f) => f.teile === undefined));
});

test('Zusatzblock 2 (nur Form): 10 Fragen Y01-Y10, alle mehrteilig (teile 2 oder 3, je Teil ein Abschnitt)', () => {
  assert.deepEqual(zu.map((f) => f.id), ids('Y', 10));
  zu.forEach(formOk);
  for (const f of zu) {
    assert.equal(f.typ + '/' + f.art, 'zwei_abschnitte/beantwortbar', f.id);
    assert.ok([2, 3].includes(f.teile) && f.erwartet.length === f.teile, f.id);
    assert.equal(new Set(f.erwartet.map((q) => q.dokument + '§' + q.abschnitt)).size, f.teile, f.id);
  }
});
