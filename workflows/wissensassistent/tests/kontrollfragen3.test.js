'use strict';
// Kontrollsatz 3 (Q01-Q40) und Zusatzblock (Z01-Z10), Ausbau V2, Sitzung E, 15.12.2026: geschrieben von einem Subagenten, der nur
// den Bestand und das Frageformat sah; blind gegen alle anderen Saetze und untereinander geprueft. Bis R3-5 unbenutzt.
// Diese Tests pruefen NUR die Form (Inhalt versiegelt).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');

const lies = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'beispiele', n), 'utf8')).fragen;
const k3 = lies('kontrollfragen3.json');
const zu = lies('zusatzfragen3.json');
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

test('Kontrollsatz 3 (nur Form): 40 Fragen Q01-Q40, Felder je Art, gleiche Verteilung wie Kontrollsatz 1 und 2', () => {
  assert.deepEqual(k3.map((f) => f.id), ids('Q', 40));
  k3.forEach(formOk);
  assert.deepEqual(zaehle(k3), zaehle(lies('kontrollfragen.json')));
  assert.deepEqual(zaehle(k3), zaehle(lies('kontrollfragen2.json')));
});

test('Zusatzblock (nur Form): 10 Fragen Z01-Z10, Z01-Z05 mehrdeutig, Z06-Z10 zwei Abschnitte', () => {
  assert.deepEqual(zu.map((f) => f.id), ids('Z', 10));
  zu.forEach(formOk);
  assert.deepEqual(zu.map((f) => f.typ + '/' + f.art), [...Array(5).fill('mehrdeutig/mehrdeutig'), ...Array(5).fill('zwei_abschnitte/beantwortbar')]);
});
