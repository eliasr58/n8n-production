'use strict';
// liste.js: Artikelliste aus Excel (XLSX, XLS) oder CSV, Kopfzeile und Spalten finden. Alle Werte erfunden.
// Testlisten unter testdaten/listen/ (erzeugt mit openpyxl, xlwt und SheetJS im Pruefstand des Betriebs; T09 zweimal mit
// zwei unabhaengigen Schreibern, continue_xlwt.xls mit Texten ueber mehrere CONTINUE-Saetze und Zahlenformat 000000).
// liste.js laeuft im Code-Node hinter inflate.js und pruefung.js; deren Funktionen stehen dort im selben Gueltigkeitsbereich.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

Object.assign(global, require('../kern/inflate.js'), require('../kern/pruefung.js'));
const li = require('../kern/liste.js');
const xl = require('../kern/excel.js');

const LISTEN = path.join(__dirname, 'testdaten', 'listen');
const lies = (name) => li.liLesen(fs.readFileSync(path.join(LISTEN, name)), name);
const csv = (text, name = 'liste.csv', kodierung = 'utf8') => li.liLesen(Buffer.from(text, kodierung), name);
const nummern = (r) => r.artikel.map((a) => a.artikelnummer);
const DEMO = ['VP-1001', 'VP-1004', 'VP-2010', 'VP-2101', 'VP-3001', 'VP-4002', 'VP-5001'];

test('Spaltennamen: Gross-/Kleinschreibung, Punkte, Bindestriche, Leerzeichen; netto/EUR am Ende zaehlen nicht', () => {
  for (const [roh, norm] of [['Art.-Nr.', 'artnr'], ['ArtNr', 'artnr'], ['Artikel-Nr.', 'artikelnr'], [' SKU ', 'sku'],
    ['Preis netto', 'preis'], ['VK (EUR)', 'vk'], ['Einzelpreis €', 'einzelpreis'], ['Preis brutto', 'preisbrutto'], ['ME', 'me'],
    ['Mengen-Einheit', 'mengeneinheit'], ['Größe', 'groesse']]) assert.equal(li.liKopf(roh), norm, roh);
});

test('T01 andere Spaltennamen (SKU, Beschreibung, Mengeneinheit, VK), Komma als Trenner, Dezimalpunkt', () => {
  const r = lies('T01_fremde_spalten.csv');
  assert.equal(r.meldung, null);
  assert.deepEqual(r.spalten, { artikelnummer: 'SKU', bezeichnung: 'Beschreibung', einheit: 'Mengeneinheit', preis: 'VK' });
  assert.deepEqual(nummern(r), DEMO);
  assert.equal(r.artikel[0].bezeichnung, 'Faltkarton 1-wellig; 300 x 200 x 150 mm', 'Feld in Anfuehrungszeichen mit Semikolon');
  assert.equal(r.artikel[3].preis, 54.9);
});

test('T02 Kopf in Zeile 4 (Titelzeilen und Leerzeile davor), XLSX', () => {
  const r = lies('T02_kopf_zeile4.xlsx');
  assert.equal(r.kopfzeile, 4);
  assert.equal(r.blatt, 'Preisliste');
  assert.deepEqual(r.spalten, { artikelnummer: 'Art.-Nr.', bezeichnung: 'Artikelbezeichnung', einheit: 'ME', preis: 'Listenpreis' });
  assert.deepEqual(nummern(r), DEMO);
  assert.deepEqual(r.artikel.map((a) => a.zeile), [5, 6, 7, 8, 9, 10, 11]);
  assert.match(r.info, /^Blatt Preisliste, Kopfzeile 4, 7 Artikel \| Spalten Artikelnummer = Art\.-Nr\./);
});

