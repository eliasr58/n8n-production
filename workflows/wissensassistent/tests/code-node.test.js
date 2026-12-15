'use strict';
// Die Kernmodule laufen hintereinander in einem Code-Node: ohne require, ohne module, ohne Namenskonflikt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const KERN = path.join(__dirname, '..', 'kern');
const lies = (n) => fs.readFileSync(path.join(KERN, n), 'utf8');

test('alle Module zusammen in einem Kontext ohne require: Funktionen da, Weg Login -> Schwelle -> Zitat -> Antwort laeuft', () => {
  const code = ['korpus.js', 'schwelle.js', 'zitate.js', 'system.js', 'zugang.js', 'kosten.js', 'antwort.js'].map(lies).join('\n')
    + '\n;(function () { const z = zuPruefe("demo-service", "Welches Öl?");'
    + ' const g = swPruefe([{ dokument: "SV-02", abschnitte: ["4"], titel: "Hydraulik", text: "HLP 46", aehnlichkeit: 0.7 }]).geliefert;'
    + ' const p = ziPruefe("HLP 46 [SV-02 §4]", g);'
    + ' return { typen: [typeof koLies, typeof swPruefe, typeof ziPruefe, typeof syAnfrage, typeof zuPruefe, typeof ksRestReicht, typeof anAntwort],'
    + ' z: z.abteilung, n: syNachricht(g, z.frage), a: anAntwort("HLP 46 [SV-02 §4]", p.zitate, g), rest: ksRestReicht("4.5") }; })()';
  const aus = vm.runInNewContext(code, {});
  assert.deepEqual([...aus.typen], Array(7).fill('function'));
  assert.equal(aus.z, 'Service');
  assert.ok(aus.n.startsWith('Auszüge:\n\n[SV-02 §4] Hydraulik'));
  assert.equal(aus.a.quellen[0].titel, 'Hydraulik');
  assert.equal(aus.rest, true);
});

test('jedes Modul benutzt nur Namen mit seinem Kuerzel (keine Kollision im Code-Node)', () => {
  const kuerzel = { 'korpus.js': 'ko', 'schwelle.js': 'sw', 'zitate.js': 'zi', 'system.js': 'sy', 'zugang.js': 'zu', 'kosten.js': 'ks',
    'antwort.js': 'an', 'zahlen.js': 'za', 'kennung.js': 'ke', 'streuung.js': 'st', 'reranker.js': 'rr', 'ablauf.js': 'ab' };
  assert.deepEqual(Object.keys(kuerzel).sort(), fs.readdirSync(KERN).filter((n) => n.endsWith('.js')).sort());
  for (const [datei, k] of Object.entries(kuerzel)) {
    const namen = [...lies(datei).matchAll(/^(?:function|var|const|let) ([A-Za-z_]\w*)/gm)].map((m) => m[1]);
    assert.ok(namen.length > 0, datei);
    for (const n of namen) assert.ok(n.startsWith(k) || n.startsWith(k.toUpperCase() + '_'), datei + ': ' + n);
  }
});

// Seit 15.12.2026 (Sitzung B): der ganze Weg abFrage laeuft mit allen Modulen in einem Kontext ohne require (wie im Code-Node),
// ablauf.js steht dabei vorn, damit die Reihenfolge der Module keine Rolle spielt.
test('abFrage in einem Kontext ohne require: alle Module zusammen, Antwort mit Quelle', async () => {
  const code = ['ablauf.js', 'korpus.js', 'schwelle.js', 'zitate.js', 'system.js', 'zugang.js', 'kosten.js', 'antwort.js', 'zahlen.js',
    'kennung.js', 'streuung.js', 'reranker.js'].map(lies).join('\n')
    + '\n;(async function () { const dienste = {'
    + ' kostenrest: async () => "9.5", einbetten: async () => ({ vektor: new Array(1024).fill(0.01), usage: { total_tokens: 10 } }),'
    + ' suche: async () => [{ stueck: "SV-02-C-1", dokument: "SV-02", titel: "Hydraulik", abteilung: "Service", abschnitte: ["4"],'
    + ' text: "Hydraulikoel HLP 46, Fuellmenge 25 Liter.", abstand: 0.3 }],'
    + ' modell: async () => ({ content: [{ type: "text", text: "HLP 46, 25 Liter [SV-02 §4]." }], usage: { input_tokens: 100, output_tokens: 10 } }),'
    + ' rerank: async (a) => ({ results: a.documents.map((_, i) => ({ index: i, relevance_score: 0.9 })), usage: { total_tokens: 100 } }),'
    + ' zaehle: async () => {} };'
    + ' return abFrage({ login: "demo-service", frage: "Welches Oel?" }, dienste, AB_EINSTELLUNG); })()';
  const aus = await vm.runInNewContext(code, {});
  assert.equal(aus.weg, 'antwort');
  assert.equal(aus.antwort.art, 'antwort');
  assert.equal(aus.antwort.quellen[0].dokument, 'SV-02');
  assert.equal(aus.gezaehlt, true);
});
