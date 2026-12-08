// Bestellerfassung, Kernlogik: Antwort des Modells pruefen, gegen die Artikelliste halten, Zeilen der Excel-Tabelle bauen.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Das Modell erfasst, der Code entscheidet: eine Position ist
// nur OK, wenn das Modell sie sicher nennt, Artikelnummer, Bezeichnung, Menge und Einheit da sind und sie - falls eine
// Artikelliste hochgeladen wurde - dort mit derselben Einheit steht. Sonst Status PRUEFEN mit allen Gruenden:
//   - Grund des Modells (oder "vom Modell als unsicher markiert"), wenn das Modell die Position unsicher nennt
//   - "fehlt <Felder>", wenn Artikelnummer, Bezeichnung, Menge oder Einheit fehlen
//   - "Artikelnummer nicht in der Artikelliste"
//   - "Einheit <Beleg> passt nicht zur Artikelliste (<Liste>)"
// Bei OK steht der Grund des Modells in der Spalte. Artikelnummern werden ohne Leerraum und ohne Gross-/Kleinschreibung
// verglichen, Einheiten ohne Punkt, Leerraum und Gross-/Kleinschreibung; Stück, Stueck, Stk und St gelten als gleich.
// Eine unvollstaendige Antwort (stop_reason nicht end_turn, etwa max_tokens) bricht ab, statt Positionen zu verlieren.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var ERG_STUECK = ['stück', 'stueck', 'stk', 'st'];

function ergText(s) {
  return String(s ?? '').trim();
}

function ergSchluessel(s) {
  return ergText(s).toUpperCase().replace(/\s+/g, '');
}

function ergEinheit(s) {
  const x = ergText(s).toLowerCase().replace(/[.\s]/g, '');
  return ERG_STUECK.includes(x) ? 'stk' : x;
}

function ergZahl(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// Antwort der Messages API -> Erfassung (das JSON aus dem Textblock)
function ergErfassung(antwort) {
  if (antwort.stop_reason !== 'end_turn') {
    throw new Error('Antwort unvollstaendig - stop_reason ' + String(antwort.stop_reason ?? 'unbekannt'));
  }
  const block = (antwort.content || []).find((c) => c.type === 'text');
  if (!block) throw new Error('Antwort ohne Textblock');
  return JSON.parse(block.text);
}

// Erfassung und Artikelliste ([{ artikelnummer, einheit }] oder null) -> Zeilen der Tabelle, Spalten A bis H
function ergZeilen(e, liste) {
  const katalog = Array.isArray(liste) ? new Map(liste.map((a) => [ergSchluessel(a.artikelnummer), a])) : null;
  const zeilen = [
    { A: 'Kunde', B: ergText(e.kunde), C: 'Bestelldatum', D: ergText(e.bestelldatum), E: 'Wunschliefertermin', F: ergText(e.wunschliefertermin), G: '', H: '' },
    { A: '', B: '', C: '', D: '', E: '', F: '', G: '', H: '' },
    { A: 'Pos', B: 'Artikelnummer', C: 'Bezeichnung', D: 'Menge', E: 'Einheit', F: 'Preis', G: 'Status', H: 'Grund' },
  ];
  (Array.isArray(e.positionen) ? e.positionen : []).forEach((p, i) => {
    const nr = ergText(p.artikelnummer);
    const bez = ergText(p.bezeichnung);
    const eh = ergText(p.einheit);
    const menge = ergZahl(p.menge);
    const preis = ergZahl(p.einzelpreis);
    const gruende = [];
    let ok = p.sicher === true;
    if (!ok) gruende.push(ergText(p.grund) || 'vom Modell als unsicher markiert');
    const fehlt = [!nr && 'Artikelnummer', !bez && 'Bezeichnung', menge === null && 'Menge', !eh && 'Einheit'].filter(Boolean);
    if (fehlt.length) {
      ok = false;
      gruende.push('fehlt ' + fehlt.join(', '));
    }
    if (katalog && nr) {
      const a = katalog.get(ergSchluessel(nr));
      if (!a) {
        ok = false;
        gruende.push('Artikelnummer nicht in der Artikelliste');
      } else if (ergEinheit(a.einheit) !== ergEinheit(eh)) {
        ok = false;
        gruende.push('Einheit ' + (eh || '(leer)') + ' passt nicht zur Artikelliste (' + a.einheit + ')');
      }
    }
    if (ok) gruende.push(ergText(p.grund));
    zeilen.push({
      A: i + 1, B: nr, C: bez, D: menge ?? '', E: eh, F: preis ?? '',
      G: ok ? 'OK' : 'PRÜFEN', H: [...new Set(gruende.filter(Boolean))].join('; '),
    });
  });
  return zeilen;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ERG_STUECK, ergText, ergSchluessel, ergEinheit, ergZahl, ergErfassung, ergZeilen };
}
