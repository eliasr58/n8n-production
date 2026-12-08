// Bestellerfassung, Kernlogik: Artikelliste lesen, wie sie im Betrieb vorliegt (seit 08.12.2026; ersetzt im Workflow den
// Node "Artikelliste lesen" und artikelliste.js als Leser - artikelliste.js bleibt fuer den Belegabgleich unveraendert).
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar; im Workflow hinter inflate.js (ZIP/Deflate) und pruefung.js
// (pfZahl, pfFormat, pfLesarten, pfEinheit, pfPreiseinheit fuer Preise und Einheiten).
//   Formate   XLSX (ZIP mit XML), XLS (Excel 97-2003, BIFF8 im OLE-Container), CSV mit ";", "," oder Tabulator, in UTF-8
//             (auch mit BOM), UTF-16 mit BOM oder Windows-1252; Felder in Anfuehrungszeichen auch ueber mehrere Zeilen.
//   Kopfzeile die erste Zeile (in den ersten 50) mit einer Spalte fuer die Artikelnummer; leere Zeilen und Titelzeilen
//             davor fallen weg. Bei mehreren Blaettern gilt das erste mit einer solchen Kopfzeile; das Ergebnis nennt es.
//   Spalten   ueber Namen, ohne Gross-/Kleinschreibung, Punkte, Bindestriche und Leerzeichen; "netto", "EUR", "Euro" am Ende
//             zaehlen nicht ("Preis netto" ist Preis). Pflicht ist nur die Artikelnummer. Passen zwei Spalten zum selben Feld,
//             gilt es als nicht eindeutig: bei der Artikelnummer Meldung statt Liste, sonst ohne dieses Feld (das Ergebnis
//             sagt es). Fuer die Artikelnummer schlagen Artikelnummer, Artikel-Nr., Art.-Nr. die schwaecheren Nummer, Item, SKU.
//   Werte     Artikelnummern als Text: fuehrende Nullen bleiben (auch aus Zahlenformaten wie "00000"), "4711.0" wird "4711".
//             Preise mit Dezimalkomma oder -punkt (Format je Spalte bestimmt), Preiseinheit als Zahl ("100", "je 100").
//   Doppelt   dieselbe Artikelnummer mehrmals mit unterschiedlichen Angaben: gemeldet (doppelt), die Positionen dazu PRUEFEN
//             (pruefung.js); mehrmals mit gleichen Angaben: ohne Folgen.
// Ergebnis: { artikel: [{ artikelnummer, bezeichnung, einheit, preis (je Einheit) | null, zeile }], format, blatt, blaetter,
//   kopfzeile, spalten: { feld: Spaltenname }, fehlend: [feld], mehrdeutig: { feld: [Spaltennamen] }, doppelt:
//   [{ artikelnummer, zeilen }], meldung: null | Text (Liste nicht verwendbar), info: Text fuer die Kopfzeile der Datei }.
// Die Liste geht nie an das Modell; sie wird nur im Code mit den Positionen verglichen.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var LI_FELDER = {
  artikelnummer: { stark: ['artikelnummer', 'artikelnr', 'artnr'], schwach: ['nummer', 'item', 'sku'], name: 'Artikelnummer' },
  bezeichnung: { stark: ['bezeichnung', 'artikelbezeichnung', 'beschreibung', 'text'], schwach: [], name: 'Bezeichnung' },
  einheit: { stark: ['einheit', 'mengeneinheit', 'me'], schwach: [], name: 'Einheit' },
  preis: { stark: ['preis', 'einzelpreis', 'listenpreis', 'vk'], schwach: [], name: 'Preis' },
  preiseinheit: { stark: ['preiseinheit', 'pe', 'je'], schwach: [], name: 'Preiseinheit' },
};
var LI_KOPF_SUCHE = 50; // so viele Zeilen je Blatt werden nach der Kopfzeile abgesucht
var LI_CP1252 = [0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d,
  0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d,
  0x17e, 0x178];

function liText(v) {
  return String(v ?? '').trim();
}

