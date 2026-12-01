'use strict';
// scan.js: das JPEG (DCTDecode) aus einem Bild-PDF loesen. PDFs von Hand gebaut (hilfen.js), dazu der Beispiel-Scan.
const test = require('node:test');
const assert = require('node:assert/strict');
const sc = require('../kern/scan.js');
const { JPEG, latin1, objekt, bild, pdf, beispiel } = require('./hilfen.js');

const KEIN_BILD = 'Kein Bild im PDF gefunden - weder Textebene noch eingebettetes Bild';
const UNVOLLSTAENDIG = 'JPEG unvollstaendig - Anfang FFD8 oder Ende FFD9 fehlt';

test('Beispiel-Scan: ein Bild, ein JPEG, Anfang FFD8, Ende FFD9', () => {
  const s = sc.scanJpeg(beispiel('bestellung-scan.pdf'));
  assert.equal(s.bilder, 1);
  assert.equal(s.jpeg, 1);
  assert.equal(s.daten.length, 221178);
  assert.deepEqual([...s.daten.subarray(0, 2)], [0xff, 0xd8]);
  assert.deepEqual([...s.daten.subarray(-2)], [0xff, 0xd9]);
});

test('Text-PDF ohne Bild: Abbruch "Kein Bild"', () => {
  assert.throws(() => sc.scanJpeg(beispiel('bestellung-text.pdf')), { message: KEIN_BILD });
});

test('liefert genau die Bytes des JPEG, mit /Length', () => {
  const s = sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', JPEG)));
  assert.deepEqual(s.daten, JPEG);
  assert.deepEqual([s.bilder, s.jpeg], [1, 1]);
});

test('/Length gilt auch, wenn "endstream" in den Bilddaten vorkommt', () => {
  const daten = Buffer.concat([JPEG.subarray(0, 4), latin1('endstream'), JPEG.subarray(4)]);
  assert.deepEqual(sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', daten))).daten, daten);
});

test('ohne /Length, mit indirektem /Length oder zu kurzer Laenge: bis vor "endstream" ohne den Zeilenumbruch', () => {
  for (const [name, laenge] of [['ohne', null], ['indirekt', '7 0 R'], ['zu kurz', 3]]) {
    for (const vorEnde of ['\n', '\r\n', '\r']) {
      const s = sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', JPEG, { laenge, vorEnde })));
      assert.deepEqual(s.daten, JPEG, name + ' ' + JSON.stringify(vorEnde));
    }
  }
});

test('zu lange /Length: liest ueber "endstream" hinaus, das JPEG endet nicht auf FFD9, Abbruch', () => {
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', JPEG, { laenge: 400 }))), { message: UNVOLLSTAENDIG });
});

test('Zeilenumbruch nach "stream": LF, CRLF oder CR gehoert nicht zu den Daten', () => {
  for (const nachStream of ['\n', '\r\n', '\r']) {
    assert.deepEqual(sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', JPEG, { nachStream }))).daten, JPEG, JSON.stringify(nachStream));
  }
});

test('Filter als Feld mit genau einem Eintrag gilt wie /DCTDecode', () => {
  assert.deepEqual(sc.scanJpeg(pdf(bild(1, '/Filter [/DCTDecode]', JPEG))).daten, JPEG);
  assert.deepEqual(sc.scanJpeg(pdf(bild(1, '/Filter[ /DCTDecode ]', JPEG))).daten, JPEG);
});

test('Streams ohne /Subtype /Image zaehlen nicht (Seiteninhalt, Schrift)', () => {
  const s = sc.scanJpeg(pdf(
    objekt(1, '', latin1('q 1 0 0 1 0 0 cm /Im0 Do Q')),
    objekt(2, '/Subtype /Type1C', JPEG),
    bild(3, '/Filter /DCTDecode', JPEG),
  ));
  assert.deepEqual([s.bilder, s.jpeg], [1, 1]);
});

test('mehrere Bilder: das erste mit DCTDecode, gezaehlt werden alle', () => {
  const zweites = Buffer.from([0xff, 0xd8, 0x99, 0x98, 0xff, 0xd9]);
  const s = sc.scanJpeg(pdf(
    bild(1, '/Filter /FlateDecode', latin1('xyz')),
    bild(2, '/Filter /DCTDecode', JPEG),
    bild(3, '/Filter /DCTDecode', zweites),
  ));
  assert.deepEqual(s.daten, JPEG);
  assert.deepEqual([s.bilder, s.jpeg], [3, 2]);
});

test('kein Bild im PDF: Abbruch "Kein Bild"', () => {
  assert.throws(() => sc.scanJpeg(pdf(objekt(1, '', latin1('BT (Text) Tj ET')))), { message: KEIN_BILD });
  assert.throws(() => sc.scanJpeg(latin1('%PDF-1.4\n%%EOF\n')), { message: KEIN_BILD });
  assert.throws(() => sc.scanJpeg(Buffer.alloc(0)), { message: KEIN_BILD });
});

test('nur Bilder ohne DCTDecode: Abbruch mit den gefundenen Filtern', () => {
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '/Filter /FlateDecode', latin1('xyz')))),
    { message: 'Kein JPEG im PDF - Bildfilter FlateDecode, unterstuetzt ist nur DCTDecode' });
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '/Filter /JPXDecode', latin1('xyz')))),
    { message: 'Kein JPEG im PDF - Bildfilter JPXDecode, unterstuetzt ist nur DCTDecode' });
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '', latin1('xyz')))),
    { message: 'Kein JPEG im PDF - Bildfilter ohne, unterstuetzt ist nur DCTDecode' });
});

