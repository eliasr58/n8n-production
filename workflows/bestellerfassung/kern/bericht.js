// Bestellerfassung, Wochenbericht (seit 08.12.2026): aus den Zaehlzeilen (zaehlung.js) ein Bericht je Betrieb fuer die
// Woche Montag bis Sonntag vor dem Stichtag (Europe/Berlin).
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar (braucht Intl mit Zeitzonen, das Node mitbringt). Der Text ist
// ein fester Baustein: jede Zahl kommt aus den Zaehlzeilen, kein Freitext, keine Zusage. Gezaehlt wird so:
//   Bestellungen   Laeufe mit Ergebnis "verarbeitet" (ein hochgeladener Beleg = eine Bestellung)
//   Positionen     Summe der Positionen dieser Laeufe, davon OK und PRUEFEN mit Anteil
//   Pruefgruende   die drei Kategorien mit den meisten PRUEFEN-Positionen (bei Gleichstand die Reihenfolge in
//                  ZL_KATEGORIEN), im Klartext
//   nicht lesbar   Laeufe mit Ergebnis "nicht lesbar"
//   fehlgeschlagen Laeufe mit Ergebnis "Fehler"
//   ohne Abschluss Laeufe, die beim Erstellen des Berichts laenger als eine Stunde auf "läuft" stehen (seit 09.12.2026;
//                  vorher zaehlten sie als fehlgeschlagen - meist ist nur die Zaehlzeile nicht abgeschlossen worden)
//   Durchlaufzeit  Mittelwert der Dauer der verarbeiteten Laeufe (Hochladen bis fertige Datei)
//   Vorwoche       Bestellungen und Positionen der Woche davor
//   seit Beginn    Bestellungen und Positionen aller aufbewahrten Zeilen (hoechstens 12 Monate) bis zum Ende der Woche
//   Zeitersparnis  nur mit hinterlegten Minuten je Bestellung: Bestellungen x Minuten
// Ein Bericht je Betrieb, der hinterlegt ist (bericht = ja) oder in der Woche eine Zeile hat; ohne Zeilen ein kurzer
// Bericht mit Nullen. Empfaenger: hinterlegte Adressen, sonst die Standardadresse.

var WB_ZONE = 'Europe/Berlin';
var WB_TAG = 24 * 3600 * 1000;
var WB_OHNE_ABSCHLUSS_MS = 3600 * 1000; // "läuft" laenger als eine Stunde = ohne Abschluss

function wbText(v) {
  return String(v ?? '').trim();
}

// Betrieb vergleichen: ohne Gross-/Kleinschreibung, Leerraum zusammengefasst
function wbSchluessel(s) {
  return wbText(s).replace(/\s+/g, ' ').toLowerCase();
}

// Versatz der Zone zu UTC in ms zum Zeitpunkt ms
function wbVersatz(ms) {
  const t = {};
  for (const p of new Intl.DateTimeFormat('en-US', { timeZone: WB_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms))) t[p.type] = p.value;
  return Date.UTC(+t.year, +t.month - 1, +t.day, +t.hour, +t.minute, +t.second) - Math.floor(ms / 1000) * 1000;
}

// Ortsdatum (Jahr, Monat, Tag) in der Zone -> UTC-ms von 00:00 Ortszeit
function wbMitternacht(j, m, t) {
  const roh = Date.UTC(j, m - 1, t);
  let ms = roh - wbVersatz(roh);
  ms = roh - wbVersatz(ms);
  return ms;
}

// Ortsdatum eines Zeitpunkts -> [Jahr, Monat, Tag, Wochentag 0=Montag]
function wbOrtsdatum(ms) {
  const d = new Date(ms + wbVersatz(ms));
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), (d.getUTCDay() + 6) % 7];
}

