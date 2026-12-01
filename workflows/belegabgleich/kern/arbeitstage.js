// Belegabgleich, Kernlogik: Daten lesen und Arbeitstage zaehlen - Mo bis Fr ohne gesetzliche Feiertage des Bundeslands.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Das Bundesland ist ein Parameter (Kuerzel BW ... TH).
// Bayern: mit Mariae Himmelfahrt (15.08.), ohne Augsburger Friedensfest (nur in Augsburg). Abgebildet sind die Feiertage
// nach dem Stand der Gesetze 2026; fruehere Aenderungen (Reformationstag im Norden seit 2018, Frauentag in Berlin seit
// 2019 und in Mecklenburg-Vorpommern seit 2023, Weltkindertag in Thueringen seit 2019) sind fuer Jahre davor nicht
// beruecksichtigt. Fronleichnam gilt in Sachsen und Thueringen nur oertlich und fehlt dort.
// Abstand zweier Daten = Zahl der Arbeitstage nach dem frueheren bis einschliesslich zum spaeteren Datum.
// Daten werden als 'JJJJ-MM-TT' weitergegeben, ohne Zeitzone (gerechnet in UTC).

var AT_LAENDER = ['BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'];
var AT_MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];

function atZwei(n) { return (n < 10 ? '0' : '') + n; }

function atIso(d) {
  return d.getUTCFullYear() + '-' + atZwei(d.getUTCMonth() + 1) + '-' + atZwei(d.getUTCDate());
}

function atAusIso(iso) {
  const [j, m, t] = iso.split('-').map(Number);
  return new Date(Date.UTC(j, m - 1, t));
}

function atGueltig(j, m, t) {
  const d = new Date(Date.UTC(j, m - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t ? atIso(d) : null;
}

// Ostersonntag (gregorianisch, Gauss/Meeus)
function atOstersonntag(j) {
  const a = j % 19;
  const b = Math.floor(j / 100);
  const c = j % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31);
  const tag = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(j, monat - 1, tag));
}

// Menge der Feiertage eines Jahres als 'JJJJ-MM-TT'; unbekanntes Land bricht ab
function atFeiertage(j, land) {
  if (!AT_LAENDER.includes(land)) throw new Error('Bundesland unbekannt - ' + land);
  const o = atOstersonntag(j);
  const os = (tage) => atIso(new Date(o.getTime() + tage * 86400000));
  const fest = (m, t) => j + '-' + atZwei(m) + '-' + atZwei(t);
  const s = new Set([fest(1, 1), os(-2), os(1), fest(5, 1), os(39), os(50), fest(10, 3), fest(12, 25), fest(12, 26)]);
  const in_ = (liste) => liste.includes(land);
  if (in_(['BW', 'BY', 'ST'])) s.add(fest(1, 6));
  if (in_(['BE', 'MV'])) s.add(fest(3, 8));
  if (in_(['BB'])) { s.add(os(0)); s.add(os(49)); }
  if (in_(['BW', 'BY', 'HE', 'NW', 'RP', 'SL'])) s.add(os(60));
  if (in_(['BY', 'SL'])) s.add(fest(8, 15));
  if (in_(['TH'])) s.add(fest(9, 20));
  if (in_(['BB', 'HB', 'HH', 'MV', 'NI', 'SN', 'ST', 'SH', 'TH'])) s.add(fest(10, 31));
  if (in_(['BW', 'BY', 'NW', 'RP', 'SL'])) s.add(fest(11, 1));
  if (in_(['SN'])) {
    // Buss- und Bettag: Mittwoch vor dem 23. November
    const d = new Date(Date.UTC(j, 10, 22));
    while (d.getUTCDay() !== 3) d.setUTCDate(d.getUTCDate() - 1);
    s.add(atIso(d));
  }
  return s;
}

function atArbeitstag(iso, land) {
  const w = atAusIso(iso).getUTCDay();
  return w !== 0 && w !== 6 && !atFeiertage(Number(iso.slice(0, 4)), land).has(iso);
}

// Arbeitstage nach dem frueheren bis einschliesslich zum spaeteren Datum (Reihenfolge egal); gleiche Daten -> 0
function atAbstand(isoA, isoB, land) {
  const [von, bis] = isoA <= isoB ? [isoA, isoB] : [isoB, isoA];
  let d = atAusIso(von);
  const ende = atAusIso(bis).getTime();
  let n = 0;
  while (d.getTime() < ende) {
    d = new Date(d.getTime() + 86400000);
    if (atArbeitstag(atIso(d), land)) n++;
  }
  return n;
}

// Datum aus Belegtext -> 'JJJJ-MM-TT' oder null. Erkannt: TT.MM.JJJJ, TT.MM.JJ (20JJ), JJJJ-MM-TT, "T. Monat JJJJ",
// auch mit Wochentag davor ("Fr 13.11.2026"). Mehr als ein Datum im Text oder ein unmoegliches Datum -> null.
function atDatum(text) {
  const s = String(text ?? '').trim().toLowerCase();
  if (!s) return null;
  const funde = [];
  let m;
  const r1 = /(?:^|[^\d.])(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?!\d)/g;
  while ((m = r1.exec(s))) funde.push([Number(m[3].length === 2 ? '20' + m[3] : m[3]), Number(m[2]), Number(m[1])]);
  const r2 = /(?:^|\D)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
  while ((m = r2.exec(s))) funde.push([Number(m[1]), Number(m[2]), Number(m[3])]);
  const r3 = new RegExp('(?:^|\\D)(\\d{1,2})\\.\\s*(' + AT_MONATE.join('|') + ')\\s+(\\d{4})(?!\\d)', 'g');
  while ((m = r3.exec(s))) funde.push([Number(m[3]), AT_MONATE.indexOf(m[2]) + 1, Number(m[1])]);
  if (funde.length !== 1) return null;
  return atGueltig(funde[0][0], funde[0][1], funde[0][2]);
}

// 'JJJJ-MM-TT' -> 'TT.MM.JJJJ'
function atDeutsch(iso) {
  return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AT_LAENDER, atIso, atOstersonntag, atFeiertage, atArbeitstag, atAbstand, atDatum, atDeutsch };
}
