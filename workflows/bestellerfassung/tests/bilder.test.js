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
