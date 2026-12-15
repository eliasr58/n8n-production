'use strict';
// kennung.js: feste Muster fuer Maschine, Fehler-/Warncode und Teilenummer; Vorziehen und Sperre getrennt.
const test = require('node:test');
const assert = require('node:assert/strict');
const ke = require('../kern/kennung.js');

const st = (dokument, titel, text) => ({ dokument, abschnitte: ['1'], titel, text });

test('keLies: Maschine, Code, Teil in kanonischer Form, jede einmal, Reihenfolge des Auftretens', () => {
  const f = 'Die LR-FS 600 hat mit E-704 abgeschaltet, vorher W-601; Teil ET-DZ-4410 fuer die LR-FS600 und die LR-BZ?';
  assert.deepEqual(ke.keLies(f), [
    { art: 'maschine', kennung: 'LR-FS 600' }, { art: 'code', kennung: 'E-704' }, { art: 'code', kennung: 'W-601' },
    { art: 'teil', kennung: 'ET-DZ-4410' }, { art: 'maschine', kennung: 'LR-BZ' }]);
});

test('keLies: keine Kennung in Umgangssprache, Dokument-IDs, Zitaten oder Kleinschreibung', () => {
  for (const f of ['Wie viel Oel braucht die 400er?', 'Steht das in PE-21 oder [SV-02 §4]?', 'lr-dz 630 und e-704', 'PE-704', 'XE-704',
    'E-7041', 'ET-DZ-44101', '', null]) {
    assert.deepEqual(ke.keLies(f), [], String(f));
  }
});

test('keLies: "400er" an der Baureihe ergibt nur die Baureihe', () => {
  assert.deepEqual(ke.keLies('Die LR-FS 400er laeuft'), [{ art: 'maschine', kennung: 'LR-FS' }]);
});

test('keEnthalten: woertlich in Titel oder Text; Groesse passt nicht auf andere Groesse', () => {
  const s = st('SV-20', 'Wartung LR-DZ 630', 'Fehler E-704 quittieren.');
  assert.equal(ke.keEnthalten(s, 'LR-DZ 630'), true);
  assert.equal(ke.keEnthalten(s, 'LR-DZ'), true);
  assert.equal(ke.keEnthalten(s, 'E-704'), true);
  assert.equal(ke.keEnthalten(s, 'LR-DZ 400'), false);
  assert.equal(ke.keEnthalten(st('X', 'LR-DZ 6300', ''), 'LR-DZ 630'), false);
  assert.equal(ke.keEnthalten(st('X', '', 'E-7041'), 'E-704'), false);
  assert.equal(ke.keEnthalten(st('X', '', 'LR-DZ630'), 'LR-DZ 630'), true);
  assert.equal(ke.keEnthalten(st('X', '', 'LR-DZM'), 'LR-DZ'), false);
  assert.equal(ke.keEnthalten(s, 'Unsinn'), false);
});

test('keVorziehen: mehr Kennungen nach vorn, sonst stabil; ohne Kennungen unveraendert', () => {
  const a = st('A', 'Allgemein', 'nichts');
  const b = st('B', 'LR-FS 600', 'nur Maschine');
  const c = st('C', 'LR-FS 600', 'E-704 und Maschine');
  const d = st('D', 'x', 'E-704');
  const k = ke.keLies('LR-FS 600 mit E-704');
  assert.deepEqual(ke.keVorziehen([a, b, c, d], k).map((t) => t.dokument), ['C', 'B', 'D', 'A']);
  assert.deepEqual(ke.keVorziehen([a, b, c, d], []).map((t) => t.dokument), ['A', 'B', 'C', 'D']);
});

test('kePruefe: Regel "jede" sperrt, wenn eine Kennung fehlt; "eine" erst, wenn alle fehlen; ohne Kennung nie', () => {
  const g = [st('A', 'LR-FS 600', 'Text')];
  const k = ke.keLies('LR-FS 600 mit E-704');
  assert.deepEqual(ke.kePruefe(g, k), { gesperrt: true, fehlend: ['E-704'] });
  assert.deepEqual(ke.kePruefe(g, k, 'eine'), { gesperrt: false, fehlend: ['E-704'] });
  assert.deepEqual(ke.kePruefe([], k, 'eine'), { gesperrt: true, fehlend: ['LR-FS 600', 'E-704'] });
  assert.deepEqual(ke.kePruefe(g, []), { gesperrt: false, fehlend: [] });
  assert.throws(() => ke.kePruefe(g, k, 'keine'), /Regel unbekannt/);
});
