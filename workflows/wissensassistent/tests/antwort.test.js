'use strict';
// antwort.js: Form der Antwort an die Seite; Quellen nur aus bestaetigten Zitaten, Fehler mit festem Text.
const test = require('node:test');
const assert = require('node:assert/strict');
const an = require('../kern/antwort.js');
const zi = require('../kern/zitate.js');

test('anAntwort: Quellen aus ziPruefe mit Titel des gelieferten Stuecks', () => {
  const geliefert = [{ dokument: 'SV-02', abschnitte: ['4'], titel: 'Hydraulik' }];
  const p = zi.ziPruefe('HLP 46 [SV-02 §4].', geliefert);
  assert.equal(p.freigegeben, true);
  assert.deepEqual(an.anAntwort('HLP 46 [SV-02 §4].', p.zitate, geliefert),
    { art: 'antwort', text: 'HLP 46 [SV-02 §4].', quellen: [{ dokument: 'SV-02', abschnitt: '4', titel: 'Hydraulik' }] });
});

test('Absage, Hinweis, Fehler: ohne Quellen; Fehler immer derselbe feste Text', () => {
  assert.deepEqual(an.anAbsage('A'), { art: 'absage', text: 'A', quellen: [] });
  assert.deepEqual(an.anHinweis('H'), { art: 'hinweis', text: 'H', quellen: [] });
  assert.deepEqual(an.anFehler(), { art: 'fehler', text: an.AN_FEHLER, quellen: [] });
});
