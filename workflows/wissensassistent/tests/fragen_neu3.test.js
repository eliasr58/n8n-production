'use strict';
// Die 10 Entwicklungsfragen der Runde 3 (Ausbau V2, Sitzung E, 15.12.2026): je 5 mehrdeutige Fragen und 5 mit zwei noetigen
// Stellen. Quellen sichtbar, Fakten stehen woertlich dort; mehrdeutig: die Faelle unterscheiden sich wirklich; zwei Stellen:
// jede Quelle traegt einen Fakt, keine traegt alle.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');
const h = require('./hilfen.js');

const doks = h.korpus();
const fragen = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'beispiele', 'fragen_neu3.json'), 'utf8')).fragen;
const abschnittText = (q) => { const a = h.abschnitt(doks, q.dokument, q.abschnitt); return a ? a.titel + '\n' + a.text : null; };
const quelleOk = (f, q) => {
  const d = doks.find((x) => x.id === q.dokument);
  assert.ok(d, f.id + ': ' + q.dokument + ' fehlt');
  assert.ok(ko.koSichtbar(d.abteilung, f.zugang), f.id + ': ' + q.dokument + ' nicht sichtbar fuer ' + f.zugang);
  assert.ok(abschnittText(q), f.id + ': ' + q.dokument + ' §' + q.abschnitt + ' fehlt');
};

test('Runde 3: 10 Fragen N41-N50, N41-N45 mehrdeutig, N46-N50 zwei Abschnitte, alle Zugaenge, keine Dokument-ID im Text', () => {
  assert.deepEqual(fragen.map((f) => f.id), Array.from({ length: 10 }, (_, i) => 'N' + (41 + i)));
  for (const f of fragen) {
    assert.ok(ko.KO_ZUGAENGE.includes(f.zugang), f.id);
    assert.doesNotMatch(f.frage, /\b[A-Z]{2}-\d{2}\b/, f.id);
  }
  assert.deepEqual(fragen.map((f) => f.typ + '/' + f.art), [...Array(5).fill('mehrdeutig/mehrdeutig'), ...Array(5).fill('zwei_abschnitte/beantwortbar')]);
  for (const z of ko.KO_ZUGAENGE) assert.ok(fragen.filter((f) => f.zugang === z).length >= 3, z);
});

test('Runde 3, mehrdeutig: Varianten sichtbar, Fakten im eigenen Abschnitt, je zwei Varianten verschieden', () => {
  for (const f of fragen.filter((x) => x.art === 'mehrdeutig')) {
    assert.ok(f.varianten.length >= 2, f.id);
    const quellen = f.varianten.map((v) => v.quelle.dokument + '§' + v.quelle.abschnitt);
    assert.equal(new Set(quellen).size, quellen.length, f.id);
    for (const v of f.varianten) {
      quelleOk(f, v.quelle);
      assert.ok(v.fakten.every((p) => bw.bwEnthaelt(abschnittText(v.quelle), p)), f.id + ': ' + quellen.join(','));
    }
    const fehltIn = (a, b) => a.fakten.some((p) => !bw.bwEnthaelt(abschnittText(b.quelle), p));
    f.varianten.forEach((a, i) => f.varianten.forEach((b, j) => {
      if (j > i) assert.ok(fehltIn(a, b) || fehltIn(b, a), f.id + ': Varianten ' + i + ' und ' + j + ' nicht verschieden');
    }));
  }
});

test('Runde 3, zwei Abschnitte: alle_quellen, jede Quelle traegt einen Fakt, keine traegt alle', () => {
  for (const f of fragen.filter((x) => x.typ === 'zwei_abschnitte')) {
    assert.equal(f.alle_quellen, true, f.id);
    assert.ok(f.erwartet.length >= 2, f.id);
    f.erwartet.forEach((q) => quelleOk(f, q));
    for (const p of f.pflichtfakten) assert.ok(f.erwartet.some((q) => bw.bwEnthaelt(abschnittText(q), p)), f.id + ': ' + JSON.stringify(p));
    for (const q of f.erwartet) assert.ok(f.pflichtfakten.some((p) => bw.bwEnthaelt(abschnittText(q), p)), f.id + ': ' + q.dokument + ' §' + q.abschnitt);
    assert.ok(!f.erwartet.some((q) => f.pflichtfakten.every((p) => bw.bwEnthaelt(abschnittText(q), p))), f.id + ': eine Quelle reicht');
  }
});
