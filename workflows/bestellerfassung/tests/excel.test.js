'use strict';
// excel.js: Zeilen aus ergZeilen -> formatierte XLSX. Gelesen wird die erzeugte Datei selbst (hilfen.liesXlsx), nicht das
// Blattmodell - geprueft ist, was in Excel ankommt. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const xl = require('../kern/excel.js');
const er = require('../kern/ergebnis.js');
const { liesXlsx } = require('./hilfen.js');

const GRAU = 'FFD9D9D9';
const HELLORANGE = 'FFFDF1E7';
const EURO = '#,##0.00\\ "€"';
const pos = (o) => Object.assign({ artikelnummer: 'VP-1001', bezeichnung: 'Faltkarton', menge: 500, einheit: 'Stk', einzelpreis: 0.48, sicher: true, grund: 'eindeutig' }, o);
const zeilen = (positionen, kopf) => er.ergZeilen(Object.assign({ kunde: 'Kunde Beispiel 01', bestelldatum: '01.12.2026', wunschliefertermin: '14.12.2026', positionen }, kopf), null);
const datei = (positionen, kopf) => liesXlsx(xl.xlDatei(zeilen(positionen, kopf)));
const serie = (j, m, t) => (Date.UTC(j, m - 1, t) - Date.UTC(1899, 11, 30)) / 86400000;

test('Kopf in Zeilen 1-3: Beschriftung fett in A, Wert in C, Zeile 4 leer', () => {
  const x = datei([pos({})]);
  assert.deepEqual(['A1', 'A2', 'A3'].map((r) => [x.zellen[r].wert, x.zellen[r].stil.fett]), [['Kunde', true], ['Bestelldatum', true], ['Wunschliefertermin', true]]);
  assert.equal(x.zellen.C1.wert, 'Kunde Beispiel 01');
  assert.equal(x.zellen.C1.stil.fett, false);
  for (const r of ['B1', 'B2', 'B3', 'D1', 'A4', 'C4']) assert.equal(x.zellen[r], undefined, r);
  assert.match(x.blatt, /<mergeCells count="3"><mergeCell ref="A1:B1"\/><mergeCell ref="A2:B2"\/><mergeCell ref="A3:B3"\/><\/mergeCells>/);
});

test('Kopf: Daten als echtes Excel-Datum mit Format TT.MM.JJJJ', () => {
  const x = datei([pos({})]);
  assert.deepEqual([x.zellen.C2.wert, x.zellen.C2.stil.format], [serie(2026, 12, 1), 'dd.mm.yyyy']);
  assert.deepEqual([x.zellen.C3.wert, x.zellen.C3.stil.format], [serie(2026, 12, 14), 'dd.mm.yyyy']);
});

test('Kopf: was kein Datum ist, bleibt Text (Kalenderwoche, leer)', () => {
  const x = datei([pos({})], { wunschliefertermin: 'KW 51/2026', bestelldatum: '' });
  assert.deepEqual([x.zellen.C3.wert, x.zellen.C3.stil.format], ['KW 51/2026', '']);
  assert.equal(x.zellen.C2.wert, '');
});

test('xlDatum: TT.MM.JJJJ und JJJJ-MM-TT als Seriennummer, unmoegliches oder anderes Datum null', () => {
  assert.equal(xl.xlDatum('24.11.2026'), serie(2026, 11, 24));
  assert.equal(xl.xlDatum('2026-11-24'), serie(2026, 11, 24));
  assert.equal(xl.xlDatum(' 1.3.2027 '), serie(2027, 3, 1));
  for (const v of ['31.02.2026', 'KW 51', '24.11.26', '', null]) assert.equal(xl.xlDatum(v), null, String(v));
});

test('Tabellenkopf in Zeile 5: Spaltennamen, fett auf Grau', () => {
  const x = datei([pos({})]);
  assert.equal(xl.XL_KOPFZEILE, 5);
  assert.deepEqual('ABCDEFGH'.split('').map((s) => x.zellen[s + '5'].wert), ['Pos', 'Artikelnummer', 'Bezeichnung', 'Menge', 'Einheit', 'Preis', 'Status', 'Grund']);
  for (const s of 'ABCDEFGH') assert.deepEqual([x.zellen[s + '5'].stil.fett, x.zellen[s + '5'].stil.fuell], [true, GRAU], s);
});

