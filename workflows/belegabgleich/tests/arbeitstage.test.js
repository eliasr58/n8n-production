'use strict';
// arbeitstage.js - Regel 5 (Termin): Arbeitstage Mo-Fr ohne Feiertage des Bundeslands. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const at = require('../kern/arbeitstage.js');

test('Ostersonntag fuer mehrere Jahre', () => {
  assert.deepEqual(['2026', '2027', '2028', '2030'].map((j) => at.atIso(at.atOstersonntag(Number(j)))), ['2026-04-05', '2027-03-28', '2028-04-16', '2030-04-21']);
});

test('Feiertage Bayern 2026: bundesweite und bayerische, mit Mariae Himmelfahrt, ohne Augsburger Friedensfest', () => {
  const f = at.atFeiertage(2026, 'BY');
  for (const d of ['2026-01-01', '2026-01-06', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14', '2026-05-25', '2026-06-04', '2026-08-15', '2026-10-03', '2026-11-01', '2026-12-25', '2026-12-26']) {
    assert.ok(f.has(d), d);
  }
  assert.equal(f.size, 13);
  assert.ok(!f.has('2026-08-08'));
  assert.ok(!f.has('2026-10-31'));
  assert.ok(!f.has('2026-12-24'));
});

test('Bundesland als Parameter: andere Laender andere Feiertage, unbekanntes Land bricht ab', () => {
  assert.ok(at.atFeiertage(2026, 'NI').has('2026-10-31'));
  assert.ok(!at.atFeiertage(2026, 'NI').has('2026-01-06'));
  assert.ok(at.atFeiertage(2026, 'SN').has('2026-11-18'));
  assert.ok(at.atFeiertage(2026, 'BE').has('2026-03-08'));
  assert.throws(() => at.atFeiertage(2026, 'XX'), { message: 'Bundesland unbekannt - XX' });
});

test('Arbeitstag: Wochenende und Feiertag zaehlen nicht, Heiligabend schon', () => {
  assert.equal(at.atArbeitstag('2026-12-24', 'BY'), true);
  assert.equal(at.atArbeitstag('2026-12-25', 'BY'), false);
  assert.equal(at.atArbeitstag('2026-12-26', 'BY'), false);
  assert.equal(at.atArbeitstag('2026-11-14', 'BY'), false);
  assert.equal(at.atArbeitstag('2027-01-06', 'BY'), false);
  assert.equal(at.atArbeitstag('2027-01-06', 'NW'), true);
});

test('Abstand: Arbeitstage nach dem frueheren bis einschliesslich zum spaeteren Datum, Richtung egal', () => {
  assert.equal(at.atAbstand('2026-11-13', '2026-11-13', 'BY'), 0);
  assert.equal(at.atAbstand('2026-11-13', '2026-11-16', 'BY'), 1);
  assert.equal(at.atAbstand('2026-11-16', '2026-11-13', 'BY'), 1);
  assert.equal(at.atAbstand('2026-11-13', '2026-11-19', 'BY'), 4);
  assert.equal(at.atAbstand('2026-12-04', '2026-12-01', 'BY'), 3);
});

test('Feiertage Bayern machen den Unterschied: Weihnachten und Heilige Drei Koenige', () => {
  assert.equal(at.atAbstand('2026-12-23', '2026-12-28', 'BY'), 2);
  assert.equal(at.atAbstand('2027-01-04', '2027-01-07', 'BY'), 2);
  assert.equal(at.atAbstand('2027-01-04', '2027-01-07', 'NW'), 3);
  assert.equal(at.atAbstand('2026-08-14', '2026-08-17', 'BY'), 1);
  assert.equal(at.atAbstand('2026-10-30', '2026-11-03', 'BY'), 2);
  assert.equal(at.atAbstand('2026-10-30', '2026-11-03', 'NW'), 2);
  assert.equal(at.atAbstand('2026-10-30', '2026-11-03', 'NI'), 2);
});

test('Datum lesen: die Formate der Belege, mit Wochentag, zweistellige Jahre', () => {
  for (const [s, iso] of [['13.11.2026', '2026-11-13'], ['5.1.2027', '2027-01-05'], ['13.11.26', '2026-11-13'], ['Fr 13.11.2026', '2026-11-13'],
    ['2026-11-13', '2026-11-13'], ['13. November 2026', '2026-11-13'], ['1. März 2027', '2027-03-01'], ['Liefertermin 04.12.2026.', '2026-12-04']]) {
    assert.equal(at.atDatum(s), iso, s);
  }
});

test('Datum lesen: kein, unmoegliches oder mehr als ein Datum ergibt null', () => {
  for (const s of ['', null, 'KW 51/2026', '31.02.2026', '13.13.2026', '01.12.2026 bis 04.12.2026', '13.11.']) assert.equal(at.atDatum(s), null, String(s));
});

test('atDeutsch', () => {
  assert.equal(at.atDeutsch('2026-12-04'), '04.12.2026');
  assert.equal(at.atDeutsch(null), '');
});
