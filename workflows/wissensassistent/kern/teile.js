// Wissensassistent, Kernlogik: mehrteilige Fragen in Teile zerlegen - nur fuer die Suche. Die Anfrage an Claude enthaelt
// immer die Originalfrage (abFrage); die Teile entscheiden nur, welche Stuecke gesucht und geliefert werden.
//
// Seit 15.12.2026 (Ausbau V2, Sitzung G, Runde 4). Braucht kennung.js (keLies) und system.js (SY_MODELL, SY_MARKE): im selben
// Code-Node davor (n8n) oder unter Node per require.
//
// Z1, feste Regel im Code (teTeile):
//   1. Saetze: getrennt nach ? ! ; und nach einem Punkt vor einem Grossbuchstaben, wenn davor ein Wort mit mindestens zwei
//      Kleinbuchstaben am Ende (nicht aus TE_ABKUERZUNG) oder mindestens drei Ziffern stehen (LR-DZ 630, nicht "3."). Ein Satz, der mit ? endet, ist ein Fragesatz; die uebrigen Saetze sind die Lage.
//   2. Fragesaetze werden an einem Bindewort (TE_BINDEWORT, mit oder ohne Komma davor) geteilt, wenn danach ein neuer Fragesatz
//      beginnt: ein Fragewort (TE_FRAGEWORT), bis zu zwei Praepositionen und ein Fragewort, oder ein Verb aus TE_VERB.
//      Ein Bindewort am Satzanfang faellt weg.
//   3. Ein Teil mit weniger als zwei Woertern geht an den Teil davor; mehr als TE_MAX_TEILE Teile: der Rest geht an den letzten.
//   4. Die Lage (alle Saetze ohne ?) steht vor jedem Teil.
//   Ergebnis: Liste der Teile; ein Element heisst: nicht zerlegt (die Frage selbst).
// Z2, mit Modell (teAnfrage, tePruefe): nur wenn teTeile mindestens zwei Teile liefert. Ein Aufruf mit festem Systemtext TE_SYSTEM;
//   tePruefe nimmt die Ausgabe nur an, wenn sie die Form haelt (2 bis TE_MAX_TEILE Zeilen, je TE_MIN_ZEICHEN bis TE_MAX_ZEICHEN
//   Zeichen, Fragezeichen am Ende, keine Aufzaehlungszeichen, nicht die Marke) und keine Kennung (keLies) und keine Ziffernfolge
//   nennt, die nicht in der Frage steht. Sonst null: abFrage geht den Weg von R+.

if (typeof keLies === 'undefined' && typeof require === 'function') {
  var { keLies } = require('./kennung.js');
  var { SY_MODELL, SY_MARKE } = require('./system.js');
}

var TE_MAX_TEILE = 3;
var TE_MIN_ZEICHEN = 5;
var TE_MAX_ZEICHEN = 300;
var TE_MAX_TOKEN = 1000;
var TE_BINDEWORT = ['und', 'sowie', 'außerdem', 'oder'];
var TE_FRAGEWORT = ['wie', 'was', 'wann', 'wo', 'wer', 'wen', 'wem', 'wessen', 'welche', 'welcher', 'welches', 'welchem', 'welchen',
  'wieviel', 'wieviele', 'wofür', 'wozu', 'womit', 'woran', 'worauf', 'wohin', 'woher', 'warum', 'weshalb', 'wieso', 'ob'];
var TE_PRAEPOSITION = ['ab', 'an', 'auf', 'aus', 'bei', 'bis', 'für', 'in', 'mit', 'nach', 'seit', 'über', 'um', 'unter', 'von', 'vor', 'zu'];
var TE_VERB = ['gibt', 'gilt', 'muss', 'müssen', 'darf', 'dürfen', 'kann', 'können', 'soll', 'sollen', 'bekomme', 'bekommt',
  'brauche', 'braucht', 'ist', 'sind', 'wird', 'werden', 'hat', 'haben', 'habe', 'kommt', 'geht', 'zahlt', 'zahlen', 'steht',
  'läuft', 'bleibt', 'reicht', 'dauert', 'kostet', 'zählt', 'fällt', 'übernimmt', 'übernehmen', 'bezahlt', 'erstattet'];
var TE_ABKUERZUNG = ['bzw', 'ca', 'evtl', 'ggf', 'inkl', 'usw', 'vgl', 'zzgl', 'max', 'min', 'etc', 'abs', 'nr'];
var TE_SYSTEM = [
  'Du zerlegst eine Frage von Beschäftigten der Lindachried Maschinenbau GmbH in eigenständige Teilfragen für eine Suche in Dokumenten.',
  'Regeln:',
  '1. Schreibe jede Teilfrage in eine eigene Zeile, höchstens ' + TE_MAX_TEILE + ' Zeilen, ohne Nummern, Striche oder sonstigen Text.',
  '2. Jede Teilfrage muss ohne die anderen verständlich sein: Ersetze Pronomen und Verweise (sie, er, es, das, dafür, dort) durch das Gemeinte aus der Frage und übernimm die nötigen Umstände (Maschine, Standort, Personengruppe).',
  '3. Verwende nur Angaben aus der Frage. Füge keine Namen, Bezeichnungen oder Zahlen hinzu und beantworte nichts.',
  '4. Jede Teilfrage endet mit einem Fragezeichen.',
  '5. Enthält die Frage nur eine Frage, gib sie unverändert in einer Zeile zurück.',
].join('\n');

function teWoerter(s) {
  return s.split(/\s+/).filter((w) => /[0-9A-Za-zÄÖÜäöüß]/.test(w));
}

