// Bestellerfassung, Kernlogik: alle Bilder eines gescannten PDF loesen, ohne Bibliothek (seit 08.12.2026, ersetzt im
// Workflow scan.js; scan.js bleibt fuer den Belegabgleich unveraendert).
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Gelesen werden alle Objekte mit /Subtype /Image, in der
// Reihenfolge der Seiten (Seitenbaum ab /Root, /Resources auch geerbt, Form-XObjects eine Ebene tief); laesst sich der
// Seitenbaum nicht lesen (etwa in einem komprimierten Objektstrom), gilt die Reihenfolge der Objektnummern. Bilder, die
// nur als Maske dienen (/SMask, /Mask), zaehlen nicht; ein Bild, das auf mehreren Seiten steht, zaehlt einmal.
//   DCTDecode       -> JPEG unveraendert (Anfang FFD8, Ende FFD9 geprueft)
//   CCITTFaxDecode  -> TIFF mit derselben Kodierung (Group 4 bei /K < 0, sonst Group 3), ohne Umrechnung der Daten;
//                      GraphicsMagick im Knoten "Fax-Bild umwandeln" macht daraus ein JPEG
//   FlateDecode     (seit 08.12.2026) Grau, RGB oder indiziert (Farbtabelle als Text oder Strom, auch Flate), 1, 2, 4 oder
//                   8 Bit, ICCBased mit 1 oder 3 Komponenten, Bildmaske. Mit PNG-Predictor (10-15) traegt jede Zeile schon
//                   das PNG-Filterbyte: die Daten werden unveraendert zum IDAT eines PNG. Ohne Predictor oder mit TIFF-
//                   Predictor 2: TIFF mit Kompression Deflate (8). /Decode [1 0] bei Grau: im PNG ueber eine umgekehrte
//                   Graupalette, im TIFF ueber WhiteIsZero. Nichts wird entpackt ausser einer komprimierten Farbtabelle
//                   (inflate.js). GraphicsMagick in "Fax-Bild umwandeln" macht daraus ein JPEG, wie beim Fax.
//                   Nicht lesbar bleiben CMYK, Lab, DeviceN/Separation, 16 Bit mit Umkehrung, Predictor 2 unter 8 Bit.
//   alles andere    -> nicht lesbar (JBIG2Decode, JPXDecode, Filterketten ...), mit Meldung fuer den Nutzer
// Ergebnis: { bilder: [{ nr, art: 'jpeg'|'tiff'|'png', daten, breite, hoehe }], nicht: [{ nr, filter }], seiten, reihenfolge }.
// Im Workflow steht das Modul hinter scan.js und inflate.js (der Treiber nimmt scanAlsBuffer aus scan.js).
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var BD_HOECHSTENS = 20; // mehr Bilder: Meldung statt Anfrage (Groesse der Anfrage, Dauer)

// Ab pos (zeigt auf "<<") das ganze Woerterbuch bis zum passenden ">>" als Text
function bdWoerterbuch(s, pos) {
  let tiefe = 0;
  for (let i = pos; i < s.length - 1; i++) {
    if (s[i] === '<' && s[i + 1] === '<') { tiefe++; i++; }
    else if (s[i] === '>' && s[i + 1] === '>') { tiefe--; i++; if (tiefe === 0) return s.slice(pos, i + 1); }
  }
  return null;
}

// Alle Objekte "n g obj ... endobj": Nummer -> { kopf (Text vor "stream" bzw. ganzer Inhalt), start, ende (Strom) }
function bdObjekte(pdf) {
  const s = pdf.toString('latin1');
  const objekte = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const ab = m.index + m[0].length;
    const endobj = s.indexOf('endobj', ab);
    const stream = s.indexOf('stream', ab);
    if (stream !== -1 && (endobj === -1 || stream < endobj) && s.slice(stream - 3, stream) !== 'end') {
      const kopf = s.slice(ab, stream);
      let start = stream + 6;
      if (s[start] === '\r' && s[start + 1] === '\n') start += 2;
      else if (s[start] === '\n' || s[start] === '\r') start += 1;
      const l = kopf.match(/\/Length\s+(\d+)(\s+\d+\s+R)?/);
      const n = l && !l[2] ? Number(l[1]) : null;
      let ende;
      if (n !== null && /^\s*endstream/.test(s.slice(start + n, start + n + 40))) ende = start + n;
      else {
        ende = s.indexOf('endstream', start);
        if (ende === -1) throw new Error('PDF beschaedigt - endstream fehlt nach Byte ' + start);
        if (s[ende - 1] === '\n') ende--;
        if (s[ende - 1] === '\r') ende--;
      }
      objekte.set(Number(m[1]), { kopf, start, ende });
      re.lastIndex = ende;
    } else {
      objekte.set(Number(m[1]), { kopf: s.slice(ab, endobj === -1 ? s.length : endobj), start: null, ende: null });
      if (endobj !== -1) re.lastIndex = endobj;
    }
  }
  return { s, objekte };
}

