// Wissensassistent, Kernlogik: Jede Zahl mit Einheit in der Antwort muss in einem der zitierten Stuecke stehen.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Seit 15.12.2026 (Ausbau V2).
// Das Modul entscheidet nur: zaPruefe -> { ok, zahlen, ohneBeleg }. Steht eine Zahl mit Einheit der Antwort in keinem
// zitierten Stueck (Titel + Zeilenumbruch + Text), wird die Antwort nicht gezeigt (Grund ZA_GRUND); Absagetext und Ablauf
// stehen in antwort.js und ablauf.js. Zitierte Stuecke: zaBelegstuecke(ziLies(antwort), geliefert).
//
// Feste Regeln (fester Code, keine Auslegung):
// Zahlen in deutscher Schreibweise
//   - Punkt vor genau drei Ziffern = Tausenderpunkt, auch mehrfach: 1.200 = 1200, 1.200.000 = 1200000. Ausnahme: nach
//     einer einzelnen fuehrenden 0 ist der Punkt ein Dezimalpunkt (0.500 = 0,5).
//   - Schmales oder geschuetztes Leerzeichen (U+202F, U+00A0) vor genau drei Ziffern = Tausendertrenner (1 200 = 1200).
//     Ein normales Leerzeichen trennt keine Tausender: "1 200 €" liest sich als 200 €.
//   - Komma = Dezimalkomma; Punkt vor 1, 2 oder 4+ Ziffern = Dezimalpunkt: 1,5 = 1.5 = 1,50; 0,22 = 0.22; 1.2000 = 1,2.
//   - Minus "-" oder "−" (U+2212) vor der Zahl: -5 °C. Ein Strich direkt nach einer Zahl ist ein Bereich (10-15 bar).
//   - Uhrzeit: H:MM oder HH:MM (Stunde 0..24, Minute 00..59) ist immer eine Uhrzeit, auch ohne "Uhr" (Tabellen der
//     Oeffnungszeiten); mit "Uhr" ausserdem "14 Uhr" und "7.30 Uhr". Wert ist der Text "HH:MM" ("14 Uhr" -> "14:00").
// Einheit
//   - steht direkt nach der Zahl, mit oder ohne ein Leerzeichen; nur € und EUR auch davor ("€ 45", "EUR 2.400").
//   - zaehlt nur als ganzes Wort: danach kein Buchstabe, keine Ziffer und kein Bindestrich mit Buchstabe oder Ziffer
//     ("45 l" ja, "45 lange" nein, "5 m" ja, "5 mal" nein, "3 A" ja, "3 Ab" nein, "4 W-310" nein).
//   - Schreibweisen -> eine normierte Einheit (ZA_EINHEITEN); die laengste passende Schreibweise gewinnt.
//     Arbeitstage, Werktage, Kalendertage, Betriebsstunden (Bh) und andere ...stunden sind eigene Einheiten.
// Bereiche, Masse und Aufzaehlungen: "10–15 bar", "10 - 15 bar", "10 bis 15 bar", "zwischen 10 und 15 bar", "400 × 200 mm",
//   "3x400 V", "1, 10 oder 100 µm", "plus 61 bis plus 100 oder minus 16 bis minus 40 Stunden": eine Zahl ohne eigene Einheit erbt
//   die Einheit der folgenden Zahl, wenn dazwischen nur ein Bindeglied steht (Strich, x, ×, bis, und, oder, sowie, bzw.), danach
//   hoechstens ein Vorzeichenwort (plus, minus); ein Komma nur innerhalb einer solchen Kette, also wenn die folgende Zahl selbst
//   geerbt hat ("1, 10 oder 100 µm" ja, "HLP 46, 25 Liter" nein); jede Zahl ist ein eigener Eintrag. Seit 15.12.2026 (Sitzung B2, Entscheidung
//   Elias 19:05 Nr. 2: Einheit nur hinter dem letzten Glied, Fall K10); vorher nur Strich, bis und "zwischen ... und".
//   Vorzeichenwoerter aendern den Wert nicht ("minus 40 Stunden" = 40 h, in Antwort und Stueck gleich gelesen).
// Nicht gelesen: Zitate ([SV-02 §4], § 4), Kennungen (Zahl direkt nach einem Buchstaben oder Buchstabe+Bindestrich:
//   E-704, W-601, ET-DZ-4410, PE-21, EP2; Zahl nach einer Kennung der Form LR-XX: LR-DZ 630), Datumsangaben (15.03.2026,
//   1.2., 2026-02-09), Ordnungszahlen ("3. Tag"), Zahlen ohne Einheit.
// Vergleich: gleicher Zahlenwert (auf ZA_GENAU genau, Uhrzeit als Text) und gleiche normierte Einheit, keine Umrechnung.
//
// Bewusste Grenzen (konservativ: lieber gesperrt als eine falsche Zahl gezeigt):
//   - keine Umrechnung: 90 Minuten belegen nicht 1,5 h, 1.500.000 € nicht 1,5 Mio. €, 500 Betriebsstunden nicht 500 h.
//   - Zahlwoerter ("drei Tage", "fuenfmal") werden nicht erfasst und damit auch nicht geprueft.
//   - Aufzaehlung nur mit Kommas ohne Schlusswort ("1, 10, 100 µm"): nur 100 traegt die Einheit; 1 und 10 nicht geprueft.
//   - Zusammensetzungen mit Bindestrich ("21,5-Zoll-Bildschirm", "40-Stunden-Woche") werden nicht gelesen.
//   - "Grad" zaehlt immer als °C; ein Winkel nur in der Form "60°". dB(A) zaehlt als dB.
//   - Verhaeltnisse wie "1:20" lesen sich als Uhrzeit 01:20 (in Antwort und Stueck gleich, daher unschaedlich).
//   - Geprueft wird nur, ob Wert und Einheit im Stueck vorkommen, nicht in welchem Zusammenhang.

