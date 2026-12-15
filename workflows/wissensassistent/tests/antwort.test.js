'use strict';
// antwort.js: Form der Antwort an die Seite; Quellen nur aus bestaetigten Zitaten, Fehler mit festem Text.
const test = require('node:test');
const assert = require('node:assert/strict');
const an = require('../kern/antwort.js');
const zi = require('../kern/zitate.js');

test('anAntwort: Quellen aus ziPruefe mit Titel des gelieferten Stuecks', () => {
  const geliefert = [{ dokument: 'SV-02', abschnitte: ['4'], titel: 'Hydraulik', text: 'Hydraulikoel HLP 46.' }];
  const p = zi.ziPruefe('HLP 46 [SV-02 §4].', geliefert);
  assert.equal(p.freigegeben, true);
  assert.deepEqual(an.anAntwort('HLP 46 [SV-02 §4].', p.zitate, geliefert),
    { art: 'antwort', text: 'HLP 46 [SV-02 §4].', quellen: [{ dokument: 'SV-02', abschnitt: '4', titel: 'Hydraulik', stelle: 'Hydraulikoel HLP 46.' }] });
});

// Seit 15.12.2026 (Sitzung C): je Quelle der Text der zitierten Stelle, nur aus den gelieferten Stuecken.
test('anAntwort: Stelle je Quelle aus den gelieferten Stuecken genau dieses Abschnitts; zwei Stuecke mit Leerzeile', () => {
  const geliefert = [{ dokument: 'SV-02', abschnitte: ['4'], titel: 'W', text: 'Teil 1' }, { dokument: 'SV-02', abschnitte: ['5'], titel: 'W', text: 'Anderer' },
    { dokument: 'SV-03', abschnitte: ['4'], titel: 'F', text: 'Fremdes Dokument' }, { dokument: 'SV-02', abschnitte: ['4'], titel: 'W', text: 'Teil 2' }];
  const q = an.anAntwort('x [SV-02 §4] [SV-03 §4].', [{ dokument: 'SV-02', abschnitt: '4' }, { dokument: 'SV-03', abschnitt: '4' }], geliefert).quellen;
  assert.deepEqual(q.map((x) => x.stelle), ['Teil 1\n\nTeil 2', 'Fremdes Dokument']);
  assert.equal(an.anAntwort('x', [{ dokument: 'SV-09', abschnitt: '1' }], geliefert).quellen[0].stelle, '', 'nicht geliefert -> leer');
});

test('Absage, Hinweis, Fehler: ohne Quellen; Fehler immer derselbe feste Text', () => {
  assert.deepEqual(an.anAbsage('A'), { art: 'absage', text: 'A', quellen: [] });
  assert.deepEqual(an.anHinweis('H'), { art: 'hinweis', text: 'H', quellen: [] });
  assert.deepEqual(an.anFehler(), { art: 'fehler', text: an.AN_FEHLER, quellen: [] });
});
