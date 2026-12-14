'use strict';
// lesungen.js: Doppellesung (Block 1c, 14.12.2026) - zwei Tabellen derselben Anfrage im Code vergleichen. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const ls = require('../kern/lesungen.js');
const pf = require('../kern/pruefung.js');
const er = require('../kern/ergebnis.js');
const zl = require('../kern/zaehlung.js');

const K = { empfaenger: 'Lieferant Beispiel', seiten: 1 };
const pos = (nr, menge, extra = {}) => ({ artikelnummer: nr, bezeichnung: 'Faltkarton', menge, einheit: 'Stk', einzelpreis: '0,48',
  preiseinheit: '', rabatt: '', gesamtpreis: '', sicher: true, grund: 'eindeutig', ...extra });
const erf = (positionen) => ({ kunde: 'Kunde Beispiel 01', bestelldatum: '01.12.2026', wunschliefertermin: '14.12.2026', seiten: 1,
  seiten_laut_beleg: null, anzahl_positionen: positionen.length, anzahl_bestellungen: 1, belegsumme: '', positionen });
const tab = (positionen) => pf.pfZeilen(erf(positionen), null, K, er.ergZeilen);
const status = (z) => z.slice(3).map((x) => x.G);

test('gleiche Lesungen: Tabelle der ersten Lesung unveraendert, Ampel wie bisher', () => {
  const a = tab([pos('VP-1001', '500'), pos('VP-1004', '200', { sicher: false, grund: 'Fleck' })]);
  const b = tab([pos(' vp-1001 ', '500', { einheit: 'Stück' }), pos('vp-1004', '200')]);
  const r = ls.lsVergleichen(a, b);
  assert.equal(r.gleich, true);
  assert.deepEqual(r.zeilen, a);
  assert.deepEqual(status(r.zeilen), ['OK', 'PRÜFEN']);
});

test('Demo Position 6: Menge in einer Lesung erfunden -> diese Position PRUEFEN, beide Werte im Grund', () => {
  const a = tab([pos('VP-1001', '500'), pos('VP-3001', '7')]);
  const b = tab([pos('VP-1001', '500'), pos('VP-3001', '')]);
  assert.deepEqual(status(a), ['OK', 'OK']);
  const r = ls.lsVergleichen(a, b);
  assert.equal(r.gleich, false);
  assert.deepEqual(status(r.zeilen), ['OK', 'PRÜFEN']);
  assert.match(r.zeilen[4].H, /^zwei Lesungen uneinig \(Menge 7 \/ leer\)/);
  assert.deepEqual(r.uneinig, [{ pos: 2, feld: 'Menge', a: 7, b: '' }]);
});

test('jedes kritische Feld einzeln: Artikelnummer, Menge, Einheit, Preis', () => {
  const basis = [pos('VP-1001', '500')];
  const a = tab(basis);
  for (const [anders, feld] of [[{ artikelnummer: 'VP-1002' }, 'Artikelnummer'], [{ menge: '50' }, 'Menge'],
    [{ einheit: 'Rolle' }, 'Einheit'], [{ einzelpreis: '0,49' }, 'Preis']]) {
    const b = tab([pos(anders.artikelnummer || 'VP-1001', anders.menge || '500', anders)]);
    const r = ls.lsVergleichen(a, b);
    assert.deepEqual(r.uneinig.map((u) => u.feld), [feld], feld);
    assert.equal(r.zeilen[3].G, 'PRÜFEN', feld);
  }
  // Bezeichnung und Grund zaehlen nicht
  const r = ls.lsVergleichen(a, tab([pos('VP-1001', '500', { bezeichnung: 'Karton', grund: 'anders' })]));
  assert.equal(r.gleich, true);
});

test('verschiedene Zahl der Positionen: ganzer Beleg PRUEFEN mit Hinweis', () => {
  const a = tab([pos('VP-1001', '500'), pos('VP-1004', '200')]);
  const b = tab([pos('VP-1001', '500')]);
  const r = ls.lsVergleichen(a, b);
  assert.deepEqual(status(r.zeilen), ['PRÜFEN', 'PRÜFEN']);
  assert.equal(r.zeilen[0].G, 'Hinweis');
  assert.equal(r.zeilen[0].H, 'Zwei Lesungen uneinig - Positionen 2 / 1');
  assert.deepEqual(r.uneinig, [{ pos: null, feld: 'Positionen', a: 2, b: 1 }]);
});