var ZA_GRUND = 'zahl_ohne_beleg';
var ZA_GENAU = 1e-9;

// Normierte Einheit -> Schreibweisen (Gross-/Kleinschreibung zaehlt). µm: U+00B5 und U+03BC.
var ZA_EINHEITEN = {
  '%': ['%', 'Prozent', 'v. H.', 'v.H.'],
  'Prozentpunkt': ['Prozentpunkte', 'Prozentpunkten', 'Prozentpunkt', '%-Punkte', '%-Punkt'],
  '€': ['€', 'Euro', 'EUR'],
  'Mio. €': ['Mio. €', 'Mio €', 'Mio. Euro', 'Mio Euro', 'Mio. EUR', 'Mio EUR', 'Millionen Euro', 'Millionen €'],
  'ct': ['ct', 'Cent'],
  '°C': ['°C', '° C', 'Grad Celsius', 'Grad'],
  '°': ['°'],
  'bar': ['bar'],
  'Pa': ['Pa', 'Pascal'],
  'kPa': ['kPa'],
  'MPa': ['MPa'],
  'l': ['l', 'L', 'Liter'],
  'ml': ['ml', 'Milliliter'],
  'mm': ['mm', 'Millimeter'],
  'cm': ['cm', 'Zentimeter'],
  'm': ['m', 'Meter'],
  'km': ['km', 'Kilometer'],
  'µm': ['µm', 'μm', 'Mikrometer'],
  'mm²': ['mm²'],
  'cm²': ['cm²'],
  'm²': ['m²', 'qm', 'Quadratmeter'],
  'm³': ['m³', 'Kubikmeter'],
  'kg': ['kg', 'Kilogramm'],
  'g': ['g', 'Gramm'],
  't': ['t', 'Tonnen', 'Tonne'],
  'kW': ['kW', 'Kilowatt'],
  'W': ['W', 'Watt'],
  'kVA': ['kVA'],
  'kWh': ['kWh', 'Kilowattstunden', 'Kilowattstunde'],
  'MWh': ['MWh', 'Megawattstunden', 'Megawattstunde'],
  'GWh': ['GWh', 'Gigawattstunden', 'Gigawattstunde'],
  'V': ['V', 'Volt'],
  'A': ['A', 'Ampere'],
  'Hz': ['Hz', 'Hertz'],
  'N': ['N', 'Newton'],
  'kN': ['kN'],
  'Nm': ['Nm'],
  'N/mm²': ['N/mm²'],
  'dB': ['dB(A)', 'dB'],
  'ppm': ['ppm'],
  'h': ['h', 'Std.', 'Std', 'Stunden', 'Stunde'],
  'Bh': ['Betriebsstunden', 'Betriebsstunde', 'Bh'],
  'Wochenstunde': ['Wochenstunden', 'Wochenstunde'],
  'Arbeitsstunde': ['Arbeitsstunden', 'Arbeitsstunde'],
  'Mehrarbeitsstunde': ['Mehrarbeitsstunden', 'Mehrarbeitsstunde'],
  'Überstunde': ['Überstunden', 'Überstunde'],
  'Spindelstunde': ['Spindelstunden', 'Spindelstunde'],
  'Strahlstunde': ['Strahlstunden', 'Strahlstunde'],
  'Maschinenstunde': ['Maschinenstunden', 'Maschinenstunde'],
  'Unterrichtsstunde': ['Unterrichtsstunden', 'Unterrichtsstunde'],
  'Beratungsstunde': ['Beratungsstunden', 'Beratungsstunde'],
  'min': ['min', 'Min.', 'Min', 'Minuten', 'Minute'],
  's': ['s', 'Sek.', 'Sek', 'Sekunden', 'Sekunde'],
  'Tag': ['Tage', 'Tagen', 'Tag'],
  'Arbeitstag': ['Arbeitstage', 'Arbeitstagen', 'Arbeitstag'],
  'Werktag': ['Werktage', 'Werktagen', 'Werktag'],
  'Kalendertag': ['Kalendertage', 'Kalendertagen', 'Kalendertag'],
  'Woche': ['Wochen', 'Woche'],
  'Monat': ['Monate', 'Monaten', 'Monat'],
  'Jahr': ['Jahre', 'Jahren', 'Jahr'],
  'U/min': ['U/min', '1/min', 'min⁻¹'],
  'm/min': ['m/min'],
  'mm/min': ['mm/min'],
  'l/min': ['l/min'],
  'km/h': ['km/h'],
  'm/s': ['m/s'],
  'mm/s': ['mm/s'],
  'm³/h': ['m³/h'],
  'Uhr': ['Uhr'],
  'Zoll': ['Zoll'],
  'Stück': ['Stück', 'Stk.', 'Stk'],
  'Seite': ['Seiten', 'Seite'],
  'Punkt': ['Punkte', 'Punkten', 'Punkt'],
  'Person': ['Personen', 'Person'],
  'Mitarbeitende': ['Mitarbeitende', 'Mitarbeitenden', 'Mitarbeiter'],
  'Teilnehmende': ['Teilnehmende', 'Teilnehmenden', 'Teilnehmer'],
  'Platz': ['Plätze', 'Plätzen', 'Platz'],
  'Station': ['Stationen', 'Station'],
  'Hub': ['Hübe', 'Hub'],
  'Schicht': ['Schichten', 'Schicht'],
  'Monatsrate': ['Monatsraten', 'Monatsrate'],
};

