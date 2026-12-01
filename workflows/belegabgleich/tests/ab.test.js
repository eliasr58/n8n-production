'use strict';
// ab.js - Regel 3: nachrechnen statt glauben. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const ab = require('../kern/ab.js');
const bt = require('../kern/betrag.js');
const { epos, erfassung } = require('./hilfen.js');

const nach = (positionen, o) => ab.abNachrechnen(ab.abLesen(erfassung(positionen, o)));

test('abLesen: Werte exakt, Preis je Einheit aus Preis und Preiseinheit, Termin gelesen', () => {
  const a = ab.abLesen(erfassung([epos({ einzelpreis: 3.32, preis_je: 100, liefertermin: 'Fr 13.11.2026' })], { nettosumme: 16.6 }));
  const p = a.positionen[0];
  assert.equal(bt.btText(p.preis, 4), '0,0332');
  assert.equal(p.termin, '2026-11-13');
  assert.equal(p.zeile, 1);
  assert.equal(bt.btText(a.nettosumme, 2), '16,60');
  assert.equal(a.bestell_nr, 'B-26-0412');
});

test('abLesen: Preiseinheit fehlt gilt als 1; ungueltige Preiseinheit ergibt keinen Preis', () => {
  assert.equal(bt.btText(ab.abLesen(erfassung([epos({ preis_je: null })])).positionen[0].preis, 2), '0,12');
  for (const je of [0, -1, 2.5]) assert.equal(ab.abLesen(erfassung([epos({ preis_je: je })])).positionen[0].preis, null, String(je));
});

test('Regel 3: geht auf - Positionssumme und Nettosumme stimmen', () => {
  assert.deepEqual(nach([epos({}), epos({ artikelnummer: 'BG-2', menge: 20, einzelpreis: 3.9, positionssumme: 78 })], { nettosumme: 138 }), []);
});

test('Regel 3: Positionssumme falsch - Abbruchgrund mit Zeile und beiden Betraegen', () => {
  assert.deepEqual(nach([epos({ positionssumme: 66 })], { nettosumme: 60 }), ['Zeile 1 (BG-1001) Menge x Einzelpreis ergibt 60,00, die AB nennt 66,00']);
});

test('Regel 3: Nettosumme falsch - Abbruchgrund mit beiden Summen', () => {
  assert.deepEqual(nach([epos({}), epos({ artikelnummer: 'BG-2', positionssumme: 60 })], { nettosumme: 119.99 }), ['Summe der Positionen 120,00, Nettosumme der AB 119,99']);
});

test('Regel 3: Nettosumme fehlt - nicht nachrechenbar', () => {
  assert.deepEqual(nach([epos({})], { nettosumme: null }), ['Nettosumme fehlt, Summe nicht nachrechenbar']);
});

test('Regel 3: Menge oder Einzelpreis fehlt, Preiseinheit ungueltig - je Zeile ein Grund', () => {
  assert.deepEqual(nach([epos({ menge: null, positionssumme: null }), epos({ artikelnummer: '', einzelpreis: null, positionssumme: null }), epos({ artikelnummer: 'BG-3', preis_je: 0, positionssumme: null })], { nettosumme: 60 }),
    ['Zeile 1 (BG-1001) Menge fehlt', 'Zeile 2 Einzelpreis fehlt', 'Zeile 3 (BG-3) Preiseinheit ungueltig']);
});

test('Regel 3: Preis je 100 - Teilen ohne Rest, Summe stimmt', () => {
  assert.deepEqual(nach([epos({ menge: 2000, einzelpreis: 8.5, preis_je: 100, positionssumme: null })], { nettosumme: 170 }), []);
  assert.deepEqual(nach([epos({ menge: 2000, einzelpreis: 8.5, preis_je: 1, positionssumme: null })], { nettosumme: 170 }), ['Summe der Positionen 17000,00, Nettosumme der AB 170,00']);
});

test('Regel 3: Rabatt wird abgezogen, auch mit Rest auf den Cent', () => {
  assert.deepEqual(nach([epos({ menge: 3, einzelpreis: 10, rabatt: 10, positionssumme: 27 })], { nettosumme: 27 }), []);
  assert.deepEqual(nach([epos({ menge: 1, einzelpreis: 10, rabatt: 33.333, positionssumme: 6.67 })], { nettosumme: 6.67 }), []);
  assert.deepEqual(nach([epos({ menge: 1, einzelpreis: 10, rabatt: 120, positionssumme: null })], { nettosumme: 0 }), ['Zeile 1 (BG-1001) Rabatt ungueltig']);
});

test('Regel 3: Summe gilt exakt gerundet oder als Summe der gerundeten Positionen', () => {
  const pos = [epos({ menge: 1, einzelpreis: 0.005, positionssumme: null }), epos({ artikelnummer: 'BG-2', menge: 1, einzelpreis: 0.005, positionssumme: null })];
  assert.deepEqual(nach(pos, { nettosumme: 0.01 }), []);
  assert.deepEqual(nach(pos, { nettosumme: 0.02 }), []);
  assert.deepEqual(nach(pos, { nettosumme: 0.03 }), ['Summe der Positionen 0,01, Nettosumme der AB 0,03']);
});

test('Regel 3: AB ohne Positionen', () => {
  assert.deepEqual(nach([], { nettosumme: 0 }), ['AB ohne Positionen']);
});
