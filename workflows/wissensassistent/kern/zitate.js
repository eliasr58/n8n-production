// Wissensassistent, Kernlogik: Quellenangaben in der Antwort lesen und gegen das Gelieferte pruefen.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar.
// Zitierform: [<ID> §<Nr>], etwa [SV-02 §4]; je Quelle eine eigene Klammer. Andere Schreibweisen zaehlen nicht als
// Zitat (fester Code, keine Auslegung).
// Freigabe einer Antwort: mindestens ein Zitat, und jedes Zitat verweist auf einen Abschnitt, den die Suche geliefert
// hat. Sonst wird die Antwort nicht gezeigt (Grund "ohne_zitat" oder "fremdes_zitat").
// Geliefert: [{ dokument, abschnitte: ['2', ...] }] - die Stuecke, die nach der Schwelle an das Modell gingen.

var ZI_MUSTER = /\[([A-Z]{2}-\d{2}) §(\d+)\]/g;

// Antwort -> [{ dokument, abschnitt }], jede Quelle einmal, in der Reihenfolge des ersten Auftretens
function ziLies(antwort) {
  const aus = [];
  const gesehen = new Set();
  const text = typeof antwort === 'string' ? antwort : '';
  for (const m of text.matchAll(ZI_MUSTER)) {
    const k = m[1] + ' §' + m[2];
    if (!gesehen.has(k)) {
      gesehen.add(k);
      aus.push({ dokument: m[1], abschnitt: m[2] });
    }
  }
  return aus;
}

// Steht ein Zitat in den gelieferten Stuecken?
function ziGeliefert(zitat, geliefert) {
  return (geliefert || []).some((s) => s && s.dokument === zitat.dokument
    && Array.isArray(s.abschnitte) && s.abschnitte.includes(zitat.abschnitt));
}

// -> { zitate, fremd, freigegeben, grund }
function ziPruefe(antwort, geliefert) {
  const zitate = ziLies(antwort);
  const fremd = zitate.filter((z) => !ziGeliefert(z, geliefert));
  let grund = 'ok';
  if (!zitate.length) grund = 'ohne_zitat';
  else if (fremd.length) grund = 'fremdes_zitat';
  return { zitate, fremd, freigegeben: grund === 'ok', grund };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ZI_MUSTER, ziLies, ziGeliefert, ziPruefe };
}
