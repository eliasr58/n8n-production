'use strict';
// Hilfen fuer die Tests: erfundenen Korpus und Testfragen laden. Nur fuer Tests, nicht Teil des Kerns.
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');

const ORDNER = path.join(__dirname, '..', 'beispiele');

function korpusDateien() {
  const dir = path.join(ORDNER, 'korpus');
  return fs.readdirSync(dir).filter((n) => n.endsWith('.md')).sort().map((n) => ({ name: n, text: fs.readFileSync(path.join(dir, n), 'utf8') }));
}

function korpus() {
  return korpusDateien().map((d) => ko.koLies(d.text));
}

function testfragen() {
  return JSON.parse(fs.readFileSync(path.join(ORDNER, 'testfragen.json'), 'utf8')).fragen;
}

function abschnitt(doks, dokument, nr) {
  const d = doks.find((x) => x.id === dokument);
  return d ? d.abschnitte.find((a) => a.nr === nr) || null : null;
}

// kleines Dokument fuer Einzeltests, Werte erfunden
function dok(o) {
  return Object.assign({ id: 'SV-99', titel: 'Testanleitung', abteilung: 'Service', fassung: '1', stand: '2026-12-14',
    abschnitte: [{ nr: '1', titel: 'Eins', text: 'Erster Abschnitt mit etwas Text.' }, { nr: '2', titel: 'Zwei', text: 'Zweiter Abschnitt.' }] }, o);
}

module.exports = { korpusDateien, korpus, testfragen, abschnitt, dok };
