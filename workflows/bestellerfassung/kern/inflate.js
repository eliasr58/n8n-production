// Bestellerfassung, Kernlogik: Deflate entpacken (RFC 1951), auch in der ZLIB-Huelle (RFC 1950), ohne Bibliothek
// (seit 08.12.2026). Der Code-Node darf zlib nicht laden (NODE_FUNCTION_ALLOW_BUILTIN=crypto, gemessen 07.12.2026);
// gebraucht wird das fuer XLSX-Artikellisten (ZIP mit Deflate) und fuer Farbtabellen von Flate-Bildern im PDF.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Unterstuetzt alle drei Blockarten (gespeichert, feste und
// dynamische Huffman-Codes); ZLIB mit Pruefung von Kopf und Adler-32, ohne voreingestelltes Woerterbuch.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var IF_LAENGE_BASIS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163,
  195, 227, 258];
var IF_LAENGE_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
var IF_ABSTAND_BASIS = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577];
var IF_ABSTAND_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
var IF_CL_REIHE = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

// Codelaengen -> kanonischer Huffman-Code { zaehl: Codes je Laenge, sym: Symbole nach Code sortiert }
function ifHuffman(laengen) {
  const zaehl = new Uint16Array(16);
  for (const l of laengen) zaehl[l]++;
  zaehl[0] = 0;
  const ab = new Uint16Array(16);
  for (let i = 1; i < 16; i++) ab[i] = ab[i - 1] + zaehl[i - 1];
  const sym = new Uint16Array(laengen.length);
  for (let i = 0; i < laengen.length; i++) if (laengen[i]) sym[ab[laengen[i]]++] = i;
  return { zaehl, sym };
}

var IF_FEST = (function () {
  const l = new Array(288);
  for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
  return { lit: ifHuffman(l), abst: ifHuffman(new Array(30).fill(5)) };
})();

// Bitleser: niedrigstes Bit zuerst
function ifBits(z, n) {
  while (z.anzahl < n) {
    if (z.pos >= z.daten.length) throw new Error('Deflate-Daten zu kurz');
    z.puffer |= z.daten[z.pos++] << z.anzahl;
    z.anzahl += 8;
  }
  const wert = z.puffer & ((1 << n) - 1);
  z.puffer >>>= n;
  z.anzahl -= n;
  return wert;
}

function ifSymbol(z, h) {
  let code = 0;
  let erster = 0;
  let index = 0;
  for (let laenge = 1; laenge < 16; laenge++) {
    code |= ifBits(z, 1);
    const anzahl = h.zaehl[laenge];
    if (code - anzahl < erster) return h.sym[index + (code - erster)];
    index += anzahl;
    erster = (erster + anzahl) << 1;
    code <<= 1;
  }
  throw new Error('Deflate-Daten beschaedigt - ungueltiger Code');
}

