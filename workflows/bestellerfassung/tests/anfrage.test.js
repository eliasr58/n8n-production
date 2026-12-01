'use strict';
// anfrage.js: Systemtext, Schema und Anfrage an die Messages API. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const an = require('../kern/anfrage.js');

test('feste Modell-ID claude-sonnet-5-5, kein Alias mit Datum oder Familie', () => {
  assert.equal(an.ANFRAGE_MODELL, 'claude-sonnet-5-5');
  assert.equal(an.anfrageBauen(null, 'x').model, 'claude-sonnet-5-5');
});

test('Systemtext: neutral, ohne Branche; die Regeln stehen darin', () => {
  const s = an.ANFRAGE_SYSTEM;
  assert.ok(s.startsWith('Du überträgst eine Kundenbestellung (zum Beispiel ein Bestellformular) in das vorgegebene JSON-Format.\n'));
  for (const regel of ['Nichts ergänzen, nichts schätzen', 'bekommt sicher=false', 'Ein fehlender Preis allein macht eine Position nicht unsicher',
    'sicher=true nur, wenn Artikelnummer, Bezeichnung, Menge und Einheit eindeutig im Beleg stehen', 'übernimm es wörtlich',
    'Kopfzeilen, Summen, leere Zeilen und Hinweise sind keine Positionen']) {
    assert.ok(s.includes(regel), regel);
  }
  assert.equal(s.split('\n').length, 10);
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

test('Anfrage: Grenzen und Structured Outputs, keine temperature, keine Werkzeuge', () => {
  const a = an.anfrageBauen(null, 'Bestellung');
  assert.deepEqual(Object.keys(a), ['model', 'max_tokens', 'thinking', 'output_config', 'system', 'messages']);
  assert.equal(a.max_tokens, 8000);
  assert.deepEqual(a.thinking, { type: 'between_tools' });
  assert.deepEqual(a.output_config, { effort: 'medium', format: { type: 'json_schema', schema: an.ANFRAGE_SCHEMA } });
  assert.equal(a.system, an.ANFRAGE_SYSTEM);
  assert.equal(a.temperature, undefined);
  assert.equal(a.tools, undefined);
});

test('Text-PDF: eine Nutzernachricht mit dem getrimmten Text', () => {
  const a = an.anfrageBauen(null, '\n  Kunde Beispiel 01\nPos. 1 VP-1001 500 Stk  \n');
  assert.deepEqual(a.messages, [{ role: 'user', content: [{
    type: 'text', text: 'Text der Bestellung, aus dem PDF gelesen:\n\nKunde Beispiel 01\nPos. 1 VP-1001 500 Stk\n\nErfasse sie.',
  }] }]);
});

test('Scan: das Bild als base64-JPEG, danach der feste Hinweis; ein Text wird dann nicht mitgeschickt', () => {
  const a = an.anfrageBauen('/9j/AAAA', 'Text, der nicht mitgeht');
  assert.deepEqual(a.messages, [{ role: 'user', content: [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/AAAA' } },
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
  assert.equal(an.anfrageBauen(Buffer.from([1]), 'Text').messages[0].content[0].type, 'text');
});

test('gleiche Eingabe, gleiche Anfrage; als JSON verlustfrei', () => {
  const a = an.anfrageBauen(null, 'Bestellung');
  assert.deepEqual(a, an.anfrageBauen(null, 'Bestellung'));
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});

test('Fehlertext ohne ": " (der Code-Node schneidet bis dorthin ab)', () => {
  assert.throws(() => an.anfrageBauen(null, ''), (e) => !e.message.includes(': '));
});
