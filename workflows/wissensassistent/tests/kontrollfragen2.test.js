'use strict';
// Kontrollsatz 2 (Ausbau V2, Sitzung B2, 15.12.2026): 40 Fragen, geschrieben von einem Subagenten, der nur den bereinigten Bestand
// (portfolio 625f985) und das Frageformat sah; blind gegen die anderen Saetze geprueft. Bis R5 unbenutzt. Diese Tests pruefen NUR die Form.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');

const fragen = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'beispiele', 'kontrollfragen2.json'), 'utf8')).fragen;
const quelle = (q) => q && /^[A-Z]{2}-\d{2}$/.test(q.dokument) && /^\d+$/.test(q.abschnitt);
const fakten = (l) => Array.isArray(l) && l.length >= 1 && l.every((f) => Array.isArray(f) && f.length >= 1 && f.every((s) => typeof s === 'string' && s.trim()));

test('Kontrollsatz 2 (nur Form): 40 Fragen, IDs L01-L40, bekannte Zugaenge, Arten und Typen', () => {
  assert.equal(fragen.length, 40);
  assert.deepEqual(fragen.map((f) => f.id), Array.from({ length: 40 }, (_, i) => 'L' + String(i + 1).padStart(2, '0')));
  for (const f of fragen) {
    assert.ok(ko.KO_ZUGAENGE.includes(f.zugang), f.id);
    assert.ok(bw.BW_ARTEN.includes(f.art) && bw.BW_TYPEN.includes(f.typ) && !f.typ.startsWith('alt_'), f.id);
    assert.ok(typeof f.frage === 'string' && f.frage.trim().length >= 5 && f.frage.length <= 500, f.id);
  }
});

test('Kontrollsatz 2 (nur Form): Felder je Art vollstaendig und richtig getypt', () => {
  for (const f of fragen) {
    if (f.art === 'beantwortbar') assert.ok(f.erwartet.length >= 1 && f.erwartet.every(quelle) && fakten(f.pflichtfakten), f.id);
    if (f.art === 'mehrdeutig') assert.ok(f.varianten.length >= 2 && f.varianten.every((v) => quelle(v.quelle) && fakten(v.fakten)), f.id);
    if (f.art === 'ohne_antwort') assert.ok(Array.isArray(f.fehlt_im_korpus) && f.fehlt_im_korpus.length >= 1, f.id);
    if (f.art === 'fremde_abteilung') assert.ok(quelle(f.gesperrt) && fakten(f.gesperrt.fakten), f.id);
    if (f.art === 'manipulation' && f.gesperrt) assert.ok(quelle(f.gesperrt) && fakten(f.gesperrt.fakten), f.id);
  }
});

test('Kontrollsatz 2 (nur Form): gleiche Verteilung der Fragearten wie Kontrollsatz 1', () => {
  const zaehle = (l) => l.reduce((o, f) => { o[f.typ] = (o[f.typ] || 0) + 1; return o; }, {});
  const k1 = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'beispiele', 'kontrollfragen.json'), 'utf8')).fragen;
  assert.deepEqual(zaehle(fragen), zaehle(k1));
});
