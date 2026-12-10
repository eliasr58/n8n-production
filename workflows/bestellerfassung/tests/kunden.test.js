'use strict';
// Kundenliste und Zuordnung (kern/kunden.js). Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
Object.assign(global, require('../kern/inflate.js'), require('../kern/pruefung.js'), require('../kern/liste.js'));
const ku = require('../kern/kunden.js');

const csv = (t) => Buffer.from(t, 'utf8');
const LISTE = ku.kuLesen(csv('Debitorenliste Stand 12/2026\n\nKd.-Nr.;Firma;Straße;PLZ Ort;USt-ID\n' +
  'K-1;Huber Kunststofftechnik GmbH;Gewerbering 7;94474 Vilshofen;DE 900 000 017\n' +
  'K-2;Seidl Elektro-Montage GmbH;Am Bahnhof 2;94447 Plattling;\n' +
  'K-3;Seidl Elektromontage GmbH;Lindenweg 9;84028 Landshut;\n' +
  'K-4;Reiter Verpackungssysteme GmbH;Werkstr. 1;94032 Passau;\n' +
  'K-5;Reiter Verpackungssysteme GmbH;Hafenstr. 8;94469 Deggendorf;\n' +
  'K-6;Wagner Möbelbeschläge GmbH;Ring 4;94315 Straubing;\n'), 'kunden.csv');

test('Liste lesen: Kopfzeile gesucht, Synonyme, PLZ aus "PLZ Ort"', () => {
  assert.equal(LISTE.meldung, null);
  assert.equal(LISTE.kunden.length, 6);
  assert.deepStrictEqual([LISTE.kunden[0].kundennummer, LISTE.kunden[0].plz, LISTE.kunden[0].ust], ['K-1', '94474', 'DE 900 000 017']);
  assert.match(ku.kuLesen(csv('Name;Ort\nA;B\n'), 'x.csv').meldung, /Kundenliste nicht verwendbar/);
});

test('Spalten E-Mail und Domain werden nicht gelesen (nur Kundennummer, Name, USt-IdNr., PLZ dienen der Zuordnung)', () => {
  const l = ku.kuLesen(csv('Kundennummer;Name;E-Mail;Domain;PLZ;Ort\n' +
    'K-7;Brandl Geraetebau GmbH;einkauf@brandl.example;brandl.example;94469;Deggendorf\n'), 'kunden.csv');
  assert.equal(l.meldung, null);
  assert.equal(l.kunden.length, 1);
  const k = l.kunden[0];
  assert.equal(Object.prototype.hasOwnProperty.call(k, 'email'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(k, 'domain'), false);
  assert.deepStrictEqual([k.kundennummer, k.name, k.plz], ['K-7', 'Brandl Geraetebau GmbH', '94469']);
  assert.doesNotMatch(JSON.stringify(l), /brandl\.example/);
  assert.deepStrictEqual(Object.keys(ku.KU_FELDER).filter((f) => f === 'email' || f === 'domain'), []);
});

test('Kundeneintrag enthaelt genau Kundennummer, Name, PLZ, USt-IdNr. - Strasse und Ort werden nicht mitgefuehrt', () => {
  const l = ku.kuLesen(csv('Kundennummer;Name;Straße;PLZ Ort;USt-IdNr.\n' +
    'K-8;Pichler Industrietechnik GmbH;Am Hafen 3;94032 Passau;de 900 000 091\n'), 'kunden.csv');
  assert.equal(l.meldung, null);
  assert.equal(l.kunden.length, 1);
  assert.deepStrictEqual(Object.keys(l.kunden[0]).sort(), ['kundennummer', 'name', 'plz', 'ust']);
  assert.deepStrictEqual(l.kunden[0], { kundennummer: 'K-8', name: 'Pichler Industrietechnik GmbH', plz: '94032', ust: 'de 900 000 091' });
  assert.doesNotMatch(JSON.stringify(l), /Am Hafen|Passau/);
  assert.equal(Object.prototype.hasOwnProperty.call(ku.KU_FELDER, 'strasse'), false);
});

test('Zuordnung: Kundennummer mit passendem Namen, USt-IdNr., Name plus PLZ - je genau ein Treffer', () => {
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'Huber Kunststofftechnik GmbH & Co. KG', kundennummer: 'k-1' }).weg, 'kundennummer');
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'Huber GmbH', kundennummer: 'K-1' }).kunde, null);
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'irgendwer', ust_idnr: 'de 900 000 017' }).kunde.kundennummer, 'K-1');
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'Reiter Verpackungssysteme GmbH', anschrift: 'Hafenstr. 8, 94469 Deggendorf' }).kunde.kundennummer, 'K-5');
});

test('Fallen: fast gleiche Namen, zwei Standorte ohne PLZ, geaenderte Rechtsform ohne Nummer, Empfaenger nicht in der Liste', () => {
  const z1 = ku.kuZuordnen(LISTE, { besteller: 'Seidl Elektro-Montage GmbH', anschrift: 'Lindenweg 9, 84028 Landshut' });
  assert.equal(z1.kunde, null);
  const z2 = ku.kuZuordnen(LISTE, { besteller: 'Reiter Verpackungssysteme GmbH' });
  assert.equal(z2.kunde, null);
  assert.match(ku.kuHinweis(z2), /^Kunde nicht eindeutig - nur der Name gelesen, das reicht nicht \(Vorschlag, nicht übernommen: K-4 Reiter/);
  const z3 = ku.kuZuordnen(LISTE, { besteller: 'Wagner Möbelbeschläge KG', anschrift: 'Ring 4, 94315 Straubing' });
  assert.equal(z3.kunde, null);
  assert.match(ku.kuHinweis(z3), /Vorschlag, nicht übernommen: K-6 Wagner/);
  assert.equal(ku.kuZuordnen(LISTE, { besteller: 'Lieferant Beispiel', anschrift: 'Weg 1, 94032 Passau' }).kunde, null);
});

test('Hinweis setzen wie pruefung.js: Kopf Hinweis, alle Positionen PRUEFEN', () => {
  const z = [{ A: 'Kunde', B: 'X', C: 'Bestelldatum', D: '', E: 'Wunschliefertermin', F: '', G: '', H: '' }, { A: '', B: '', C: '', D: '', E: '', F: '', G: '', H: '' },
    { A: 'Pos' }, { A: 1, B: 'A', C: 'a', D: 1, E: 'Stk', F: 1, G: 'OK', H: 'eindeutig' }];
  const n = ku.kuHinweisSetzen(z, 'Kunde nicht eindeutig - x');
  assert.deepStrictEqual([n[0].G, n[0].H, n[3].G, n[3].H], ['Hinweis', 'Kunde nicht eindeutig - x', 'PRÜFEN', 'Beleg prüfen, siehe Hinweis oben; eindeutig']);
  assert.equal(z[3].G, 'OK');
});
