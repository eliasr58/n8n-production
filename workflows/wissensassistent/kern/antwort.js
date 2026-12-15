// Wissensassistent, Kernlogik: Was die Seite zurueckbekommt. Feste Texte fuer Absage, Hinweis und Fehler.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar.
// Form: { art, text, quellen }, art 'antwort' | 'absage' | 'hinweis' | 'fehler'. Nur 'antwort' traegt Quellen, und nur solche,
// die ziPruefe als geliefert bestaetigt hat. Im Fehlerfall steht nie etwas aus der Anfrage in der Antwort (fester Text).

var AN_FEHLER = 'Die Frage konnte gerade nicht bearbeitet werden. Bitte versuchen Sie es später noch einmal.';

// Freigegebene Antwort: Text, Zitate [{ dokument, abschnitt }] und die gelieferten Stuecke (fuer den Titel je Quelle)
function anAntwort(text, zitate, geliefert) {
  const quellen = (zitate || []).map((z) => {
    const s = (geliefert || []).find((t) => t && t.dokument === z.dokument);
    return { dokument: z.dokument, abschnitt: z.abschnitt, titel: s && typeof s.titel === 'string' ? s.titel : '' };
  });
  return { art: 'antwort', text: String(text), quellen };
}

function anAbsage(text) {
  return { art: 'absage', text: String(text), quellen: [] };
}

function anHinweis(text) {
  return { art: 'hinweis', text: String(text), quellen: [] };
}

function anFehler() {
  return { art: 'fehler', text: AN_FEHLER, quellen: [] };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AN_FEHLER, anAntwort, anAbsage, anHinweis, anFehler };
}
