'use strict';
// Runde 3 (Ausbau V2, Sitzung E, 15.12.2026): Kandidaten M1 (Nachruecker) und M2 (Systemtext Regel 6), beide schaltbar in
// AB_EINSTELLUNG; ausgeschaltet bleibt der Weg byte-gleich mit R+.
const test = require('node:test');
const assert = require('node:assert/strict');
const ab = require('../kern/ablauf.js');
const sy = require('../kern/system.js');

const REGEL6 = '6. Gilt die Antwort je nach Fall verschieden (Standort, Personengruppe, Vertragsart, Maschine), nenne alle Fälle aus den Auszügen, jeden mit eigener Quelle.';
const T = (n, abteilung) => ({ stueck: 'SV-1' + n + '-C-1', dokument: 'SV-1' + n, titel: 'Titel ' + n, abteilung: abteilung || 'Service',
  abschnitte: ['1'], text: 'Text ' + n, abstand: 0.3 + n / 100 });
const TREFFER = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => T(n));
const RP = Object.assign({}, ab.AB_EINSTELLUNG);
const auswahl = (werte, e) => ab.abAuswahl(TREFFER, 'Service', 'Frage?', werte, Object.assign({}, RP, e || {}));
const ids = (a) => a.geliefert.map((t) => t.stueck.slice(0, 5));

test('R+ unveraendert: AB_EINSTELLUNG mit nachrueck null und faelle false, Systemtext ohne Regel 6', () => {
  assert.equal(ab.AB_EINSTELLUNG.nachrueck, null);
  assert.equal(ab.AB_EINSTELLUNG.faelle, false);
  assert.equal(sy.syAnfrage('N').system, sy.SY_SYSTEM);
  assert.equal(sy.syAnfrage('N', { faelle: false }).system, sy.SY_SYSTEM);
  assert.ok(!sy.SY_SYSTEM.includes('6. '));
});

test('M1: Sperre erreicht -> freie Plaetze bis 5 mit Stuecken ab der unteren Grenze, in Reranker-Reihenfolge', () => {
  const w = [0.8, 0.3, 0.2, 0.15, 0.1, 0.05, 0.12, 0.25];
  assert.deepEqual(ids(auswahl(w)), ['SV-10', 'SV-11', 'SV-17']);
  assert.deepEqual(ids(auswahl(w, { nachrueck: 0.12 })), ['SV-10', 'SV-11', 'SV-17', 'SV-12', 'SV-13']);
  assert.deepEqual(ids(auswahl(w, { nachrueck: 0.16 })), ['SV-10', 'SV-11', 'SV-17', 'SV-12']);
  assert.deepEqual(ids(auswahl(w, { nachrueck: 0 })), ['SV-10', 'SV-11', 'SV-17', 'SV-12', 'SV-13']);
  assert.equal(auswahl(w, { nachrueck: 0.12 }).sperre, null);
  // Grenze gilt mit >= wie die Sperre
  assert.deepEqual(ids(auswahl(w, { nachrueck: 0.15 })), ['SV-10', 'SV-11', 'SV-17', 'SV-12', 'SV-13']);
});

test('M1: Sperre selbst unveraendert - bester Wert unter 0,24 -> Absage im Code, auch wenn Stuecke ueber der unteren Grenze liegen', () => {
  const w = [0.2399, 0.2, 0.15, 0.1, 0.1, 0.1, 0.1, 0.1];
  for (const e of [{}, { nachrueck: 0.05 }, { nachrueck: 0 }]) {
    const a = auswahl(w, e);
    assert.equal(a.sperre, 'schwelle', JSON.stringify(e));
  }
});

test('M1: Stuecke fremder Abteilungen kommen nie nach, auch nicht ueber der unteren Grenze', () => {
  const tr = TREFFER.slice(0, 3).concat([T(8, 'Personal'), T(9, 'Vertrieb')]);
  const a = ab.abAuswahl(tr, 'Service', 'Frage?', null, Object.assign({}, RP, { reranker: false, nachrueck: null }));
  assert.ok(a.geliefert.every((t) => t.abteilung === 'Service'));
  const r = ab.abAuswahl(tr.filter((t) => t.abteilung === 'Service'), 'Service', 'Frage?', [0.9, 0.1, 0.1], Object.assign({}, RP, { nachrueck: 0 }));
  assert.equal(r.geliefert.length, 3);
});

