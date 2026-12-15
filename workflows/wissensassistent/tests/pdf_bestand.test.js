'use strict';
// Grosser Bestand (15.12.2026): vier Dokumente liegen nur als PDF vor, je mit Tabelle. Eingelesen lokal (werkzeuge/pdf.js,
// pdfplumber). Nachweis A2: Der Wert einer Tabellenzelle steht mit Zeilen- und Spaltenbezug in einem Stueck mit der richtigen Quelle.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const ch = require('../werkzeuge/chunking.js');
const pd = require('../werkzeuge/pdf.js');
const ge = require('../werkzeuge/generator.js');

const B = path.join(__dirname, '..', 'beispiele');
const pdfs = fs.readdirSync(path.join(B, 'korpus')).filter((n) => n.endsWith('.pdf')).sort();
const gelesen = pdfs.map((n) => ({ name: n, dok: ko.koLies(pd.pdLies(path.join(B, 'korpus', n))) }));
const zellen = (z) => z.split('|').slice(1, -1).map((c) => c.trim());

// erste Tabelle des Dokuments, mittlere Zeile, letzte Spalte
function probe(d) {
  for (const a of d.abschnitte) {
    const z = a.text.split('\n');
    const i = z.findIndex((l) => l.startsWith('|'));
    if (i < 0) continue;
    const kopf = zellen(z[i]);
    const rumpf = z.slice(i + 2).filter((l) => l.startsWith('|'));
    const zeile = zellen(rumpf[Math.floor(rumpf.length / 2)]);
    return { nr: a.nr, kopfzeile: z[i], spalte: kopf[kopf.length - 1], spaltenNr: kopf.length - 1, zeilenName: zeile[0], wert: zeile[kopf.length - 1] };
  }
  return null;
}

test('vier Dokumente nur als PDF: je eine Tabelle, kein Markdown mit derselben ID, Lesen = Quelle der Erzeugung', () => {
  assert.equal(pdfs.length, 4);
  const md = fs.readdirSync(path.join(B, 'korpus')).filter((n) => n.endsWith('.md'));
  for (const { name, dok } of gelesen) {
    assert.ok(!md.some((n) => n.startsWith(dok.id + '_')), dok.id + ' liegt auch als Markdown vor');
    assert.ok(probe(dok), dok.id + ': keine Tabelle');
    const quelle = ko.koLies(fs.readFileSync(path.join(B, 'pdf-quellen', name.replace(/\.pdf$/, '.md')), 'utf8'));
    assert.deepEqual(dok, quelle, dok.id);
  }
});

test('A2: Zellwert mit Zeilen- und Spaltenbezug in einem Stueck mit der richtigen Quelle (B und C)', () => {
  for (const { dok } of gelesen) {
    const p = probe(dok);
    assert.ok(p.wert && p.zeilenName && p.spalte, dok.id);
    for (const v of ['B', 'C']) {
      const treffer = ch.chZerlege(dok, v).filter((s) => s.dokument === dok.id && s.abschnitte.includes(p.nr) && s.text.includes(p.kopfzeile));
      const passt = treffer.some((s) => s.text.split('\n').filter((l) => l.startsWith('|')).map(zellen)
        .some((c) => c[0] === p.zeilenName && c[p.spaltenNr] === p.wert));
      assert.ok(passt, dok.id + ' ' + v + ': ' + JSON.stringify(p));
    }
  }
});

test('Bestand wiederholbar: Maschinendokumente im Korpus und PDF-Quellen = Generator mit Startwert 20261215', () => {
  for (const x of ge.geErzeuge(20261215)) {
    const ziel = x.pdf ? path.join(B, 'pdf-quellen', x.datei) : path.join(B, 'korpus', x.datei);
    assert.equal(fs.readFileSync(ziel, 'utf8'), x.text, x.datei);
  }
});