// Stichtag -> Berichtswoche (Montag 00:00 bis Montag 00:00 Ortszeit) und die Woche davor, je [von, bis) in UTC-ms
function wbZeitraum(stichtag) {
  const ms = new Date(stichtag).getTime();
  if (!Number.isFinite(ms)) throw new Error('Stichtag ungueltig');
  const [j, m, t, wt] = wbOrtsdatum(ms);
  const tagMs = (n) => { const d = new Date(Date.UTC(j, m - 1, t - wt + n)); return wbMitternacht(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
  return { von: tagMs(-7), bis: tagMs(0), vorVon: tagMs(-14), vorBis: tagMs(-7) };
}

function wbDatum(ms) {
  const [j, m, t] = wbOrtsdatum(ms);
  return String(t).padStart(2, '0') + '.' + String(m).padStart(2, '0') + '.' + j;
}

function wbZahl(x, stellen = 0) {
  const s = Number(x).toFixed(stellen).replace('.', ',');
  const [ganz, rest] = s.split(',');
  return ganz.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (rest ? ',' + rest : '');
}

function wbAnzahl(n, eins, mehr) {
  return wbZahl(n) + ' ' + (n === 1 ? eins : mehr);
}

function wbProzent(teil, ganz) {
  return ganz ? wbZahl(Math.round(teil / ganz * 1000) / 10, 1) + ' %' : '–';
}

function wbDauer(minuten) {
  const m = Math.round(minuten);
  if (m < 60) return wbZahl(m) + (m === 1 ? ' Minute' : ' Minuten');
  const h = Math.floor(m / 60);
  const r = m % 60;
  return wbZahl(h) + (h === 1 ? ' Stunde' : ' Stunden') + (r ? ' ' + r + (r === 1 ? ' Minute' : ' Minuten') : '');
}

// Zeilen eines Betriebs in [von, bis) -> Zahlen; jetzt (ms): Zeitpunkt des Berichts, fuer "ohne Abschluss"
function wbZaehlen(zeilen, von, bis, kategorien, jetzt) {
  const z = zeilen.filter((x) => x.ms >= von && x.ms < bis);
  const v = z.filter((x) => x.ergebnis === 'verarbeitet');
  const sum = (f) => v.reduce((s, x) => s + (Number(x[f]) || 0), 0);
  const gruende = {};
  v.forEach((x) => Object.entries(x.pruefgruende || {}).forEach(([k, n]) => { gruende[k] = (gruende[k] || 0) + (Number(n) || 0); }));
  const reihenfolge = kategorien.map((k) => k[0]);
  const top = Object.entries(gruende).filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || reihenfolge.indexOf(a[0]) - reihenfolge.indexOf(b[0])).slice(0, 3)
    .map(([k, n]) => ({ kategorie: k, text: (kategorien.find((x) => x[0] === k) || [k, 'sonstiger Grund'])[1], positionen: n }));
  const dauern = v.map((x) => Number(x.dauer_ms)).filter((d) => Number.isFinite(d) && d >= 0);
  return {
    bestellungen: v.length,
    // seit 12.12.2026 (Postfachabruf): verarbeitete Läufe mit Eingangsweg "Postfach" - Teil von bestellungen
    postfach: v.filter((x) => x.eingangsweg === 'Postfach').length,
    positionen: sum('positionen'),
    ok: sum('positionen_ok'),
    pruefen: sum('positionen_pruefen'),
    nicht_lesbar: z.filter((x) => x.ergebnis === 'nicht lesbar').length,
    fehler: z.filter((x) => x.ergebnis === 'Fehler').length,
    ohne_abschluss: z.filter((x) => x.ergebnis === 'läuft' && Number.isFinite(jetzt) && jetzt - x.ms > WB_OHNE_ABSCHLUSS_MS).length,
    dauer_s: dauern.length ? dauern.reduce((s, d) => s + d, 0) / dauern.length / 1000 : null,
    top,
  };
}

// Text eines Berichts (fester Baustein)
function wbBrief(b) {
  const w = b.woche;
  const z = [];
  z.push('Guten Tag,');
  z.push('');
  z.push('hier die Zahlen der Bestellerfassung für ' + b.betrieb + ' in der Woche von Montag, ' + b.vonText + ', bis Sonntag, ' +
    b.bisText + '.');
  z.push('');
  if (!w.bestellungen && !w.nicht_lesbar && !w.fehler && !w.ohne_abschluss) {
    z.push('In dieser Woche wurden keine Bestellungen erfasst.');
    z.push('');
  }
  z.push('Bestellungen verarbeitet: ' + wbZahl(w.bestellungen) + ' (Vorwoche: ' + wbZahl(b.vorwoche.bestellungen) + ')');
  if (w.postfach > 0) z.push('davon über das Bestellpostfach: ' + wbZahl(w.postfach)); // Wortlaut Elias 12.12.2026, nur wenn N > 0
  z.push('Positionen: ' + wbZahl(w.positionen) + ' (Vorwoche: ' + wbZahl(b.vorwoche.positionen) + ')');
  if (w.positionen) {
    z.push('  davon OK: ' + wbZahl(w.ok) + ' (' + wbProzent(w.ok, w.positionen) + ')');
    z.push('  davon PRÜFEN: ' + wbZahl(w.pruefen) + ' (' + wbProzent(w.pruefen, w.positionen) + ')');
  }
  if (w.top.length) {
    z.push('Häufigste Prüfgründe (Zahl der Positionen):');
    w.top.forEach((t, i) => z.push('  ' + (i + 1) + '. ' + t.text + ': ' + wbZahl(t.positionen)));
  }
  z.push('Nicht lesbare Belege: ' + wbZahl(w.nicht_lesbar));
  z.push('Fehlgeschlagene Läufe: ' + wbZahl(w.fehler));
  z.push('Läufe ohne Abschluss (Zählung nicht abgeschlossen): ' + wbZahl(w.ohne_abschluss));
  if (w.dauer_s !== null) z.push('Mittlere Durchlaufzeit je Beleg: ' + wbZahl(w.dauer_s, 1) + ' Sekunden');
  if (b.minuten !== null) {
    z.push('Geschätzte Zeitersparnis, auf Basis Ihrer Angabe von ' + wbZahl(b.minuten, Number.isInteger(b.minuten) ? 0 : 1) +
      ' Minuten je Bestellung: ' + wbDauer(w.bestellungen * b.minuten));
  }
  z.push('');
  z.push(b.seit.erste
    ? 'Seit Beginn der Zählung am ' + b.seit.erste + ': ' + wbAnzahl(b.seit.bestellungen, 'Bestellung', 'Bestellungen') + ', ' +
      wbAnzahl(b.seit.positionen, 'Position', 'Positionen') + '.'
    : 'Seit Beginn der Zählung: keine Bestellungen.');
  z.push('');
  z.push('Positionen mit Status PRÜFEN sind in der Excel-Datei des jeweiligen Belegs markiert und von Hand zu kontrollieren.');
  z.push('Diese Nachricht wurde automatisch aus den Zählzeilen der Bestellerfassung erstellt.');
  z.push('');
  z.push('Mit freundlichen Grüßen');
  z.push('Röhrner Automation');
  return z.join('\n');
}

// zeilen: Zaehlzeilen ({ zeitpunkt, betrieb, ergebnis, positionen, positionen_ok, positionen_pruefen, pruefgruende,
//         dauer_ms }), betriebe: [{ betrieb, minuten_je_bestellung, empfaenger, bericht }], stichtag, standard: Adresse,
//         kategorien: ZL_KATEGORIEN
// -> [{ betrieb, an: [Adressen], betreff, text, woche, vorwoche, seit, minuten }] nach Betrieb sortiert
function wbBerichte({ zeilen, betriebe, stichtag, standard, kategorien }) {
  const zr = wbZeitraum(stichtag);
  const jetzt = new Date(stichtag).getTime();
  const alle = (Array.isArray(zeilen) ? zeilen : []).filter((x) => x && x.zeitpunkt)
    .map((x) => Object.assign({}, x, { ms: new Date(x.zeitpunkt).getTime(), schluessel: wbSchluessel(x.betrieb) || '(unbekannt)' }))
    .filter((x) => Number.isFinite(x.ms));
  const konf = new Map();
  for (const b of Array.isArray(betriebe) ? betriebe : []) {
    if (b && wbText(b.betrieb)) konf.set(wbSchluessel(b.betrieb), b);
  }
  const namen = new Map();
  for (const [k, b] of konf) if (b.bericht !== false) namen.set(k, wbText(b.betrieb));
  for (const x of alle) {
    if (x.ms >= zr.von && x.ms < zr.bis && !namen.has(x.schluessel)) {
      namen.set(x.schluessel, x.schluessel === '(unbekannt)' ? 'Betrieb unbekannt' : wbText(x.betrieb));
    }
  }
  const berichte = [];
  for (const [k, name] of namen) {
    const b = konf.get(k) || {};
    const eigene = alle.filter((x) => x.schluessel === k);
    const bisher = eigene.filter((x) => x.ms < zr.bis);
    const verarbeitet = bisher.filter((x) => x.ergebnis === 'verarbeitet');
    const minuten = Number(b.minuten_je_bestellung);
    const an = wbText(b.empfaenger).split(/[,;\s]+/).filter((a) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a));
    const bericht = {
      betrieb: name,
      an: an.length ? an : [standard],
      vonText: wbDatum(zr.von),
      bisText: wbDatum(zr.bis - WB_TAG / 2),
      woche: wbZaehlen(eigene, zr.von, zr.bis, kategorien, jetzt),
      vorwoche: wbZaehlen(eigene, zr.vorVon, zr.vorBis, kategorien, jetzt),
      seit: {
        erste: bisher.length ? wbDatum(Math.min(...bisher.map((x) => x.ms))) : null,
        bestellungen: verarbeitet.length,
        positionen: verarbeitet.reduce((s, x) => s + (Number(x.positionen) || 0), 0),
      },
      minuten: Number.isFinite(minuten) && minuten > 0 ? minuten : null,
    };
    bericht.betreff = 'Wochenbericht Bestellerfassung ' + name + ', ' + bericht.vonText + ' bis ' + bericht.bisText;
    bericht.text = wbBrief(bericht);
    berichte.push(bericht);
  }
  return berichte.sort((a, b) => a.betrieb.localeCompare(b.betrieb, 'de'));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { WB_ZONE, WB_OHNE_ABSCHLUSS_MS, wbText, wbSchluessel, wbVersatz, wbMitternacht, wbOrtsdatum, wbZeitraum, wbDatum, wbZahl, wbAnzahl, wbProzent,
    wbDauer, wbZaehlen, wbBrief, wbBerichte };
}
