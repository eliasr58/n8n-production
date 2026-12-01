// Belegabgleich, Kernlogik: die zwei Anfragen an Claude (Messages API) und die Pruefung der zweiten Antwort.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Beide Antworten sind festes JSON, erzwungen ueber
// Structured Outputs (output_config.format, JSON-Schema). Feste Modell-ID; ein Wechsel ist eine Aenderung an genau
// dieser Stelle mit neuem Testlauf.
// 1. anfAB: Claude erfasst die Auftragsbestaetigung (Text-PDF als Text, Scan als JPEG-Bild). Claude liest nur ab; alle
//    Zahlen rechnet und vergleicht der Code (ab.js, vergleich.js). Kein Adapter je Lieferant. Der Preis wird so
//    uebernommen, wie er im Beleg steht, mit der Zahl der Einheiten, auf die er sich bezieht (preis_je): umgerechnet
//    wird im Code.
// 2. anfBezeichnungen: nur fuer Positionen, deren Bezeichnung nach der Zuordnung abweicht, und nur mit den beiden
//    Positionstexten - keine Preise, Mengen, Adressen oder Bankdaten. Urteil identisch / wahrscheinlich / abweichung
//    und ein Satz. anfHinweise prueft die Antwort: unbekannte Paare und unbekannte Urteile fallen weg.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var ANF_MODELL = 'claude-sonnet-5-5';

var ANF_SYSTEM = [
  'Du überträgst die Auftragsbestätigung (AB) eines Lieferanten in das vorgegebene JSON-Format. Du liest nur ab; du rechnest nichts nach und nichts um.',
  'Regeln:',
  '- Übernimm nur, was im Beleg steht. Nichts ergänzen, nichts schätzen, nichts aus Erfahrung einsetzen.',
  '- Fehlt ein Wert oder ist er nicht eindeutig lesbar, bleibt das Feld leer ("" bzw. null) und die Position bekommt sicher=false.',
  '- lieferant: Name des Absenders der AB. ab_nr: Nummer der AB. bestell_nr: die Bestellnummer des Kunden, auf die sich die AB bezieht. datum: Datum der AB.',
  '- zahlungsziel und incoterm: wörtlich wie im Beleg (Zahlungsbedingung bzw. Lieferbedingung).',
  '- Daten und Liefertermine wörtlich wie im Beleg, nicht umformatieren. Steht nur ein Liefertermin für den ganzen Beleg da, gilt er für jede Position.',
  '- Zahlen als JSON-Zahl: Tausendertrennzeichen weg, Dezimalzeichen als Punkt (1.234,56 und 1,234.56 werden 1234.56).',
  '- einzelpreis: der Preis genau wie im Beleg. preis_je: auf wie viele Einheiten er sich bezieht (zum Beispiel 100 bei "Preis je 100" oder "Preis/100"), sonst 1.',
  '- rabatt: Rabatt der Position in Prozent, nur wenn angegeben, sonst null. positionssumme: Betrag der Position, nur wenn der Beleg ihn nennt, sonst null.',
  '- nettosumme: Summe netto ohne Umsatzsteuer, wenn der Beleg sie nennt, sonst null.',
  '- bezeichnung: wörtlich, ohne Artikelnummer. Bricht eine Bezeichnung über zwei Zeilen um, füge sie zusammen; eine Zahl am Ende der Bezeichnung (zum Beispiel "Pkg. 10") gehört zur Bezeichnung, nicht zur Menge.',
  '- sicher=true nur, wenn Artikelnummer, Menge, Einheit und Einzelpreis eindeutig im Beleg stehen. grund: ein kurzer Satz.',
  '- Kopfzeilen, Summen, Versandkosten, leere Zeilen und Hinweise sind keine Positionen.',
].join('\n');

var ANF_SCHEMA = {
  type: 'object',
  properties: {
    lieferant: { type: 'string' },
    ab_nr: { type: 'string' },
    bestell_nr: { type: 'string' },
    datum: { type: 'string' },
    zahlungsziel: { type: 'string' },
    incoterm: { type: 'string' },
    nettosumme: { type: ['number', 'null'] },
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
          preis_je: { type: 'number' },
          rabatt: { type: ['number', 'null'] },
          positionssumme: { type: ['number', 'null'] },
          liefertermin: { type: 'string' },
          sicher: { type: 'boolean' },
          grund: { type: 'string', description: 'ein kurzer Satz' },
        },
        required: ['artikelnummer', 'bezeichnung', 'menge', 'einheit', 'einzelpreis', 'preis_je', 'rabatt', 'positionssumme', 'liefertermin', 'sicher', 'grund'],
        additionalProperties: false,
      },
    },
  },
  required: ['lieferant', 'ab_nr', 'bestell_nr', 'datum', 'zahlungsziel', 'incoterm', 'nettosumme', 'positionen'],
  additionalProperties: false,
};

