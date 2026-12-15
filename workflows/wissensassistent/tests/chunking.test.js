'use strict';
// chunking.js: drei Varianten, jede Variante deckt den ganzen Text ab und jedes Stueck kennt Dokument, Abteilung, Abschnitte.
const test = require('node:test');
const assert = require('node:assert/strict');
const ch = require('../werkzeuge/chunking.js');
const h = require('./hilfen.js');

const doks = h.korpus();
const lang = h.dok({ abschnitte: [
  { nr: '1', titel: 'Lang', text: Array.from({ length: 40 }, (_, i) => 'Satz Nummer ' + (i + 1) + ' beschreibt einen erfundenen Arbeitsschritt.').join(' ') },
  { nr: '2', titel: 'Kurz', text: 'Ein kurzer Abschnitt.' },
] });

test('A: kein Stueck laenger als zeichen, Fenster ueberlappen, beginnen an Wortgrenzen', () => {
  const s = ch.chFest(lang, { zeichen: 300, ueberlappung: 60 });
  assert.ok(s.length >= 6, String(s.length));
  for (const x of s) assert.ok(x.bis - x.von <= 300 && x.text.length <= 300, x.id);
  for (let i = 1; i < s.length; i++) {
    assert.ok(s[i].von < s[i - 1].bis, 'Ueberlappung fehlt bei ' + s[i].id);
    assert.ok(s[i].von > s[i - 1].von, 'kein Fortschritt bei ' + s[i].id);
    assert.match(s[i].text, /^\S/);
  }
});

test('A: ohne Ueberlappung schliessen die Fenster lueckenlos an, der ganze Text ist abgedeckt', () => {
  const s = ch.chFest(lang, { zeichen: 300, ueberlappung: 0 });
  assert.equal(s[0].von, 0);
  for (let i = 1; i < s.length; i++) assert.equal(s[i].von, s[i - 1].bis, s[i].id);
  const gesamt = lang.abschnitte.map((a) => a.nr + ' ' + a.titel + '\n' + a.text).join('\n\n');
  assert.equal(s[s.length - 1].bis, gesamt.length);
  assert.equal(s.map((x) => x.text).join(' ').replace(/\s+/g, ' '), gesamt.replace(/\s+/g, ' '));
});

test('A: ein Fenster ueber die Abschnittsgrenze nennt beide Abschnitte', () => {
  const s = ch.chFest(lang, { zeichen: 300, ueberlappung: 60 });
  const letzt = s[s.length - 1];
  assert.ok(letzt.abschnitte.includes('2'), JSON.stringify(letzt.abschnitte));
  assert.deepEqual(s[0].abschnitte, ['1']);
  assert.ok(s.some((x) => x.abschnitte.length === 2), 'kein Stueck ueber der Grenze');
});

test('A: ungueltige Optionen werden abgewiesen', () => {
  assert.throws(() => ch.chFest(lang, { zeichen: 10 }), /zeichen/);
  assert.throws(() => ch.chFest(lang, { zeichen: 300, ueberlappung: 150 }), /ueberlappung/);
  assert.throws(() => ch.chFest(lang, { zeichen: 300, ueberlappung: -1 }), /ueberlappung/);
  assert.throws(() => ch.chAbschnitt(lang, { maxZeichen: 1.5 }), /maxZeichen/);
});

test('B: je Abschnitt ein Stueck, langer Abschnitt an Satzgrenzen geteilt, Nummer bleibt', () => {
  const s = ch.chAbschnitt(lang, { maxZeichen: 400 });
  const eins = s.filter((x) => x.abschnitte[0] === '1');
  assert.ok(eins.length >= 5, String(eins.length));
  for (const x of eins) {
    assert.ok(x.text.length <= 400, x.id);
    assert.match(x.text, /\.$/);
  }
  assert.equal(eins.map((x) => x.text).join(' '), lang.abschnitte[0].text);
  assert.deepEqual(s.filter((x) => x.abschnitte[0] === '2').map((x) => x.text), ['Ein kurzer Abschnitt.']);
});

test('chSaetze: ein einzelner Satz ueber der Grenze bleibt ganz', () => {
  const satz = 'Ein sehr langer Satz ' + 'mit vielen Woertern '.repeat(10) + 'am Ende.';
  assert.deepEqual(ch.chSaetze(satz + ' Kurz.', 50), [satz, 'Kurz.']);
});

test('C: wie B, mit Dokument- und Abschnittstitel davor', () => {
  const b = ch.chAbschnitt(h.dok());
  const c = ch.chAbschnittKopf(h.dok());
  assert.equal(c.length, b.length);
  assert.equal(c[0].text, 'Testanleitung - 1 Eins\nErster Abschnitt mit etwas Text.');
  assert.equal(b[0].text, 'Erster Abschnitt mit etwas Text.');
});

test('Korpus: alle Varianten, jedes Stueck mit Dokument, Abteilung und Abschnitten des Dokuments; IDs eindeutig', () => {
  const zahl = {};
  for (const v of ch.CH_VARIANTEN) {
    const alle = doks.flatMap((d) => ch.chZerlege(d, v).map((s) => ({ s, d })));
    zahl[v] = alle.length;
    assert.equal(new Set(alle.map((x) => x.s.id)).size, alle.length, v);
    for (const { s, d } of alle) {
      assert.equal(s.dokument, d.id);
      assert.equal(s.abteilung, d.abteilung);
      assert.equal(s.variante, v);
      assert.ok(s.abschnitte.length >= 1 && s.abschnitte.every((n) => d.abschnitte.some((a) => a.nr === n)), s.id);
      assert.ok(s.text.length > 0, s.id);
    }
  }
  const abschnitte = doks.reduce((n, d) => n + d.abschnitte.length, 0);
  assert.equal(zahl.B, abschnitte, 'B: ein Stueck je Abschnitt (keiner ist laenger als 1200 Zeichen)');
  assert.equal(zahl.C, abschnitte);
  assert.ok(zahl.A < zahl.B, JSON.stringify(zahl));
});

test('chZerlege: unbekannte Variante ist ein Fehler', () => {
  assert.throws(() => ch.chZerlege(h.dok(), 'D'), /Variante unbekannt/);
});
