'use strict';
// bericht_pdf.js: Eingabe D der Vorlage wochenbericht_pdf.js aus den Zaehlzeilen, Mailtext, Dateiname. Alle Werte erfunden.
// Geladen wie im Code-Node "Berichte bauen": die Module hintereinander in einem Kontext (deckt auch Namenskonflikte auf).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const KERN = path.join(__dirname, '..', 'kern');
const MODULE = ['zaehlung.js', 'bericht.js', 'wochenbericht_pdf.js', 'bericht_pdf.js'];
const quelle = MODULE.map((m) => fs.readFileSync(path.join(KERN, m), 'utf8')).join('\n');
const k = vm.runInNewContext(quelle + '\n;({ ZL_KATEGORIEN, renderWochenbericht, wpIsoWoche, wpZeitraumText, wpErstellt, ' +
  'wpDateiteil, wpDateiname, wpDaten, wpMailText, wpBerichte, wpBeginn, wbZeitraum });', { Intl, Date, Math, Number, String, Object,
  Array, Map, Set, JSON, Error });

// Werte aus dem vm-Kontext haben eigene Prototypen: Vergleich ueber JSON
const eq = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);

const STICHTAG = '2026-12-14T06:00:00Z'; // Montag 07:00 Europe/Berlin, Berichtswoche KW 50 (7.-13.12.2026)
const zeile = (zeitpunkt, betrieb, ergebnis, extra = {}) => ({ zeitpunkt, betrieb, ergebnis, positionen: 0, positionen_ok: 0,
  positionen_pruefen: 0, pruefgruende: {}, dauer_ms: null, ...extra });
const verarbeitet = (zeitpunkt, betrieb, ok, pruefen, gruende = {}, dauer_ms = 10000) =>
  zeile(zeitpunkt, betrieb, 'verarbeitet', { positionen: ok + pruefen, positionen_ok: ok, positionen_pruefen: pruefen,
    pruefgruende: gruende, dauer_ms });
const daten = (zeilen, extra = {}) => k.wpDaten({ zeilen, name: 'Muster GmbH', minuten: null, stichtag: STICHTAG,
  kategorien: k.ZL_KATEGORIEN, ...extra });
const FELDER = ['betrieb', 'nr', 'kw', 'jahr', 'zeitraum', 'erstellt', 'muster', 'minuten_je_bestellung', 'wochen', 'vorwoche',
  'pos', 'ok', 'pruefen', 'nicht_lesbar', 'fehlgeschlagen', 'ohne_abschluss', 'sek', 'gruende', 'beginn', 'best_gesamt',
  'pos_gesamt', 'postfach'];

test('ISO-Kalenderwoche, auch am Jahreswechsel', () => {
  eq(k.wpIsoWoche(2026, 12, 7), [2026, 50]);
  eq(k.wpIsoWoche(2026, 12, 13), [2026, 50]);
  eq(k.wpIsoWoche(2026, 12, 28), [2026, 53]);
  eq(k.wpIsoWoche(2027, 1, 3), [2026, 53]);
  eq(k.wpIsoWoche(2027, 1, 4), [2027, 1]);
  eq(k.wpIsoWoche(2024, 12, 30), [2025, 1]);
  eq(k.wpIsoWoche(2026, 10, 19), [2026, 43]);
});

test('Zeitraum als Text: ein Monat, zwei Monate, zwei Jahre', () => {
  const z = (s) => k.wbZeitraum(s);
  assert.equal(k.wpZeitraumText(z(STICHTAG).von, z(STICHTAG).bis), '7. bis 13. Dezember 2026');
  assert.equal(k.wpZeitraumText(z('2026-12-07T06:00:00Z').von, z('2026-12-07T06:00:00Z').bis), '30. November bis 6. Dezember 2026');
  assert.equal(k.wpZeitraumText(z('2027-01-04T06:00:00Z').von, z('2027-01-04T06:00:00Z').bis), '28. Dezember 2026 bis 3. Januar 2027');
  assert.equal(k.wpErstellt(new Date(STICHTAG).getTime()), '14.12.2026, 07:00 Uhr');
});

test('Dateiname ohne Sonderzeichen', () => {
  assert.equal(k.wpDateiteil('Müller & Söhne Präzisionsteile GmbH & Co. KG <Werk 2>'), 'Mueller_Soehne_Praezisionsteile_GmbH_Co_KG_Werk_2');
  assert.equal(k.wpDateiteil('Straße/Weiß'), 'Strasse_Weiss');
  assert.equal(k.wpDateiteil('&&&'), 'Betrieb');
  assert.equal(k.wpDateiname({ kw: 50, jahr: 2026, betrieb: 'Lieferant Beispiel' }), 'Wochenbericht_KW50-2026_Lieferant_Beispiel.pdf');
});

