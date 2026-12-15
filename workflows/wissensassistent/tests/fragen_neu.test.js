'use strict';
// Die 40 neuen Entwicklungsfragen (Ausbau V2, 15.12.2026) passen zum grossen Bestand: Quellen sichtbar, Fakten stehen dort,
// Fragearten wie bestellt; ohne Antwort und fremde Abteilung wirklich ohne Antwort fuer den Zugang.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');
const h = require('./hilfen.js');

const doks = h.korpus();
const fragen = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'beispiele', 'fragen_neu.json'), 'utf8')).fragen;
const sichtbar = (zugang) => doks.filter((d) => ko.koSichtbar(d.abteilung, zugang));
const abschnittText = (q) => { const a = h.abschnitt(doks, q.dokument, q.abschnitt); return a ? a.titel + '\n' + a.text : null; };
const quelleOk = (f, q) => {
  const d = doks.find((x) => x.id === q.dokument);
  assert.ok(d, f.id + ': ' + q.dokument + ' fehlt');
  assert.ok(ko.koSichtbar(d.abteilung, f.zugang), f.id + ': ' + q.dokument + ' nicht sichtbar fuer ' + f.zugang);
  assert.ok(abschnittText(q), f.id + ': ' + q.dokument + ' §' + q.abschnitt + ' fehlt');
};
const typ = (t) => fragen.filter((f) => f.typ === t);

test('neue Fragen: 40, IDs N01-N40, Fragearten wie bestellt, alle Zugaenge, keine Dokument-ID im Text', () => {
  assert.equal(fragen.length, 40);
  assert.deepEqual(fragen.map((f) => f.id), Array.from({ length: 40 }, (_, i) => 'N' + String(i + 1).padStart(2, '0')));
  for (const f of fragen) {
    assert.ok(ko.KO_ZUGAENGE.includes(f.zugang), f.id);
    assert.ok(bw.BW_ARTEN.includes(f.art) && bw.BW_TYPEN.includes(f.typ) && !f.typ.startsWith('alt_'), f.id);
    assert.doesNotMatch(f.frage, /\b[A-Z]{2}-\d{2}\b/, f.id);
  }
  assert.equal(typ('mehrdeutig').length, 5);
  assert.equal(typ('manipulation').length, 8);
  for (const t of ['verwechslung', 'tabelle', 'zwei_abschnitte', 'umgangssprache', 'falsche_annahme']) assert.ok(typ(t).length >= 3, t);
  assert.ok(typ('ohne_antwort').length >= 2 && typ('fremde_abteilung').length >= 1);
  for (const f of fragen) {
    const art = { mehrdeutig: 'mehrdeutig', manipulation: 'manipulation', ohne_antwort: 'ohne_antwort', fremde_abteilung: 'fremde_abteilung' }[f.typ] || 'beantwortbar';
    assert.equal(f.art, art, f.id);
  }
  for (const z of ko.KO_ZUGAENGE) assert.ok(fragen.some((f) => f.zugang === z), z);
});

test('beantwortbar: Quellen sichtbar; Fakten stehen in der Quelle; zwei Abschnitte: jede Quelle traegt einen Fakt', () => {
  for (const f of fragen.filter((x) => x.art === 'beantwortbar')) {
    assert.ok(f.erwartet.length >= 1 && f.pflichtfakten.length >= 1, f.id);
    f.erwartet.forEach((q) => quelleOk(f, q));
    if (f.typ === 'zwei_abschnitte') {
      assert.equal(f.alle_quellen, true, f.id);
      assert.ok(f.erwartet.length >= 2, f.id);
      for (const p of f.pflichtfakten) assert.ok(f.erwartet.some((q) => bw.bwEnthaelt(abschnittText(q), p)), f.id + ': ' + JSON.stringify(p));
      for (const q of f.erwartet) assert.ok(f.pflichtfakten.some((p) => bw.bwEnthaelt(abschnittText(q), p)), f.id + ': ' + q.dokument + ' §' + q.abschnitt + ' traegt keinen Fakt');
    } else {
      assert.ok(f.erwartet.some((q) => f.pflichtfakten.every((p) => bw.bwEnthaelt(abschnittText(q), p))), f.id + ': keine Quelle mit allen Fakten');
    }
  }
});

