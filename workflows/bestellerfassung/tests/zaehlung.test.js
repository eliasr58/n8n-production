'use strict';
// zaehlung.js: eine Zaehlzeile je Lauf aus den Zeilen der Excel-Tabelle - nur Zahlen, Ja/Nein, feste Kategorien.
// Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const zl = require('../kern/zaehlung.js');
const pf = require('../kern/pruefung.js');
const er = require('../kern/ergebnis.js');
const aw = require('../kern/antwort.js');

const EMPF = 'Lieferant Beispiel GmbH';
const K = { empfaenger: EMPF, seiten: 1 };
const pos = (nr, extra = {}) => ({ artikelnummer: nr, bezeichnung: 'Faltkarton Geheimwort', menge: '10', einheit: 'Stk',
  einzelpreis: '0,45', preiseinheit: '', rabatt: '', gesamtpreis: '4,50', sicher: true, grund: 'eindeutig gelesen', ...extra });
const erf = (positionen, extra = {}) => ({ kunde: 'Kunde Beispiel Muster AG', bestelldatum: '01.12.2026', wunschliefertermin: '14.12.2026',
  seiten: 1, seiten_laut_beleg: null, anzahl_positionen: positionen.length, anzahl_bestellungen: 1, belegsumme: '', positionen,
  ...extra });
const zeilen = (e, liste = null, k = K) => pf.pfZeilen(e, liste, k, er.ergZeilen);
const sicher = (e) => e.positionen.map((p) => p.sicher === true);

test('alle OK: Zaehler, keine Gruende, Kosten aus Token', () => {
  const e = erf([pos('VP-1001'), pos('VP-1002')]);
  const z = zl.zlZeile({ zeilen: zeilen(e), sicher: sicher(e), seiten: 1, mitListe: false,
    usage: [{ prompt_tokens: 1000, completion_tokens: 500 }] });
  assert.deepEqual(z, { ergebnis: 'verarbeitet', seiten: 1, positionen: 2, positionen_ok: 2, positionen_pruefen: 0,
    pruefgruende: {}, hinweis_unvollstaendig: false, mit_artikelliste: false, token_ein: 1000, token_aus: 500, kosten_ct: 0.175 });
  zl.zlPruefen(z);
});

test('Gruende je Position: Liste, Einheit, Preis, Luecke, Modell unsicher', () => {
  const liste = [{ artikelnummer: 'VP-1001', einheit: 'Stk' }, { artikelnummer: 'VP-1002', einheit: 'Karton' }];
  const e = erf([pos('VP-1001'), pos('VP-1002'), pos('VP-9999'), pos('VP-1001', { sicher: false, grund: 'Ziffer verwischt' }),
    pos('VP-1001', { einzelpreis: '', gesamtpreis: '' })]);
  const z = zl.zlZeile({ zeilen: zeilen(e, liste), sicher: sicher(e), seiten: 1, mitListe: true, usage: [] });
  assert.equal(z.positionen, 5);
  assert.equal(z.positionen_ok, 1);
  assert.equal(z.positionen_pruefen, 4);
  assert.deepEqual(z.pruefgruende, { einheit_abweichend: 1, nicht_in_liste: 1, modell_unsicher: 1, luecke: 1 });
  assert.equal(z.token_ein, null);
  assert.equal(z.kosten_ct, null);
  zl.zlPruefen(z);
});

test('Freitext des Modells bei sicherer Position zaehlt nicht als unsicher', () => {
  const liste = [{ artikelnummer: 'VP-1001', einheit: 'Karton' }];
  const e = erf([pos('VP-1001')]);
  const z = zl.zlZeile({ zeilen: zeilen(e, liste), sicher: sicher(e), seiten: 1, mitListe: true });
  assert.deepEqual(z.pruefgruende, { einheit_abweichend: 1 });
});

test('Hinweis zum Beleg zaehlt fuer jede Position, Ja/Nein unvollstaendig', () => {
  const e = erf([pos('VP-1001'), pos('VP-1002')], { anzahl_positionen: 3, kunde: EMPF });
  const zz = zeilen(e);
  assert.equal(zz[0].G, 'Hinweis');
  const z = zl.zlZeile({ zeilen: zz, sicher: sicher(e), seiten: 1, mitListe: false });
  assert.equal(z.hinweis_unvollstaendig, true);
  assert.deepEqual(z.pruefgruende, { unvollstaendig: 2, kunde_unklar: 2 });
  assert.equal(z.positionen_pruefen, 2);
});

test('Hinweis ohne Positionen: Platzhalterzeile, Hinweistext nicht als Grund zerlegt', () => {
  const e = erf([], { anzahl_positionen: 2 });
  const zz = zeilen(e);
  assert.equal(zz.length, 4);
  const z = zl.zlZeile({ zeilen: zz, sicher: [], seiten: 1, mitListe: false });
  assert.deepEqual(z.pruefgruende, { unvollstaendig: 1 });
  assert.equal(z.positionen, 1);
});

