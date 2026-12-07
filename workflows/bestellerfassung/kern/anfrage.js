// Bestellerfassung, Kernlogik: die Anfrage an das Modell bauen (Chat Completions, OpenAI-Format; IONOS AI Model Hub).
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Ein Text-PDF geht als Text in die Nachricht (mit Seitenmarken,
// wenn sich die Seiten trennen lassen), ein Scan als alle seine Bilder (image_url mit data-URL, JPEG, in Seitenfolge).
// Die Antwort ist ein JSON-Objekt (response_format json_object); das Schema ANFRAGE_SCHEMA steht im Systemtext, antwort.js
// prueft die Antwort selbst dagegen. Kein json_schema: damit lief das Modell am 03.12.2026 nach einem typografischen
// Anfuehrungszeichen in eine Leerraum-Schleife bis max_tokens (Lauf 17503). Deshalb auch die Regel gegen
// Anfuehrungszeichen in Textfeldern.
// Seit 08.12.2026: Zahlen als Text wie gedruckt (pruefung.js bestimmt das Zahlenformat und rechnet nach), Preiseinheit,
// Rabatt und Positionsbetrag je Position, Seiten, Zahl der Positionen und Bestellungen, Belegsumme; der Empfaenger (der
// Betrieb, der die Bestellung bekommt) steht in der Nutzernachricht, damit er nie als Kunde erfasst wird.
// Feste Modell-ID; ein Wechsel ist eine Aenderung an genau dieser Stelle mit neuem Testlauf. temperature 0.
// Das Modell denkt vor der Antwort (Denk-Token zaehlen in max_tokens); 16000 (vorher 8000: 33 Positionen brauchten 5801,
// Lauf 17556).
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var ANFRAGE_MODELL = 'Qwen/Qwen3.8-27B';
var ANFRAGE_MAX_TOKENS = 16000;

var ANFRAGE_SYSTEM = [
  'Du überträgst eine Kundenbestellung (zum Beispiel ein Bestellformular) in das vorgegebene JSON-Format.',
  'Regeln:',
  '- Übernimm nur, was im Beleg steht. Nichts ergänzen, nichts schätzen, nichts umrechnen, nichts aus Erfahrung einsetzen.',
  '- Fehlt ein Wert oder ist er nicht eindeutig lesbar, bleibt das Feld leer ("" bzw. null) und die Position bekommt sicher=false.',
  '- kunde: der Besteller, also die Firma, von der der Beleg kommt. Nie der Empfänger, der in der Nachricht genannt ist. Ist der Besteller nicht eindeutig, bleibt kunde leer.',
  '- bezeichnung: Sorte bzw. Artikelbezeichnung, dahinter Topf- oder Traygröße, wenn angegeben.',
  "- menge, einzelpreis, gesamtpreis, rabatt, belegsumme: als Text genau so, wie die Zahl im Beleg steht, mit allen Punkten und Kommas (zum Beispiel '1.250', '5,000', '0,92'). Nicht umrechnen. Leer, wenn nicht angegeben.",
  '- einheit: so wie im Beleg (zum Beispiel Stk, pcs oder Rolle).',
  "- preiseinheit: gilt der Einzelpreis für mehrere Einheiten (zum Beispiel 'je 100', 'Preis/100', 'per C', 'pro 1000 Stk'), steht hier diese Angabe wörtlich, sonst leer.",
  '- gesamtpreis: der Betrag der Position, wie er im Beleg steht (Spalte Gesamt, Betrag, Amount), sonst leer. rabatt: Rabatt der Position in Prozent, sonst leer.',
  '- Ein fehlender Preis allein macht eine Position nicht unsicher. sicher=true nur, wenn Artikelnummer, Bezeichnung, Menge und Einheit eindeutig im Beleg stehen. grund: ein kurzer Satz.',
  '- Daten im Format TT.MM.JJJJ, wie im Beleg. Steht statt eines Datums etwas anderes da (zum Beispiel eine Kalenderwoche), übernimm es wörtlich.',
  '- Positionen sind alle Zeilen mit Menge oder Betrag, auch ohne Artikelnummer (Fracht, Zeugnis, Pauschale). Kopfzeilen, Überträge, Zwischensummen, Summen, leere Zeilen und Hinweise sind keine Positionen.',
  '- Lies alle Seiten und alle Bilder. Stehen mehrere Bestellungen im Beleg, überträgst du die Positionen aller Bestellungen.',
  "- seiten: Zahl der Seiten, die dir vorliegen. seiten_laut_beleg: steht im Beleg 'Seite x von y' oder 'Blatt x/y', dann y, sonst null.",
  '- anzahl_positionen: Zahl der Positionen im ganzen Beleg, gezählt bevor du überträgst. anzahl_bestellungen: Zahl der getrennten Bestellungen im Beleg (eigene Bestellnummer oder eigener Besteller).',
  '- belegsumme: die im Beleg gedruckte Summe der Positionsbeträge (Gesamtbetrag oder Summe netto; folgt ein Kopfrabatt, die Zwischensumme davor), sonst leer.',
  "- In Textfeldern keine Anführungszeichen, auch keine typografischen. Stattdessen einfache Apostrophe (') oder weglassen.",
].join('\n');

// Systemnachricht: die Regeln, dann das Schema, nach dem antwort.js die Antwort prueft.
function anfrageSystem() {
  return ANFRAGE_SYSTEM + '\n\nAntworte nur mit einem JSON-Objekt nach diesem JSON-Schema, ohne Text davor oder danach:\n' +
    JSON.stringify(ANFRAGE_SCHEMA);
}

var ANFRAGE_TEXT_ODER_ZAHL = { type: ['string', 'number', 'null'] };

var ANFRAGE_SCHEMA = {
  type: 'object',
  properties: {
    kunde: { type: 'string', description: 'Besteller, nie der Empfänger; leer wenn nicht eindeutig' },
    bestelldatum: { type: 'string', description: 'TT.MM.JJJJ, leer wenn nicht angegeben' },
    wunschliefertermin: { type: 'string', description: 'TT.MM.JJJJ oder Wortlaut, leer wenn nicht angegeben' },
    seiten: { type: ['integer', 'null'] },
    seiten_laut_beleg: { type: ['integer', 'null'] },
    anzahl_positionen: { type: ['integer', 'null'] },
    anzahl_bestellungen: { type: ['integer', 'null'] },
    belegsumme: ANFRAGE_TEXT_ODER_ZAHL,
    positionen: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          artikelnummer: { type: 'string' },
          bezeichnung: { type: 'string' },
          menge: ANFRAGE_TEXT_ODER_ZAHL,
          einheit: { type: 'string' },
          einzelpreis: ANFRAGE_TEXT_ODER_ZAHL,
          preiseinheit: { type: ['string', 'null'] },
          rabatt: ANFRAGE_TEXT_ODER_ZAHL,
          gesamtpreis: ANFRAGE_TEXT_ODER_ZAHL,
          sicher: { type: 'boolean' },
          grund: { type: 'string', description: 'ein kurzer Satz' },
        },
        required: ['artikelnummer', 'bezeichnung', 'menge', 'einheit', 'einzelpreis', 'preiseinheit', 'rabatt',
          'gesamtpreis', 'sicher', 'grund'],
        additionalProperties: false,
      },
    },
  },
  required: ['kunde', 'bestelldatum', 'wunschliefertermin', 'seiten', 'seiten_laut_beleg', 'anzahl_positionen',
    'anzahl_bestellungen', 'belegsumme', 'positionen'],
  additionalProperties: false,
};

