'use strict';
// antwort.js: Antwort der Chat Completions API (OpenAI-Format, IONOS) pruefen, neuer Versuch, Ausweg PRUEFEN.
// Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const an = require('../kern/anfrage.js');
const aw = require('../kern/antwort.js');
const er = require('../kern/ergebnis.js');

const S = an.ANFRAGE_SCHEMA;
const GRUND = 'KI-Antwort unvollständig, bitte von Hand prüfen';
const LISTE = [{ artikelnummer: 'VP-1001', einheit: 'Stk' }, { artikelnummer: 'VP-2010', einheit: 'Rolle' }];
// Seit 08.12.2026 mit den neuen Feldern (Zahlen duerfen Text oder Zahl sein); ergZeilen liest nur Zahlen, daher hier Zahlen.
const ERFASSUNG = {
  kunde: 'Kunde Beispiel 01', bestelldatum: '01.12.2026', wunschliefertermin: '14.12.2026',
  seiten: 1, seiten_laut_beleg: null, anzahl_positionen: 2, anzahl_bestellungen: 1, belegsumme: '',
  positionen: [
    { artikelnummer: 'VP-1001', bezeichnung: 'Faltkarton', menge: 500, einheit: 'Stk', einzelpreis: 0.48, preiseinheit: '', rabatt: '',
      gesamtpreis: '', sicher: true, grund: 'eindeutig' },
    { artikelnummer: 'VP-2010', bezeichnung: 'Packband', menge: 36, einheit: 'Rolle', einzelpreis: null, preiseinheit: '', rabatt: '',
      gesamtpreis: '', sicher: true, grund: 'eindeutig' },
  ],
};
const antwort = (content, finish = 'stop') => ({
  model: 'Qwen/Qwen3.8-27B',
  choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content, reasoning: 'Denken {' } }],
  usage: { prompt_tokens: 1, completion_tokens: 2 },
});
const status = (zeilen) => zeilen.slice(3).map((z) => z.G);

test('gueltig: stop, JSON, Schema erfuellt; das Denken wird nicht gelesen', () => {
  assert.deepEqual(aw.antwPruefen(antwort(JSON.stringify(ERFASSUNG)), S), { ok: true, erfassung: ERFASSUNG, fehler: '' });
});

test('gueltig: Zeilen genau wie ergZeilen', () => {
  const p = aw.antwPruefen(antwort(JSON.stringify(ERFASSUNG)), S);
  assert.deepEqual(aw.antwZeilen(p, LISTE, er.ergZeilen), er.ergZeilen(ERFASSUNG, LISTE));
  assert.deepEqual(status(aw.antwZeilen(p, LISTE, er.ergZeilen)), ['OK', 'OK']);
});

// Punkt 5 des Auftrags vom 04.12.2026: abgeschnittene Antwort -> alle Zeilen PRUEFEN.
// Der Inhalt ist vollstaendiges JSON mit Leerraum danach (so endete Lauf 17503 sinngemaess); JSON.parse liest es,
// und ohne die Pruefung von finish_reason wuerden beide Positionen OK.
test('abgeschnitten (finish_reason length), Inhalt lesbar: alle Zeilen PRUEFEN mit festem Grund', () => {
  const p = aw.antwPruefen(antwort(JSON.stringify(ERFASSUNG) + '\n \r  \r  \r ', 'length'), S);
  assert.equal(p.ok, false);
  assert.equal(p.fehler, 'Antwort unvollstaendig - finish_reason length');
  const z = aw.antwZeilen(p, LISTE, er.ergZeilen);
  assert.equal(z.length, 5);
  assert.deepEqual(status(z), ['PRÜFEN', 'PRÜFEN']);
  assert.ok(z.slice(3).every((x) => x.H === GRUND));
  assert.deepEqual(z.slice(0, 3), er.ergZeilen(ERFASSUNG, LISTE).slice(0, 3), 'Kopf bleibt lesbar');
  assert.equal(z[3].B, 'VP-1001', 'Position bleibt lesbar');
});

test('abgeschnitten mitten im JSON: eine leere Position PRUEFEN mit festem Grund', () => {
  const p = aw.antwPruefen(antwort('{"kunde":"Kunde Beispiel 01","positionen":[{"artikelnummer":"VP-1001"', 'length'), S);
  assert.deepEqual(p, { ok: false, erfassung: null, fehler: 'Antwort unvollstaendig - finish_reason length' });
  const z = aw.antwZeilen(p, LISTE, er.ergZeilen);
  assert.equal(z.length, 4);
  assert.deepEqual(z[3], { A: 1, B: '', C: '', D: '', E: '', F: '', G: 'PRÜFEN', H: GRUND });
});

