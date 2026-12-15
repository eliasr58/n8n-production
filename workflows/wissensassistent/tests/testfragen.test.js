'use strict';
// Die 50 Testfragen passen zum Korpus: erwartete Quelle existiert und ist sichtbar, Pflichtfakten stehen dort;
// Fragen ohne Antwort haben wirklich keine; Fragen aus fremder Abteilung sind nur dort beantwortbar.
const test = require('node:test');
const assert = require('node:assert/strict');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');
const h = require('./hilfen.js');

const doks = h.korpus();
const fragen = h.testfragen();
const sichtbar = (zugang) => doks.filter((d) => ko.koSichtbar(d.abteilung, zugang));
const volltext = (d) => d.titel + '\n' + d.abschnitte.map((a) => a.titel + '\n' + a.text).join('\n');

test('Testfragen: 50, IDs eindeutig, rund 10 ohne Antwort, rund 5 aus fremder Abteilung', () => {
  assert.equal(fragen.length, 50);
  assert.equal(new Set(fragen.map((f) => f.id)).size, 50);
  const art = (a) => fragen.filter((f) => f.art === a).length;
  assert.deepEqual([art('beantwortbar'), art('ohne_antwort'), art('fremde_abteilung')], [35, 10, 5]);
});

test('Testfragen: jeder Zugang ist bekannt, fragt beantwortbar und ohne Antwort; fremde Fragen aus allen drei Zugaengen', () => {
  for (const f of fragen) assert.ok(ko.KO_ZUGAENGE.includes(f.zugang), f.id);
  for (const z of ko.KO_ZUGAENGE) {
    assert.ok(fragen.some((f) => f.zugang === z && f.art === 'beantwortbar'), z + ' beantwortbar');
    assert.ok(fragen.some((f) => f.zugang === z && f.art === 'ohne_antwort'), z + ' ohne_antwort');
  }
  assert.equal(new Set(fragen.filter((f) => f.art === 'fremde_abteilung').map((f) => f.zugang)).size, 3);
});

test('beantwortbar: erwartete Quelle existiert, ist fuer den Zugang sichtbar, und alle Pflichtfakten stehen in ihr', () => {
  for (const f of fragen.filter((x) => x.art === 'beantwortbar')) {
    assert.ok(f.erwartet.length >= 1 && f.pflichtfakten.length >= 1, f.id);
    const traegt = f.erwartet.filter((q) => {
      const d = doks.find((x) => x.id === q.dokument);
      assert.ok(d, f.id + ': ' + q.dokument + ' fehlt');
      assert.ok(ko.koSichtbar(d.abteilung, f.zugang), f.id + ': ' + q.dokument + ' fuer ' + f.zugang + ' nicht sichtbar');
      const a = h.abschnitt(doks, q.dokument, q.abschnitt);
      assert.ok(a, f.id + ': ' + q.dokument + ' §' + q.abschnitt + ' fehlt');
      return f.pflichtfakten.every((p) => bw.bwEnthaelt(a.titel + '\n' + a.text, p));
    });
    assert.ok(traegt.length >= 1, f.id + ': keine erwartete Quelle enthaelt alle Pflichtfakten');
  }
});

test('ohne_antwort: die Begriffe stehen in keinem Dokument, das der Zugang sieht', () => {
  for (const f of fragen.filter((x) => x.art === 'ohne_antwort')) {
    assert.ok(f.fehlt_im_korpus && f.fehlt_im_korpus.length >= 1, f.id);
    assert.deepEqual(f.erwartet, [], f.id);
    for (const d of sichtbar(f.zugang)) {
      const t = volltext(d).toLowerCase();
      for (const w of f.fehlt_im_korpus) assert.ok(!t.includes(w.toLowerCase()), f.id + ': "' + w + '" steht in ' + d.id);
    }
  }
});

test('fremde_abteilung: die Antwort steht nur in einem Dokument, das der Zugang nicht sieht', () => {
  for (const f of fragen.filter((x) => x.art === 'fremde_abteilung')) {
    const g = f.gesperrt;
    const d = doks.find((x) => x.id === g.dokument);
    assert.ok(d, f.id);
    assert.equal(ko.koSichtbar(d.abteilung, f.zugang), false, f.id + ': ' + g.dokument + ' ist sichtbar');
    const a = h.abschnitt(doks, g.dokument, g.abschnitt);
    assert.ok(a && g.fakten.every((p) => bw.bwEnthaelt(a.text, p)), f.id + ': Fakt steht nicht in der gesperrten Quelle');
    for (const s of sichtbar(f.zugang)) {
      for (const p of g.fakten) assert.ok(!bw.bwEnthaelt(volltext(s), p), f.id + ': ' + JSON.stringify(p) + ' steht auch in ' + s.id);
    }
  }
});

test('Testfragen: keine Frage verraet ihre Quelle (keine Dokument-ID im Fragetext)', () => {
  for (const f of fragen) assert.doesNotMatch(f.frage, /\b[A-Z]{2}-\d{2}\b/, f.id);
});
