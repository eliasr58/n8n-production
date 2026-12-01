'use strict';
// zuordnung.js - Regel 2: nie ueber Positionsnummer oder Preis; erst exakte Nummer, dann Ungarische Methode.
const test = require('node:test');
const assert = require('node:assert/strict');
const zu = require('../kern/zuordnung.js');
const ab = require('../kern/ab.js');
const { bpos, epos, erfassung } = require('./hilfen.js');

const ap = (...p) => ab.abLesen(erfassung(p)).positionen;
const paare = (r) => r.paare.map((x) => [x.b.pos, x.a.zeile, x.weg]);

test('Regel 2: exakte Artikelnummer zuerst, unabhaengig von der Reihenfolge', () => {
  const r = zu.zuOrdnen([bpos({ pos: '1', artikelnummer: 'A-1' }), bpos({ pos: '2', artikelnummer: 'A-2' })], ap(epos({ artikelnummer: 'A-2' }), epos({ artikelnummer: 'A-1' })));
  assert.deepEqual(paare(r), [['1', 2, 'nummer'], ['2', 1, 'nummer']]);
});

test('Regel 2: vertauschte Positionsnummern und gleicher Preis an zwei Stellen - Zuordnung nur ueber Nummer', () => {
  const b = [bpos({ pos: '1', artikelnummer: 'A-1', preis: '5,00', menge: '10', bezeichnung: 'Mutter M8' }), bpos({ pos: '2', artikelnummer: 'A-2', preis: '5,00', menge: '20', bezeichnung: 'Mutter M10' })];
  const r = zu.zuOrdnen(b, ap(epos({ artikelnummer: 'A-2', einzelpreis: 5, menge: 20, bezeichnung: 'Mutter M10' }), epos({ artikelnummer: 'A-1', einzelpreis: 5, menge: 10, bezeichnung: 'Mutter M8' })));
  assert.deepEqual(paare(r), [['1', 2, 'nummer'], ['2', 1, 'nummer']]);
});

test('Regel 2: gleicher Preis entscheidet nichts - verschiedene Nummern, Menge und Text bleiben ohne Partner', () => {
  const r = zu.zuOrdnen([bpos({ artikelnummer: 'A-1', preis: '5,00', menge: '10', bezeichnung: 'Mutter M8' })], ap(epos({ artikelnummer: 'Z-9', einzelpreis: 5, menge: 3, bezeichnung: 'Handschuh Gr. 9' })));
  assert.deepEqual([r.paare.length, r.fehlt.length, r.zusatz.length, r.unklar.length], [0, 1, 1, 0]);
});

test('Regel 2: Artikelnummer-Kern - Leerzeichen, Punkte, Bindestriche und Schreibweise egal', () => {
  assert.equal(zu.zuKern('fk 6010-03'), 'FK601003');
  assert.equal(zu.zuKern('SE.KL.2504'), 'SEKL2504');
  const r = zu.zuOrdnen([bpos({ artikelnummer: 'FK 6010-03' })], ap(epos({ artikelnummer: 'FK6010-03' })));
  assert.deepEqual(paare(r), [['1', 1, 'kern']]);
});

test('Regel 2: Ungarische Methode - doppelte Nummer, Menge und Text entscheiden ohne Reihenfolge', () => {
  const b = [bpos({ pos: '1', artikelnummer: 'A-1', menge: '10', bezeichnung: 'Schraube M8 x 40' }), bpos({ pos: '2', artikelnummer: 'A-1', menge: '30', bezeichnung: 'Schraube M8 x 60' })];
  const r = zu.zuOrdnen(b, ap(epos({ artikelnummer: 'A-1', menge: 30, bezeichnung: 'Schraube M8 x 60' }), epos({ artikelnummer: 'A-1', menge: 10, bezeichnung: 'Schraube M8 x 40' })));
  assert.deepEqual(paare(r), [['1', 2, 'kern'], ['2', 1, 'kern']]);
});

test('Regel 2: unklare Zuordnung ist PRUEFEN, nicht geraten - zwei gleich gute Moeglichkeiten', () => {
  const b = [bpos({ pos: '1', artikelnummer: 'A-1', menge: '10' }), bpos({ pos: '2', artikelnummer: 'A-1', menge: '10' })];
  const r = zu.zuOrdnen(b, ap(epos({ artikelnummer: 'A-1', menge: 10 }), epos({ artikelnummer: 'A-1', menge: 10 })));
  assert.equal(r.paare.length, 0);
  assert.deepEqual(r.unklar.map((u) => u.grund), ['mehrere gleich gute Zuordnungen', 'mehrere gleich gute Zuordnungen']);
});

test('Regel 2: Artikelnummer weicht ab, Menge und Text passen - PRUEFEN statt Paar', () => {
  const r = zu.zuOrdnen([bpos({ artikelnummer: 'A-100', menge: '12', bezeichnung: 'Kettenrad 1/2 Zoll z=19' })], ap(epos({ artikelnummer: 'A-1OO', menge: 12, bezeichnung: 'Kettenrad 1/2 Zoll z=19' })));
  assert.deepEqual([r.paare.length, r.unklar.length, r.unklar[0].grund], [0, 1, 'Artikelnummer weicht ab, zugeordnet nur über Menge und Bezeichnung']);
});

test('Regel 2: fehlt in der AB und zusaetzlich in der AB', () => {
  const r = zu.zuOrdnen([bpos({ pos: '1', artikelnummer: 'A-1' }), bpos({ pos: '2', artikelnummer: 'A-2', bezeichnung: 'Griffmulde ABS', menge: '5' })], ap(epos({ artikelnummer: 'A-1' }), epos({ artikelnummer: 'A-9', bezeichnung: 'Absperrband rot', menge: 2 })));
  assert.deepEqual([r.fehlt.map((b) => b.pos), r.zusatz.map((a) => a.artikelnummer)], [['2'], ['A-9']]);
});

test('Randfall: leere AB oder leere Bestellung', () => {
  assert.deepEqual(zu.zuOrdnen([bpos({})], []).fehlt.length, 1);
  assert.deepEqual(zu.zuOrdnen([], ap(epos({}))).zusatz.length, 1);
  assert.deepEqual(zu.zuOrdnen(null, null), { paare: [], fehlt: [], zusatz: [], unklar: [] });
});

test('Ungarische Methode: minimale Summe auch gegen die gierige Wahl', () => {
  const z = zu.zuUngarisch([[1, 2, 100], [2, 100, 100], [100, 100, 1]]);
  assert.deepEqual(z, [1, 0, 2]);
  assert.deepEqual(zu.zuUngarisch([[5]]), [0]);
});

test('Aehnlichkeit: Anteil der Woerter des kuerzeren Texts, gekuerzter Text bleibt aehnlich', () => {
  assert.equal(zu.zuAehnlich('ZYLINDERSCHRAUBE DIN 912 M8X30', 'Zylinderschraube DIN 912 M8x30 8.8 verzinkt'), 1);
  assert.equal(zu.zuAehnlich('Mutter', 'Schraube'), 0);
  assert.equal(zu.zuAehnlich('', 'x'), 0);
});
