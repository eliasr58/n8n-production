'use strict';
// Hilfen fuer die Tests: erfundenen Korpus und Testfragen laden. Nur fuer Tests, nicht Teil des Kerns.
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');

const ORDNER = path.join(__dirname, '..', 'beispiele');

// Markdown und PDF (seit 15.12.2026; PDF liest werkzeuge/pdf.js lokal mit pdfplumber). Reihenfolge nach Dateiname.
function korpusDateien() {
  const dir = path.join(ORDNER, 'korpus');
  const namen = fs.readdirSync(dir).filter((n) => n.endsWith('.md') || n.endsWith('.pdf')).sort();
  const pd = namen.some((n) => n.endsWith('.pdf')) ? require('../werkzeuge/pdf.js') : null;
  return namen.map((n) => ({ name: n, text: n.endsWith('.pdf') ? pd.pdLies(path.join(dir, n)) : fs.readFileSync(path.join(dir, n), 'utf8') }));
}

// Kopfzeile "erfunden: ..." (nicht Teil von koLies, das im Workflow laeuft)
function erfunden(text) {
  const m = /^erfunden:\s*(.*)$/m.exec(String(text).split('\n---')[0]);
  return m ? m[1].trim() : '';
}

function korpus() {
  return korpusDateien().map((d) => Object.assign(ko.koLies(d.text), { erfunden: erfunden(d.text), datei: d.name }));
}

function volltext(d) {
  return d.titel + '\n' + d.abschnitte.map((a) => a.titel + '\n' + a.text).join('\n');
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

module.exports = { korpusDateien, korpus, erfunden, volltext, testfragen, abschnitt, dok };
