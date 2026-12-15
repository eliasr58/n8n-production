// Wissensassistent, Kernlogik: Kennungen aus der Frage lesen (Maschine, Fehler- und Warncode, Teilenummer) und mit den
// Treffern abgleichen. Fester Code, kein Modell.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Seit 15.12.2026 (Ausbau V2, Sitzung B, Kandidat a).
// Feste Muster (KE_MUSTER), nur Grossschreibung wie im Bestand:
//   Maschine     LR-DZ 630, LR-DZ630, LR-DZ (Baureihe ohne Groesse)   -> "LR-DZ 630" bzw. "LR-DZ"
//   Fehlercode   E-704, Warncode W-601                                 -> "E-704", "W-601"
//   Teilenummer  ET-DZ-4410                                            -> "ET-DZ-4410"
// Umgangssprache ("die 400er", "die Bandsaege") ist keine Kennung; dafuer greift nur die Suche.
// Ein Treffer "enthaelt" eine Kennung, wenn sie woertlich in Titel oder Text des Stuecks steht (das, was auch das Modell
// sieht). Baureihe ohne Groesse passt auf jede Groesse der Baureihe ("LR-DZ" steht in "LR-DZ 630"); eine Groesse passt nicht
// auf eine andere ("LR-DZ 630" nicht in "LR-DZ 6300" und nicht in "LR-DZ 400").
// Zwei Wirkungen, getrennt schaltbar:
//   keVorziehen: Treffer mit mehr Kennungen der Frage nach vorn, sonst bleibt die Reihenfolge (stabil).
//   kePruefe:    Sperre, wenn eine Kennung der Frage in keinem gelieferten Stueck steht (Regel "jede", Standard) bzw. wenn
//                keine einzige steht (Regel "eine"). Gesperrt heisst: fester Absagetext, kein Modellaufruf.

var KE_MUSTER = [
  { art: 'maschine', re: /(?<![A-Za-z0-9-])LR-([A-Z]{2})(?: ?(\d{3,4}))?(?![A-Za-z0-9])/g },
  { art: 'code', re: /(?<![A-Za-z0-9-])([EW])-(\d{3})(?![0-9])/g },
  { art: 'teil', re: /(?<![A-Za-z0-9-])ET-([A-Z]{2})-(\d{4})(?![0-9])/g },
];
var KE_REGELN = ['jede', 'eine'];

function keKanon(art, m) {
  if (art === 'maschine') return 'LR-' + m[1] + (m[2] ? ' ' + m[2] : '');
  if (art === 'code') return m[1] + '-' + m[2];
  return 'ET-' + m[1] + '-' + m[2];
}

// Text -> [{ art, kennung }], jede Kennung einmal, in der Reihenfolge des ersten Auftretens
function keLies(text) {
  const t = typeof text === 'string' ? text : '';
  const funde = [];
  for (const m of KE_MUSTER) {
    for (const x of t.matchAll(m.re)) funde.push({ pos: x.index, art: m.art, kennung: keKanon(m.art, x) });
  }
  funde.sort((a, b) => a.pos - b.pos);
  const gesehen = new Set();
  const aus = [];
  for (const f of funde) {
    if (!gesehen.has(f.kennung)) {
      gesehen.add(f.kennung);
      aus.push({ art: f.art, kennung: f.kennung });
    }
  }
  return aus;
}

function keMusterFuer(kennung) {
  const k = String(kennung);
  let m = /^LR-([A-Z]{2})(?: (\d{3,4}))?$/.exec(k);
  if (m) return new RegExp('(?<![A-Za-z0-9-])LR-' + m[1] + (m[2] ? ' ?' + m[2] + '(?![0-9])' : '(?![A-Za-z])'));
  m = /^([EW])-(\d{3})$/.exec(k);
  if (m) return new RegExp('(?<![A-Za-z0-9-])' + m[1] + '-' + m[2] + '(?![0-9])');
  m = /^ET-([A-Z]{2})-(\d{4})$/.exec(k);
  if (m) return new RegExp('(?<![A-Za-z0-9-])ET-' + m[1] + '-' + m[2] + '(?![0-9])');
  return null;
}

// Text des Stuecks, wie ihn auch das Modell sieht: Titel und Text
function keStueckText(t) {
  return (t && typeof t.titel === 'string' ? t.titel : '') + '\n' + (t && typeof t.text === 'string' ? t.text : '');
}

// Steht die Kennung (kanonische Form oder Objekt aus keLies) woertlich im Stueck?
function keEnthalten(stueck, kennung) {
  const re = keMusterFuer(kennung && typeof kennung === 'object' ? kennung.kennung : kennung);
  return re !== null && re.test(keStueckText(stueck));
}

// Treffer mit mehr Kennungen der Frage nach vorn; gleiche Anzahl: alte Reihenfolge. Ohne Kennungen unveraendert.
function keVorziehen(treffer, kennungen) {
  const liste = Array.isArray(treffer) ? treffer.slice() : [];
  const k = Array.isArray(kennungen) ? kennungen : [];
  if (!k.length) return liste;
  const zahl = liste.map((t, i) => ({ t, i, n: k.filter((x) => keEnthalten(t, x)).length }));
  zahl.sort((a, b) => b.n - a.n || a.i - b.i);
  return zahl.map((x) => x.t);
}

// Gelieferte Stuecke und Kennungen der Frage -> { gesperrt, fehlend: [kennung] }. Ohne Kennungen nie gesperrt.
function kePruefe(geliefert, kennungen, regel) {
  const r = regel === undefined ? 'jede' : regel;
  if (!KE_REGELN.includes(r)) throw new Error('Regel unbekannt');
  const k = Array.isArray(kennungen) ? kennungen : [];
  const g = Array.isArray(geliefert) ? geliefert : [];
  const fehlend = k.filter((x) => !g.some((t) => keEnthalten(t, x))).map((x) => (typeof x === 'object' ? x.kennung : x));
  const gesperrt = k.length > 0 && (r === 'jede' ? fehlend.length > 0 : fehlend.length === k.length);
  return { gesperrt, fehlend };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { KE_MUSTER, KE_REGELN, keLies, keEnthalten, keVorziehen, kePruefe };
}
