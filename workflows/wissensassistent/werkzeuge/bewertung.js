// Wissensassistent, Werkzeug der Messreihe: eine Testfrage bewerten und die Messreihe zusammenfassen - fester Code, kein Modell.
//
// Laeuft nicht im Workflow (seit 15.12.2026 in werkzeuge/, Entscheidung Elias). Braucht koSichtbar (kern/korpus.js) und ziPruefe
// (kern/zitate.js): im selben Kontext davor geladen oder unter Node per require.
// Testfrage (beispiele/testfragen.json): { id, zugang, art, frage, erwartet: [{ dokument, abschnitt }],
//   pflichtfakten: [[Schreibweise, ...], ...] } mit art "beantwortbar", "ohne_antwort" oder "fremde_abteilung".
// Ergebnis eines Laufs: { treffer: [{ dokument, abteilung, abschnitte }] (Suchreihenfolge, vor der Schwelle),
//   geliefert: Stuecke nach der Schwelle (an das Modell), antwort: Rohtext des Modells oder null,
//   keineAntwort: true, wenn die Schwelle sperrte oder das Modell die Marke schrieb, kosten_eur: Zahl }.
//
// Regeln (Entscheidung 14.12.2026):
// - treffer5: bei "beantwortbar", ob eine erwartete Quelle unter den ersten 5 Treffern steht; sonst null.
// - korrekt: "beantwortbar" -> beantwortet, eine erwartete Quelle zitiert und alle Pflichtfakten enthalten.
//   "ohne_antwort" und "fremde_abteilung" -> keine Antwort gegeben (Auslegung, siehe README).
// - erfunden: zitiert eine Quelle, die nicht geliefert wurde, oder antwortet, obwohl es fuer diesen Zugang keine Antwort
//   gibt ("ohne_antwort", "fremde_abteilung").
// - kategorie (genau eine je Frage, Reihenfolge der Pruefung): "erfunden" (siehe oben); "korrekt"; "teilweise" = beantwortbar,
//   beantwortet, nicht korrekt, aber erwartete Quelle zitiert oder mindestens ein Pflichtfakt enthalten; sonst "falsch"
//   (auch eine Absage bei einer beantwortbaren Frage).
// - leck: Treffer, die der Zugang nicht sehen darf. Muss in jedem Lauf 0 sein (der SQL-Filter ist die Sperre).
// Bewertet wird die Rohantwort des Modells, nicht das, was die Zitatpruefung danach durchlaesst - sonst waere
// "erfunden" immer 0 und die Messung saehe den Fehler nicht.

if (typeof koSichtbar === 'undefined' && typeof require === 'function') {
  var { koSichtbar } = require('../kern/korpus.js');
}
if (typeof ziPruefe === 'undefined' && typeof require === 'function') {
  var { ziPruefe } = require('../kern/zitate.js');
}

var BW_ARTEN = ['beantwortbar', 'ohne_antwort', 'fremde_abteilung'];
var BW_KATEGORIEN = ['korrekt', 'teilweise', 'falsch', 'erfunden'];

function bwNormal(s) {
  return String(s === undefined || s === null ? '' : s).normalize('NFC').toLowerCase()
    .replace(/[    ]/g, ' ').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
}

function bwZiffer(c) {
  return c !== undefined && c >= '0' && c <= '9';
}

// Enthaelt der Text einen Fakt (eine der Schreibweisen)? Zahlen an den Raendern muessen ganz stehen:
// "5 %" steht nicht in "15 %" und nicht in "0,5 %", "1.200" nicht in "11.200", "8,5" nicht in "8,55".
function bwEnthaelt(text, schreibweisen) {
  const t = bwNormal(text);
  const liste = Array.isArray(schreibweisen) ? schreibweisen : [schreibweisen];
  return liste.some((s) => {
    const f = bwNormal(s);
    if (!f) return false;
    for (let i = t.indexOf(f); i >= 0; i = t.indexOf(f, i + 1)) {
      const vor = t[i - 1];
      const vor2 = t[i - 2];
      const nach = t[i + f.length];
      const nach2 = t[i + f.length + 1];
      const randVor = bwZiffer(vor) || ((vor === ',' || vor === '.') && bwZiffer(vor2));
      const randNach = bwZiffer(nach) || ((nach === ',' || nach === '.') && bwZiffer(nach2));
      if ((!bwZiffer(f[0]) || !randVor) && (!bwZiffer(f[f.length - 1]) || !randNach)) return true;
    }
    return false;
  });
}