// [Schreibweise, Einheit], laengste Schreibweise zuerst
var ZA_SCHREIBWEISEN = Object.keys(ZA_EINHEITEN)
  .reduce((aus, e) => aus.concat(ZA_EINHEITEN[e].map((s) => [s, e])), [])
  .sort((a, b) => b[0].length - a[0].length);

// Gruppen: 1 Datum (wird uebersprungen), 2/3 Uhrzeit H:MM, 4 Vorzeichen, 5 Zahl
var ZA_TOKEN = /(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})?)|(\d{1,2}):(\d{2})(?![\d:])|([-−]?)(\d+(?:[.  ]\d{3}(?!\d))*(?:[.,]\d+)?)/g;
var ZA_LEER = /[ \t   ]/;
var ZA_BUCHSTABE = /[A-Za-zÄÖÜäöüß]/;
var ZA_WORTZEICHEN = /[\p{L}\p{N}]/u;
var ZA_KETTE = /^[ \t   ]*(?:(?:[-‐–—−x×]|bis|und|oder|sowie|bzw\.)[ \t   ]*(?:(?:plus|minus)[ \t   ]+)?|(?:plus|minus)[ \t   ]+)$/;
var ZA_KOMMA = /^[ \t   ]*,[ \t   ]*(?:(?:plus|minus)[ \t   ]+)?$/;