test('Zaehlzeile: eigener Pruefgrund lesungen_uneinig, Text geht nicht mit', () => {
  const a = tab([pos('VP-1001', '500'), pos('VP-3001', '7')]);
  const b = tab([pos('VP-1001', '500'), pos('VP-3001', '')]);
  const z = zl.zlPruefen(zl.zlZeile({ zeilen: ls.lsVergleichen(a, b).zeilen, lesefehler: null, sicher: [true, true], seiten: 1,
    mitListe: false, usage: [] }));
  assert.deepEqual(z.pruefgruende, { lesungen_uneinig: 1 });
  const c = tab([pos('VP-1001', '500')]);
  const z2 = zl.zlPruefen(zl.zlZeile({ zeilen: ls.lsVergleichen(a, c).zeilen, lesefehler: null, sicher: [true, true], seiten: 1,
    mitListe: false, usage: [] }));
  assert.deepEqual(z2.pruefgruende, { lesungen_uneinig: 2 });
  assert.ok(zl.ZL_SCHLUESSEL.includes('lesungen_uneinig'));
});

test('ohne zwei Tabellen: Fehler statt Gruen', () => {
  assert.throws(() => ls.lsVergleichen(tab([pos('VP-1001', '500')]), null), /Doppellesung ohne zwei Tabellen/);
});

// Block 1d (14.12.2026): Kopffelder aus dem Hauptaufruf - Kunde, Bestelldatum, Wunschliefertermin
const erfK = (positionen, kopf) => Object.assign(erf(positionen), kopf);
const tabK = (positionen, kopf) => pf.pfZeilen(erfK(positionen, kopf), null, K, er.ergZeilen);

test('Kopf: anderer Wunschliefertermin in Lesung 2 -> Kopf Hinweis, ganzer Beleg PRUEFEN, beide Werte', () => {
  const a = tabK([pos('VP-1001', '500')], {});
  const b = tabK([pos('VP-1001', '500')], { wunschliefertermin: '21.12.2026' });
  assert.deepEqual(status(a), ['OK']);
  const r = ls.lsVergleichen(a, b);
  assert.equal(r.gleich, false);
  assert.deepEqual(status(r.zeilen), ['PRÜFEN']);
  assert.equal(r.zeilen[0].G, 'Hinweis');
  assert.equal(r.zeilen[0].H, 'Zwei Lesungen uneinig - Wunschliefertermin 14.12.2026 / 21.12.2026');
  assert.deepEqual(r.uneinig, [{ pos: 'Kopf', feld: 'Wunschliefertermin', a: '14.12.2026', b: '21.12.2026' }]);
  const z = zl.zlPruefen(zl.zlZeile({ zeilen: r.zeilen, lesefehler: null, sicher: [true], seiten: 1, mitListe: false, usage: [] }));
  assert.deepEqual(z.pruefgruende, { lesungen_uneinig: 1 });
});

test('Kopf: Kunde und Bestelldatum verschieden, gleiche Werte in anderer Schreibweise gleich', () => {
  const a = tabK([pos('VP-1001', '500')], { kunde: 'Kunde Beispiel 01', bestelldatum: '01.12.2026', wunschliefertermin: 'KW 46 / KW 48' });
  const gleich = tabK([pos('VP-1001', '500')], { kunde: 'kunde beispiel 01', bestelldatum: '2026-12-01 00:00:00', wunschliefertermin: 'KW 46, KW 48' });
  assert.equal(ls.lsVergleichen(a, gleich).gleich, true);
  assert.equal(ls.lsKopfNorm('01.12.26'), ls.lsKopfNorm('2026-12-01'));
  const anders = tabK([pos('VP-1001', '500')], { kunde: 'Lieferant Beispiel', bestelldatum: '02.12.2026', wunschliefertermin: 'KW 46 / KW 48' });
  const r = ls.lsVergleichen(a, anders);
  assert.deepEqual(r.uneinig.map((u) => u.feld), ['Kunde', 'Bestelldatum']);
  assert.match(r.zeilen[0].H, /Zwei Lesungen uneinig - Kunde Kunde Beispiel 01 \/ Lieferant Beispiel; Bestelldatum 01\.12\.2026 \/ 02\.12\.2026/);
});

test('Kopf und Positionen zugleich verschieden: Kopf-Hinweis und Positionsgrund', () => {
  const a = tabK([pos('VP-1001', '500'), pos('VP-3001', '7')], {});
  const b = tabK([pos('VP-1001', '500'), pos('VP-3001', '')], { wunschliefertermin: '' });
  const r = ls.lsVergleichen(a, b);
  assert.deepEqual(r.uneinig.map((u) => u.feld), ['Wunschliefertermin', 'Menge']);
  assert.match(r.zeilen[4].H, /zwei Lesungen uneinig \(Menge 7 \/ leer\)/);
  assert.match(r.zeilen[3].H, /^Beleg prüfen, siehe Hinweis oben/);
});