test('T03 CSV in Windows-1252 mit Semikolon und Dezimalkomma', () => {
  const r = lies('T03_cp1252_semikolon.csv');
  assert.equal(r.kodierung, 'Windows-1252');
  assert.equal(r.artikel[1].bezeichnung, 'Faltkarton 2-wellig, 400 x 300 x 300 mm (Größe M)');
  assert.equal(r.artikel[4].bezeichnung, 'Versandtasche DIN A4, selbstklebend, 100 Stück');
  assert.deepEqual(r.artikel.map((a) => a.preis), [0.48, 1.12, 1.35, 54.9, 6.8, 19.5, 8.4]);
  const euro = li.liDekodieren(Buffer.from([0x80, 0x20, 0x96, 0x20, 0xe4]));
  assert.deepEqual(euro, { text: '€ – ä', kodierung: 'Windows-1252' });
});

test('T04 Artikelnummern als Text: fuehrende Nullen bleiben (Text und Zahlenformat 000000), 4713.0 wird 4713', () => {
  const r = lies('T04_fuehrende_nullen.xlsx');
  assert.deepEqual(nummern(r), ['004711', '012345', '4712', '4713']);
  assert.equal(li.liNummer(4711), '4711');
  assert.equal(li.liNummer('4711.0'), '4711');
  assert.equal(li.liNummer('0815'), '0815');
  assert.equal(li.liNummer(' VP-1001 '), 'VP-1001');
});

test('T05 ohne Preisspalte: Preis nicht geprueft, oben sichtbar', () => {
  const r = lies('T05_ohne_preis.csv');
  assert.deepEqual(r.fehlend, ['preis']);
  assert.match(r.info, /ohne Spalte Preis - Preis nicht geprüft$/);
  assert.ok(r.artikel.every((a) => a.preis === null));
});

test('T06 zwei Blaetter: das erste mit erkennbarer Kopfzeile, im Ergebnis genannt', () => {
  const r = lies('T06_zwei_blaetter.xlsx');
  assert.equal(r.blatt, 'Artikel');
  assert.equal(r.blaetter, 2);
  assert.match(r.info, /^Blatt Artikel \(von 2\), Kopfzeile 1/);
  assert.deepEqual(nummern(r), DEMO);
});

test('T07 doppelte Nummern: mit unterschiedlichen Angaben gemeldet, gleiche Angaben ohne Folge', () => {
  const r = lies('T07_doppelt.csv');
  assert.deepEqual(r.doppelt, [{ artikelnummer: 'VP-1001', zeilen: [2, 9] }]);
  assert.match(r.info, /1 Artikelnummer mehrfach mit unterschiedlichen Angaben \(VP-1001 Zeilen 2\/9\)/);
});

test('T08 ohne Artikelnummer: kein Abbruch, Meldung mit den gefundenen Spalten', () => {
  const r = lies('T08_ohne_artikelnummer.csv');
  assert.equal(r.artikel.length, 0);
  assert.equal(r.meldung, 'Artikelliste nicht verwendbar - keine Spalte für die Artikelnummer erkannt (gefundene Spalten in Zeile 1 ' +
    'sind Code, Text, ME, VK). Erwartet wird eine Spalte wie Artikelnummer, Art.-Nr., Artikel-Nr., Nummer, Item oder SKU.');
});

test('T09 altes Excel (XLS): xlwt und SheetJS ergeben dieselbe Liste; Preiseinheit 100 -> Preis je Stueck', () => {
  const a = lies('T09_xls_alt_xlwt.xls');
  const b = lies('T09_xls_alt_sheetjs.xls');
  assert.equal(a.format, 'xls');
  assert.deepEqual(a.spalten, { artikelnummer: 'Artikelnummer', bezeichnung: 'Bezeichnung', einheit: 'Einheit', preis: 'Preis', preiseinheit: 'PE' });
  assert.deepEqual(a.artikel, b.artikel);
  assert.equal(a.artikel[0].preis, 0.48, '48,00 je 100');
  assert.equal(a.artikel[4].bezeichnung, 'Versandtasche DIN A4, selbstklebend, 100 Stück');
});