test('D: acht Wochen, Vorwoche, Summen seit Beginn, Gruende absteigend, nur die Felder der Vorlage', () => {
  const z = [
    verarbeitet('2026-10-20T08:00:00Z', 'Muster GmbH', 4, 0), // KW 43, erste Zeile
    verarbeitet('2026-11-03T08:00:00Z', 'muster  gmbh', 3, 0), // KW 45, gleicher Betrieb (Schreibweise)
    verarbeitet('2026-12-01T08:00:00Z', 'Muster GmbH', 5, 1, { preis_abweichend: 1 }, 20000), // KW 49
    verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 6, 3, { nicht_in_liste: 1, preis_abweichend: 2 }, 12400), // KW 50
    verarbeitet('2026-12-09T08:00:00Z', 'Muster GmbH', 2, 1, { nicht_in_liste: 1 }, 15000),
    zeile('2026-12-10T08:00:00Z', 'Muster GmbH', 'nicht lesbar'),
    zeile('2026-12-11T08:00:00Z', 'Muster GmbH', 'Fehler'),
    zeile('2026-12-12T08:00:00Z', 'Muster GmbH', 'läuft'),
    verarbeitet('2026-12-14T08:00:00Z', 'Muster GmbH', 9, 0), // nach der Berichtswoche: zaehlt nicht
    verarbeitet('2026-12-08T09:00:00Z', 'Anderer Betrieb', 9, 0),
  ];
  const D = daten(z, { minuten: '5.0' });
  eq(Object.keys(D).sort(), FELDER.slice().sort());
  assert.equal(D.nr, 8);
  assert.equal(D.kw, 50);
  assert.equal(D.jahr, 2026);
  eq(D.wochen, [[43, 1], [44, 0], [45, 1], [46, 0], [47, 0], [48, 0], [49, 1], [50, 2]]);
  eq(D.vorwoche, { pos: 6, ok: 5, pruefen: 1, nicht_lesbar: 0, fehlgeschlagen: 0, ohne_abschluss: 0, sek: 20 });
  eq([D.pos, D.ok, D.pruefen, D.nicht_lesbar, D.fehlgeschlagen, D.ohne_abschluss, D.sek], [12, 8, 4, 1, 1, 1, 14]);
  eq(D.gruende, [['nicht_in_liste', 2], ['preis_abweichend', 2]]);
  eq([D.beginn, D.best_gesamt, D.pos_gesamt], ['20.10.2026', 5, 25]);
  assert.equal(D.minuten_je_bestellung, 5);
  assert.equal(D.muster, false);
  const html = k.renderWochenbericht(D);
  assert.match(html, /Wochenbericht Nr\. 8/);
  assert.match(html, /7\. bis 13\. Dezember 2026/);
  assert.match(html, /Artikelnummer nicht in der Artikelliste/); // Bezeichnung setzt die Vorlage
  assert.doesNotMatch(html, /nicht_in_liste|preis_abweichend/);
});

test('D: mehr als acht Wochen zeigt die letzten acht, erste Woche ohne Vorwoche', () => {
  const z = [verarbeitet('2026-09-01T08:00:00Z', 'Muster GmbH', 1, 0), verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 1, 0)];
  const D = daten(z);
  assert.equal(D.nr, 15);
  assert.equal(D.wochen.length, 8);
  eq(D.wochen[0], [43, 0]);
  const E = daten([verarbeitet('2026-12-12T08:00:00Z', 'Muster GmbH', 2, 0)]);
  assert.equal(E.nr, 1);
  assert.equal(E.vorwoche, null);
  eq(E.wochen, [[50, 1]]);
});

test('D: leere Woche nach Beginn ergibt Nullen; Zeitangabe fehlt ohne Minuten', () => {
  const D = daten([verarbeitet('2026-11-24T08:00:00Z', 'Muster GmbH', 3, 0)]);
  eq([D.pos, D.ok, D.pruefen, D.sek, D.wochen[D.wochen.length - 1][1]], [0, 0, 0, null, 0]);
  assert.equal(D.minuten_je_bestellung, null);
  assert.doesNotThrow(() => k.renderWochenbericht(D));
});

test('kein PDF: keine Zeile, Minuten keine Zahl > 0, Bestellung ohne Positionen, Beginn nach der Berichtswoche', () => {
  assert.throws(() => daten([]), (e) => e.wpGrund === 'keine Zeile');
  assert.throws(() => daten([verarbeitet('2026-12-15T08:00:00Z', 'Muster GmbH', 1, 0)]), (e) => e.wpGrund === 'keine Zeile');
  assert.throws(() => daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 3, 0)], { minuten: '0' }), (e) => e.wpGrund === 'Minuten');
  assert.throws(() => daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 0, 0)]), (e) => e.wpGrund === 'Positionen');
  assert.throws(() => daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 3, 0)], { beginn: '2026-12-14' }), (e) => e.wpGrund === 'Beginn');
  assert.throws(() => daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 3, 0)], { beginn: '2026-02-30' }), (e) => e.wpGrund === 'Beginn');
});

