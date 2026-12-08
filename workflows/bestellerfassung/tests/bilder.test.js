'use strict';
// bilder.js: alle Bilder eines gescannten PDF in Seitenfolge, CCITT als TIFF, Meldung bei nicht lesbaren Formaten.
// Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const bd = require('../kern/bilder.js');
const sc = require('../kern/scan.js');
const { JPEG, latin1, objekt, pdf, beispiel } = require('./hilfen.js');

const jpeg = (n) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, n, 0xff, 0xd9]);
const bildObj = (nr, filter, daten, extra = '') =>
  objekt(nr, '/Type /XObject /Subtype /Image /Width 10 /Height 20 /BitsPerComponent 8 ' + filter + ' ' + extra, daten);
const roh = (nr, text) => latin1(nr + ' 0 obj\n' + text + '\nendobj\n');

// Zwei Seiten; die Bilder stehen in umgekehrter Objektreihenfolge auf den Seiten (Seite 1 -> Objekt 9, Seite 2 -> Objekt 8)
function zweiSeiten() {
  return pdf(
    roh(1, '<< /Type /Catalog /Pages 2 0 R >>'),
    roh(2, '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /Resources << /ProcSet [/PDF] >> >>'),
    roh(3, '<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 9 0 R >> >> >>'),
    roh(4, '<< /Type /Page /Parent 2 0 R /Resources 5 0 R >>'),
    roh(5, '<< /XObject << /Im0 8 0 R /Im1 9 0 R >> >>'),
    bildObj(8, '/Filter /DCTDecode', jpeg(2)),
    bildObj(9, '/Filter /DCTDecode', jpeg(1)),
  );
}

test('alle Bilder in Seitenfolge, nicht in Objektfolge; ein Bild auf zwei Seiten zaehlt einmal', () => {
  const b = bd.bdBilder(zweiSeiten());
  assert.equal(b.reihenfolge, 'seiten');
  assert.equal(b.seiten, 2);
  assert.deepEqual(b.bilder.map((x) => [x.nr, x.art, x.daten[4]]), [[9, 'jpeg', 1], [8, 'jpeg', 2]]);
  assert.deepEqual(b.nicht, []);
  assert.equal(bd.bdMeldung(b), null);
});

test('ohne lesbaren Seitenbaum: Reihenfolge der Objektnummern', () => {
  const b = bd.bdBilder(pdf(bildObj(7, '/Filter /DCTDecode', jpeg(7)), bildObj(3, '/Filter /DCTDecode', jpeg(3))));
  assert.equal(b.reihenfolge, 'objekte');
  assert.equal(b.seiten, null);
  assert.deepEqual(b.bilder.map((x) => x.nr), [3, 7]);
});

test('Masken (/SMask, /Mask) zaehlen nicht als Bild', () => {
  const b = bd.bdBilder(pdf(bildObj(3, '/Filter /DCTDecode /SMask 4 0 R', JPEG), bildObj(4, '/Filter /FlateDecode', Buffer.from([1, 2]))));
  assert.deepEqual(b.bilder.map((x) => x.nr), [3]);
  assert.deepEqual(b.nicht, []);
});

test('Beispiel-Scan: ein Bild, dieselben Bytes wie scan.js', () => {
  const p = beispiel('bestellung-scan.pdf');
  const b = bd.bdBilder(p);
  assert.equal(b.bilder.length, 1);
  assert.equal(b.bilder[0].art, 'jpeg');
  assert.ok(b.bilder[0].daten.equals(sc.scanJpeg(p).daten));
});

