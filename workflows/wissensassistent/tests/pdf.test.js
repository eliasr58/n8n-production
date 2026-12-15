'use strict';
// PDF-Werkzeuge: Probe-Dokument -> PDF (pdf_erzeugen.py) -> Markdown (pdLies, pdf_lesen.py) -> koLies, gleich dem Original.
// Braucht Python mit pdfplumber und reportlab (WA_PYTHON, sonst .venv/bin/python3, sonst python3).
const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const { pdLies } = require('../werkzeuge/pdf.js');
const h = require('./hilfen.js');

const WZ = path.join(__dirname, '..', 'werkzeuge');
const PROBE = path.join(__dirname, 'testdaten', 'pdf_probe.md');
const VENV = path.join(__dirname, '..', '.venv', 'bin', 'python3');
const PYTHON = process.env.WA_PYTHON || (fs.existsSync(VENV) ? VENV : 'python3');

const ORIGINAL = fs.readFileSync(PROBE, 'utf8');
const SOLL = ko.koLies(ORIGINAL);
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pdf-'));
after(() => fs.rmSync(DIR, { recursive: true, force: true }));

function python(args) {
  const r = spawnSync(PYTHON, args, { encoding: 'utf8', env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || String(r.error || '') };
}

function erzeuge(quelle, name) {
  const ziel = path.join(DIR, name);
  const r = python([path.join(WZ, 'pdf_erzeugen.py'), quelle, ziel]);
  assert.equal(r.status, 0, r.stderr);
  return ziel;
}

let probe = null;
function gelesen() {
  if (!probe) {
    const pdf = erzeuge(PROBE, 'probe.pdf');
    const md = pdLies(pdf);
    probe = { pdf, md, dok: ko.koLies(md) };
  }
  return probe;
}

const leer = (s) => String(s).replace(/\s+/g, ' ').trim();

// Markdown-Tabellen eines Textes -> [[[zelle, ...], ...], ...] ohne Trennzeile
function tabellen(text) {
  const aus = [];
  let akt = null;
  for (const z of text.split('\n')) {
    const s = z.trim();
    if (!s.startsWith('|')) { akt = null; continue; }
    if (!akt) aus.push((akt = []));
    if (/^\|(\s*:?-+:?\s*\|)+$/.test(s)) continue;
    akt.push(s.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
  }
  return aus;
}

test('Probe deckt ab: 4 bis 6 Abschnitte, Tabelle mit 4 Spalten, lange Tabelle, Absatz ueber 1.000 Zeichen, Umlaute, €', () => {
  assert.ok(SOLL.abschnitte.length >= 4 && SOLL.abschnitte.length <= 6);
  const tabs = SOLL.abschnitte.flatMap((a) => tabellen(a.text));
  assert.ok(tabs.some((t) => t[0].length === 4), 'Tabelle mit 4 Spalten');
  assert.ok(tabs.some((t) => t.length - 1 >= 40), 'lange Tabelle');
  const absaetze = SOLL.abschnitte.flatMap((a) => a.text.split(/\n\s*\n/)).filter((b) => !b.trim().startsWith('|'));
  assert.ok(absaetze.some((b) => leer(b).length > 1000), 'Absatz ueber 1.000 Zeichen');
  for (const muster of [/[äöüÄÖÜß]/, /\d+,\d+ €/, /\d+(,\d+)? %/]) assert.match(ORIGINAL, muster);
});

test('PDF: mehrere Seiten, die lange Tabelle bricht um und wiederholt ihre Kopfzeile', () => {
  const skript = 'import sys, json, pdfplumber\n' +
    'with pdfplumber.open(sys.argv[1]) as pdf:\n' +
    '    print(json.dumps([[t.extract()[0] for t in p.find_tables()] for p in pdf.pages]))\n';
  const r = python(['-c', skript, gelesen().pdf]);
  assert.equal(r.status, 0, r.stderr);
  const seiten = JSON.parse(r.stdout);
  assert.ok(seiten.length >= 2, 'Seiten: ' + seiten.length);
  const gebrochen = seiten.some((kopf, i) => i + 1 < seiten.length && kopf.length && seiten[i + 1].length &&
    JSON.stringify(kopf[kopf.length - 1]) === JSON.stringify(seiten[i + 1][0]));
  assert.ok(gebrochen, JSON.stringify(seiten));
});

test('pdLies -> koLies: Kopffelder gleich dem Original', () => {
  const ist = gelesen().dok;
  for (const k of ['id', 'titel', 'abteilung', 'fassung', 'stand']) assert.equal(ist[k], SOLL[k], k);
});

test('pdLies: Kopfzeile "erfunden" bleibt erhalten', () => {
  assert.equal(h.erfunden(gelesen().md), h.erfunden(ORIGINAL));
  assert.match(h.erfunden(gelesen().md), /^ja\b/);
});

test('pdLies -> koLies: Abschnitte mit Nummer und Titel gleich dem Original', () => {
  assert.deepEqual(gelesen().dok.abschnitte.map((a) => [a.nr, a.titel]), SOLL.abschnitte.map((a) => [a.nr, a.titel]));
});

test('pdLies -> koLies: Text je Abschnitt gleich dem Original (Leerraum normalisiert), Absaetze nicht zerrissen', () => {
  const ist = gelesen().dok;
  SOLL.abschnitte.forEach((a, i) => assert.equal(leer(ist.abschnitte[i].text), leer(a.text), '§' + a.nr));
  const lang = SOLL.abschnitte.flatMap((a) => a.text.split(/\n\s*\n/)).filter((b) => !b.trim().startsWith('|'))
    .map(leer).filter((b) => b.length > 1000);
  assert.ok(lang.length >= 1);
  for (const b of lang) assert.ok(gelesen().md.split('\n').includes(b), 'langer Absatz als eine Zeile');
});

test('pdLies -> koLies: Tabellen zellgleich und an ihrer Stelle, ueber Seiten geteilte Tabelle zusammengefuehrt', () => {
  const ist = gelesen().dok;
  SOLL.abschnitte.forEach((a, i) => assert.deepEqual(tabellen(ist.abschnitte[i].text), tabellen(a.text), '§' + a.nr));
  const tabs = ist.abschnitte.flatMap((a) => tabellen(a.text));
  assert.equal(tabs.length, SOLL.abschnitte.flatMap((a) => tabellen(a.text)).length);
  assert.ok(tabs.every((t) => t.slice(1).every((r) => JSON.stringify(r) !== JSON.stringify(t[0]))), 'Kopfzeile wiederholt');
});

test('pdLies: Kopf-, Fusszeilen und Seitenzahlen sind nicht im Text', () => {
  const md = gelesen().md;
  assert.doesNotMatch(md, /Lindachried Maschinenbau GmbH – erfundenes Beispieldokument/);
  assert.doesNotMatch(md, /\bSeite \d+\b/);
});

test('pdf_erzeugen: zweimal erzeugt -> byte-gleich', () => {
  const a = fs.readFileSync(erzeuge(PROBE, 'eins.pdf'));
  const b = fs.readFileSync(erzeuge(PROBE, 'zwei.pdf'));
  assert.equal(a.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(a.equals(b), 'PDF nicht byte-gleich');
});

test('pdf_erzeugen: Zeichen, die die Schrift nicht hat, sind ein Fehler', () => {
  const quelle = path.join(DIR, 'pfeil.md');
  fs.writeFileSync(quelle, ORIGINAL.replace('## 5 Prüfung und Aufbewahrung\n', '## 5 Prüfung und Aufbewahrung\n\nA → B\n'));
  const r = python([path.join(WZ, 'pdf_erzeugen.py'), quelle, path.join(DIR, 'pfeil.pdf')]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /U\+2192/);
  assert.equal(fs.existsSync(path.join(DIR, 'pfeil.pdf')), false);
});

test('pdLies: fehlende oder kaputte Datei -> Error mit festem Text', () => {
  assert.throws(() => pdLies(path.join(DIR, 'gibt-es-nicht.pdf')), /^Error: PDF nicht lesbar: /);
  const kaputt = path.join(DIR, 'kaputt.pdf');
  fs.writeFileSync(kaputt, 'kein PDF');
  assert.throws(() => pdLies(kaputt), /PDF nicht lesbar: pdf_lesen: /);
});

// Seit 15.12.2026 (Sitzung D, Entscheidung 20:45 Nr. 4): ein fremdes PDF (Chrome, Skia/PDF) mit einer Tabelle nur aus waagrechten Linien.
// Ohne senkrechte Linien erkennt pdfplumber keine Zellen; frueher kam die Tabelle als Fliesstext heraus (Zuordnung der Zellen verloren).
// Jetzt lehnt der Leser das Dokument mit Fehlermeldung ab.
test('fremdes PDF: Tabelle ohne erkennbare Zellgrenzen -> Fehler mit Seite und Grund, kein Fliesstext', () => {
  const datei = path.join(__dirname, 'testdaten', 'VT-33_chrome_linien.pdf');
  const r = python([path.join(WZ, 'pdf_lesen.py'), datei]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /Seite 1: Tabelle ohne erkennbare Zellgrenzen \(waagrechte Linien an \d+ Stellen, keine Zellen erkannt\)/);
  assert.throws(() => pdLies(datei), /PDF nicht lesbar: .*Tabelle ohne erkennbare Zellgrenzen/);
});