// Text eines Eintrags: direktes Woerterbuch/Feld oder Verweis "n 0 R" auf ein Objekt
function bdWert(s, objekte, text, schluessel) {
  const i = text.search(new RegExp('/' + schluessel + '(?![A-Za-z0-9])'));
  if (i === -1) return null;
  const rest = text.slice(i + schluessel.length + 1);
  const ref = rest.match(/^\s*(\d+)\s+\d+\s+R/);
  if (ref) { const o = objekte.get(Number(ref[1])); return o ? o.kopf : null; }
  const auf = rest.search(/\S/);
  if (rest.slice(auf, auf + 2) === '<<') return bdWoerterbuch(rest, auf);
  if (rest[auf] === '[') return rest.slice(auf, rest.indexOf(']', auf) + 1);
  return rest.slice(auf).match(/^[^\s/>\]]+|^\/[A-Za-z0-9]+/)?.[0] ?? null;
}

// Bildobjekte in Seitenreihenfolge; null, wenn der Seitenbaum nicht lesbar ist
function bdSeitenfolge(s, objekte) {
  let root = null;
  const t = s.lastIndexOf('trailer');
  if (t !== -1) { const r = s.slice(t).match(/\/Root\s+(\d+)\s+\d+\s+R/); if (r) root = Number(r[1]); }
  if (root === null) {
    for (const [n, o] of objekte) if (/\/Type\s*\/Catalog\b/.test(o.kopf)) { root = n; break; }
  }
  const kat = root !== null ? objekte.get(root) : null;
  const pr = kat && kat.kopf.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
  if (!pr) return null;
  const folge = [];
  let seiten = 0;
  const besucht = new Set();
  const bilderAus = (res, tiefe) => {
    const xo = res ? bdWert(s, objekte, res, 'XObject') : null;
    if (!xo) return;
    for (const r of xo.matchAll(/\/[^\s/<>\[\]()]+\s+(\d+)\s+\d+\s+R/g)) {
      const n = Number(r[1]);
      const o = objekte.get(n);
      if (!o) continue;
      if (/\/Subtype\s*\/Image\b/.test(o.kopf)) folge.push(n);
      else if (tiefe === 0 && /\/Subtype\s*\/Form\b/.test(o.kopf)) bilderAus(bdWert(s, objekte, o.kopf, 'Resources'), 1);
    }
  };
  const knoten = (n, erbe) => {
    if (besucht.has(n) || besucht.size > 5000) return false;
    besucht.add(n);
    const o = objekte.get(n);
    if (!o) return false;
    const res = bdWert(s, objekte, o.kopf, 'Resources') || erbe;
    if (/\/Type\s*\/Pages\b/.test(o.kopf)) {
      const kids = bdWert(s, objekte, o.kopf, 'Kids');
      if (!kids) return false;
      for (const k of kids.matchAll(/(\d+)\s+\d+\s+R/g)) if (!knoten(Number(k[1]), res)) return false;
      return true;
    }
    if (/\/Type\s*\/Page\b/.test(o.kopf)) { seiten++; bilderAus(res, 0); return true; }
    return false;
  };
  if (!knoten(Number(pr[1]), null)) return null;
  return { folge, seiten };
}

