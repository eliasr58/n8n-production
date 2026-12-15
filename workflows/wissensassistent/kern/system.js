// Wissensassistent, Kernlogik: Systemtext und Anfrage an Claude - eine Quelle fuer Messreihe und Workflow.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar.
// - SY_SYSTEM: Regeln 1-4 byte-gleich mit dem Systemtext der Messreihe S6/S7 (Lauf R3); Regel 5 seit 15.12.2026 (Sitzung B2,
//   Entscheidung Elias 19:05 Nr. 2: keine Zahl aus der Frage wiederholen, nur Zahlen aus den Auszuegen, nicht rechnen - passend
//   zur Zahlenpruefung in zahlen.js). bau/wissensassistent/messung/messung.mjs liest Systemtext, Nachricht und Anfrage von hier;
//   der Workflow traegt dieses Modul im Code-Node (bis Sitzung C noch mit den Regeln 1-4).
// - M2 (Runde 3, Sitzung E, 15.12.2026): Regel 6 SY_REGEL_FAELLE (je nach Fall verschiedene Antwort: alle Faelle, je mit eigener
//   Quelle) haengt nur mit der Einstellung `faelle` (kern/ablauf.js) an SY_SYSTEM an; ohne sie bleibt der Systemtext byte-gleich.
// - SY_MARKE ist dasselbe Wort wie SW_MARKE in schwelle.js (Test): schreibt das Modell nur die Marke, macht der Code
//   daraus den festen Absagetext (swEndantwort).
// - Zitierform in den Auszuegen wie koZitat in korpus.js: [<ID> §<Nr>].

var SY_MODELL = 'claude-sonnet-5-5';
var SY_MAX_TOKEN = 4000;
var SY_MARKE = 'KEINE_ANTWORT';
var SY_SYSTEM = [
  'Du beantwortest Fragen von Beschäftigten der Lindachried Maschinenbau GmbH. Grundlage sind ausschließlich die Auszüge in der Nachricht.',
  'Regeln:',
  '1. Verwende nur, was in den Auszügen steht. Kein Allgemeinwissen, keine Annahmen.',
  '2. Belege jede Aussage mit der Quelle in genau dieser Form: [ID §Nr], zum Beispiel [SV-02 §4]. Nutze nur Quellen, die über einem Auszug stehen.',
  '3. Steht die Antwort nicht in den Auszügen, antworte nur mit dem Wort ' + SY_MARKE + '.',
  '4. Antworte auf Deutsch, knapp, in höchstens drei Sätzen.',
  '5. Nenne nur Zahlen, die wörtlich in den Auszügen stehen, mit der Einheit wie dort. Wiederhole keine Zahl aus der Frage, auch nicht, um sie zu verneinen. Rechne nichts aus, auch keine Summen, Differenzen oder Aufschläge.',
].join('\n');
var SY_REGEL_FAELLE = '6. Gilt die Antwort je nach Fall verschieden (Standort, Personengruppe, Vertragsart, Maschine), nenne alle Fälle aus den Auszügen, jeden mit eigener Quelle.';

// Optionen { faelle } -> Systemtext: SY_SYSTEM, mit faelle === true dazu Regel 6
function sySystem(opt) {
  return opt && opt.faelle === true ? SY_SYSTEM + '\n' + SY_REGEL_FAELLE : SY_SYSTEM;
}

// Gelieferte Stuecke [{ dokument, abschnitte, titel, text }] und Frage -> Nachricht an das Modell
function syNachricht(geliefert, frage) {
  const auszuege = (geliefert || []).map((t) => t.abschnitte.map((n) => '[' + t.dokument + ' §' + n + ']').join(' ')
    + ' ' + t.titel + '\n' + t.text).join('\n\n');
  return 'Auszüge:\n\n' + auszuege + '\n\nFrage: ' + frage;
}

// Nachricht und Optionen { faelle } -> Rumpf fuer POST /v1/messages (Effort low, hoechstens SY_MAX_TOKEN Ausgabe-Token)
function syAnfrage(nachricht, opt) {
  return { model: SY_MODELL, max_tokens: SY_MAX_TOKEN, output_config: { effort: 'low' }, system: sySystem(opt),
    messages: [{ role: 'user', content: nachricht }] };
}

// Antwort der Messages-API -> Text der Textbloecke; bei Verweigerung oder ohne Inhalt ''
function syAntworttext(antwort) {
  if (!antwort || antwort.stop_reason === 'refusal' || !Array.isArray(antwort.content)) return '';
  return antwort.content.filter((b) => b && b.type === 'text').map((b) => b.text).join('');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SY_MODELL, SY_MAX_TOKEN, SY_MARKE, SY_SYSTEM, SY_REGEL_FAELLE, sySystem, syNachricht, syAnfrage, syAntworttext };
}