// Ziffern (ohne Vorzeichen) -> Zahl nach den festen Regeln oben
function zaZahl(ziffern) {
  const s = String(ziffern);
  if (/^0\.\d+$/.test(s)) return Number(s);
  return Number(s.replace(/[.  ](?=\d{3}(?!\d))/g, '').replace(',', '.'));
}

// Ziffern vor "Uhr" -> "HH:MM"; keine gueltige Uhrzeit -> null
function zaUhrzeit(ziffern) {
  const m = /^(\d{1,2})(?:[.:](\d{2}))?$/.exec(String(ziffern));
  if (!m || Number(m[1]) > 24 || (m[2] !== undefined && Number(m[2]) > 59)) return null;
  return (m[1].length === 1 ? '0' : '') + m[1] + ':' + (m[2] === undefined ? '00' : m[2]);
}

// Endet bei Position q ein ganzes Wort?
function zaWortende(t, q) {
  const c = t[q] || '';
  if (ZA_WORTZEICHEN.test(c)) return false;
  return !((c === '-' || c === '‐') && ZA_WORTZEICHEN.test(t[q + 1] || ''));
}

// Einheit ab Position p (ein Leerzeichen davor erlaubt) -> { einheit, ende } oder null
function zaEinheitAb(t, p) {
  const q = ZA_LEER.test(t[p] || '') ? p + 1 : p;
  for (const [s, e] of ZA_SCHREIBWEISEN) {
    if (t.startsWith(s, q) && zaWortende(t, q + s.length)) return { einheit: e, ende: q + s.length };
  }
  return null;
}

// Letztes Zeichen vor Position p, das kein Leerzeichen ist
function zaVorher(t, p) {
  let i = p - 1;
  while (i >= 0 && ZA_LEER.test(t[i])) i -= 1;
  return i >= 0 ? t[i] : '';
}

// Ist die Zahl ab Position p Teil eines Zitats oder einer Kennung?
function zaKennung(t, p) {
  const c = t[p - 1] || '';
  if (ZA_BUCHSTABE.test(c)) return !(c === 'x' && /[\d \t   ]/.test(t[p - 2] || ''));
  const vor = t.slice(Math.max(0, p - 16), p);
  return /§[ \t   ]*$/.test(vor) || /(?:^|[^A-Za-z0-9-])[A-Z]{2,}-[A-Z]{2,}[ \t   ]$/.test(vor);
}