// Woerterbuch eines CCITT-Bilds -> Parameter (PDF-Vorgaben: K 0, Columns 1728, BlackIs1 false, EncodedByteAlign false)
function bdCcittParameter(kopf) {
  const dp = (kopf.match(/\/DecodeParms\s*\[?\s*(<<[\s\S]*?>>)/) || [])[1] || '';
  const zahl = (n, d) => { const m = dp.match(new RegExp('/' + n + '\\s+(-?\\d+)')); return m ? Number(m[1]) : d; };
  const wahr = (n) => new RegExp('/' + n + '\\s+true').test(dp);
  const hoehe = Number((kopf.match(/\/Height\s+(\d+)/) || [])[1] || 0);
  const decode = kopf.match(/\/Decode\s*\[\s*([\d.]+)\s+([\d.]+)\s*\]/);
  return {
    k: zahl('K', 0), spalten: zahl('Columns', 1728), zeilen: zahl('Rows', hoehe), blackIs1: wahr('BlackIs1'),
    byteAlign: wahr('EncodedByteAlign'), umgekehrt: !!decode && Number(decode[1]) > Number(decode[2]),
  };
}

// CCITT-Daten -> TIFF (little endian, ein Streifen). Photometrie so, dass Schwarz schwarz bleibt: libtiff dekodiert
// schwarze Laeufe zu 1; das PDF zeigt sie schwarz, wenn BlackIs1 false (bzw. bei /Decode [1 0] true) ist.
function bdTiff(daten, p) {
  const eintraege = [
    [256, 4, p.spalten], [257, 4, p.zeilen], [258, 3, 1], [259, 3, p.k < 0 ? 4 : 3],
    [262, 3, p.blackIs1 !== p.umgekehrt ? 1 : 0], [266, 3, 1], [273, 4, 0], [277, 3, 1], [278, 4, p.zeilen],
    [279, 4, daten.length], [284, 3, 1],
  ];
  if (p.k >= 0) eintraege.push([292, 4, (p.k > 0 ? 1 : 0) | (p.byteAlign ? 4 : 0)]);
  else eintraege.push([293, 4, 0]);
  eintraege.sort((a, b) => a[0] - b[0]);
  const ifd = 8;
  const ifdLaenge = 2 + eintraege.length * 12 + 4;
  const datenAb = ifd + ifdLaenge;
  const kopf = Buffer.alloc(datenAb);
  kopf.write('II', 0, 'latin1');
  kopf.writeUInt16LE(42, 2);
  kopf.writeUInt32LE(ifd, 4);
  kopf.writeUInt16LE(eintraege.length, ifd);
  eintraege.forEach(([tag, typ, wert], i) => {
    const o = ifd + 2 + i * 12;
    kopf.writeUInt16LE(tag, o);
    kopf.writeUInt16LE(typ, o + 2);
    kopf.writeUInt32LE(1, o + 4);
    if (typ === 3) kopf.writeUInt16LE(tag === 273 ? 0 : wert, o + 8);
    else kopf.writeUInt32LE(tag === 273 ? datenAb : wert, o + 8);
  });
  kopf.writeUInt32LE(0, ifd + 2 + eintraege.length * 12);
  return Buffer.concat([kopf, daten]);
}

// --- Flate ----------------------------------------------------------------------------------------------------------------
// Ein PDF-Wert ab pos im Text: Name, Zahl, Verweis, Text (literal oder hex), Array -> { wert, ende }
function bdLeseWert(t, pos) {
  let i = pos;
  while (i < t.length && /\s/.test(t[i])) i++;
  const c = t[i];
  if (c === '/') {
    const m = t.slice(i).match(/^\/[^\s/<>\[\]()]+/);
    return { wert: { name: m[0].slice(1) }, ende: i + m[0].length };
  }
  if (c === '[') {
    const liste = [];
    i++;
    for (;;) {
      while (i < t.length && /\s/.test(t[i])) i++;
      if (i >= t.length) throw new Error('PDF beschaedigt - Array ohne Ende');
      if (t[i] === ']') return { wert: liste, ende: i + 1 };
      const w = bdLeseWert(t, i);
      liste.push(w.wert);
      i = w.ende;
    }
  }
  if (c === '<' && t[i + 1] !== '<') {
    const e = t.indexOf('>', i);
    const hex = t.slice(i + 1, e).replace(/\s/g, '');
    return { wert: { text: Buffer.from(hex.length % 2 ? hex + '0' : hex, 'hex') }, ende: e + 1 };
  }
  if (c === '(') {
    const b = [];
    let tiefe = 1;
    for (i++; i < t.length && tiefe; i++) {
      const z = t[i];
      if (z === '\\') {
        const n = t[++i];
        const ersatz = { n: 10, r: 13, t: 9, b: 8, f: 12 }[n];
        if (ersatz !== undefined) b.push(ersatz);
        else if (/[0-7]/.test(n)) {
          const o = t.slice(i).match(/^[0-7]{1,3}/)[0];
          b.push(parseInt(o, 8) & 0xff);
          i += o.length - 1;
        } else if (n === '\r') { if (t[i + 1] === '\n') i++; } else if (n !== '\n') b.push(n.charCodeAt(0));
      } else {
        if (z === '(') tiefe++;
        if (z === ')' && --tiefe === 0) break;
        b.push(z.charCodeAt(0));
      }
    }
    return { wert: { text: Buffer.from(b) }, ende: i + 1 };
  }
  const ref = t.slice(i).match(/^(\d+)\s+\d+\s+R\b/);
  if (ref) return { wert: { ref: Number(ref[1]) }, ende: i + ref[0].length };
  const zahl = t.slice(i).match(/^[-+]?(\d+\.?\d*|\.\d+)/);
  if (zahl) return { wert: Number(zahl[0]), ende: i + zahl[0].length };
  const wort = t.slice(i).match(/^[A-Za-z]+/);
  return { wert: wort ? { wort: wort[0] } : null, ende: i + (wort ? wort[0].length : 1) };
}

// Wert eines Schluessels im Woerterbuchtext (Verweise aufgeloest, wenn aufloesen)
function bdEintrag(s, objekte, kopf, schluessel) {
  const m = kopf.match(new RegExp('/' + schluessel + '(?![A-Za-z0-9])'));
  if (!m) return null;
  return bdLeseWert(kopf, m.index + m[0].length).wert;
}

function bdAufloesen(s, objekte, w, tiefe) {
  if (w && w.ref !== undefined && (tiefe || 0) < 5) {
    const o = objekte.get(w.ref);
    if (!o) throw new Error('PDF beschaedigt - Objekt ' + w.ref + ' fehlt');
    if (o.start !== null) return { strom: o };
    return bdAufloesen(s, objekte, bdLeseWert(o.kopf, 0).wert, (tiefe || 0) + 1);
  }
  return w;
}

// Farbraum -> { art: 'grau'|'rgb'|'index', komponenten, palette (RGB-Bytes) } oder { nicht: Grund }
function bdFarbraum(s, objekte, w, tiefe) {
  const fr = bdAufloesen(s, objekte, w);
  if (fr && fr.name) {
    if (fr.name === 'DeviceGray' || fr.name === 'CalGray' || fr.name === 'G') return { art: 'grau', komponenten: 1 };
    if (fr.name === 'DeviceRGB' || fr.name === 'CalRGB' || fr.name === 'RGB') return { art: 'rgb', komponenten: 3 };
    return { nicht: fr.name === 'DeviceCMYK' || fr.name === 'CMYK' ? 'CMYK' : fr.name };
  }
  if (Array.isArray(fr) && fr.length && fr[0].name) {
    const art = fr[0].name;
    if (art === 'CalGray') return { art: 'grau', komponenten: 1 };
    if (art === 'CalRGB') return { art: 'rgb', komponenten: 3 };
    if (art === 'ICCBased') {
      const st = bdAufloesen(s, objekte, fr[1]);
      const n = st && st.strom ? Number((st.strom.kopf.match(/\/N\s+(\d+)/) || [])[1]) : 0;
      if (n === 1) return { art: 'grau', komponenten: 1 };
      if (n === 3) return { art: 'rgb', komponenten: 3 };
      return { nicht: n === 4 ? 'CMYK' : 'ICCBased mit ' + n + ' Komponenten' };
    }
    if ((art === 'Indexed' || art === 'I') && !tiefe) {
      const basis = bdFarbraum(s, objekte, fr[1], 1);
      if (basis.nicht) return basis;
      if (basis.art === 'index') return { nicht: 'Indexed in Indexed' };
      const hival = Number(fr[2]);
      let tab = bdAufloesen(s, objekte, fr[3]);
      if (tab && tab.strom) {
        const roh = s.slice(tab.strom.start, tab.strom.ende);
        const filter = (tab.strom.kopf.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/) || [])[1] || '';
        const b = Buffer.from(roh, 'latin1');
        if (!filter) tab = { text: b };
        else if (/^\/FlateDecode$|^\[\s*\/FlateDecode\s*\]$/.test(filter)) tab = { text: ifZlib(b) };
        else return { nicht: 'Farbtabelle mit ' + filter.replace(/[\/\[\]\s]+/g, ' ').trim() };
      }
      if (!tab || !tab.text) return { nicht: 'Farbtabelle fehlt' };
      const palette = Buffer.alloc((hival + 1) * 3);
      for (let i = 0; i <= hival; i++) {
        for (let k = 0; k < 3; k++) palette[i * 3 + k] = basis.komponenten === 1 ? tab.text[i] || 0 : tab.text[i * 3 + k] || 0;
      }
      return { art: 'index', komponenten: 1, palette };
    }
    return { nicht: art === 'DeviceN' || art === 'Separation' || art === 'Lab' ? art : String(art) };
  }
  return { nicht: 'Farbraum unbekannt' };
}

