// Demo Bestellerfassung: Zeilen aus "Ergebnis bauen" (Spalten A bis H, wie ergZeilen sie liefert) -> formatierte
// XLSX-Datei (Office Open XML), ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Ersetzt den Node
// "Als Excel-Datei" (convertToFile kennt weder Schrift, Fuellung, Spaltenbreite noch Druckeinrichtung).
//
// Aufbau des Blatts "Bestellung":
//   Zeilen 1-3  Kopfblock untereinander: Beschriftung (fett, ueber A:B) und Wert in C; Daten als echtes Excel-Datum
//   Zeile 4     Hinweis (fett, orange, Beschriftung ueber A:B, Text ab C), wenn die Kopfzeile G = 'Hinweis' und in H einen
//               Text traegt (pruefung.js, seit 08.12.2026); sonst leer - dann ist die Datei byte-gleich wie vorher
//   Zeile 5     nur wenn eine Artikelliste gelesen wurde (Kopfzeile I, liste.js, seit 08.12.2026): "Artikelliste" und was
//               erkannt wurde (Blatt, Kopfzeile, Spalten, was nicht geprueft wird, doppelte Nummern); dann ruecken
//               Tabellenkopf und Positionen eine Zeile tiefer. Ohne I ist die Datei byte-gleich wie vorher.
//   Zeile 5     Tabellenkopf fett auf Grau, fixiert und beim Druck auf jeder Seite wiederholt (mit Artikelliste Zeile 6)
//   ab Zeile 6  Positionen; Bezeichnung und Grund breit mit Umbruch, Preis im Euro-Format, Status OK gruen,
//               PRUEFEN orange, die ganze Zeile einer PRUEFEN-Position hellorange
// Druck: A4 quer, eine Seite breit, Seitenzahl in der Fusszeile.
// Spaltenbreiten richten sich nach dem laengsten Inhalt, Zeilenhoehen nach dem Umbruch (geschaetzt).
// Die ZIP-Huelle wird ohne Kompression geschrieben (Methode 0), dafuer reicht Buffer.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var XL_DATEINAME = 'Bestellung erfasst.xlsx';
var XL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
var XL_BLATT = 'Bestellung';
var XL_SPALTEN = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
var XL_KOPFZEILE = 5; // Zeile des Tabellenkopfs (1-basiert) ohne Zeile Artikelliste; mit ihr eine tiefer (blatt.kopfzeile)
var XL_FARBE = {
  kopf: 'FFD9D9D9', rand: 'FFBFBFBF',
  okFuell: 'FFC6EFCE', okSchrift: 'FF006100',
  pruefenFuell: 'FFF4B183', pruefenSchrift: 'FF843C0C',
  pruefenZeile: 'FFFDF1E7',
};
var XL_FORMAT_DATUM = 'dd.mm.yyyy'; // klein: Quick Look liest "DD" als Tag des Jahres (24.11. -> 328.11.)
var XL_FORMAT_EURO = '#,##0.00\\ "€"';

function xlText(v) {
  return String(v ?? '').trim();
}

function xlEsc(s) {
  return String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// "24.11.2026" oder "2026-11-24" -> Excel-Seriennummer (Tage seit 30.12.1899); sonst null (bleibt Text)
function xlDatum(v) {
  const t = xlText(v);
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  let j, mo, d;
  if (m) {
    d = +m[1]; mo = +m[2]; j = +m[3];
  } else if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) {
    j = +m[1]; mo = +m[2]; d = +m[3];
  } else {
    return null;
  }
  const ms = Date.UTC(j, mo - 1, d);
  const x = new Date(ms);
  if (x.getUTCFullYear() !== j || x.getUTCMonth() !== mo - 1 || x.getUTCDate() !== d) return null;
  return Math.round((ms - Date.UTC(1899, 11, 30)) / 86400000);
}

function xlZahl(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// Anzeigelaenge fuer die Spaltenbreite
function xlLaenge(zelle) {
  if (zelle.t === 'n' && zelle.fmt === 'euro') {
    return zelle.v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, '.').length + 2;
  }
  return String(zelle.v).length;
}

