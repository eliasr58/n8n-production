'use strict';
// anfrage.js: Systemtext, Schema und Anfrage an die Chat Completions API (OpenAI-Format, IONOS). Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const an = require('../kern/anfrage.js');

test('feste Modell-ID Qwen/Qwen3.8-27B', () => {
  assert.equal(an.ANFRAGE_MODELL, 'Qwen/Qwen3.8-27B');
  assert.equal(an.anfrageBauen(null, 'x').model, 'Qwen/Qwen3.8-27B');
});

test('Systemtext: neutral, ohne Branche; die Regeln stehen darin', () => {
  const s = an.ANFRAGE_SYSTEM;
  assert.ok(s.startsWith('Du überträgst eine Kundenbestellung (zum Beispiel ein Bestellformular) in das vorgegebene JSON-Format.\n'));
  for (const regel of ['Nichts ergänzen, nichts schätzen', 'bekommt sicher=false', 'Ein fehlender Preis allein macht eine Position nicht unsicher',
    'sicher=true nur, wenn Artikelnummer, Bezeichnung, Menge und Einheit eindeutig im Beleg stehen', 'übernimm es wörtlich',
    'Kopfzeilen, Überträge, Zwischensummen, Summen, leere Zeilen und Hinweise sind keine Positionen',
    'Nie der Empfänger', 'Nicht umrechnen', 'preiseinheit', 'Lies alle Seiten und alle Bilder', 'anzahl_positionen', 'belegsumme',
    "In Textfeldern keine Anführungszeichen, auch keine typografischen. Stattdessen einfache Apostrophe (') oder weglassen."]) {
    assert.ok(s.includes(regel), regel);
  }
  assert.equal(s.split('\n').length, 18);
});

test('Systemnachricht: Regeln, dann das Schema als JSON', () => {
  const s = an.anfrageSystem();
  assert.ok(s.startsWith(an.ANFRAGE_SYSTEM + '\n\nAntworte nur mit einem JSON-Objekt nach diesem JSON-Schema'));
  assert.deepEqual(JSON.parse(s.slice(s.lastIndexOf('\n') + 1)), an.ANFRAGE_SCHEMA);
});

test('Schema: alle Felder Pflicht, keine zusaetzlichen; Zahlen als Text (Zahl geduldet), Seiten und Anzahlen ganzzahlig', () => {
  const sc = an.ANFRAGE_SCHEMA;
  assert.deepEqual(sc.required, ['kunde', 'bestelldatum', 'wunschliefertermin', 'seiten', 'seiten_laut_beleg', 'anzahl_positionen',
    'anzahl_bestellungen', 'belegsumme', 'positionen']);
  assert.deepEqual(Object.keys(sc.properties), sc.required);
  assert.equal(sc.additionalProperties, false);
  for (const f of ['seiten', 'seiten_laut_beleg', 'anzahl_positionen', 'anzahl_bestellungen']) assert.deepEqual(sc.properties[f].type, ['integer', 'null'], f);
  assert.deepEqual(sc.properties.belegsumme.type, ['string', 'number', 'null']);
  const p = sc.properties.positionen.items;
  assert.deepEqual(p.required, ['artikelnummer', 'bezeichnung', 'menge', 'einheit', 'einzelpreis', 'preiseinheit', 'rabatt',
    'gesamtpreis', 'sicher', 'grund']);
  assert.deepEqual(Object.keys(p.properties), p.required);
  assert.equal(p.additionalProperties, false);
  for (const f of ['menge', 'einzelpreis', 'rabatt', 'gesamtpreis']) assert.deepEqual(p.properties[f].type, ['string', 'number', 'null'], f);
  assert.deepEqual(p.properties.preiseinheit.type, ['string', 'null']);
  assert.equal(p.properties.sicher.type, 'boolean');
  assert.equal(p.properties.artikelnummer.type, 'string');
});

test('Anfrage: json_object (kein json_schema), temperature 0, max_tokens 16000, keine Werkzeuge', () => {
  const a = an.anfrageBauen(null, 'Bestellung');
  assert.deepEqual(Object.keys(a), ['model', 'temperature', 'max_tokens', 'response_format', 'messages']);
  assert.equal(a.temperature, 0);
  assert.equal(a.max_tokens, 16000);
  assert.equal(an.ANFRAGE_MAX_TOKENS, 16000);
  assert.deepEqual(a.response_format, { type: 'json_object' });
  assert.deepEqual(a.messages[0], { role: 'system', content: an.anfrageSystem() });
  assert.equal(a.messages.length, 2);
  assert.equal(a.tools, undefined);
});

