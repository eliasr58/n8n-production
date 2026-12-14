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
const erf = (positionen, extra = {}) => Object.assign({ kunde: 'Kunde Beispiel 10 GmbH', bestelldatum: '27.10.2026',
  wunschliefertermin: 'KW 46', seiten: 1, seiten_laut_beleg: null, anzahl_positionen: positionen.length, anzahl_bestellungen: 1,
  belegsumme: null, positionen, bestellnummer: 'PO-2026-0815', kundennummer: '20417',
  lieferadresse: 'Werk 2\nIndustriestr. 5\n00103 Beispielhafen' }, extra);
const ohneK = (zeilen) => zeilen.map((x, i) => { if (i) return x; const c = Object.assign({}, x); delete c.K; return c; });
const rund = (z, e, art, zusatz) => {
  const a = au.auAusZeilen(z, e, art, zusatz);
  assert.deepStrictEqual(ohneK(au.auZeilen(a)), z);
  assert.deepStrictEqual(Buffer.from(xl.xlDatei(ohneK(au.auZeilen(a)))), Buffer.from(xl.xlDatei(z)));
  return a;
};
const KF = { bestellnummer: { wert: 'PO-2026-0815', herkunft: 'gelesen', hinweis: '' },
  kundennummer: { wert: '20417', herkunft: 'gelesen', hinweis: 'laut Beleg, nicht bestätigt' },
  lieferadresse: { wert: 'Werk 2, Industriestr. 5, 00103 Beispielhafen', herkunft: 'gelesen', hinweis: '' },
  anschrift: { wert: '', herkunft: 'leer', hinweis: 'steht nicht im Beleg' }, ust_idnr: { wert: '', herkunft: 'leer', hinweis: 'steht nicht im Beleg' },
  email: { wert: '', herkunft: 'leer', hinweis: 'nicht sicher gelesen (zwei Lesungen verschieden)' } };

test('Beleg ohne Hinweis: Kopf OK, Uebergabe erlaubt, Kopffelder aus dem Kopfaufruf mit Herkunft, Rueckweg exakt', () => {
  const e = erf([pos('A-1', '500', '4,35'), pos('A-2', '1.250', '0,92', { preiseinheit: 'je 100', gesamtpreis: '11,50' })]);
  const a = rund(pf.pfZeilen(e, null, K, er.ergZeilen), e, undefined, { kopf: KF });
  assert.equal(a.version, 2);
  assert.equal(a.kopf.bestellnummer, 'PO-2026-0815');
  assert.equal(a.kopf.lieferadresse, 'Werk 2, Industriestr. 5, 00103 Beispielhafen');
  assert.deepStrictEqual(a.kopf.herkunft, { bestellnummer: 'gelesen', kundennummer: 'gelesen', lieferadresse: 'gelesen', anschrift: 'leer', ust_idnr: 'leer', email: 'leer' });
  assert.equal(a.kopf.status, 'OK');
  const K2 = au.auZeilen(a)[0].K;
  assert.deepStrictEqual(K2[1], ['Kundennummer', '20417 (laut Beleg, nicht bestätigt)', 'wert']);
  assert.deepStrictEqual(K2[5], ['E-Mail Besteller', '– nicht sicher gelesen (zwei Lesungen verschieden)', 'hinweis']);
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

test('Ohne Kopfaufruf (gespeicherte Antworten): Felder leer mit Hinweis "nicht gelesen", Rueckweg exakt', () => {
  const e = erf([pos('A-1', '5', '1,00')]);
  delete e.bestellnummer; delete e.kundennummer; delete e.lieferadresse;
  const a = rund(pf.pfZeilen(e, null, K, er.ergZeilen), e);
  assert.deepStrictEqual([a.kopf.bestellnummer, a.kopf.kundennummer, a.kopf.lieferadresse], ['', '', '']);
  assert.equal(a.kopf.hinweise.bestellnummer, 'nicht gelesen');
});

test('Kundenliste: Treffer setzt Kundennummer aus Stammdaten; kein Treffer -> Hinweis, Kopf PRUEFEN, keine Uebergabe', () => {
  const e = erf([pos('A-1', '5', '1,00')]);
  const z = pf.pfZeilen(e, null, K, er.ergZeilen);
  const a = rund(z, e, undefined, { kopf: KF, zuordnung: { kunde: { kundennummer: 'K-1', name: 'Kunde Beispiel 10 GmbH' }, weg: 'ust_idnr' } });
  assert.equal(a.kopf.kundennummer, 'K-1');
  assert.equal(a.kopf.herkunft.kundennummer, 'stammdaten');
  assert.equal(a.uebergabe.erlaubt, true);
  const ku = require('../kern/kunden.js');
  const z2 = ku.kuHinweisSetzen(z, 'Kunde nicht eindeutig - nur der Name gelesen, das reicht nicht');
  const b = au.auAusZeilen(z2, e, undefined, { kopf: KF, zuordnung: { kunde: null } });
  assert.equal(b.kopf.status, 'PRÜFEN');
  assert.equal(b.hinweise.kunde_nicht_eindeutig, true);
  assert.equal(b.uebergabe.erlaubt, false);
  assert.ok(b.positionen.every((p) => p.status === 'PRÜFEN'));
});

test('Fremder Aufbau oder Status wirft', () => {
  assert.throws(() => au.auAusZeilen([{ A: 'x' }], null), /nicht im erwarteten Aufbau/);
  const z = pf.pfZeilen(erf([pos('A-1', '5', '1,00')]), null, K, er.ergZeilen);
  z[3] = Object.assign({}, z[3], { G: 'VIELLEICHT' });
  assert.throws(() => au.auAusZeilen(z, null), /Status weder OK noch PR/);
  assert.throws(() => au.auZeilen({ version: 3 }), /unbekannter Version 3/);
});
