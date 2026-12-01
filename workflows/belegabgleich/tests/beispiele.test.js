'use strict';
// Die Beispiele aus beispiele/ durch den Kern: aufgezeichnete Erfassung von Claude aus dem echten Lauf
// (testdaten/<Beleg>.json) plus beispiele/bestellungen.csv ergibt genau die Zeilen der echten Excel-Ausgabe und genau
// die echte abweichungen.csv. Einstellungen wie im Workflow: Bayern, 0,5 %, 2 Arbeitstage.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { alCsvZeilen } = require('../../bestellerfassung/kern/artikelliste.js');
const bs = require('../kern/bestellung.js');
const ab = require('../kern/ab.js');
const zu = require('../kern/zuordnung.js');
const vg = require('../kern/vergleich.js');
const ag = require('../kern/ausgabe.js');

const B = path.join(__dirname, '..', 'beispiele');
const OPT = { land: 'BY', preisPromille: 5, terminArbeitstage: 2 };
const bestellungen = bs.bsBestellungen(alCsvZeilen(fs.readFileSync(path.join(B, 'bestellungen.csv'), 'utf8')));

for (const beleg of ['AB_26-4471', 'AB771291', 'Scan_20261026_0003']) {
  test(`Beispiel ${beleg}: Erfassung aus dem Lauf + Bestellungen = echte Excel-Zeilen und abweichungen.csv`, () => {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'testdaten', beleg + '.json'), 'utf8'));
    const a = ab.abLesen(d.erfassung);
    assert.deepEqual(ab.abNachrechnen(a), []);
    const b = bestellungen[bs.bsSchluessel(a.bestell_nr)];
    const erg = vg.vgVergleich(b, a, zu.zuOrdnen(b.positionen, a.positionen), {}, OPT);
    assert.deepEqual(ag.agTabelle(a, erg), d.zeilen);
    assert.equal(ag.agCsv(beleg + '.pdf', erg.befunde), d.csv);
    assert.equal(d.csv, fs.readFileSync(path.join(B, beleg + '-abweichungen.csv'), 'utf8'));
  });
}

test('Beispiele gegen soll.csv: jede Soll-Zeile dieser drei ABs steht in ihrer abweichungen.csv, keine weitere', () => {
  const soll = fs.readFileSync(path.join(B, 'soll.csv'), 'utf8').trim().split('\n').slice(1)
    .filter((z) => /^(AB_26-4471|AB771291|Scan_20261026_0003)\.pdf;/.test(z)).map((z) => z.replace(/;abweichung$/, ''));
  const ist = ['AB_26-4471', 'AB771291', 'Scan_20261026_0003'].flatMap((b) => fs.readFileSync(path.join(B, b + '-abweichungen.csv'), 'utf8').trim().split('\n').slice(1))
    .map((z) => z.replace(/;abweichung$/, ''));
  assert.deepEqual(ist.sort(), soll.sort());
});
