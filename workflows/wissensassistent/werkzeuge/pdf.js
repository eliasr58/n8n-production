// Wissensassistent, Werkzeug zum Einlesen: ein PDF (Layout von pdf_erzeugen.py) als Markdown im Korpusformat lesen.
//
// Laeuft nicht im Workflow, nur lokal. Ohne Abhaengigkeit: ruft werkzeuge/pdf_lesen.py (pdfplumber) per spawnSync auf.
// Python: process.env.WA_PYTHON, sonst .venv/bin/python3 im Projekt (falls vorhanden), sonst python3 aus dem PATH.
// Das Ergebnis ist Markdown fuer koLies (kern/korpus.js). Fehler -> Error "PDF nicht lesbar" mit kurzem stderr-Auszug.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PD_SKRIPT = path.join(__dirname, 'pdf_lesen.py');
const PD_VENV = path.join(__dirname, '..', '.venv', 'bin', 'python3');

function pdPython() {
  if (process.env.WA_PYTHON) return process.env.WA_PYTHON;
  return fs.existsSync(PD_VENV) ? PD_VENV : 'python3';
}

// Pfad einer PDF-Datei -> Markdown-Text; Fehler -> Error
function pdLies(datei) {
  const r = spawnSync(pdPython(), [PD_SKRIPT, String(datei)], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120000,
    env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }),
  });
  if (r.error || r.status !== 0) {
    const roh = String(r.stderr || '').trim() || (r.error ? r.error.message : 'Exit ' + r.status);
    const auszug = roh.split('\n').slice(-3).join(' | ').slice(0, 300);
    throw new Error('PDF nicht lesbar: ' + auszug);
  }
  return r.stdout;
}

module.exports = { pdLies };