const VORWEG = 'Empfänger des Belegs (der Betrieb, der die Bestellung bekommt, nie der Kunde) ist Lieferant Beispiel.';

test('Text-PDF: Systemnachricht, dann eine Nutzernachricht mit Empfaenger, Seitenzahl und dem getrimmten Text', () => {
  const a = an.anfrageBauen(null, '\n  Kunde Beispiel 01\nPos. 1 VP-1001 500 Stk  \n', { empfaenger: ' Lieferant Beispiel ', seiten: 1 });
  assert.deepEqual(a.messages, [{ role: 'system', content: an.anfrageSystem() }, { role: 'user', content: [{
    type: 'text', text: VORWEG + ' Text der Bestellung, aus dem PDF gelesen (1 Seite):\n\nKunde Beispiel 01\nPos. 1 VP-1001 500 Stk\n\nErfasse sie.',
  }] }]);
});

test('Text-PDF mit mehreren Seiten: Seitenmarken nur, wenn die Leerzeilen genau die Seiten trennen', () => {
  assert.equal(an.anfrageText('A\nB\n\nC', 2), '--- Seite 1 von 2 ---\nA\nB\n\n--- Seite 2 von 2 ---\nC');
  assert.equal(an.anfrageText('A\n\nB\n\nC', 2), 'A\n\nB\n\nC');
  assert.equal(an.anfrageText('A\n\nB', 1), 'A\n\nB');
  assert.equal(an.anfrageText('A\n\nB', undefined), 'A\n\nB');
  const t = an.anfrageBauen(null, 'A\n\nB', { empfaenger: 'X', seiten: 2 }).messages[1].content[0].text;
  assert.ok(t.includes('(2 Seiten):\n\n--- Seite 1 von 2 ---\nA\n\n--- Seite 2 von 2 ---\nB'), t);
});

test('ohne Empfaenger: die Nachricht sagt es ausdruecklich', () => {
  const t = an.anfrageBauen(null, 'Bestellung').messages[1].content[0].text;
  assert.ok(t.startsWith('Empfänger des Belegs (der Betrieb, der die Bestellung bekommt, nie der Kunde) ist nicht angegeben.'), t);
});

test('Scan: das Bild als image_url (data-URL, JPEG), danach der Hinweis; ein Text wird dann nicht mitgeschickt', () => {
  const a = an.anfrageBauen('/9j/AAAA', 'Text, der nicht mitgeht', { empfaenger: 'Lieferant Beispiel' });
  assert.deepEqual(a.messages, [{ role: 'system', content: an.anfrageSystem() }, { role: 'user', content: [
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/AAAA' } },
    { type: 'text', text: VORWEG + ' Die Bestellung liegt als Scan vor (1 Bild, oben). Erfasse sie.' },
  ] }]);
});

test('Scan mit mehreren Seiten: alle Bilder in Seitenfolge, dann der Hinweis mit der Zahl', () => {
  const a = an.anfrageBauen(['/9j/AAAA', '/9j/BBBB', '/9j/CCCC'], '', { empfaenger: 'Lieferant Beispiel' });
  const c = a.messages[1].content;
  assert.deepEqual(c.slice(0, 3).map((x) => x.image_url.url.slice(-4)), ['AAAA', 'BBBB', 'CCCC']);
  assert.equal(c[3].text, VORWEG + ' Die Bestellung liegt als Scan vor (3 Bilder, eines je Seite, oben). Erfasse sie.');
  assert.equal(c.length, 4);
});

test('ohne Bild und ohne Text: Abbruch', () => {
  for (const text of [undefined, null, '', '   \n\t ']) {
    assert.throws(() => an.anfrageBauen(null, text), { message: 'PDF ohne Text und ohne Bild' }, JSON.stringify(text));
  }
  assert.throws(() => an.anfrageBauen(undefined, ''), { message: 'PDF ohne Text und ohne Bild' });
});

test('Bild nur als Zeichenkette: anderes zaehlt als kein Bild', () => {
  assert.throws(() => an.anfrageBauen(Buffer.from([1]), ''), { message: 'PDF ohne Text und ohne Bild' });
  assert.equal(an.anfrageBauen(Buffer.from([1]), 'Text').messages[1].content[0].type, 'text');
});

test('gleiche Eingabe, gleiche Anfrage; als JSON verlustfrei', () => {
  const a = an.anfrageBauen(null, 'Bestellung');
  assert.deepEqual(a, an.anfrageBauen(null, 'Bestellung'));
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});

test('Fehlertext ohne ": " (der Code-Node schneidet bis dorthin ab)', () => {
  assert.throws(() => an.anfrageBauen(null, ''), (e) => !e.message.includes(': '));
});
