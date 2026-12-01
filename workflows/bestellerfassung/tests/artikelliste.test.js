'use strict';
// artikelliste.js: Artikelliste aus XLSX-Zeilen oder CSV lesen. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const al = require('../kern/artikelliste.js');
const { beispiel } = require('./hilfen.js');

const OHNE_SPALTE = 'Artikelliste ohne Spalte Artikelnummer oder ohne Zeilen';

test('alArt: Endung xlsx oder csv, ohne Gross-/Kleinschreibung', () => {
  assert.equal(al.alArt('liste.csv'), 'csv');
  assert.equal(al.alArt('Liste.XLSX'), 'xlsx');
  assert.equal(al.alArt('artikel.stand.2026.csv'), 'csv');
});

test('alArt: jede andere Endung bricht ab', () => {
  for (const name of ['liste.xls', 'liste.txt', 'liste.csv.pdf', 'liste', '', undefined, null]) {
    assert.throws(() => al.alArt(name), { message: 'Artikelliste muss XLSX oder CSV sein' }, String(name));
  }
});

test('alTrenner: der haeufigste Trenner der Kopfzeile', () => {
  assert.equal(al.alTrenner('Artikelnummer;Bezeichnung;Einheit'), ';');
  assert.equal(al.alTrenner('Artikelnummer,Bezeichnung,Einheit'), ',');
  assert.equal(al.alTrenner('Artikelnummer\tBezeichnung\tEinheit'), '\t');
  assert.equal(al.alTrenner('a;b,c,d'), ',');
});

test('alTrenner: Gleichstand in der Reihenfolge Semikolon, Komma, Tabulator; ohne Trenner Semikolon', () => {
  assert.equal(al.alTrenner('a;b,c'), ';');
  assert.equal(al.alTrenner('a,b\tc'), ',');
  assert.equal(al.alTrenner('a\tb;c'), ';');
  assert.equal(al.alTrenner('Artikelnummer'), ';');
  assert.equal(al.alTrenner(''), ';');
});

test('alFelder: Trenner teilt, leere Felder bleiben, Trenner am Ende ergibt ein leeres Feld', () => {
  assert.deepEqual(al.alFelder('A-1;Kiste;Stk', ';'), ['A-1', 'Kiste', 'Stk']);
  assert.deepEqual(al.alFelder('A-1;;Stk', ';'), ['A-1', '', 'Stk']);
  assert.deepEqual(al.alFelder('A-1;Kiste;', ';'), ['A-1', 'Kiste', '']);
  assert.deepEqual(al.alFelder('', ';'), ['']);
});

test('alFelder: Anfuehrungszeichen schuetzen den Trenner, "" wird zu einem Anfuehrungszeichen', () => {
  assert.deepEqual(al.alFelder('A-1;"Kiste; gross";Stk', ';'), ['A-1', 'Kiste; gross', 'Stk']);
  assert.deepEqual(al.alFelder('A-1,"Rohr 3/4"", verzinkt",m', ','), ['A-1', 'Rohr 3/4", verzinkt', 'm']);
  assert.deepEqual(al.alFelder('"";x', ';'), ['', 'x']);
  assert.deepEqual(al.alFelder('ab"c;d"e;f', ';'), ['abc;de', 'f']);
});

test('alFelder: nur der erkannte Trenner trennt', () => {
  assert.deepEqual(al.alFelder('A-1;Kiste, gross;Stk', ';'), ['A-1', 'Kiste, gross', 'Stk']);
  assert.deepEqual(al.alFelder('A-1\tKiste; gross\tStk', '\t'), ['A-1', 'Kiste; gross', 'Stk']);
});

test('alCsvZeilen: BOM am Anfang wird entfernt (erster Spaltenname ohne BOM)', () => {
  const z = al.alCsvZeilen('\uFEFFArtikelnummer;Einheit\nA-1;Stk\n');
  assert.deepEqual(Object.keys(z[0]), ['Artikelnummer', 'Einheit']);
  assert.deepEqual(z, [{ Artikelnummer: 'A-1', Einheit: 'Stk' }]);
});

test('alCsvZeilen: BOM nur am Anfang, nicht mitten im Text', () => {
  const z = al.alCsvZeilen('Artikelnummer;Einheit\n\uFEFFA-1;Stk\n');
  assert.equal(z[0].Artikelnummer, '\uFEFFA-1');
});

test('alCsvZeilen: CRLF und LF, leere und nur aus Leerraum bestehende Zeilen fallen weg', () => {
  const z = al.alCsvZeilen('Artikelnummer;Einheit\r\nA-1;Stk\r\n\r\n   \nA-2;Rolle\n');
  assert.deepEqual(z, [{ Artikelnummer: 'A-1', Einheit: 'Stk' }, { Artikelnummer: 'A-2', Einheit: 'Rolle' }]);
});

test('alCsvZeilen: fehlende Felder werden leer, ueberzaehlige fallen weg', () => {
  const z = al.alCsvZeilen('Artikelnummer\tEinheit\tPreis\nB-1\nB-2\tKarton\t1,50\tzu viel\n');
  assert.deepEqual(z, [
    { Artikelnummer: 'B-1', Einheit: '', Preis: '' },
    { Artikelnummer: 'B-2', Einheit: 'Karton', Preis: '1,50' },
  ]);
});