// Text mit den Seiten, die "PDF-Text lesen" mit Leerzeile verbunden hat; Seitenmarken nur, wenn genau so viele Teile
// wie Seiten entstehen, sonst der Text unveraendert.
function anfrageText(text, seiten) {
  const t = String(text ?? '').trim();
  const teile = t.split('\n\n');
  if (!(seiten > 1) || teile.length !== seiten) return t;
  return teile.map((s, i) => '--- Seite ' + (i + 1) + ' von ' + seiten + ' ---\n' + s.trim()).join('\n\n');
}

// bilder: JPEG als base64 (eine Zeichenkette oder eine Liste, in Seitenfolge) oder null; text: Textebene des PDF;
// kontext: { empfaenger, seiten }. Mit Bildern gehen nur die Bilder, sonst der Text; ohne beides Abbruch.
function anfrageBauen(bilder, text, kontext) {
  const k = kontext || {};
  const liste = (Array.isArray(bilder) ? bilder : [bilder]).filter((b) => typeof b === 'string' && b);
  const empfaenger = String(k.empfaenger ?? '').trim();
  const vorweg = 'Empfänger des Belegs (der Betrieb, der die Bestellung bekommt, nie der Kunde) ist ' +
    (empfaenger || 'nicht angegeben') + '.';
  let inhalt;
  if (liste.length) {
    inhalt = liste.map((b) => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b } }));
    inhalt.push({ type: 'text', text: vorweg + ' Die Bestellung liegt als Scan vor (' + liste.length +
      (liste.length === 1 ? ' Bild' : ' Bilder, eines je Seite') + ', oben). Erfasse sie.' });
  } else {
    const t = anfrageText(text, k.seiten);
    if (!t) throw new Error('PDF ohne Text und ohne Bild');
    inhalt = [{ type: 'text', text: vorweg + ' Text der Bestellung, aus dem PDF gelesen' +
      (k.seiten > 0 ? ' (' + k.seiten + (k.seiten === 1 ? ' Seite)' : ' Seiten)') : '') + ':\n\n' + t + '\n\nErfasse sie.' }];
  }
  return {
    model: ANFRAGE_MODELL,
    temperature: 0,
    max_tokens: ANFRAGE_MAX_TOKENS,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: anfrageSystem() }, { role: 'user', content: inhalt }],
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ANFRAGE_MODELL, ANFRAGE_MAX_TOKENS, ANFRAGE_SYSTEM, ANFRAGE_SCHEMA, anfrageSystem, anfrageText, anfrageBauen };
}
