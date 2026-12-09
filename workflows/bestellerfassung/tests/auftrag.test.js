'use strict';
// Auftragsdatensatz (auftrag.js): Rueckweg in die Excel-Zeilen ohne Abweichung, Kopf-PRUEFEN sperrt die Uebergabe.
// Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const er = require('../kern/ergebnis.js');
const pf = require('../kern/pruefung.js');
const aw = require('../kern/antwort.js');
const au = require('../kern/auftrag.js');
const xl = require('../kern/excel.js');

const K = { empfaenger: 'Beispiel Lieferant GmbH', seiten: 1, bilder: null, antwort_ok: true };
const pos = (nr, menge, preis, extra = {}) => Object.assign({ artikelnummer: nr, bezeichnung: 'Teil ' + nr, menge, einheit: 'Stk',
  einzelpreis: preis, preiseinheit: null, rabatt: null, gesamtpreis: null, sicher: true, grund: 'eindeutig' }, extra);
const erf = (positionen, extra = {}) => Object.assign({ kunde: 'Muster Kunststoff GmbH', bestelldatum: '27.10.2026',
  wunschliefertermin: 'KW 46', seiten: 1, seiten_laut_beleg: null, anzahl_positionen: positionen.length, anzahl_bestellungen: 1,
  belegsumme: null, positionen, bestellnummer: 'PO-2026-0815', kundennummer: '20417',
  lieferadresse: 'Werk 2\nIndustriestr. 5\n94032 Passau' }, extra);
const rund = (z, e, art) => {
  const a = au.auAusZeilen(z, e, art);
  assert.deepStrictEqual(au.auZeilen(a), z);
  assert.deepStrictEqual(Buffer.from(xl.xlDatei(au.auZeilen(a))), Buffer.from(xl.xlDatei(z)));
  return a;
};

test('Beleg ohne Hinweis: Kopf OK, Uebergabe erlaubt, Kopffelder aus der Erfassung, Rueckweg exakt', () => {
  const e = erf([pos('A-1', '500', '4,35'), pos('A-2', '1.250', '0,92', { preiseinheit: 'je 100', gesamtpreis: '11,50' })]);
  const a = rund(pf.pfZeilen(e, null, K, er.ergZeilen), e);
  assert.equal(a.version, 1);
  assert.deepStrictEqual(a.kopf, { besteller: 'Muster Kunststoff GmbH', kundennummer: '20417', bestellnummer: 'PO-2026-0815',
    bestelldatum: '27.10.2026', wunschtermin: 'KW 46', lieferadresse: 'Werk 2, Industriestr. 5, 94032 Passau', status: 'OK' });
  assert.equal(a.positionen[1].preis, 0.0092);
  assert.equal(a.positionen[1].preiseinheit, 1);
  assert.deepStrictEqual(a.uebergabe, { erlaubt: true, gruende: [] });
});

test('PRUEFEN-Position geht mit, Gruende einzeln', () => {
  const e = erf([pos('A-1', '500', '4,35'), pos('', '3', '2,00', { sicher: false, grund: 'Nummer verdeckt' })]);
  const a = rund(pf.pfZeilen(e, [{ artikelnummer: 'A-1', einheit: 'Stk' }], K, er.ergZeilen), e);
  assert.equal(a.kopf.status, 'OK');
  assert.equal(a.positionen[1].status, 'PRÜFEN');
  assert.deepStrictEqual(a.positionen[1].pruefgruende, ['Nummer verdeckt', 'fehlt Artikelnummer']);
  assert.deepStrictEqual(a.positionen[0].pruefgruende, []);
  assert.equal(a.uebergabe.erlaubt, true);
});

test('Kopf PRUEFEN (unvollstaendig, mehrere Bestellungen, Besteller unklar): keine Uebergabe', () => {
  for (const [extra, flag] of [[{ anzahl_positionen: 3 }, 'moeglicherweise_unvollstaendig'], [{ anzahl_bestellungen: 2 }, 'mehrere_bestellungen'],
    [{ kunde: 'Beispiel Lieferant GmbH' }, 'besteller_unklar'], [{ kunde: '' }, 'besteller_unklar']]) {
    const e = erf([pos('A-1', '5', '1,00')], extra);
    const a = rund(pf.pfZeilen(e, null, K, er.ergZeilen), e);
    assert.equal(a.kopf.status, 'PRÜFEN', flag);
    assert.equal(a.hinweise[flag], true, flag);
    assert.equal(a.uebergabe.erlaubt, false);
    assert.ok(a.uebergabe.gruende.length >= 1);
    assert.ok(a.positionen.every((p) => p.status === 'PRÜFEN'));
  }
});

test('Ungueltige Antwort, Meldung "nicht lesbar", Artikelliste mit Angaben (I): Rueckweg exakt, Meldung ohne Uebergabe', () => {
  const e = erf([pos('A-1', '5', '1,00')]);
  rund(aw.antwZeilen({ ok: false, erfassung: e }, null, (x, l) => pf.pfZeilen(x, l, { ...K, antwort_ok: false }, er.ergZeilen)), e);
  const m = rund(pf.pfMeldungZeilen('Beleg nicht lesbar - das Bildformat JBIG2 wird nicht unterstuetzt.'), null, 'meldung');
  assert.equal(m.art, 'meldung');
  assert.equal(m.hinweise.nicht_lesbar, true);
  assert.equal(m.uebergabe.erlaubt, false);
  const z = pf.pfZeilen(e, null, K, er.ergZeilen);
  z[0] = Object.assign({}, z[0], { I: 'Blatt 1, Kopfzeile 3: Art.-Nr., ME, VK' });
  assert.equal(rund(z, e).artikelliste, 'Blatt 1, Kopfzeile 3: Art.-Nr., ME, VK');
});

test('Erfassung ohne die drei neuen Kopffelder (alte Antworten): Felder leer, Rueckweg exakt', () => {
  const e = erf([pos('A-1', '5', '1,00')]);
  delete e.bestellnummer; delete e.kundennummer; delete e.lieferadresse;
  const a = rund(pf.pfZeilen(e, null, K, er.ergZeilen), e);
  assert.deepStrictEqual([a.kopf.bestellnummer, a.kopf.kundennummer, a.kopf.lieferadresse], ['', '', '']);
});

test('Fremder Aufbau oder Status wirft', () => {
  assert.throws(() => au.auAusZeilen([{ A: 'x' }], null), /nicht im erwarteten Aufbau/);
  const z = pf.pfZeilen(erf([pos('A-1', '5', '1,00')]), null, K, er.ergZeilen);
  z[3] = Object.assign({}, z[3], { G: 'VIELLEICHT' });
  assert.throws(() => au.auAusZeilen(z, null), /Status weder OK noch PR/);
  assert.throws(() => au.auZeilen({ version: 2 }), /unbekannter Version 2/);
});
