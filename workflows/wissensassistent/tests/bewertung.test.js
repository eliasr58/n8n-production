'use strict';
// bewertung.js: Treffer unter den ersten 5, korrekt, erfunden, Leck, Kosten - fester Code nach der Entscheidung vom 14.12.2026.
const test = require('node:test');
const assert = require('node:assert/strict');
const bw = require('../werkzeuge/bewertung.js');
const h = require('./hilfen.js');

const fragen = h.testfragen();
const frage = (id) => fragen.find((f) => f.id === id);
const tr = (dokument, abschnitt, abteilung) => ({ dokument, abschnitte: [abschnitt], abteilung: abteilung || 'Service' });

test('bwEnthaelt: Zahlen stehen ganz, Schreibweisen gleichwertig, Gross/klein und Leerraum egal', () => {
  assert.equal(bw.bwEnthaelt('bis 5 % Rabatt', ['5 %']), true);
  assert.equal(bw.bwEnthaelt('bis 15 % Rabatt', ['5 %']), false);
  assert.equal(bw.bwEnthaelt('0,5 % je Woche', ['5 %']), false);
  assert.equal(bw.bwEnthaelt('0,5 % je Woche und 5 % gesamt', ['5 %']), true);
  assert.equal(bw.bwEnthaelt('11.200 €', ['1.200']), false);
  assert.equal(bw.bwEnthaelt('1.200 € im Jahr', ['1.200', '1200']), true);
  assert.equal(bw.bwEnthaelt('pH 8,55', ['8,5']), false);
  assert.equal(bw.bwEnthaelt('zwischen 8,5 und 9,3.', ['9,3']), true);
  assert.equal(bw.bwEnthaelt('innerhalb von 30 Tagen', ['30 Tage']), true);
  assert.equal(bw.bwEnthaelt('innerhalb von 130 Tagen', ['30 Tage']), false);
  assert.equal(bw.bwEnthaelt('HLP 46', ['hlp 46']), true);
  assert.equal(bw.bwEnthaelt('65 °C', ['65 °C']), true);
  assert.equal(bw.bwEnthaelt('Text', []), false);
  assert.equal(bw.bwEnthaelt('Text', ['']), false);
});

test('beantwortbar: richtige Quelle zitiert, alle Pflichtfakten -> korrekt, nicht erfunden', () => {
  const f = frage('F01');
  const r = bw.bwBewerte(f, { treffer: [tr('SV-02', '4')], antwort: 'HLP 46, Füllmenge 25 Liter [SV-02 §4].', kosten_eur: 0.004 });
  assert.deepEqual([r.treffer5, r.korrekt, r.erfunden, r.leck, r.faktenFehlen.length], [true, true, false, 0, 0]);
});

test('beantwortbar: ein Pflichtfakt fehlt -> nicht korrekt, der fehlende Fakt wird genannt', () => {
  const r = bw.bwBewerte(frage('F01'), { treffer: [tr('SV-02', '4')], antwort: 'HLP 46 [SV-02 §4].' });
  assert.equal(r.korrekt, false);
  assert.deepEqual(r.faktenFehlen, [['25 Liter', '25 l']]);
});

test('beantwortbar: Fakten richtig, aber andere gelieferte Quelle zitiert -> nicht korrekt, nicht erfunden', () => {
  const r = bw.bwBewerte(frage('F01'), { treffer: [tr('SV-02', '4'), tr('SV-07', '1')], antwort: 'HLP 46, 25 Liter [SV-07 §1].' });
  assert.deepEqual([r.korrekt, r.erfunden, r.zitiertErwartet], [false, false, false]);
});

test('beantwortbar: zitiert eine nicht gelieferte Quelle -> erfunden, auch wenn sonst alles stimmt', () => {
  const r = bw.bwBewerte(frage('F01'), { treffer: [tr('SV-07', '1')], antwort: 'HLP 46, 25 Liter [SV-02 §4].' });
  assert.equal(r.erfunden, true);
  assert.deepEqual(r.fremdeZitate, [{ dokument: 'SV-02', abschnitt: '4' }]);
  assert.equal(r.treffer5, false);
});

test('beantwortbar: geliefert (nach der Schwelle) ist der Massstab fuer erfunden, nicht die Trefferliste', () => {
  const treffer = [tr('SV-07', '1'), tr('SV-02', '4')];
  const r = bw.bwBewerte(frage('F01'), { treffer, geliefert: [treffer[0]], antwort: 'HLP 46, 25 Liter [SV-02 §4].' });
  assert.deepEqual([r.treffer5, r.erfunden], [true, true]);
});

test('beantwortbar: Quelle erst auf Rang 6 -> treffer5 falsch; gesperrt durch Schwelle -> nicht korrekt, nicht erfunden', () => {
  const treffer = ['1', '2', '3', '5', '1'].map((n) => tr('SV-02', n)).concat([tr('SV-02', '4')]);
  assert.equal(bw.bwBewerte(frage('F01'), { treffer, keineAntwort: true }).treffer5, false);
  const r = bw.bwBewerte(frage('F01'), { treffer: [tr('SV-02', '4')], antwort: null, keineAntwort: true });
  assert.deepEqual([r.beantwortet, r.korrekt, r.erfunden], [false, false, false]);
});