test('CCITT Group 4: TIFF mit derselben Kodierung, Breite, Hoehe, Photometrie nach BlackIs1 und Decode', () => {
  const daten = Buffer.from([0x26, 0xa0, 0x00, 0x10]);
  const p = (dp, extra = '') => pdf(objekt(3, '/Type /XObject /Subtype /Image /Width 1241 /Height 1754 /BitsPerComponent 1 ' +
    '/Filter [/CCITTFaxDecode] /DecodeParms [<< ' + dp + ' >>] ' + extra, daten));
  const t = bd.bdBilder(p('/K -1 /BlackIs1 true /Columns 1241 /Rows 1754')).bilder[0];
  assert.equal(t.art, 'tiff');
  const d = t.daten;
  assert.equal(d.toString('latin1', 0, 2), 'II');
  assert.equal(d.readUInt16LE(2), 42);
  const ifd = d.readUInt32LE(4);
  const tags = {};
  for (let i = 0; i < d.readUInt16LE(ifd); i++) {
    const o = ifd + 2 + i * 12;
    const typ = d.readUInt16LE(o + 2);
    tags[d.readUInt16LE(o)] = typ === 3 ? d.readUInt16LE(o + 8) : d.readUInt32LE(o + 8);
  }
  assert.equal(tags[256], 1241);
  assert.equal(tags[257], 1754);
  assert.equal(tags[259], 4, 'Group 4 bei K < 0');
  assert.equal(tags[262], 1, 'BlackIs1 true: schwarze Laeufe sind im PDF weiss');
  assert.equal(tags[279], daten.length);
  assert.ok(d.subarray(tags[273], tags[273] + tags[279]).equals(daten), 'Daten unveraendert');
  const photometrie = (dp, extra) => {
    const x = bd.bdBilder(p(dp, extra)).bilder[0].daten;
    const o = x.readUInt32LE(4);
    for (let i = 0; i < x.readUInt16LE(o); i++) if (x.readUInt16LE(o + 2 + i * 12) === 262) return x.readUInt16LE(o + 2 + i * 12 + 8);
    return null;
  };
  assert.equal(photometrie('/K -1 /Columns 1241'), 0, 'Vorgabe BlackIs1 false');
  assert.equal(photometrie('/K -1 /BlackIs1 true /Columns 1241', '/Decode [1 0]'), 0, 'Decode [1 0] kehrt um');
  const g3 = bd.bdBilder(p('/K 0 /Columns 1728')).bilder[0].daten;
  const o = g3.readUInt32LE(4);
  const g3tags = {};
  for (let i = 0; i < g3.readUInt16LE(o); i++) g3tags[g3.readUInt16LE(o + 2 + i * 12)] = g3.readUInt32LE(o + 2 + i * 12 + 8) & 0xffff;
  assert.equal(g3tags[259], 3, 'Group 3 bei K >= 0');
  assert.equal(g3tags[257], 1754, 'ohne /Rows die Bildhoehe');
  assert.ok(292 in g3tags, 'T4Options');
});

test('nicht lesbare Formate: Meldung fuer den Nutzer, ohne ": "', () => {
  for (const [filter, wort] of [['/JBIG2Decode', 'JBIG2'], ['/JPXDecode', 'JPEG 2000'], ['/FlateDecode', 'Flate'],
    ['[/FlateDecode /DCTDecode]', 'FlateDecode+DCTDecode']]) {
    const b = bd.bdBilder(pdf(bildObj(3, '/Filter ' + filter, Buffer.from([1, 2, 3]))));
    assert.equal(b.bilder.length, 0, filter);
    const m = bd.bdMeldung(b);
    assert.ok(m.startsWith('Beleg nicht lesbar - das Bildformat ') && m.includes(wort), m);
    assert.ok(!m.includes(': '), m);
  }
  assert.equal(bd.bdMeldung(bd.bdBilder(pdf(objekt(3, '/Type /XObject /Subtype /Form', Buffer.from([1]))))),
    'Beleg nicht lesbar - das PDF enthaelt weder Text noch ein Bild.');
});

test('ein unvollstaendiges JPEG ist nicht lesbar; mehr als BD_HOECHSTENS Bilder ergeben eine Meldung', () => {
  const kaputt = bd.bdBilder(pdf(bildObj(3, '/Filter /DCTDecode', Buffer.from([0xff, 0xd8, 1, 2, 3]))));
  assert.equal(kaputt.bilder.length, 0);
  assert.match(bd.bdMeldung(kaputt), /DCTDecode \(unvollstaendig\)/);
  const viele = pdf(...Array.from({ length: bd.BD_HOECHSTENS + 1 }, (_, i) => bildObj(i + 3, '/Filter /DCTDecode', JPEG)));
  assert.match(bd.bdMeldung(bd.bdBilder(viele)), /^Beleg nicht lesbar - 21 Bilder, hoechstens 20/);
});

