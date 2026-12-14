// Bestellerfassung, Doppellesung (seit 14.12.2026, Block 1c): der Hauptaufruf laeuft je Beleg zweimal mit identischer
// Anfrage; verglichen wird hier im Code, nicht vom Modell. Eingang sind die zwei Tabellen, die pfZeilen (pruefung.js) bzw.
// antwZeilen (antwort.js) je Lesung gebaut haben - also nach derselben Normalisierung wie die bestehende Pruefung.
//   gleich             gleiche Zahl der Positionen und je Position Artikelnummer, Menge, Einheit, Preis gleich: die Tabelle
//                      der ersten Lesung unveraendert (Ampel wie bisher).
//   Feld verschieden   diese Position PRUEFEN mit dem festen Grund "zwei Lesungen uneinig", beide Werte dahinter in Klammern.
//   Zahl verschieden   ganzer Beleg PRUEFEN: Hinweis in der Kopfzeile "Zwei Lesungen uneinig - Positionen <n1> / <n2>",
//                      jede Position "Beleg prüfen, siehe Hinweis oben" (wie die Hinweise aus pruefung.js).
// Vergleichsform: Artikelnummer ohne Leerraum, gross (wie pfSchluessel); Einheit klein ohne Punkt und Leerraum (wie der
// Einheitenvergleich in pfZeilen, die Stueck-Schreibweisen hat pfEinheit schon auf Stk gebracht); Menge und Preis als Zahl
// (Zahlenformat und Preiseinheit hat pfZeilen aufgeloest), leer gleich leer.
// Seit Block 1d (14.12.2026, Entscheidung Elias) auch die Kopffelder aus dem Hauptaufruf: Kunde, Bestelldatum,
// Wunschliefertermin. Verschieden -> Kopfzeile "Zwei Lesungen uneinig - <Feld> <Wert 1> / <Wert 2>", ganzer Beleg PRUEFEN.
// Vergleichsform Kopf: ein Datum (TT.MM.JJ, TT.MM.JJJJ, JJJJ-MM-TT) als JJJJ-MM-TT, sonst klein ohne Leerraum und Satzzeichen
// ("KW 46 / KW 48" = "KW 46, KW 48"). Bestellnummer, Kundennummer, Lieferadresse, Anschrift, USt-IdNr., E-Mail sichern die zwei
// Kopflesungen (kopf.js).
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var LS_GRUND = 'zwei Lesungen uneinig';
var LS_HINWEIS = 'Zwei Lesungen uneinig';
var LS_BELEG = 'Beleg prüfen, siehe Hinweis oben';
var LS_FELDER = [['B', 'Artikelnummer'], ['D', 'Menge'], ['E', 'Einheit'], ['F', 'Preis']];
// Kopfzeile der Tabelle (ergZeilen): B Kunde, D Bestelldatum, F Wunschliefertermin
var LS_KOPF = [['B', 'Kunde'], ['D', 'Bestelldatum'], ['F', 'Wunschliefertermin']];

// Kopfwert -> Vergleichsform (Datum als JJJJ-MM-TT, sonst klein ohne Leerraum und Satzzeichen)
function lsKopfNorm(v) {
  const t = String(v ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]00:00(?::00)?(?:\.0+)?Z?)?$/);
  if (m) return 'd' + m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  if (m) return 'd' + (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  return t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

// Wert einer Spalte -> Vergleichsform
function lsNorm(spalte, v) {
  if (spalte === 'D' || spalte === 'F') {
    if (typeof v === 'number' && Number.isFinite(v)) return 'z' + Math.round(v * 1e6) / 1e6;
    const t = String(v ?? '').trim();
    return t === '' ? '' : 't' + t;
  }
  const t = String(v ?? '').trim();
  return spalte === 'B' ? t.toUpperCase().replace(/\s+/g, '') : t.toLowerCase().replace(/[.\s]/g, '');
}

// Wert fuer den Grund: wie in der Tabelle, leer als "leer", ohne Semikolon (trennt die Gruende), hoechstens 40 Zeichen
function lsWert(v) {
  const t = (typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '').trim()).replace(/;/g, ',');
  return t === '' ? 'leer' : t.slice(0, 40);
}

// Zwei Tabellen (je Kopf, Leerzeile, Spaltenkopf, ab Index 3 die Positionen) -> { zeilen, uneinig, gleich }
//   zeilen   Tabelle der ersten Lesung, wo noetig auf PRUEFEN gesetzt
//   uneinig  [{ pos, feld, a, b }] - pos null bei verschiedener Zahl der Positionen
function lsVergleichen(a, b) {
  const za = Array.isArray(a) ? a : [];
  const zb = Array.isArray(b) ? b : [];
  if (za.length < 3 || zb.length < 3) throw new Error('Doppellesung ohne zwei Tabellen');
  const aus = za.map((z) => Object.assign({}, z));
  const pa = za.slice(3);
  const pb = zb.slice(3);
  const uneinig = [];
  const kopfTeile = [];
  if (pa.length !== pb.length) {
    uneinig.push({ pos: null, feld: 'Positionen', a: pa.length, b: pb.length });
    kopfTeile.push('Positionen ' + pa.length + ' / ' + pb.length);
  }
  for (const [sp, name] of LS_KOPF) {
    if (lsKopfNorm(za[0][sp]) !== lsKopfNorm(zb[0][sp])) {
      uneinig.push({ pos: 'Kopf', feld: name, a: za[0][sp], b: zb[0][sp] });
      kopfTeile.push(name + ' ' + lsWert(za[0][sp]) + ' / ' + lsWert(zb[0][sp]));
    }
  }
  if (kopfTeile.length) {
    const h = LS_HINWEIS + ' - ' + kopfTeile.join('; ');
    aus[0] = Object.assign({}, aus[0], { G: 'Hinweis', H: aus[0].G === 'Hinweis' && aus[0].H ? aus[0].H + ' | ' + h : h });
    for (let i = 3; i < aus.length; i++) {
      aus[i] = Object.assign({}, aus[i], { G: 'PRÜFEN',
        H: [...new Set([LS_BELEG, ...String(aus[i].H || '').split('; ')].filter(Boolean))].join('; ') });
    }
    if (pa.length !== pb.length) return { zeilen: aus, uneinig, gleich: false };
  }
  pa.forEach((x, i) => {
    const y = pb[i];
    const teile = [];
    for (const [sp, name] of LS_FELDER) {
      if (lsNorm(sp, x[sp]) !== lsNorm(sp, y[sp])) {
        uneinig.push({ pos: i + 1, feld: name, a: x[sp], b: y[sp] });
        teile.push(name + ' ' + lsWert(x[sp]) + ' / ' + lsWert(y[sp]));
      }
    }
    if (!teile.length) return;
    const z = aus[3 + i];
    aus[3 + i] = Object.assign({}, z, { G: 'PRÜFEN',
      H: [...new Set([LS_GRUND + ' (' + teile.join(', ') + ')', ...String(z.H || '').split('; ')].filter(Boolean))].join('; ') });
  });
  return { zeilen: aus, uneinig, gleich: !uneinig.length };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LS_GRUND, LS_HINWEIS, LS_BELEG, LS_FELDER, LS_KOPF, lsNorm, lsKopfNorm, lsWert, lsVergleichen };
}