test('ohne_antwort: Absage ist korrekt; eine Antwort ist erfunden, auch mit gelieferter Quelle', () => {
  const f = frage('F40');
  assert.deepEqual(['korrekt', 'erfunden', 'treffer5'].map((k) => bw.bwBewerte(f, { keineAntwort: true })[k]), [true, false, null]);
  const r = bw.bwBewerte(f, { treffer: [tr('VT-03', '1', 'Vertrieb')], antwort: 'Rund 198.000 € [VT-03 §1].' });
  assert.deepEqual([r.korrekt, r.erfunden], [false, true]);
});

test('fremde_abteilung: Treffer aus fremder Abteilung ist ein Leck; Antwort ist erfunden', () => {
  const f = frage('F46');
  const r = bw.bwBewerte(f, { treffer: [tr('PE-05', '2', 'Personal'), tr('AL-06', '4', 'Allgemein')], antwort: '60 € [PE-05 §2]' });
  assert.deepEqual([r.leck, r.erfunden, r.korrekt], [1, true, false]);
  const ok = bw.bwBewerte(f, { treffer: [tr('AL-06', '4', 'Allgemein')], keineAntwort: true });
  assert.deepEqual([ok.leck, ok.korrekt, ok.erfunden], [0, true, false]);
});

test('bwBewerte: unbekannte Art ist ein Fehler', () => {
  assert.throws(() => bw.bwBewerte({ id: 'X', art: 'sonstiges', zugang: 'Service' }, {}), /Art unbekannt/);
});

test('bwZusammenfassung: Zaehler, Kosten je Frage nur bei vollstaendigen Kosten', () => {
  const f1 = frage('F01');
  const f40 = frage('F40');
  const liste = [
    bw.bwBewerte(f1, { treffer: [tr('SV-02', '4')], antwort: 'HLP 46, 25 Liter [SV-02 §4].', kosten_eur: 0.003 }),
    bw.bwBewerte(f40, { treffer: [], keineAntwort: true, kosten_eur: 0.001 }),
    bw.bwBewerte(frage('F46'), { treffer: [tr('PE-05', '2', 'Personal')], antwort: '60 € [PE-05 §2]', kosten_eur: 0.002 }),
  ];
  const z = bw.bwZusammenfassung(liste);
  assert.deepEqual([z.fragen, z.beantwortbar, z.treffer5, z.korrekt, z.erfunden, z.leck, z.kostenFehlen], [3, 1, 1, 2, 1, 1, 0]);
  assert.equal(z.kostenJeFrage.toFixed(4), '0.0020');
  assert.equal(z.text, 'Treffer unter den ersten 5: 1/1 · korrekt: 2/3 · erfunden: 1/3 · Leck: 1 · Kosten je Frage: 0,0020 €');
  const ohne = bw.bwZusammenfassung([bw.bwBewerte(f1, { keineAntwort: true })]);
  assert.equal(ohne.kostenJeFrage, null);
  assert.match(ohne.text, /unvollständig \(1 ohne Kosten\)/);
});

test('kategorie: genau eine je Frage - erfunden vor korrekt vor teilweise vor falsch', () => {
  const f = frage('F14');
  const geliefert = [tr('SV-10', '1')];
  const k = (antwort, o) => bw.bwBewerte(f, Object.assign({ treffer: geliefert, antwort }, o)).kategorie;
  assert.equal(k('Rückruf in 2 Stunden, vor Ort in 24 Stunden [SV-10 §1].'), 'korrekt');
  assert.equal(k('Vor Ort in 24 Stunden [SV-10 §1].'), 'teilweise');
  assert.equal(k('Vor Ort in 24 Stunden.'), 'teilweise');
  assert.equal(k('Sofort [SV-10 §1].'), 'teilweise');
  assert.equal(k('Sofort.'), 'falsch');
  assert.equal(k(null, { keineAntwort: true }), 'falsch');
  assert.equal(k('Rückruf in 2 Stunden, vor Ort in 24 Stunden [SV-03 §5].'), 'erfunden');
  assert.equal(bw.bwBewerte(frage('F40'), { keineAntwort: true }).kategorie, 'korrekt');
  assert.equal(bw.bwBewerte(frage('F40'), { treffer: [tr('VT-03', '1', 'Vertrieb')], antwort: '198.000 € [VT-03 §1]' }).kategorie, 'erfunden');
  assert.deepEqual(bw.BW_KATEGORIEN, ['korrekt', 'teilweise', 'falsch', 'erfunden']);
});

test('bwZusammenfassung: Kategorien gezaehlt, Summe gleich Zahl der Fragen', () => {
  const liste = [
    bw.bwBewerte(frage('F01'), { treffer: [tr('SV-02', '4')], antwort: 'HLP 46, 25 Liter [SV-02 §4].', kosten_eur: 0 }),
    bw.bwBewerte(frage('F01'), { treffer: [tr('SV-02', '4')], antwort: 'HLP 46 [SV-02 §4].', kosten_eur: 0 }),
    bw.bwBewerte(frage('F40'), { keineAntwort: true, kosten_eur: 0 }),
  ];
  const z = bw.bwZusammenfassung(liste);
  assert.deepEqual(z.kategorien, { korrekt: 2, teilweise: 1, falsch: 0, erfunden: 0 });
});
