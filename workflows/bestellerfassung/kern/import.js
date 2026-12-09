// Bestellerfassung, Importdatei (seit 09.12.2026): aus dem Auftragsdatensatz (auftrag.js) eine CSV-Datei nach einem Profil -
// Spaltennamen und Reihenfolge, Trennzeichen, Dezimalzeichen, Datumsformat, Zeichensatz, Zeilenende.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar (braucht TextEncoder, den Node mitbringt). Regeln:
//   Uebergabe   nur wenn auftrag.uebergabe.erlaubt (Kopf OK, mindestens eine Position). Sonst wirft imDatei - der Workflow
//               bietet dann nur die Excel-Liste mit Begruendung an. Jede Zeile traegt den Zustand "Entwurf".
//   PRUEFEN     Positionen mit PRUEFEN gehen mit, Status und Pruefgruende stehen in eigenen Spalten.
//   Formeln     Belege sind fremde Eingaben. Ein Textfeld, das (nach Apostrophen) mit = + - @ Tabulator oder Wagenruecklauf
//               beginnt, bekommt ein fuehrendes Apostroph - Tabellenprogramme werten es dann nicht als Formel. Zurueck: ein
//               Apostroph vor dieser Folge wird entfernt (imTextZurueck), so bleibt jeder Wert exakt erhalten.
//   Quoting     Textfelder immer in Anfuehrungszeichen, Anfuehrungszeichen verdoppelt (RFC 4180). Zahlen ohne
//               Tausendertrenner, mit dem Dezimalzeichen des Profils.
//   Datum       Profil "TT.MM.JJJJ": wie im Beleg. Profil "JJJJ-MM-TT": TT.MM.JJJJ wird umgestellt, alles andere (etwa
//               "KW 46") bleibt Text.
// Profile: "generisch" (Semikolon, Dezimalkomma, TT.MM.JJJJ, UTF-8 mit BOM, Kopf in jeder Zeile) und "odoo" (Komma,
// Dezimalpunkt, JJJJ-MM-TT, UTF-8, Kopf nur in der ersten Zeile eines Auftrags). Das Profil "odoo" ist seit 09.12.2026 gegen
// die Importfunktion von Odoo Community 20.0 geprueft (lokal, base_import, Spaltenzuordnung durch Odoo): Spaltennamen sind
// die Feldbeschriftungen von Odoo 20; ohne Wunschtermin ("Promised Delivery" nimmt nur ein Datum und ist eine Zusage des
// Verkaeufers) und ohne Einheit (Odoo nimmt die Einheit des Artikels; "Stk" heisst dort "Units"). Die Fassung davor hatte
// "Delivery Date" und "Order Lines/Unit of Measure" - beide ordnete Odoo 20 nicht zu und liess sie ohne Meldung weg.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var IM_FELDER = {
  bestellnummer: { typ: 'text', kopf: true, wert: (a) => a.kopf.bestellnummer },
  besteller: { typ: 'text', kopf: true, wert: (a) => a.kopf.besteller },
  kundennummer: { typ: 'text', kopf: true, wert: (a) => a.kopf.kundennummer },
  bestelldatum: { typ: 'datum', kopf: true, wert: (a) => a.kopf.bestelldatum },
  wunschtermin: { typ: 'datum', kopf: true, wert: (a) => a.kopf.wunschtermin },
  lieferadresse: { typ: 'text', kopf: true, wert: (a) => a.kopf.lieferadresse },
  zustand: { typ: 'text', kopf: true, wert: () => 'Entwurf' },
  // seit 09.12.2026 (Auftragsdatensatz Version 2): weitere Kopffelder, Herkunft der Kundennummer, Hinweise zu leeren Feldern
  anschrift: { typ: 'text', kopf: true, wert: (a) => a.kopf.anschrift || '' },
  ust_idnr: { typ: 'text', kopf: true, wert: (a) => a.kopf.ust_idnr || '' },
  email: { typ: 'text', kopf: true, wert: (a) => a.kopf.email || '' },
  kundennummer_herkunft: { typ: 'text', kopf: true, wert: (a) => (a.kopf.herkunft && a.kopf.kundennummer ? a.kopf.herkunft.kundennummer : '') },
  kopf_hinweise: { typ: 'text', kopf: true, wert: (a) => (a.kopf.hinweise ? Object.entries(a.kopf.hinweise)
    .filter(([f, h]) => h && !a.kopf[f]).map(([f, h]) => f + ': ' + h).join('; ') : '') },
  pos: { typ: 'zahl', wert: (a, p) => p.nr },
  artikelnummer: { typ: 'text', wert: (a, p) => p.artikelnummer },
  bezeichnung: { typ: 'text', wert: (a, p) => p.bezeichnung },
  bezeichnung_mit_pruefen: { typ: 'text', wert: (a, p) => (p.status === 'PRÜFEN'
    ? 'PRÜFEN: ' + (p.pruefgruende.join('; ') || 'ohne Grund') + ' | ' + p.bezeichnung : p.bezeichnung) },
  menge: { typ: 'zahl', wert: (a, p) => p.menge },
  einheit: { typ: 'text', wert: (a, p) => p.einheit },
  preis: { typ: 'zahl', wert: (a, p) => p.preis },
  preiseinheit: { typ: 'zahl', wert: (a, p) => p.preiseinheit },
  status: { typ: 'text', wert: (a, p) => p.status },
  pruefgruende: { typ: 'text', wert: (a, p) => p.pruefgruende.join('; ') },
};

