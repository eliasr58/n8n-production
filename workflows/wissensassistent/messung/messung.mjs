#!/usr/bin/env node
// Messlaeufer des Wissensassistenten (Messreihe R1-R5 vom 15.12.2026): Korpus einbetten, Suche vorbereiten, Antworten holen, auswerten.
//
// Schluessel nur aus der Umgebung, nie ausgegeben, nie in eine Datei:
//   IONOS_API_TOKEN  fuer Embeddings und Qwen (z. B. `set -a; . ~/.config/roehrner/ionos-kunden.env; set +a`)
//   Claude ueber das SDK: ANTHROPIC_API_KEY oder eine Anmeldung mit `ant auth login`
// Kosten: jede bezahlte Anfrage steht mit Token und Euro in daten/kosten.csv. Vor jeder Anfrage wird geprueft, ob
// bisherige Kosten + schlimmster Fall der Anfrage die Grenze von 10 EUR (Rahmen Elias 15.12.2026, 16:45, Nr. 3; vorher 5 EUR)
// ueberschreiten; dann Abbruch mit Exit 3. Mit --bis <EUR> zusaetzlich eine Grenze fuer die bisherigen Kosten insgesamt
// (Plan einer Sitzung), ebenfalls Exit 3.
// Fragensatz: MESSUNG_SATZ=alt (Standard, 50 Testfragen, R1-R5) oder entwicklung (50 alte + 40 neue aus
// beispiele/fragen_neu.json, Ausbau V2). Dokumente: beispiele/korpus/*.md und *.pdf (PDF ueber werkzeuge/pdf.js, lokal).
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
//   sql-suche --lauf L --variante V --modus vektor|hybrid    SQL der Suche (als wissen_app) nach daten/roh/suche_L.sql
//   kalibrieren --lauf L                     Aehnlichkeit des besten Treffers je Frage, Vorschlag fuer die Schwelle
//   claude-probe                             ein Probeaufruf claude-sonnet-5-5 (ein Satz), gleicher Weg wie antworten
//   antworten --lauf L --modell claude|qwen  Antworten auf die gelieferten Stuecke (bezahlt)
//   auswerten --lauf L                       Bewertung mit werkzeuge/bewertung.js nach daten/auswertung_L.json
//   sql-zeit --variante V --modus vektor|hybrid   SQL mit \\timing je Frage (als wissen_app) nach daten/roh/zeit_<SATZ>_V_M.sql
//   sql-ersetzen --datei D                   ein Dokument (md oder pdf) zerlegen (A, B, C), einbetten und SQL fuer das Ersetzen in
//                                            EINER Transaktion (alte Stuecke und Kopf weg, neue rein; als wissen_import) nach daten/roh/ersetzen_<ID>.sql
//   sql-frage --zugang Z --frage F [--variante C] [--name N]  eine Frage einbetten, SQL der Suche (als wissen_app) nach daten/roh/frage_<N>.sql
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
const CLAUDE = sy.SY_MODELL;
const GRENZE_EUR = 10.0;
const SATZ = process.env.MESSUNG_SATZ || 'alt';
if (!['alt', 'entwicklung'].includes(SATZ)) { console.error('ABBRUCH: MESSUNG_SATZ unbekannt'); process.exit(1); }
// EUR je 1 Mio. Token: IONOS laut cloud.ionos.de/preise (abgerufen 14.12.2026), Claude laut Referenz (USD, 1:1 gezaehlt)
const PREIS = {
  embed: { ein: 0.02, aus: 0 },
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
function fragen() {
  const lies = (n) => JSON.parse(fs.readFileSync(path.join(PROJEKT, 'beispiele', n), 'utf8')).fragen;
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
async function ionos(pfad, body) {
  for (let versuch = 0; ; versuch++) {
    const r = await fetch(IONOS + pfad, { method: 'POST',
      headers: { Authorization: 'Bearer ' + ionosToken(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const text = await r.text();
    if (r.status === 429 && versuch < 8) {
      const warte = Math.min(60, Number(r.headers.get('retry-after')) || 5 * 2 ** versuch);
      console.error('IONOS 429, warte ' + warte + ' s (Versuch ' + (versuch + 1) + ')');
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
  const vek = await einbettenTexte(EMBED, f.map((q) => q.frage), 'einbetten', 'fragen');
  schreibeJsonl(fragenDatei(), f.map((q, i) => ({ id: q.id, modell: EMBED, einbettung: vek[i] })));
  console.log('Fragen: ' + f.length + ', Dimension ' + vek[0].length + '. Kosten bisher ' + kostenSumme().toFixed(8) + ' EUR');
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
  const vektoren = new Map(jsonl(fragenDatei()).map((x) => [x.id, x.einbettung]));
  const z = [];
  for (const f of fragen()) {
    const voll = modus === 'hybrid' ? sq(f.frage) : 'NULL';
    z.push('SELECT json_build_object(' + sq('frage') + ', ' + sq(f.id) + ', ' + sq('treffer') + ', coalesce((SELECT json_agg('
      + 'json_build_object(\'stueck\', t.stueck, \'dokument\', t.dokument, \'titel\', t.titel, \'abteilung\', t.abteilung, '
      + '\'abschnitte\', t.abschnitte, \'text\', t.text, \'abstand\', t.abstand, \'rang_vektor\', t.rang_vektor, '
      + '\'rang_volltext\', t.rang_volltext, \'rrf\', t.rrf) ORDER BY t.pos) FROM wissen.suche('
      + [sq(f.zugang), vek(vektoren.get(f.id)), K, sq(variante), voll].join(', ')
      + ') WITH ORDINALITY AS t(stueck, dokument, titel, abteilung, abschnitte, text, abstand, rang_vektor, rang_volltext, rrf, pos)'
      + "), '[]'::json));");
  }
  fs.writeFileSync(path.join(ROH, 'suche_' + lauf + '.sql'), z.join('\n') + '\n');
  fs.writeFileSync(path.join(DATEN, 'lauf_' + lauf + '.json'), JSON.stringify({ lauf, variante, modus, k: K, satz: SATZ }, null, 1) + '\n');
  console.log('daten/roh/suche_' + lauf + '.sql: ' + z.length + ' Abfragen, Variante ' + variante + ', ' + modus);
}

function suche(lauf) {
  const datei = path.join(ROH, 'suche_' + lauf + '.jsonl');
  const zeilen = jsonl(datei);
  if (zeilen.length !== fragen().length) abbruch(datei + ': ' + zeilen.length + ' Zeilen statt ' + fragen().length);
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
const tabelle = { probe, 'claude-probe': claudeProbe, einbetten, 'fragen-einbetten': fragenEinbetten, suchmessung, 'sql-laden': sqlLaden, 'sql-suche': sqlSuche, 'sql-zeit': sqlZeit, 'sql-ersetzen': sqlErsetzen, 'sql-frage': sqlFrage, kalibrieren, antworten, auswerten,
  kosten: () => console.log('Kosten gesamt: ' + kostenSumme().toFixed(8) + ' EUR (Grenze ' + GRENZE_EUR + ' EUR)') };
if (!tabelle[befehl]) abbruch('Unterbefehl: ' + Object.keys(tabelle).join(', '));
await tabelle[befehl]();