test('XLS mit Texten ueber mehrere CONTINUE-Saetze, Zahlen als RK und Zahlenformat 000000', () => {
  const r = lies('continue_xlwt.xls');
  assert.equal(r.artikel.length, 400);
  assert.equal(r.artikel[0].artikelnummer, '000001');
  assert.equal(r.artikel[399].artikelnummer, '000400');
  assert.equal(r.artikel[399].bezeichnung, 'Testartikel 400 – Bezeichnung mit Umlauten äöüß und € ' + 'abc'.repeat(400 % 29));
  assert.equal(r.artikel[48].preis, 61.25);
  assert.equal(r.artikel[49].preis, 0.625, '62,50 je 100');
});

test('T10 ohne Einheit; T12 zwei Spalten fuer die Artikelnummer: Meldung; T13 Tabulator, BOM, Titelzeile', () => {
  const t10 = lies('T10_ohne_einheit.csv');
  assert.deepEqual(t10.fehlend, ['einheit']);
  assert.match(t10.info, /ohne Spalte Einheit - Einheit nicht geprüft/);
  const t12 = lies('T12_zwei_nummernspalten.csv');
  assert.match(t12.meldung, /^Artikelliste nicht verwendbar - Spalte für die Artikelnummer nicht eindeutig \(Artikelnummer, Art\.-Nr\.;/);
  const t13 = lies('T13_tab_bom.csv');
  assert.equal(t13.kopfzeile, 2);
  assert.equal(t13.spalten.preis, 'Preis netto');
  assert.deepEqual(nummern(t13), DEMO);
  assert.equal(t13.artikel[6].preis, 8.4);
});

test('Zuordnung: stark schlaegt schwach, zwei schwache oder zwei Preise sind nicht eindeutig', () => {
  assert.equal(csv('Nummer;Artikelnummer;ME\n1;VP-1;Stk\n').spalten.artikelnummer, 'Artikelnummer');
  assert.match(csv('Item;SKU;ME\nA;B;Stk\n').meldung, /nicht eindeutig \(Item, SKU;/);
  const zwei = csv('Artikelnummer;VK;Listenpreis\nVP-1;1,00;1,20\n');
  assert.deepEqual(zwei.mehrdeutig, { preis: ['VK', 'Listenpreis'] });
  assert.equal(zwei.spalten.preis, undefined);
  assert.match(zwei.info, /Preis nicht eindeutig \(VK, Listenpreis\) - nicht geprüft/);
  assert.equal(zwei.artikel[0].preis, null);
});

test('CSV: Felder ueber mehrere Zeilen, doppelte Anfuehrungszeichen, CRLF, leere Zeilen, wiederholter Kopf', () => {
  const r = csv('Artikelnummer;Bezeichnung;Einheit\r\n"VP-1";"Karton ""gross""\r\nzweite Zeile";Stk\r\n\r\n;ohne Nummer;Stk\r\n' +
    'Artikelnummer;Bezeichnung;Einheit\r\nVP-2;Band;Rolle\r\n');
  assert.deepEqual(nummern(r), ['VP-1', 'VP-2']);
  assert.equal(r.artikel[0].bezeichnung, 'Karton "gross"\r\nzweite Zeile');
  assert.equal(r.artikel[1].zeile, 6);
  assert.equal(li.liTrenner('a,b;c\nx;y;z\n1;2;3'), ';');
  assert.equal(li.liTrenner('Titel, Stand 2026\nA\tB\tC\n1\t2\t3'), '\t');
});

test('UTF-16 mit BOM und UTF-8 mit BOM werden gelesen', () => {
  const t = 'Art.-Nr.;ME\nVP-1;Stück\n';
  assert.equal(li.liLesen(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')]), 'l.csv').artikel[0].einheit, 'Stück');
  assert.equal(li.liLesen(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(t)]), 'l.csv').kodierung, 'UTF-8');
});

test('nie ein Abbruch: leere, beschaedigte oder falsche Dateien ergeben eine Meldung', () => {
  assert.match(csv('').meldung, /keine Spalte für die Artikelnummer erkannt, die Datei ist leer/);
  assert.match(li.liLesen(Buffer.from('PK\u0003\u0004kaputt'), 'l.xlsx').meldung, /^Artikelliste nicht lesbar \(XLSX beschaedigt/);
  assert.match(li.liLesen(Buffer.from('Artikelnummer;ME\n'), 'l.xlsx').meldung, /Inhalt passt nicht zur Endung \.xlsx/);
  assert.match(li.liLesen(Buffer.from('%PDF-1.4\n\u0000\u0001'), 'l.csv').meldung, /keine Textdatei/);
  assert.match(li.liLesen(Buffer.from('Artikelnummer;ME\n;Stk\n'), 'l.csv').meldung, /unter der Kopfzeile \(Zeile 1\) steht keine Artikelnummer/);
  const ole = Buffer.alloc(1024);
  ole.writeUInt32LE(0xe011cfd0, 0);
  ole.writeUInt32LE(0xe11ab1a1, 4);
  assert.match(li.liLesen(ole, 'l.xls').meldung, /^Artikelliste nicht lesbar/);
});

test('XLSX mit Deflate: der eigene ZIP-Leser packt aus, was zlib gepackt hat (wie Excel), auch gespeicherte Eintraege', () => {
  // XLSX von excel.js (Methode 0) und dieselbe Datei mit Deflate neu verpackt
  const datei = xl.xlDatei([{ A: 'Kunde', B: '', C: 'Bestelldatum', D: '', E: 'Wunschliefertermin', F: '' }, {},
    { A: 'Pos', B: 'Artikelnummer', C: 'Bezeichnung', D: 'Menge', E: 'Einheit', F: 'Preis', G: 'Status', H: 'Grund' },
    { A: 1, B: 'VP-1001', C: 'Karton', D: 5, E: 'Stk', F: 0.48, G: 'OK', H: '' }]);
  const z = li.liZip(datei);
  const teile = z.namen.map((n) => ({ n, d: z.lesen(n) }));
  const neu = [];
  const zentral = [];
  let pos = 0;
  for (const { n, d } of teile) {
    const gepackt = zlib.deflateRawSync(d);
    const name = Buffer.from(n);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0); lokal.writeUInt16LE(8, 8); lokal.writeUInt32LE(gepackt.length, 18);
    lokal.writeUInt32LE(d.length, 22); lokal.writeUInt16LE(name.length, 26);
    neu.push(lokal, name, gepackt);
    const zz = Buffer.alloc(46);
    zz.writeUInt32LE(0x02014b50, 0); zz.writeUInt16LE(8, 10); zz.writeUInt32LE(gepackt.length, 20); zz.writeUInt32LE(d.length, 24);
    zz.writeUInt16LE(name.length, 28); zz.writeUInt32LE(pos, 42);
    zentral.push(zz, name);
    pos += 30 + name.length + gepackt.length;
  }
  const groesse = zentral.reduce((s, b) => s + b.length, 0);
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0); ende.writeUInt16LE(teile.length, 8); ende.writeUInt16LE(teile.length, 10);
  ende.writeUInt32LE(groesse, 12); ende.writeUInt32LE(pos, 16);
  const xlsx = Buffer.concat([...neu, ...zentral, ende]);
  for (const b of [datei, xlsx]) {
    const r = li.liLesen(b, 'ergebnis.xlsx');
    assert.equal(r.kopfzeile, 5);
    assert.deepEqual(r.spalten, { artikelnummer: 'Artikelnummer', bezeichnung: 'Bezeichnung', einheit: 'Einheit', preis: 'Preis' });
    assert.deepEqual(r.artikel, [{ artikelnummer: 'VP-1001', bezeichnung: 'Karton', einheit: 'Stk', preis: 0.48, zeile: 6 }]);
  }
});

test('10.000 Zeilen CSV: gelesen in unter 2 s', () => {
  const t = 'Artikelnummer;Bezeichnung;Einheit;Preis\n' + Array.from({ length: 10000 }, (_, i) => `FL-${i};Artikel ${i};Stk;${i % 90},50`).join('\n');
  const t0 = Date.now();
  const r = csv(t);
  assert.equal(r.artikel.length, 10000);
  assert.equal(r.artikel[9999].preis, 9.5);
  assert.ok(Date.now() - t0 < 2000, 'Dauer ' + (Date.now() - t0) + ' ms');
});
