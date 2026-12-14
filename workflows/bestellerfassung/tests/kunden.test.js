'use strict';
// Kundenliste und Zuordnung (kern/kunden.js). Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
Object.assign(global, require('../kern/inflate.js'), require('../kern/pruefung.js'), require('../kern/liste.js'));
const ku = require('../kern/kunden.js');

const csv = (t) => Buffer.from(t, 'utf8');
const LISTE = ku.kuLesen(csv('Debitorenliste Stand 12/2026\n\nKd.-Nr.;Firma;Straße;PLZ Ort;USt-ID\n' +
  'K-1;Kunde Beispiel 01 GmbH;Gewerbering 7;00101 Musterdorf;DE 900 000 017\n' +
  'K-2;Kunde Beispiel-Nord GmbH;Am Bahnhof 2;00102 Musterberg;\n' +
  'K-3;Kunde Beispielnord GmbH;Lindenweg 9;00104 Beispielfeld;\n' +
  'K-4;Kunde Beispiel 04 GmbH;Werkstr. 1;00103 Beispielhafen;\n' +
  'K-5;Kunde Beispiel 04 GmbH;Hafenstr. 8;00105 Beispielstadt;\n' +
  'K-6;Kunde Beispiel Möbel 06 GmbH;Ring 4;00106 Musterau;\n'), 'kunden.csv');

test('Liste lesen: Kopfzeile gesucht, Synonyme, PLZ aus "PLZ Ort"', () => {
  assert.equal(LISTE.meldung, null);
  assert.equal(LISTE.kunden.length, 6);
  assert.deepStrictEqual([LISTE.kunden[0].kundennummer, LISTE.kunden[0].plz, LISTE.kunden[0].ust], ['K-1', '00101', 'DE 900 000 017']);
  assert.match(ku.kuLesen(csv('Name;Ort\nA;B\n'), 'x.csv').meldung, /Kundenliste nicht verwendbar/);
});

test('Spalten E-Mail und Domain werden nicht gelesen (nur Kundennummer, Name, USt-IdNr., PLZ dienen der Zuordnung)', () => {
  const l = ku.kuLesen(csv('Kundennummer;Name;E-Mail;Domain;PLZ;Ort\n' +
    'K-7;Kunde Beispiel 07 GmbH;einkauf@kunde07.example;kunde07.example;00105;Beispielstadt\n'), 'kunden.csv');
  assert.equal(l.meldung, null);
  assert.equal(l.kunden.length, 1);
  const k = l.kunden[0];
  assert.equal(Object.prototype.hasOwnProperty.call(k, 'email'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(k, 'domain'), false);
  assert.deepStrictEqual([k.kundennummer, k.name, k.plz], ['K-7', 'Kunde Beispiel 07 GmbH', '00105']);
  assert.doesNotMatch(JSON.stringify(l), /kunde07\.example/);
  assert.deepStrictEqual(Object.keys(ku.KU_FELDER).filter((f) => f === 'email' || f === 'domain'), []);
});

test('Kundeneintrag enthaelt genau Kundennummer, Name, PLZ, USt-IdNr. - Strasse und Ort werden nicht mitgefuehrt', () => {
  const l = ku.kuLesen(csv('Kundennummer;Name;Straße;PLZ Ort;USt-IdNr.\n' +
    'K-8;Kunde Beispiel 08 GmbH;Am Hafen 3;00103 Beispielhafen;de 900 000 091\n'), 'kunden.csv');
  assert.equal(l.meldung, null);
  assert.equal(l.kunden.length, 1);
  assert.deepStrictEqual(Object.keys(l.kunden[0]).sort(), ['kundennummer', 'name', 'plz', 'ust']);
  assert.deepStrictEqual(l.kunden[0], { kundennummer: 'K-8', name: 'Kunde Beispiel 08 GmbH', plz: '00103', ust: 'de 900 000 091' });
  assert.doesNotMatch(JSON.stringify(l), /Am Hafen|Beispielhafen/);
  assert.equal(Object.prototype.hasOwnProperty.call(ku.KU_FELDER, 'strasse'), false);
});

test('Zuordnung: Kundennummer mit passendem Namen, USt-IdNr., Name plus PLZ - je genau ein Treffer', () => {
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'Kunde Beispiel 01 GmbH & Co. KG', kundennummer: 'k-1' }).weg, 'kundennummer');
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'Kunde Beispiel GmbH', kundennummer: 'K-1' }).kunde, null);
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'irgendwer', ust_idnr: 'de 900 000 017' }).kunde.kundennummer, 'K-1');
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'Kunde Beispiel 04 GmbH', anschrift: 'Hafenstr. 8, 00105 Beispielstadt' }).kunde.kundennummer, 'K-5');
});

test('Fallen: fast gleiche Namen, zwei Standorte ohne PLZ, geaenderte Rechtsform ohne Nummer, Empfaenger nicht in der Liste', () => {
  const z1 = ku.kuZuordnen(LISTE, { besteller: 'Kunde Beispiel-Nord GmbH', anschrift: 'Lindenweg 9, 00104 Beispielfeld' });
  assert.equal(z1.kunde, null);
  const z2 = ku.kuZuordnen(LISTE, { besteller: 'Kunde Beispiel 04 GmbH' });
  assert.equal(z2.kunde, null);
  assert.match(ku.kuHinweis(z2), /^Kunde nicht eindeutig - nur der Name gelesen, das reicht nicht \(Vorschlag, nicht übernommen: K-4 Kunde Beispiel 04/);
  const z3 = ku.kuZuordnen(LISTE, { besteller: 'Kunde Beispiel Möbel 06 KG', anschrift: 'Ring 4, 00106 Musterau' });
  assert.equal(z3.kunde, null);
  assert.match(ku.kuHinweis(z3), /Vorschlag, nicht übernommen: K-6 Kunde Beispiel Möbel 06/);
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'Lieferant Beispiel', anschrift: 'Weg 1, 00103 Beispielhafen' }).kunde, null);
});

test('Hinweis setzen wie pruefung.js: Kopf Hinweis, alle Positionen PRUEFEN', () => {
  const z = [{ A: 'Kunde', B: 'X', C: 'Bestelldatum', D: '', E: 'Wunschliefertermin', F: '', G: '', H: '' }, { A: '', B: '', C: '', D: '', E: '', F: '', G: '', H: '' },
    { A: 'Pos' }, { A: 1, B: 'A', C: 'a', D: 1, E: 'Stk', F: 1, G: 'OK', H: 'eindeutig' }];
  const n = ku.kuHinweisSetzen(z, 'Kunde nicht eindeutig - x');
  assert.deepStrictEqual([n[0].G, n[0].H, n[3].G, n[3].H], ['Hinweis', 'Kunde nicht eindeutig - x', 'PRÜFEN', 'Beleg prüfen, siehe Hinweis oben; eindeutig']);
  assert.equal(z[3].G, 'OK');
});
