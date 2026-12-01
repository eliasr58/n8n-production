'use strict';
// bestellung.js (CSV wie aus einer Warenwirtschaft) und anfrage.js (Regel 4 und 6). Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const bs = require('../kern/bestellung.js');
const an = require('../kern/anfrage.js');
const { alCsvZeilen } = require('../../bestellerfassung/kern/artikelliste.js');

const KOPF = 'Bestell-Nr.;Pos.;Lieferant;Artikel-Nr.;Bezeichnung;Menge;Einheit;Preis/Einheit;Wunschtermin;Zahlungsziel;Incoterm';
const csv = (...z) => [KOPF, ...z].join('\n') + '\n';

test('Bestellungen: CSV im Format des Bestell-Exports, gruppiert nach Bestell-Nr.', () => {
  const b = bs.bsBestellungen(alCsvZeilen(csv(
    'B-26-0412;1;Beispiel Großhandel GmbH;BG-1001;Schraube M8;500;Stk;0,12;15.12.2026;30 Tage netto;DAP',
    'B-26-0412;2;Beispiel Großhandel GmbH;BG-2010;Kabelbinder 300 mm;20;Pkg;3,90;15.12.2026;30 Tage netto;DAP',
    'B-26-0413;1;Beispiel Großhandel GmbH;BG-1001;Schraube M8;1.000;Stk;0,1150;04.01.2027;14 Tage netto;EXW')));
  assert.deepEqual(Object.keys(b), ['B-26-0412', 'B-26-0413']);
  const o = b['B-26-0412'];
  assert.deepEqual([o.nr, o.lieferant, o.zahlungsziel, o.incoterm, o.positionen.length], ['B-26-0412', 'Beispiel Großhandel GmbH', '30 Tage netto', 'DAP', 2]);
  const p = b['B-26-0413'].positionen[0];
  assert.deepEqual([p.pos, p.artikelnummer, p.menge_text, String(p.menge.z), p.preis_text, String(p.preis.z) + '/' + String(p.preis.n), p.termin], ['1', 'BG-1001', '1.000', '1000', '0,1150', '23/200', '2027-01-04']);
});

test('Bestellungen: Bestell-Nr. als Schluessel ohne Leerraum und in Grossbuchstaben', () => {
  assert.equal(bs.bsSchluessel(' b-26 0412 '), 'B-260412');
  const b = bs.bsBestellungen(alCsvZeilen(csv('b-26-0412;1;L;A-1;X;1;Stk;1,00;15.12.2026;30 Tage netto;DAP')));
  assert.ok(b[bs.bsSchluessel('B-26-0412')]);
});

test('Bestellungen: Spaltennamen ohne Gross-/Kleinschreibung und Satzzeichen, Reihenfolge egal', () => {
  const k = 'incoterm;zahlungsziel;wunschtermin;preis einheit;einheit;menge;bezeichnung;artikel nr;lieferant;pos;bestell nr';
  const b = bs.bsBestellungen(alCsvZeilen(k + '\nDAP;30 Tage netto;15.12.2026;1,00;Stk;1;X;A-1;L;1;B-1\n'));
  assert.equal(b['B-1'].positionen[0].artikelnummer, 'A-1');
});

test('Bestellungen: fehlende Spalte, unlesbare Zahl oder unlesbares Datum brechen ab', () => {
  assert.throws(() => bs.bsBestellungen(alCsvZeilen(KOPF.replace(';Incoterm', '') + '\nB-1;1;L;A;X;1;Stk;1,00;15.12.2026;30 Tage netto\n')), { message: 'Bestellungen ohne Spalte Incoterm' });
  assert.throws(() => bs.bsBestellungen(alCsvZeilen(csv('B-1;1;L;A;X;eins;Stk;1,00;15.12.2026;N;DAP'))), { message: 'Bestellungen Zeile 2 Menge unlesbar - eins' });
  assert.throws(() => bs.bsBestellungen(alCsvZeilen(csv('B-1;1;L;A;X;1;Stk;1.00;15.12.2026;N;DAP'))), { message: 'Bestellungen Zeile 2 Preis unlesbar - 1.00' });
  assert.throws(() => bs.bsBestellungen(alCsvZeilen(csv('B-1;1;L;A;X;1;Stk;1,00;KW 51;N;DAP'))), { message: 'Bestellungen Zeile 2 Wunschtermin unlesbar - KW 51' });
  assert.throws(() => bs.bsBestellungen(alCsvZeilen(csv(';1;L;A;X;1;Stk;1,00;15.12.2026;N;DAP'))), { message: 'Bestellungen Zeile 2 ohne Bestell-Nr.' });
  assert.throws(() => bs.bsBestellungen([]), { message: 'Bestellungen ohne Zeilen' });
});