// Text -> [{ roh, wert, einheit }] in Textreihenfolge: jede Zahl mit Einheit
function zaLies(text) {
  const t = typeof text === 'string' ? text : '';
  const re = new RegExp(ZA_TOKEN.source, 'g');
  const stellen = [];
  let belegt = 0;
  let m;
  while ((m = re.exec(t)) !== null) {
    if (m[1]) continue;
    let anfang = m.index;
    let minus = false;
    if (m[4]) {
      if (ZA_BUCHSTABE.test(t[anfang - 1] || '')) continue;
      if (/\d/.test(zaVorher(t, anfang))) anfang += 1;
      else minus = true;
    }
    if (zaKennung(t, anfang)) continue;

    let ziffern = m[5];
    let zeit = null;
    if (m[2] !== undefined) {
      zeit = zaUhrzeit(m[2] + ':' + m[3]);
      if (zeit) ziffern = m[0];
      else { ziffern = m[2]; re.lastIndex = m.index + m[2].length; }
    }
    const ende = anfang + (minus ? 1 : 0) + ziffern.length;
    const s = { vorn: anfang, anfang, ende, bis: ende, ziffern, minus, zeit, einheit: null, eigen: false };
    const u = zaEinheitAb(t, ende);
    if (zeit) {
      s.einheit = 'Uhr';
      if (u && u.einheit === 'Uhr') s.bis = u.ende;
    } else if (u) {
      s.einheit = u.einheit;
      s.bis = u.ende;
    } else {
      const ab = Math.max(belegt, anfang - 5);
      const p = /(?:€|(?<![A-Za-z])EUR)[ \t   ]?$/.exec(t.slice(ab, anfang));
      if (p) {
        s.einheit = '€';
        s.vorn = ab + p.index;
        const mio = /^[ \t   ]?(?:Mio\.?|Millionen)(?![\p{L}\p{N}])/u.exec(t.slice(ende));
        if (mio) { s.einheit = 'Mio. €'; s.bis = ende + mio[0].length; }
      }
    }
    if (s.einheit) {
      s.eigen = true;
      belegt = s.bis;
      if (re.lastIndex < s.bis) re.lastIndex = s.bis;
    }
    stellen.push(s);
  }

  // Bereiche und Masse: von hinten, damit Ketten wie 4.115 × 34 × 1,1 mm ganz erben
  for (let i = stellen.length - 2; i >= 0; i -= 1) {
    const a = stellen[i];
    const b = stellen[i + 1];
    if (a.einheit || !b.einheit) continue;
    const dazwischen = t.slice(a.bis, b.vorn);
    if (ZA_KETTE.test(dazwischen) || (ZA_KOMMA.test(dazwischen) && b.geerbt)) {
      a.einheit = b.einheit;
      a.geerbt = true;
    }
  }

  return stellen.filter((s) => s.einheit).map((s) => {
    const zahl = s.zeit ? null : (s.minus ? -1 : 1) * zaZahl(s.ziffern);
    let wert = zahl;
    if (s.einheit === 'Uhr') wert = s.zeit || (!s.minus && zaUhrzeit(s.ziffern)) || zahl;
    return { roh: s.eigen ? t.slice(s.vorn, s.bis) : t.slice(s.anfang, s.ende), wert, einheit: s.einheit };
  });
}

// Gleicher Wert und gleiche normierte Einheit?
function zaGleich(a, b) {
  if (!a || !b || a.einheit !== b.einheit) return false;
  if (typeof a.wert === 'number' && typeof b.wert === 'number') return Math.abs(a.wert - b.wert) <= ZA_GENAU;
  return a.wert === b.wert;
}

// Zitate [{ dokument, abschnitt }] (wie ziLies) und gelieferte Stuecke [{ dokument, abschnitte, titel, text }]
// -> die gelieferten Stuecke, die zitiert sind (Reihenfolge der Lieferung)
function zaBelegstuecke(zitate, geliefert) {
  const z = (Array.isArray(zitate) ? zitate : []).filter((x) => x && typeof x === 'object');
  return (Array.isArray(geliefert) ? geliefert : []).filter((s) => s && Array.isArray(s.abschnitte)
    && z.some((x) => x.dokument === s.dokument && s.abschnitte.includes(x.abschnitt)));
}

// -> { ok, zahlen, ohneBeleg }. ok: jede Zahl mit Einheit der Antwort steht in einem Stueck (Titel + "\n" + Text).
function zaPruefe(antwort, stuecke) {
  const zahlen = zaLies(antwort);
  const belege = [];
  for (const s of Array.isArray(stuecke) ? stuecke : []) {
    if (!s || typeof s !== 'object') continue;
    const text = (typeof s.titel === 'string' ? s.titel : '') + '\n' + (typeof s.text === 'string' ? s.text : '');
    for (const b of zaLies(text)) belege.push(b);
  }
  const ohneBeleg = zahlen.filter((z) => !belege.some((b) => zaGleich(z, b)));
  return { ok: ohneBeleg.length === 0, zahlen, ohneBeleg };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ZA_GRUND, ZA_GENAU, ZA_EINHEITEN, zaZahl, zaUhrzeit, zaLies, zaGleich, zaBelegstuecke, zaPruefe };
}