var IM_PROFILE = {
  generisch: {
    name: 'generisch', dateiname: 'Bestellung Import.csv', trenner: ';', dezimal: ',', datum: 'TT.MM.JJJJ',
    zeichensatz: 'utf-8-bom', zeilenende: '\r\n', kopfJedeZeile: true,
    spalten: [['bestellnummer', 'Bestellnummer'], ['besteller', 'Besteller'], ['kundennummer', 'Kundennummer'],
      ['kundennummer_herkunft', 'Kundennummer Herkunft'], ['bestelldatum', 'Bestelldatum'], ['wunschtermin', 'Wunschtermin'],
      ['lieferadresse', 'Lieferadresse'], ['anschrift', 'Anschrift Besteller'], ['ust_idnr', 'USt-IdNr. Besteller'],
      ['email', 'E-Mail Besteller'], ['kopf_hinweise', 'Hinweise Kopf'], ['zustand', 'Zustand'], ['pos', 'Position'], ['artikelnummer', 'Artikelnummer'], ['bezeichnung', 'Bezeichnung'],
      ['menge', 'Menge'], ['einheit', 'Einheit'], ['preis', 'Preis'], ['preiseinheit', 'Preiseinheit'],
      ['status', 'Status'], ['pruefgruende', 'Prüfgründe']],
  },
  odoo: {
    name: 'odoo', dateiname: 'Angebot Import Odoo.csv', trenner: ',', dezimal: '.', datum: 'JJJJ-MM-TT',
    zeichensatz: 'utf-8', zeilenende: '\n', kopfJedeZeile: false,
    spalten: [['besteller', 'Customer'], ['bestellnummer', 'Customer Reference'], ['bestelldatum', 'Order Date'],
      ['artikelnummer', 'Order Lines/Product'], ['bezeichnung_mit_pruefen', 'Order Lines/Description'],
      ['menge', 'Order Lines/Quantity'], ['preis', 'Order Lines/Unit Price']],
  },
};

var IM_FORMEL = /^'*[=+\-@\t\r]/;

function imTextHin(s) {
  const t = String(s ?? '');
  return IM_FORMEL.test(t) ? "'" + t : t;
}

function imTextZurueck(s) {
  const t = String(s ?? '');
  return /^'+[=+\-@\t\r]/.test(t) ? t.slice(1) : t;
}

