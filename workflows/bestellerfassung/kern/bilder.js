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
//   alles andere    -> nicht lesbar (JBIG2Decode, JPXDecode, FlateDecode, Filterketten ...), mit Meldung fuer den Nutzer
// Ergebnis: { bilder: [{ nr, art: 'jpeg'|'tiff', daten, breite, hoehe }], nicht: [{ nr, filter }], seiten, reihenfolge }.
// Im Workflow steht das Modul hinter scan.js (der Treiber nimmt dessen scanAlsBuffer).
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
    } else {
      nicht.push({ nr: n, filter: filter.join('+') || 'ohne Filter' });
    }
  }
  return { bilder, nicht, seiten: sf ? sf.seiten : null, reihenfolge };
}

// Ergebnis von bdBilder -> null (lesbar) oder Meldung fuer den Nutzer (ohne ": ")
function bdMeldung(b) {
  const namen = { JBIG2Decode: 'JBIG2', JPXDecode: 'JPEG 2000', FlateDecode: 'unkomprimiertes Rasterbild (Flate)' };
  if (b.nicht.length) {
    const arten = [...new Set(b.nicht.map((x) => namen[x.filter] || x.filter))].join(', ');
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
  module.exports = { BD_HOECHSTENS, bdWoerterbuch, bdObjekte, bdWert, bdSeitenfolge, bdCcittParameter, bdTiff, bdBilder, bdMeldung };
}