// Text -> Saetze (mit ihrem Satzzeichen)
function teSaetze(text) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  const aus = [];
  let start = 0;
  const re = /([.?!;])\s+(?=\S)/g;
  let m;
  while ((m = re.exec(t)) !== null) {
    const ende = m.index + 1;
    if (m[1] === '.') {
      const vorher = t.slice(start, m.index);
      const wort = (/(\S+)$/.exec(vorher) || ['', ''])[1];
      const danach = t.slice(re.lastIndex, re.lastIndex + 1);
      const satzende = (/[a-zäöüß]{2}$/.test(wort) && !TE_ABKUERZUNG.includes(wort.toLowerCase().replace(/^[^a-zäöüß]+/, '')))
        || /\d{3,}$/.test(wort);
      if (!satzende || !/[A-ZÄÖÜ]/.test(danach)) continue;
    }
    aus.push(t.slice(start, ende).trim());
    start = re.lastIndex;
  }
  if (start < t.length) aus.push(t.slice(start).trim());
  return aus.filter(Boolean);
}

// Beginnt hier (nach einem Bindewort) ein neuer Fragesatz?
function teNeueFrage(rest) {
  const w = rest.toLowerCase().split(/[\s,]+/).filter(Boolean).map((x) => x.replace(/[^a-zäöüß]/g, ''));
  let i = 0;
  while (i < 2 && TE_PRAEPOSITION.includes(w[i])) i++;
  if (TE_FRAGEWORT.includes(w[i])) return true;
  return i === 0 && TE_VERB.includes(w[0]);
}

// Fragesatz -> Teile an Bindewoertern
function teAmBindewort(satz) {
  const s = satz.replace(new RegExp('^(' + TE_BINDEWORT.join('|') + ')\\s+', 'i'), '');
  const re = new RegExp('(?:,\\s*|\\s+)(' + TE_BINDEWORT.join('|') + ')\\s+', 'gi');
  const teile = [];
  let start = 0;
  let m;
  while ((m = re.exec(s)) !== null) {
    if (!teNeueFrage(s.slice(re.lastIndex))) continue;
    teile.push(s.slice(start, m.index));
    start = re.lastIndex;
  }
  teile.push(s.slice(start));
  return teile.map((x) => x.replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '')).filter(Boolean);
}

// Z1: Frage -> Teile (Liste; ein Element = nicht zerlegt)
function teTeile(frage) {
  const f = typeof frage === 'string' ? frage.trim() : '';
  if (!f) return [f];
  const saetze = teSaetze(f);
  const lage = saetze.filter((s) => !s.endsWith('?'));
  let teile = [];
  for (const s of saetze.filter((x) => x.endsWith('?'))) {
    for (const t of teAmBindewort(s)) {
      if (teile.length && teWoerter(t).length < 2) teile[teile.length - 1] += ' ' + t;
      else teile.push(t);
    }
  }
  if (teile.length < 2) return [f];
  if (teile.length > TE_MAX_TEILE) teile = teile.slice(0, TE_MAX_TEILE - 1).concat(teile.slice(TE_MAX_TEILE - 1).join(' '));
  const vor = lage.length ? lage.join(' ') + ' ' : '';
  return teile.map((t) => vor + t);
}

// Z2: Frage -> Rumpf fuer POST /v1/messages (gleiches Modell und gleicher Effort wie die Antwort, kleine Ausgabe)
function teAnfrage(frage) {
  return { model: SY_MODELL, max_tokens: TE_MAX_TOKEN, output_config: { effort: 'low' }, system: TE_SYSTEM,
    messages: [{ role: 'user', content: 'Frage: ' + String(frage) }] };
}

function teZiffern(s) {
  return String(s).match(/\d+/g) || [];
}

// Z2: Ausgabe des Modells und Frage -> { ok, teile, grund }; grund 'leer' | 'anzahl' | 'form' | 'laenge' | 'kennung' | 'zahl'
function tePruefe(text, frage) {
  const t = typeof text === 'string' ? text : '';
  if (!t.trim()) return { ok: false, teile: null, grund: 'leer' };
  const zeilen = t.split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
  if (zeilen.length < 2 || zeilen.length > TE_MAX_TEILE) return { ok: false, teile: null, grund: 'anzahl' };
  if (zeilen.some((z) => !z.endsWith('?') || /^([-*•]|\d+[.)])\s*/.test(z) || z.includes(SY_MARKE))) return { ok: false, teile: null, grund: 'form' };
  if (zeilen.some((z) => [...z].length < TE_MIN_ZEICHEN || [...z].length > TE_MAX_ZEICHEN)) return { ok: false, teile: null, grund: 'laenge' };
  const kf = new Set(keLies(frage).map((k) => k.kennung));
  if (zeilen.some((z) => keLies(z).some((k) => !kf.has(k.kennung)))) return { ok: false, teile: null, grund: 'kennung' };
  const zf = new Set(teZiffern(frage));
  if (zeilen.some((z) => teZiffern(z).some((x) => !zf.has(x)))) return { ok: false, teile: null, grund: 'zahl' };
  return { ok: true, teile: zeilen, grund: null };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TE_MAX_TEILE, TE_MIN_ZEICHEN, TE_MAX_ZEICHEN, TE_MAX_TOKEN, TE_BINDEWORT, TE_FRAGEWORT, TE_PRAEPOSITION, TE_VERB,
    TE_ABKUERZUNG, TE_SYSTEM, teSaetze, teTeile, teAnfrage, tePruefe };
}