// Zeilen, die ein Text bei gegebener Breite (Zeichen) im Umbruch braucht - Wortumbruch, lange Woerter hart getrennt
function xlUmbruchZeilen(text, breite) {
  const b = Math.max(1, Math.floor(breite) - 1);
  let zeilen = 0;
  for (const absatz of String(text).split('\n')) {
    let rest = 0;
    let n = 1;
    for (const wort of absatz.split(/\s+/).filter(Boolean)) {
      let w = wort.length;
      if (rest === 0) {
        while (w > b) { n++; w -= b; }
        rest = w;
      } else if (rest + 1 + w <= b) {
        rest += 1 + w;
      } else {
        n++;
        while (w > b) { n++; w -= b; }
        rest = w;
      }
    }
    zeilen += n;
  }
  return zeilen;
}

// Zeilen aus ergZeilen -> Blattmodell { zellen: [[zelle|null]], hoehen, breiten, verbunden }
function xlBlatt(zeilen) {
  if (!Array.isArray(zeilen) || zeilen.length < 3 || !zeilen[0] || zeilen[0].A !== 'Kunde' || !zeilen[2] || zeilen[2].A !== 'Pos') {
    throw new Error('Zeilen nicht im erwarteten Aufbau - Kopfblock oder Tabellenkopf fehlt');
  }
  const k = zeilen[0];
  const kopf = zeilen[2];
  const pos = zeilen.slice(3);
  const blatt = { zellen: [], hoehen: {}, verbunden: [] };

  // Kopfblock: Beschriftung in A (ueber A:B verbunden), Wert in C
  [[k.A, k.B, false], [k.C, k.D, true], [k.E, k.F, true]].forEach(([titel, wert, datum], i) => {
    const serie = datum ? xlDatum(wert) : null;
    const zeile = [{ t: 's', v: xlText(titel), stil: 'kopfTitel' }, null,
      serie !== null ? { t: 'n', v: serie, stil: 'kopfDatum' } : { t: 's', v: xlText(wert), stil: 'kopfWert' },
      null, null, null, null, null];
    blatt.zellen.push(zeile);
    blatt.verbunden.push('A' + (i + 1) + ':B' + (i + 1));
  });
  const hinweis = k.G === 'Hinweis' ? xlText(k.H) : '';
  if (hinweis) {
    blatt.zellen.push([{ t: 's', v: 'Hinweis', stil: 'kopfTitel' }, null, { t: 's', v: hinweis, stil: 'kopfHinweis' },
      null, null, null, null, null]);
    blatt.verbunden.push('A4:B4');
    blatt.hinweis = true;
  } else {
    blatt.zellen.push([null, null, null, null, null, null, null, null]);
  }
  const info = xlText(k.I);
  if (info) {
    blatt.zellen.push([{ t: 's', v: 'Artikelliste', stil: 'kopfTitel' }, null, { t: 's', v: info, stil: 'kopfInfo' },
      null, null, null, null, null]);
    blatt.verbunden.push('A5:B5');
    blatt.info = true;
  }
  // Seit 09.12.2026: Kopffelder des Auftragsdatensatzes Version 2 (k.K: [Beschriftung, Text, 'wert' | 'hinweis']), je eine
  // Zeile ueber dem Tabellenkopf; ein leeres Feld steht als Hinweis da. Ohne k.K ist die Datei wie vorher.
  const kopffelder = Array.isArray(k.K) ? k.K : [];
  kopffelder.forEach(([titel, text, art]) => {
    blatt.zellen.push([{ t: 's', v: xlText(titel), stil: 'kopfTitel' }, null,
      { t: 's', v: xlText(text), stil: art === 'wert' ? 'kopfWert' : 'kopfInfo' }, null, null, null, null, null]);
    blatt.verbunden.push('A' + blatt.zellen.length + ':B' + blatt.zellen.length);
  });
  blatt.kopfzeile = XL_KOPFZEILE + (info ? 1 : 0) + kopffelder.length;

  blatt.zellen.push(XL_SPALTEN.map((s) => ({ t: 's', v: xlText(kopf[s]), stil: 'tabKopf' + s })));
  blatt.hoehen[blatt.kopfzeile] = 20;

  for (const p of pos) {
    const pruefen = p.G !== 'OK';
    const z = pruefen ? 'P' : '';
    const zahl = (v, stil, fmt) => (xlZahl(v) !== null ? { t: 'n', v, stil, fmt } : { t: 's', v: xlText(v), stil });
    blatt.zellen.push([
      zahl(p.A, 'mitte' + z),
      { t: 's', v: xlText(p.B), stil: 'text' + z },
      { t: 's', v: xlText(p.C), stil: 'umbruch' + z },
      zahl(p.D, 'zahl' + z),
      { t: 's', v: xlText(p.E), stil: 'text' + z },
      zahl(p.F, 'euro' + z, 'euro'),
      { t: 's', v: xlText(p.G), stil: pruefen ? 'statusPruefen' : 'statusOk' },
      { t: 's', v: xlText(p.H), stil: 'umbruch' + z },
    ]);
  }

  // Breiten: laengster Inhalt der Tabelle (Kopf und Positionen) plus Rand; Bezeichnung und Grund breit mit Umbruch
  const grenzen = { A: [5, 8], B: [12, 22], C: [30, 44], D: [7, 12], E: [8, 14], F: [10, 16], G: [9, 12], H: [36, 60] };
  const breiten = {};
  XL_SPALTEN.forEach((s, i) => {
    let max = 0;
    for (let r = blatt.kopfzeile - 1; r < blatt.zellen.length; r++) {
      const c = blatt.zellen[r][i];
      if (c) max = Math.max(max, xlLaenge(c) + (r === blatt.kopfzeile - 1 ? 3 : 2));
    }
    breiten[s] = Math.min(Math.max(max, grenzen[s][0]), grenzen[s][1]);
  });
  // Die Beschriftungen des Kopfblocks stehen ueber A:B und muessen dort hineinpassen
  const titel = Math.max(...[0, 1, 2].map((r) => blatt.zellen[r][0].v.length), ...kopffelder.map(([t]) => xlText(t).length)) + 3;
  if (breiten.A + breiten.B < titel) breiten.B = titel - breiten.A;
  blatt.breiten = breiten;

  // Hoehen der Positionszeilen aus dem Umbruch von Bezeichnung und Grund
  for (let r = blatt.kopfzeile; r < blatt.zellen.length; r++) {
    const n = Math.max(xlUmbruchZeilen(blatt.zellen[r][2].v, breiten.C), xlUmbruchZeilen(blatt.zellen[r][7].v, breiten.H));
    if (n > 1) blatt.hoehen[r + 1] = n * 15;
  }
  return blatt;
}