function imZahl(v, dezimal) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('Zahl erwartet, bekommen ' + typeof v);
  let s = String(v);
  if (/e/i.test(s)) s = v.toFixed(12).replace(/\.?0+$/, '');
  return s.replace('.', dezimal);
}

function imDatum(v, format) {
  const t = String(v ?? '');
  const m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (format !== 'JJJJ-MM-TT' || !m) return t;
  const [tag, monat, jahr] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  if (d.getUTCFullYear() !== jahr || d.getUTCMonth() !== monat - 1 || d.getUTCDate() !== tag) return t;
  return m[3] + '-' + String(monat).padStart(2, '0') + '-' + String(tag).padStart(2, '0');
}

function imFeld(roh) {
  return '"' + String(roh).replace(/"/g, '""') + '"';
}

// Windows-1252: 0x80-0x9F weichen von Latin-1 ab; nicht darstellbare Zeichen -> Fehler statt Ersatzzeichen
var IM_CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94,
  0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e,
  0x0178: 0x9f };

function imKodieren(text, zeichensatz) {
  if (zeichensatz === 'utf-8' || zeichensatz === 'utf-8-bom') {
    const b = new TextEncoder().encode(text);
    if (zeichensatz === 'utf-8') return b;
    const r = new Uint8Array(b.length + 3);
    r.set([0xef, 0xbb, 0xbf]);
    r.set(b, 3);
    return r;
  }
  if (zeichensatz === 'windows-1252') {
    const r = [];
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if (IM_CP1252[c] !== undefined) r.push(IM_CP1252[c]);
      else if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) r.push(c);
      else throw new Error('Zeichen U+' + c.toString(16).toUpperCase().padStart(4, '0') + ' in Windows-1252 nicht darstellbar');
    }
    return Uint8Array.from(r);
  }
  throw new Error('Zeichensatz ' + zeichensatz + ' unbekannt');
}

// Auftrag und Profil -> Zeilen als Text-Arrays (ohne Kopfzeile), fuer Tests und den Vergleich
function imWerte(a, profil) {
  return a.positionen.map((p, i) => profil.spalten.map(([feld]) => {
    const f = IM_FELDER[feld];
    if (!f) throw new Error('Feld ' + feld + ' unbekannt');
    if (f.kopf && !profil.kopfJedeZeile && i > 0) return '';
    const v = f.wert(a, p);
    if (f.typ === 'zahl') return imZahl(v, profil.dezimal);
    if (f.typ === 'datum') return imFeld(imTextHin(imDatum(v, profil.datum)));
    return imFeld(imTextHin(v));
  }));
}

// Auftrag und Profil (Name oder Objekt) -> { dateiname, mime, text, bytes }. Wirft, wenn nicht uebergeben werden darf.
function imDatei(a, profilName) {
  const profil = typeof profilName === 'string' ? IM_PROFILE[profilName] : profilName;
  if (!profil) throw new Error('Profil ' + String(profilName) + ' unbekannt');
  if (profil.trenner === profil.dezimal) throw new Error('Profil ' + profil.name + ' mit gleichem Trenn- und Dezimalzeichen');
  if (!a || !a.uebergabe || a.uebergabe.erlaubt !== true) {
    throw new Error('Keine Importdatei - ' + ((a && a.uebergabe && a.uebergabe.gruende.join(' | ')) || 'Uebergabe nicht erlaubt'));
  }
  const zeilen = [profil.spalten.map(([, name]) => imFeld(name)).join(profil.trenner)]
    .concat(imWerte(a, profil).map((z) => z.join(profil.trenner)));
  const text = zeilen.join(profil.zeilenende) + profil.zeilenende;
  return { dateiname: profil.dateiname, mime: 'text/csv', text, bytes: imKodieren(text, profil.zeichensatz) };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { IM_FELDER, IM_PROFILE, IM_FORMEL, imTextHin, imTextZurueck, imZahl, imDatum, imFeld, imKodieren, imWerte, imDatei };
}
