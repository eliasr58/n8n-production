'use strict';
// zugang.js: feste Tabelle Login -> Abteilung, Absage fuer Unbekanntes, Frage 1 bis 500 Zeichen.
const test = require('node:test');
const assert = require('node:assert/strict');
const zu = require('../kern/zugang.js');
const ko = require('../kern/korpus.js');

test('drei Logins, je genau eine Abteilung; jede ist ein Zugang des Korpus', () => {
  assert.deepEqual(zu.ZU_LOGINS, { 'demo-vertrieb': 'Vertrieb', 'demo-service': 'Service', 'demo-personal': 'Personal' });
  for (const a of Object.values(zu.ZU_LOGINS)) assert.ok(ko.KO_ZUGAENGE.includes(a), a);
  assert.equal(zu.zuPruefe('demo-service', 'Wie oft Ölwechsel?').abteilung, 'Service');
});

test('unbekannter Login -> feste Absage, keine Abteilung (auch Allgemein, Gross-/Kleinschreibung, Liste, Prototyp)', () => {
  for (const l of ['demo-allgemein', 'Allgemein', 'Demo-Vertrieb', 'demo-vertrieb ', '', null, undefined, ['demo-vertrieb'], 'toString',
    '__proto__', 'constructor']) {
    const r = zu.zuPruefe(l, 'Frage');
    assert.equal(r.ok, false, String(l));
    assert.equal(r.grund, 'login_unbekannt', String(l));
    assert.equal(r.abteilung, null, String(l));
    assert.equal(r.text, zu.ZU_ABSAGE_LOGIN);
  }
});

test('Frage: Raender weg; leer -> Absage; 500 Zeichen erlaubt, 501 nicht', () => {
  assert.equal(zu.zuPruefe('demo-vertrieb', '  Rabatt?  ').frage, 'Rabatt?');
  for (const f of ['', '   ', null, undefined, 42, {}]) assert.equal(zu.zuPruefe('demo-vertrieb', f).grund, 'frage_leer', String(f));
  assert.equal(zu.zuPruefe('demo-vertrieb', 'ä'.repeat(500)).ok, true);
  const r = zu.zuPruefe('demo-vertrieb', 'ä'.repeat(501));
  assert.equal(r.ok, false);
  assert.equal(r.grund, 'frage_zu_lang');
  assert.equal(r.frage, null);
  assert.equal(zu.zuPruefe('demo-vertrieb', '😀'.repeat(500)).ok, true, 'Zeichen, nicht UTF-16-Einheiten');
});

test('Absagetext nennt die Grenze und enthaelt nichts aus der Anfrage', () => {
  assert.ok(zu.ZU_ABSAGE_FRAGE.includes(String(zu.ZU_MAX_ZEICHEN)));
  const r = zu.zuPruefe('demo-vertrieb', 'GEHEIM'.repeat(100));
  assert.ok(!r.text.includes('GEHEIM'));
});