// Stile: Name -> Beschreibung; Reihenfolge = Index in cellXfs (0 ist der Standard)
function xlStile() {
  const rand = 1;
  const basis = { schrift: 0, fuell: 0, rand: 0, fmt: 0 };
  const zeile = (fuell) => ({
    mitte: { ...basis, rand, fuell, h: 'center', v: 'top' },
    text: { ...basis, rand, fuell, v: 'top' },
    umbruch: { ...basis, rand, fuell, v: 'top', umbruch: true },
    zahl: { ...basis, rand, fuell, h: 'right', v: 'top' },
    euro: { ...basis, rand, fuell, fmt: 165, h: 'right', v: 'top' },
  });
  const s = {
    standard: basis,
    kopfTitel: { ...basis, schrift: 1 },
    kopfWert: { ...basis, h: 'left' },
    kopfDatum: { ...basis, fmt: 164, h: 'left' },
    statusOk: { ...basis, schrift: 2, fuell: 3, rand, h: 'center', v: 'top' },
    statusPruefen: { ...basis, schrift: 3, fuell: 4, rand, h: 'center', v: 'top' },
  };
  for (const sp of XL_SPALTEN) {
    s['tabKopf' + sp] = { ...basis, schrift: 1, fuell: 2, rand, v: 'center', umbruch: true,
      h: sp === 'A' || sp === 'G' ? 'center' : (sp === 'D' || sp === 'F' ? 'right' : 'left') };
  }
  for (const [n, d] of Object.entries(zeile(0))) s[n] = d;
  for (const [n, d] of Object.entries(zeile(5))) s[n + 'P'] = d;
  return s;
}

