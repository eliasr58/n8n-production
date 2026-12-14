// Wissensassistent, Kernlogik: Reicht das Gefundene fuer eine Antwort? Entschieden im Code, nicht vom Modell.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar.
// - Die Schwelle ist eine Konstante hier im Code. Weder Prompt noch Modell koennen sie verschieben. SW_SCHWELLE ist
//   vorlaeufig und wird in der Messreihe (Schritt S7) an den Testfragen festgelegt; danach steht der Wert fest hier.
// - Gemessen wird die Kosinus-Aehnlichkeit des Vektorteils (1 - Kosinus-Abstand von pgvector "<=>"). Ein Treffer
//   ohne lesbare Aehnlichkeit zaehlt nie als ausreichend.
// - Reicht nichts, geht keine Anfrage an das Modell; die Antwort ist der feste Text SW_KEINE_ANTWORT.
// - Findet das Modell in den gelieferten Stellen keine Antwort, schreibt es SW_MARKE. Der Code ersetzt die Antwort dann
//   durch denselben festen Text; das Modell formuliert die Absage nicht selbst.

var SW_SCHWELLE = 0.5;
var SW_MIN_TREFFER = 1;
var SW_MARKE = 'KEINE_ANTWORT';
var SW_KEINE_ANTWORT = 'Dazu finde ich in den Unterlagen, die für Ihren Zugang freigegeben sind, nichts Ausreichendes. '
  + 'Bitte wenden Sie sich an die zuständige Stelle.';

// Kosinus-Abstand (0 .. 2) -> Aehnlichkeit (1 .. -1); unlesbar -> null
function swAehnlichkeit(abstand) {
  const d = typeof abstand === 'string' ? Number(abstand) : abstand;
  if (typeof d !== 'number' || !Number.isFinite(d) || d < 0 || d > 2) return null;
  return 1 - d;
}

// Treffer [{ aehnlichkeit, ... }] in Suchreihenfolge -> { ausreichend, geliefert, verworfen }.
// geliefert: alle Treffer mit aehnlichkeit >= Schwelle, Reihenfolge bleibt. opt.schwelle nur fuer die Kalibrierung (S7).
function swPruefe(treffer, opt) {
  const schwelle = opt && opt.schwelle !== undefined ? opt.schwelle : SW_SCHWELLE;
  const minTreffer = opt && opt.minTreffer !== undefined ? opt.minTreffer : SW_MIN_TREFFER;
  if (typeof schwelle !== 'number' || !Number.isFinite(schwelle) || schwelle < -1 || schwelle > 1) {
    throw new Error('Schwelle unlesbar');
  }
  const liste = Array.isArray(treffer) ? treffer : [];
  const geliefert = liste.filter((t) => t && typeof t.aehnlichkeit === 'number' && Number.isFinite(t.aehnlichkeit)
    && t.aehnlichkeit >= schwelle);
  return { ausreichend: geliefert.length >= minTreffer, geliefert, verworfen: liste.length - geliefert.length };
}

// Antwort des Modells -> { keineAntwort, text }. Enthaelt sie die Marke, gilt sie als Absage (fester Text).
function swEndantwort(modellText) {
  const t = typeof modellText === 'string' ? modellText.trim() : '';
  if (!t || t.includes(SW_MARKE)) return { keineAntwort: true, text: SW_KEINE_ANTWORT };
  return { keineAntwort: false, text: t };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SW_SCHWELLE, SW_MIN_TREFFER, SW_MARKE, SW_KEINE_ANTWORT, swAehnlichkeit, swPruefe, swEndantwort };
}
