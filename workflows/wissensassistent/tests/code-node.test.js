'use strict';
// Die Kernmodule laufen hintereinander in einem Code-Node: ohne require, ohne module, ohne Namenskonflikt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const KERN = path.join(__dirname, '..', 'kern');
const lies = (n) => fs.readFileSync(path.join(KERN, n), 'utf8');

test('alle Module zusammen in einem Kontext ohne require: Funktionen da, Bewertung laeuft', () => {
  const code = ['korpus.js', 'chunking.js', 'schwelle.js', 'zitate.js', 'bewertung.js', 'system.js', 'zugang.js', 'kosten.js', 'antwort.js']
    .map(lies).join('\n')
    + '\n;({ typen: [typeof koLies, typeof chZerlege, typeof swPruefe, typeof ziPruefe, typeof bwBewerte, typeof syAnfrage,'
    + ' typeof zuPruefe, typeof ksRestReicht, typeof anAntwort],'
    + ' r: bwBewerte({ id: "T", zugang: "Service", art: "beantwortbar", erwartet: [{ dokument: "SV-02", abschnitt: "4" }],'
    + ' pflichtfakten: [["HLP 46"]] }, { treffer: [{ dokument: "SV-02", abschnitte: ["4"], abteilung: "Service" }],'
    + ' antwort: "HLP 46 [SV-02 §4]" }) })';
  const aus = vm.runInNewContext(code, {});
  assert.deepEqual([...aus.typen], Array(9).fill('function'));
  assert.equal(aus.r.korrekt, true);
});

test('jedes Modul benutzt nur Namen mit seinem Kuerzel (keine Kollision im Code-Node)', () => {
  const kuerzel = { 'korpus.js': 'ko', 'chunking.js': 'ch', 'schwelle.js': 'sw', 'zitate.js': 'zi', 'bewertung.js': 'bw',
    'system.js': 'sy', 'zugang.js': 'zu', 'kosten.js': 'ks', 'antwort.js': 'an' };
  assert.deepEqual(Object.keys(kuerzel).sort(), fs.readdirSync(KERN).filter((n) => n.endsWith('.js')).sort());
  for (const [datei, k] of Object.entries(kuerzel)) {
    const namen = [...lies(datei).matchAll(/^(?:function|var|const|let) ([A-Za-z_]\w*)/gm)].map((m) => m[1]);
    assert.ok(namen.length > 0, datei);
    for (const n of namen) assert.ok(n.startsWith(k) || n.startsWith(k.toUpperCase() + '_'), datei + ': ' + n);
  }
});
