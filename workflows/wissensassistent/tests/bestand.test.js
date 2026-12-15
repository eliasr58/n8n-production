'use strict';
// Der grosse Bestand (Ausbau V2, 15.12.2026): die 32 alten Dokumente unveraendert, Form und Umfang des Bestands,
// und die 50 alten Fragen bleiben eindeutig - kein neues Dokument beantwortet sie anders oder zusaetzlich.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');
const h = require('./hilfen.js');

// sha256 der 32 Dokumente des kleinen Bestands (gemessen 15.12.2026 vor dem Ausbau), erste 16 Hex-Zeichen
const ALT = {
  'AL-01': '510e99a6831dc177',
  'AL-02': 'a108253d63314767',
  'AL-03': '120c3791eb2df3e1',
  'AL-04': '68eba80dac47adea',
  'AL-05': 'e4bf7c976ca1bc27',
  'AL-06': '967eb80c11766dd9',
  'PE-01': 'd4d70ad3107fb9e3',
  'PE-02': '667469788bbfb3d8',
  'PE-03': '3fcc6232daefd558',
  'PE-04': '8418a2ef45717170',
  'PE-05': '212dd02ef5eaaa8e',
  'PE-06': '80961aa403ad2ba1',
  'PE-07': '4c7233f3e835cce6',
  'SV-01': 'c3041f0b2077fc20',
  'SV-02': 'ca400ca0c9ae0b33',
  'SV-03': 'b1a5172071a5d609',
  'SV-04': '8d246fabaed10c1b',
  'SV-05': '770a796b443b14c4',
  'SV-06': 'f63194261474d2bf',
  'SV-07': '7f8b6d42948c5611',
  'SV-08': 'bba9e42adba136a4',
  'SV-09': '650af746cc1d7e31',
  'SV-10': 'fe3d186b394e55ab',
  'SV-11': 'a2cdcfe62d015075',
  'SV-12': 'c17d2a615c8e3863',
  'VT-01': 'e5cc21c0e95f15ac',
  'VT-02': '86224b988d928112',
  'VT-03': '955ac3dd212db461',
  'VT-04': '1f2cdb6b119187cb',
  'VT-05': '91e8664c22dfcc10',
  'VT-06': 'df48d21e7b502359',
  'VT-07': 'ef7b0f817fb6ccff',
};
const ALT_IDS = new Set(Object.keys(ALT));
const PRAEFIX = { AL: 'Allgemein', PE: 'Personal', SV: 'Service', VT: 'Vertrieb' };

const doks = h.korpus();
const neu = doks.filter((d) => !ALT_IDS.has(d.id));
const fragen = h.testfragen();

const { ANKER } = require('./anker_alt.js');

test('Bestand: die 32 alten Dokumente liegen unveraendert vor (sha256)', () => {
  const dir = path.join(__dirname, '..', 'beispiele', 'korpus');
  const namen = fs.readdirSync(dir);
  for (const [id, sha] of Object.entries(ALT)) {
    const name = namen.filter((n) => n.startsWith(id + '_') && n.endsWith('.md'));
    assert.equal(name.length, 1, id);
    const ist = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name[0]))).digest('hex').slice(0, 16);
    assert.equal(ist, sha, name[0]);
  }
});

test('Bestand: 180 bis 240 Dokumente, IDs eindeutig, Praefix passt zur Abteilung, alle als erfunden gekennzeichnet', () => {
  assert.ok(doks.length >= 180 && doks.length <= 240, 'Dokumente: ' + doks.length);
  assert.equal(new Set(doks.map((d) => d.id)).size, doks.length);
  for (const d of doks) {
    assert.equal(PRAEFIX[d.id.slice(0, 2)], d.abteilung, d.id);
    assert.match(d.erfunden || '', /^ja\b/, d.id + ': Kopfzeile erfunden fehlt');
  }
});

test('Bestand: kein neues Dokument nennt eine Maschine des kleinen Bestands', () => {
  for (const d of neu) assert.doesNotMatch(h.volltext(d), /LR-(BZ|BS|HP)\b/, d.id);
});

test('alte Fragen bleiben eindeutig: kein Anker vollstaendig in einem Abschnitt eines neuen, sichtbaren Dokuments', () => {
  const alt = fragen.filter((f) => /^F\d\d$/.test(f.id) && f.art === 'beantwortbar');
  assert.equal(alt.length, 35);
  for (const f of alt) {
    assert.ok(ANKER[f.id], f.id + ': Anker fehlt');
    for (const d of neu.filter((x) => ko.koSichtbar(x.abteilung, f.zugang))) {
      for (const a of d.abschnitte) {
        const t = bw.bwNormal(d.titel + '\n' + a.titel + '\n' + a.text);
        for (const gruppe of ANKER[f.id]) {
          assert.ok(!gruppe.every((w) => t.includes(w)), f.id + ': ' + JSON.stringify(gruppe) + ' in ' + d.id + ' §' + a.nr);
        }
      }
    }
  }
});

test('Anker greifen (Positivkontrolle): jede Frage findet ihren Anker in der erwarteten alten Quelle', () => {
  const alt = fragen.filter((f) => /^F\d\d$/.test(f.id) && f.art === 'beantwortbar');
  for (const f of alt) {
    const q = f.erwartet[0];
    const d = doks.find((x) => x.id === q.dokument);
    const a = h.abschnitt(doks, q.dokument, q.abschnitt);
    const t = bw.bwNormal(d.titel + '\n' + a.titel + '\n' + a.text + '\n' + f.frage);
    assert.ok(ANKER[f.id].some((g) => g.every((w) => t.includes(w))), f.id);
  }
});
