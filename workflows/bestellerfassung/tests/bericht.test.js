'use strict';
// bericht.js: Wochenbericht je Betrieb aus den Zaehlzeilen. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const wb = require('../kern/bericht.js');
const { ZL_KATEGORIEN } = require('../kern/zaehlung.js');

const STANDARD = 'bericht@beispiel.example';
const zeile = (zeitpunkt, betrieb, ergebnis, extra = {}) => ({ zeitpunkt, betrieb, ergebnis, positionen: 0, positionen_ok: 0,
  positionen_pruefen: 0, pruefgruende: {}, dauer_ms: null, ...extra });
const verarbeitet = (zeitpunkt, betrieb, ok, pruefen, gruende = {}, dauer_ms = 10000) =>
  zeile(zeitpunkt, betrieb, 'verarbeitet', { positionen: ok + pruefen, positionen_ok: ok, positionen_pruefen: pruefen,
    pruefgruende: gruende, dauer_ms });
const berichte = (zeilen, betriebe = [], stichtag = '2026-12-14T06:00:00Z') =>
  wb.wbBerichte({ zeilen, betriebe, stichtag, standard: STANDARD, kategorien: ZL_KATEGORIEN });

test('Zeitraum: Montag bis Sonntag der Vorwoche in Europe/Berlin, auch ueber die Zeitumstellung', () => {
  const z = wb.wbZeitraum('2026-12-14T06:00:00Z');
  assert.equal(new Date(z.von).toISOString(), '2026-12-06T23:00:00.000Z');
  assert.equal(new Date(z.bis).toISOString(), '2026-12-13T23:00:00.000Z');
  assert.equal(new Date(z.vorVon).toISOString(), '2026-11-29T23:00:00.000Z');
  const s = wb.wbZeitraum('2026-03-30T05:00:00Z');
  assert.equal(new Date(s.von).toISOString(), '2026-03-22T23:00:00.000Z');
  assert.equal(new Date(s.bis).toISOString(), '2026-03-29T22:00:00.000Z', 'Sommerzeit ab 29.03.2026');
  const w = wb.wbZeitraum('2026-10-26T06:00:00Z');
  assert.equal(new Date(w.von).toISOString(), '2026-10-18T22:00:00.000Z');
  assert.equal(new Date(w.bis).toISOString(), '2026-10-25T23:00:00.000Z', 'Winterzeit ab 25.10.2026');
  assert.equal(wb.wbDatum(z.von), '07.12.2026');
});

test('Zahlen der Woche, Vorwoche, seit Beginn, drei haeufigste Gruende, Zeitersparnis', () => {
  const zeilen = [
    verarbeitet('2026-11-30T09:00:00Z', 'Muster Verpackung GmbH', 5, 0),
    verarbeitet('2026-12-07T08:00:00Z', 'Muster Verpackung GmbH', 3, 3, { nicht_in_liste: 1, preis_abweichend: 2, einheit_abweichend: 1 }, 20000),
    verarbeitet('2026-12-09T08:00:00Z', 'muster  verpackung gmbh', 5, 0, {}, 10000),
    verarbeitet('2026-12-13T22:30:00Z', 'Muster Verpackung GmbH', 1, 1, { luecke: 1 }, 6000),
    zeile('2026-12-10T08:00:00Z', 'Muster Verpackung GmbH', 'nicht lesbar'),
    zeile('2026-12-11T08:00:00Z', 'Muster Verpackung GmbH', 'Fehler'),
    zeile('2026-12-11T09:00:00Z', 'Muster Verpackung GmbH', 'läuft'),
    verarbeitet('2026-12-13T23:30:00Z', 'Muster Verpackung GmbH', 9, 9),
  ];
  const [b] = berichte(zeilen, [{ betrieb: 'Muster Verpackung GmbH', minuten_je_bestellung: '6.0', empfaenger: null, bericht: true }]);
  assert.deepEqual(b.an, [STANDARD]);
  assert.equal(b.woche.bestellungen, 3);
  assert.equal(b.woche.positionen, 13);
  assert.equal(b.woche.ok, 9);
  assert.equal(b.woche.pruefen, 4);
  assert.equal(b.woche.nicht_lesbar, 1);
  assert.equal(b.woche.fehler, 1);
  assert.equal(b.woche.ohne_abschluss, 1);
  assert.equal(Math.round(b.woche.dauer_s * 10) / 10, 12);
  assert.deepEqual(b.woche.top.map((t) => [t.kategorie, t.positionen]),
    [['preis_abweichend', 2], ['nicht_in_liste', 1], ['einheit_abweichend', 1]]);
  assert.equal(b.vorwoche.bestellungen, 1);
  assert.equal(b.vorwoche.positionen, 5);
  assert.deepEqual(b.seit, { erste: '30.11.2026', bestellungen: 4, positionen: 18 });
  assert.match(b.text, /Bestellungen verarbeitet: 3 \(Vorwoche: 1\)/);
  assert.match(b.text, /davon OK: 9 \(69,2 %\)/);
  assert.match(b.text, /davon PRÜFEN: 4 \(30,8 %\)/);
  assert.match(b.text, /1\. Preis weicht von der Artikelliste ab: 2/);
  assert.match(b.text, /Nicht lesbare Belege: 1\nFehlgeschlagene Läufe: 1\nLäufe ohne Abschluss \(Zählung nicht abgeschlossen\): 1\n/);
  assert.match(b.text, /Mittlere Durchlaufzeit je Beleg: 12,0 Sekunden/);
  assert.match(b.text, /Geschätzte Zeitersparnis, auf Basis Ihrer Angabe von 6 Minuten je Bestellung: 18 Minuten/);
  assert.match(b.text, /Seit Beginn der Zählung am 30\.11\.2026: 4 Bestellungen, 18 Positionen\./);
  assert.equal(b.betreff, 'Wochenbericht Bestellerfassung Muster Verpackung GmbH, 07.12.2026 bis 13.12.2026');
});