test('abEinstellung: nachrueck nur mit Reranker, zwischen 0 und der Sperre; faelle nur boolesch', () => {
  for (const e of [{ nachrueck: 0.3 }, { nachrueck: -0.1 }, { nachrueck: 'x' }, { reranker: false, nachrueck: 0.1 }, { faelle: 'ja' }, { faelle: null }]) {
    assert.throws(() => ab.abEinstellung(e), /Einstellung unlesbar/, JSON.stringify(e));
  }
  assert.equal(ab.abEinstellung({ nachrueck: 0.24 }).nachrueck, 0.24);
  assert.equal(ab.abEinstellung({ nachrueck: 0 }).nachrueck, 0);
});

test('M2: Regel 6 woertlich hinter Regel 5, nur mit faelle; abFrage schickt sie nur mit der Einstellung', async () => {
  assert.equal(sy.SY_REGEL_FAELLE, REGEL6);
  assert.equal(sy.syAnfrage('N', { faelle: true }).system, sy.SY_SYSTEM + '\n' + REGEL6);
  const gesendet = [];
  const dienste = {
    kostenrest: async () => '9.5',
    einbetten: async () => ({ vektor: new Array(1024).fill(0.01), usage: { total_tokens: 20 } }),
    suche: async () => TREFFER.slice(0, 3),
    rerank: async (x) => ({ results: x.documents.map((_, i) => ({ index: i, relevance_score: [0.9, 0.5, 0.1][i] })), usage: { total_tokens: 1 } }),
    modell: async (anfrage) => { gesendet.push(anfrage); return { content: [{ type: 'text', text: 'Text 0 [SV-10 §1].' }], usage: { input_tokens: 1, output_tokens: 1 } }; },
    zaehle: async () => {},
  };
  const f = { login: 'demo-service', frage: 'Frage?' };
  const r0 = await ab.abFrage(f, dienste, RP);
  const r1 = await ab.abFrage(f, dienste, Object.assign({}, RP, { faelle: true }));
  assert.deepEqual([r0.weg, r1.weg], ['antwort', 'antwort']);
  assert.equal(gesendet[0].system, sy.SY_SYSTEM);
  assert.equal(gesendet[1].system, sy.SY_SYSTEM + '\n' + REGEL6);
  assert.equal(gesendet[0].messages[0].content, gesendet[1].messages[0].content);
});

test('M1 und M2 zusammen: mehr Stuecke an das Modell und Regel 6 im Systemtext', async () => {
  const gesendet = [];
  const dienste = {
    kostenrest: async () => '9.5',
    einbetten: async () => ({ vektor: new Array(1024).fill(0.01), usage: { total_tokens: 20 } }),
    suche: async () => TREFFER,
    rerank: async (x) => ({ results: x.documents.map((_, i) => ({ index: i, relevance_score: [0.8, 0.3, 0.2, 0.15, 0.1, 0.05, 0.12, 0.25][i] })), usage: { total_tokens: 1 } }),
    modell: async (anfrage) => { gesendet.push(anfrage); return { content: [{ type: 'text', text: 'Text 0 [SV-10 §1].' }], usage: { input_tokens: 1, output_tokens: 1 } }; },
    zaehle: async () => {},
  };
  const r = await ab.abFrage({ login: 'demo-service', frage: 'Frage?' }, dienste, Object.assign({}, RP, { nachrueck: 0.12, faelle: true }));
  assert.equal(r.weg, 'antwort');
  assert.deepEqual(r.protokoll.geliefert.map((g) => g.dokument), ['SV-10', 'SV-11', 'SV-17', 'SV-12', 'SV-13']);
  assert.ok(gesendet[0].system.endsWith(REGEL6));
});
