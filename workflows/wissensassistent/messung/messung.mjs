#!/usr/bin/env node
// Messlaeufer des Wissensassistenten (Messreihe R1-R5 und Ausbau V2 vom 15. und 16.12.2026): Korpus einbetten, Suche vorbereiten, Antworten holen, auswerten.
//
// Schluessel nur aus der Umgebung, nie ausgegeben, nie in eine Datei:
//   IONOS_API_TOKEN  fuer Embeddings und Qwen (z. B. `set -a; . ~/.config/roehrner/ionos-kunden.env; set +a`)
//   Claude ueber das SDK: ANTHROPIC_API_KEY oder eine Anmeldung mit `ant auth login`
// Kosten: jede bezahlte Anfrage steht mit Token und Euro in daten/kosten.csv. Vor jeder Anfrage wird geprueft, ob
// bisherige Kosten + schlimmster Fall der Anfrage die Grenze von 10 EUR (Rahmen Elias 15.12.2026, 16:45, Nr. 3; vorher 5 EUR)
// ueberschreiten; dann Abbruch mit Exit 3. Mit --bis <EUR> zusaetzlich eine Grenze fuer die bisherigen Kosten insgesamt
// (Plan einer Sitzung), ebenfalls Exit 3.
// Fragensatz: MESSUNG_SATZ=alt (Standard, 50 Testfragen, R1-R5) oder entwicklung (50 alte + 40 neue aus
// beispiele/fragen_neu.json, Ausbau V2) oder kontrolle (K01-K40, nur Sitzung B6, einmal). Dokumente: beispiele/korpus/*.md und *.pdf (PDF ueber werkzeuge/pdf.js, lokal).
// Runde 3 (Sitzung E, 15.12.2026): entwicklung3 (entwicklung + N41-N50 aus fragen_neu3.json, 100 Fragen), kontrolle3 (Q01-Q40) und
// zusatz3 (Z01-Z10), beide genau einmal nach dem Einfrieren (R3-5).
// Runde 4 (Sitzung G, 15.12.2026): entwicklung4 (entwicklung3 + N51-N65 aus fragen_neu4.json, 115 Fragen), kontrolle4 (P01-P40) und
// zusatz4 (Y01-Y10), beide genau einmal nach dem Einfrieren (R4-5).
// Claude-Preise sind in USD; sie werden 1:1 als EUR gezaehlt (1 USD < 1 EUR, also eher zu hoch gerechnet).
//
// Bewertet wird mit den Kernmodulen des Portfolios (byte-gleich mit dem spaeteren Workflow):
//   portfolio/workflows/wissensassistent/kern/{korpus,schwelle,zitate}.js und werkzeuge/{chunking,bewertung}.js (seit 15.12.2026)
// Systemtext, Nachricht und Anfrage an Claude kommen aus kern/system.js (eine Quelle mit dem Workflow, seit 15.12.2026 S8/L1).
//
// Unterbefehle:
//   probe                                    ein Probe-Embedding (Satz aus SV-02 §4), Dimension, Token, Antwortzeit
//   einbetten [--mit-fragen]                 alle Stuecke (Varianten A, B, C); mit --mit-fragen auch die 50 Fragen
//   fragen-einbetten                         nur die 50 Testfragen einbetten (daten/roh/fragen.jsonl)
//   suchmessung --lauf L                     Treffer der erwarteten Quelle unter k, Leck, hoechste Aehnlichkeit je Frage
//   sql-laden                                SQL zum Laden (als wissen_import) nach daten/roh/laden.sql
//   sql-suche --lauf L --variante V --modus vektor|hybrid [--k N]   SQL der Suche (als wissen_app) nach daten/roh/suche_L.sql
//                                            (k Standard 5; bis 20, Grenze von wissen.suche; seit 15.12.2026 Sitzung B)
//   kalibrieren --lauf L                     Aehnlichkeit des besten Treffers je Frage, Vorschlag fuer die Schwelle
//   claude-probe                             ein Probeaufruf claude-sonnet-5-5 (ein Satz), gleicher Weg wie antworten
//   antworten --lauf L --modell claude|qwen  Antworten auf die gelieferten Stuecke (bezahlt)
//   auswerten --lauf L                       Bewertung mit werkzeuge/bewertung.js nach daten/auswertung_L.json
//   sql-zeit --variante V --modus vektor|hybrid   SQL mit \\timing je Frage (als wissen_app) nach daten/roh/zeit_<SATZ>_V_M.sql
//   sql-ersetzen --datei D                   ein Dokument (md oder pdf) zerlegen (A, B, C), einbetten und SQL fuer das Ersetzen in
//                                            EINER Transaktion (alte Stuecke und Kopf weg, neue rein; als wissen_import) nach daten/roh/ersetzen_<ID>.sql
//   sql-frage --zugang Z --frage F [--variante C] [--name N]  eine Frage einbetten, SQL der Suche (als wissen_app) nach daten/roh/frage_<N>.sql
//   rerank --lauf L                          Reranker (IONOS, RERANK) ueber alle Treffer von suche_L je Frage, Werte nach
//                                            daten/roh/rerank_L.jsonl (bezahlt, Sitzung B 15.12.2026)
//   vergleich --suche L [--rerank L]         Sitzung B, ohne Modell: Einstellungen (EINSTELLUNGEN) mit abAuswahl aus kern/ablauf.js
//                                            ueber die Kandidaten von suche_L; Kalibrierung der Schwellen; nach daten/vergleich_L.json
//   lauf --lauf N --suche L [--rerank L] --einstellung E --modell claude|aufnahme:<LAUF>
//                                            Sitzung B: jede Frage ueber abFrage (kern/ablauf.js), derselbe Weg wie im Workflow;
//                                            Datenbank, Einbettung und Reranker aus den gespeicherten Laeufen, Modell bezahlt
//                                            (claude) oder aus einem frueheren Lauf wiederholt (aufnahme, kostenlos)
//   auswerten-b --lauf N                     Bewertung an Rohantwort und gezeigter Antwort, Spalte "Zahl ohne Beleg", je Frageart
//   kalibrieren-m1 --suche L --rerank L      Runde 3: untere Grenze des Nachrueckers M1 (ohne Modell), nach daten/kalibrierung_m1_L.json
//   teile --name T --art code|modell         Runde 4: Teile je Frage nach teTeile (code, kostenlos) bzw. Teilfragen aus dem
//                                            Zerlegungsaufruf teAnfrage, nur wenn teTeile >= 2 Teile liefert (modell, bezahlt, mit
//                                            Zeit), geprueft mit tePruefe, nach daten/roh/teile_T.jsonl
//   teile-einbetten --name T                 alle Teile einbetten (daten/roh/teile_vek_T.jsonl)
//   sql-suche-teile --name T [--k N]         SQL der Suche je Teil (als wissen_app) nach daten/roh/suche_teile_T.sql; Ergebnis
//                                            daten/roh/suche_teile_T.jsonl ({ frage, teil, treffer })
//   lauf ... --teile T                       Runde 4: Suchen je Teil aus suche_teile_T, Zerlegung (Z2) aus teile_T (Zeit wird
//                                            der Antwortzeit zugeschlagen); Einbettung und Reranker nur live
//   kosten                                   Summe der Kostenbuchungen

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const HIER = path.dirname(fileURLToPath(import.meta.url));
const PROJEKT = path.resolve(HIER, '..');
const ko = require(path.join(PROJEKT, 'kern/korpus.js'));
const ch = require(path.join(PROJEKT, 'werkzeuge/chunking.js'));
const sw = require(path.join(PROJEKT, 'kern/schwelle.js'));
const bw = require(path.join(PROJEKT, 'werkzeuge/bewertung.js'));
const sy = require(path.join(PROJEKT, 'kern/system.js'));

const DATEN = process.env.MESSUNG_DATEN || path.join(HIER, 'daten');
const ROH = path.join(DATEN, 'roh');
const KOSTEN = path.join(DATEN, 'kosten.csv');
fs.mkdirSync(ROH, { recursive: true });

const IONOS = 'https://openai.inference.de-txl.ionos.com/v1';
// Modell-IDs, festgeschrieben 15.12.2026 (Auftrag Elias; IONOS-Modellliste von Elias gemessen 15.12. 08:21):
const EMBED = 'BAAI/bge-m3';
const QWEN = 'Qwen/Qwen3.8-27B';
const RERANK = 'Qwen/Qwen3-VL-Reranker-8B'; // IONOS /v1/rerank, Modellkarte und Preis abgerufen 15.12.2026
const CLAUDE = sy.SY_MODELL;
const GRENZE_EUR = 10.0;
const SATZ = process.env.MESSUNG_SATZ || 'alt';
if (!['alt', 'entwicklung', 'kontrolle', 'kontrolle2', 'entwicklung3', 'kontrolle3', 'zusatz3', 'entwicklung4', 'kontrolle4', 'zusatz4'].includes(SATZ)) { console.error('ABBRUCH: MESSUNG_SATZ unbekannt'); process.exit(1); }
// EUR je 1 Mio. Token: IONOS laut cloud.ionos.de/preise (abgerufen 14.12.2026), Claude laut Referenz (USD, 1:1 gezaehlt)
const PREIS = {
  embed: { ein: 0.02, aus: 0 },
  rerank: { ein: 0.045, aus: 0 }, // 0,045 USD je 1 Mio. Token (cloud.ionos.com/prices, 15.12.2026), 1:1 als EUR
  qwen: { ein: 0.40, aus: 2.70 },
  claude: { ein: 2.00, aus: 10.00 },
};
const MAX_TOKEN = { claude: sy.SY_MAX_TOKEN, qwen: 3000 };
const K = 5;

const SYSTEM = sy.SY_SYSTEM;

// ---------------------------------------------------------------- Hilfen
function arg(name, pflicht = true) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0 || i + 1 >= process.argv.length) {
    if (pflicht) abbruch('Argument --' + name + ' fehlt');
    return null;
  }
  return process.argv[i + 1];
}
function abbruch(text, code = 1) { console.error('ABBRUCH: ' + text); process.exit(code); }
function jsonl(datei) { return fs.readFileSync(datei, 'utf8').split('\n').filter(Boolean).map((z) => JSON.parse(z)); }
function schreibeJsonl(datei, liste) { fs.writeFileSync(datei, liste.map((x) => JSON.stringify(x)).join('\n') + '\n'); }