// Spaltenname -> Vergleichsform
function liKopf(s) {
  let t = liText(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, '');
  for (const ende of ['netto', 'euro', 'eur']) if (t.length > ende.length && t.endsWith(ende)) t = t.slice(0, -ende.length);
  return t;
}

// --- Text aus Bytes -----------------------------------------------------------------------------------------------------
function liGueltigUtf8(b) {
  for (let i = 0; i < b.length;) {
    const c = b[i];
    if (c < 0x80) { i++; continue; }
    const n = c >= 0xc2 && c <= 0xdf ? 1 : c >= 0xe0 && c <= 0xef ? 2 : c >= 0xf0 && c <= 0xf4 ? 3 : -1;
    if (n < 0) return false;
    for (let k = 1; k <= n; k++) if (i + k >= b.length || (b[i + k] & 0xc0) !== 0x80) return false;
    i += n + 1;
  }
  return true;
}

// Bytes einer CSV -> { text, kodierung }
function liDekodieren(b) {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { text: b.subarray(3).toString('utf8'), kodierung: 'UTF-8' };
  if (b[0] === 0xff && b[1] === 0xfe) return { text: b.subarray(2).toString('utf16le'), kodierung: 'UTF-16' };
  if (b[0] === 0xfe && b[1] === 0xff) {
    const t = Buffer.from(b.subarray(2));
    t.swap16 && t.length % 2 === 0 && t.swap16();
    return { text: t.toString('utf16le'), kodierung: 'UTF-16' };
  }
  if (liGueltigUtf8(b)) return { text: b.toString('utf8'), kodierung: 'UTF-8' };
  let t = '';
  for (let i = 0; i < b.length; i++) t += String.fromCharCode(b[i] >= 0x80 && b[i] <= 0x9f ? LI_CP1252[b[i] - 0x80] : b[i]);
  return { text: t, kodierung: 'Windows-1252' };
}

// --- CSV ----------------------------------------------------------------------------------------------------------------
// Trenner aus den ersten 30 nicht leeren Zeilen: der, der in den meisten Zeilen gleich oft vorkommt (mindestens einmal)
function liTrenner(text) {
  const zeilen = text.split(/\r\n|\n|\r/).filter((z) => z.trim()).slice(0, 30);
  let best = ';';
  let bestWert = -1;
  for (const t of [';', ',', '\t']) {
    const zahl = zeilen.map((z) => z.split(t).length - 1).filter((n) => n > 0);
    const haeufig = new Map();
    for (const n of zahl) haeufig.set(n, (haeufig.get(n) || 0) + 1);
    const wert = haeufig.size ? Math.max(...haeufig.values()) * 1000 + Math.max(...haeufig.keys()) : -1;
    if (wert > bestWert) { best = t; bestWert = wert; }
  }
  return best;
}

// CSV-Text -> Zeilen (Arrays von Texten); Anfuehrungszeichen wie RFC 4180, auch ueber Zeilenenden
function liCsv(text, trenner) {
  const zeilen = [];
  let zeile = [];
  let feld = '';
  let inAnf = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inAnf) {
      if (c === '"') {
        if (text[i + 1] === '"') { feld += '"'; i++; } else inAnf = false;
      } else feld += c;
    } else if (c === '"' && feld === '') inAnf = true;
    else if (c === trenner) { zeile.push(feld); feld = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      zeile.push(feld); zeilen.push(zeile); zeile = []; feld = '';
    } else feld += c;
  }
  if (feld !== '' || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
  return zeilen;
}