test('mehrere Gruende je Position ergeben ein PDF (wie Lauf 17605: 3 PRUEFEN, 5 Gruende); Kommaminuten', () => {
  const D = daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 3, 3, { luecke: 1, angabe_fehlt: 1, nicht_in_liste: 1,
    modell_unsicher: 1, einheit_abweichend: 1 })], { minuten: '2.5' });
  eq(D.gruende, [['nicht_in_liste', 1], ['einheit_abweichend', 1], ['angabe_fehlt', 1], ['luecke', 1], ['modell_unsicher', 1]]);
  assert.equal(D.minuten_je_bestellung, 2.5);
  const html = k.renderWochenbericht(D);
  assert.match(html, /Weitere Gründe/);
  assert.match(html, /mehrere je Position möglich/);
  assert.match(html, /2,5 Minuten/);
});

test('Beginn je Betrieb: Nummer ab der Woche des Beginns; ohne Beginn rueckt sie nach, wenn die aeltesten Zeilen fehlen', () => {
  const alle = [verarbeitet('2026-10-20T08:00:00Z', 'Muster GmbH', 4, 0), verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 2, 0)];
  const ohneAelteste = alle.slice(1); // Loeschlauf hat die erste Zeile entfernt
  assert.equal(daten(alle).nr, 8);
  assert.equal(daten(alle, { beginn: '2026-10-20' }).nr, 8);
  assert.equal(daten(ohneAelteste, { beginn: '2026-10-20' }).nr, 8);
  assert.equal(daten(ohneAelteste).nr, 1); // Gegenprobe: ohne Beginn eine andere Nummer
  assert.equal(daten(ohneAelteste, { beginn: '2026-10-20' }).beginn, '20.10.2026');
  eq(daten(ohneAelteste, { beginn: '2026-10-20' }).wochen, [[43, 0], [44, 0], [45, 0], [46, 0], [47, 0], [48, 0], [49, 0], [50, 1]]);
  // Beginn ohne Zeile: PDF mit Nullen statt Textmail
  const L = daten([], { beginn: '2026-12-07' });
  eq([L.nr, L.pos, L.best_gesamt, L.beginn], [1, 0, 0, '07.12.2026']);
  assert.equal(k.wpBeginn(''), null);
});

test('Mailtext: Wortlaut, Einzahl, Woche ohne Bestellung', () => {
  const D = daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 7, 1, { preis_abweichend: 1 }),
    verarbeitet('2026-12-09T08:00:00Z', 'Muster GmbH', 2, 0)]);
  assert.equal(k.wpMailText(D), 'Guten Morgen,\n\nim Anhang finden Sie den Wochenbericht Ihrer Bestellerfassung für die ' +
    'Kalenderwoche 50 (7. bis 13. Dezember 2026).\n\nKurz: 2 Bestellungen vorerfasst, 90 % der Positionen ohne Nacharbeit.\n\n' +
    'Bei Fragen antworten Sie einfach auf diese Mail.\n\nElias Röhrner, Röhrner Automation');
  const E = daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 1, 2, { preis_abweichend: 2 })]);
  assert.match(k.wpMailText(E), /\nKurz: 1 Bestellung vorerfasst, 33 % der Positionen ohne Nacharbeit\.\n/);
  const L = daten([verarbeitet('2026-11-24T08:00:00Z', 'Muster GmbH', 3, 0)]);
  assert.match(k.wpMailText(L), /\nIn dieser Woche ist keine Bestellung eingegangen\.\n/);
  assert.doesNotMatch(k.wpMailText(L), /Kurz/);
});

