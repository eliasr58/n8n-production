// Bestellerfassung, Kennzahlen (seit 08.12.2026): aus den Zeilen der Excel-Tabelle eines Laufs (pfZeilen, antwZeilen oder
// pfMeldungZeilen) genau eine Zaehlzeile - nur Zahlen, Ja/Nein und feste Kategorien.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Nie in der Zaehlzeile: Belegnummer, Name oder Anschrift des
// Bestellers, Artikelnummer, Bezeichnung, Preis, Dateiname oder anderer Text aus dem Beleg. Dafuer liest zlZeile aus den
// Zeilen nur die Spalte G (Status) und ordnet die Gruende in Spalte H ueber feste Muster einer Kategorie zu; der Text der
// Gruende wird verworfen. Was keinem Muster folgt, zaehlt als "modell_unsicher" (das Modell nannte die Position unsicher)
// oder als "sonstige" - der Text geht nie mit.
//
// Zaehlweise der Pruefgruende: je Position mit Status PRUEFEN zaehlt jede ihrer Kategorien einmal. Ein Hinweis zum ganzen
// Beleg (Zeile 4 der Datei: "Moeglicherweise unvollstaendig", "Mehrere Bestellungen", "Kunde unklar", "Artikelliste nicht
// verwendbar") zaehlt fuer jede Position, die er auf PRUEFEN gesetzt hat ("Beleg pruefen, siehe Hinweis oben").
// Kosten in Cent netto aus den Token (Preise je 1 Mio. Token, IONOS AI Model Hub, Qwen/Qwen3.8-27B).

var ZL_PREIS_EIN = 0.40;
var ZL_PREIS_AUS = 2.70;
var ZL_ERGEBNISSE = ['läuft', 'verarbeitet', 'nicht lesbar', 'Fehler'];

// Kategorie, Klartext fuer den Wochenbericht; die Reihenfolge entscheidet bei gleicher Zahl
var ZL_KATEGORIEN = [
  ['nicht_in_liste', 'Artikelnummer nicht in der Artikelliste'],
  ['einheit_abweichend', 'Einheit weicht von der Artikelliste ab'],
  ['preis_abweichend', 'Preis weicht von der Artikelliste ab'],
  ['liste_doppelt', 'Artikelnummer mehrfach in der Artikelliste'],
  ['angabe_fehlt', 'Artikelnummer, Bezeichnung, Menge oder Einheit fehlt'],
  ['luecke', 'Preis, Menge oder Positionsbetrag fehlt, während andere Positionen ihn haben'],
  ['zahl_unklar', 'Zahl nicht lesbar oder mehrdeutig'],
  ['preiseinheit_unklar', 'Preiseinheit unklar'],
  ['rechenprobe', 'Menge mal Preis passt nicht zum Positionsbetrag'],
  ['modell_unsicher', 'beim Lesen als unsicher markiert'],
  ['antwort_ungueltig', 'Antwort des Lesemodells unvollständig oder ungültig'],
  ['unvollstaendig', 'Beleg möglicherweise unvollständig gelesen'],
  ['mehrere_bestellungen', 'mehrere Bestellungen in einer Datei'],
  ['kunde_unklar', 'Kunde fehlt oder ist unklar'],
  ['liste_unbrauchbar', 'Artikelliste nicht verwendbar'],
  ['lesungen_uneinig', 'zwei Lesungen stimmen nicht überein'], // seit 14.12.2026 (Block 1c, Doppellesung; Wortlaut Elias 1d)
  ['menge_gleich_position', 'Menge gleich Positionsnummer'], // seit 14.12.2026 (Block 1d: eigener Grund, Fehlalarm zählbar)
  ['sonstige', 'sonstiger Grund'],
];
var ZL_SCHLUESSEL = ZL_KATEGORIEN.map((k) => k[0]);

