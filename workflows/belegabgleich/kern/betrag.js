// Belegabgleich, Kernlogik: Betraege exakt rechnen - Brueche aus ganzen Zahlen (BigInt), nie Gleitkomma.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Ein Betrag ist { z, n }: Zaehler z und Nenner n > 0, beide
// BigInt, gekuerzt. Eingelesen wird nur aus Text: Werte aus der Bestellung im deutschen Format ("1.234,56", "0,0340"),
// Zahlen aus der JSON-Antwort von Claude ueber ihre kuerzeste Textform (String(0.034) = "0.034"), nie ueber eine
// Rechnung mit Gleitkomma. Gerechnet wird mit Bruechen, also ohne Rest auch beim Teilen (Preis je 100, Rabatt);
// gerundet wird erst am Ende, auf ganze Cent, kaufmaennisch (ein halber Cent weg von null).
// Einzelpreise haben im Bestand bis zu vier Nachkommastellen (0,0340 EUR je Stueck) - ganze Cent reichen dafuer nicht,
// Summen werden in ganzen Cent verglichen.

function btGgt(a, b) {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) { const r = x % y; x = y; y = r; }
  return x;
}

function btNeu(z, n) {
  if (n === 0n) throw new Error('Betrag mit Nenner 0');
  if (n < 0n) { z = -z; n = -n; }
  const g = btGgt(z, n) || 1n;
  return { z: z / g, n: n / g };
}

// "123", "-1.5", "0.034", "1e-7", "2.5E3" (Punkt als Dezimalzeichen) -> Betrag, sonst null
function btAusDezimal(s) {
  const m = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(String(s).trim());
  if (!m) return null;
  const nach = m[3] || '';
  let z = BigInt(m[2] + nach);
  let n = 10n ** BigInt(nach.length);
  const e = m[4] ? Number(m[4]) : 0;
  if (Math.abs(e) > 30) return null;
  if (e > 0) z *= 10n ** BigInt(e);
  if (e < 0) n *= 10n ** BigInt(-e);
  return btNeu(m[1] === '-' ? -z : z, n);
}

// Zahl aus JSON -> Betrag ueber die kuerzeste Textform; keine Zahl oder nicht endlich -> null
function btAusZahl(v) {
  return typeof v === 'number' && Number.isFinite(v) ? btAusDezimal(String(v)) : null;
}

// deutsches Format: "1.234,56", "0,0340", "12" -> Betrag, sonst null. Tausenderpunkte nur in Dreiergruppen.
function btAusDe(s) {
  const t = String(s ?? '').trim();
  if (!/^[+-]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(t)) return null;
  return btAusDezimal(t.replace(/\./g, '').replace(',', '.'));
}

function btAusGanz(i) {
  return btNeu(BigInt(i), 1n);
}

function btPlus(a, b) { return btNeu(a.z * b.n + b.z * a.n, a.n * b.n); }
function btMinus(a, b) { return btNeu(a.z * b.n - b.z * a.n, a.n * b.n); }
function btMal(a, b) { return btNeu(a.z * b.z, a.n * b.n); }
function btTeile(a, b) {
  if (b.z === 0n) throw new Error('Teilen durch 0');
  return btNeu(a.z * b.n, a.n * b.z);
}

// -1, 0, 1
function btVergleich(a, b) {
  const l = a.z * b.n;
  const r = b.z * a.n;
  return l < r ? -1 : l > r ? 1 : 0;
}

function btBetrag(a) { return a.z < 0n ? btNeu(-a.z, a.n) : a; }

// auf stellen Nachkommastellen runden, halbe Einheit weg von null -> BigInt in Einheiten von 10^-stellen
function btRunde(a, stellen) {
  const x = a.z * 10n ** BigInt(stellen);
  let q = x / a.n;
  const r = x % a.n;
  const zweiR = (r < 0n ? -r : r) * 2n;
  if (zweiR >= a.n) q += x < 0n ? -1n : 1n;
  return q;
}

function btCent(a) { return btRunde(a, 2); }

// deutsches Format mit genau stellen Nachkommastellen, ohne Tausenderpunkte
function btText(a, stellen) {
  const q = btRunde(a, stellen);
  const neg = q < 0n;
  const s = (neg ? -q : q).toString().padStart(stellen + 1, '0');
  const ganz = stellen ? s.slice(0, -stellen) : s;
  return (neg ? '-' : '') + ganz + (stellen ? ',' + s.slice(-stellen) : '');
}

// ganze Zahl als Text, sonst deutsches Format mit so vielen Stellen wie noetig (hoechstens 6)
function btKurz(a) {
  for (let s = 0; s <= 6; s++) {
    if (btVergleich(btNeu(btRunde(a, s), 10n ** BigInt(s)), a) === 0) return btText(a, s);
  }
  return btText(a, 6);
}

// Abweichung von soll um MEHR als promille Tausendstel? Grenze inklusive: genau 0,5 % (promille 5) ist keine.
// Ohne Teilen: |ist - soll| * 1000 > |soll| * promille.
function btUeber(soll, ist, promille) {
  const d = btBetrag(btMinus(ist, soll));
  return btVergleich(btMal(d, btAusGanz(1000)), btMal(btBetrag(soll), btAusGanz(promille))) > 0;
}

// (ist - soll) / soll in Prozent, zwei Stellen, mit Vorzeichen: "+2,97 %"; soll 0 -> ''
function btProzent(soll, ist) {
  if (soll.z === 0n) return '';
  const p = btMal(btTeile(btMinus(ist, soll), soll), btAusGanz(100));
  const t = btText(p, 2);
  return (t.startsWith('-') ? t : '+' + t) + ' %';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { btNeu, btAusDezimal, btAusZahl, btAusDe, btAusGanz, btPlus, btMinus, btMal, btTeile, btVergleich,
    btBetrag, btRunde, btCent, btText, btKurz, btUeber, btProzent };
}
