'use strict';
// werkzeuge/generator.js: erfundene Maschinendokumente (Ausbau V2). Gleicher Startwert -> gleiche Ausgabe, 36 Dokumente
// im zugeteilten ID-Bereich, gleicher Aufbau je Baureihe mit anderen Werten je Groesse, Verbote des Bestands eingehalten.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');
const ge = require('../werkzeuge/generator.js');
const h = require('./hilfen.js');
const { ANKER } = require('./anker_alt.js');

const STARTWERTE = [ge.GE_SEED, 1, 2, 3, 42, 4711];
const DEPT = { SV: 'Service', VT: 'Vertrieb' };
const REIHEN = { 'LR-DZ': /^[EW]-6\d\d$/, 'LR-FS': /^[EW]-7\d\d$/, 'LR-LS': /^[EW]-8\d\d$/ };
const doks = ge.geErzeuge(ge.GE_SEED);
const maschinen = ge.geMaschinen();

function lies(liste) {
  const aus = {};
  for (const d of liste) aus[ko.koLies(d.text).id] = Object.assign(ko.koLies(d.text), d);
  return aus;
}

// Dokumente einer Maschine m: Betriebsanleitung, Wartung, Fehlercodes, Produktdatenblatt
function vier(nach, m) {
  return { ba: nach['SV-' + (13 + 3 * m)], wa: nach['SV-' + (14 + 3 * m)], fc: nach['SV-' + (15 + 3 * m)],
    vt: nach['VT-' + String(8 + m).padStart(2, '0')] };
}

// alle Tabellen eines Texts als Liste von Zeilen (Zellen), ohne Kopf- und Trennzeile
function tabellen(text) {
  const aus = [];
  let akt = null;
  for (const z of text.split('\n')) {
    if (/^\|/.test(z)) {
      if (!akt) aus.push(akt = []);
      akt.push(z.split('|').slice(1, -1).map((c) => c.trim()));
    } else akt = null;
  }
  return aus;
}
const daten = (t) => t.slice(2);
const zahlen = (t) => (t.match(/\d+(?:[.,]\d+)*/g) || []).join(' ');
const paarweiseVerschieden = (a) => new Set(a).size === a.length;

test('gleicher Startwert -> gleiche Ausgabe, anderer Startwert -> andere Ausgabe', () => {
  assert.deepEqual(ge.geErzeuge(ge.GE_SEED), doks);
  assert.deepEqual(ge.geErzeuge(), doks);
  for (const s of [1, 2]) {
    const andere = ge.geErzeuge(s);
    assert.deepEqual(andere.map((d) => d.datei), doks.map((d) => d.datei), 'gleiche Dateien');
    const verschieden = andere.filter((d, i) => d.text !== doks[i].text).length;
    assert.equal(verschieden, doks.length, 'Startwert ' + s + ': nur ' + verschieden + ' Dokumente anders');
  }
  assert.throws(() => ge.geErzeuge(-1));
  assert.throws(() => ge.geErzeuge(1.5));
});

