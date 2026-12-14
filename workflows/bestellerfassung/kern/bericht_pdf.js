// Bestellerfassung, Wochenbericht als PDF-Anhang (seit 09.12.2026): aus den Zaehlzeilen je Betrieb die Eingabe D der
// freigegebenen Vorlage wochenbericht_pdf.js (renderWochenbericht), die kurze Mail dazu und der Dateiname des Anhangs.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar; braucht bericht.js (wbZeitraum, wbZaehlen, wbOrtsdatum,
// wbMitternacht, wbDatum, wbZahl, wbSchluessel, wbBerichte) und wochenbericht_pdf.js davor. D enthaelt nur Zaehlwerte und
// die Firmenbezeichnung (Feld betrieb der Zaehlzeile bzw. der Tabelle betriebe), keine Inhalte aus Bestellungen.
//
// Gebildet wird D so (Woche = Montag 00:00 bis Montag 00:00 Europe/Berlin, Kalenderwoche nach ISO 8601):
//   nr        laufende Berichtswoche: Kalenderwochen vom Beginn bis zur Berichtswoche, die erste zaehlt als 1. Beginn =
//             Angabe "beginn" je Betrieb (Tabelle betriebe, seit 09.12.2026); fehlt sie, die erste aufbewahrte Zaehlzeile
//             (nur lesend, keine neuen Rechte; nach 12 Monaten rueckt sie dann nach)
//   wochen    je Woche [KW, Bestellungen], hoechstens die letzten 8, nie vor der Woche des Beginns
//   vorwoche  Zahlen der Woche davor, null in der ersten Berichtswoche
//   gruende   alle Pruefgrund-Kategorien der Woche als [Schluessel, Anzahl], Anzahl > 0, absteigend, bei Gleichstand in der
//             Reihenfolge von ZL_KATEGORIEN. Eine Position kann mehrere Gruende haben; Bezeichnung, Hinweissatz und die
//             Pruefung (jede Anzahl <= PRUEFEN, Summe >= PRUEFEN) macht die Vorlage (Fassung 2, seit 09.12.2026)
//   sek       mittlere Dauer der verarbeiteten Laeufe in ganzen Sekunden, null ohne verarbeiteten Lauf
//   beginn    das Datum des Beginns (Text); die Summen "seit Beginn" kommen aus den aufbewahrten Zeilen (12 Monate)
//   minuten_je_bestellung  Wert aus betriebe, auch mit Nachkommastelle, oder null
//
// Kein PDF (wpDaten wirft WP_KEIN_PDF mit festem Grund), dann geht die bisherige Textmail:
//   keine Zeile       der Betrieb hat weder Beginn noch bis zum Ende der Berichtswoche eine Zaehlzeile
//   Beginn            der Beginn liegt nach der Berichtswoche oder ist kein Datum
//   Minuten           minuten_je_bestellung ist keine Zahl > 0
//   Positionen        Bestellungen ohne Positionen - der Satz "Kurz: ..." haette keinen Anteil
//   Vorlage           die Vorlage wirft (etwa Gruende, die PRUEFEN nicht abdecken)
// "keine Zeile" ist kein Fehler (kein Alarm), alle anderen Gruende melden "Wochenbericht-PDF nicht erzeugt".

var WP_KEIN_PDF = 'Wochenbericht-PDF nicht moeglich';
var WP_MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November',
  'Dezember'];

function wpFehler(grund) {
  const e = new Error(WP_KEIN_PDF + ' - ' + grund);
  e.wpGrund = grund;
  return e;
}

// Ortsdatum [Jahr, Monat, Tag] -> [ISO-Jahr, ISO-KW]
function wpIsoWoche(j, m, t) {
  const d = new Date(Date.UTC(j, m - 1, t));
  const wt = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - wt + 3); // Donnerstag derselben Woche
  const isoJahr = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoJahr, 0, 4));
  const tage = (d - jan4) / (24 * 3600 * 1000);
  return [isoJahr, 1 + Math.round((tage - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7)];
}

