'use strict';
// Kopffelder (kern/kopf.js): Anfrage aus derselben Nutzernachricht, Sicherungen. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const kf = require('../kern/kopf.js');
const an = require('../kern/anfrage.js');
const aw = require('../kern/antwort.js');

const lesung = (w) => ({ ok: true, werte: Object.assign({ bestellnummer: '', kundennummer: '', lieferadresse: '', anschrift: '', ust_idnr: '', email: '' }, w) });

test('Anfrage: eigener Systemtext, dieselbe Nutzernachricht wie der erste Aufruf, der erste bleibt unveraendert', () => {
  const haupt = an.anfrageBauen(null, 'Bestellung PO-1\\nKunden-Nr. 4711', { empfaenger: 'Lieferant Beispiel', seiten: 1 });
  const vorher = JSON.stringify(haupt);
  const k = kf.kfAnfrage(haupt);
  assert.equal(JSON.stringify(haupt), vorher);
  assert.deepStrictEqual(k.messages[1], haupt.messages[1]);
  assert.match(k.messages[0].content, /^Du liest aus einer Kundenbestellung nur einige Kopfangaben des Bestellers/);
  assert.equal(k.model, haupt.model);
  assert.deepStrictEqual(k.response_format, { type: 'json_object' });
});

test('Lesung: gueltig gegen das Schema, Zeilen mit Komma, null -> leer; ungueltig -> ok false', () => {
  const ant = (o) => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(o) } }] });
  const l = kf.kfLesung(ant({ bestellnummer: 'PO-1', kundennummer: null, lieferadresse: 'Werk 2\nTor 3\n00103 Beispielhafen', anschrift: null, ust_idnr: null, email: null }), aw.antwPruefen);
  assert.equal(l.ok, true);
  assert.equal(l.werte.lieferadresse, 'Werk 2, Tor 3, 00103 Beispielhafen');
  assert.equal(l.werte.kundennummer, '');
  assert.equal(kf.kfLesung(ant({ bestellnummer: 'PO-1' }), aw.antwPruefen).ok, false);
});

test('Sicherungen: zwei Lesungen verschieden -> leer mit Hinweis; Adresse ohne PLZ oder Strasse -> leer mit Text im Hinweis', () => {
  const r = kf.kfSichern([lesung({ bestellnummer: 'PO-1', kundennummer: '70412', lieferadresse: 'Wareneingang Tor 3', anschrift: '00105 Beispielstadt', email: 'a@b' }),
    lesung({ bestellnummer: 'PO 1', kundennummer: '20417', lieferadresse: 'Wareneingang Tor 3', anschrift: '00105 Beispielstadt', email: 'a@b' })], '');
  assert.deepStrictEqual(r.bestellnummer, { wert: 'PO-1', herkunft: 'gelesen', hinweis: '' });
  assert.deepStrictEqual(r.kundennummer, { wert: '', herkunft: 'leer', hinweis: 'nicht sicher gelesen (zwei Lesungen verschieden)' });
  assert.match(r.lieferadresse.hinweis, /^unvollständig gelesen \(Postleitzahl oder Straße fehlt\): Wareneingang Tor 3$/);
  assert.equal(r.anschrift.wert, '');
  assert.equal(r.email.hinweis, 'keine gültige E-Mail-Adresse gelesen');
  assert.equal(r.ust_idnr.hinweis, 'steht nicht im Beleg');
});

test('Kundennummer gelesen immer mit Hinweis; ungueltige Lesungen -> alles leer', () => {
  const r = kf.kfSichern([lesung({ kundennummer: 'K-9001', anschrift: 'Am Hafen 3, 00105 Beispielstadt' }), lesung({ kundennummer: 'K-9001', anschrift: 'Am Hafen 3, 00105 Beispielstadt' })], '');
  assert.deepStrictEqual(r.kundennummer, { wert: 'K-9001', herkunft: 'gelesen', hinweis: 'laut Beleg, nicht bestätigt' });
  assert.equal(r.anschrift.wert, 'Am Hafen 3, 00105 Beispielstadt');
  assert.equal(kf.kfSichern([{ ok: false }], '').bestellnummer.hinweis, 'nicht gelesen (KI-Antwort ungültig)');
});