test('nie eine Zeile OK ohne gueltige Antwort', () => {
  const ungueltig = [
    antwort(JSON.stringify(ERFASSUNG), 'length'),
    antwort(JSON.stringify(ERFASSUNG), null),
    antwort(JSON.stringify(ERFASSUNG), 'content_filter'),
    antwort('{kaputt'),
    antwort(''),
    antwort(JSON.stringify({ ...ERFASSUNG, extra: 1 })),
    // seit 08.12.2026 ist Menge als Text gueltig (wie gedruckt); ungueltig bleibt ein anderer Typ
    antwort(JSON.stringify({ ...ERFASSUNG, positionen: [{ ...ERFASSUNG.positionen[0], menge: true }] })),
    { choices: [] },
    null,
  ];
  for (const a of ungueltig) {
    const p = aw.antwPruefen(a, S);
    assert.equal(p.ok, false, JSON.stringify(a));
    const z = aw.antwZeilen(p, LISTE, er.ergZeilen);
    assert.ok(z.length >= 4);
    assert.ok(z.slice(3).every((x) => x.G === 'PRÜFEN' && x.H === GRUND), JSON.stringify(a));
  }
  assert.ok(aw.antwZeilen(undefined, LISTE, er.ergZeilen).slice(3).every((x) => x.G === 'PRÜFEN'));
  assert.ok(aw.antwZeilen({ ok: 'true', erfassung: ERFASSUNG }, LISTE, er.ergZeilen).slice(3).every((x) => x.G === 'PRÜFEN'),
    'ok nur als true, nicht als Zeichenkette');
});

test('Fehlerarten und ihre Texte', () => {
  assert.deepEqual(aw.antwPruefen({}, S), { ok: false, erfassung: null, fehler: 'Antwort ohne choices' });
  assert.equal(aw.antwPruefen({ choices: [{ message: { content: '{}' } }] }, S).fehler, 'Antwort unvollstaendig - finish_reason unbekannt');
  assert.equal(aw.antwPruefen(antwort('  '), S).fehler, 'Antwort ohne Inhalt');
  assert.equal(aw.antwPruefen(antwort('{kaputt'), S).fehler, 'Antwort ist kein gueltiges JSON');
  assert.equal(aw.antwPruefen(antwort('<think>x</think>{}'), S).fehler, 'Antwort ist kein gueltiges JSON');
  assert.match(aw.antwPruefen(antwort('{}'), S).fehler, /^Schemafehler - \$\.kunde fehlt; /);
});

test('Schemapruefung: Typen, Pflichtfelder, keine zusaetzlichen Felder, Positionen einzeln', () => {
  assert.deepEqual(aw.antwSchemaFehler(ERFASSUNG, S), []);
  assert.deepEqual(aw.antwSchemaFehler([], S), ['$ hat Typ array, erwartet object']);
  const p0 = ERFASSUNG.positionen[0];
  assert.deepEqual(aw.antwSchemaFehler({ ...ERFASSUNG, positionen: [{ ...p0, menge: null, einzelpreis: 1 }] }, S), []);
  assert.deepEqual(aw.antwSchemaFehler({ ...ERFASSUNG, positionen: [{ ...p0, sicher: 'ja' }] }, S),
    ['$.positionen[0].sicher hat Typ string, erwartet boolean']);
  const ohne = { ...p0 }; delete ohne.grund;
  assert.deepEqual(aw.antwSchemaFehler({ ...ERFASSUNG, positionen: [ohne, { ...p0, farbe: 'rot' }] }, S),
    ['$.positionen[0].grund fehlt', '$.positionen[1].farbe ist nicht vorgesehen']);
  assert.deepEqual(aw.antwSchemaFehler({ ...ERFASSUNG, positionen: {} }, S), ['$.positionen hat Typ object, erwartet array']);
});

test('neuer Versuch: dieselbe Anfrage plus genau ein Hinweis; die alte Anfrage bleibt unveraendert', () => {
  const a = an.anfrageBauen(null, 'Bestellung');
  const kopie = JSON.parse(JSON.stringify(a));
  const n = aw.antwNeueAnfrage(a, 'Antwort unvollstaendig - finish_reason length');
  assert.deepEqual(a, kopie);
  assert.deepEqual({ ...n, messages: n.messages.slice(0, 2) }, a);
  assert.equal(n.messages.length, 3);
  assert.deepEqual(n.messages[2], { role: 'user', content: 'Die vorige Antwort war ungültig (Antwort unvollstaendig - finish_reason length). ' +
    'Antworte nur mit dem vollständigen JSON-Objekt nach dem Schema, ohne Anführungszeichen in Textfeldern.' });
});

test('Fehlertexte ohne ": " (der Code-Node schneidet bis dorthin ab)', () => {
  for (const a of [{}, antwort('{}', 'length'), antwort(''), antwort('{x'), antwort('{}')]) {
    assert.ok(!aw.antwPruefen(a, S).fehler.includes(': '), JSON.stringify(a));
  }
});