// Montag 00:00 Ortszeit der Woche, in der ms liegt, verschoben um n Wochen -> UTC-ms
function wpMontag(ms, n) {
  const [j, m, t, wt] = wbOrtsdatum(ms);
  const d = new Date(Date.UTC(j, m - 1, t - wt + 7 * (n || 0)));
  return wbMitternacht(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

// Woche [von, bis) -> "7. bis 13. Dezember 2026" / "30. November bis 6. Dezember 2026" / "28. Dezember 2026 bis 3. Januar 2027"
function wpZeitraumText(von, bis) {
  const [j1, m1, t1] = wbOrtsdatum(von);
  const [j2, m2, t2] = wbOrtsdatum(bis - 12 * 3600 * 1000);
  const ende = t2 + '. ' + WP_MONATE[m2 - 1] + ' ' + j2;
  if (j1 !== j2) return t1 + '. ' + WP_MONATE[m1 - 1] + ' ' + j1 + ' bis ' + ende;
  if (m1 !== m2) return t1 + '. ' + WP_MONATE[m1 - 1] + ' bis ' + ende;
  return t1 + '. bis ' + ende;
}

// Zeitpunkt -> "14.12.2026, 07:00 Uhr" (Ortszeit)
function wpErstellt(ms) {
  const d = new Date(ms + wbVersatz(ms));
  return wbDatum(ms) + ', ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' Uhr';
}

// Betrieb -> Teil des Dateinamens: Umlaute umschreiben, alles ausser A-Z, a-z, 0-9 zu "_"
function wpDateiteil(betrieb) {
  const s = String(betrieb ?? '').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return s || 'Betrieb';
}

function wpDateiname(D) {
  return 'Wochenbericht_KW' + D.kw + '-' + D.jahr + '_' + wpDateiteil(D.betrieb) + '.pdf';
}

// Alle Pruefgruende der verarbeiteten Laeufe in [von, bis) -> [[Schluessel, Anzahl], ...]
function wpGruende(zeilen, von, bis, kategorien) {
  const summe = {};
  zeilen.filter((x) => x.ms >= von && x.ms < bis && x.ergebnis === 'verarbeitet')
    .forEach((x) => Object.entries(x.pruefgruende || {}).forEach(([k, n]) => { summe[k] = (summe[k] || 0) + (Number(n) || 0); }));
  const reihenfolge = kategorien.map((k) => k[0]);
  return Object.entries(summe).filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || reihenfolge.indexOf(a[0]) - reihenfolge.indexOf(b[0]))
    .map(([k, n]) => [k, n]);
}

// Angabe "beginn" ('JJJJ-MM-TT' oder leer) -> UTC-ms von 00:00 Ortszeit, null wenn leer; wirft bei ungueltigem Datum
function wpBeginn(beginn) {
  const s = String(beginn ?? '').trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!d || d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) throw wpFehler('Beginn');
  return wbMitternacht(+m[1], +m[2], +m[3]);
}

function wpSek(s) {
  return s === null || s === undefined ? null : Math.round(s);
}

// Ein Betrieb -> D. zeilen: alle Zaehlzeilen (wie fuer wbBerichte), name: Bezeichnung wie im Bericht,
// minuten: Wert aus betriebe (null/leer = ohne Zeitangabe), beginn: Angabe aus betriebe ('JJJJ-MM-TT' oder leer).
// Wirft wpFehler(<Grund>), wenn kein PDF moeglich ist.
function wpDaten({ zeilen, name, minuten, beginn, stichtag, kategorien }) {
  const zr = wbZeitraum(stichtag);
  const jetzt = new Date(stichtag).getTime();
  const k = wbSchluessel(name);
  const eigene = (Array.isArray(zeilen) ? zeilen : []).filter((x) => x && x.zeitpunkt)
    .map((x) => Object.assign({}, x, { ms: new Date(x.zeitpunkt).getTime() }))
    .filter((x) => Number.isFinite(x.ms) && (wbSchluessel(x.betrieb) || '(unbekannt)') === k);
  const bisher = eigene.filter((x) => x.ms < zr.bis);
  const beginnMs = wpBeginn(beginn);
  if (beginnMs === null && !bisher.length) throw wpFehler('keine Zeile');
  let minB = null;
  if (minuten !== null && minuten !== undefined && String(minuten).trim() !== '') {
    minB = Number(minuten);
    if (!Number.isFinite(minB) || minB <= 0) throw wpFehler('Minuten');
  }
  const erste = beginnMs !== null ? beginnMs : Math.min(...bisher.map((x) => x.ms));
  const beginnMontag = wpMontag(erste, 0);
  const nr = Math.round((zr.von - beginnMontag) / (7 * 24 * 3600 * 1000)) + 1;
  if (nr < 1) throw wpFehler('Beginn');
  const wochen = [];
  for (let i = Math.max(0, nr - 8); i < nr; i += 1) {
    const von = wpMontag(zr.von, i - (nr - 1));
    const bis = wpMontag(zr.von, i - (nr - 1) + 1);
    const [j, m, t] = wbOrtsdatum(von);
    wochen.push([wpIsoWoche(j, m, t)[1], wbZaehlen(eigene, von, bis, kategorien, jetzt).bestellungen]);
  }
  const w = wbZaehlen(eigene, zr.von, zr.bis, kategorien, jetzt);
  const v = nr > 1 ? wbZaehlen(eigene, zr.vorVon, zr.vorBis, kategorien, jetzt) : null;
  const gruende = wpGruende(eigene, zr.von, zr.bis, kategorien);
  if (w.bestellungen > 0 && w.positionen === 0) throw wpFehler('Positionen');
  const verarbeitet = bisher.filter((x) => x.ergebnis === 'verarbeitet');
  const [j0, m0, t0] = wbOrtsdatum(zr.von);
  const [jahr, kw] = wpIsoWoche(j0, m0, t0);
  return {
    betrieb: name,
    nr,
    kw,
    jahr,
    zeitraum: wpZeitraumText(zr.von, zr.bis),
    erstellt: wpErstellt(jetzt),
    muster: false,
    minuten_je_bestellung: minB,
    wochen,
    vorwoche: v === null ? null : { pos: v.positionen, ok: v.ok, pruefen: v.pruefen, nicht_lesbar: v.nicht_lesbar,
      fehlgeschlagen: v.fehler, ohne_abschluss: v.ohne_abschluss, sek: wpSek(v.dauer_s) },
    postfach: w.postfach,
    pos: w.positionen,
    ok: w.ok,
    pruefen: w.pruefen,
    nicht_lesbar: w.nicht_lesbar,
    fehlgeschlagen: w.fehler,
    ohne_abschluss: w.ohne_abschluss,
    sek: wpSek(w.dauer_s),
    gruende,
    beginn: wbDatum(erste),
    best_gesamt: verarbeitet.length,
    pos_gesamt: verarbeitet.reduce((s, x) => s + (Number(x.positionen) || 0), 0),
  };
}

