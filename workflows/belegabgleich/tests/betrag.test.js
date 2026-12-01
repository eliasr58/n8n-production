'use strict';
// betrag.js - Regel 1: Betraege exakt, nie Gleitkomma; Summen in ganzen Cent. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const bt = require('../kern/betrag.js');

const de = bt.btAusDe;
const z = bt.btAusZahl;
const eq = (a, b) => assert.equal(bt.btVergleich(a, b), 0, JSON.stringify([String(a.z), String(a.n), String(b.z), String(b.n)]));

test('Regel 1: deutsches Format exakt eingelesen, mit und ohne Tausenderpunkte', () => {
  eq(de('0,0340'), bt.btNeu(34n, 1000n));
  eq(de('1.234,56'), bt.btNeu(123456n, 100n));
  eq(de('538,50'), bt.btNeu(1077n, 2n));
  eq(de('12'), bt.btAusGanz(12));
  eq(de('-6,40'), bt.btNeu(-32n, 5n));
});

test('Regel 1: unlesbares deutsches Format ergibt null', () => {
  for (const s of ['', '1,2,3', '12.34', '1.23,4', 'abc', '1,', ',5', null, undefined]) assert.equal(de(s), null, String(s));
});

test('Regel 1: Zahlen aus JSON ueber ihre Textform, nicht als Gleitkomma - 0,1 + 0,2 ist genau 0,3', () => {
  eq(bt.btPlus(z(0.1), z(0.2)), z(0.3));
  assert.notEqual(0.1 + 0.2, 0.3);
  eq(z(0.0332), bt.btNeu(332n, 10000n));
  eq(z(1e-7), bt.btNeu(1n, 10000000n));
  eq(z(2.5e3), bt.btAusGanz(2500));
  for (const v of [NaN, Infinity, '0.1', null, undefined, true]) assert.equal(z(v), null, String(v));
});

test('Regel 1: Teilen ohne Rest - Preis je 100 und ein Drittel bleiben exakt, gerundet wird erst am Ende', () => {
  eq(bt.btTeile(de('3,32'), bt.btAusGanz(100)), de('0,0332'));
  const drittel = bt.btTeile(bt.btAusGanz(1), bt.btAusGanz(3));
  eq(bt.btMal(drittel, bt.btAusGanz(3)), bt.btAusGanz(1));
  assert.equal(bt.btCent(bt.btMal(drittel, bt.btAusGanz(1))), 33n);
  assert.throws(() => bt.btTeile(bt.btAusGanz(1), bt.btAusGanz(0)), { message: 'Teilen durch 0' });
});

test('Regel 1: Runden auf ganze Cent kaufmaennisch, ein halber Cent weg von null', () => {
  assert.equal(bt.btCent(de('7,125')), 713n);
  assert.equal(bt.btCent(de('7,1249')), 712n);
  assert.equal(bt.btCent(de('-7,125')), -713n);
  assert.equal(bt.btCent(bt.btMal(de('750'), de('0,0095'))), 713n);
});

test('btText und btKurz: deutsches Format, feste oder noetige Stellen', () => {
  assert.equal(bt.btText(de('0,0332'), 4), '0,0332');
  assert.equal(bt.btText(de('6,5'), 2), '6,50');
  assert.equal(bt.btText(de('-0,005'), 2), '-0,01');
  assert.equal(bt.btText(de('12'), 0), '12');
  assert.equal(bt.btKurz(de('12')), '12');
  assert.equal(bt.btKurz(de('12,50')), '12,5');
});

test('Regel 5: Preis-Toleranz 0,5 % - genau auf der Grenze keine Abweichung, knapp darueber eine', () => {
  const soll = de('100,00');
  assert.equal(bt.btUeber(soll, de('100,50'), 5), false);
  assert.equal(bt.btUeber(soll, de('99,50'), 5), false);
  assert.equal(bt.btUeber(soll, de('100,5001'), 5), true);
  assert.equal(bt.btUeber(soll, de('99,4999'), 5), true);
  assert.equal(bt.btUeber(de('0,1240'), de('0,1236'), 5), false);
  assert.equal(bt.btUeber(de('0,0340'), de('0,0332'), 5), true);
});

test('btProzent: Abweichung in Prozent mit Vorzeichen', () => {
  assert.equal(bt.btProzent(de('6,40'), de('6,59')), '+2,97 %');
  assert.equal(bt.btProzent(de('0,0340'), de('0,0332')), '-2,35 %');
  assert.equal(bt.btProzent(de('0'), de('1')), '');
});
