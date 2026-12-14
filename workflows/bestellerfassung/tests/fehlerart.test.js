'use strict';
// Fehler-Alarm, feste Fehlerart (kern/fehlerart.js). Uebernommen aus dem Betriebs-Repo (bau/demo/fehleralarm/fehlerart.test.cjs,
// Stand 14.12.2026), dort Namen ersetzt. Alle Werte erfunden; Workflow-IDs wie in kern/fehlerart.js und in den Exporten.
const test = require('node:test');
const assert = require('node:assert/strict');
const fa = require('../kern/fehlerart.js');

const GEHEIM = 'KundeBeispiel09PO20261183';
const payload = (fehler, extra = {}) => ({ workflow: { id: '3xhgQL0uOEuiUbcz', name: 'Demo Bestellerfassung' },
  execution: Object.assign({ id: '17650', error: fehler, lastNodeExecuted: 'Lesefehler melden' }, extra) });

test('Beleginhalt in message und description erscheint nie in der Mail', () => {
  const fehler = { message: 'Die Bestellung ist nicht lesbar - Bilder mit ' + GEHEIM + ' [line 5]', description: 'Failing row contains (' + GEHEIM + ')',
    node: { name: 'Lesefehler melden', type: 'n8n-nodes-base.code' }, timestamp: 1765270000000 };
  const m = fa.faMeldung(payload(fehler), null);
  assert.doesNotMatch(m.text + m.betreff, new RegExp(GEHEIM));
  assert.match(m.text, /^Fehlerart: Beleg nicht lesbar$/m);
  assert.match(m.text, /^Schritt: Lesefehler melden$/m);
  assert.match(m.text, /^Ausführung: 17650$/m);
  assert.doesNotMatch(m.text, /Zählzeile/);
});

test('Code-Node-Fehler ohne node im Payload: Fehlerart ueber lastNodeExecuted (Lauf 17631)', () => {
  const m = fa.faMeldung(payload({ message: 'Beleg nicht lesbar - ' + GEHEIM + ' [line 5]' }), { id: null });
  assert.match(m.text, /^Schritt: Lesefehler melden$/m);
  assert.match(m.text, /^Fehlerart: Beleg nicht lesbar$/m);
  assert.doesNotMatch(m.text, new RegExp(GEHEIM));
});

test('Fehlerarten aus der festen Liste', () => {
  const art = (e) => fa.faArt(e);
  assert.equal(art({ message: 'The connection was aborted, perhaps the server is offline', node: { name: 'IONOS fragen', type: 'n8n-nodes-base.httpRequest' } }), 'Zeitüberschreitung');
  assert.equal(art({ message: 'Service unavailable', httpCode: '503', node: { name: 'IONOS fragen', type: 'n8n-nodes-base.httpRequest' } }), 'KI-Dienst HTTP 503');
  assert.equal(art({ message: 'x', httpCode: '50 3', node: { name: 'IONOS erneut fragen' } }), 'KI-Dienst nicht erreichbar');
  assert.equal(art({ message: 'role x', node: { name: 'Zählzeilen lesen', type: 'n8n-nodes-base.postgres' } }), 'Datenbank');
  assert.equal(art({ message: 'Invalid PDF structure.', node: { name: 'PDF-Text lesen', type: 'n8n-nodes-base.extractFromFile' } }), 'Beleg nicht lesbar');
  assert.equal(art({ message: 'auth', node: { name: 'Bericht senden', type: 'n8n-nodes-base.emailSend' } }), 'Mailversand');
  assert.equal(art({ message: GEHEIM, node: { name: 'Excel-Datei bauen', type: 'n8n-nodes-base.code' } }), 'unbekannt');
  assert.equal(art(undefined), 'unbekannt');
  for (const a of ['Zeitüberschreitung', 'KI-Dienst HTTP 503', 'Datenbank', 'Beleg nicht lesbar', 'Mailversand', 'unbekannt']) {
    assert.ok(fa.FA_ARTEN.includes(a.replace(/ [0-9]{3}$/, '')), a);
  }
});

