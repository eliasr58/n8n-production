// Belegabgleich, Kernlogik: Positionen der Bestellung und der AB einander zuordnen - nie ueber Positionsnummer oder Preis.
//
// Braucht btVergleich aus betrag.js (im Code-Node davor, unter Node per require).
// 1. Exakte Artikelnummer (ohne Leerraum am Rand), wenn sie auf beiden Seiten genau einmal vorkommt.
// 2. Was offen bleibt, ordnet die Ungarische Methode zu (Kosten minimal, unabhaengig von der Reihenfolge). Moeglich ist
//    ein Paar nur bei gleichem Artikelnummer-Kern (nur Buchstaben und Ziffern, Grossbuchstaben) oder bei gleicher
//    Menge und aehnlicher Bezeichnung (mindestens die Haelfte der Woerter des kuerzeren Texts im laengeren).
//    Kosten: Kern verschieden 400, Menge verschieden 200, dazu 0 bis 100 nach Unaehnlichkeit der Bezeichnung.
// Unklar - und damit PRUEFEN statt geraten - ist ein Paar aus Schritt 2, wenn es auch ohne dieses Paar eine gleich gute
// Zuordnung gibt, und jedes Paar mit verschiedenem Kern (Artikelnummer weicht ab). Ohne Partner: fehlt in der AB bzw.
// zusaetzlich in der AB.

if (typeof btVergleich === 'undefined' && typeof require === 'function') {
  var { btVergleich } = require('./betrag.js');
}

var ZU_OHNE = 50000;
var ZU_NIE = 1000000;

function zuKern(nr) {
  return String(nr ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function zuWoerter(text) {
  return new Set(String(text ?? '').toLowerCase().split(/[^a-z0-9äöüß]+/).filter(Boolean));
}

// Anteil der Woerter des kuerzeren Texts, die im laengeren stehen (0 bis 1)
function zuAehnlich(a, b) {
  const x = zuWoerter(a);
  const y = zuWoerter(b);
  if (x.size === 0 || y.size === 0) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.min(x.size, y.size);
}

function zuKosten(b, a) {
  const kern = zuKern(b.artikelnummer) !== '' && zuKern(b.artikelnummer) === zuKern(a.artikelnummer);
  const menge = !!(b.menge && a.menge) && btVergleich(b.menge, a.menge) === 0;
  const sim = zuAehnlich(b.bezeichnung, a.bezeichnung);
  if (!kern && !(menge && sim >= 0.5)) return ZU_NIE;
  return (kern ? 0 : 400) + (menge ? 0 : 200) + Math.round((1 - sim) * 100);
}

// Ungarische Methode fuer eine quadratische Kostenmatrix (ganze Zahlen) -> zeile[i] = Spalte, minimale Summe
function zuUngarisch(k) {
  const n = k.length;
  const INF = Number.MAX_SAFE_INTEGER;
  const u = new Array(n + 1).fill(0);
  const v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0);
  const weg = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(INF);
    const benutzt = new Array(n + 1).fill(false);
    do {
      benutzt[j0] = true;
      const i0 = p[j0];
      let delta = INF;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (benutzt[j]) continue;
        const cur = k[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; weg[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (benutzt[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = weg[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const zeile = new Array(n).fill(-1);
  for (let j = 1; j <= n; j++) if (p[j]) zeile[p[j] - 1] = j - 1;
  return zeile;
}

// Matrix fuer offene Positionen: Zeilen Bestellung, Spalten AB, aufgefuellt mit "ohne Partner"
function zuMatrix(bs, as, verboten) {
  const n = Math.max(bs.length, as.length);
  const k = [];
  for (let i = 0; i < n; i++) {
    k.push([]);
    for (let j = 0; j < n; j++) {
      if (i >= bs.length || j >= as.length) k[i].push(ZU_OHNE);
      else if (verboten && verboten[0] === i && verboten[1] === j) k[i].push(ZU_NIE);
      else k[i].push(Math.min(zuKosten(bs[i], as[j]), ZU_NIE));
    }
  }
  return k;
}

function zuSumme(k, zeile) {
  return zeile.reduce((s, j, i) => s + k[i][j], 0);
}

// -> { paare: [{ b, a, weg }], fehlt: [b], zusatz: [a], unklar: [{ b, a, grund }] }
function zuOrdnen(bestellung, ab) {
  const bs = Array.isArray(bestellung) ? bestellung : [];
  const as = Array.isArray(ab) ? ab : [];
  const aus = { paare: [], fehlt: [], zusatz: [], unklar: [] };
  const zaehl = (liste) => liste.reduce((m, p) => m.set(p.artikelnummer.trim(), (m.get(p.artikelnummer.trim()) || 0) + 1), new Map());
  const zb = zaehl(bs);
  const za = zaehl(as);
  const offenB = [];
  const vergeben = new Set();
  for (const b of bs) {
    const nr = b.artikelnummer.trim();
    const a = nr && zb.get(nr) === 1 && za.get(nr) === 1 ? as.find((x) => x.artikelnummer.trim() === nr) : undefined;
    if (a) { aus.paare.push({ b, a, weg: 'nummer' }); vergeben.add(a); } else offenB.push(b);
  }
  const offenA = as.filter((a) => !vergeben.has(a));
  if (offenB.length && offenA.length) {
    const k = zuMatrix(offenB, offenA);
    const zeile = zuUngarisch(k);
    const summe = zuSumme(k, zeile);
    const belegt = new Set();
    zeile.forEach((j, i) => {
      if (i >= offenB.length || j >= offenA.length || k[i][j] >= ZU_OHNE) return;
      belegt.add(i).add('a' + j);
      const b = offenB[i];
      const a = offenA[j];
      const k2 = zuMatrix(offenB, offenA, [i, j]);
      const anders = zuSumme(k2, zuUngarisch(k2)) === summe;
      if (anders) aus.unklar.push({ b, a, grund: 'mehrere gleich gute Zuordnungen' });
      else if (zuKern(b.artikelnummer) !== zuKern(a.artikelnummer)) aus.unklar.push({ b, a, grund: 'Artikelnummer weicht ab, zugeordnet nur über Menge und Bezeichnung' });
      else aus.paare.push({ b, a, weg: 'kern' });
    });
    offenB.forEach((b, i) => { if (!belegt.has(i)) aus.fehlt.push(b); });
    offenA.forEach((a, j) => { if (!belegt.has('a' + j)) aus.zusatz.push(a); });
  } else {
    aus.fehlt.push(...offenB);
    aus.zusatz.push(...offenA);
  }
  return aus;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { zuKern, zuAehnlich, zuKosten, zuUngarisch, zuOrdnen };
}