// --- XML (nur das, was XLSX braucht) --------------------------------------------------------------------------------------
function liXmlText(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => (
    e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'"
      : String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))))
    .replace(/_x([0-9a-fA-F]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

function liAttr(tag, name) {
  const m = tag.match(new RegExp('\\s' + name + '\\s*=\\s*"([^"]*)"')) || tag.match(new RegExp('\\s' + name + "\\s*=\\s*'([^']*)'"));
  return m ? liXmlText(m[1]) : null;
}

// --- ZIP ----------------------------------------------------------------------------------------------------------------
// ZIP-Datei -> Map Name -> Buffer (entpackt); nur Methode 0 und 8, kein ZIP64, nicht verschluesselt
function liZip(b) {
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  }
  if (e < 0) throw new Error('XLSX beschaedigt - ZIP-Verzeichnis fehlt');
  const anzahl = b.readUInt16LE(e + 10);
  let p = b.readUInt32LE(e + 16);
  const dateien = new Map();
  for (let k = 0; k < anzahl; k++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('XLSX beschaedigt - ZIP-Eintrag');
    const flags = b.readUInt16LE(p + 8);
    const methode = b.readUInt16LE(p + 10);
    const gross = b.readUInt32LE(p + 20);
    const nl = b.readUInt16LE(p + 28);
    const xl = b.readUInt16LE(p + 30);
    const kl = b.readUInt16LE(p + 32);
    const lokal = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nl).toString(flags & 0x800 ? 'utf8' : 'latin1');
    p += 46 + nl + xl + kl;
    if (flags & 1) throw new Error('XLSX ist verschlüsselt');
    if (gross === 0xffffffff || lokal === 0xffffffff) throw new Error('XLSX zu gross (ZIP64)');
    const ab = lokal + 30 + b.readUInt16LE(lokal + 26) + b.readUInt16LE(lokal + 28);
    const roh = b.subarray(ab, ab + gross);
    if (methode === 0) dateien.set(name, roh);
    else if (methode === 8) dateien.set(name, { start: ab, b });
    else throw new Error('XLSX mit Kompression ' + methode + ' wird nicht unterstützt');
  }
  return {
    namen: [...dateien.keys()],
    lesen(name) {
      const x = dateien.get(name);
      if (!x) return null;
      return Buffer.isBuffer(x) ? x : ifInflate(x.b, x.start).daten;
    },
  };
}

// Spaltenbuchstaben -> Index (A -> 0)
function liSpalte(ref) {
  let n = 0;
  for (const c of String(ref).toUpperCase()) {
    if (c < 'A' || c > 'Z') break;
    n = n * 26 + (c.charCodeAt(0) - 64);
  }
  return n - 1;
}