test('Tabellenkopf fixiert und beim Druck auf jeder Seite wiederholt', () => {
  const x = datei([pos({})]);
  assert.match(x.blatt, /<pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"\/>/);
  assert.match(x.arbeitsmappe, /<definedName name="_xlnm.Print_Titles" localSheetId="0">Bestellung!\$5:\$5<\/definedName>/);
});

test('Positionsspalten A-H unveraendert: Werte wie aus ergZeilen, Zahlen bleiben Zahlen', () => {
  const z = zeilen([pos({}), pos({ artikelnummer: 'VP-3050', menge: 4, einzelpreis: 24.9, sicher: true }), pos({ menge: null, einzelpreis: null, sicher: false, grund: 'Menge fehlt' })],
    { kunde: 'K' });
  const x = liesXlsx(xl.xlDatei(z));
  z.slice(3).forEach((r, i) => {
    const nr = 6 + i;
    assert.deepEqual('ABCDEFGH'.split('').map((s) => x.zellen[s + nr].wert), 'ABCDEFGH'.split('').map((s) => r[s]), 'Zeile ' + nr);
  });
  assert.equal(typeof x.zellen.A6.wert, 'number');
  assert.equal(typeof x.zellen.D6.wert, 'number');
  assert.match(x.blatt, /<dimension ref="A1:H8"\/>/);
});

test('Preis im Euro-Format, als Zahl; ohne Preis bleibt die Zelle leer', () => {
  const x = datei([pos({ einzelpreis: 1234.5 }), pos({ einzelpreis: null })]);
  assert.deepEqual([x.zellen.F6.wert, x.zellen.F6.stil.format], [1234.5, EURO]);
  assert.equal(x.zellen.F7.wert, '');
});

test('PRUEFEN-Zeile hellorange, OK-Zeile ohne Fuellung', () => {
  const x = datei([pos({}), pos({ artikelnummer: 'VP-9', sicher: false, grund: 'unklar' })]);
  for (const s of 'ABCDEFH') {
    assert.equal(x.zellen[s + '6'].stil.fuell, '', 'OK ' + s);
    assert.equal(x.zellen[s + '7'].stil.fuell, HELLORANGE, 'PRUEFEN ' + s);
  }
});

test('Status: OK gruen, PRUEFEN orange, beide fett', () => {
  const x = datei([pos({}), pos({ sicher: false })]);
  assert.deepEqual([x.zellen.G6.wert, x.zellen.G6.stil.fuell, x.zellen.G6.stil.schrift, x.zellen.G6.stil.fett], ['OK', 'FFC6EFCE', 'FF006100', true]);
  assert.deepEqual([x.zellen.G7.wert, x.zellen.G7.stil.fuell, x.zellen.G7.stil.schrift, x.zellen.G7.stil.fett], ['PRÜFEN', 'FFF4B183', 'FF843C0C', true]);
});

test('Spaltenbreiten in festen Grenzen, Bezeichnung und Grund breit; Umbruch erhoeht die Zeile', () => {
  const langer = 'Grund '.repeat(40).trim();
  const x = datei([pos({ sicher: false, grund: langer })]);
  const breite = Object.fromEntries([...x.blatt.matchAll(/<col min="(\d)" max="\d" width="([\d.]+)"/g)].map((m) => ['ABCDEFGH'[Number(m[1]) - 1], Number(m[2])]));
  assert.ok(breite.C >= 30 && breite.C <= 44 && breite.H >= 36 && breite.H <= 60, JSON.stringify(breite));
  assert.ok(breite.A <= 8 && breite.D <= 12, JSON.stringify(breite));
  const ht = Number(/<row r="6" ht="(\d+)" customHeight="1">/.exec(x.blatt)[1]);
  assert.ok(ht > 15);
  assert.equal(xl.xlUmbruchZeilen('a b c', 100), 1);
  assert.equal(xl.xlUmbruchZeilen('aaaa bbbb', 6), 2);
  assert.equal(xl.xlUmbruchZeilen('x\ny', 50), 2);
});

test('Druck: A4 quer, eine Seite breit, Seitenzahl in der Fusszeile', () => {
  const x = datei([pos({})]);
  assert.match(x.blatt, /<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"\/>/);
  assert.match(x.blatt, /<oddFooter>&amp;RSeite &amp;P von &amp;N<\/oddFooter>/);
});

test('Sonderzeichen werden maskiert, Steuerzeichen und die Nichtzeichen U+FFFE und U+FFFF entfernt', () => {
  const x = datei([pos({ bezeichnung: 'Rohr <3/4"> & Muffe\u0007', grund: 'A\uFFFEB\uFFFFC' })]);
  assert.equal(x.zellen.C6.wert, 'Rohr <3/4"> & Muffe');
  assert.equal(x.zellen.H6.wert, 'ABC');
  assert.match(x.dateien['xl/sharedStrings.xml'], /Rohr &lt;3\/4&quot;&gt; &amp; Muffe</);
});

test('Falscher Aufbau bricht ab, Fehlertext ohne ": "', () => {
  for (const z of [[], null, [{ A: 'x' }, {}, { A: 'Pos' }], [{ A: 'Kunde' }, {}, { A: 'Position' }]]) {
    assert.throws(() => xl.xlDatei(z), { message: 'Zeilen nicht im erwarteten Aufbau - Kopfblock oder Tabellenkopf fehlt' });
  }
});

test('Datei: gleiche Eingabe, gleiche Bytes; ZIP ohne Kompression mit richtiger CRC; Name und Typ fest', () => {
  const z = zeilen([pos({})]);
  assert.deepEqual(xl.xlDatei(z), xl.xlDatei(z));
  assert.equal(xl.xlCrc32(Buffer.from('The quick brown fox jumps over the lazy dog')), 0x414fa339);
  const b = xl.xlDatei(z);
  let p = 0;
  let n = 0;
  while (b.readUInt32LE(p) === 0x04034b50) {
    const groesse = b.readUInt32LE(p + 18);
    const start = p + 30 + b.readUInt16LE(p + 26) + b.readUInt16LE(p + 28);
    assert.equal(b.readUInt32LE(p + 14), xl.xlCrc32(b.subarray(start, start + groesse)));
    p = start + groesse;
    n++;
  }
  assert.equal(n, 7);
  assert.equal(xl.XL_DATEINAME, 'Bestellung erfasst.xlsx');
  assert.equal(xl.XL_MIME, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});

// Seit 08.12.2026: Hinweis aus pruefung.js (Kopfzeile G = 'Hinweis', H = Text) in Zeile 4; ohne Hinweis bleibt alles wie vorher.
test('Hinweis in Zeile 4: Beschriftung fett ueber A:B, Text fett und orange ab C; Stil nur bei Bedarf', () => {
  const z = zeilen([pos({})]);
  z[0] = Object.assign({}, z[0], { G: 'Hinweis', H: 'Möglicherweise unvollständig - gelesen 1 von 2 Seiten' });
  const x = liesXlsx(xl.xlDatei(z));
  assert.equal(x.zellen.A4.wert, 'Hinweis');
  assert.equal(x.zellen.A4.stil.fett, true);
  assert.equal(x.zellen.C4.wert, 'Möglicherweise unvollständig - gelesen 1 von 2 Seiten');
  assert.equal(x.zellen.C4.stil.fett, true);
  assert.equal(x.zellen.C4.stil.schrift, 'FF843C0C');
  assert.match(x.blatt, /<mergeCell ref="A4:B4"\/>/);
  assert.equal(x.zellen.A5.wert, 'Pos', 'Tabellenkopf bleibt in Zeile 5');
  const ohne = xl.xlDatei(zeilen([pos({})]));
  const leer = zeilen([pos({})]);
  leer[0] = Object.assign({}, leer[0], { G: 'Hinweis', H: '  ' });
  assert.ok(xl.xlDatei(leer).equals(ohne), 'leerer Hinweis: Datei byte-gleich wie ohne');
  assert.ok(!liesXlsx(ohne).stile.some((s) => s.schrift === 'FF843C0C' && !s.fuell), 'ohne Hinweis kein zusaetzlicher Stil');
});

test('Infozeile Artikelliste (I): Zeile 5, Tabellenkopf in Zeile 6, fixiert und Drucktitel dort; ohne I unveraendert', () => {
  const kopf = { A: 'Kunde', B: 'Kunde Beispiel 01', C: 'Bestelldatum', D: '01.12.2026', E: 'Wunschliefertermin', F: '14.12.2026' };
  const rest = [{}, { A: 'Pos', B: 'Artikelnummer', C: 'Bezeichnung', D: 'Menge', E: 'Einheit', F: 'Preis', G: 'Status', H: 'Grund' },
    { A: 1, B: 'VP-1001', C: 'Faltkarton', D: 500, E: 'Stk', F: 0.48, G: 'OK', H: 'eindeutig' }];
  const ohne = xl.xlBlatt([kopf, ...rest]);
  assert.equal(ohne.kopfzeile, 5);
  const mit = xl.xlBlatt([Object.assign({}, kopf, { I: 'Blatt Artikel, Kopfzeile 4, 7 Artikel' }), ...rest]);
  assert.equal(mit.kopfzeile, 6);
  assert.equal(mit.zellen[4][0].v, 'Artikelliste');
  assert.equal(mit.zellen[4][2].v, 'Blatt Artikel, Kopfzeile 4, 7 Artikel');
  assert.equal(mit.zellen[5][1].v, 'Artikelnummer');
  assert.ok(mit.verbunden.includes('A5:B5'));
  const datei = xl.xlDatei([Object.assign({}, kopf, { I: 'Blatt Artikel' }), ...rest]).toString('latin1');
  assert.ok(datei.includes('<pane ySplit="6" topLeftCell="A7"'));
  assert.ok(datei.includes('Bestellung!$6:$6'));
  assert.ok(!xl.xlDatei([kopf, ...rest]).toString('latin1').includes('Artikelliste'));
});
