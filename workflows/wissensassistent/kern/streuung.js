// Wissensassistent, Kernlogik: Streuung - aus vielen Kandidaten hoechstens ST_PRO_DOKUMENT Stuecke je Dokument, dann die
// besten ST_ANZAHL. Fester Code, kein Modell.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Seit 15.12.2026 (Ausbau V2, Sitzung B, Kandidat b).
// Grund: Ein Dokument mit vielen aehnlichen Abschnitten belegt sonst alle Plaetze, und die zweite Quelle einer Frage
// (zwei Abschnitte, mehrdeutig) faellt heraus. Die Reihenfolge der Kandidaten bleibt; uebersprungen wird nur, was ueber
// der Grenze je Dokument liegt. proDokument 0 heisst: keine Grenze.

var ST_PRO_DOKUMENT = 2;
var ST_ANZAHL = 5;

// Treffer [{ dokument, ... }] in Rangfolge -> die ersten `anzahl` mit hoechstens `proDokument` je Dokument
function stVerteile(treffer, opt) {
  const pro = opt && opt.proDokument !== undefined ? opt.proDokument : ST_PRO_DOKUMENT;
  const anzahl = opt && opt.anzahl !== undefined ? opt.anzahl : ST_ANZAHL;
  if (!Number.isInteger(pro) || pro < 0 || !Number.isInteger(anzahl) || anzahl < 1) throw new Error('Streuung unlesbar');
  const je = {};
  const aus = [];
  for (const t of Array.isArray(treffer) ? treffer : []) {
    if (aus.length >= anzahl) break;
    if (!t || typeof t.dokument !== 'string') continue;
    const n = je[t.dokument] || 0;
    if (pro > 0 && n >= pro) continue;
    je[t.dokument] = n + 1;
    aus.push(t);
  }
  return aus;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ST_PRO_DOKUMENT, ST_ANZAHL, stVerteile };
}
