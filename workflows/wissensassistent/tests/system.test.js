'use strict';
// system.js: Systemtext und Anfrage an Claude, eine Quelle fuer Messreihe und Workflow. Der Text ist der von Lauf R3 plus Regel 5 (B2).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const sy = require('../kern/system.js');
const sw = require('../kern/schwelle.js');
const ko = require('../kern/korpus.js');

// Wortlaut des Systemtexts der Messreihe S6/S7 (messung.mjs vor dem Umzug nach kern/, 15.12.2026)
const R3 = [
  'Du beantwortest Fragen von Beschäftigten der Lindachried Maschinenbau GmbH. Grundlage sind ausschließlich die Auszüge in der Nachricht.',
  'Regeln:',
  '1. Verwende nur, was in den Auszügen steht. Kein Allgemeinwissen, keine Annahmen.',
  '2. Belege jede Aussage mit der Quelle in genau dieser Form: [ID §Nr], zum Beispiel [SV-02 §4]. Nutze nur Quellen, die über einem Auszug stehen.',
  '3. Steht die Antwort nicht in den Auszügen, antworte nur mit dem Wort KEINE_ANTWORT.',
  '4. Antworte auf Deutsch, knapp, in höchstens drei Sätzen.',
].join('\n');

// Seit 15.12.2026 (Sitzung B2, Entscheidung Elias 19:05 Nr. 2): Regel 5 zu Zahlen, sonst unveraendert R3.
const REGEL5 = '5. Nenne nur Zahlen, die wörtlich in den Auszügen stehen, mit der Einheit wie dort. Wiederhole keine Zahl aus der Frage, '
  + 'auch nicht, um sie zu verneinen. Rechne nichts aus, auch keine Summen, Differenzen oder Aufschläge.';

test('SY_SYSTEM = Systemtext von Lauf R3 (Regeln 1-4 byte-gleich) plus Regel 5 zu Zahlen', () => {
  const h = (s) => crypto.createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
  assert.ok(sy.SY_SYSTEM.startsWith(R3 + '\n'));
  assert.equal(sy.SY_SYSTEM, R3 + '\n' + REGEL5);
  assert.equal(h(sy.SY_SYSTEM), h(R3 + '\n' + REGEL5));
});

test('SY_MARKE ist SW_MARKE: eine Absage des Modells wird zum festen Text', () => {
  assert.equal(sy.SY_MARKE, sw.SW_MARKE);
  assert.ok(sy.SY_SYSTEM.includes(sw.SW_MARKE));
  assert.equal(sw.swEndantwort(sy.SY_MARKE).text, sw.SW_KEINE_ANTWORT);
});

test('syNachricht: Auszuege mit Zitierform wie koZitat, dann die Frage', () => {
  const geliefert = [
    { dokument: 'SV-02', abschnitte: ['4'], titel: 'Hydraulik', text: 'HLP 46, 25 Liter.' },
    { dokument: 'AL-01', abschnitte: ['2', '3'], titel: 'Urlaub', text: 'Antrag zwei Wochen vorher.' },
  ];
  const n = sy.syNachricht(geliefert, 'Welches Öl?');
  assert.equal(n, 'Auszüge:\n\n' + ko.koZitat('SV-02', '4') + ' Hydraulik\nHLP 46, 25 Liter.\n\n'
    + ko.koZitat('AL-01', '2') + ' ' + ko.koZitat('AL-01', '3') + ' Urlaub\nAntrag zwei Wochen vorher.\n\nFrage: Welches Öl?');
});

test('syAnfrage: Modell, Grenze, Effort low, Systemtext, eine Nutzernachricht', () => {
  const a = sy.syAnfrage('N');
  assert.deepEqual(a, { model: 'claude-sonnet-5-5', max_tokens: 4000, output_config: { effort: 'low' }, system: sy.SY_SYSTEM,
    messages: [{ role: 'user', content: 'N' }] });
});

test('syAntworttext: Textbloecke verbunden, Verweigerung und Unlesbares -> leer', () => {
  assert.equal(sy.syAntworttext({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'A ' }, { type: 'thinking', thinking: 'x' },
    { type: 'text', text: 'B' }] }), 'A B');
  assert.equal(sy.syAntworttext({ stop_reason: 'refusal', content: [{ type: 'text', text: 'A' }] }), '');
  for (const v of [null, undefined, {}, { content: 'x' }, 'text']) assert.equal(sy.syAntworttext(v), '', String(v));
});
