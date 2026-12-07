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
    'Kopfzeilen, Summen, leere Zeilen und Hinweise sind keine Positionen',
    "In Textfeldern keine Anführungszeichen, auch keine typografischen. Stattdessen einfache Apostrophe (') oder weglassen."]) {
    assert.ok(s.includes(regel), regel);
  }
  assert.equal(s.split('\n').length, 11);
});

test('Systemnachricht: Regeln, dann das Schema als JSON', () => {
  const s = an.anfrageSystem();
  assert.ok(s.startsWith(an.ANFRAGE_SYSTEM + '\n\nAntworte nur mit einem JSON-Objekt nach diesem JSON-Schema'));
  assert.deepEqual(JSON.parse(s.slice(s.lastIndexOf('\n') + 1)), an.ANFRAGE_SCHEMA);
});

test('Schema: alle Felder Pflicht, keine zusaetzlichen, Menge und Preis duerfen null sein', () => {
  const sc = an.ANFRAGE_SCHEMA;
  assert.deepEqual(sc.required, ['kunde', 'bestelldatum', 'wunschliefertermin', 'positionen']);
  assert.equal(sc.additionalProperties, false);
  const p = sc.properties.positionen.items;
  assert.deepEqual(p.required, ['artikelnummer', 'bezeichnung', 'menge', 'einheit', 'einzelpreis', 'sicher', 'grund']);
  assert.deepEqual(Object.keys(p.properties), p.required);
  assert.equal(p.additionalProperties, false);
  assert.deepEqual(p.properties.menge.type, ['number', 'null']);
  assert.deepEqual(p.properties.einzelpreis.type, ['number', 'null']);
  assert.equal(p.properties.sicher.type, 'boolean');
  assert.equal(p.properties.artikelnummer.type, 'string');
});

test('Anfrage: json_object (kein json_schema), temperature 0, max_tokens 8000, keine Werkzeuge', () => {
  const a = an.anfrageBauen(null, 'Bestellung');
  assert.deepEqual(Object.keys(a), ['model', 'temperature', 'max_tokens', 'response_format', 'messages']);
  assert.equal(a.temperature, 0);
  assert.equal(a.max_tokens, 8000);
  assert.deepEqual(a.response_format, { type: 'json_object' });
  assert.deepEqual(a.messages[0], { role: 'system', content: an.anfrageSystem() });
  assert.equal(a.messages.length, 2);
  assert.equal(a.tools, undefined);
});

test('Text-PDF: Systemnachricht, dann eine Nutzernachricht mit dem getrimmten Text', () => {
  const a = an.anfrageBauen(null, '\n  Kunde Beispiel 01\nPos. 1 VP-1001 500 Stk  \n');
  assert.deepEqual(a.messages, [{ role: 'system', content: an.anfrageSystem() }, { role: 'user', content: [{
    type: 'text', text: 'Text der Bestellung, aus dem PDF gelesen:\n\nKunde Beispiel 01\nPos. 1 VP-1001 500 Stk\n\nErfasse sie.',
  }] }]);
});

test('Scan: das Bild als image_url (data-URL, JPEG), danach der feste Hinweis; ein Text wird dann nicht mitgeschickt', () => {
  const a = an.anfrageBauen('/9j/AAAA', 'Text, der nicht mitgeht');
  assert.deepEqual(a.messages, [{ role: 'system', content: an.anfrageSystem() }, { role: 'user', content: [
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/AAAA' } },
    { type: 'text', text: 'Die Bestellung liegt als Scan vor (Bild oben). Erfasse sie.' },
  ] }]);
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