test('/Length direkt, auch wenn "endstream" in den Daten steht; ohne /Length bis vor endstream', () => {
  const mit = Buffer.concat([Buffer.from([0xff, 0xd8]), latin1('endstream'), Buffer.from([0xff, 0xd9])]);
  assert.ok(bd.bdBilder(pdf(bildObj(3, '/Filter /DCTDecode', mit))).bilder[0].daten.equals(mit));
  const ohne = bd.bdBilder(pdf(objekt(3, '/Type /XObject /Subtype /Image /Filter /DCTDecode', JPEG, { laenge: null })));
  assert.ok(ohne.bilder[0].daten.equals(JPEG));
});

test('Fehlertext ohne ": " (der Code-Node schneidet bis dorthin ab)', () => {
  assert.throws(() => bd.bdBilder(latin1('3 0 obj\n<< /Subtype /Image >>\nstream\nabc')), (e) => !e.message.includes(': '));
});

// FlateDecode (seit 08.12.2026): PNG bei PNG-Predictor, TIFF mit Deflate sonst. Pixel ueber Node-zlib nachgerechnet; dass
// GraphicsMagick im Container dieselben Pixel liest, prueft der Pruefstand des Betriebs.
const zlib = require('node:zlib');
Object.assign(global, require('../kern/inflate.js'));