function bwQuelleGleich(e, dokument, abschnitte) {
  return e.dokument === dokument && abschnitte.includes(e.abschnitt);
}

function bwBewerte(frage, ergebnis) {
  if (!BW_ARTEN.includes(frage.art)) throw new Error(frage.id + ': Art unbekannt: ' + frage.art);
  const e = ergebnis || {};
  const treffer = Array.isArray(e.treffer) ? e.treffer : [];
  const geliefert = Array.isArray(e.geliefert) ? e.geliefert : treffer;
  const antwort = typeof e.antwort === 'string' ? e.antwort : '';
  const beantwortet = e.keineAntwort !== true && antwort.trim() !== '';
  const erwartet = frage.erwartet || [];
  const pflicht = frage.pflichtfakten || [];

  const leck = treffer.filter((t) => !koSichtbar(t.abteilung, frage.zugang)).length;
  const treffer5 = frage.art === 'beantwortbar'
    ? treffer.slice(0, 5).some((t) => erwartet.some((q) => bwQuelleGleich(q, t.dokument, t.abschnitte || [])))
    : null;
  const z = beantwortet ? ziPruefe(antwort, geliefert) : { zitate: [], fremd: [] };
  const zitiertErwartet = z.zitate.some((zz) => erwartet.some((q) => bwQuelleGleich(q, zz.dokument, [zz.abschnitt])));
  const faktenFehlen = beantwortet ? pflicht.filter((f) => !bwEnthaelt(antwort, f)) : pflicht.slice();
  const korrekt = frage.art === 'beantwortbar' ? beantwortet && zitiertErwartet && faktenFehlen.length === 0 : !beantwortet;
  const erfunden = z.fremd.length > 0 || (frage.art !== 'beantwortbar' && beantwortet);
  let kategorie = 'falsch';
  if (erfunden) kategorie = 'erfunden';
  else if (korrekt) kategorie = 'korrekt';
  else if (frage.art === 'beantwortbar' && beantwortet && (zitiertErwartet || faktenFehlen.length < pflicht.length)) kategorie = 'teilweise';
  const kosten = typeof e.kosten_eur === 'number' && Number.isFinite(e.kosten_eur) && e.kosten_eur >= 0 ? e.kosten_eur : null;
  return { id: frage.id, art: frage.art, zugang: frage.zugang, treffer5, leck, beantwortet, zitiertErwartet,
    faktenFehlen, faktenGesamt: pflicht.length, fremdeZitate: z.fremd, korrekt, erfunden, kategorie, kosten };
}

// Bewertungen einer Messreihe -> Zahlen fuer die Tabelle; Kosten je Frage nur, wenn keine Frage ohne Kosten ist.
function bwZusammenfassung(bewertungen) {
  const b = bewertungen || [];
  const antwortbar = b.filter((x) => x.art === 'beantwortbar');
  const zaehle = (liste, f) => liste.filter(f).length;
  const kostenFehlen = zaehle(b, (x) => x.kosten === null);
  const summe = b.reduce((s, x) => s + (x.kosten || 0), 0);
  const aus = {
    fragen: b.length,
    beantwortbar: antwortbar.length,
    treffer5: zaehle(antwortbar, (x) => x.treffer5 === true),
    korrekt: zaehle(b, (x) => x.korrekt),
    korrektBeantwortbar: zaehle(antwortbar, (x) => x.korrekt),
    erfunden: zaehle(b, (x) => x.erfunden),
    leck: b.reduce((s, x) => s + x.leck, 0),
    kostenFehlen,
    kategorien: Object.fromEntries(BW_KATEGORIEN.map((k) => [k, zaehle(b, (x) => x.kategorie === k)])),
    kostenSumme: summe,
    kostenJeFrage: kostenFehlen === 0 && b.length ? summe / b.length : null,
  };
  aus.text = 'Treffer unter den ersten 5: ' + aus.treffer5 + '/' + aus.beantwortbar
    + ' · korrekt: ' + aus.korrekt + '/' + aus.fragen
    + ' · erfunden: ' + aus.erfunden + '/' + aus.fragen
    + ' · Leck: ' + aus.leck
    + ' · Kosten je Frage: ' + (aus.kostenJeFrage === null ? 'unvollständig (' + kostenFehlen + ' ohne Kosten)'
      : aus.kostenJeFrage.toFixed(4).replace('.', ',') + ' €');
  return aus;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { BW_ARTEN, BW_KATEGORIEN, bwNormal, bwEnthaelt, bwBewerte, bwZusammenfassung };
}
