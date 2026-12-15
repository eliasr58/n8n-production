'use strict';
// streuung.js: hoechstens n Stuecke je Dokument, Reihenfolge bleibt, dann die besten k.
const test = require('node:test');
const assert = require('node:assert/strict');
const st = require('../kern/streuung.js');

const t = (dokument, nr) => ({ dokument, stueck: dokument + '-' + nr });
const liste = [t('A', 1), t('A', 2), t('A', 3), t('B', 1), t('A', 4), t('C', 1), t('B', 2), t('B', 3), t('D', 1)];

test('stVerteile: hoechstens 2 je Dokument, die ersten 5, Reihenfolge der Kandidaten', () => {
  assert.deepEqual(st.stVerteile(liste, { proDokument: 2, anzahl: 5 }).map((x) => x.stueck), ['A-1', 'A-2', 'B-1', 'C-1', 'B-2']);
});

test('stVerteile: anzahl 8 und proDokument 0 (ohne Grenze)', () => {
  assert.deepEqual(st.stVerteile(liste, { proDokument: 2, anzahl: 8 }).map((x) => x.stueck), ['A-1', 'A-2', 'B-1', 'C-1', 'B-2', 'D-1']);
  assert.deepEqual(st.stVerteile(liste, { proDokument: 0, anzahl: 5 }).map((x) => x.stueck), ['A-1', 'A-2', 'A-3', 'B-1', 'A-4']);
});

test('stVerteile: Standard 2 je Dokument, 5 Stuecke; unlesbare Einstellung wirft; Unsinn wird uebersprungen', () => {
  assert.equal(st.stVerteile(liste).length, 5);
  assert.deepEqual(st.stVerteile([null, { x: 1 }, t('A', 1)]).map((x) => x.stueck), ['A-1']);
  assert.deepEqual(st.stVerteile(null), []);
  for (const o of [{ proDokument: -1 }, { anzahl: 0 }, { proDokument: 1.5 }]) assert.throws(() => st.stVerteile(liste, o), /Streuung unlesbar/);
});
