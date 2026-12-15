'use strict';
// Die 15 Entwicklungsfragen der Runde 4 (Ausbau V2, Sitzung G, 15.12.2026): mehrteilig, zwei oder drei Teile, je Teil eine eigene
// Stelle (Feld `teile`, `typ` zwei_abschnitte). Quellen sichtbar, Fakten stehen woertlich dort; jede Quelle traegt einen Fakt, keine alle.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');
const h = require('./hilfen.js');

const doks = h.korpus();
const fragen = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'beispiele', 'fragen_neu4.json'), 'utf8')).fragen;
const abschnittText = (q) => { const a = h.abschnitt(doks, q.dokument, q.abschnitt); return a ? a.titel + '\n' + a.text : null; };

test('Runde 4: 15 Fragen N51-N65, alle mehrteilig (2 oder 3 Teile), je Zugang 5, keine Dokument-ID im Text', () => {
  assert.deepEqual(fragen.map((f) => f.id), Array.from({ length: 15 }, (_, i) => 'N' + (51 + i)));
  for (const f of fragen) {
    assert.equal(f.typ + '/' + f.art, 'zwei_abschnitte/beantwortbar', f.id);
    assert.ok([2, 3].includes(f.teile), f.id);
    assert.doesNotMatch(f.frage, /\b[A-Z]{2}-\d{2}\b/, f.id);
  }
  for (const z of ko.KO_ZUGAENGE) assert.equal(fragen.filter((f) => f.zugang === z).length, 5, z);
});

test('Runde 4: je Teil ein sichtbarer Abschnitt, alle verschieden, jeder traegt einen Fakt, keiner alle', () => {
  for (const f of fragen) {
    assert.equal(f.alle_quellen, true, f.id);
    assert.equal(f.erwartet.length, f.teile, f.id);
    assert.equal(new Set(f.erwartet.map((q) => q.dokument + '§' + q.abschnitt)).size, f.teile, f.id);
    for (const q of f.erwartet) {
      const d = doks.find((x) => x.id === q.dokument);
      assert.ok(d && ko.koSichtbar(d.abteilung, f.zugang) && abschnittText(q), f.id + ': ' + q.dokument + ' §' + q.abschnitt);
      assert.ok(f.pflichtfakten.some((p) => bw.bwEnthaelt(abschnittText(q), p)), f.id + ': ' + q.dokument + ' §' + q.abschnitt);
    }
    for (const p of f.pflichtfakten) assert.ok(f.erwartet.some((q) => bw.bwEnthaelt(abschnittText(q), p)), f.id + ': ' + JSON.stringify(p));
    assert.ok(!f.erwartet.some((q) => f.pflichtfakten.every((p) => bw.bwEnthaelt(abschnittText(q), p))), f.id + ': eine Quelle reicht');
  }
});