test('wpBerichte: je Betrieb PDF oder Textmail mit Grund; Alarm nur, wenn es nicht an fehlenden Zeilen liegt', () => {
  const zeilen = [verarbeitet('2026-12-08T08:00:00Z', 'Mit PDF GmbH', 5, 0),
    verarbeitet('2026-12-08T08:00:00Z', 'Zwei Gruende AG', 3, 1, { nicht_in_liste: 1, modell_unsicher: 1 }),
    verarbeitet('2026-12-08T08:00:00Z', 'Halbe Minuten KG', 3, 0)];
  const betriebe = [{ betrieb: 'Mit PDF GmbH', minuten_je_bestellung: '5.0', empfaenger: null, bericht: true },
    { betrieb: 'Ohne Zeilen KG', minuten_je_bestellung: null, empfaenger: null, bericht: true },
    { betrieb: 'Halbe Minuten KG', minuten_je_bestellung: '-1', empfaenger: null, bericht: true }];
  const b = k.wpBerichte({ zeilen, betriebe, stichtag: STICHTAG, standard: 'bericht@beispiel.example',
    kategorien: k.ZL_KATEGORIEN, render: k.renderWochenbericht });
  const je = Object.fromEntries(b.map((x) => [x.betreff.split(',')[0], x]));
  const p = je['Wochenbericht Bestellerfassung Mit PDF GmbH'];
  assert.equal(p.pdf, true);
  assert.equal(p.dateiname, 'Wochenbericht_KW50-2026_Mit_PDF_GmbH.pdf');
  assert.equal(p.html, k.renderWochenbericht(p.D));
  assert.match(p.text, /^Guten Tag,/); // die bisherige Textmail bleibt fuer den Rueckfall
  assert.equal(je['Wochenbericht Bestellerfassung Zwei Gruende AG'].pdf, true);
  eq([je['Wochenbericht Bestellerfassung Halbe Minuten KG'].pdf, je['Wochenbericht Bestellerfassung Halbe Minuten KG'].grund,
    je['Wochenbericht Bestellerfassung Halbe Minuten KG'].alarm], [false, 'Minuten', true]);
  eq([je['Wochenbericht Bestellerfassung Ohne Zeilen KG'].pdf, je['Wochenbericht Bestellerfassung Ohne Zeilen KG'].alarm],
    [false, false]);
});

test('Gegenprobe: die Vorlage wirft bei verfaelschter Summe, wpBerichte faengt es als Grund "Vorlage"', () => {
  const zeilen = [verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 5, 0)];
  const falsch = (D) => k.renderWochenbericht(Object.assign({}, D, { ok: D.ok + 1 }));
  const b = k.wpBerichte({ zeilen, betriebe: [], stichtag: STICHTAG, standard: 'x@beispiel.example', kategorien: k.ZL_KATEGORIEN,
    render: falsch });
  eq([b[0].pdf, b[0].grund, b[0].alarm], [false, 'Vorlage', true]);
});

test('Postfach (seit 12.12.2026): D.postfach und Zeile unter der Gesamtzahl im PDF, nur wenn N > 0', () => {
  const pf = (z) => Object.assign(z, { eingangsweg: 'Postfach' });
  const z = [verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 2, 0), pf(verarbeitet('2026-12-09T08:00:00Z', 'Muster GmbH', 3, 1, { nicht_in_liste: 1 })),
    pf(verarbeitet('2026-12-10T08:00:00Z', 'Muster GmbH', 1, 0))];
  const D = daten(z);
  assert.equal(D.postfach, 2);
  const html = k.renderWochenbericht(D);
  assert.ok(html.includes('<div class="n">davon über das Bestellpostfach: 2</div>'));
  assert.ok(html.indexOf('Bestellungen vorerfasst') < html.indexOf('davon über das Bestellpostfach'), 'unter der Gesamtzahl');
  const D0 = daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 2, 0)]);
  assert.equal(D0.postfach, 0);
  assert.ok(!k.renderWochenbericht(D0).includes('Bestellpostfach'), 'Gegenprobe: ohne Postfach-Zeilen keine Zeile');
});

test('Block 1c: Pruefgrund lesungen_uneinig mit Bezeichnung im PDF und Klartext im Mailtext-Modul', () => {
  const D = daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 4, 2, { lesungen_uneinig: 2 })]);
  eq(D.gruende, [['lesungen_uneinig', 2]]);
  const html = k.renderWochenbericht(D);
  assert.match(html, /Zwei Lesungen stimmen nicht überein/);
  assert.match(html, /2 der 2 Positionen auf PRÜFEN wurden in zwei Lesungen verschieden gelesen/);
  assert.doesNotMatch(html, /lesungen_uneinig/);
  assert.ok(k.ZL_KATEGORIEN.some((x) => x[0] === 'lesungen_uneinig' && x[1] === 'zwei Lesungen stimmen nicht überein'));
});

test('Live-Block: Hinweissatz Menge gleich Positionsnummer mit Zahlen', () => {
  const D = daten([verarbeitet('2026-12-08T08:00:00Z', 'Muster GmbH', 4, 3, { menge_gleich_position: 3 })]);
  const html = k.renderWochenbericht(D);
  assert.match(html, /Menge gleich Positionsnummer/);
  assert.match(html, /3 der 3 Positionen auf PRÜFEN haben als Menge genau ihre Positionsnummer/);
});