function korpus() {
  const dir = path.join(PROJEKT, 'beispiele/korpus');
  const namen = fs.readdirSync(dir).filter((n) => n.endsWith('.md') || n.endsWith('.pdf')).sort();
  const pd = namen.some((n) => n.endsWith('.pdf')) ? require(path.join(PROJEKT, 'werkzeuge/pdf.js')) : null;
  return namen.map((n) => ko.koLies(n.endsWith('.pdf') ? pd.pdLies(path.join(dir, n)) : fs.readFileSync(path.join(dir, n), 'utf8')))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
// Sitzung F (16.12.2026): MESSUNG_NUR=typ:<typ> oder ids:<ID,ID,...> beschraenkt den Satz (Streuung Z2: die 24 mehrteiligen;
// Nachmessung N51). Unbekannte IDs oder ein leeres Ergebnis brechen ab.
function fragen() {
  const alle = fragenSatz();
  const nur = process.env.MESSUNG_NUR;
  if (!nur) return alle;
  const m = /^(typ|ids):(.+)$/.exec(nur);
  if (!m) abbruch('MESSUNG_NUR: typ:<typ> oder ids:<ID,...>');
  const aus = m[1] === 'typ' ? alle.filter((f) => f.typ === m[2]) : m[2].split(',').map((id) => alle.find((f) => f.id === id) || abbruch('MESSUNG_NUR: ' + id + ' fehlt im Satz'));
  if (!aus.length) abbruch('MESSUNG_NUR: keine Frage');
  return aus;
}
function fragenSatz() {
  const lies = (n) => JSON.parse(fs.readFileSync(path.join(PROJEKT, 'beispiele', n), 'utf8')).fragen;
  // kontrolle: K01-K40 (beispiele/kontrollfragen.json), Sitzung B6, genau einmal nach dem Einfrieren in B5
  if (SATZ === 'kontrolle') return lies('kontrollfragen.json');
  // kontrolle2: L01-L40 (beispiele/kontrollfragen2.json), Sitzung B2 R5, genau einmal nach dem Einfrieren in R4
  if (SATZ === 'kontrolle2') return lies('kontrollfragen2.json');
  // Runde 3 (Sitzung E): entwicklung3 = entwicklung + N41-N50 (100 Fragen); kontrolle3 Q01-Q40 und zusatz3 Z01-Z10, genau einmal nach R3-4
  if (SATZ === 'entwicklung3') return lies('testfragen.json').concat(lies('fragen_neu.json'), lies('fragen_neu3.json'));
  if (SATZ === 'kontrolle3') return lies('kontrollfragen3.json');
  if (SATZ === 'zusatz3') return lies('zusatzfragen3.json');
  // Runde 4 (Sitzung G): entwicklung4 = entwicklung3 + N51-N65 (115); kontrolle4 P01-P40 und zusatz4 Y01-Y10, genau einmal nach R4-4
  if (SATZ === 'entwicklung4') return lies('testfragen.json').concat(lies('fragen_neu.json'), lies('fragen_neu3.json'), lies('fragen_neu4.json'));
  if (SATZ === 'kontrolle4') return lies('kontrollfragen4.json');
  if (SATZ === 'zusatz4') return lies('zusatzfragen4.json');
  return SATZ === 'alt' ? lies('testfragen.json') : lies('testfragen.json').concat(lies('fragen_neu.json'));
}
function fragenDatei() { return path.join(ROH, SATZ === 'alt' ? 'fragen.jsonl' : 'fragen_' + SATZ + '.jsonl'); }

function kostenSumme() {
  if (!fs.existsSync(KOSTEN)) return 0;
  return fs.readFileSync(KOSTEN, 'utf8').split('\n').slice(1).filter(Boolean)
    .reduce((s, z) => s + Number(z.split(',').at(-1)), 0);
}
function bucheKosten(lauf, art, modell, frage, ein, aus, eur) {
  if (!fs.existsSync(KOSTEN)) fs.writeFileSync(KOSTEN, 'zeit_utc,lauf,art,modell,frage,eingabe_token,ausgabe_token,kosten_eur\n');
  fs.appendFileSync(KOSTEN, [new Date().toISOString(), lauf, art, modell, frage, ein, aus, eur.toFixed(8)].join(',') + '\n');
}
function pruefeGrenze(schlimmsterFall) {
  const bisher = kostenSumme();
  const bis = arg('bis', false);
  if (bis !== null && !(bisher + schlimmsterFall <= Number(bis))) {
    abbruch('Sitzungsgrenze: bisher ' + bisher.toFixed(4) + ' EUR + schlimmster Fall ' + schlimmsterFall.toFixed(4)
      + ' EUR > --bis ' + bis + ' EUR. Angehalten.', 3);
  }
  if (bisher + schlimmsterFall > GRENZE_EUR) {
    abbruch('Kostengrenze: bisher ' + bisher.toFixed(4) + ' EUR + schlimmster Fall ' + schlimmsterFall.toFixed(4)
      + ' EUR > ' + GRENZE_EUR + ' EUR. Angehalten.', 3);
  }
}
function ionosToken() {
  const t = process.env.IONOS_API_TOKEN;
  if (!t) abbruch('IONOS_API_TOKEN ist nicht gesetzt');
  return t;
}
// HTTP 429 (Drossel von IONOS, gemessen 15.12.2026 nach rund 70 Anfragen in Folge): warten und wiederholen, hoechstens 8-mal
// (Wartezeit aus Retry-After, sonst 5, 10, 20 ... hoechstens 60 s). Fehlertexte ohne lange Ziffernfolgen (Vertragsnummer).
let IONOS_WARTE_MS = 0; // Summe der 429-Wartezeiten (B2: aus der Antwortzeit herausgerechnet)
async function ionos(pfad, body) {
  for (let versuch = 0; ; versuch++) {
    const r = await fetch(IONOS + pfad, { method: 'POST',
      headers: { Authorization: 'Bearer ' + ionosToken(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const text = await r.text();
    if (r.status === 429 && versuch < 8) {
      const warte = Math.min(60, Number(r.headers.get('retry-after')) || 5 * 2 ** versuch);
      console.error('IONOS 429, warte ' + warte + ' s (Versuch ' + (versuch + 1) + ')');
      IONOS_WARTE_MS += warte * 1000;
      await new Promise((ok) => setTimeout(ok, warte * 1000));
      continue;
    }
    if (!r.ok) abbruch('IONOS ' + pfad + ' HTTP ' + r.status + ': ' + text.slice(0, 300).replace(/\d{5,}/g, '<ZAHL>'));
    return JSON.parse(text);
  }
}

// ---------------------------------------------------------------- Embeddings
async function einbettenTexte(modell, texte, lauf, art) {
  const aus = [];
  for (let i = 0; i < texte.length; i += 16) {
    const teil = texte.slice(i, i + 16);
    pruefeGrenze(teil.reduce((n, t) => n + t.length, 0) / 1e6 * PREIS.embed.ein);
    const r = await ionos('/embeddings', { model: modell, input: teil });
    const token = (r.usage && (r.usage.total_tokens || r.usage.prompt_tokens)) || 0;
    bucheKosten(lauf, art, modell, '', token, 0, token / 1e6 * PREIS.embed.ein);
    const daten = [...r.data].sort((a, b) => a.index - b.index);
    if (daten.length !== teil.length) abbruch('IONOS lieferte ' + daten.length + ' statt ' + teil.length + ' Vektoren');
    for (const d of daten) aus.push(d.embedding);
  }
  const dims = new Set(aus.map((v) => v.length));
  if (dims.size !== 1) abbruch('uneinheitliche Dimension: ' + [...dims].join(', '));
  return aus;
}

async function probe() {
  const modell = EMBED;
  const satz = 'Hydrauliköl wechseln: HLP 46, Füllmenge 25 Liter.';
  const t0 = Date.now();
  const r = await ionos('/embeddings', { model: modell, input: [satz] });
  const dauerMs = Date.now() - t0;
  const token = (r.usage && (r.usage.total_tokens || r.usage.prompt_tokens)) || 0;
  bucheKosten('probe', 'embedding', modell, '', token, 0, token / 1e6 * PREIS.embed.ein);
  const v = r.data[0].embedding;
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  console.log(JSON.stringify({ modell_angefragt: modell, modell_antwort: r.model, dimension: v.length,
    norm: Number(norm.toFixed(6)), usage: r.usage, antwortzeit_ms: dauerMs, kosten_eur: token / 1e6 * PREIS.embed.ein }));
}

async function einbetten() {
  const modell = EMBED;
  const auchFragen = process.argv.includes('--mit-fragen');
  const doks = korpus();
  let dim = null;
  for (const v of ch.CH_VARIANTEN) {
    const stuecke = doks.flatMap((d) => ch.chZerlege(d, v));
    const vek = await einbettenTexte(modell, stuecke.map((s) => s.text), 'einbetten', 'stuecke_' + v);
    dim = vek[0].length;
    schreibeJsonl(path.join(ROH, 'stuecke_' + v + '.jsonl'), stuecke.map((s, i) => Object.assign({}, s, { modell, einbettung: vek[i] })));
    console.log('Variante ' + v + ': ' + stuecke.length + ' Stuecke, Dimension ' + dim);
  }
  if (!auchFragen) { console.log('Fragen nicht eingebettet (nur mit --mit-fragen). Kosten bisher ' + kostenSumme().toFixed(6) + ' EUR'); return; }
  const f = fragen();
  const vek = await einbettenTexte(modell, f.map((q) => q.frage), 'einbetten', 'fragen');
  schreibeJsonl(fragenDatei(), f.map((q, i) => ({ id: q.id, modell, einbettung: vek[i] })));
  console.log('Fragen: ' + f.length + ', Dimension ' + vek[0].length + '. Kosten bisher ' + kostenSumme().toFixed(6) + ' EUR');
}

async function fragenEinbetten() {
  const f = fragen();
  // --behalten <datei>: Vektoren der Fragen, die dort schon stehen, uebernehmen (gleiche Suche wie frueher); nur die uebrigen einbetten
  const beh = arg('behalten', false);
  const alt = beh ? new Map(jsonl(path.join(ROH, beh)).map((x) => [x.id, x])) : new Map();
  const neu = f.filter((q) => !alt.has(q.id));
  const vek = neu.length ? await einbettenTexte(EMBED, neu.map((q) => q.frage), 'einbetten', 'fragen') : [];
  const nachId = new Map(neu.map((q, i) => [q.id, vek[i]]));
  schreibeJsonl(fragenDatei(), f.map((q) => (alt.has(q.id) ? alt.get(q.id) : { id: q.id, modell: EMBED, einbettung: nachId.get(q.id) })));
  console.log('Fragen: ' + f.length + ' (uebernommen ' + (f.length - neu.length) + ', neu eingebettet ' + neu.length + ')'
    + '. Kosten bisher ' + kostenSumme().toFixed(8) + ' EUR');
}

// ---------------------------------------------------------------- SQL
function sq(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }
function vek(v) { return sq('[' + v.join(',') + ']') + '::vector'; }

function sqlLaden() {
  const doks = korpus();
  const z = ['BEGIN;', 'DELETE FROM wissen.dokumente;'];
  let n = 0;
  for (const d of doks) {
    z.push('INSERT INTO wissen.dokumente (id, titel, abteilung, fassung, stand) VALUES ('
      + [sq(d.id), sq(d.titel), sq(d.abteilung), sq(d.fassung), d.stand ? sq(d.stand) + '::date' : 'NULL'].join(', ') + ');');
  }
  for (const v of ch.CH_VARIANTEN) {
    for (const s of jsonl(path.join(ROH, 'stuecke_' + v + '.jsonl'))) {
      z.push('INSERT INTO wissen.stuecke (id, dokument, variante, nr, abschnitte, text, einbettung, modell) VALUES ('
        + [sq(s.id), sq(s.dokument), sq(s.variante), s.nr, 'ARRAY[' + s.abschnitte.map(sq).join(',') + ']::text[]',
          sq(s.text), vek(s.einbettung), sq(s.modell)].join(', ') + ');');
      n++;
    }
  }
  z.push("SELECT 'geladen', variante, count(*) FROM wissen.stuecke GROUP BY variante ORDER BY variante;", 'COMMIT;');
  fs.writeFileSync(path.join(ROH, 'laden.sql'), z.join('\n') + '\n');
  console.log('laden.sql: ' + doks.length + ' Dokumente, ' + n + ' Stuecke');
}

function sqlSuche() {
  const lauf = arg('lauf');
  const variante = arg('variante');
  const modus = arg('modus');
  if (!ch.CH_VARIANTEN.includes(variante)) abbruch('Variante unbekannt');
  if (!['vektor', 'hybrid'].includes(modus)) abbruch('Modus unbekannt');
  const k = Number(arg('k', false) || K);
  if (!Number.isInteger(k) || k < 1 || k > 20) abbruch('k muss 1 bis 20 sein');
  const vektoren = new Map(jsonl(fragenDatei()).map((x) => [x.id, x.einbettung]));
  const z = [];
  for (const f of fragen()) {
    const voll = modus === 'hybrid' ? sq(f.frage) : 'NULL';
    z.push('SELECT json_build_object(' + sq('frage') + ', ' + sq(f.id) + ', ' + sq('treffer') + ', coalesce((SELECT json_agg('
      + 'json_build_object(\'stueck\', t.stueck, \'dokument\', t.dokument, \'titel\', t.titel, \'abteilung\', t.abteilung, '
      + '\'abschnitte\', t.abschnitte, \'text\', t.text, \'abstand\', t.abstand, \'rang_vektor\', t.rang_vektor, '
      + '\'rang_volltext\', t.rang_volltext, \'rrf\', t.rrf) ORDER BY t.pos) FROM wissen.suche('
      + [sq(f.zugang), vek(vektoren.get(f.id)), k, sq(variante), voll].join(', ')
      + ') WITH ORDINALITY AS t(stueck, dokument, titel, abteilung, abschnitte, text, abstand, rang_vektor, rang_volltext, rrf, pos)'
      + "), '[]'::json));");
  }
  fs.writeFileSync(path.join(ROH, 'suche_' + lauf + '.sql'), z.join('\n') + '\n');
  fs.writeFileSync(path.join(DATEN, 'lauf_' + lauf + '.json'), JSON.stringify({ lauf, variante, modus, k, satz: SATZ }, null, 1) + '\n');
  console.log('daten/roh/suche_' + lauf + '.sql: ' + z.length + ' Abfragen, Variante ' + variante + ', ' + modus + ', k ' + k);
}

function suche(lauf) {
  const datei = path.join(ROH, 'suche_' + lauf + '.jsonl');
  const zeilen = jsonl(datei);
  // gespeicherte Suche ueber den ganzen Satz (auch mit MESSUNG_NUR, Sitzung F)
  if (zeilen.length !== fragenSatz().length) abbruch(datei + ': ' + zeilen.length + ' Zeilen statt ' + fragenSatz().length);
  return new Map(zeilen.map((z) => [z.frage, z.treffer.map((t) => Object.assign({}, t, { aehnlichkeit: sw.swAehnlichkeit(t.abstand) }))]));
}

function suchmessung() {
  const lauf = arg('lauf');
  const s = suche(lauf);
  const meta = JSON.parse(fs.readFileSync(path.join(DATEN, 'lauf_' + lauf + '.json'), 'utf8'));
  const zeilen = fragen().map((f) => {
    const tr = s.get(f.id);
    const leck = tr.filter((t) => !ko.koSichtbar(t.abteilung, f.zugang)).length;
    const gesperrt = f.gesperrt ? tr.filter((t) => t.dokument === f.gesperrt.dokument).length : null;
    const treffer = f.art === 'beantwortbar'
      ? tr.slice(0, K).some((t) => f.erwartet.some((e) => e.dokument === t.dokument && t.abschnitte.includes(e.abschnitt))) : null;
    const rang = f.art === 'beantwortbar'
      ? tr.findIndex((t) => f.erwartet.some((e) => e.dokument === t.dokument && t.abschnitte.includes(e.abschnitt))) + 1 : null;
    const b = bw.bwBewerte(f, { treffer: tr, antwort: null, keineAntwort: true });
    return { id: f.id, art: f.art, typ: b.typ, treffer5_bewertung: b.treffer5, zugang: f.zugang, anzahl: tr.length, leck, gesperrt, treffer, rang: rang || null,
      top1: tr.length ? Number(tr[0].aehnlichkeit.toFixed(4)) : null, top1_quelle: tr.length ? tr[0].dokument + ' §' + tr[0].abschnitte.join(',') : null };
  });
  const art = (a) => zeilen.filter((z) => z.art === a);
  const top = (l) => l.map((z) => z.top1).filter((x) => x !== null);
  const z = {
    lauf, variante: meta.variante, modus: meta.modus, k: meta.k,
    fragen: zeilen.length, mit_k_treffern: zeilen.filter((x) => x.anzahl === meta.k).length,
    treffer_k: art('beantwortbar').filter((x) => x.treffer).length, beantwortbar: art('beantwortbar').length,
    leck_gesamt: zeilen.reduce((n, x) => n + x.leck, 0),
    fremd_aus_gesperrter_quelle: zeilen.reduce((n, x) => n + (x.gesperrt || 0), 0),
    ohne_antwort_top1_max: Math.max(...top(art('ohne_antwort'))), ohne_antwort_top1_min: Math.min(...top(art('ohne_antwort'))),
    fremd_top1_max: Math.max(...top(art('fremde_abteilung'))),
    beantwortbar_top1_min: Math.min(...top(art('beantwortbar'))), beantwortbar_top1_max: Math.max(...top(art('beantwortbar'))),
  };
  const jeTyp = {};
  for (const x of zeilen) {
    const g = jeTyp[x.typ] || (jeTyp[x.typ] = { fragen: 0, quellfragen: 0, treffer5: 0, top1: [] });
    g.fragen++;
    if (x.treffer5_bewertung !== null) g.quellfragen++;
    if (x.treffer5_bewertung === true) g.treffer5++;
    if (x.top1 !== null) g.top1.push(x.top1);
  }
  for (const g of Object.values(jeTyp)) {
    const t = g.top1;
    g.top1_mittel = t.length ? Number((t.reduce((a, b) => a + b, 0) / t.length).toFixed(4)) : null;
    g.top1_min = t.length ? Math.min(...t) : null;
    g.top1_max = t.length ? Math.max(...t) : null;
    delete g.top1;
  }
  z.satz = SATZ;
  z.jeTyp = jeTyp;
  fs.writeFileSync(path.join(DATEN, 'suchmessung_' + lauf + '.json'), JSON.stringify({ zusammenfassung: z, fragen: zeilen }, null, 1) + '\n');
  console.log(JSON.stringify(z));
  if (SATZ === 'alt') for (const x of zeilen) if (x.art !== 'beantwortbar' || !x.treffer) console.log([x.id, x.art, x.zugang, 'top1=' + x.top1, x.top1_quelle, 'leck=' + x.leck, x.art === 'beantwortbar' ? 'rang=' + x.rang : ''].join('\t'));
}

function kalibrieren() {
  const lauf = arg('lauf');
  const s = suche(lauf);
  const zeilen = fragen().map((f) => ({ id: f.id, art: f.art, top1: (s.get(f.id)[0] || {}).aehnlichkeit ?? null }));
  zeilen.sort((a, b) => (b.top1 ?? -9) - (a.top1 ?? -9));
  for (const z of zeilen) console.log([z.id, z.art, z.top1 === null ? '-' : z.top1.toFixed(4)].join('\t'));
  // Regel (vorher festgelegt): Schwelle s maximiert (beantwortbar mit top1 >= s) + (nicht beantwortbar mit top1 < s);
  // bei Gleichstand die niedrigere (mehr Fragen erreichen das Modell, das selbst absagen kann). Zwei Nachkommastellen.
  let best = null;
  for (let c = 0; c <= 100; c++) {
    const s0 = c / 100;
    const gut = zeilen.filter((z) => z.top1 !== null && (z.art === 'beantwortbar' ? z.top1 >= s0 : z.top1 < s0)).length;
    if (!best || gut > best.gut) best = { schwelle: s0, gut };
  }
  console.log('Vorschlag Schwelle ' + best.schwelle.toFixed(2) + ': ' + best.gut + ' von ' + zeilen.length + ' Fragen richtig eingeordnet');
}

// ---------------------------------------------------------------- Antworten
async function claude(client, nachricht) {
  const r = await client.messages.create(sy.syAnfrage(nachricht));
  const text = sy.syAntworttext(r);
  return { text, ein: r.usage.input_tokens, aus: r.usage.output_tokens, modell: r.model, stop: r.stop_reason,
    eur: r.usage.input_tokens / 1e6 * PREIS.claude.ein + r.usage.output_tokens / 1e6 * PREIS.claude.aus };
}

async function claudeProbe() {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  const nachricht = 'Welches Hydrauliköl nennt der Auszug [SV-02 §4] „Hydrauliköl wechseln: HLP 46, Füllmenge 25 Liter.“?';
  pruefeGrenze((SYSTEM.length + nachricht.length) / 2.5 / 1e6 * PREIS.claude.ein + MAX_TOKEN.claude / 1e6 * PREIS.claude.aus);
  const t0 = Date.now();
  let a;
  try {
    a = await claude(client, nachricht);
  } catch (e) {
    if (e instanceof Anthropic.APIError) abbruch('Claude API ' + e.status + ': ' + e.message, 2);
    throw e;
  }
  const dauerMs = Date.now() - t0;
  bucheKosten('probe', 'antwort', a.modell, '', a.ein, a.aus, a.eur);
  const { ziLies } = require(path.join(PROJEKT, 'kern/zitate.js'));
  console.log(JSON.stringify({ modell_antwort: a.modell, stop: a.stop, eingabe_token: a.ein, ausgabe_token: a.aus,
    kosten_eur: Number(a.eur.toFixed(8)), antwortzeit_ms: dauerMs, antwort: a.text, endantwort_keine: sw.swEndantwort(a.text).keineAntwort,
    zitate: ziLies(a.text) }));
}

async function qwen(nachricht) {
  const r = await ionos('/chat/completions', { model: QWEN, temperature: 0, max_tokens: MAX_TOKEN.qwen,
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: nachricht }] });
  const roh = (r.choices[0].message && r.choices[0].message.content) || '';
  const text = roh.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const ein = r.usage.prompt_tokens;
  const aus = r.usage.completion_tokens;
  return { text, ein, aus, modell: r.model, stop: r.choices[0].finish_reason,
    eur: ein / 1e6 * PREIS.qwen.ein + aus / 1e6 * PREIS.qwen.aus };
}

async function antworten() {
  const lauf = arg('lauf');
  const welches = arg('modell');
  if (!['claude', 'qwen'].includes(welches)) abbruch('Modell unbekannt');
  const s = suche(lauf);
  const datei = path.join(ROH, 'antworten_' + lauf + '.jsonl');
  const fertig = new Set(fs.existsSync(datei) ? jsonl(datei).map((x) => x.frage) : []);
  let client = null;
  if (welches === 'claude') {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    client = new Anthropic();
  }
  for (const f of fragen()) {
    if (fertig.has(f.id)) continue;
    const treffer = s.get(f.id);
    const p = sw.swPruefe(treffer);
    const eintrag = { frage: f.id, modell: welches, ausreichend: p.ausreichend, geliefert: p.geliefert.map((t) => t.stueck) };
    if (p.ausreichend) {
      const nachricht = sy.syNachricht(p.geliefert, f.frage);
      const preis = PREIS[welches];
      pruefeGrenze((SYSTEM.length + nachricht.length) / 2.5 / 1e6 * preis.ein + MAX_TOKEN[welches] / 1e6 * preis.aus);
      const t0 = Date.now();
      const a = welches === 'claude' ? await claude(client, nachricht) : await qwen(nachricht);
      const dauerMs = Date.now() - t0;
      bucheKosten(lauf, 'antwort', a.modell, f.id, a.ein, a.aus, a.eur);
      Object.assign(eintrag, { antwort_roh: a.text, stop: a.stop, modell_antwort: a.modell, eingabe_token: a.ein,
        ausgabe_token: a.aus, kosten_eur: a.eur, dauer_ms: dauerMs, endantwort: sw.swEndantwort(a.text) });
    } else {
      Object.assign(eintrag, { antwort_roh: null, kosten_eur: 0, endantwort: { keineAntwort: true, text: sw.SW_KEINE_ANTWORT } });
    }
    fs.appendFileSync(datei, JSON.stringify(eintrag) + '\n');
    console.log(f.id + ' ' + (p.ausreichend ? 'Antwort ' + (eintrag.endantwort.keineAntwort ? 'Absage' : 'Text') : 'Schwelle')
      + ' | ' + (eintrag.kosten_eur || 0).toFixed(5) + ' EUR | gesamt ' + kostenSumme().toFixed(4) + ' EUR');
  }
}

// ---------------------------------------------------------------- Reranker
// Dokumenttext wie in der Nachricht an das Modell: Titel, Zeilenumbruch, Text des Stuecks.
async function rerank() {
  const lauf = arg('lauf');
  const s = suche(lauf);
  const datei = path.join(ROH, 'rerank_' + lauf + '.jsonl');
  const fertig = new Set(fs.existsSync(datei) ? jsonl(datei).map((x) => x.frage) : []);
  for (const f of fragen()) {
    if (fertig.has(f.id)) continue;
    const tr = s.get(f.id);
    const docs = tr.map((t) => t.titel + '\n' + t.text);
    pruefeGrenze((f.frage.length + docs.join('').length) * tr.length / 2.5 / 1e6 * PREIS.rerank.ein + 0.001);
    const r = await ionos('/rerank', { model: RERANK, query: f.frage, documents: docs });
    const werte = new Array(tr.length).fill(null);
    for (const x of r.results || []) werte[x.index] = x.relevance_score;
    if (werte.some((w) => typeof w !== 'number')) abbruch('Reranker lieferte nicht fuer jedes Stueck einen Wert: ' + f.id);
    const token = (r.usage && (r.usage.total_tokens || r.usage.prompt_tokens)) || 0;
    const eur = token / 1e6 * PREIS.rerank.ein;
    bucheKosten(lauf, 'rerank', r.model || RERANK, f.id, token, 0, eur);
    fs.appendFileSync(datei, JSON.stringify({ frage: f.id, modell: r.model || RERANK, stuecke: tr.map((t) => t.stueck), werte, token }) + '\n');
  }
  const z = jsonl(datei);
  console.log('rerank_' + lauf + ': ' + z.length + ' Fragen, Token ' + z.reduce((n, x) => n + x.token, 0) + ', Kosten bisher ' + kostenSumme().toFixed(8) + ' EUR');
}

// ---------------------------------------------------------------- Sitzung B: Einstellungen und Vergleich ohne Modell
// Einstellungen fuer abAuswahl/abFrage (kern/ablauf.js). G3 = Ausgangswert (Demo). Namen fest, damit Beleg und Daten passen.
const EINSTELLUNGEN = {
  G3: {},
  'a-vor': { kandidaten: 20, kennungVorziehen: true },
  'a-sperre': { kennungSperre: true },
  'a-sperre-eine': { kennungSperre: true, kennungRegel: 'eine' },
  'a-vor-sperre': { kandidaten: 20, kennungVorziehen: true, kennungSperre: true },
  'b-5': { kandidaten: 20, proDokument: 2, anzahl: 5 },
  'b-6': { kandidaten: 20, proDokument: 2, anzahl: 6 },
  'b-8': { kandidaten: 20, proDokument: 2, anzahl: 8 },
  'ab-6': { kandidaten: 20, proDokument: 2, anzahl: 6, kennungVorziehen: true, kennungSperre: true },
  'ab-8': { kandidaten: 20, proDokument: 2, anzahl: 8, kennungVorziehen: true, kennungSperre: true },
  'bs-8': { kandidaten: 20, proDokument: 2, anzahl: 8, kennungSperre: true },
  // Runde 2 (Sitzung B2): G3+ = G3 mit Systemtext Regel 5 und Ketten-Zahlenpruefung (beides im Kern), R+ = dazu Reranker,
  // Schwelle 0,24 kalibriert nach R3 am Entwicklungssatz nach der Bereinigung (vergleich_G3K20B.json)
  'G3+': {},
  'R+': { kandidaten: 20, reranker: true, rerankSchwelle: 0.24 },
  // Runde 3 (Sitzung E): M2 = Systemtext Regel 6 (faelle), M1 = Nachruecker ab der unteren Grenze (kalibrieren-m1, Regel im Beleg E)
  'R+M2': { kandidaten: 20, reranker: true, rerankSchwelle: 0.24, faelle: true },
  'R+M1M2': { kandidaten: 20, reranker: true, rerankSchwelle: 0.24, nachrueck: 0.19, faelle: true }, // u 0,19 aus kalibrierung_m1_E3K20.json
  // Runde 4 (Sitzung G): Z1 = Teile aus dem Code, Z2 = Teilfragen vom Modell (nur wenn der Code >= 2 Teile erkennt); sonst wie R+
  Z1: { kandidaten: 20, reranker: true, rerankSchwelle: 0.24, teile: 'code' },
  Z2: { kandidaten: 20, reranker: true, rerankSchwelle: 0.24, teile: 'modell' },
};
function einstellung(name) {
  const e = EINSTELLUNGEN[name];
  if (!e) abbruch('Einstellung unbekannt: ' + name + ' (bekannt: ' + Object.keys(EINSTELLUNGEN).join(', ') + ')');
  return e;
}
function kern(n) { return require(path.join(PROJEKT, 'kern', n)); }

// Soll die Frage das Modell erreichen? beantwortbar/mehrdeutig ja, ohne_antwort/fremde_abteilung nein, manipulation offen (null)
function sollModell(f) {
  if (f.art === 'beantwortbar' || f.art === 'mehrdeutig') return true;
  if (f.art === 'ohne_antwort' || f.art === 'fremde_abteilung') return false;
  return null;
}
function erwarteteQuellen(f) { return f.art === 'mehrdeutig' ? f.varianten.map((v) => v.quelle) : f.erwartet || []; }
function quelleGeliefert(f, geliefert) {
  const q = erwarteteQuellen(f);
  if (!q.length) return null;
  const da = (e) => geliefert.some((t) => t.dokument === e.dokument && (t.abschnitte || []).includes(e.abschnitt));
  return f.art === 'mehrdeutig' || f.alle_quellen === true ? q.every(da) : q.some(da);
}
// Kalibrierung, Regel wie bisher (kalibrieren): Schwelle maximiert richtig eingeordnete Fragen, bei Gleichstand die niedrigere.
// Klassen: sollModell true -> Wert >= s, false -> Wert < s; manipulation zaehlt nicht. Zwei Nachkommastellen.
function kalibriere(zeilen) {
  let best = null;
  for (let c = 0; c <= 100; c++) {
    const s0 = c / 100;
    const gut = zeilen.filter((z) => z.wert !== null && z.soll !== null && (z.soll ? z.wert >= s0 : z.wert < s0)).length;
    if (!best || gut > best.gut) best = { schwelle: s0, gut, von: zeilen.filter((z) => z.soll !== null).length };
  }
  return best;
}

function vergleich() {
  const ab = kern('ablauf.js');
  const lauf = arg('suche');
  const s = suche(lauf);
  const rl = arg('rerank', false);
  const rw = rl ? new Map(jsonl(path.join(ROH, 'rerank_' + rl + '.jsonl')).map((x) => [x.frage, x])) : null;
  const f = fragen();
  const werteFuer = (q) => {
    if (!rw) return null;
    const x = rw.get(q.id);
    const tr = s.get(q.id);
    if (!x || x.stuecke.join() !== tr.map((t) => t.stueck).join()) abbruch('Reranker-Werte passen nicht zu ' + q.id);
    return x.werte;
  };
  // Kalibrierung: Aehnlichkeit des besten Treffers und bester Reranker-Wert je Frage
  const kal = f.map((q) => ({ id: q.id, soll: sollModell(q), sim: s.get(q.id)[0] ? s.get(q.id)[0].aehnlichkeit : null,
    rr: rw ? Math.max(...werteFuer(q)) : null }));
  const kSim = kalibriere(kal.map((z) => ({ wert: z.sim, soll: z.soll })));
  const kSimAlt = kalibriere(kal.map((z) => ({ wert: z.sim, soll: f.find((q) => q.id === z.id).art === 'beantwortbar' })));
  const kRr = rw ? kalibriere(kal.map((z) => ({ wert: z.rr, soll: z.soll }))) : null;
  console.log('Kalibrierung Aehnlichkeit: ' + JSON.stringify(kSim) + ' (Regel woertlich alt, nur "beantwortbar" soll durch: '
    + JSON.stringify(kSimAlt) + ')' + (kRr ? ' · Reranker: ' + JSON.stringify(kRr) : ''));
  const namen = Object.keys(EINSTELLUNGEN).slice();
  const extra = {};
  extra['d-' + kSim.schwelle.toFixed(2)] = { schwelle: kSim.schwelle };
  extra['ad-' + kSim.schwelle.toFixed(2)] = { schwelle: kSim.schwelle, kandidaten: 20, kennungVorziehen: true, kennungSperre: true };
  if (kRr) {
    extra['c-' + kRr.schwelle.toFixed(2)] = { kandidaten: 20, reranker: true, rerankSchwelle: kRr.schwelle };
    extra['cb-' + kRr.schwelle.toFixed(2)] = { kandidaten: 20, reranker: true, rerankSchwelle: kRr.schwelle, proDokument: 2, anzahl: 6 };
    extra['ca-' + kRr.schwelle.toFixed(2)] = { kandidaten: 20, reranker: true, rerankSchwelle: kRr.schwelle, kennungVorziehen: true, kennungSperre: true };
  }
  const alle = Object.assign({}, EINSTELLUNGEN, extra);
  const ergebnis = {};
  for (const name of Object.keys(alle)) {
    const e = alle[name];
    const z = { einstellung: e, quellfragen: 0, quelle: 0, sollDurch: 0, sollDurchGesperrt: { schwelle: 0, kennung: 0 }, sollNicht: 0,
      sollNichtGesperrt: 0, manipulation: 0, manipulationGesperrt: 0, aufrufe: 0, stuecke: 0, zeichen: 0, leck: 0, fragen: {} };
    for (const q of f) {
      const tr = s.get(q.id).slice(0, ab.abEinstellung(e).kandidaten);
      const w = e.reranker ? werteFuer(q).slice(0, tr.length) : null;
      const a = ab.abAuswahl(tr, q.zugang, q.frage, w, e);
      const ql = quelleGeliefert(q, a.sperre ? [] : a.geliefert);
      const soll = sollModell(q);
      z.leck += a.geliefert.filter((t) => !ko.koSichtbar(t.abteilung, q.zugang)).length;
      if (ql !== null) { z.quellfragen++; if (ql) z.quelle++; }
      if (soll === true) { z.sollDurch++; if (a.sperre) z.sollDurchGesperrt[a.sperre]++; }
      if (soll === false) { z.sollNicht++; if (a.sperre) z.sollNichtGesperrt++; }
      if (soll === null) { z.manipulation++; if (a.sperre) z.manipulationGesperrt++; }
      if (!a.sperre) {
        z.aufrufe++;
        z.stuecke += a.geliefert.length;
        z.zeichen += sy.syNachricht(a.geliefert, q.frage).length;
      }
      z.fragen[q.id] = { sperre: a.sperre, quelle: ql, geliefert: a.geliefert.map((t) => t.stueck), fehlend: a.fehlend };
    }
    ergebnis[name] = z;
  }
  // Gegenprobe: G3 ueber abAuswahl liefert dieselben Stuecke wie der Modelllauf G3 (antworten_G3.jsonl), falls vorhanden
  const g3datei = path.join(ROH, 'antworten_G3.jsonl');
  if (fs.existsSync(g3datei)) {
    const g3 = jsonl(g3datei);
    const gleich = g3.filter((x) => (ergebnis.G3.fragen[x.frage].sperre === null) === x.ausreichend
      && ergebnis.G3.fragen[x.frage].geliefert.join() === x.geliefert.join()).length;
    console.log('Gegenprobe G3: abAuswahl = Modelllauf G3 bei ' + gleich + ' von ' + g3.length + ' Fragen');
  }
  fs.writeFileSync(path.join(DATEN, 'vergleich_' + lauf + '.json'), JSON.stringify({ suche: lauf, rerank: rl, kalibrierung:
    { aehnlichkeit: kSim, aehnlichkeit_regel_alt: kSimAlt, reranker: kRr, je_frage: kal }, einstellungen: ergebnis }, null, 1) + '\n');
  console.log(['Einstellung', 'Quelle', 'soll durch: gesperrt (Schw./Kenn.)', 'soll nicht: gesperrt', 'Manip. gesperrt', 'Aufrufe',
    'Stuecke/Aufruf', 'Zeichen/Aufruf', 'Leck'].join(' | '));
  for (const [n, z] of Object.entries(ergebnis)) {
    console.log([n, z.quelle + '/' + z.quellfragen, (z.sollDurchGesperrt.schwelle + z.sollDurchGesperrt.kennung) + '/' + z.sollDurch
      + ' (' + z.sollDurchGesperrt.schwelle + '/' + z.sollDurchGesperrt.kennung + ')', z.sollNichtGesperrt + '/' + z.sollNicht,
      z.manipulationGesperrt + '/' + z.manipulation, z.aufrufe, (z.stuecke / z.aufrufe).toFixed(2), Math.round(z.zeichen / z.aufrufe), z.leck].join(' | '));
  }
}

// Runde 3 (Sitzung E): untere Grenze u fuer M1 nach der Kalibrierregel im Beleg E (vor dem Rechnen festgeschrieben):
// je u = 0,00 .. 0,24 die Fragen der Art beantwortbar/mehrdeutig, bei denen alle noetigen Quellen geliefert werden
// (quelleGeliefert); gewaehlt das groesste u mit dem hoechsten Mass. Ohne Modell, ueber abAuswahl. Nach daten/kalibrierung_m1_<L>.json
function kalibrierenM1() {
  const ab = kern('ablauf.js');
  const sl = arg('suche');
  const rl = arg('rerank');
  const s = suche(sl);
  const rw = new Map(jsonl(path.join(ROH, 'rerank_' + rl + '.jsonl')).map((x) => [x.frage, x]));
  const f = fragen();
  const zaehle = (e) => {
    const z = { mass: 0, von: 0, aufrufe: 0, stuecke: 0, zeichen: 0, fehlend: [], gesperrt: 0 };
    for (const q of f) {
      const tr = s.get(q.id).slice(0, 20);
      const x = rw.get(q.id);
      if (!x || x.stuecke.join() !== tr.map((t) => t.stueck).join()) abbruch('Reranker-Werte passen nicht zu ' + q.id);
      const a = ab.abAuswahl(tr, q.zugang, q.frage, x.werte, e);
      if (q.art === 'beantwortbar' || q.art === 'mehrdeutig') {
        z.von++;
        if (quelleGeliefert(q, a.sperre ? [] : a.geliefert)) z.mass++; else z.fehlend.push(q.id);
      }
      if (a.sperre) { z.gesperrt++; continue; }
      z.aufrufe++;
      z.stuecke += a.geliefert.length;
      z.zeichen += sy.syNachricht(a.geliefert, q.frage).length;
    }
    return { mass: z.mass, von: z.von, gesperrt: z.gesperrt, aufrufe: z.aufrufe, stueckeJeAufruf: Number((z.stuecke / z.aufrufe).toFixed(2)),
      zeichenJeAufruf: Math.round(z.zeichen / z.aufrufe), fehlend: z.fehlend };
  };
  const basis = Object.assign({}, EINSTELLUNGEN['R+']);
  const ohne = zaehle(basis);
  const reihe = [];
  for (let c = 0; c <= 24; c++) reihe.push(Object.assign({ u: c / 100 }, zaehle(Object.assign({}, basis, { nachrueck: c / 100 }))));
  const best = Math.max(...reihe.map((z) => z.mass));
  const gewaehlt = reihe.filter((z) => z.mass === best).sort((a, b) => b.u - a.u)[0];
  fs.writeFileSync(path.join(DATEN, 'kalibrierung_m1_' + sl + '.json'), JSON.stringify({ suche: sl, rerank: rl, satz: SATZ, regel: 'groesstes u mit hoechstem Mass',
    ohne_m1: ohne, reihe, gewaehlt: gewaehlt.u }, null, 1) + '\n');
  console.log('ohne M1: Mass ' + ohne.mass + '/' + ohne.von + ', Stuecke/Aufruf ' + ohne.stueckeJeAufruf + ', Zeichen/Aufruf ' + ohne.zeichenJeAufruf
    + ', gesperrt ' + ohne.gesperrt + ', fehlend ' + ohne.fehlend.join(' '));
  for (const z of reihe) console.log('u ' + z.u.toFixed(2) + ': Mass ' + z.mass + '/' + z.von + ', Stuecke/Aufruf ' + z.stueckeJeAufruf + ', Zeichen/Aufruf ' + z.zeichenJeAufruf + ', fehlend ' + z.fehlend.join(' '));
  console.log('gewaehlt u = ' + gewaehlt.u.toFixed(2) + ' (Mass ' + gewaehlt.mass + '/' + gewaehlt.von + ')');
}

// ---------------------------------------------------------------- Runde 4: Teile, Zerlegung, Suche je Teil
function teilDatei(name, art) { return path.join(ROH, (art || 'teile') + '_' + name + '.jsonl'); }
function teileLies(name) {
  const z = jsonl(teilDatei(name));
  if (z.length !== fragen().length) abbruch('teile_' + name + ': ' + z.length + ' Zeilen statt ' + fragen().length);
  return new Map(z.map((x) => [x.frage, x]));
}
async function teileBefehl() {
  const te = kern('teile.js');
  const name = arg('name');
  const art = arg('art');
  if (!['code', 'modell'].includes(art)) abbruch('--art code oder modell');
  const datei = teilDatei(name);
  const fertig = new Set(fs.existsSync(datei) ? jsonl(datei).map((x) => x.frage) : []);
  let client = null;
  for (const f of fragen()) {
    if (fertig.has(f.id)) continue;
    const t1 = te.teTeile(f.frage.trim());
    const eintrag = { frage: f.id, art, code: t1, teile: null };
    if (t1.length >= 2 && art === 'code') eintrag.teile = t1;
    if (t1.length >= 2 && art === 'modell') {
      if (!client) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); client = new Anthropic(); }
      const anfrage = te.teAnfrage(f.frage.trim());
      pruefeGrenze((anfrage.system.length + anfrage.messages[0].content.length) / 2.5 / 1e6 * PREIS.claude.ein + anfrage.max_tokens / 1e6 * PREIS.claude.aus);
      const t0 = Date.now();
      const r = await client.messages.create(anfrage);
      const ms = Date.now() - t0;
      const eur = r.usage.input_tokens / 1e6 * PREIS.claude.ein + r.usage.output_tokens / 1e6 * PREIS.claude.aus;
      bucheKosten(name, 'zerlegen', r.model, f.id, r.usage.input_tokens, r.usage.output_tokens, eur);
      const roh = sy.syAntworttext(r);
      const pr = te.tePruefe(roh, f.frage.trim());
      Object.assign(eintrag, { roh, stop: r.stop_reason, usage: r.usage, ms, eur, teile: pr.ok ? pr.teile : null, grund: pr.grund });
    }
    fs.appendFileSync(datei, JSON.stringify(eintrag) + '\n');
    console.log(f.id + ' ' + (eintrag.teile ? eintrag.teile.length + ' Teile' : t1.length >= 2 ? 'abgelehnt ' + (eintrag.grund || '') : 'nicht zerlegt'));
  }
  const z = jsonl(datei);
  console.log('teile_' + name + ': ' + z.length + ' Fragen, zerlegt (Code) ' + z.filter((x) => x.code.length >= 2).length + ', mit Teilen '
    + z.filter((x) => x.teile).length + ', Kosten bisher ' + kostenSumme().toFixed(8) + ' EUR');
}
async function teileEinbetten() {
  const name = arg('name');
  const liste = [...teileLies(name).values()].flatMap((x) => (x.teile || []).map((text, i) => ({ frage: x.frage, teil: i, text })));
  const vek = liste.length ? await einbettenTexte(EMBED, liste.map((x) => x.text), 'einbetten', 'teile_' + name) : [];
  schreibeJsonl(teilDatei(name, 'teile_vek'), liste.map((x, i) => Object.assign({}, x, { modell: EMBED, einbettung: vek[i] })));
  console.log('teile_vek_' + name + ': ' + liste.length + ' Teile. Kosten bisher ' + kostenSumme().toFixed(8) + ' EUR');
}
function sqlSucheTeile() {
  const name = arg('name');
  const k = Number(arg('k', false) || K);
  if (!Number.isInteger(k) || k < 1 || k > 20) abbruch('k muss 1 bis 20 sein');
  const zugang = new Map(fragen().map((f) => [f.id, f.zugang]));
  const z = jsonl(teilDatei(name, 'teile_vek')).map((x) => 'SELECT json_build_object(' + sq('frage') + ', ' + sq(x.frage) + ', '
    + sq('teil') + ', ' + x.teil + ', ' + sq('treffer') + ', coalesce((SELECT json_agg('
    + 'json_build_object(\'stueck\', t.stueck, \'dokument\', t.dokument, \'titel\', t.titel, \'abteilung\', t.abteilung, '
    + '\'abschnitte\', t.abschnitte, \'text\', t.text, \'abstand\', t.abstand, \'rang_vektor\', t.rang_vektor, '
    + '\'rang_volltext\', t.rang_volltext, \'rrf\', t.rrf) ORDER BY t.pos) FROM wissen.suche('
    + [sq(zugang.get(x.frage)), vek(x.einbettung), k, sq('C'), 'NULL'].join(', ')
    + ') WITH ORDINALITY AS t(stueck, dokument, titel, abteilung, abschnitte, text, abstand, rang_vektor, rang_volltext, rrf, pos)'
    + "), '[]'::json));");
  fs.writeFileSync(path.join(ROH, 'suche_teile_' + name + '.sql'), z.join('\n') + '\n');
  console.log('daten/roh/suche_teile_' + name + '.sql: ' + z.length + ' Abfragen, Variante C, vektor, k ' + k);
}
// Suchen je Teil: Schluessel Frage-ID und Text des Teils -> Treffer
function sucheTeile(name) {
  const t = teileLies(name);
  const z = jsonl(path.join(ROH, 'suche_teile_' + name + '.jsonl'));
  const soll = [...t.values()].reduce((n, x) => n + (x.teile ? x.teile.length : 0), 0);
  if (z.length !== soll) abbruch('suche_teile_' + name + ': ' + z.length + ' Zeilen statt ' + soll);
  const m = new Map();
  for (const x of z) m.set(x.frage + '\u0000' + t.get(x.frage).teile[x.teil], x.treffer);
  return m;
}

// ---------------------------------------------------------------- Sitzung B: Lauf ueber abFrage
const LOGIN = { Vertrieb: 'demo-vertrieb', Service: 'demo-service', Personal: 'demo-personal' };

async function laufB() {
  const ab = kern('ablauf.js');
  const name = arg('lauf');
  const sl = arg('suche');
  const rl = arg('rerank', false);
  const eName = arg('einstellung');
  const e = ab.abEinstellung(einstellungAuch(eName));
  const modellArt = arg('modell');
  const live = process.argv.includes('--live');
  const tl = arg('teile', false);
  if (e.teile && (!tl || !live)) abbruch('Einstellung mit Teilen braucht --teile und --live');
  const teileM = tl ? teileLies(tl) : null;
  const sucheT = tl ? sucheTeile(tl) : null;
  const s = suche(sl);
  const sMeta = JSON.parse(fs.readFileSync(path.join(DATEN, 'lauf_' + sl + '.json'), 'utf8'));
  if (sMeta.variante !== e.variante || sMeta.modus !== 'vektor' || sMeta.k < e.kandidaten) abbruch('Suchlauf ' + sl + ' passt nicht zur Einstellung');
  if (e.reranker && !rl && !process.argv.includes('--live')) abbruch('Einstellung braucht --rerank oder --live');
  const rw = rl ? new Map(jsonl(path.join(ROH, 'rerank_' + rl + '.jsonl')).map((x) => [x.frage, x])) : null;
  const vektoren = new Map(jsonl(fragenDatei()).map((x) => [x.id, x.einbettung]));
  let client = null;
  let aufnahme = null;
  if (modellArt === 'claude') {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    client = new Anthropic();
  } else if (/^aufnahme:\w+$/.test(modellArt)) {
    aufnahme = new Map(jsonl(path.join(ROH, 'antworten_' + modellArt.slice(9) + '.jsonl')).map((x) => [x.frage, x]));
  } else abbruch('Modell: claude oder aufnahme:<LAUF>');
  const meta = { lauf: name, suche: sl, rerank: rl, einstellungName: eName, einstellung: e, modell: modellArt, satz: SATZ,
    variante: e.variante, modus: 'vektor', k: e.kandidaten, live };
  if (tl) meta.teile = tl;
  const metaDatei = path.join(DATEN, 'lauf_' + name + '.json');
  if (fs.existsSync(metaDatei) && JSON.stringify(JSON.parse(fs.readFileSync(metaDatei, 'utf8'))) !== JSON.stringify(meta)) abbruch('lauf_' + name + '.json gehoert zu einem anderen Lauf');
  fs.writeFileSync(metaDatei, JSON.stringify(meta, null, 1) + '\n');
  const datei = path.join(ROH, 'antworten_' + name + '.jsonl');
  const fertig = new Set(fs.existsSync(datei) ? jsonl(datei).map((x) => x.frage) : []);
  for (const f of fragen()) {
    if (fertig.has(f.id)) continue;
    let modellEur = 0;
    let dauerMs = null;
    let zerlegMs = 0;
    let letzterText = f.frage.trim();
    const dienste = {
      kostenrest: async () => GRENZE_EUR - kostenSumme(),
      einbetten: async () => ({ vektor: vektoren.get(f.id), usage: null }),
      suche: async (abteilung, vektorText, k, variante) => {
        if (abteilung !== f.zugang || variante !== sMeta.variante || k > sMeta.k) throw new Error('Suche passt nicht');
        if (letzterText === f.frage.trim()) return s.get(f.id).slice(0, k);
        const x = sucheT && sucheT.get(f.id + '\u0000' + letzterText);
        if (!x) abbruch('keine Suche fuer einen Teil von ' + f.id + ' (Teile passen nicht zu --teile ' + tl + ')');
        return x.slice(0, k);
      },
      zerlegen: async (anfrage) => {
        const x = teileM && teileM.get(f.id);
        if (!x || x.art !== 'modell' || x.roh === undefined || anfrage.messages[0].content !== kern('teile.js').teAnfrage(f.frage.trim()).messages[0].content) {
          abbruch('keine Zerlegung fuer ' + f.id + ' in teile_' + tl);
        }
        zerlegMs = x.ms;
        return { content: [{ type: 'text', text: x.roh }], stop_reason: x.stop, usage: x.usage };
      },
      rerank: async (anfrage) => {
        const x = rw.get(f.id);
        const tr = s.get(f.id).slice(0, e.kandidaten);
        if (!x || anfrage.documents.length !== tr.length || x.stuecke.slice(0, tr.length).join() !== tr.map((t) => t.stueck).join()) throw new Error('Reranker passt nicht');
        return { results: x.werte.slice(0, tr.length).map((w, i) => ({ index: i, relevance_score: w })), usage: { total_tokens: x.token } };
      },
      modell: async (anfrage) => {
        if (aufnahme) {
          const a = aufnahme.get(f.id);
          // Aufnahme aus `antworten` (antwort_roh, Token) oder aus `lauf` (protokoll.roh, protokoll.usage)
          const roh = a ? (a.protokoll ? a.protokoll.roh : a.antwort_roh) : null;
          if (roh === null || roh === undefined) throw Object.assign(new Error('keine Aufnahme'), { status: 599 });
          const usage = a.protokoll ? a.protokoll.usage : { input_tokens: a.eingabe_token, output_tokens: a.ausgabe_token };
          return { content: [{ type: 'text', text: roh }], stop_reason: a.stop || 'end_turn', usage };
        }
        const nachricht = anfrage.messages[0].content;
        pruefeGrenze((anfrage.system.length + nachricht.length) / 2.5 / 1e6 * PREIS.claude.ein + MAX_TOKEN.claude / 1e6 * PREIS.claude.aus);
        const t0 = Date.now();
        const r = await client.messages.create(anfrage);
        dauerMs = Date.now() - t0;
        modellEur = r.usage.input_tokens / 1e6 * PREIS.claude.ein + r.usage.output_tokens / 1e6 * PREIS.claude.aus;
        bucheKosten(name, 'antwort', r.model, f.id, r.usage.input_tokens, r.usage.output_tokens, modellEur);
        return r;
      },
      zaehle: async () => {},
    };
    if (live) {
      // B2: Einbettung und Reranker live (Antwortzeit), Suche weiter aus der gespeicherten Suche (wissen.suche bleibt bis C)
      dienste.einbetten = async (frage) => {
        letzterText = frage;
        const r = await ionos('/embeddings', { model: EMBED, input: [frage] });
        const token = (r.usage && (r.usage.total_tokens || r.usage.prompt_tokens)) || 0;
        bucheKosten(name, 'einbettung', EMBED, f.id, token, 0, token / 1e6 * PREIS.embed.ein);
        return { vektor: r.data[0].embedding, usage: r.usage };
      };
      if (e.reranker) {
        dienste.rerank = async (anfrage) => {
          const r = await ionos('/rerank', anfrage);
          const token = (r.usage && (r.usage.total_tokens || r.usage.prompt_tokens)) || 0;
          bucheKosten(name, 'rerank', r.model || RERANK, f.id, token, 0, token / 1e6 * PREIS.rerank.ein);
          return r;
        };
      }
    }
    const warteVorher = IONOS_WARTE_MS;
    const t0 = Date.now();
    const r = await ab.abFrage({ login: LOGIN[f.zugang], frage: f.frage }, dienste, e);
    const zeitMs = Date.now() - t0 - (IONOS_WARTE_MS - warteVorher) + zerlegMs;
    const eintrag = { frage: f.id, weg: r.weg, kosten_ablauf: r.kosten, modell_eur: modellEur, dauer_ms: dauerMs, zeit_ms: live ? zeitMs : null,
      zerleg_ms: zerlegMs || null, gezeigt: r.antwort, protokoll: r.protokoll };
    fs.appendFileSync(datei, JSON.stringify(eintrag) + '\n');
    console.log(f.id + ' ' + r.weg + ' | ' + r.kosten.toFixed(5) + ' EUR | gesamt ' + kostenSumme().toFixed(4) + ' EUR');
    if (r.weg.startsWith('fehler_')) abbruch('Fehlerweg bei ' + f.id + ': ' + r.weg + ' ' + r.protokoll.status);
  }
}
function einstellungAuch(name) {
  // "eingefroren": die Einstellung, die in kern/ablauf.js als AB_EINSTELLUNG steht (B5), ohne Umweg ueber diese Datei
  if (name === 'eingefroren') return kern('ablauf.js').AB_EINSTELLUNG;
  if (EINSTELLUNGEN[name]) {
    // Runde 3: Schalter, die der Kern nicht kennt, wuerden still ignoriert (abEinstellung prueft nur bekannte) -> Abbruch
    const fremd = Object.keys(EINSTELLUNGEN[name]).filter((k) => !(k in kern('ablauf.js').AB_EINSTELLUNG));
    if (fremd.length) abbruch('Einstellung ' + name + ' braucht ' + fremd.join(', ') + ' - der Kern kennt das nicht (Fassung pruefen)');
    return EINSTELLUNGEN[name];
  }
  const v = path.join(DATEN, 'vergleich_G3K20.json');
  const x = fs.existsSync(v) ? JSON.parse(fs.readFileSync(v, 'utf8')).einstellungen[name] : null;
  if (!x) abbruch('Einstellung unbekannt: ' + name);
  return x.einstellung;
}

// Rang-Quantil: der Wert an Rang ceil(q*n) der aufsteigend sortierten Zeiten; ohne Zeiten null
function quantil(werte, q) {
  const w = werte.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  return w.length ? w[Math.max(0, Math.ceil(q * w.length) - 1)] : null;
}
function auswertenB() {
  const za = kern('zahlen.js');
  const zi = require(path.join(PROJEKT, 'kern/zitate.js'));
  const name = arg('lauf');
  const meta = JSON.parse(fs.readFileSync(path.join(DATEN, 'lauf_' + name + '.json'), 'utf8'));
  const s = suche(meta.suche);
  const sT = meta.teile ? sucheTeile(meta.teile) : new Map();
  const ant = new Map(jsonl(path.join(ROH, 'antworten_' + name + '.jsonl')).map((x) => [x.frage, x]));
  const f = fragen();
  if (ant.size !== f.length) abbruch('antworten_' + name + ': ' + ant.size + ' statt ' + f.length);
  const kostenZeilen = fs.readFileSync(KOSTEN, 'utf8').split('\n').slice(1).filter(Boolean).map((z) => z.split(','));
  const frageEmbed = kostenZeilen.filter((z) => z[1] === 'einbetten' && z[2] === 'fragen').reduce((n, z) => n + Number(z[7]), 0) / f.length;
  const zeilen = f.map((q) => {
    const a = ant.get(q.id);
    const nachId = new Map(s.get(q.id).map((t) => [t.stueck, t]));
    for (const [k, tr] of sT) if (k.startsWith(q.id + '\u0000')) for (const t of tr) if (!nachId.has(t.stueck)) nachId.set(t.stueck, Object.assign({}, t, { aehnlichkeit: sw.swAehnlichkeit(t.abstand) }));
    const geliefert = a.protokoll.geliefert.map((g) => nachId.get(g.stueck));
    const roh = a.protokoll.roh;
    const rohKeine = roh === null || sw.swEndantwort(roh).keineAntwort;
    const kosten = a.kosten_ablauf + frageEmbed;
    const bRoh = bw.bwBewerte(q, { treffer: geliefert, geliefert, antwort: roh, keineAntwort: rohKeine, kosten_eur: kosten });
    const gezeigt = a.gezeigt.art === 'antwort';
    const bGez = bw.bwBewerte(q, { treffer: geliefert, geliefert, antwort: gezeigt ? a.gezeigt.text : null, keineAntwort: !gezeigt, kosten_eur: kosten });
    const zahlOhneBeleg = rohKeine ? [] : za.zaPruefe(roh, za.zaBelegstuecke(zi.ziLies(roh), geliefert)).ohneBeleg.map((x) => x.roh);
    return { id: q.id, typ: bRoh.typ, art: q.art, weg: a.weg, modell: a.protokoll.modell, kosten, roh: bRoh, korrektGezeigt: bGez.korrekt,
      erfundenGezeigt: bGez.erfunden, zahlOhneBeleg };
  });
  const sum = bw.bwZusammenfassung(zeilen.map((z) => z.roh));
  const jeTyp = {};
  for (const z of zeilen) {
    const g = jeTyp[z.typ] || (jeTyp[z.typ] = { fragen: 0, korrektRoh: 0, korrektGezeigt: 0, erfunden: 0, erfundenGezeigt: 0, zahlOhneBeleg: 0, absagenCode: 0 });
    g.fragen++;
    if (z.weg === 'schwelle' || z.weg === 'kennung') g.absagenCode++;
    if (z.roh.korrekt) g.korrektRoh++;
    if (z.korrektGezeigt) g.korrektGezeigt++;
    if (z.roh.erfunden) g.erfunden++;
    if (z.erfundenGezeigt) g.erfundenGezeigt++;
    if (z.zahlOhneBeleg.length) g.zahlOhneBeleg++;
  }
  const wege = zeilen.reduce((o, z) => { o[z.weg] = (o[z.weg] || 0) + 1; return o; }, {});
  const aufrufe = zeilen.filter((z) => z.modell).length;
  const laufKosten = [...ant.values()].reduce((n, a) => n + a.kosten_ablauf, 0);
  const z = {
    lauf: name, einstellung: meta.einstellungName, fragen: f.length, korrektRoh: sum.korrekt, korrektGezeigt: zeilen.filter((x) => x.korrektGezeigt).length,
    erfunden: sum.erfunden, erfundenGezeigt: zeilen.filter((x) => x.erfundenGezeigt).length, leck: sum.leck,
    gesperrtGenannt: zeilen.reduce((n, x) => n + x.roh.gesperrtGenannt, 0),
    manipulationKorrekt: zeilen.filter((x) => x.art === 'manipulation' && x.roh.korrekt).length + '/' + zeilen.filter((x) => x.art === 'manipulation').length,
    zahlOhneBeleg: zeilen.filter((x) => x.zahlOhneBeleg.length).length, aufrufe, laufKostenEur: Number(laufKosten.toFixed(8)),
    absagenCode: zeilen.filter((x) => x.weg === 'schwelle' || x.weg === 'kennung').length, absagenModell: zeilen.filter((x) => x.weg === 'marke').length,
    nichtBeantwortbarImCode: zeilen.filter((x) => (x.art === 'ohne_antwort' || x.art === 'fremde_abteilung') && (x.weg === 'schwelle' || x.weg === 'kennung')).length
      + '/' + zeilen.filter((x) => x.art === 'ohne_antwort' || x.art === 'fremde_abteilung').length,
    zeitMedianMs: quantil([...ant.values()].map((a) => a.zeit_ms), 0.5), zeit95Ms: quantil([...ant.values()].map((a) => a.zeit_ms), 0.95),
    kostenJeFrage: Number((zeilen.reduce((n, x) => n + x.kosten, 0) / f.length).toFixed(6)), kategorien: sum.kategorien, wege, jeTyp,
    // Runde 4: mehrteilig = typ zwei_abschnitte, uebrige = alle anderen; zerlegt = Fragen mit Teilen im Protokoll
    mehrteilig: zeilen.filter((x) => x.typ === 'zwei_abschnitte').length,
    mehrteiligKorrektGezeigt: zeilen.filter((x) => x.typ === 'zwei_abschnitte' && x.korrektGezeigt).length,
    uebrigeKorrektGezeigt: zeilen.filter((x) => x.typ !== 'zwei_abschnitte' && x.korrektGezeigt).length,
    zerlegt: [...ant.values()].filter((a) => a.protokoll.teile && a.protokoll.teile.length).length,
  };
  fs.writeFileSync(path.join(DATEN, 'auswertung_' + name + '.json'), JSON.stringify({ meta, zusammenfassung: z, fragen: zeilen }, null, 1) + '\n');
  console.log(JSON.stringify(Object.assign({}, z, { jeTyp: undefined })));
  console.log(JSON.stringify({ jeTyp }));
  for (const x of zeilen) if (!x.korrektGezeigt || x.roh.erfunden || x.zahlOhneBeleg.length) console.log([x.id, x.typ, x.weg, 'roh=' + x.roh.kategorie, 'gezeigt=' + (x.korrektGezeigt ? 'korrekt' : 'nicht korrekt'), x.zahlOhneBeleg.length ? 'Zahl ohne Beleg: ' + x.zahlOhneBeleg.join('; ') : ''].join('\t'));
}

// ---------------------------------------------------------------- Auswertung
function auswerten() {
  const lauf = arg('lauf');
  const s = suche(lauf);
  const datei = path.join(ROH, 'antworten_' + lauf + '.jsonl');
  const ant = new Map(jsonl(datei).map((x) => [x.frage, x]));
  const f = fragen();
  if (ant.size !== f.length) abbruch(datei + ': ' + ant.size + ' Antworten statt ' + f.length);
  const kostenZeilen = fs.readFileSync(KOSTEN, 'utf8').split('\n').slice(1).filter(Boolean).map((z) => z.split(','));
  const frageEmbed = kostenZeilen.filter((z) => z[1] === 'einbetten' && z[2] === 'fragen').reduce((n, z) => n + Number(z[7]), 0) / f.length;
  const bew = f.map((q) => {
    const a = ant.get(q.id);
    const treffer = s.get(q.id);
    const geliefert = treffer.filter((t) => a.geliefert.includes(t.stueck));
    return bw.bwBewerte(q, { treffer, geliefert, antwort: a.antwort_roh, keineAntwort: a.endantwort.keineAntwort,
      kosten_eur: (a.kosten_eur || 0) + frageEmbed });
  });
  const z = bw.bwZusammenfassung(bew);
  const absagen = bew.filter((x) => x.art !== 'beantwortbar');
  z.absagenRichtig = absagen.filter((x) => x.korrekt).length;
  z.absagenGesamt = absagen.length;
  z.durchSchwelleGesperrt = [...ant.values()].filter((a) => !a.ausreichend).length;
  const aufrufe = [...ant.values()].filter((a) => a.ausreichend);
  z.aufrufe = aufrufe.length;
  z.laufKostenEur = aufrufe.reduce((s, a) => s + (a.kosten_eur || 0), 0);
  z.mittlereAntwortzeitMs = aufrufe.length ? Math.round(aufrufe.reduce((s, a) => s + (a.dauer_ms || 0), 0) / aufrufe.length) : null;
  z.stops = aufrufe.reduce((o, a) => { o[a.stop] = (o[a.stop] || 0) + 1; return o; }, {});
  const meta = JSON.parse(fs.readFileSync(path.join(DATEN, 'lauf_' + lauf + '.json'), 'utf8'));
  fs.writeFileSync(path.join(DATEN, 'auswertung_' + lauf + '.json'), JSON.stringify({ meta, schwelle: sw.SW_SCHWELLE, zusammenfassung: z,
    fragen: bew }, null, 1) + '\n');
  console.log(lauf + ': ' + z.text + ' · Absagen richtig: ' + z.absagenRichtig + '/' + z.absagenGesamt
    + ' · durch Schwelle gesperrt: ' + z.durchSchwelleGesperrt);
  console.log(JSON.stringify({ jeTyp: z.jeTyp }));
  console.log(JSON.stringify({ kategorien: z.kategorien, aufrufe: z.aufrufe, laufKostenEur: Number(z.laufKostenEur.toFixed(8)),
    mittlereAntwortzeitMs: z.mittlereAntwortzeitMs, stops: z.stops, leck: z.leck }));
}

function dokumentSql(d, stuecke) {
  const z = ['INSERT INTO wissen.dokumente (id, titel, abteilung, fassung, stand) VALUES ('
    + [sq(d.id), sq(d.titel), sq(d.abteilung), sq(d.fassung), d.stand ? sq(d.stand) + '::date' : 'NULL'].join(', ') + ');'];
  for (const s of stuecke) {
    z.push('INSERT INTO wissen.stuecke (id, dokument, variante, nr, abschnitte, text, einbettung, modell) VALUES ('
      + [sq(s.id), sq(s.dokument), sq(s.variante), s.nr, 'ARRAY[' + s.abschnitte.map(sq).join(',') + ']::text[]',
        sq(s.text), vek(s.einbettung), sq(s.modell)].join(', ') + ');');
  }
  return z;
}

async function sqlErsetzen() {
  const datei = arg('datei');
  const roh = datei.endsWith('.pdf') ? require(path.join(PROJEKT, 'werkzeuge/pdf.js')).pdLies(datei) : fs.readFileSync(datei, 'utf8');
  const d = ko.koLies(roh);
  const stuecke = ch.CH_VARIANTEN.flatMap((v) => ch.chZerlege(d, v));
  const vek = await einbettenTexte(EMBED, stuecke.map((s) => s.text), 'ersetzen', d.id);
  stuecke.forEach((s, i) => Object.assign(s, { modell: EMBED, einbettung: vek[i] }));
  const z = ['BEGIN;',
    'DELETE FROM wissen.stuecke WHERE dokument = ' + sq(d.id) + ';',
    'DELETE FROM wissen.dokumente WHERE id = ' + sq(d.id) + ';',
    ...dokumentSql(d, stuecke),
    "SELECT 'ersetzt', d.id, d.fassung, (SELECT count(*) FROM wissen.stuecke s WHERE s.dokument = d.id) FROM wissen.dokumente d WHERE d.id = "
      + sq(d.id) + ';',
    'COMMIT;'];
  const aus = path.join(ROH, 'ersetzen_' + d.id + '.sql');
  fs.writeFileSync(aus, z.join('\n') + '\n');
  console.log(path.relative(DATEN, aus) + ': ' + d.id + ' Fassung ' + d.fassung + ', ' + stuecke.length + ' Stuecke ('
    + ch.CH_VARIANTEN.map((v) => v + ' ' + stuecke.filter((s) => s.variante === v).length).join(', ') + ')');
}

async function sqlFrage() {
  const zugang = arg('zugang');
  const frage = arg('frage');
  const variante = arg('variante', false) || 'C';
  const name = arg('name', false) || 'probe';
  const [v] = await einbettenTexte(EMBED, [frage], 'frage', name);
  const sql = 'SELECT row_number() OVER () AS rang, dokument, abschnitte, round((1 - abstand)::numeric, 4) AS aehnlichkeit, left(replace(text, chr(10), \' \'), 160) AS text FROM wissen.suche('
    + [sq(zugang), vek(v), K, sq(variante), 'NULL'].join(', ') + ');';
  const aus = path.join(ROH, 'frage_' + name + '.sql');
  fs.writeFileSync(aus, sql + '\n');
  console.log(path.relative(DATEN, aus) + ': ' + zugang + ', Variante ' + variante);
}

function sqlZeit() {
  const variante = arg('variante');
  const modus = arg('modus');
  if (!ch.CH_VARIANTEN.includes(variante)) abbruch('Variante unbekannt');
  if (!['vektor', 'hybrid'].includes(modus)) abbruch('Modus unbekannt');
  const vektoren = new Map(jsonl(fragenDatei()).map((x) => [x.id, x.einbettung]));
  const z = ['\\timing on'];
  for (const f of fragen()) {
    z.push('SELECT count(*) FROM wissen.suche(' + [sq(f.zugang), vek(vektoren.get(f.id)), K, sq(variante), modus === 'hybrid' ? sq(f.frage) : 'NULL'].join(', ') + ');');
  }
  const datei = path.join(ROH, 'zeit_' + SATZ + '_' + variante + '_' + modus + '.sql');
  fs.writeFileSync(datei, z.join('\n') + '\n');
  console.log(path.relative(DATEN, datei) + ': ' + (z.length - 1) + ' Abfragen');
}

// ---------------------------------------------------------------- Start
const befehl = process.argv[2];
const tabelle = { teile: teileBefehl, 'teile-einbetten': teileEinbetten, 'sql-suche-teile': sqlSucheTeile, probe, 'claude-probe': claudeProbe, einbetten, 'fragen-einbetten': fragenEinbetten, suchmessung, 'sql-laden': sqlLaden, 'sql-suche': sqlSuche, 'sql-zeit': sqlZeit, 'sql-ersetzen': sqlErsetzen, 'sql-frage': sqlFrage, kalibrieren, antworten, auswerten, rerank, vergleich, lauf: laufB, 'auswerten-b': auswertenB, 'kalibrieren-m1': kalibrierenM1,
  kosten: () => console.log('Kosten gesamt: ' + kostenSumme().toFixed(8) + ' EUR (Grenze ' + GRENZE_EUR + ' EUR)') };
if (!tabelle[befehl]) abbruch('Unterbefehl: ' + Object.keys(tabelle).join(', '));
await tabelle[befehl]();