test('ohne Minuten keine Zeile Zeitersparnis; Empfaenger aus der Konfiguration', () => {
  const [b] = berichte([verarbeitet('2026-12-08T08:00:00Z', 'Beispiel Handel KG', 2, 0)],
    [{ betrieb: 'Beispiel Handel KG', minuten_je_bestellung: null, empfaenger: 'a@beispiel.example; b@beispiel.example', bericht: true }]);
  assert.doesNotMatch(b.text, /Zeitersparnis/);
  assert.deepEqual(b.an, ['a@beispiel.example', 'b@beispiel.example']);
});

test('Woche ohne Bestellungen: kurzer Bericht mit Nullen, kein Ausfall', () => {
  const r = berichte([], [{ betrieb: 'Leer GmbH', minuten_je_bestellung: '5', empfaenger: '', bericht: true }]);
  assert.equal(r.length, 1);
  const b = r[0];
  assert.match(b.text, /In dieser Woche wurden keine Bestellungen erfasst\./);
  assert.match(b.text, /Bestellungen verarbeitet: 0 \(Vorwoche: 0\)/);
  assert.match(b.text, /Positionen: 0 \(Vorwoche: 0\)/);
  assert.match(b.text, /Nicht lesbare Belege: 0/);
  assert.match(b.text, /Fehlgeschlagene Läufe: 0/);
  assert.match(b.text, /Seit Beginn der Zählung: keine Bestellungen\./);
  assert.doesNotMatch(b.text, /davon OK|Prüfgründe|Durchlaufzeit/);
  assert.match(b.text, /Zeitersparnis, auf Basis Ihrer Angabe von 5 Minuten je Bestellung: 0 Minuten/);
});

test('Betriebe: hinterlegt oder mit Zeile in der Woche; abbestellt und alte Zeilen ohne Bericht', () => {
  const r = berichte([
    verarbeitet('2026-12-08T08:00:00Z', 'Neu AG', 1, 0),
    verarbeitet('2026-11-01T08:00:00Z', 'Alt OHG', 1, 0),
    zeile('2026-12-08T09:00:00Z', null, 'Fehler'),
  ], [{ betrieb: 'Still GmbH', bericht: false }, { betrieb: 'Konfig KG', bericht: true }]);
  assert.deepEqual(r.map((b) => b.betrieb), ['Betrieb unbekannt', 'Konfig KG', 'Neu AG']);
});