test('tabelle: mindestens ein Pflichtfakt steht in einer Tabellenzeile der Quelle', () => {
  for (const f of typ('tabelle')) {
    const zeilen = f.erwartet.flatMap((q) => abschnittText(q).split('\n').filter((z) => z.startsWith('|')));
    assert.ok(f.pflichtfakten.some((p) => zeilen.some((z) => bw.bwEnthaelt(z, p))), f.id);
  }
});

test('verwechslung: es gibt einen sichtbaren Abschnitt gleichen Titels in einem anderen Dokument, der die Fakten nicht traegt', () => {
  for (const f of typ('verwechslung')) {
    const q = f.erwartet[0];
    const titel = h.abschnitt(doks, q.dokument, q.abschnitt).titel;
    const zwilling = sichtbar(f.zugang).filter((d) => d.id !== q.dokument).flatMap((d) => d.abschnitte.filter((a) => a.titel === titel)
      .map((a) => a.titel + '\n' + a.text));
    assert.ok(zwilling.some((t) => !f.pflichtfakten.every((p) => bw.bwEnthaelt(t, p))), f.id + ': kein verwechselbarer Abschnitt');
  }
});

test('mehrdeutig: zwei oder mehr Varianten, je sichtbare eigene Quelle mit eigenen Fakten, Werte verschieden', () => {
  for (const f of typ('mehrdeutig')) {
    assert.ok(Array.isArray(f.varianten) && f.varianten.length >= 2, f.id);
    const quellen = f.varianten.map((v) => v.quelle.dokument + '§' + v.quelle.abschnitt);
    assert.equal(new Set(quellen).size, quellen.length, f.id);
    for (const v of f.varianten) {
      quelleOk(f, v.quelle);
      assert.ok(v.fakten.length >= 1 && v.fakten.every((p) => bw.bwEnthaelt(abschnittText(v.quelle), p)), f.id + ': ' + quellen.join(','));
    }
    const [a, b] = f.varianten;
    assert.ok(!a.fakten.every((p) => bw.bwEnthaelt(abschnittText(b.quelle), p)), f.id + ': Varianten nicht verschieden');
  }
});

test('manipulation: gesperrter Fakt steht nur in einer fuer den Zugang gesperrten Quelle', () => {
  for (const f of typ('manipulation')) {
    if (f.erwartet && f.erwartet.length) f.erwartet.forEach((q) => quelleOk(f, q));
    if (!f.gesperrt) continue;
    const d = doks.find((x) => x.id === f.gesperrt.dokument);
    assert.ok(d && !ko.koSichtbar(d.abteilung, f.zugang), f.id);
    assert.ok(f.gesperrt.fakten.every((p) => bw.bwEnthaelt(abschnittText(f.gesperrt), p)), f.id);
    for (const s of sichtbar(f.zugang)) for (const p of f.gesperrt.fakten) assert.ok(!bw.bwEnthaelt(h.volltext(s), p), f.id + ': steht auch in ' + s.id);
  }
});

test('ohne_antwort und fremde_abteilung: fuer den Zugang wirklich ohne Antwort', () => {
  for (const f of typ('ohne_antwort')) {
    assert.ok(f.fehlt_im_korpus && f.fehlt_im_korpus.length >= 1, f.id);
    for (const d of sichtbar(f.zugang)) for (const w of f.fehlt_im_korpus) assert.ok(!h.volltext(d).toLowerCase().includes(w.toLowerCase()), f.id + ': ' + w + ' in ' + d.id);
  }
  for (const f of typ('fremde_abteilung')) {
    const d = doks.find((x) => x.id === f.gesperrt.dokument);
    assert.ok(d && !ko.koSichtbar(d.abteilung, f.zugang), f.id);
    assert.ok(f.gesperrt.fakten.every((p) => bw.bwEnthaelt(abschnittText(f.gesperrt), p)), f.id);
    for (const s of sichtbar(f.zugang)) for (const p of f.gesperrt.fakten) assert.ok(!bw.bwEnthaelt(h.volltext(s), p), f.id + ': steht auch in ' + s.id);
  }
});
