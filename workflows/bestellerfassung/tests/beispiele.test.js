'use strict';
// Die Beispiele aus beispiele/ durch den Kern: aufgezeichnete Antwort von Claude aus dem echten Lauf (testdaten/antwort-*.json)
// plus Beispiel-Artikelliste ergibt genau die Zeilen, die "Ergebnis bauen" im Lauf ausgab (testdaten/zeilen-*.json), und
// excel.js baut daraus Byte fuer Byte die heruntergeladene Datei beispiele/ergebnis-*.xlsx.
const test = require('node:test');
const assert = require('node:assert/strict');
const al = require('../kern/artikelliste.js');
const er = require('../kern/ergebnis.js');
const sc = require('../kern/scan.js');
const xl = require('../kern/excel.js');
const { beispiel, testdaten, liesXlsx } = require('./hilfen.js');

const liste = () => al.alArtikel(al.alCsvZeilen(beispiel('artikelliste.csv').toString('utf8')));

for (const art of ['text', 'scan']) {
  test(`Beispiel ${art}: Antwort aus dem Lauf + Artikelliste = Zeilen aus "Ergebnis bauen"`, () => {
    const a = testdaten(`antwort-${art}.json`);
    assert.equal(a.model, 'claude-sonnet-5-5');
    assert.deepEqual(er.ergZeilen(er.ergErfassung(a), liste()), testdaten(`zeilen-${art}.json`));
  });

  test(`Beispiel ${art}: excel.js baut aus den Zeilen genau die heruntergeladene Datei`, () => {
    assert.deepEqual(xl.xlDatei(testdaten(`zeilen-${art}.json`)), beispiel(`ergebnis-${art}.xlsx`));
  });
}

test('Beispiel text: drei OK, drei PRÜFEN mit drei verschiedenen Gruenden; in der Datei ab Zeile 6', () => {
  const z = testdaten('zeilen-text.json').slice(3);
  assert.deepEqual(z.map((r) => r.G), ['OK', 'OK', 'OK', 'PRÜFEN', 'PRÜFEN', 'PRÜFEN']);
  assert.equal(z[1].E, 'Stück');
  assert.ok(z[3].H.endsWith('Einheit Rolle passt nicht zur Artikelliste (Karton)'));
  assert.equal(z[4].H, 'Artikelnummer nicht in der Artikelliste');
  assert.ok(z[5].H.endsWith('; fehlt Menge'));
  const x = liesXlsx(beispiel('ergebnis-text.xlsx'));
  assert.deepEqual([x.zellen.A1.wert, x.zellen.C1.wert, x.zellen.A5.wert, x.zellen.G9.wert, x.zellen.G11.wert], ['Kunde', 'Kunde Beispiel 01', 'Pos', 'PRÜFEN', 'PRÜFEN']);
});

test('Beispiel scan: Kalenderwoche wörtlich (Text, kein Datum), Preis leer, "St." gilt als Stk', () => {
  const z = testdaten('zeilen-scan.json');
  assert.equal(z[0].F, 'KW 51/2026');
  assert.deepEqual(z.slice(3).map((r) => [r.F, r.G]), Array(5).fill(['', 'OK']));
  assert.equal(z[7].E, 'St.');
  const x = liesXlsx(beispiel('ergebnis-scan.xlsx'));
  assert.deepEqual([x.zellen.C3.wert, x.zellen.C3.stil.format, x.zellen.C2.stil.format], ['KW 51/2026', '', 'dd.mm.yyyy']);
});

test('Beispiel scan: das eingebettete JPEG hat dieselbe Groesse wie im Lauf (jpeg_byte 221178)', () => {
  assert.equal(sc.scanJpeg(beispiel('bestellung-scan.pdf')).daten.length, 221178);
});