// Zahlenformat mit nur Nullen ("00000") -> Laenge, sonst 0
function liNullformat(code) {
  const c = String(code || '').replace(/["\\]/g, '');
  return /^0+$/.test(c) ? c.length : 0;
}

// Zahl aus einer Zelle -> Text fuer die Artikelnummer bzw. Zahl fuer Preise; null = keine Zahl
function liZahlZelle(v, nullen) {
  if (!Number.isFinite(v)) return '';
  if (nullen && Number.isInteger(v) && v >= 0) return String(v).padStart(nullen, '0');
  return v;
}

// XLSX -> [{ name, zeilen }] in der Reihenfolge der Blaetter
function liXlsx(b) {
  const zip = liZip(b);
  const lies = (n) => { const x = zip.lesen(n); return x ? x.toString('utf8') : null; };
  const wb = lies('xl/workbook.xml');
  if (!wb) throw new Error('XLSX ohne Arbeitsmappe');
  const rels = new Map();
  for (const m of (lies('xl/_rels/workbook.xml.rels') || '').matchAll(/<Relationship\b[^>]*>/g)) {
    const ziel = liAttr(m[0], 'Target') || '';
    rels.set(liAttr(m[0], 'Id'), ziel.startsWith('/') ? ziel.slice(1) : 'xl/' + ziel.replace(/^\.\//, ''));
  }
  const strings = [];
  const sst = lies('xl/sharedStrings.xml');
  if (sst) {
    for (const si of sst.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) {
      const inhalt = (si[1] || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
      strings.push([...inhalt.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((t) => liXmlText(t[1] || '')).join(''));
    }
  }
  const formate = new Map();
  const stile = [];
  const st = lies('xl/styles.xml');
  if (st) {
    for (const m of st.matchAll(/<numFmt\b[^>]*>/g)) formate.set(Number(liAttr(m[0], 'numFmtId')), liAttr(m[0], 'formatCode'));
    const xfs = (st.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || '';
    for (const m of xfs.matchAll(/<xf\b[^>]*>/g)) stile.push(liNullformat(formate.get(Number(liAttr(m[0], 'numFmtId')))));
  }
  const blaetter = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = liAttr(m[0], 'name');
    const pfad = rels.get(liAttr(m[0], 'r:id'));
    const xml = pfad ? lies(pfad) : null;
    const zeilen = [];
    if (xml) {
      let folge = 0;
      for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
        const nr = Number(liAttr('<row' + r[1], 'r')) || folge + 1;
        folge = nr;
        const zeile = [];
        let spalte = 0;
        for (const c of (r[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const kopf = '<c' + c[1];
          const ref = liAttr(kopf, 'r');
          const s = ref ? liSpalte(ref) : spalte;
          spalte = s + 1;
          const typ = liAttr(kopf, 't') || 'n';
          const inhalt = c[2] || '';
          const v = (inhalt.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
          let wert = '';
          if (typ === 's') wert = v !== undefined ? strings[Number(v)] ?? '' : '';
          else if (typ === 'inlineStr') wert = [...inhalt.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => liXmlText(t[1])).join('');
          else if (typ === 'str' || typ === 'e') wert = v !== undefined ? liXmlText(v) : '';
          else if (typ === 'b') wert = v === '1' ? 'WAHR' : 'FALSCH';
          else if (v !== undefined && v !== '') wert = liZahlZelle(Number(v), stile[Number(liAttr(kopf, 's') || 0)] || 0);
          zeile[s] = wert;
        }
        zeilen[nr - 1] = Array.from(zeile, (x) => (x === undefined ? '' : x));
      }
    }
    blaetter.push({ name, zeilen: Array.from(zeilen, (x) => x || []) });
  }
  return blaetter;
}

// --- XLS (BIFF8 im OLE-Container) -----------------------------------------------------------------------------------------
function liOle(b) {
  if (b.readUInt32LE(0) !== 0xe011cfd0 || b.readUInt32LE(4) !== 0xe11ab1a1) throw new Error('XLS beschaedigt - kein OLE-Kopf');
  const sek = 1 << b.readUInt16LE(30);
  const mini = 1 << b.readUInt16LE(32);
  const grenze = b.readUInt32LE(56);
  const sektor = (n) => b.subarray((n + 1) * sek, (n + 2) * sek);
  const difat = [];
  for (let i = 0; i < 109; i++) { const v = b.readUInt32LE(76 + i * 4); if (v < 0xfffffffa) difat.push(v); }
  let weiter = b.readUInt32LE(68);
  for (let k = 0; weiter < 0xfffffffa && k < 10000; k++) {
    const s = sektor(weiter);
    for (let i = 0; i < sek / 4 - 1; i++) { const v = s.readUInt32LE(i * 4); if (v < 0xfffffffa) difat.push(v); }
    weiter = s.readUInt32LE(sek - 4);
  }
  const fat = [];
  for (const d of difat) { const s = sektor(d); for (let i = 0; i < sek / 4; i++) fat.push(s.readUInt32LE(i * 4)); }
  const kette = (start, tabelle) => {
    const aus = [];
    for (let n = start; n < 0xfffffffa && aus.length <= tabelle.length; n = tabelle[n]) aus.push(n);
    return aus;
  };
  const strom = (start) => Buffer.concat(kette(start, fat).map(sektor));
  const verz = strom(b.readUInt32LE(48));
  const eintraege = [];
  for (let o = 0; o + 128 <= verz.length; o += 128) {
    const nl = verz.readUInt16LE(o + 64);
    eintraege.push({ name: verz.subarray(o, o + Math.max(0, nl - 2)).toString('utf16le'), typ: verz[o + 66],
      start: verz.readUInt32LE(o + 116), groesse: verz.readUInt32LE(o + 120) });
  }
  const wurzel = eintraege.find((x) => x.typ === 5);
  const minifat = [];
  const mf = strom(b.readUInt32LE(60) < 0xfffffffa ? b.readUInt32LE(60) : 0xfffffffe);
  for (let i = 0; i + 4 <= mf.length; i += 4) minifat.push(mf.readUInt32LE(i));
  const ministrom = wurzel ? strom(wurzel.start) : Buffer.alloc(0);
  return (name) => {
    const x = eintraege.find((e) => e.typ === 2 && e.name === name);
    if (!x) return null;
    if (x.groesse < grenze) return Buffer.concat(kette(x.start, minifat).map((n) => ministrom.subarray(n * mini, (n + 1) * mini))).subarray(0, x.groesse);
    return strom(x.start).subarray(0, x.groesse);
  };
}

// BIFF8-Satz-Leser ueber Daten, die auf mehrere Saetze (CONTINUE) verteilt sein koennen
function liBiffText(teile, pos) {
  // teile: [{ d: Buffer }], pos: { t, o } -> Unicode-Text mit 16-Bit-Laenge (XLUnicodeRichExtendedString)
  const byte = () => { if (pos.o >= teile[pos.t].d.length) { pos.t++; pos.o = 0; } return teile[pos.t].d[pos.o++]; };
  const u16 = () => byte() | (byte() << 8);
  const u32 = () => (u16() | (u16() << 16)) >>> 0;
  const n = u16();
  let flags = byte();
  const rich = flags & 8 ? u16() : 0;
  const ext = flags & 4 ? u32() : 0;
  let t = '';
  for (let i = 0; i < n; i++) {
    if (pos.o >= teile[pos.t].d.length) { pos.t++; pos.o = 0; flags = (flags & ~1) | (teile[pos.t].d[pos.o++] & 1); }
    t += String.fromCharCode(flags & 1 ? byte() | (byte() << 8) : byte());
  }
  for (let i = 0; i < rich * 4 + ext; i++) byte();
  return t;
}

function liXlsText(d, o, kurz) {
  const n = kurz ? d[o] : d.readUInt16LE(o);
  const f = d[o + (kurz ? 1 : 2)];
  const ab = o + (kurz ? 2 : 3);
  return f & 1 ? d.subarray(ab, ab + 2 * n).toString('utf16le') : d.subarray(ab, ab + n).toString('latin1');
}

function liRk(rk) {
  let v;
  if (rk & 2) v = rk >> 2;
  else {
    const buf = Buffer.alloc(8);
    buf.writeUInt32LE((rk & 0xfffffffc) >>> 0, 4);
    v = buf.readDoubleLE(0);
  }
  return rk & 1 ? v / 100 : v;
}

var LI_XLS_EINGEBAUT = { 1: '0', 49: '@' };

// XLS -> [{ name, zeilen }]
function liXls(b) {
  const lies = liOle(b);
  const wbk = lies('Workbook');
  if (!wbk) throw new Error(lies('Book') ? 'XLS im alten Format (Excel 5/95) wird nicht unterstützt' : 'XLS ohne Arbeitsmappe');
  const saetze = [];
  for (let o = 0; o + 4 <= wbk.length;) {
    const typ = wbk.readUInt16LE(o);
    const len = wbk.readUInt16LE(o + 2);
    saetze.push({ typ, o, d: wbk.subarray(o + 4, o + 4 + len) });
    o += 4 + len;
  }
  const blaetter = [];
  const formate = new Map(Object.entries(LI_XLS_EINGEBAUT).map(([k, v]) => [Number(k), v]));
  const xf = [];
  let sst = [];
  let i = 0;
  for (; i < saetze.length; i++) {
    const s = saetze[i];
    if (s.typ === 0x0085) blaetter.push({ name: liXlsText(s.d, 6, true), ab: s.d.readUInt32LE(0), art: s.d[5] });
    else if (s.typ === 0x041e) formate.set(s.d.readUInt16LE(0), liXlsText(s.d, 2, false));
    else if (s.typ === 0x00e0) xf.push(s.d.readUInt16LE(2));
    else if (s.typ === 0x00fc) {
      const teile = [s];
      while (saetze[i + 1] && saetze[i + 1].typ === 0x003c) teile.push(saetze[++i]);
      const pos = { t: 0, o: 8 };
      const anzahl = s.d.readUInt32LE(4);
      sst = [];
      for (let k = 0; k < anzahl; k++) sst.push(liBiffText(teile, pos));
    } else if (s.typ === 0x000a) break;
  }
  const nullen = (ixfe) => liNullformat(formate.get(xf[ixfe]));
  const nachOffset = new Map(saetze.map((s, k) => [s.o, k]));
  return blaetter.filter((bl) => bl.art === 0).map((bl) => {
    const zeilen = [];
    const setze = (r, c, v) => { (zeilen[r] = zeilen[r] || [])[c] = v; };
    let k = nachOffset.get(bl.ab);
    let formelZelle = null;
    for (k = k === undefined ? saetze.length : k + 1; k < saetze.length; k++) {
      const { typ, d } = saetze[k];
      if (typ === 0x000a) break;
      if (typ === 0x00fd) setze(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? '');
      else if (typ === 0x0204) setze(d.readUInt16LE(0), d.readUInt16LE(2), liXlsText(d, 6, false));
      else if (typ === 0x0203) setze(d.readUInt16LE(0), d.readUInt16LE(2), liZahlZelle(d.readDoubleLE(6), nullen(d.readUInt16LE(4))));
      else if (typ === 0x027e) setze(d.readUInt16LE(0), d.readUInt16LE(2), liZahlZelle(liRk(d.readInt32LE(6)), nullen(d.readUInt16LE(4))));
      else if (typ === 0x00bd) {
        const r = d.readUInt16LE(0);
        const c0 = d.readUInt16LE(2);
        for (let j = 0; 4 + j * 6 + 6 <= d.length - 2; j++) {
          setze(r, c0 + j, liZahlZelle(liRk(d.readInt32LE(4 + j * 6 + 2)), nullen(d.readUInt16LE(4 + j * 6))));
        }
      } else if (typ === 0x0006) {
        const r = d.readUInt16LE(0);
        const c = d.readUInt16LE(2);
        if (d.readUInt16LE(12) === 0xffff) {
          const art = d[6];
          if (art === 0) formelZelle = [r, c];
          else if (art === 1) setze(r, c, d[8] ? 'WAHR' : 'FALSCH');
        } else setze(r, c, liZahlZelle(d.readDoubleLE(6), nullen(d.readUInt16LE(4))));
      } else if (typ === 0x0207 && formelZelle) { setze(formelZelle[0], formelZelle[1], liXlsText(d, 0, false)); formelZelle = null; }
      else if (typ === 0x0205) setze(d.readUInt16LE(0), d.readUInt16LE(2), d[7] ? '' : d[6] ? 'WAHR' : 'FALSCH');
    }
    return { name: bl.name, zeilen: Array.from(zeilen, (z) => Array.from(z || [], (x) => (x === undefined ? '' : x))) };
  });
}

// --- Kopfzeile und Spalten ------------------------------------------------------------------------------------------------
// Kopfzellen -> { spalten: { feld: index }, namen: { feld: Name }, mehrdeutig: { feld: [Namen] } }
function liZuordnung(kopf) {
  const norm = kopf.map(liKopf);
  const spalten = {};
  const namen = {};
  const mehrdeutig = {};
  for (const [feld, f] of Object.entries(LI_FELDER)) {
    for (const gruppe of [f.stark, f.schwach]) {
      const treffer = norm.map((n, i) => (n && gruppe.includes(n) ? i : -1)).filter((i) => i >= 0);
      if (treffer.length > 1) { mehrdeutig[feld] = treffer.map((i) => liText(kopf[i])); break; }
      if (treffer.length === 1) { spalten[feld] = treffer[0]; namen[feld] = liText(kopf[treffer[0]]); break; }
    }
  }
  return { spalten, namen, mehrdeutig };
}

function liHatNummer(zeile) {
  const f = LI_FELDER.artikelnummer;
  return zeile.some((c) => { const n = liKopf(c); return n && (f.stark.includes(n) || f.schwach.includes(n)); });
}

// Artikelnummer als Text: Zahl ohne ".0", fuehrende Nullen bleiben
function liNummer(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v.toFixed(0) : String(v);
  const t = liText(v);
  const m = t.match(/^(\d+)\.0+$/);
  return m ? m[1] : t;
}

function liSchluessel(s) {
  return liText(s).toUpperCase().replace(/\s+/g, '');
}

function liZahl(v, format) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const l = pfLesarten(pfZahl(v), format);
  return l.length === 1 ? l[0] : null;
}

function liZahlFormat(v) {
  return v === '' ? '' : String(Math.round(v * 10000) / 10000).replace('.', ',');
}

// Blaetter -> Ergebnis (siehe oben); format und kodierung nur fuer die Anzeige
function liAuswerten(blaetter, format, kodierung) {
  const aus = { artikel: [], format, kodierung: kodierung || null, blatt: null, blaetter: blaetter.length, kopfzeile: null,
    spalten: {}, fehlend: [], mehrdeutig: {}, doppelt: [], meldung: null, info: '' };
  let wahl = null;
  for (const bl of blaetter) {
    const r = bl.zeilen.slice(0, LI_KOPF_SUCHE).findIndex((z) => liHatNummer(z));
    if (r >= 0) { wahl = { bl, r }; break; }
  }
  const ortText = (bl, r) => (format === 'csv' ? '' : 'Blatt ' + bl.name + ', ') + 'Zeile ' + (r + 1);
  if (!wahl) {
    // Gezeigt wird die Zeile mit den meisten bekannten Spaltennamen, sonst die erste nicht leere Zeile
    let best = null;
    for (const bl of blaetter) {
      bl.zeilen.slice(0, LI_KOPF_SUCHE).forEach((z, r) => {
        const namen = z.map(liText).filter(Boolean);
        if (!namen.length) return;
        const bekannt = z.filter((c) => Object.values(LI_FELDER).some((f) => f.stark.includes(liKopf(c)))).length;
        if (!best || bekannt > best.bekannt) best = { bl, r, bekannt, namen };
      });
    }
    aus.meldung = 'Artikelliste nicht verwendbar - keine Spalte für die Artikelnummer erkannt' +
      (best ? ' (gefundene Spalten in ' + ortText(best.bl, best.r) + ' sind ' + best.namen.slice(0, 12).join(', ') + ')' : ', die Datei ist leer') +
      '. Erwartet wird eine Spalte wie Artikelnummer, Art.-Nr., Artikel-Nr., Nummer, Item oder SKU.';
    return aus;
  }
  const { bl, r } = wahl;
  const kopf = bl.zeilen[r];
  const z = liZuordnung(kopf);
  aus.blatt = format === 'csv' ? null : bl.name;
  aus.kopfzeile = r + 1;
  aus.spalten = z.namen;
  aus.mehrdeutig = z.mehrdeutig;
  if (z.mehrdeutig.artikelnummer) {
    aus.meldung = 'Artikelliste nicht verwendbar - Spalte für die Artikelnummer nicht eindeutig (' +
      z.mehrdeutig.artikelnummer.join(', ') + '; gefundene Spalten in ' + ortText(bl, r) + ' sind ' + kopf.map(liText).filter(Boolean).join(', ') +
      '). Bitte nur eine Spalte so benennen.';
    return aus;
  }
  aus.fehlend = ['einheit', 'preis'].filter((f) => z.spalten[f] === undefined);
  const daten = bl.zeilen.slice(r + 1);
  const kopfNorm = kopf.map(liKopf).join('|');
  const sp = z.spalten;
  const formatPreis = pfFormat(daten.map((zl) => (sp.preis !== undefined && typeof zl[sp.preis] === 'string' ? pfZahl(zl[sp.preis]) : null)));
  daten.forEach((zl, i) => {
    if (!zl.some((c) => liText(c))) return;
    if (zl.map(liKopf).join('|') === kopfNorm) return;
    const nummer = liNummer(zl[sp.artikelnummer]);
    if (!nummer) return;
    const zelle = (f) => (sp[f] !== undefined ? zl[sp[f]] : undefined);
    const preis = sp.preis !== undefined ? liZahl(zelle('preis'), formatPreis === 'widerspruch' ? null : formatPreis) : null;
    const pe = sp.preiseinheit !== undefined ? pfPreiseinheit(String(zelle('preiseinheit') ?? '')) : 1;
    aus.artikel.push({
      artikelnummer: nummer,
      bezeichnung: liText(zelle('bezeichnung')),
      einheit: sp.einheit !== undefined ? liText(zelle('einheit')) : '',
      preis: preis !== null && pe ? Math.round((preis / pe) * 1e6) / 1e6 : null,
      zeile: r + 2 + i,
    });
  });
  const gruppen = new Map();
  for (const a of aus.artikel) {
    const k = liSchluessel(a.artikelnummer);
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(a);
  }
  for (const g of gruppen.values()) {
    if (g.length < 2) continue;
    const art = (a) => [a.bezeichnung.replace(/\s+/g, ' ').toLowerCase(), pfEinheit(a.einheit).toLowerCase(), a.preis].join('|');
    if (new Set(g.map(art)).size > 1) aus.doppelt.push({ artikelnummer: g[0].artikelnummer, zeilen: g.map((a) => a.zeile) });
  }
  if (!aus.artikel.length) {
    aus.meldung = 'Artikelliste nicht verwendbar - unter der Kopfzeile (' + ortText(bl, r) + ') steht keine Artikelnummer.';
    return aus;
  }
  const teile = [];
  teile.push((aus.blatt ? 'Blatt ' + aus.blatt + (aus.blaetter > 1 ? ' (von ' + aus.blaetter + ')' : '') + ', ' : '') +
    'Kopfzeile ' + aus.kopfzeile + ', ' + aus.artikel.length + ' Artikel');
  teile.push('Spalten ' + Object.keys(LI_FELDER).filter((f) => aus.spalten[f]).map((f) => LI_FELDER[f].name + ' = ' + aus.spalten[f]).join(', '));
  for (const f of ['einheit', 'preis']) {
    if (aus.mehrdeutig[f]) teile.push(LI_FELDER[f].name + ' nicht eindeutig (' + aus.mehrdeutig[f].join(', ') + ') - nicht geprüft');
    else if (aus.fehlend.includes(f)) teile.push('ohne Spalte ' + LI_FELDER[f].name + ' - ' + LI_FELDER[f].name + ' nicht geprüft');
  }
  if (aus.doppelt.length) {
    teile.push(aus.doppelt.length + (aus.doppelt.length === 1 ? ' Artikelnummer' : ' Artikelnummern') + ' mehrfach mit unterschiedlichen Angaben (' +
      aus.doppelt.slice(0, 5).map((d) => d.artikelnummer + ' Zeilen ' + d.zeilen.join('/')).join(', ') + (aus.doppelt.length > 5 ? ', ...' : '') + ')');
  }
  aus.info = teile.join(' | ');
  return aus;
}

// Datei (Buffer) und Dateiname -> Ergebnis; nie ein Abbruch, eine unlesbare Datei ergibt eine Meldung
function liLesen(b, dateiname) {
  const endung = String(dateiname || '').toLowerCase().split('.').pop();
  try {
    if (b.length >= 4 && b.readUInt32LE(0) === 0x04034b50) return liAuswerten(liXlsx(b), 'xlsx');
    if (b.length >= 8 && b.readUInt32LE(0) === 0xe011cfd0) return liAuswerten(liXls(b), 'xls');
    if (['xlsx', 'xls', 'xlsm', 'ods', 'pdf', 'doc', 'docx'].includes(endung)) {
      throw new Error('Inhalt passt nicht zur Endung .' + endung);
    }
    const { text, kodierung } = liDekodieren(b);
    if (/[\u0000-\u0008\u000e-\u001f]/.test(text.slice(0, 2000))) throw new Error('keine Textdatei');
    const zeilen = liCsv(text, liTrenner(text));
    return liAuswerten([{ name: 'CSV', zeilen }], 'csv', kodierung);
  } catch (e) {
    return { artikel: [], format: endung, kodierung: null, blatt: null, blaetter: 0, kopfzeile: null, spalten: {}, fehlend: [],
      mehrdeutig: {}, doppelt: [], info: '',
      meldung: 'Artikelliste nicht lesbar (' + String(e.message).replace(/: /g, ' - ') + '). Erwartet wird Excel (XLSX, XLS) oder CSV.' };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LI_FELDER, liKopf, liGueltigUtf8, liDekodieren, liTrenner, liCsv, liZip, liXlsx, liOle, liXls, liRk,
    liZuordnung, liNummer, liAuswerten, liLesen };
}
