'use strict';
// Importdatei (import.js): Profile, Formelschutz, Quoting, Zeichensatz, Uebergaberegel. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const im = require('../kern/import.js');

const auftrag = (extra = {}) => Object.assign({
  version: 1, art: 'bestellung',
  kopf: { besteller: 'Müller & Söhne; "Kunststoff" GmbH', kundennummer: '=1+1', bestellnummer: 'PO-2026-0815',
    bestelldatum: '7.1.2026', wunschtermin: 'KW 46', lieferadresse: '@Lager, Tor 3', status: 'OK' },
  positionen: [
    { nr: 1, artikelnummer: '-4711', artikelnummer_: null, bezeichnung: 'Schraube "M6"; verzinkt\tA2', menge: 1250, einheit: 'Stück',
      preis: 0.0092, preiseinheit: 1, status: 'OK', grund: 'eindeutig', pruefgruende: [] },
    { nr: 2, artikelnummer: "'=HYPERLINK(1)", bezeichnung: '+Fracht', menge: 2.5, einheit: 'kg', preis: null, preiseinheit: null,
      status: 'PRÜFEN', grund: 'Preis fehlt; Einheit unklar', pruefgruende: ['Preis fehlt', 'Einheit unklar'] },
  ],
  hinweise: { moeglicherweise_unvollstaendig: false, mehrere_bestellungen: false, besteller_unklar: false, nicht_lesbar: false, texte: [] },
  artikelliste: null, uebergabe: { erlaubt: true, gruende: [] },
}, extra);

test('generisch: Semikolon, Dezimalkomma, BOM, CRLF, Kopf in jeder Zeile, Formelschutz, Quoting', () => {
  const d = im.imDatei(auftrag(), 'generisch');
  assert.deepStrictEqual([...d.bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(d.dateiname, 'Bestellung Import.csv');
  const zeilen = d.text.split('\r\n');
  assert.equal(zeilen.length, 4);
  assert.equal(zeilen[3], '');
  assert.equal(zeilen[0].split(';').length, 16);
  assert.equal(zeilen[1], '"PO-2026-0815";"Müller & Söhne; ""Kunststoff"" GmbH";"\'=1+1";"7.1.2026";"KW 46";"\'@Lager, Tor 3";' +
    '"Entwurf";1;"\'-4711";"Schraube ""M6""; verzinkt\tA2";1250;"Stück";0,0092;1;"OK";""');
  assert.equal(zeilen[2], '"PO-2026-0815";"Müller & Söhne; ""Kunststoff"" GmbH";"\'=1+1";"7.1.2026";"KW 46";"\'@Lager, Tor 3";' +
    '"Entwurf";2;"\'\'=HYPERLINK(1)";"\'+Fracht";2,5;"kg";;;"PRÜFEN";"Preis fehlt; Einheit unklar"');
});

test('Formelschutz ist umkehrbar fuer jeden Wert', () => {
  for (const s of ['=1+1', '+49 851', '-5', '@SUM', '\tTab', '\rCR', "'=x", "''+y", "'normal", 'normal', '', 'a=b']) {
    assert.equal(im.imTextZurueck(im.imTextHin(s)), s, JSON.stringify(s));
    assert.doesNotMatch(im.imTextHin(s), /^[=+\-@\t\r]/);
  }
});

test('odoo: Komma, Dezimalpunkt, ISO-Datum, Kopf nur in der ersten Zeile, PRUEFEN in der Beschreibung', () => {
  const d = im.imDatei(auftrag(), 'odoo');
  assert.notEqual(d.bytes[0], 0xef);
  const z = d.text.split('\n');
  assert.equal(z[0], '"Customer","Customer Reference","Order Date","Delivery Date","Order Lines/Product","Order Lines/Description",' +
    '"Order Lines/Quantity","Order Lines/Unit of Measure","Order Lines/Unit Price"');
  assert.equal(z[1], '"Müller & Söhne; ""Kunststoff"" GmbH","PO-2026-0815","2026-01-07","KW 46","\'-4711","Schraube ""M6""; verzinkt\tA2",1250,"Stück",0.0092');
  assert.equal(z[2], ',,,,"\'\'=HYPERLINK(1)","PRÜFEN: Preis fehlt; Einheit unklar | +Fracht",2.5,"kg",');
});

test('Uebergaberegel: Kopf PRUEFEN oder ohne Position -> keine Datei', () => {
  assert.throws(() => im.imDatei(auftrag({ uebergabe: { erlaubt: false, gruende: ['Kunde fehlt'] } }), 'generisch'), /Keine Importdatei - Kunde fehlt/);
  assert.throws(() => im.imDatei(auftrag(), 'unbekannt'), /Profil unbekannt unbekannt/);
});

test('Zahlen und Daten', () => {
  assert.equal(im.imZahl(1e-7, ','), '0,0000001');
  assert.equal(im.imZahl(1234567.5, ','), '1234567,5');
  assert.equal(im.imZahl(null, ','), '');
  assert.throws(() => im.imZahl('5', ','), /Zahl erwartet/);
  assert.equal(im.imDatum('31.02.2026', 'JJJJ-MM-TT'), '31.02.2026');
  assert.equal(im.imDatum('01.12.2026', 'JJJJ-MM-TT'), '2026-12-01');
  assert.equal(im.imDatum('01.12.2026', 'TT.MM.JJJJ'), '01.12.2026');
});

test('Zeichensatz Windows-1252: Umlaute und Euro, nicht darstellbares Zeichen wirft', () => {
  assert.deepStrictEqual([...im.imKodieren('Ä€ü', 'windows-1252')], [0xc4, 0x80, 0xfc]);
  assert.throws(() => im.imKodieren('→', 'windows-1252'), /U\+2192 in Windows-1252 nicht darstellbar/);
  const p = Object.assign({}, im.IM_PROFILE.generisch, { zeichensatz: 'windows-1252' });
  assert.equal(im.imDatei(auftrag(), p).bytes[0], 0x22);
});