function xlStylesXml(stile) {
  const xf = (d) => {
    const al = d.h || d.v || d.umbruch
      ? '<alignment' + (d.h ? ' horizontal="' + d.h + '"' : '') + (d.v ? ' vertical="' + d.v + '"' : '') +
        (d.umbruch ? ' wrapText="1"' : '') + '/>'
      : '';
    return '<xf numFmtId="' + d.fmt + '" fontId="' + d.schrift + '" fillId="' + d.fuell + '" borderId="' + d.rand +
      '" xfId="0"' + (d.fmt ? ' applyNumberFormat="1"' : '') + (d.schrift ? ' applyFont="1"' : '') +
      (d.fuell ? ' applyFill="1"' : '') + (d.rand ? ' applyBorder="1"' : '') + (al ? ' applyAlignment="1">' + al + '</xf>' : '/>');
  };
  const fuell = (rgb) => '<fill><patternFill patternType="solid"><fgColor rgb="' + rgb + '"/><bgColor indexed="64"/></patternFill></fill>';
  const schrift = (fett, rgb) => '<font>' + (fett ? '<b/>' : '') + '<sz val="11"/>' + (rgb ? '<color rgb="' + rgb + '"/>' : '<color theme="1"/>') +
    '<name val="Calibri"/><family val="2"/><scheme val="minor"/></font>';
  const r = '<left style="thin"><color rgb="' + XL_FARBE.rand + '"/></left><right style="thin"><color rgb="' + XL_FARBE.rand +
    '"/></right><top style="thin"><color rgb="' + XL_FARBE.rand + '"/></top><bottom style="thin"><color rgb="' + XL_FARBE.rand +
    '"/></bottom><diagonal/>';
  const liste = Object.values(stile);
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="' + xlEsc(XL_FORMAT_DATUM) + '"/><numFmt numFmtId="165" formatCode="' +
    xlEsc(XL_FORMAT_EURO) + '"/></numFmts>' +
    '<fonts count="4">' + schrift(false) + schrift(true) + schrift(true, XL_FARBE.okSchrift) + schrift(true, XL_FARBE.pruefenSchrift) + '</fonts>' +
    '<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    fuell(XL_FARBE.kopf) + fuell(XL_FARBE.okFuell) + fuell(XL_FARBE.pruefenFuell) + fuell(XL_FARBE.pruefenZeile) + '</fills>' +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>' + r + '</border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="' + liste.length + '">' + liste.map(xf).join('') + '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';
}

