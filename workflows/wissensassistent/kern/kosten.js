// Wissensassistent, Kernlogik: Was kostet eine Anfrage, und reicht das Budget noch? Entschieden im Code.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar.
// - Budget 10 EUR fuer alles, einschliesslich Messreihe und Demo (seit 15.12.2026, Ausbau V2; vorher 5 EUR). Den Rest liefert
//   wissen.kostenrest() (10 EUR minus alle Buchungen in wissen.zaehler); KS_GRENZE_EUR nennt dieselbe Zahl. Liegt er unter KS_MIN_REST_EUR oder ist er unlesbar, kommt der feste Hinweistext
//   KS_HINWEIS, ohne Claude-Aufruf.
// - Preise in EUR je 1 Mio. Token wie in der Messreihe (messung.mjs): Embedding BGE-M3 bei IONOS 0,02; Claude 2,00 Eingabe,
//   10,00 Ausgabe (USD-Preise 1:1 als EUR, eher zu hoch). Ist die Verbrauchsangabe einer Claude-Antwort unlesbar, wird der
//   schlimmste Fall gebucht (KS_CLAUDE_SCHLIMMSTER_FALL_EUR), nie 0.

var KS_GRENZE_EUR = 10;
var KS_MIN_REST_EUR = 0.10;
var KS_PREIS = { embed: { ein: 0.02 }, claude: { ein: 2.00, aus: 10.00 } };
var KS_CLAUDE_SCHLIMMSTER_FALL_EUR = 0.05;
var KS_HINWEIS = 'Das Kostenbudget dieser Demo ist ausgeschöpft. Es werden keine weiteren Fragen an das Sprachmodell gestellt.';

// Zahl oder Zahl als Text -> Zahl; sonst null
function ksZahl(x) {
  const n = typeof x === 'string' && x.trim() !== '' ? Number(x) : x;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

// auf 8 Nachkommastellen (wie numeric(12,8) in wissen.zaehler)
function ksRunde(eur) {
  return Math.round(eur * 1e8) / 1e8;
}

// Rest aus wissen.kostenrest() -> reicht er fuer eine weitere Frage?
function ksRestReicht(rest) {
  const r = ksZahl(rest);
  return r !== null && r >= KS_MIN_REST_EUR;
}

// usage der Embedding-Antwort (OpenAI-Form) -> EUR; unlesbar -> 0 (Bruchteile eines Cents, gemessen 0,0000004 EUR je Frage)
function ksEmbedding(usage) {
  const t = usage ? ksZahl(usage.total_tokens !== undefined ? usage.total_tokens : usage.prompt_tokens) : null;
  return t !== null && t >= 0 ? ksRunde(t / 1e6 * KS_PREIS.embed.ein) : 0;
}

// usage der Messages-API -> EUR; unlesbar -> schlimmster Fall
function ksClaude(usage) {
  const ein = usage ? ksZahl(usage.input_tokens) : null;
  const aus = usage ? ksZahl(usage.output_tokens) : null;
  if (ein === null || aus === null || ein < 0 || aus < 0) return KS_CLAUDE_SCHLIMMSTER_FALL_EUR;
  return ksRunde(ein / 1e6 * KS_PREIS.claude.ein + aus / 1e6 * KS_PREIS.claude.aus);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { KS_GRENZE_EUR, KS_MIN_REST_EUR, KS_PREIS, KS_CLAUDE_SCHLIMMSTER_FALL_EUR, KS_HINWEIS, ksZahl, ksRunde,
    ksRestReicht, ksEmbedding, ksClaude };
}