test('Zaehlzeile im Fehlerweg: geschrieben, nicht geschrieben, schon abgeschlossen', () => {
  const f = { message: 'Invalid PDF structure.', node: { name: 'PDF-Text lesen', type: 'n8n-nodes-base.extractFromFile' } };
  assert.match(fa.faMeldung(payload(f), { id: 12 }).text, /^Zählzeile: auf Fehler gesetzt$/m);
  const weg = fa.faMeldung(payload(f), { message: 'permission denied for table zaehlzeile', error: { description: GEHEIM } }).text;
  assert.match(weg, /^Zählzeile: nicht geschrieben \(Kennzahlen-Datenbank nicht erreichbar oder Abfrage gescheitert\)$/m);
  assert.doesNotMatch(weg, /permission|GEHEIM|Kunde/);
  assert.match(fa.faMeldung(payload(f), { success: true }).text, /^Zählzeile: schon abgeschlossen/m);
  assert.match(fa.faMeldung(payload(f), { id: null }).text, /^Zählzeile: schon abgeschlossen/m);
  assert.match(fa.faMeldung(payload(f), {}).text, /^Zählzeile: nicht geschrieben \(keine Antwort/m);
});

test('Felder mit fremden Zeichen werden "unbekannt", Lauf-ID nur Ziffern', () => {
  const m = fa.faMeldung({ workflow: { name: 'Demo <script>' }, execution: { id: '17650; DROP', error: { node: { name: 'a\nb' } } } }, null);
  assert.match(m.text, /^Workflow: unbekannt$/m);
  assert.match(m.text, /^Ausführung: unbekannt$/m);
  assert.match(m.text, /^Schritt: unbekannt$/m);
});

test('Zweiter Einstieg: Meldung der Datenbank wird nicht ausgegeben', () => {
  const m = fa.faMeldungZaehlzeile({ lauf_id: '17651', workflow: 'Demo Bestellerfassung', knoten: 'Zählzeile abschließen',
    meldung: 'role "kennzahlen_app" is not permitted to log in ' + GEHEIM });
  assert.equal(m.betreff, 'n8n-Fehler: Zählzeile nicht geschrieben, Demo Bestellerfassung (Lauf 17651)');
  assert.match(m.text, /^Fehlerart: Zählzeile nicht geschrieben$/m);
  assert.doesNotMatch(m.text, /kennzahlen_app|GEHEIM|Kunde/);
});

test('Wochenbericht: feste Fehlerart, Gruende nur aus der Liste, kein Betrieb und keine Berichtszahl', () => {
  const m = fa.faMeldungWochenbericht({ art: 'Wochenbericht-PDF nicht erzeugt', lauf_id: '17701', workflow: 'Kennzahlen Bestellerfassung',
    knoten: 'PDF prüfen', anzahl: 2, gruende: { Druck: 2, 'Kunde Beispiel 09 GmbH': 1 }, betrieb: GEHEIM, pos: 412 });
  assert.equal(m.betreff, 'n8n-Fehler: Wochenbericht-PDF nicht erzeugt, Kennzahlen Bestellerfassung (Lauf 17701)');
  assert.match(m.text, /^Fehlerart: Wochenbericht-PDF nicht erzeugt$/m);
  assert.match(m.text, /^Schritt: PDF prüfen$/m);
  assert.match(m.text, /^Betroffene Berichte: 2$/m);
  assert.match(m.text, /^Grund: Druckdienst lieferte kein PDF mit einer Seite: 2; unbekannt: 1$/m);
  assert.doesNotMatch(m.text + m.betreff, new RegExp(GEHEIM + '|Beispiel 09|412'));
  assert.ok(fa.FA_ARTEN.includes('Wochenbericht-PDF nicht erzeugt'));
});

test('Satz zur Ursache je Workflow: Wochenbericht ohne Laufdaten, Bestellerfassung mit Lauf-ID', () => {
  const fehler = { message: 'x', node: { name: 'Betriebe lesen', type: 'n8n-nodes-base.postgres' }, timestamp: Date.UTC(2026, 11, 9) };
  const wb = fa.faMeldung({ workflow: { id: 'D81KlSdG9KAjjXgF', name: 'Kennzahlen Bestellerfassung' },
    execution: { id: '17700', error: fehler, lastNodeExecuted: 'Betriebe lesen' } }, null);
  assert.match(wb.text, /^Läufe des Wochenberichts werden nicht gespeichert; in n8n ist dazu kein Lauf abrufbar/m);
  assert.doesNotMatch(wb.text, /steht nur in n8n beim Lauf/);
  const be = fa.faMeldung(payload({ message: 'y', node: { name: 'PDF-Text lesen', type: 'n8n-nodes-base.code' } }), null);
  assert.match(be.text, /^Die Fehlermeldung selbst steht nur in n8n beim Lauf 17650\.$/m);
  const pdf = fa.faMeldungWochenbericht({ art: 'Wochenbericht-PDF nicht erzeugt', lauf_id: '17701', workflow: 'Kennzahlen Bestellerfassung',
    knoten: 'PDF prüfen', anzahl: 1, gruende: { Druck: 1 } });
  assert.match(pdf.text, /^Läufe des Wochenberichts werden nicht gespeichert/m);
});