test('alCsvZeilen: der Trenner kommt aus der Kopfzeile, auch wenn Datenzeilen anders aussehen', () => {
  const z = al.alCsvZeilen('Artikelnummer;Bezeichnung;Einheit\nC-1;Band, braun, 50 mm;Rolle\n');
  assert.deepEqual(z, [{ Artikelnummer: 'C-1', Bezeichnung: 'Band, braun, 50 mm', Einheit: 'Rolle' }]);
});

test('alCsvZeilen: nur Kopfzeile oder leerer Text ergibt keine Zeilen', () => {
  assert.deepEqual(al.alCsvZeilen('Artikelnummer;Einheit\n'), []);
  assert.deepEqual(al.alCsvZeilen(''), []);
  assert.deepEqual(al.alCsvZeilen('\uFEFF'), []);
});

test('alSpalte: Varianten fuer Artikelnummer', () => {
  for (const k of ['Artikelnummer', 'artikelnummer', 'Art.-Nr.', 'Art. Nr.', 'ARTNR', 'Artikel-Nr.', 'Artikel Nr', ' Artikelnummer ']) {
    assert.equal(al.alSpalte({ [k]: 'A-1', Bezeichnung: 'x' }, al.AL_SPALTE_NUMMER), 'A-1', k);
  }
});

test('alSpalte: Varianten fuer Einheit', () => {
  for (const k of ['Einheit', 'EINHEIT', 'Mengeneinheit', 'Mengen-Einheit', 'ME', 'M.E.', 'me']) {
    assert.equal(al.alSpalte({ Artikelnummer: 'A-1', [k]: 'Stk' }, al.AL_SPALTE_EINHEIT), 'Stk', k);
  }
});

test('alSpalte: aehnliche Namen zaehlen nicht', () => {
  for (const k of ['Nummer', 'Artikel', 'Nr.', 'Artikelnummer alt', 'EAN']) {
    assert.equal(al.alSpalte({ [k]: 'A-1' }, al.AL_SPALTE_NUMMER), undefined, k);
  }
  for (const k of ['Mengen', 'Menge', 'VE', 'Einheiten']) {
    assert.equal(al.alSpalte({ [k]: 'Stk' }, al.AL_SPALTE_EINHEIT), undefined, k);
  }
});

test('alSpalte: bei zwei passenden Spalten gilt die erste', () => {
  assert.equal(al.alSpalte({ 'Art.-Nr.': 'A-1', Artikelnummer: 'A-2' }, al.AL_SPALTE_NUMMER), 'A-1');
});

test('alArtikel: Artikelnummer und Einheit, getrimmt; Zahlen aus XLSX werden Text', () => {
  const liste = al.alArtikel([
    { 'Art.-Nr.': ' A-1 ', ME: ' Stk ', Preis: 1 },
    { 'Art.-Nr.': 1002, ME: 'Rolle' },
  ]);
  assert.deepEqual(liste, [{ artikelnummer: 'A-1', einheit: 'Stk' }, { artikelnummer: '1002', einheit: 'Rolle' }]);
});

test('alArtikel: Zeilen ohne Artikelnummer fallen weg, fehlende Einheit wird leer', () => {
  const liste = al.alArtikel([
    { Artikelnummer: '', Einheit: 'Stk' },
    { Artikelnummer: '   ', Einheit: 'Stk' },
    { Bezeichnung: 'Zwischenueberschrift' },
    { Artikelnummer: 'A-3' },
    { Artikelnummer: 'A-4', Einheit: null },
  ]);
  assert.deepEqual(liste, [{ artikelnummer: 'A-3', einheit: '' }, { artikelnummer: 'A-4', einheit: '' }]);
});

test('alArtikel: ohne Spalte Artikelnummer Abbruch', () => {
  assert.throws(() => al.alArtikel([{ Nummer: 'A-1', Einheit: 'Stk' }]), { message: OHNE_SPALTE });
});

test('alArtikel: ohne Zeilen oder nur mit leeren Nummern Abbruch', () => {
  assert.throws(() => al.alArtikel([]), { message: OHNE_SPALTE });
  assert.throws(() => al.alArtikel([{}]), { message: OHNE_SPALTE });
  assert.throws(() => al.alArtikel([{ Artikelnummer: '' }]), { message: OHNE_SPALTE });
  assert.throws(() => al.alArtikel(al.alCsvZeilen('Artikelnummer;Einheit\n')), { message: OHNE_SPALTE });
});

test('Fehlertexte ohne ": " (der Code-Node schneidet bis dorthin ab)', () => {
  for (const f of [() => al.alArt('x.txt'), () => al.alArtikel([])]) {
    assert.throws(f, (e) => !e.message.includes(': '));
  }
});

test('Beispiel-CSV: BOM, Semikolon, CRLF, Kopf Art.-Nr./ME, Semikolon in Anfuehrungszeichen', () => {
  const roh = beispiel('artikelliste.csv');
  assert.deepEqual([...roh.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const zeilen = al.alCsvZeilen(roh.toString('utf8'));
  assert.equal(zeilen[0].Bezeichnung, 'Faltkarton 1-wellig; 300 x 200 x 150 mm');
  assert.deepEqual(al.alArtikel(zeilen), [
    { artikelnummer: 'VP-1001', einheit: 'Stk' },
    { artikelnummer: 'VP-1004', einheit: 'Stk' },
    { artikelnummer: 'VP-2010', einheit: 'Rolle' },
    { artikelnummer: 'VP-2101', einheit: 'Karton' },
    { artikelnummer: 'VP-3001', einheit: 'Pck' },
    { artikelnummer: 'VP-4002', einheit: 'Sack' },
    { artikelnummer: 'VP-5001', einheit: 'Rolle' },
  ]);
});