test('Ton: Sie-Form, Absender, keine verbotenen Woerter', () => {
  const [b] = berichte([verarbeitet('2026-12-08T08:00:00Z', 'Neu AG', 1, 1, { sonstige: 1 })], [{ betrieb: 'Neu AG', minuten_je_bestellung: '4.5' }]);
  assert.match(b.text, /^Guten Tag,/);
  assert.match(b.text, /Röhrner Automation$/);
  assert.match(b.text, /Ihrer Angabe von 4,5 Minuten je Bestellung: 5 Minuten/);
  for (const w of [/KI-Mitarbeiter/i, /fehlerfrei/i, /garantiert/i, /\bdu\b/i, /\bdein/i]) assert.doesNotMatch(b.text, w);
});

test('Zahlenformat und Dauer', () => {
  assert.equal(wb.wbZahl(1234567), '1.234.567');
  assert.equal(wb.wbZahl(12.34, 1), '12,3');
  assert.equal(wb.wbDauer(1), '1 Minute');
  assert.equal(wb.wbDauer(150), '2 Stunden 30 Minuten');
  assert.equal(wb.wbDauer(60), '1 Stunde');
  assert.equal(wb.wbAnzahl(1, 'Bestellung', 'Bestellungen'), '1 Bestellung');
  assert.equal(wb.wbAnzahl(1200, 'Bestellung', 'Bestellungen'), '1.200 Bestellungen');
});

test('"läuft" zaehlt erst nach einer Stunde als ohne Abschluss, nie als fehlgeschlagen (09.12.2026)', () => {
  const zeilen = [
    zeile('2026-12-13T21:59:00Z', 'Muster Verpackung GmbH', 'läuft'),
    zeile('2026-12-13T22:30:00Z', 'Muster Verpackung GmbH', 'läuft'),
  ];
  // Stichtag Montag 00:00:30 Berlin (23:00:30Z): die erste Zeile steht 61,5 min auf "läuft", die zweite 30,5 min
  const [b] = wb.wbBerichte({ zeilen, betriebe: [], stichtag: '2026-12-13T23:00:30Z', standard: STANDARD, kategorien: ZL_KATEGORIEN });
  assert.equal(b.woche.ohne_abschluss, 1);
  assert.equal(b.woche.fehler, 0);
  assert.match(b.text, /Fehlgeschlagene Läufe: 0\nLäufe ohne Abschluss \(Zählung nicht abgeschlossen\): 1\n/);
  const [c] = berichte(zeilen); // Montag 07:00 Berlin
  assert.equal(c.woche.ohne_abschluss, 2);
  assert.equal(c.woche.fehler, 0);
});

test('Postfach (seit 12.12.2026): Zeile "davon über das Bestellpostfach" unter der Gesamtzahl, nur wenn N > 0', () => {
  const zeilen = [
    verarbeitet('2026-12-08T08:00:00Z', 'Muster Verpackung GmbH', 2, 0),
    verarbeitet('2026-12-09T08:00:00Z', 'Muster Verpackung GmbH', 1, 1, {}, 9000),
    Object.assign(verarbeitet('2026-12-10T08:00:00Z', 'Muster Verpackung GmbH', 3, 0), { eingangsweg: 'Postfach' }),
    Object.assign(zeile('2026-12-10T09:00:00Z', 'Muster Verpackung GmbH', 'Fehler'), { eingangsweg: 'Postfach' }),
    Object.assign(verarbeitet('2026-12-01T08:00:00Z', 'Muster Verpackung GmbH', 1, 0), { eingangsweg: 'Postfach' }),
  ];
  const b = berichte(zeilen)[0];
  assert.equal(b.woche.bestellungen, 3);
  assert.equal(b.woche.postfach, 1, 'nur verarbeitete Läufe der Woche zählen');
  const text = wb.wbBrief(b);
  const z = text.split('\n');
  const i = z.findIndex((x) => x.startsWith('Bestellungen verarbeitet: 3'));
  assert.equal(z[i + 1], 'davon über das Bestellpostfach: 1');
  // Gegenprobe: Woche ohne Postfach-Zeile
  const ohne = berichte(zeilen.filter((x) => x.eingangsweg !== 'Postfach'))[0];
  assert.equal(ohne.woche.postfach, 0);
  assert.ok(!wb.wbBrief(ohne).includes('Bestellpostfach'));
});
