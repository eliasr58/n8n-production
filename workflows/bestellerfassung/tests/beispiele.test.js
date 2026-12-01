'use strict';
// Die Beispiele aus beispiele/ durch den Kern: aufgezeichnete Antwort von Claude aus dem echten Lauf (testdaten/antwort-*.json)
// plus Beispiel-Artikelliste ergibt genau die Zeilen der echten Excel-Ausgabe (testdaten/zeilen-*.json, aus
// beispiele/ergebnis-*.xlsx gelesen; leere Zellen stehen dort als null).
const test = require('node:test');
const assert = require('node:assert/strict');
const al = require('../kern/artikelliste.js');
const er = require('../kern/ergebnis.js');
const sc = require('../kern/scan.js');
const { beispiel, testdaten } = require('./hilfen.js');

const liste = () => al.alArtikel(al.alCsvZeilen(beispiel('artikelliste.csv').toString('utf8')));
const alsExcel = (zeilen) => zeilen.map((z) => 'ABCDEFGH'.split('').map((k) => (z[k] === '' ? null : z[k])));

for (const art of ['text', 'scan']) {
  test(`Beispiel ${art}: Antwort aus dem Lauf + Artikelliste = Zeilen der Excel-Ausgabe`, () => {
    const a = testdaten(`antwort-${art}.json`);
    assert.equal(a.model, 'claude-sonnet-5-5');
    assert.deepEqual(alsExcel(er.ergZeilen(er.ergErfassung(a), liste())), testdaten(`zeilen-${art}.json`));
  });
}

test('Beispiel text: drei OK, drei PRÜFEN mit drei verschiedenen Gruenden', () => {
  const z = testdaten('zeilen-text.json').slice(3);
  assert.deepEqual(z.map((r) => r[6]), ['OK', 'OK', 'OK', 'PRÜFEN', 'PRÜFEN', 'PRÜFEN']);
  assert.equal(z[1][4], 'Stück');
  assert.ok(z[3][7].endsWith('Einheit Rolle passt nicht zur Artikelliste (Karton)'));
  assert.equal(z[4][7], 'Artikelnummer nicht in der Artikelliste');
  assert.ok(z[5][7].endsWith('; fehlt Menge'));
});

test('Beispiel scan: Kalenderwoche wörtlich, Preis leer, "St." gilt als Stk', () => {
  const z = testdaten('zeilen-scan.json');
  assert.equal(z[0][5], 'KW 51/2026');
  assert.deepEqual(z.slice(3).map((r) => [r[5], r[6]]), Array(5).fill([null, 'OK']));
  assert.equal(z[7][4], 'St.');
});

test('Beispiel scan: das eingebettete JPEG hat dieselbe Groesse wie im Lauf (jpeg_byte 221178)', () => {
  assert.equal(sc.scanJpeg(beispiel('bestellung-scan.pdf')).daten.length, 221178);
});