// Gruende je Position (Spalte H, getrennt durch "; "). 'info' = kein Pruefgrund, 'hinweis' = Hinweis zum ganzen Beleg.
var ZL_MUSTER = [
  [/^Beleg prüfen, siehe Hinweis oben$/, 'hinweis'],
  [/^KI-Antwort unvollständig, bitte von Hand prüfen$/, 'antwort_ungueltig'],
  [/^vom Modell als unsicher markiert$/, 'modell_unsicher'],
  [/^fehlt (Artikelnummer|Bezeichnung|Menge|Einheit)(, (Artikelnummer|Bezeichnung|Menge|Einheit))*$/, 'angabe_fehlt'],
  [/^Artikelnummer nicht in der Artikelliste$/, 'nicht_in_liste'],
  [/^Einheit .* passt nicht zur Artikelliste \(.*\)$/, 'einheit_abweichend'],
  [/^Preis .* weicht von der Artikelliste ab \(.*\)$/, 'preis_abweichend'],
  [/^Artikelnummer mehrfach in der Artikelliste/, 'liste_doppelt'],
  [/^(Menge|Preis) nicht lesbar \(/, 'zahl_unklar'],
  [/^Zahlen? mehrdeutig/, 'zahl_unklar'],
  [/^Preiseinheit unklar - /, 'preiseinheit_unklar'],
  [/^Menge x Preis passt nicht zum Positionsbetrag/, 'rechenprobe'],
  [/^(Preis|Menge|Positionsbetrag) fehlt - andere Positionen im Beleg haben /, 'luecke'],
  [/^Preis je .* umgerechnet \(/, 'info'],
  [/^Preis laut Beleg /, 'info'],
  [/^zwei Lesungen uneinig( \(|$)/, 'lesungen_uneinig'], // seit 14.12.2026 (Block 1c, lesungen.js)
  [/^Menge gleich Positionsnummer/, 'menge_gleich_position'], // seit 14.12.2026 (Block 1c, pruefung.js; bis 1d zahl_unklar)
];

// Hinweise zum ganzen Beleg (Kopfzeile G "Hinweis", H getrennt durch " | ")
var ZL_HINWEISE = [
  [/^Möglicherweise unvollständig/, 'unvollstaendig'],
  [/^Mehrere Bestellungen in einer Datei/, 'mehrere_bestellungen'],
  [/^Kunde (nicht prüfbar|fehlt|unklar|nicht eindeutig)/, 'kunde_unklar'], // "nicht eindeutig": Kundenliste, seit 09.12.2026
  [/^Artikelliste nicht (verwendbar|lesbar)/, 'liste_unbrauchbar'],
  [/^Zwei Lesungen uneinig/, 'lesungen_uneinig'], // seit 14.12.2026 (Block 1c, lesungen.js)
];

function zlText(v) {
  return String(v ?? '').trim();
}

function zlGanz(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}

function zlKategorie(teil) {
  const t = zlText(teil);
  for (const [m, k] of ZL_MUSTER) if (m.test(t)) return k;
  return null;
}

function zlHinweisKategorie(teil) {
  const t = zlText(teil);
  for (const [m, k] of ZL_HINWEISE) if (m.test(t)) return k;
  return 'sonstige';
}

// Kopfzeile -> { kategorien: [...], unvollstaendig: Ja/Nein, texte: [Hinweistexte, nur zum Herausloesen aus H] }
function zlKopf(zeilen) {
  const k = Array.isArray(zeilen) && zeilen[0] && typeof zeilen[0] === 'object' ? zeilen[0] : {};
  if (k.G !== 'Hinweis') return { kategorien: [], unvollstaendig: false, texte: [] };
  const voll = zlText(k.H);
  const texte = voll.split(' | ').map(zlText).filter(Boolean);
  const kategorien = [...new Set(texte.map(zlHinweisKategorie))];
  return { kategorien, unvollstaendig: kategorien.includes('unvollstaendig'), texte: [voll, ...texte] };
}

// Gruende einer Zeile -> Set der Kategorien (ohne Text). sicher: true/false/undefined (Meldung des Modells je Position).
function zlGruende(zeile, kopf, sicher) {
  let h = String(zeile.H ?? '');
  for (const t of kopf.texte) if (t) h = h.split(t).join('');
  const kat = new Set();
  let unbekannt = false;
  let hinweis = false;
  for (const teil of h.split('; ').map(zlText).filter(Boolean)) {
    const k = zlKategorie(teil);
    if (k === 'hinweis') hinweis = true;
    else if (k === 'info') continue;
    else if (k) kat.add(k);
    else unbekannt = true;
  }
  if (hinweis) kopf.kategorien.forEach((k) => kat.add(k));
  if (sicher === false || (sicher === undefined && unbekannt)) kat.add('modell_unsicher');
  if (!kat.size) kat.add('sonstige');
  return kat;
}

function zlKosten(ein, aus) {
  if (ein === null && aus === null) return null;
  return Math.round(((ein || 0) * ZL_PREIS_EIN + (aus || 0) * ZL_PREIS_AUS) / 1e4 * 1000) / 1000;
}

// Lauf -> Zaehlzeile (ohne Zeitpunkt, Betrieb, Dauer und Fassung - die setzt der Workflow bzw. die Datenbank).
//   zeilen     Zeilen der Excel-Tabelle (ab Index 3 die Positionen)
//   lesefehler Meldung statt Ergebnis (Beleg nicht lesbar) oder leer
//   sicher     [true|false je Position] aus der Erfassung des Modells oder null
//   seiten     Seiten der PDF-Datei; mitListe: Artikelliste hochgeladen; usage: [{ prompt_tokens, completion_tokens }]
function zlZeile({ zeilen, lesefehler, sicher, seiten, mitListe, usage }) {
  const z = Array.isArray(zeilen) ? zeilen.filter((x) => x && typeof x === 'object') : [];
  const u = (Array.isArray(usage) ? usage : []).filter((x) => x && typeof x === 'object');
  const ein = u.length ? u.reduce((s, x) => s + (zlGanz(x.prompt_tokens) || 0), 0) : null;
  const aus = u.length ? u.reduce((s, x) => s + (zlGanz(x.completion_tokens) || 0), 0) : null;
  const gruende = {};
  let ok = 0;
  let pruefen = 0;
  const nichtLesbar = !!zlText(lesefehler);
  const kopf = zlKopf(z);
  if (!nichtLesbar) {
    z.slice(3).forEach((zeile, i) => {
      if (zeile.G === 'OK') { ok += 1; return; }
      pruefen += 1;
      const s = Array.isArray(sicher) && typeof sicher[i] === 'boolean' ? sicher[i] : undefined;
      zlGruende(zeile, kopf, s).forEach((k) => { gruende[k] = (gruende[k] || 0) + 1; });
    });
  }
  return {
    ergebnis: nichtLesbar ? 'nicht lesbar' : 'verarbeitet',
    seiten: zlGanz(seiten),
    positionen: ok + pruefen,
    positionen_ok: ok,
    positionen_pruefen: pruefen,
    pruefgruende: gruende,
    hinweis_unvollstaendig: nichtLesbar ? false : kopf.unvollstaendig,
    mit_artikelliste: !!mitListe,
    token_ein: ein,
    token_aus: aus,
    kosten_ct: zlKosten(ein, aus),
  };
}

// Prueft eine Zaehlzeile gegen das feste Schema; wirft bei jeder Abweichung (auch bei einem Feld zu viel).
var ZL_FELDER = ['ergebnis', 'seiten', 'positionen', 'positionen_ok', 'positionen_pruefen', 'pruefgruende',
  'hinweis_unvollstaendig', 'mit_artikelliste', 'token_ein', 'token_aus', 'kosten_ct'];

function zlPruefen(zeile) {
  const felder = Object.keys(zeile || {});
  const fremd = felder.filter((f) => !ZL_FELDER.includes(f));
  if (fremd.length || felder.length !== ZL_FELDER.length) throw new Error('Zaehlzeile mit falschen Feldern (' + fremd.join(', ') + ')');
  if (!ZL_ERGEBNISSE.includes(zeile.ergebnis)) throw new Error('Zaehlzeile mit unbekanntem Ergebnis');
  for (const f of ['seiten', 'token_ein', 'token_aus']) if (zeile[f] !== null && zlGanz(zeile[f]) === null) throw new Error('Zaehlzeile ' + f + ' keine Zahl');
  for (const f of ['positionen', 'positionen_ok', 'positionen_pruefen']) if (zlGanz(zeile[f]) === null) throw new Error('Zaehlzeile ' + f + ' keine Zahl');
  if (zeile.positionen !== zeile.positionen_ok + zeile.positionen_pruefen) throw new Error('Zaehlzeile Positionen passen nicht');
  if (typeof zeile.hinweis_unvollstaendig !== 'boolean' || typeof zeile.mit_artikelliste !== 'boolean') throw new Error('Zaehlzeile Ja/Nein fehlt');
  if (zeile.kosten_ct !== null && !(typeof zeile.kosten_ct === 'number' && zeile.kosten_ct >= 0)) throw new Error('Zaehlzeile Kosten keine Zahl');
  const g = zeile.pruefgruende;
  if (!g || typeof g !== 'object' || Array.isArray(g)) throw new Error('Zaehlzeile ohne Pruefgruende');
  for (const [k, v] of Object.entries(g)) {
    if (!ZL_SCHLUESSEL.includes(k) || zlGanz(v) === null || v === 0) throw new Error('Zaehlzeile mit unbekanntem Pruefgrund');
  }
  return zeile;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ZL_PREIS_EIN, ZL_PREIS_AUS, ZL_ERGEBNISSE, ZL_KATEGORIEN, ZL_SCHLUESSEL, ZL_MUSTER, ZL_HINWEISE, ZL_FELDER,
    zlText, zlGanz, zlKategorie, zlHinweisKategorie, zlKopf, zlGruende, zlKosten, zlZeile, zlPruefen };
}