test('Kette von Filtern mit DCTDecode zaehlt nicht als JPEG', () => {
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '/Filter [/FlateDecode /DCTDecode]', JPEG))),
    { message: 'Kein JPEG im PDF - Bildfilter FlateDecode+DCTDecode, unterstuetzt ist nur DCTDecode' });
});

test('Kette mit DCTDecode an erster Stelle zaehlt auch nicht als JPEG', () => {
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '/Filter [/DCTDecode /FlateDecode]', JPEG))),
    { message: 'Kein JPEG im PDF - Bildfilter DCTDecode+FlateDecode, unterstuetzt ist nur DCTDecode' });
});

test('"endstream" in Bilddaten ohne direkte Laenge beendet das Bild dort; das echte "endstream" danach ist kein neuer Stream', () => {
  const s = sc.scanJpeg(pdf(
    bild(1, '/Filter /FlateDecode', latin1('ab endstream cd'), { laenge: '9 0 R' }),
    bild(2, '/Filter /DCTDecode', JPEG),
  ));
  assert.deepEqual(s.daten, JPEG);
  assert.deepEqual([s.bilder, s.jpeg], [2, 1]);
});

test('mehrere Filterarten: jede einmal, in der Reihenfolge des Auftretens', () => {
  assert.throws(() => sc.scanJpeg(pdf(
    bild(1, '/Filter /FlateDecode', latin1('a')),
    bild(2, '/Filter /CCITTFaxDecode', latin1('b')),
    bild(3, '/Filter /FlateDecode', latin1('c')),
  )), { message: 'Kein JPEG im PDF - Bildfilter FlateDecode, CCITTFaxDecode, unterstuetzt ist nur DCTDecode' });
});

test('"endstream" fehlt: Abbruch mit Byte-Lage', () => {
  const kaputt = latin1('%PDF-1.4\n1 0 obj\n<< /Subtype /Image /Filter /DCTDecode /Length 9 >>\nstream\n\xff\xd8abc');
  const start = kaputt.indexOf('stream') + 7;
  assert.throws(() => sc.scanJpeg(kaputt), { message: 'PDF beschaedigt - endstream fehlt nach Byte ' + start });
});

test('"endstream" fehlt auch in einem Stream ohne Bild: Abbruch', () => {
  assert.throws(() => sc.scanJpeg(latin1('%PDF-1.4\n1 0 obj\n<< /Length 3 >>\nstream\nabc')), /^Error: PDF beschaedigt - endstream fehlt nach Byte \d+$/);
});

test('JPEG ohne FFD9 am Ende oder ohne FFD8 am Anfang: Abbruch', () => {
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', JPEG.subarray(0, -1)))), { message: UNVOLLSTAENDIG });
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', JPEG.subarray(1)))), { message: UNVOLLSTAENDIG });
});

test('JPEG mit 4 Byte oder weniger: Abbruch, auch wenn FFD8 und FFD9 da sind', () => {
  assert.throws(() => sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', Buffer.from([0xff, 0xd8, 0xff, 0xd9])))), { message: UNVOLLSTAENDIG });
  assert.deepEqual(sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', Buffer.from([0xff, 0xd8, 0, 0xff, 0xd9])))).daten.length, 5);
});

test('scanAlsBuffer: Buffer unveraendert, serialisierter Buffer und Uint8Array werden Buffer', () => {
  const b = Buffer.from([1, 2, 3]);
  assert.equal(sc.scanAlsBuffer(b), b);
  assert.deepEqual(sc.scanAlsBuffer({ type: 'Buffer', data: [1, 2, 3] }), b);
  assert.deepEqual(sc.scanAlsBuffer(new Uint8Array([1, 2, 3])), b);
  assert.ok(Buffer.isBuffer(sc.scanAlsBuffer(new Uint8Array([1]))));
});

test('scanJpegName: .pdf wird .jpg, sonst angehaengt', () => {
  assert.equal(sc.scanJpegName('bestellung-scan.pdf'), 'bestellung-scan.jpg');
  assert.equal(sc.scanJpegName('SCAN.PDF'), 'SCAN.jpg');
  assert.equal(sc.scanJpegName('scan'), 'scan.jpg');
  assert.equal(sc.scanJpegName('a.pdf.pdf'), 'a.pdf.jpg');
});

test('Fehlertexte ohne ": " (der Code-Node schneidet bis dorthin ab)', () => {
  const faelle = [
    () => sc.scanJpeg(Buffer.alloc(0)),
    () => sc.scanJpeg(pdf(bild(1, '/Filter /FlateDecode', latin1('a')))),
    () => sc.scanJpeg(latin1('1 0 obj\n<< /Subtype /Image >>\nstream\nabc')),
    () => sc.scanJpeg(pdf(bild(1, '/Filter /DCTDecode', JPEG.subarray(1)))),
  ];
  for (const f of faelle) assert.throws(f, (e) => !e.message.includes(': '));
});
