'use strict';
// korpus.js und der erfundene Korpus: lesbar, vollstaendig, je Dokument genau eine Abteilung; Sichtbarkeit je Zugang.
const test = require('node:test');
const assert = require('node:assert/strict');
const ko = require('../kern/korpus.js');
const h = require('./hilfen.js');

const doks = h.korpus();

test('Korpus: 180 bis 240 Dokumente (grosser Bestand seit 15.12.2026, vorher 32), alle lesbar, IDs eindeutig und gleich dem Dateinamen', () => {
  assert.ok(doks.length >= 180 && doks.length <= 240, String(doks.length));
  const ids = doks.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const f of h.korpusDateien()) assert.ok(f.name.startsWith(ko.koLies(f.text).id + '_'), f.name);
});

test('Korpus: drei Abteilungen und Allgemein, jede mit Dokumenten; Kennung passt zur Abteilung', () => {
  const kennung = { AL: 'Allgemein', VT: 'Vertrieb', SV: 'Service', PE: 'Personal' };
  for (const a of ko.KO_ABTEILUNGEN) assert.ok(doks.some((d) => d.abteilung === a), a);
  for (const d of doks) assert.equal(d.abteilung, kennung[d.id.slice(0, 2)], d.id);
});

test('Korpus: jedes Dokument ist als erfunden markiert und nennt keine E-Mail-Adresse oder Rufnummer', () => {
  for (const f of h.korpusDateien()) {
    assert.match(f.text, /^erfunden: ja/m, f.name);
    assert.doesNotMatch(f.text, /@|\+49|\b0\d{3,4}[ /-]?\d{4,}/, f.name);
  }
});

test('koLies: Kopf, Abschnitte und Nummern', () => {
  const d = ko.koLies('---\nid: SV-99\ntitel: Test\nabteilung: Service\n---\n\n# Test\n\n## 1 Eins\n\nText eins.\n\n## 2 Zwei\n\nText\nzwei.\n');
  assert.equal(d.id, 'SV-99');
  assert.equal(d.abteilung, 'Service');
  assert.deepEqual(d.abschnitte, [{ nr: '1', titel: 'Eins', text: 'Text eins.' }, { nr: '2', titel: 'Zwei', text: 'Text\nzwei.' }]);
});

test('koLies: fehlerhafte Dokumente werden abgewiesen, nicht geraten', () => {
  const gut = (kopf, rumpf) => '---\n' + kopf + '\n---\n' + rumpf;
  const k = 'id: SV-99\ntitel: Test\nabteilung: Service';
  assert.throws(() => ko.koLies('# ohne Kopf'), /Kopf fehlt/);
  assert.throws(() => ko.koLies('---\n' + k + '\n## 1 x\ny'), /nicht abgeschlossen/);
  assert.throws(() => ko.koLies(gut('id: S-1\ntitel: T\nabteilung: Service', '## 1 a\nb')), /ID unlesbar/);
  assert.throws(() => ko.koLies(gut('id: SV-99\ntitel: T\nabteilung: Einkauf', '## 1 a\nb')), /Abteilung unbekannt/);
  assert.throws(() => ko.koLies(gut(k, '## 1 a\nb\n## 3 c\nd')), /Abschnitt 3 an Stelle 2/);
  assert.throws(() => ko.koLies(gut(k, '## 1 a\n\n## 2 b\nx')), /§1 ist leer/);
  assert.throws(() => ko.koLies(gut(k, 'nur Text')), /keine Abschnitte/);
  assert.throws(() => ko.koLies(gut(k, '## Ohne Nummer\nx')), /ohne Nummer/);
});

test('koSichtbar: eigene Abteilung und Allgemein, nichts sonst; unbekannter Zugang sieht nichts', () => {
  assert.equal(ko.koSichtbar('Service', 'Service'), true);
  assert.equal(ko.koSichtbar('Allgemein', 'Vertrieb'), true);
  assert.equal(ko.koSichtbar('Personal', 'Vertrieb'), false);
  assert.equal(ko.koSichtbar('Vertrieb', 'Service'), false);
  for (const z of ['', 'Allgemein', 'admin', undefined, null]) assert.equal(ko.koSichtbar('Allgemein', z), false, String(z));
});

test('koErlaubt: Parameter fuer den SQL-Filter, unbekannter Zugang ist ein Fehler', () => {
  assert.deepEqual(ko.koErlaubt('Personal'), ['Allgemein', 'Personal']);
  assert.throws(() => ko.koErlaubt('Allgemein'), /Zugang unbekannt/);
  assert.throws(() => ko.koErlaubt(undefined), /Zugang unbekannt/);
});

test('Sichtbarkeit im Korpus: jeder Zugang sieht Allgemein und genau seine Abteilung', () => {
  for (const z of ko.KO_ZUGAENGE) {
    const sicht = doks.filter((d) => ko.koSichtbar(d.abteilung, z));
    assert.deepEqual([...new Set(sicht.map((d) => d.abteilung))].sort(), ['Allgemein', z].sort(), z);
  }
});

test('koZitat: Zitierform', () => {
  assert.equal(ko.koZitat('SV-02', '4'), '[SV-02 §4]');
});