var BD_CRC = (function () {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function bdCrc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = BD_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function bdChunk(typ, daten) {
  const kopf = Buffer.alloc(8);
  kopf.writeUInt32BE(daten.length, 0);
  kopf.write(typ, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(bdCrc32(Buffer.concat([kopf.subarray(4), daten])), 0);
  return Buffer.concat([kopf, daten, crc]);
}

// PNG aus einem ZLIB-Strom mit PNG-Filterbytes je Zeile; farbtyp 0 Grau, 2 RGB, 3 Palette
function bdPng(breite, hoehe, bits, farbtyp, palette, idat) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr[8] = bits;
  ihdr[9] = farbtyp;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bdChunk('IHDR', ihdr),
    ...(palette ? [bdChunk('PLTE', palette)] : []), bdChunk('IDAT', idat), bdChunk('IEND', Buffer.alloc(0))]);
}

// TIFF (little endian, ein Streifen) mit beliebigen Eintraegen [tag, typ (3 SHORT, 4 LONG), werte[]]; 273 = Datenbeginn
function bdTiffAllgemein(eintraege, daten) {
  eintraege.sort((a, b) => a[0] - b[0]);
  const ifd = 8;
  const ifdLaenge = 2 + eintraege.length * 12 + 4;
  const extra = [];
  let extraAb = ifd + ifdLaenge;
  const plaetze = eintraege.map(([, typ, werte]) => {
    const groesse = (typ === 3 ? 2 : 4) * werte.length;
    if (groesse <= 4) return null;
    const p = extraAb;
    extraAb += groesse + (groesse % 2);
    extra.push({ p, typ, werte });
    return p;
  });
  const kopf = Buffer.alloc(extraAb);
  kopf.write('II', 0, 'latin1');
  kopf.writeUInt16LE(42, 2);
  kopf.writeUInt32LE(ifd, 4);
  kopf.writeUInt16LE(eintraege.length, ifd);
  eintraege.forEach(([tag, typ, werte], i) => {
    const o = ifd + 2 + i * 12;
    kopf.writeUInt16LE(tag, o);
    kopf.writeUInt16LE(typ, o + 2);
    kopf.writeUInt32LE(werte.length, o + 4);
    const w = tag === 273 ? [extraAb] : werte;
    if (plaetze[i] !== null) kopf.writeUInt32LE(plaetze[i], o + 8);
    else w.forEach((v, k) => (typ === 3 ? kopf.writeUInt16LE(v, o + 8 + 2 * k) : kopf.writeUInt32LE(v, o + 8 + 4 * k)));
  });
  for (const x of extra) x.werte.forEach((v, k) => (x.typ === 3 ? kopf.writeUInt16LE(v, x.p + 2 * k) : kopf.writeUInt32LE(v, x.p + 4 * k)));
  return Buffer.concat([kopf, daten]);
}

