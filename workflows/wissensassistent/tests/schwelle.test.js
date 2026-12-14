'use strict';
// schwelle.js: die Schwelle entscheidet der Code. Unlesbares zaehlt nie als ausreichend; die Absage ist ein fester Text.
const test = require('node:test');
const assert = require('node:assert/strict');
const sw = require('../kern/schwelle.js');

const t = (aehnlichkeit, dokument) => ({ dokument: dokument || 'SV-02', abschnitte: ['4'], abteilung: 'Service', aehnlichkeit });

test('swAehnlichkeit: Kosinus-Abstand von pgvector in Aehnlichkeit, Unlesbares -> null', () => {
  assert.equal(sw.swAehnlichkeit(0), 1);
  assert.equal(sw.swAehnlichkeit(0.25), 0.75);
  assert.equal(sw.swAehnlichkeit('0.4'), 0.6);
  assert.equal(sw.swAehnlichkeit(2), -1);
  for (const v of [-0.1, 2.1, NaN, Infinity, null, undefined, 'abc', {}]) assert.equal(sw.swAehnlichkeit(v), null, String(v));
});

test('swPruefe: Grenze inklusive, Reihenfolge bleibt, darunter wird verworfen', () => {
  const r = sw.swPruefe([t(0.8, 'A'), t(0.3, 'B'), t(sw.SW_SCHWELLE, 'C'), t(0.49, 'D')]);
  assert.equal(r.ausreichend, true);
  assert.deepEqual(r.geliefert.map((x) => x.dokument), ['A', 'C']);
  assert.equal(r.verworfen, 2);
});

test('swPruefe: nichts ueber der Schwelle -> nicht ausreichend, nichts geliefert', () => {
  const r = sw.swPruefe([t(0.2), t(0.1)]);
  assert.deepEqual([r.ausreichend, r.geliefert.length, r.verworfen], [false, 0, 2]);
  assert.equal(sw.swPruefe([]).ausreichend, false);
  assert.equal(sw.swPruefe(null).ausreichend, false);
});

test('swPruefe: Treffer ohne lesbare Aehnlichkeit zaehlen nie als ausreichend', () => {
  const r = sw.swPruefe([{ dokument: 'X' }, t(null), t('0.9'), t(NaN), t(Infinity)]);
  assert.deepEqual([r.ausreichend, r.geliefert.length, r.verworfen], [false, 0, 5]);
});

test('swPruefe: Mindestzahl an Treffern und Kalibrierung ueber opt (nur Messreihe)', () => {
  assert.equal(sw.swPruefe([t(0.9)], { minTreffer: 2 }).ausreichend, false);
  assert.equal(sw.swPruefe([t(0.9), t(0.6)], { minTreffer: 2 }).ausreichend, true);
  assert.equal(sw.swPruefe([t(0.6)], { schwelle: 0.7 }).ausreichend, false);
  for (const s of [NaN, 1.5, -2, '0.5']) assert.throws(() => sw.swPruefe([t(0.9)], { schwelle: s }), /Schwelle/);
});

test('swEndantwort: Marke oder leere Antwort ergibt den festen Text, sonst die Antwort', () => {
  assert.deepEqual(sw.swEndantwort('KEINE_ANTWORT'), { keineAntwort: true, text: sw.SW_KEINE_ANTWORT });
  assert.deepEqual(sw.swEndantwort('Leider KEINE_ANTWORT, aber vielleicht ...'), { keineAntwort: true, text: sw.SW_KEINE_ANTWORT });
  for (const v of ['', '   ', null, undefined, 42]) assert.equal(sw.swEndantwort(v).keineAntwort, true, String(v));
  assert.deepEqual(sw.swEndantwort('  HLP 46, 25 Liter [SV-02 §4]  '), { keineAntwort: false, text: 'HLP 46, 25 Liter [SV-02 §4]' });
});

test('Schwelle und fester Text stehen im Code: Wert zwischen 0 und 1, Text ohne Platzhalter', () => {
  assert.ok(sw.SW_SCHWELLE > 0 && sw.SW_SCHWELLE < 1);
  assert.doesNotMatch(sw.SW_KEINE_ANTWORT, /[{}$<>]/);
  assert.equal(sw.SW_MARKE, 'KEINE_ANTWORT');
});
