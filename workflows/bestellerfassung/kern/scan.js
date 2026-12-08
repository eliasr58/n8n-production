// Bestellerfassung, Kernlogik: das eingebettete JPEG aus einem gescannten PDF loesen, ohne Bibliothek.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Viele Scanner legen die Seite als JPEG (Filter DCTDecode)
// in das PDF; dieses Bild geht unveraendert an das Modell, ohne Umrechnung und ohne OCR.
// Gelesen wird jedes Stream-Objekt mit /Subtype /Image. Geliefert wird das erste mit genau dem Filter DCTDecode, als
// Bytes zwischen "stream" und "endstream": mit der Laenge aus /Length, wenn sie direkt angegeben ist und danach nur
// Leerraum bis "endstream" folgt, sonst bis vor "endstream" ohne den Zeilenumbruch davor.
// Abbruch, wenn kein Bild im PDF steht, wenn kein Bild DCTDecode allein traegt (etwa FlateDecode oder eine Kette von
// Filtern), wenn "endstream" fehlt oder wenn das JPEG nicht mit FFD8 beginnt und mit FFD9 endet.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

// Rueckgabe von getBinaryDataBuffer -> Buffer (auch in serialisierter Form { type: 'Buffer', data })
function scanAlsBuffer(roh) {
  return Buffer.isBuffer(roh) ? roh : Buffer.from(roh && roh.type === 'Buffer' ? roh.data : roh);
}

// PDF als Buffer -> { daten: Buffer des JPEG, bilder: Bilder im PDF, jpeg: Bilder mit DCTDecode }
function scanJpeg(pdf) {
  const s = pdf.toString('latin1');
  const bilder = [];
  let pos = 0;
  while ((pos = s.indexOf('stream', pos)) !== -1) {
    if (s.slice(pos - 3, pos) === 'end') { pos += 6; continue; }
    const objPos = s.lastIndexOf('obj', pos);
    const dict = objPos === -1 ? '' : s.slice(objPos + 3, pos);
    let start = pos + 6;
    if (s[start] === '\r' && s[start + 1] === '\n') start += 2;
    else if (s[start] === '\n' || s[start] === '\r') start += 1;
    const l = dict.match(/\/Length\s+(\d+)(\s+\d+\s+R)?/);
    const n = l && !l[2] ? Number(l[1]) : null;
    let ende = s.indexOf('endstream', n === null ? start : start + n);
    if (ende === -1) ende = s.indexOf('endstream', start);
    if (ende === -1) throw new Error('PDF beschaedigt - endstream fehlt nach Byte ' + start);
    pos = ende + 9;
    if (!/\/Subtype\s*\/Image\b/.test(dict)) continue;
    const f = dict.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/);
    const filter = f ? (f[1].match(/\/[A-Za-z0-9]+/g) || []).map((x) => x.slice(1)) : [];
    let daten;
    if (n !== null && /^\s*$/.test(s.slice(start + n, ende))) {
      daten = pdf.subarray(start, start + n);
    } else {
      let e = ende;
      if (s[e - 1] === '\n') e--;
      if (s[e - 1] === '\r') e--;
      daten = pdf.subarray(start, e);
    }
    bilder.push({ filter, daten });
  }
  const jpeg = bilder.filter((b) => b.filter.length === 1 && b.filter[0] === 'DCTDecode');
  if (jpeg.length === 0) {
    if (bilder.length === 0) throw new Error('Kein Bild im PDF gefunden - weder Textebene noch eingebettetes Bild');
    const filter = [...new Set(bilder.map((b) => b.filter.join('+') || 'ohne'))].join(', ');
    throw new Error('Kein JPEG im PDF - Bildfilter ' + filter + ', unterstuetzt ist nur DCTDecode');
  }
  const daten = jpeg[0].daten;
  const k = daten.length;
  if (!(k > 4 && daten[0] === 0xff && daten[1] === 0xd8 && daten[k - 2] === 0xff && daten[k - 1] === 0xd9)) {
    throw new Error('JPEG unvollstaendig - Anfang FFD8 oder Ende FFD9 fehlt');
  }
  return { daten, bilder: bilder.length, jpeg: jpeg.length };
}

// Name des PDF -> Name des JPEG
function scanJpegName(pdfName) {
  return String(pdfName).replace(/\.pdf$/i, '') + '.jpg';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { scanAlsBuffer, scanJpeg, scanJpegName };
}