test('Regel 4: AB-Anfrage mit fester Modell-ID und festem Schema - Kopf und Positionen wie vorgegeben, alles Pflicht', () => {
  const a = an.anfAB(null, 'AB 1');
  assert.equal(a.model, 'claude-sonnet-5-5');
  assert.deepEqual(a.output_config, { effort: 'medium', format: { type: 'json_schema', schema: an.ANF_SCHEMA } });
  assert.deepEqual(an.ANF_SCHEMA.required, ['lieferant', 'ab_nr', 'bestell_nr', 'datum', 'zahlungsziel', 'incoterm', 'nettosumme', 'positionen']);
  const p = an.ANF_SCHEMA.properties.positionen.items;
  assert.deepEqual(p.required, ['artikelnummer', 'bezeichnung', 'menge', 'einheit', 'einzelpreis', 'preis_je', 'rabatt', 'positionssumme', 'liefertermin', 'sicher', 'grund']);
  assert.deepEqual(Object.keys(p.properties), p.required);
  assert.equal(p.additionalProperties, false);
  assert.equal(an.ANF_SCHEMA.additionalProperties, false);
});

test('Regel 4: kein Adapter je Lieferant - Systemtext ohne Lieferantennamen, Claude liest nur ab', () => {
  assert.ok(an.ANF_SYSTEM.includes('du rechnest nichts nach und nichts um'));
  assert.ok(an.ANF_SYSTEM.includes('preis_je'));
  assert.ok(!/GmbH|KG\b/.test(an.ANF_SYSTEM));
});

test('Regel 4: Text-PDF als Text, Scan als Bild; ohne beides Abbruch', () => {
  assert.deepEqual(an.anfAB(null, '  AB 7 ').messages[0].content, [{ type: 'text', text: 'Text der Auftragsbestätigung, aus dem PDF gelesen:\n\nAB 7\n\nErfasse sie.' }]);
  assert.equal(an.anfAB('/9j/', 'x').messages[0].content[0].type, 'image');
  assert.throws(() => an.anfAB(null, ' '), { message: 'PDF ohne Text und ohne Bild' });
});

test('Regel 6: zweite Anfrage nur mit den Positionstexten, nummeriert, ohne Zahlen, Preise oder Adressen', () => {
  const a = an.anfBezeichnungen([{ schluessel: '3', bestellung: 'Kabelbinder schwarz', ab: 'Kabelbinder, schwarz, UV-fest', preis: 9.99, menge: 7 }]);
  const text = JSON.stringify(a.messages);
  assert.equal(a.messages[0].content[0].text, 'Paare:\n1. Bestellung: "Kabelbinder schwarz" | Auftragsbestätigung: "Kabelbinder, schwarz, UV-fest"');
  assert.ok(!text.includes('9.99') && !text.includes('"3"'));
  assert.deepEqual(an.ANF_HW_SCHEMA.properties.paare.items.properties.urteil.enum, ['identisch', 'wahrscheinlich', 'abweichung']);
  assert.equal(a.max_tokens, 2000);
  assert.throws(() => an.anfBezeichnungen([]), { message: 'Keine Bezeichnungen zu vergleichen' });
});

test('Regel 6: Antwort pruefen - unbekannte Paare und Urteile verwerfen, Grossschreibung egal', () => {
  const paare = [{ schluessel: '0' }, { schluessel: '4' }];
  const h = an.anfHinweise({ paare: [
    { nr: 2, urteil: 'Wahrscheinlich', satz: ' Gleiche Groesse. ' }, { nr: 3, urteil: 'identisch', satz: '' }, { nr: 1, urteil: 'vielleicht', satz: '' },
    { nr: 2, urteil: 'abweichung', satz: 'zweiter Eintrag' }, { nr: '1', urteil: 'identisch', satz: '' }] }, paare);
  assert.deepEqual(h, { 4: { urteil: 'wahrscheinlich', satz: 'Gleiche Groesse.' } });
  assert.deepEqual(an.anfHinweise(null, paare), {});
  assert.deepEqual(an.anfHinweise({ paare: 'kaputt' }, paare), {});
});