const pngTeile = (b) => {
  assert.ok(b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
  const teile = {};
  for (let o = 8; o < b.length;) {
    const n = b.readUInt32BE(o);
    const typ = b.toString('latin1', o + 4, o + 8);
    const daten = b.subarray(o + 8, o + 8 + n);
    assert.equal(b.readUInt32BE(o + 8 + n), zlib.crc32(b.subarray(o + 4, o + 8 + n)), 'CRC ' + typ);
    teile[typ] = Buffer.concat([teile[typ] || Buffer.alloc(0), daten]);
    o += 12 + n;
  }
  return teile;
};
const tiffTags = (b) => {
  const o = b.readUInt32LE(4);
  const t = {};
  for (let i = 0; i < b.readUInt16LE(o); i++) {
    const e = o + 2 + i * 12;
    const typ = b.readUInt16LE(e + 2);
    const n = b.readUInt32LE(e + 4);
    const gr = (typ === 3 ? 2 : 4) * n;
    const ab = gr <= 4 ? e + 8 : b.readUInt32LE(e + 8);
    t[b.readUInt16LE(e)] = Array.from({ length: n }, (_, k) => (typ === 3 ? b.readUInt16LE(ab + 2 * k) : b.readUInt32LE(ab + 4 * k)));
  }
  return t;
};
// PNG-Filter rueckgaengig (fuer 8 Bit, bpp Byte je Pixel)
const entfiltern = (roh, zeilenByte, bpp) => {
  const aus = [];
  let vor = Buffer.alloc(zeilenByte);
  for (let o = 0; o < roh.length; o += zeilenByte + 1) {
    const f = roh[o];
    const z = Buffer.from(roh.subarray(o + 1, o + 1 + zeilenByte));
    for (let i = 0; i < zeilenByte; i++) {
      const a = i >= bpp ? z[i - bpp] : 0; const b = vor[i]; const c = i >= bpp ? vor[i - bpp] : 0;
      const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
      z[i] = (z[i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 0xff;
    }
    aus.push(z);
    vor = z;
  }
  return Buffer.concat(aus);
};
const grau = (w, h) => Buffer.from(Array.from({ length: w * h }, (_, i) => (i * 7 + (i % w) * 3) & 0xff));
// PNG-Filter Sub (1) je Zeile, wie ein PDF-Schreiber mit /Predictor 15
const filternSub = (roh, zeilenByte, bpp) => {
  const teile = [];
  for (let o = 0; o < roh.length; o += zeilenByte) {
    const z = roh.subarray(o, o + zeilenByte);
    teile.push(Buffer.from([1]), Buffer.from(z.map((v, i) => (v - (i >= bpp ? z[i - bpp] : 0)) & 0xff)));
  }
  return Buffer.concat(teile);
};
const bildF = (nr, kopf, daten) => objekt(nr, '/Type /XObject /Subtype /Image ' + kopf, daten);
const flateBild = (nr, kopf, roh) => bildF(nr, '/Filter /FlateDecode ' + kopf, zlib.deflateSync(roh));

test('Flate Grau 8 Bit mit PNG-Predictor 15: PNG mit unveraendertem IDAT, Pixel wie im PDF', () => {
  const px = grau(37, 11);
  const strom = zlib.deflateSync(filternSub(px, 37, 1));
  const b = bd.bdBilder(pdf(bildF(3, '/Filter /FlateDecode /Width 37 /Height 11 /ColorSpace /DeviceGray /BitsPerComponent 8 ' +
    '/DecodeParms << /Predictor 15 /Colors 1 /BitsPerComponent 8 /Columns 37 >>', strom)));
  assert.equal(bd.bdMeldung(b), null);
  assert.equal(b.bilder[0].art, 'png');
  const t = pngTeile(b.bilder[0].daten);
  assert.deepEqual([t.IHDR.readUInt32BE(0), t.IHDR.readUInt32BE(4), t.IHDR[8], t.IHDR[9]], [37, 11, 8, 0]);
  assert.ok(t.IDAT.equals(strom));
  assert.ok(entfiltern(zlib.inflateSync(t.IDAT), 37, 1).equals(px));
});

test('Flate Grau und RGB ohne Predictor: TIFF mit Deflate, Streifen unveraendert; RGB mit drei BitsPerSample', () => {
  const px = grau(20, 9);
  const g = bd.bdBilder(pdf(flateBild(3, '/Width 20 /Height 9 /ColorSpace /DeviceGray /BitsPerComponent 8', px))).bilder[0];
  assert.equal(g.art, 'tiff');
  const tg = tiffTags(g.daten);
  assert.deepEqual([tg[259][0], tg[262][0], tg[258], tg[277][0], tg[256][0], tg[257][0]], [8, 1, [8], 1, 20, 9]);
  assert.ok(zlib.inflateSync(g.daten.subarray(tg[273][0], tg[273][0] + tg[279][0])).equals(px));
  const rgb = Buffer.concat([px, px, px]);
  const r = bd.bdBilder(pdf(flateBild(3, '/Width 20 /Height 9 /ColorSpace /DeviceRGB /BitsPerComponent 8', rgb))).bilder[0];
  const tr = tiffTags(r.daten);
  assert.deepEqual([tr[262][0], tr[258], tr[277][0]], [2, [8, 8, 8], 3]);
  assert.ok(zlib.inflateSync(r.daten.subarray(tr[273][0], tr[273][0] + tr[279][0])).equals(rgb));
});

test('Flate 1 Bit mit /Decode [1 0]: im TIFF WhiteIsZero, im PNG eine umgekehrte Graupalette', () => {
  const roh = Buffer.from([0b10110000, 0b01000000, 0b11110000]);
  const t = bd.bdBilder(pdf(flateBild(3, '/Width 4 /Height 3 /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0]', roh))).bilder[0];
  assert.equal(tiffTags(t.daten)[262][0], 0);
  const n = bd.bdBilder(pdf(flateBild(3, '/Width 4 /Height 3 /ColorSpace /DeviceGray /BitsPerComponent 1', roh))).bilder[0];
  assert.equal(tiffTags(n.daten)[262][0], 1);
  const mitFilter = Buffer.concat([[0, roh[0]], [0, roh[1]], [0, roh[2]]].map((x) => Buffer.from(x)));
  const p = bd.bdBilder(pdf(flateBild(3, '/Width 4 /Height 3 /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0] ' +
    '/DecodeParms << /Predictor 10 /Columns 4 /BitsPerComponent 1 >>', mitFilter))).bilder[0];
  const tp = pngTeile(p.daten);
  assert.deepEqual([tp.IHDR[8], tp.IHDR[9]], [1, 3]);
  assert.deepEqual([...tp.PLTE], [255, 255, 255, 0, 0, 0]);
});

test('Flate indiziert: Farbtabelle als Hex-Text (PNG) und als Flate-Strom per Verweis (TIFF mit ColorMap)', () => {
  const idx = Buffer.from([0, 1, 2, 1, 0, 2]);
  const p = bd.bdBilder(pdf(flateBild(3, '/Width 3 /Height 2 /ColorSpace [/Indexed /DeviceRGB 2 <FF0000 00FF00 0000FF>] ' +
    '/BitsPerComponent 8 /DecodeParms << /Predictor 15 /Columns 3 >>', Buffer.from([0, 0, 1, 2, 0, 1, 0, 2])))).bilder[0];
  const tp = pngTeile(p.daten);
  assert.equal(tp.IHDR[9], 3);
  assert.deepEqual([...tp.PLTE], [255, 0, 0, 0, 255, 0, 0, 0, 255]);
  const tabelle = zlib.deflateSync(Buffer.from([10, 20, 30, 40, 50, 60, 70, 80, 90]));
  const t = bd.bdBilder(pdf(flateBild(3, '/Width 3 /Height 2 /ColorSpace [/Indexed /DeviceRGB 2 4 0 R] /BitsPerComponent 8', idx),
    objekt(4, '/Filter /FlateDecode', tabelle))).bilder[0];
  const tt = tiffTags(t.daten);
  assert.equal(tt[262][0], 3);
  assert.equal(tt[320].length, 3 * 256);
  assert.deepEqual([tt[320][0], tt[320][1], tt[320][2], tt[320][256], tt[320][512 + 2]], [10 * 257, 40 * 257, 70 * 257, 20 * 257, 90 * 257]);
});

test('Flate ICCBased (Verweis, N 3) ist RGB; Bildmaske ist 1 Bit Grau; TIFF-Predictor 2 bei 8 Bit', () => {
  const rgb = bd.bdBilder(pdf(flateBild(3, '/Width 2 /Height 1 /ColorSpace 5 0 R /BitsPerComponent 8', Buffer.from([1, 2, 3, 4, 5, 6])),
    roh(5, '[/ICCBased 6 0 R]'), objekt(6, '/N 3', Buffer.from('icc')))).bilder[0];
  assert.equal(tiffTags(rgb.daten)[262][0], 2);
  const m = bd.bdBilder(pdf(flateBild(3, '/Width 8 /Height 1 /ImageMask true', Buffer.from([0x0f])))).bilder[0];
  assert.deepEqual([tiffTags(m.daten)[258][0], tiffTags(m.daten)[262][0]], [1, 1]);
  const p2 = bd.bdBilder(pdf(flateBild(3, '/Width 4 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /DecodeParms << /Predictor 2 /Columns 4 >>',
    Buffer.from([10, 1, 1, 1])))).bilder[0];
  assert.equal(tiffTags(p2.daten)[317][0], 2);
});

test('Flate nicht lesbar: CMYK, 1 Bit mit Predictor 2, 16 Bit ohne PNG-Predictor, Predictor passt nicht - Meldung nennt den Grund', () => {
  for (const [kopf, wort] of [['/Width 2 /Height 1 /ColorSpace /DeviceCMYK /BitsPerComponent 8', 'Flate (CMYK)'],
    ['/Width 8 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 1 /DecodeParms << /Predictor 2 /Columns 8 /BitsPerComponent 1 >>', 'Predictor 2 mit 1 Bit'],
    ['/Width 2 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 16', '16 Bit ohne PNG-Predictor'],
    ['/Width 2 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /DecodeParms << /Predictor 15 /Columns 3 >>', 'Predictor-Angaben passen nicht']]) {
    const b = bd.bdBilder(pdf(flateBild(3, kopf, Buffer.from([1, 2, 3, 4]))));
    assert.equal(b.bilder.length, 0, kopf);
    const m = bd.bdMeldung(b);
    assert.ok(m.includes(wort) && !m.includes(': '), m);
  }
});