function xlSheetXml(blatt, index, strings) {
  const sIndex = (v) => {
    if (!strings.map.has(v)) {
      strings.map.set(v, strings.liste.length);
      strings.liste.push(v);
    }
    return strings.map.get(v);
  };
  const letzte = blatt.zellen.length;
  const zeilen = blatt.zellen.map((zeile, r) => {
    const nr = r + 1;
    const ht = blatt.hoehen[nr] ? ' ht="' + blatt.hoehen[nr] + '" customHeight="1"' : '';
    const zellen = zeile.map((c, i) => {
      if (!c) return '';
      const ref = XL_SPALTEN[i] + nr;
      const s = ' s="' + index[c.stil] + '"';
      if (c.t === 'n') return '<c r="' + ref + '"' + s + '><v>' + c.v + '</v></c>';
      if (c.v === '') return '<c r="' + ref + '"' + s + '/>';
      return '<c r="' + ref + '"' + s + ' t="s"><v>' + sIndex(c.v) + '</v></c>';
    }).join('');
    return '<row r="' + nr + '"' + ht + '>' + zellen + '</row>';
  }).join('');
  const cols = XL_SPALTEN.map((s, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + blatt.breiten[s] + '" customWidth="1"/>').join('');
  const oben = 'A' + (blatt.kopfzeile + 1);
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    '<dimension ref="A1:H' + letzte + '"/>' +
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="' + blatt.kopfzeile + '" topLeftCell="' + oben +
    '" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="' + oben + '" sqref="' + oben + '"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    '<cols>' + cols + '</cols>' +
    '<sheetData>' + zeilen + '</sheetData>' +
    '<mergeCells count="' + blatt.verbunden.length + '">' + blatt.verbunden.map((m) => '<mergeCell ref="' + m + '"/>').join('') + '</mergeCells>' +
    '<printOptions horizontalCentered="1"/>' +
    '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.7" header="0.3" footer="0.3"/>' +
    '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    '<headerFooter><oddFooter>&amp;R' + xlEsc('Seite &P von &N') + '</oddFooter></headerFooter>' +
    '</worksheet>';
}

function xlSharedXml(strings) {
  const n = strings.liste.length;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + n + '" uniqueCount="' + n + '">' +
    strings.liste.map((t) => '<si><t xml:space="preserve">' + xlEsc(t) + '</t></si>').join('') + '</sst>';
}

var XL_CRC_TABELLE = (function () {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function xlCrc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = XL_CRC_TABELLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// [{ name, text }] -> ZIP (Methode 0, ohne Kompression), Datum 01.01.1980 fest - gleiche Eingabe, gleiche Datei
function xlZip(dateien) {
  const teile = [];
  const zentral = [];
  let pos = 0;
  for (const d of dateien) {
    const name = Buffer.from(d.name, 'utf8');
    const daten = Buffer.from(d.text, 'utf8');
    const crc = xlCrc32(daten);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0); lokal.writeUInt16LE(20, 4); lokal.writeUInt16LE(0x0800, 6); lokal.writeUInt16LE(0, 8);
    lokal.writeUInt16LE(0, 10); lokal.writeUInt16LE(0x21, 12); lokal.writeUInt32LE(crc, 14); lokal.writeUInt32LE(daten.length, 18);
    lokal.writeUInt32LE(daten.length, 22); lokal.writeUInt16LE(name.length, 26); lokal.writeUInt16LE(0, 28);
    teile.push(lokal, name, daten);
    const z = Buffer.alloc(46);
    z.writeUInt32LE(0x02014b50, 0); z.writeUInt16LE(20, 4); z.writeUInt16LE(20, 6); z.writeUInt16LE(0x0800, 8); z.writeUInt16LE(0, 10);
    z.writeUInt16LE(0, 12); z.writeUInt16LE(0x21, 14); z.writeUInt32LE(crc, 16); z.writeUInt32LE(daten.length, 20);
    z.writeUInt32LE(daten.length, 24); z.writeUInt16LE(name.length, 28); z.writeUInt32LE(pos, 42);
    zentral.push(z, name);
    pos += 30 + name.length + daten.length;
  }
  const groesse = zentral.reduce((s, b) => s + b.length, 0);
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0); ende.writeUInt16LE(dateien.length, 8); ende.writeUInt16LE(dateien.length, 10);
  ende.writeUInt32LE(groesse, 12); ende.writeUInt32LE(pos, 16);
  return Buffer.concat([...teile, ...zentral, ende]);
}

// Zeilen aus ergZeilen -> Buffer mit der XLSX-Datei
function xlDatei(zeilen) {
  const blatt = xlBlatt(zeilen);
  const stile = xlStile();
  // Stil des Hinweises nur bei Bedarf und zuletzt: die Nummern der anderen Stile bleiben, ohne Hinweis aendert sich nichts
  if (blatt.hinweis) stile.kopfHinweis = { schrift: 3, fuell: 0, rand: 0, fmt: 0, h: 'left' };
  if (blatt.info) stile.kopfInfo = { schrift: 0, fuell: 0, rand: 0, fmt: 0, h: 'left' };
  const index = Object.fromEntries(Object.keys(stile).map((n, i) => [n, i]));
  const strings = { map: new Map(), liste: [] };
  const sheet = xlSheetXml(blatt, index, strings);
  const ns = 'http://schemas.openxmlformats.org/';
  return xlZip([
    { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="' + ns + 'package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      '</Types>' },
    { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="' + ns + 'package/2006/relationships">' +
      '<Relationship Id="rId1" Type="' + ns + 'officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>' },
    { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<workbook xmlns="' + ns + 'spreadsheetml/2006/main" xmlns:r="' + ns + 'officeDocument/2006/relationships">' +
      '<bookViews><workbookView/></bookViews>' +
      '<sheets><sheet name="' + XL_BLATT + '" sheetId="1" r:id="rId1"/></sheets>' +
      '<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">' + XL_BLATT + '!$' + blatt.kopfzeile + ':$' +
      blatt.kopfzeile + '</definedName></definedNames>' +
      '</workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="' + ns + 'package/2006/relationships">' +
      '<Relationship Id="rId1" Type="' + ns + 'officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="' + ns + 'officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId3" Type="' + ns + 'officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
      '</Relationships>' },
    { name: 'xl/worksheets/sheet1.xml', text: sheet },
    { name: 'xl/styles.xml', text: xlStylesXml(stile) },
    { name: 'xl/sharedStrings.xml', text: xlSharedXml(strings) },
  ]);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { XL_DATEINAME, XL_MIME, XL_KOPFZEILE, xlDatum, xlUmbruchZeilen, xlBlatt, xlCrc32, xlZip, xlDatei };
}
