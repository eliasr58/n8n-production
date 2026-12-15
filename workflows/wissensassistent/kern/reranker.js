// Wissensassistent, Kernlogik: Reranker bei IONOS - Anfrage bauen, Antwort lesen, Kandidaten nach dem Reranker-Wert ordnen.
// Fester Code; der Reranker ist ein zweites Modell, das je Stueck einen Wert von 0 bis 1 liefert.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Seit 15.12.2026 (Ausbau V2, Sitzung B, Kandidat c).
// - Modell RR_MODELL ueber POST /v1/rerank (Modellkarte IONOS, abgerufen 15.12.2026). Dokumenttext wie in der Nachricht an
//   Claude: Titel, Zeilenumbruch, Text des Stuecks.
// - Eine Antwort gilt nur, wenn sie fuer jedes Stueck genau einen Wert zwischen 0 und 1 liefert; sonst null (Fehlerweg).
// - Die Schwelle auf dem Reranker-Wert steht mit der uebrigen Einstellung in kern/ablauf.js (AB_EINSTELLUNG.rerankSchwelle)
//   und ersetzt dort die Schwelle auf der Aehnlichkeit. Kalibriert nach derselben Regel wie die Aehnlichkeitsschwelle.
// - Preis 0,045 USD je 1 Mio. Token (cloud.ionos.com/prices, 15.12.2026), 1:1 als EUR gezaehlt (eher zu hoch).

var RR_MODELL = 'Qwen/Qwen3-VL-Reranker-8B';
var RR_PREIS_EIN = 0.045;

// Frage und Treffer [{ titel, text }] -> Rumpf fuer POST /v1/rerank
function rrAnfrage(frage, treffer) {
  return { model: RR_MODELL, query: String(frage),
    documents: (treffer || []).map((t) => (t && typeof t.titel === 'string' ? t.titel : '') + '\n' + (t && typeof t.text === 'string' ? t.text : '')) };
}

// Antwort von /v1/rerank und Anzahl der Stuecke -> Werte in Eingabereihenfolge, oder null, wenn unlesbar/unvollstaendig
function rrWerte(antwort, anzahl) {
  const r = antwort && Array.isArray(antwort.results) ? antwort.results : null;
  if (!r || !Number.isInteger(anzahl) || anzahl < 0) return null;
  const werte = new Array(anzahl).fill(null);
  for (const x of r) {
    if (!x || !Number.isInteger(x.index) || x.index < 0 || x.index >= anzahl || werte[x.index] !== null) return null;
    const w = x.relevance_score;
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0 || w > 1) return null;
    werte[x.index] = w;
  }
  return werte.every((w) => w !== null) ? werte : null;
}

// Treffer und Werte -> Treffer mit Feld `rerank`, absteigend nach Wert; gleicher Wert: alte Reihenfolge
function rrOrdne(treffer, werte) {
  const liste = Array.isArray(treffer) ? treffer : [];
  if (!Array.isArray(werte) || werte.length !== liste.length) throw new Error('Reranker-Werte passen nicht');
  return liste.map((t, i) => ({ t: Object.assign({}, t, { rerank: werte[i] }), i }))
    .sort((a, b) => b.t.rerank - a.t.rerank || a.i - b.i).map((x) => x.t);
}

// usage der Rerank-Antwort -> EUR auf 8 Stellen; unlesbar -> 0 (Bruchteile eines Cents, gemessen 0,0002 EUR je Frage)
function rrKosten(usage) {
  const t = usage ? Number(usage.total_tokens !== undefined ? usage.total_tokens : usage.prompt_tokens) : NaN;
  return Number.isFinite(t) && t >= 0 ? Math.round(t / 1e6 * RR_PREIS_EIN * 1e8) / 1e8 : 0;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { RR_MODELL, RR_PREIS_EIN, rrAnfrage, rrWerte, rrOrdne, rrKosten };
}