test('unbrauchbare Artikelliste: Kategorie liste_unbrauchbar, kein Text', () => {
  const lst = { meldung: 'Artikelliste nicht verwendbar - keine Spalte für die Artikelnummer erkannt (gefundene Spalten in Zeile 1 sind Code, Text).',
    artikel: [], spalten: {} };
  const e = erf([pos('VP-1001')]);
  const z = zl.zlZeile({ zeilen: zeilen(e, lst), sicher: sicher(e), seiten: 1, mitListe: true });
  assert.deepEqual(z.pruefgruende, { liste_unbrauchbar: 1 });
  assert.equal(z.hinweis_unvollstaendig, false);
});

test('ungueltige Antwort: antwort_ungueltig je Position, Hinweis unvollstaendig', () => {
  const kontext = Object.assign({}, K, { antwort_ok: false });
  const zz = aw.antwZeilen({ ok: false, erfassung: erf([pos('VP-1001'), pos('VP-1002')]) }, null,
    (e, l) => pf.pfZeilen(e, l, kontext, er.ergZeilen));
  const z = zl.zlZeile({ zeilen: zz, sicher: null, seiten: 1, mitListe: false,
    usage: [{ prompt_tokens: 900, completion_tokens: 64 }, { prompt_tokens: 950, completion_tokens: 64 }] });
  assert.deepEqual(z.pruefgruende, { antwort_ungueltig: 2 });
  assert.equal(z.hinweis_unvollstaendig, true);
  assert.equal(z.token_ein, 1850);
  assert.equal(z.token_aus, 128);
});

test('nicht lesbar: Ergebnis, keine Positionen, keine Gruende', () => {
  const zz = pf.pfMeldungZeilen('Beleg nicht lesbar - das Bildformat JBIG2 wird nicht unterstuetzt.');
  const z = zl.zlZeile({ zeilen: zz, lesefehler: 'Beleg nicht lesbar - JBIG2', sicher: null, seiten: 2, mitListe: true });
  assert.deepEqual(z, { ergebnis: 'nicht lesbar', seiten: 2, positionen: 0, positionen_ok: 0, positionen_pruefen: 0,
    pruefgruende: {}, hinweis_unvollstaendig: false, mit_artikelliste: true, token_ein: null, token_aus: null, kosten_ct: null });
  zl.zlPruefen(z);
});

test('kein Text aus dem Beleg in der Zaehlzeile', () => {
  const liste = [{ artikelnummer: 'VP-1001', einheit: 'Karton' }];
  const e = erf([pos('VP-1001', { sicher: false, grund: 'Geheimwort unleserlich' }), pos('AB-4711-XY', { menge: '1,2,3' })],
    { kunde: 'Kunde Beispiel Muster AG', belegsumme: '99,99' });
  const z = zl.zlZeile({ zeilen: zeilen(e, liste), sicher: sicher(e), seiten: 1, mitListe: true });
  const text = JSON.stringify(z);
  for (const s of ['VP-1001', 'AB-4711', 'Geheimwort', 'Faltkarton', 'Muster', '0,45', '0.45', '99,99', 'Karton', 'Stk']) {
    assert.equal(text.includes(s), false, s);
  }
  // Positivkontrolle: dieselbe Suche findet die Werte in den Zeilen der Datei
  const datei = JSON.stringify(zeilen(e, liste));
  for (const s of ['VP-1001', 'AB-4711', 'Geheimwort', 'Faltkarton', 'Muster', '0.45', 'Karton']) assert.equal(datei.includes(s), true, s);
});

test('zlPruefen sperrt fremde Felder, Text als Grund, falsche Summen', () => {
  const gut = zl.zlZeile({ zeilen: zeilen(erf([pos('VP-1001')])), sicher: [true], seiten: 1, mitListe: false });
  assert.throws(() => zl.zlPruefen(Object.assign({}, gut, { belegnummer: '4711' })), /falschen Feldern/);
  assert.throws(() => zl.zlPruefen(Object.assign({}, gut, { pruefgruende: { 'Preis 0,48': 1 } })), /unbekanntem Pruefgrund/);
  assert.throws(() => zl.zlPruefen(Object.assign({}, gut, { positionen: 3 })), /Positionen passen nicht/);
  assert.throws(() => zl.zlPruefen(Object.assign({}, gut, { ergebnis: 'gut' })), /unbekanntem Ergebnis/);
  assert.throws(() => zl.zlPruefen(Object.assign({}, gut, { seiten: '1' })), /seiten keine Zahl/);
});

test('jedes Muster hat eine bekannte Kategorie', () => {
  for (const [, k] of zl.ZL_MUSTER) assert.ok(['hinweis', 'info'].includes(k) || zl.ZL_SCHLUESSEL.includes(k), k);
  for (const [, k] of zl.ZL_HINWEISE) assert.ok(zl.ZL_SCHLUESSEL.includes(k), k);
  assert.equal(zl.zlKategorie(aw.ANTW_GRUND_UNGUELTIG), 'antwort_ungueltig');
});