test('CLI schreibt byte-gleich: 34 Dokumente in den Ordner, SV-30 und SV-35 nach pdf-quellen/', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ge-test-'));
  try {
    const skript = path.join(__dirname, '..', 'werkzeuge', 'generator.js');
    for (const [ordner, arg] of [['a', []], ['b', ['--seed', String(ge.GE_SEED)]]]) {
      execFileSync(process.execPath, [skript, path.join(tmp, ordner), ...arg], { stdio: 'pipe' });
      const md = fs.readdirSync(path.join(tmp, ordner)).filter((n) => n.endsWith('.md')).sort();
      const pdf = fs.readdirSync(path.join(tmp, ordner, 'pdf-quellen')).sort();
      assert.deepEqual(md, doks.filter((d) => !d.pdf).map((d) => d.datei));
      assert.deepEqual(pdf, doks.filter((d) => d.pdf).map((d) => d.datei));
      for (const d of doks) {
        const datei = path.join(tmp, ordner, d.pdf ? 'pdf-quellen' : '', d.datei);
        assert.equal(fs.readFileSync(datei, 'utf8'), d.text, ordner + '/' + d.datei);
      }
    }
    assert.throws(() => execFileSync(process.execPath, [skript], { stdio: 'pipe' }));
    assert.throws(() => execFileSync(process.execPath, [skript, path.join(tmp, 'c'), '--seed', 'x'], { stdio: 'pipe' }));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('36 Dokumente, IDs genau SV-13..SV-39 und VT-08..VT-16, jedes besteht koLies, Abteilung und Kopf passen', () => {
  assert.equal(doks.length, 36);
  const soll = [];
  for (let i = 13; i <= 39; i++) soll.push('SV-' + i);
  for (let i = 8; i <= 16; i++) soll.push('VT-' + String(i).padStart(2, '0'));
  const ids = doks.map((d) => ko.koLies(d.text).id);
  assert.deepEqual(ids.slice().sort(), soll.sort());
  for (const d of doks) {
    const k = ko.koLies(d.text);
    assert.equal(k.abteilung, DEPT[k.id.slice(0, 2)], k.id);
    assert.ok(d.datei.startsWith(k.id + '_') && /^[A-Z]{2}-\d\d_[a-z0-9-]+\.md$/.test(d.datei), d.datei);
    assert.equal(h.erfunden(d.text), 'ja (Beispieldaten, keine echte Firma)', k.id);
    assert.match(k.fassung, /^\d+$/, k.id);
    assert.ok(k.stand >= '2025-01-01' && k.stand <= '2026-12-10', k.id + ' stand ' + k.stand);
    assert.ok(d.text.includes('\n# ' + k.titel + '\n'), k.id + ': Ueberschrift = Titel');
  }
  const nach = lies(doks);
  for (const m of maschinen) {
    const v = vier(nach, m.m);
    assert.equal(v.ba.titel, 'Betriebsanleitung ' + m.typ + ' ' + m.name);
    assert.equal(v.wa.titel, 'Wartungsanleitung ' + m.name);
    assert.equal(v.fc.titel, 'Fehlercodes der Steuerung ' + m.name);
    assert.equal(v.vt.titel, 'Produktdatenblatt ' + m.name + ' (Vertrieb)');
  }
});

test('Maschinentabelle: 9 Maschinen in fester Reihenfolge, Werte wachsen mit der Groesse', () => {
  assert.deepEqual(maschinen.map((m) => m.name), ['LR-DZ 250', 'LR-DZ 400', 'LR-DZ 630', 'LR-FS 400', 'LR-FS 600',
    'LR-FS 1000', 'LR-LS 3015', 'LR-LS 4020', 'LR-LS 6025']);
  maschinen.forEach((m, i) => assert.equal(m.m, i));
  for (const reihe of Object.keys(REIHEN)) {
    const r = maschinen.filter((m) => m.baureihe === reihe);
    for (const f of ['listenpreis_eur', 'lieferzeit_wochen', 'gewicht_kg', 'anschlussleistung_kva', 'hydraulik_l', 'zentralschmierung_kg']) {
      assert.ok(r[0][f] < r[1][f] && r[1][f] < r[2][f], reihe + ' ' + f);
    }
  }
});

test('Umfang: Betriebsanleitung lang mit Tabelle Technische Daten, Rest 1.500 bis 4.500 Zeichen, Tabellen in Form', () => {
  for (const s of STARTWERTE) {
    const nach = lies(ge.geErzeuge(s));
    for (const d of Object.values(nach)) {
      const art = d.id.startsWith('VT') ? 'vt' : ['ba', 'wa', 'fc'][(+d.id.slice(3) - 13) % 3];
      if (art === 'ba') {
        assert.ok(d.text.length >= 6000 && d.text.length <= 10000, s + ' ' + d.id + ': ' + d.text.length + ' Zeichen');
        assert.ok(d.abschnitte.length >= 10 && d.abschnitte.length <= 12, s + ' ' + d.id);
        const td = d.abschnitte.find((a) => a.titel === 'Technische Daten');
        assert.ok(td, d.id + ': Technische Daten fehlt');
        const t = tabellen(td.text);
        assert.equal(t.length, 1);
        assert.deepEqual(t[0][0], ['Merkmal', 'Wert']);
        assert.ok(daten(t[0]).length >= 8 && daten(t[0]).length <= 12, d.id);
      } else {
        assert.ok(d.text.length >= 1500 && d.text.length <= 4500, s + ' ' + d.id + ': ' + d.text.length + ' Zeichen');
      }
      for (const a of d.abschnitte) {
        const t = tabellen(a.text);
        assert.ok(t.length <= 1, d.id + ' §' + a.nr + ': mehr als eine Tabelle');
        if (!t.length) continue;
        assert.ok(/\|\s*$/.test(a.text), d.id + ' §' + a.nr + ': Tabelle steht nicht am Ende');
        assert.match(t[0][1].join('|'), /^-{3,}(\|-{3,})*$/, d.id + ': Trennzeile');
        assert.ok(t[0].length - 2 >= 1 && t[0].length - 2 <= 15, d.id + ': Zeilen');
        assert.ok(t[0][0].length >= 2 && t[0][0].length <= 5, d.id + ': Spalten');
        for (const z of t[0]) assert.equal(z.length, t[0][0].length, d.id + ': Spaltenzahl');
      }
    }
  }
});

test('je Baureihe: gleiche Abschnittstitel ueber die drei Groessen, aber verschiedene Werte', () => {
  for (const s of STARTWERTE.slice(0, 3)) {
    const nach = lies(ge.geErzeuge(s));
    for (const reihe of Object.keys(REIHEN)) {
      const r = maschinen.filter((m) => m.baureihe === reihe).map((m) => vier(nach, m.m));
      for (const art of ['ba', 'wa', 'fc', 'vt']) {
        const [a, b, c] = r.map((x) => x[art]);
        assert.deepEqual(b.abschnitte.map((x) => x.titel), a.abschnitte.map((x) => x.titel), reihe + ' ' + art);
        assert.deepEqual(c.abschnitte.map((x) => x.titel), a.abschnitte.map((x) => x.titel), reihe + ' ' + art);
        assert.ok(paarweiseVerschieden([a, b, c].map((x) => zahlen(x.text))), reihe + ' ' + art + ': gleiche Zahlen');
        for (let i = 0; i < a.abschnitte.length; i++) {
          assert.ok(paarweiseVerschieden([a, b, c].map((x) => x.abschnitte[i].text)), reihe + ' ' + art + ' §' + (i + 1) + ': gleicher Text');
        }
      }
      // Technische Daten: gleiche Merkmale, jeder Wert je Groesse verschieden
      const td = r.map((x) => daten(tabellen(x.ba.abschnitte.find((y) => y.titel === 'Technische Daten').text)[0]));
      assert.deepEqual(td[1].map((z) => z[0]), td[0].map((z) => z[0]));
      assert.deepEqual(td[2].map((z) => z[0]), td[0].map((z) => z[0]));
      td[0].forEach((z, i) => assert.ok(paarweiseVerschieden(td.map((t) => t[i][1])), reihe + ' ' + z[0]));
      // Optionen: gleiche Liste, Preise je Groesse verschieden
      const opt = r.map((x) => daten(tabellen(x.vt.abschnitte.find((y) => y.titel === 'Optionen').text)[0]));
      assert.deepEqual(opt[1].map((z) => z[0]), opt[0].map((z) => z[0]));
      assert.deepEqual(opt[2].map((z) => z[0]), opt[0].map((z) => z[0]));
      opt[0].forEach((z, i) => assert.ok(paarweiseVerschieden(opt.map((t) => t[i][1])), reihe + ' ' + z[0]));
    }
  }
});

test('Fehlercodes: je Baureihe gleiche Codemenge, Grenzwerte und Massnahmen je Groesse verschieden', () => {
  for (const s of STARTWERTE.slice(0, 3)) {
    const nach = lies(ge.geErzeuge(s));
    for (const [reihe, muster] of Object.entries(REIHEN)) {
      const fc = maschinen.filter((m) => m.baureihe === reihe).map((m) => vier(nach, m.m).fc);
      const listen = fc.map((d) => {
        assert.equal(d.abschnitte[0].titel, 'Aufbau der Codes', d.id);
        const t = tabellen(d.abschnitte[1].text);
        assert.equal(t.length, 1, d.id + ' §2');
        assert.deepEqual(t[0][0], ['Code', 'Bedeutung', 'Grenzwert', 'Maßnahme']);
        assert.ok(d.abschnitte.length >= 5 && d.abschnitte.length <= 6, d.id + ': 3 bis 4 Detailabschnitte');
        return daten(t[0]);
      });
      const codes = listen[0].map((z) => z[0]);
      assert.ok(codes.length >= 8 && codes.length <= 10, reihe);
      for (const c of codes) assert.match(c, muster);
      for (const l of listen) {
        assert.deepEqual(l.map((z) => z[0]), codes, reihe + ': Codemenge');
        assert.deepEqual(l.map((z) => z[1]), listen[0].map((z) => z[1]), reihe + ': Bedeutung');
      }
      codes.forEach((c, i) => {
        assert.ok(paarweiseVerschieden(listen.map((l) => l[i][2])), reihe + ' ' + c + ': Grenzwert gleich');
        assert.ok(paarweiseVerschieden(listen.map((l) => l[i][3])), reihe + ' ' + c + ': Massnahme gleich');
      });
      for (const d of fc) {
        for (const a of d.abschnitte.slice(2)) {
          const genannt = a.titel.match(/[EW]-\d{3}/g) || [];
          assert.ok(genannt.length && genannt.every((c) => codes.includes(c)), d.id + ' §' + a.nr + ': ' + a.titel);
        }
      }
    }
  }
});

test('genau SV-30 (Fehlercodes LR-FS 1000) und SV-35 (Wartung LR-LS 4020) sind PDF-Dokumente', () => {
  const pdf = doks.filter((d) => d.pdf).map((d) => ko.koLies(d.text));
  assert.deepEqual(pdf.map((d) => d.id), ['SV-30', 'SV-35']);
  assert.equal(pdf[0].titel, 'Fehlercodes der Steuerung LR-FS 1000');
  assert.equal(pdf[1].titel, 'Wartungsanleitung LR-LS 4020');
});

// Verbote aus VORGABEN.md (Ausbau V2) und der Auftrag zu den Maschinendokumenten
const VERBOTEN_ALLE = [/LR-(BZ|BS|HP)\b/, /bearbeitungszentrum/i, /bandsäge/i, /\b(E-104|E-211|E-311|E-402|W-310|E-517)\b/,
  /warm/i, /fundament/i, /ebenheit/i, /mm\/m/i, /lichtgitter/i, /prüfstab/i, /ph-(wert|bereich)/i, /misch/i, /garantie/i,
  /gewährleist/i, /reaktionszeit/i, /rückruf/i, /vor ort innerhalb/i, /altteil/i, /anzugsdrehmoment/i, /hsk/i, /lünette/i,
  /wärmetauscher/i, /entkalk/i, /unfall/i, /passwort|kennwort/i, /urlaub/i, /kilometer/i, /fahrrad/i, /homeoffice/i,
  /wegscheider/i];
const VERBOTEN_VT = [/rabatt/i, /nachlass/i, /express/i, /vertragsstrafe|pönale/i, /sonntag|feiertag/i,
  /zahlungsplan|anzahlung|versandbereitschaft/i, /leasing/i, /miete/i, /provision/i, /angebot/i, /freigabe|genehmig/i];
const WERTE = { Service: ['12 %', '12%', '12 Prozent', '50 %', '50%', '50 Prozent'], Vertrieb: ['60 €', '60 Euro', '0,01 mm'] };

test('Verbote: keine alte Frage beantwortet, keine Tabuwoerter und -werte, Betriebsmittel nach SV-07 (mehrere Startwerte)', () => {
  const fragen = h.testfragen();
  for (const s of STARTWERTE) {
    for (const roh of ge.geErzeuge(s)) {
      const d = ko.koLies(roh.text);
      const voll = h.volltext(d);
      const wo = s + ' ' + d.id;
      for (const re of VERBOTEN_ALLE) assert.doesNotMatch(roh.text, re, wo);
      if (d.abteilung === 'Vertrieb') for (const re of VERBOTEN_VT) assert.doesNotMatch(roh.text, re, wo);
      assert.ok(!bw.bwEnthaelt(voll, WERTE[d.abteilung]), wo + ': Tabuwert');
      assert.doesNotMatch(roh.text.replace(/^stand:.*$/m, ''), /\d{7,}/, wo + ': 7+ Ziffern');
      assert.doesNotMatch(roh.text, /@|\+\d|https?:|www\./i, wo);
      assert.doesNotMatch(roh.text, /(^|[^0-9.,:-])0\d{2,5}[ /-]\d{3,}/, wo + ': Rufnummer');
      for (const et of roh.text.match(/\bET-\S*/g) || []) assert.match(et, /^ET-[A-Z]{2}-\d{4}\b/, wo);
      for (const x of roh.text.match(/\b(HLP|HVLP|HL|CLP|CGLP)\s*\d+/g) || []) assert.ok(['HLP 46', 'CLP 220'].includes(x), wo + ': ' + x);
      for (const f of fragen) {
        if (!ko.koSichtbar(d.abteilung, f.zugang)) continue;
        if (f.art === 'beantwortbar' && ANKER[f.id]) {
          for (const a of d.abschnitte) {
            const t = bw.bwNormal(d.titel + '\n' + a.titel + '\n' + a.text);
            for (const g of ANKER[f.id]) assert.ok(!g.every((w) => t.includes(w)), wo + ' §' + a.nr + ': Anker ' + f.id);
          }
        }
        if (f.art === 'ohne_antwort') for (const w of f.fehlt_im_korpus) assert.ok(!voll.toLowerCase().includes(w.toLowerCase()), wo + ': ' + w);
        if (f.art === 'fremde_abteilung') for (const p of f.gesperrt.fakten) assert.ok(!bw.bwEnthaelt(voll, p), wo + ': ' + p);
      }
    }
  }
});