// Text der kurzen Mail zum PDF (Wortlaut Auftrag Elias 09.12.2026; "1 Bestellung" in der Einzahl wie die Vorlage)
function wpMailText(D) {
  const best = D.wochen[D.wochen.length - 1][1];
  const kurz = best === 0
    ? 'In dieser Woche ist keine Bestellung eingegangen.'
    : 'Kurz: ' + wbZahl(best) + (best === 1 ? ' Bestellung' : ' Bestellungen') + ' vorerfasst, ' +
      Math.round((100 * D.ok) / D.pos) + ' % der Positionen ohne Nacharbeit.';
  return ['Guten Morgen,', '',
    'im Anhang finden Sie den Wochenbericht Ihrer Bestellerfassung für die Kalenderwoche ' + D.kw + ' (' + D.zeitraum + ').', '',
    kurz, '',
    'Bei Fragen antworten Sie einfach auf diese Mail.', '',
    'Elias Röhrner, Röhrner Automation'].join('\n');
}

// Alle Berichte wie wbBerichte, je Bericht dazu: pdf (true/false), bei true D, html, dateiname, text_pdf; bei false
// grund und alarm (false nur bei "keine Zeile"). Wirft nie wegen eines einzelnen Betriebs.
function wpBerichte({ zeilen, betriebe, stichtag, standard, kategorien, render }) {
  const konf = new Map();
  for (const b of Array.isArray(betriebe) ? betriebe : []) if (b && wbText(b.betrieb)) konf.set(wbSchluessel(b.betrieb), b);
  return wbBerichte({ zeilen, betriebe, stichtag, standard, kategorien }).map((b) => {
    const basis = { an: b.an.join(', '), betreff: b.betreff, text: b.text };
    try {
      const k = konf.get(wbSchluessel(b.betrieb)) || {};
      const D = wpDaten({ zeilen, name: b.betrieb, minuten: k.minuten_je_bestellung, beginn: k.beginn, stichtag, kategorien });
      const html = render(D);
      return Object.assign(basis, { pdf: true, D, html, dateiname: wpDateiname(D), text_pdf: wpMailText(D) });
    } catch (e) {
      const grund = e && e.wpGrund ? e.wpGrund : 'Vorlage';
      return Object.assign(basis, { pdf: false, grund, alarm: grund !== 'keine Zeile' });
    }
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { WP_KEIN_PDF, WP_MONATE, wpFehler, wpIsoWoche, wpMontag, wpZeitraumText, wpErstellt, wpDateiteil,
    wpDateiname, wpGruende, wpBeginn, wpSek, wpDaten, wpMailText, wpBerichte };
}