// Rohes Deflate ab Byte start -> { daten: Buffer, ende: Byte nach dem letzten Block }
function ifInflate(eingang, start) {
  const z = { daten: eingang, pos: start || 0, puffer: 0, anzahl: 0 };
  let aus = new Uint8Array(Math.max(1024, eingang.length * 4));
  let n = 0;
  const platz = (k) => {
    if (n + k <= aus.length) return;
    let neu = aus.length * 2;
    while (neu < n + k) neu *= 2;
    const b = new Uint8Array(neu);
    b.set(aus.subarray(0, n));
    aus = b;
  };
  let letzter = 0;
  while (!letzter) {
    letzter = ifBits(z, 1);
    const art = ifBits(z, 2);
    if (art === 0) {
      z.puffer = 0;
      z.anzahl = 0;
      if (z.pos + 4 > z.daten.length) throw new Error('Deflate-Daten zu kurz');
      const len = z.daten[z.pos] | (z.daten[z.pos + 1] << 8);
      const nlen = z.daten[z.pos + 2] | (z.daten[z.pos + 3] << 8);
      if ((len ^ 0xffff) !== nlen) throw new Error('Deflate-Daten beschaedigt - gespeicherter Block');
      z.pos += 4;
      if (z.pos + len > z.daten.length) throw new Error('Deflate-Daten zu kurz');
      platz(len);
      aus.set(z.daten.subarray(z.pos, z.pos + len), n);
      n += len;
      z.pos += len;
      continue;
    }
    let lit;
    let abst;
    if (art === 1) ({ lit, abst } = IF_FEST);
    else if (art === 2) {
      const hlit = ifBits(z, 5) + 257;
      const hdist = ifBits(z, 5) + 1;
      const hclen = ifBits(z, 4) + 4;
      const cl = new Array(19).fill(0);
      for (let i = 0; i < hclen; i++) cl[IF_CL_REIHE[i]] = ifBits(z, 3);
      const clCode = ifHuffman(cl);
      const laengen = [];
      while (laengen.length < hlit + hdist) {
        const s = ifSymbol(z, clCode);
        if (s < 16) laengen.push(s);
        else if (s === 16) {
          if (!laengen.length) throw new Error('Deflate-Daten beschaedigt - Wiederholung ohne Vorgaenger');
          const v = laengen[laengen.length - 1];
          for (let k = ifBits(z, 2) + 3; k > 0; k--) laengen.push(v);
        } else if (s === 17) for (let k = ifBits(z, 3) + 3; k > 0; k--) laengen.push(0);
        else for (let k = ifBits(z, 7) + 11; k > 0; k--) laengen.push(0);
      }
      if (laengen.length > hlit + hdist) throw new Error('Deflate-Daten beschaedigt - zu viele Codelaengen');
      lit = ifHuffman(laengen.slice(0, hlit));
      abst = ifHuffman(laengen.slice(hlit));
    } else throw new Error('Deflate-Daten beschaedigt - Blockart 3');
    for (;;) {
      const s = ifSymbol(z, lit);
      if (s < 256) { platz(1); aus[n++] = s; continue; }
      if (s === 256) break;
      const i = s - 257;
      if (i >= 29) throw new Error('Deflate-Daten beschaedigt - Laengencode');
      const laenge = IF_LAENGE_BASIS[i] + ifBits(z, IF_LAENGE_EXTRA[i]);
      const d = ifSymbol(z, abst);
      if (d >= 30) throw new Error('Deflate-Daten beschaedigt - Abstandscode');
      const abstand = IF_ABSTAND_BASIS[d] + ifBits(z, IF_ABSTAND_EXTRA[d]);
      if (abstand > n) throw new Error('Deflate-Daten beschaedigt - Abstand vor dem Anfang');
      platz(laenge);
      for (let k = 0; k < laenge; k++, n++) aus[n] = aus[n - abstand];
    }
  }
  return { daten: Buffer.from(aus.buffer, aus.byteOffset, n), ende: z.pos };
}

function ifAdler32(b) {
  let a = 1;
  let c = 0;
  for (let i = 0; i < b.length; i++) {
    a = (a + b[i]) % 65521;
    c = (c + a) % 65521;
  }
  return ((c << 16) | a) >>> 0;
}

// ZLIB-Strom -> Buffer (Kopf und Adler-32 geprueft)
function ifZlib(eingang) {
  if (eingang.length < 6) throw new Error('ZLIB-Daten zu kurz');
  const cmf = eingang[0];
  const flg = eingang[1];
  if ((cmf & 0x0f) !== 8 || ((cmf << 8) | flg) % 31 !== 0) throw new Error('kein ZLIB-Kopf');
  if (flg & 0x20) throw new Error('ZLIB mit voreingestelltem Woerterbuch wird nicht unterstuetzt');
  const { daten, ende } = ifInflate(eingang, 2);
  if (ende + 4 <= eingang.length) {
    const soll = ((eingang[ende] << 24) | (eingang[ende + 1] << 16) | (eingang[ende + 2] << 8) | eingang[ende + 3]) >>> 0;
    if (soll !== ifAdler32(daten)) throw new Error('ZLIB-Pruefsumme falsch');
  }
  return daten;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ifHuffman, ifInflate, ifAdler32, ifZlib };
}