// Flate-Bild -> { art: 'png'|'tiff', daten } oder { nicht: Grund }
function bdFlate(s, objekte, kopf, daten) {
  const zahlWert = (k) => Number(bdAufloesen(s, objekte, bdEintrag(s, objekte, kopf, k)));
  const breite = zahlWert('Width');
  const hoehe = zahlWert('Height');
  const maske = /\/ImageMask\s+true/.test(kopf);
  const fr = maske ? { art: 'grau', komponenten: 1 } : bdFarbraum(s, objekte, bdEintrag(s, objekte, kopf, 'ColorSpace'));
  if (fr.nicht) return { nicht: fr.nicht };
  const bits = maske ? 1 : zahlWert('BitsPerComponent');
  if (![1, 2, 4, 8, 16].includes(bits) || !(breite > 0) || !(hoehe > 0)) return { nicht: 'Bildangaben unvollstaendig' };
  const dec = bdEintrag(s, objekte, kopf, 'Decode');
  const umgekehrt = Array.isArray(dec) && dec.length >= 2 && Number(dec[0]) > Number(dec[1]);
  let dpText = (kopf.match(/\/DecodeParms\s*\[?\s*(<<[\s\S]*?>>)/) || [])[1] || '';
  const dpRef = !dpText && kopf.match(/\/DecodeParms\s*\[?\s*(\d+)\s+\d+\s+R/);
  if (dpRef && objekte.get(Number(dpRef[1]))) dpText = objekte.get(Number(dpRef[1])).kopf;
  const zahl = (n, d) => { const m = dpText.match(new RegExp('/' + n + '\\s+(\\d+)')); return m ? Number(m[1]) : d; };
  const predictor = zahl('Predictor', 1);
  if (zahl('Colors', fr.komponenten) !== fr.komponenten || zahl('BitsPerComponent', bits) !== bits || zahl('Columns', breite) !== breite) {
    return { nicht: 'Predictor-Angaben passen nicht zum Bild' };
  }
  if (umgekehrt && (fr.art !== 'grau' || bits === 16)) return { nicht: 'Decode bei ' + (fr.art === 'grau' ? '16 Bit' : 'Farbbild') };
  if (fr.art === 'rgb' && bits < 8) return { nicht: 'RGB mit ' + bits + ' Bit' };
  if (predictor >= 10) {
    let farbtyp = fr.art === 'grau' ? 0 : fr.art === 'rgb' ? 2 : 3;
    let palette = fr.palette || null;
    if (umgekehrt) {
      farbtyp = 3;
      const n = 1 << bits;
      palette = Buffer.alloc(n * 3);
      for (let i = 0; i < n; i++) palette.fill(Math.round(255 - (i * 255) / (n - 1)), i * 3, i * 3 + 3);
    }
    if (farbtyp === 3 && bits === 16) return { nicht: 'Palette mit 16 Bit' };
    return { art: 'png', daten: bdPng(breite, hoehe, bits, farbtyp, palette, daten) };
  }
  if (predictor !== 1 && predictor !== 2) return { nicht: 'Predictor ' + predictor };
  if (bits === 16) return { nicht: '16 Bit ohne PNG-Predictor' };
  if (predictor === 2 && bits < 8) return { nicht: 'Predictor 2 mit ' + bits + ' Bit' };
  const n = fr.komponenten;
  const photo = fr.art === 'index' ? 3 : fr.art === 'rgb' ? 2 : umgekehrt ? 0 : 1;
  const eintraege = [[256, 4, [breite]], [257, 4, [hoehe]], [258, 3, new Array(n).fill(bits)], [259, 3, [8]], [262, 3, [photo]],
    [273, 4, [0]], [277, 3, [n]], [278, 4, [hoehe]], [279, 4, [daten.length]], [284, 3, [1]]];
  if (predictor === 2) eintraege.push([317, 3, [2]]);
  if (fr.art === 'index') {
    const k = 1 << bits;
    const karte = new Array(3 * k).fill(0);
    for (let i = 0; i < k && i * 3 < fr.palette.length; i++) {
      for (let f = 0; f < 3; f++) karte[f * k + i] = fr.palette[i * 3 + f] * 257;
    }
    eintraege.push([320, 3, karte]);
  }
  return { art: 'tiff', daten: bdTiffAllgemein(eintraege, daten) };
}

// PDF als Buffer -> { bilder, nicht, seiten, reihenfolge }
function bdBilder(pdf) {
  const { s, objekte } = bdObjekte(pdf);
  const masken = new Set();
  for (const o of objekte.values()) {
    for (const m of o.kopf.matchAll(/\/(?:SMask|Mask)\s+(\d+)\s+\d+\s+R/g)) masken.add(Number(m[1]));
  }
  const istBild = (n) => objekte.has(n) && objekte.get(n).start !== null && /\/Subtype\s*\/Image\b/.test(objekte.get(n).kopf) && !masken.has(n);
  const sf = bdSeitenfolge(s, objekte);
  let folge;
  let reihenfolge = 'seiten';
  if (sf && sf.folge.some(istBild)) folge = sf.folge;
  else { folge = [...objekte.keys()].sort((a, b) => a - b); reihenfolge = 'objekte'; }
  const gesehen = new Set();
  const bilder = [];
  const nicht = [];
  for (const n of folge) {
    if (!istBild(n) || gesehen.has(n)) continue;
    gesehen.add(n);
    const o = objekte.get(n);
    const f = o.kopf.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/);
    const filter = f ? (f[1].match(/\/[A-Za-z0-9]+/g) || []).map((x) => x.slice(1)) : [];
    const daten = pdf.subarray(o.start, o.ende);
    const breite = Number((o.kopf.match(/\/Width\s+(\d+)/) || [])[1] || 0);
    const hoehe = Number((o.kopf.match(/\/Height\s+(\d+)/) || [])[1] || 0);
    if (filter.length === 1 && filter[0] === 'DCTDecode') {
      const k = daten.length;
      if (!(k > 4 && daten[0] === 0xff && daten[1] === 0xd8 && daten[k - 2] === 0xff && daten[k - 1] === 0xd9)) {
        nicht.push({ nr: n, filter: 'DCTDecode (unvollstaendig)' });
      } else bilder.push({ nr: n, art: 'jpeg', daten, breite, hoehe });
    } else if (filter.length === 1 && filter[0] === 'CCITTFaxDecode') {
      bilder.push({ nr: n, art: 'tiff', daten: bdTiff(daten, bdCcittParameter(o.kopf)), breite, hoehe });
    } else if (filter.length === 1 && (filter[0] === 'FlateDecode' || filter[0] === 'Fl')) {
      let f;
      try { f = bdFlate(s, objekte, o.kopf, daten); } catch (e) { f = { nicht: String(e.message) }; }
      if (f.nicht) nicht.push({ nr: n, filter: 'FlateDecode', grund: f.nicht });
      else bilder.push({ nr: n, art: f.art, daten: f.daten, breite, hoehe });
    } else {
      nicht.push({ nr: n, filter: filter.join('+') || 'ohne Filter' });
    }
  }
  return { bilder, nicht, seiten: sf ? sf.seiten : null, reihenfolge };
}

// Ergebnis von bdBilder -> null (lesbar) oder Meldung fuer den Nutzer (ohne ": ")
function bdMeldung(b) {
  const namen = { JBIG2Decode: 'JBIG2', JPXDecode: 'JPEG 2000', FlateDecode: 'Flate' };
  if (b.nicht.length) {
    const arten = [...new Set(b.nicht.map((x) => (namen[x.filter] || x.filter) + (x.grund ? ' (' + x.grund + ')' : '')))].join(', ');
    return 'Beleg nicht lesbar - das Bildformat ' + arten + ' wird nicht unterstuetzt. Bitte den Beleg als Scan im ' +
      'JPEG-Format oder als PDF mit Textebene senden.';
  }
  if (!b.bilder.length) return 'Beleg nicht lesbar - das PDF enthaelt weder Text noch ein Bild.';
  if (b.bilder.length > BD_HOECHSTENS) {
    return 'Beleg nicht lesbar - ' + b.bilder.length + ' Bilder, hoechstens ' + BD_HOECHSTENS + ' werden gelesen. Bitte ' +
      'den Beleg aufteilen.';
  }
  return null;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { BD_HOECHSTENS, bdWoerterbuch, bdObjekte, bdWert, bdSeitenfolge, bdCcittParameter, bdTiff, bdLeseWert,
    bdFarbraum, bdCrc32, bdPng, bdTiffAllgemein, bdFlate, bdBilder, bdMeldung };
}
