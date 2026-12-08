'use strict';
// inflate.js gegen Node-zlib: was zlib packt, muss inflate.js genau so auspacken. Alle Daten erfunden oder zufaellig.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const inf = require('../kern/inflate.js');

const proben = () => {
  const text = Buffer.from('Artikelnummer;Bezeichnung;Einheit;Preis\n' +
    Array.from({ length: 3000 }, (_, i) => `VP-${1000 + i};Faltkarton ${i % 7} mm, Größe ${i % 13};Stk;${(i % 97) / 4}`).join('\n'));
  return {
    leer: Buffer.alloc(0),
    einByte: Buffer.from('x'),
    text,
    zufall: crypto.randomBytes(70000),
    wiederholt: Buffer.alloc(200000, 0x41),
    gemischt: Buffer.concat([text, crypto.randomBytes(5000), text]),
  };
};

test('roh: jede Stufe und Strategie von zlib, auch gespeicherte und feste Bloecke', () => {
  for (const [name, b] of Object.entries(proben())) {
    for (const opt of [{ level: 0 }, { level: 1 }, { level: 6 }, { level: 9 }, { level: 9, strategy: zlib.constants.Z_FIXED },
      { level: 9, strategy: zlib.constants.Z_HUFFMAN_ONLY }, { level: 9, strategy: zlib.constants.Z_RLE }]) {
      const gepackt = zlib.deflateRawSync(b, opt);
      const r = inf.ifInflate(gepackt, 0);
      assert.ok(r.daten.equals(b), name + ' ' + JSON.stringify(opt));
      assert.equal(r.ende, gepackt.length, name + ' Ende');
    }
  }
});

test('ZLIB-Huelle: Kopf, Adler-32; Daten nach dem Strom stoeren nicht', () => {
  for (const [name, b] of Object.entries(proben())) {
    const z = zlib.deflateSync(b);
    assert.ok(inf.ifZlib(z).equals(b), name);
    assert.ok(inf.ifZlib(Buffer.concat([z, Buffer.from('\r\n')])).equals(b), name + ' mit Zeilenende dahinter');
    assert.equal(inf.ifAdler32(b), z.readUInt32BE(z.length - 4), name + ' Adler');
  }
});

test('beschaedigte Daten: verstaendlicher Fehler statt falscher Ausgabe, ohne ": "', () => {
  const z = zlib.deflateSync(proben().text);
  const kaputt = Buffer.from(z);
  kaputt[kaputt.length - 1] ^= 0xff;
  assert.throws(() => inf.ifZlib(kaputt), /ZLIB-Pruefsumme falsch/);
  assert.throws(() => inf.ifZlib(z.subarray(0, 40)), /zu kurz|beschaedigt/);
  assert.throws(() => inf.ifZlib(Buffer.from('PK\u0003\u0004xxxx')), /kein ZLIB-Kopf/);
  assert.throws(() => inf.ifInflate(Buffer.from([0x07]), 0), /Blockart 3/);
  for (const re of [/ZLIB-Pruefsumme falsch/, /kein ZLIB-Kopf/]) assert.doesNotMatch(re.source, /: /);
});

test('Ende eines Rohstroms mitten in einem ZIP: ende zeigt hinter den letzten Block', () => {
  const b = proben().text;
  const gepackt = zlib.deflateRawSync(b);
  const umgeben = Buffer.concat([Buffer.from('VORSPANN'), gepackt, Buffer.from('NACHSPANN')]);
  const r = inf.ifInflate(umgeben, 8);
  assert.ok(r.daten.equals(b));
  assert.equal(umgeben.subarray(r.ende).toString(), 'NACHSPANN');
});
