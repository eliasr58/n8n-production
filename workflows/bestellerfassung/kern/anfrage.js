// Bestellerfassung, Kernlogik: die Anfrage an Claude (Messages API) bauen.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Ein Text-PDF geht als Text in die Nachricht, ein Scan als
// JPEG-Bild. Die Antwort ist festes JSON nach ANFRAGE_SCHEMA, erzwungen ueber Structured Outputs
// (output_config.format, JSON-Schema); ergebnis.js prueft sie danach Position fuer Position.
// Feste Modell-ID; ein Wechsel ist eine Aenderung an genau dieser Stelle mit neuem Testlauf. Das Modell kennt weder
// temperature noch eine erzwungene Werkzeugwahl; Denken auf der niedrigsten Stufe (thinking between_tools).
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var ANFRAGE_MODELL = 'claude-sonnet-5-5';

var ANFRAGE_SYSTEM = [
  'Du überträgst eine Kundenbestellung (zum Beispiel ein Bestellformular) in das vorgegebene JSON-Format.',
  'Regeln:',
  '- Übernimm nur, was im Beleg steht. Nichts ergänzen, nichts schätzen, nichts aus Erfahrung einsetzen.',
  '- Fehlt ein Wert oder ist er nicht eindeutig lesbar, bleibt das Feld leer ("" bzw. null) und die Position bekommt sicher=false.',
  '- bezeichnung: Sorte bzw. Artikelbezeichnung, dahinter Topf- oder Traygröße, wenn angegeben.',
  '- menge: bestellte Anzahl als Zahl ohne Tausenderpunkt. einheit: so wie im Beleg (zum Beispiel Stk oder Tray).',
  '- einzelpreis: Zahl in Euro, nur wenn im Beleg angegeben, sonst null. Ein fehlender Preis allein macht eine Position nicht unsicher.',
  '- sicher=true nur, wenn Artikelnummer, Bezeichnung, Menge und Einheit eindeutig im Beleg stehen. grund: ein kurzer Satz.',
  '- Daten im Format TT.MM.JJJJ, wie im Beleg. Steht statt eines Datums etwas anderes da (zum Beispiel eine Kalenderwoche), übernimm es wörtlich.',
  '- Kopfzeilen, Summen, leere Zeilen und Hinweise sind keine Positionen.',
].join('\n');

var ANFRAGE_SCHEMA = {
  type: 'object',
  properties: {
    kunde: { type: 'string', description: 'Name des bestellenden Kunden, leer wenn nicht angegeben' },
    bestelldatum: { type: 'string', description: 'TT.MM.JJJJ, leer wenn nicht angegeben' },
    wunschliefertermin: { type: 'string', description: 'TT.MM.JJJJ oder Wortlaut, leer wenn nicht angegeben' },
    positionen: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          artikelnummer: { type: 'string' },
          bezeichnung: { type: 'string' },
          menge: { type: ['number', 'null'] },
          einheit: { type: 'string' },
          einzelpreis: { type: ['number', 'null'] },
          sicher: { type: 'boolean' },
          grund: { type: 'string', description: 'ein kurzer Satz' },
        },
        required: ['artikelnummer', 'bezeichnung', 'menge', 'einheit', 'einzelpreis', 'sicher', 'grund'],
        additionalProperties: false,
      },
    },
  },
  required: ['kunde', 'bestelldatum', 'wunschliefertermin', 'positionen'],
  additionalProperties: false,
};

// jpegBase64: das Scan-Bild als base64 (Zeichenkette) oder null; text: Textebene des PDF.
// Mit Bild geht nur das Bild, sonst der Text; ohne beides Abbruch.
function anfrageBauen(jpegBase64, text) {
  let inhalt;
  if (typeof jpegBase64 === 'string') {
    inhalt = [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
      { type: 'text', text: 'Die Bestellung liegt als Scan vor (Bild oben). Erfasse sie.' },
    ];
  } else {
    const t = String(text ?? '').trim();
    if (!t) throw new Error('PDF ohne Text und ohne Bild');
    inhalt = [{ type: 'text', text: 'Text der Bestellung, aus dem PDF gelesen:\n\n' + t + '\n\nErfasse sie.' }];
  }
  return {
    model: ANFRAGE_MODELL,
    max_tokens: 8000,
    thinking: { type: 'between_tools' },
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: ANFRAGE_SCHEMA } },
    system: ANFRAGE_SYSTEM,
    messages: [{ role: 'user', content: inhalt }],
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ANFRAGE_MODELL, ANFRAGE_SYSTEM, ANFRAGE_SCHEMA, anfrageBauen };
}