function anfAnfrage(system, schema, maxTokens, inhalt) {
  return {
    model: ANF_MODELL,
    max_tokens: maxTokens,
    thinking: { type: 'between_tools' },
    output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: inhalt }],
  };
}

// jpegBase64: Scan-Bild als base64 (Zeichenkette) oder null; text: Textebene des PDF. Mit Bild nur das Bild.
function anfAB(jpegBase64, text) {
  if (typeof jpegBase64 === 'string') {
    return anfAnfrage(ANF_SYSTEM, ANF_SCHEMA, 8000, [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
      { type: 'text', text: 'Die Auftragsbestätigung liegt als Scan vor (Bild oben). Erfasse sie.' },
    ]);
  }
  const t = String(text ?? '').trim();
  if (!t) throw new Error('PDF ohne Text und ohne Bild');
  return anfAnfrage(ANF_SYSTEM, ANF_SCHEMA, 8000, [
    { type: 'text', text: 'Text der Auftragsbestätigung, aus dem PDF gelesen:\n\n' + t + '\n\nErfasse sie.' },
  ]);
}

var ANF_URTEILE = ['identisch', 'wahrscheinlich', 'abweichung'];

var ANF_HW_SYSTEM = [
  'Du vergleichst Artikelbezeichnungen aus einer Bestellung und aus der Auftragsbestätigung des Lieferanten dazu. Die Positionen eines Paars sind einander schon zugeordnet.',
  'Frage je Paar: Bezeichnen beide Texte dieselbe Ausführung des Artikels (Art, Maße, Werkstoff, Farbe, Packungsgröße)?',
  'urteil: identisch - dieselbe Ausführung, nur anders geschrieben, abgekürzt oder gekürzt; wahrscheinlich - vermutlich dieselbe, aber nicht sicher; abweichung - eine andere Ausführung.',
  'satz: ein kurzer Satz, was gleich ist oder was abweicht. Gib für jedes Paar genau einen Eintrag mit seiner Nummer zurück.',
].join('\n');

var ANF_HW_SCHEMA = {
  type: 'object',
  properties: {
    paare: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nr: { type: 'integer' },
          urteil: { type: 'string', enum: ANF_URTEILE },
          satz: { type: 'string' },
        },
        required: ['nr', 'urteil', 'satz'],
        additionalProperties: false,
      },
    },
  },
  required: ['paare'],
  additionalProperties: false,
};

// paare: [{ schluessel, bestellung, ab }] - nur die beiden Texte gehen hinaus, nummeriert ab 1
function anfBezeichnungen(paare) {
  if (!Array.isArray(paare) || paare.length === 0) throw new Error('Keine Bezeichnungen zu vergleichen');
  const zeilen = paare.map((p, i) => (i + 1) + '. Bestellung: "' + p.bestellung + '" | Auftragsbestätigung: "' + p.ab + '"');
  return anfAnfrage(ANF_HW_SYSTEM, ANF_HW_SCHEMA, 2000, [{ type: 'text', text: 'Paare:\n' + zeilen.join('\n') }]);
}

// Erfassung der zweiten Antwort, Paare der Anfrage -> { <schluessel>: { urteil, satz } }. Unbekannte Nummer, unbekanntes
// Urteil oder doppelte Nummer (der erste Eintrag gilt) fallen weg; fehlt ein Paar, fehlt sein Hinweis. Das Urteil wird
// ohne Gross-/Kleinschreibung verglichen: Structured Outputs garantieren sie bei enum-Werten nicht.
function anfHinweise(antwort, paare) {
  const aus = {};
  for (const e of (antwort && Array.isArray(antwort.paare) ? antwort.paare : [])) {
    const p = e && Number.isInteger(e.nr) ? paare[e.nr - 1] : undefined;
    const urteil = String(e && e.urteil).trim().toLowerCase();
    if (!p || !ANF_URTEILE.includes(urteil) || Object.prototype.hasOwnProperty.call(aus, p.schluessel)) continue;
    aus[p.schluessel] = { urteil, satz: String(e.satz ?? '').trim() };
  }
  return aus;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ANF_MODELL, ANF_SYSTEM, ANF_SCHEMA, ANF_URTEILE, ANF_HW_SYSTEM, ANF_HW_SCHEMA, anfAB, anfBezeichnungen, anfHinweise };
}
