'use strict';
// zitate.js: nur die feste Zitierform zaehlt; eine Antwort ohne Zitat oder mit nicht geliefertem Zitat wird nicht gezeigt.
const test = require('node:test');
const assert = require('node:assert/strict');
const zi = require('../kern/zitate.js');

const geliefert = [
  { dokument: 'SV-02', abschnitte: ['4'] },
  { dokument: 'SV-07', abschnitte: ['1', '2'] },
];

test('ziLies: feste Form, jede Quelle einmal, Reihenfolge des Auftretens', () => {
  const a = 'HLP 46 [SV-02 §4], siehe auch [SV-07 §1] und nochmal [SV-02 §4].';
  assert.deepEqual(zi.ziLies(a), [{ dokument: 'SV-02', abschnitt: '4' }, { dokument: 'SV-07', abschnitt: '1' }]);
});

test('ziLies: andere Schreibweisen sind kein Zitat', () => {
  for (const a of ['(SV-02 §4)', '[SV-02, §4]', '[SV-02 4]', '[sv-02 §4]', '[SV-2 §4]', 'SV-02 §4', '[SV-02 §4, §5]', '', null]) {
    assert.deepEqual(zi.ziLies(a), [], String(a));
  }
});

test('ziPruefe: alle Zitate geliefert -> freigegeben', () => {
  const r = zi.ziPruefe('Antwort [SV-02 §4] [SV-07 §2]', geliefert);
  assert.deepEqual([r.freigegeben, r.grund, r.fremd.length], [true, 'ok', 0]);
});

test('ziPruefe: Stueck ueber zwei Abschnitte (Variante A) deckt beide Zitate', () => {
  assert.equal(zi.ziPruefe('[SV-07 §1] [SV-07 §2]', geliefert).freigegeben, true);
  assert.equal(zi.ziPruefe('[SV-07 §3]', geliefert).grund, 'fremdes_zitat');
});

test('ziPruefe: Antwort ohne Zitat wird nicht freigegeben', () => {
  const r = zi.ziPruefe('HLP 46, 25 Liter.', geliefert);
  assert.deepEqual([r.freigegeben, r.grund], [false, 'ohne_zitat']);
});

test('ziPruefe: ein nicht geliefertes Zitat sperrt die ganze Antwort und wird genannt', () => {
  const r = zi.ziPruefe('HLP 46 [SV-02 §4], Preis 198.000 € [VT-03 §1]', geliefert);
  assert.deepEqual([r.freigegeben, r.grund], [false, 'fremdes_zitat']);
  assert.deepEqual(r.fremd, [{ dokument: 'VT-03', abschnitt: '1' }]);
});

test('ziGeliefert: kaputte Eintraege in der Liste fuehren nicht zu einer Freigabe', () => {
  const z = { dokument: 'SV-02', abschnitt: '4' };
  assert.equal(zi.ziGeliefert(z, [null, { dokument: 'SV-02' }, { dokument: 'SV-02', abschnitte: '4' }]), false);
  assert.equal(zi.ziGeliefert(z, undefined), false);
});
