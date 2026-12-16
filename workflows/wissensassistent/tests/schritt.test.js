'use strict';
// Seit 15.12.2026 (Ausbau V2, Sitzung C): der Code-Knoten "Schritt" aus dem Export, so ausgefuehrt, wie n8n ihn ausfuehrt (Rumpf einer
// async-Funktion, ohne require), mit einem nachgebildeten $ und der Schleife "Schritt" -> "Was fehlt?" -> Dienst-Knoten -> "Schritt".
// Geprueft wird der Treiber: Er liest die Dienst-Knoten wie n8n sie ablegt (Postgres: Fehler auf Ausgang 1; HTTP: volle Antwort mit
// statusCode) und kommt zum selben Ergebnis wie abFrage mit denselben Diensten. Die Schleife selbst belegt erst der Lauf am Server.
// Seit 16.12.2026 (Sitzung F, Z2): Dienst `zerlegen` im Knoten "Teilfragen formulieren", wiederholte Dienste (der n-te Aufruf ist der
// n-te Lauf des Knotens), `teilfragen` in der Antwort; der Nachbau legt deshalb je Knoten alle Laeufe ab.
// WA_WORKFLOW=<datei> prueft einen Entwurf vor dem Einspielen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ab = require('../kern/ablauf.js');

const DATEI = process.env.WA_WORKFLOW || path.join(__dirname, '..', 'workflows', 'wissensassistent.json');
const WF = JSON.parse(fs.readFileSync(DATEI, 'utf8'));
const KNOTEN = Object.fromEntries(WF.nodes.map((n) => [n.name, n]));
const REIHE = ['kostenrest', 'zerlegen', 'einbetten', 'suche', 'rerank', 'modell', 'ende'];
const DIENSTKNOTEN = { kostenrest: 'Kostenrest lesen', zerlegen: 'Teilfragen formulieren', einbetten: 'Frage einbetten', suche: 'Suche',
  rerank: 'Reranker', modell: 'Claude fragen' };

const TREFFER = [
  { stueck: 'SV-20/C/6', dokument: 'SV-20', titel: 'Wartung LR-DZ 630', abteilung: 'Service', abschnitte: ['6'],
    text: 'Die Spannkraftueberwachung schaltet unter 17 bar ab.', abstand: 0.3 },
  { stueck: 'AL-04/C/2', dokument: 'AL-04', titel: 'Arbeitsschutz', abteilung: 'Allgemein', abschnitte: ['2'], text: 'Schutzbrille tragen.', abstand: 0.4 },
  { stueck: 'PE-37/C/5', dokument: 'PE-37', titel: 'Umzug', abteilung: 'Personal', abschnitte: ['5'], text: 'Umzugspauschale 2.400 Euro.', abstand: 0.2 },
];
const ANTWORT = 'Unter 17 bar schaltet sie ab [SV-20 §6].';
const http = (status, body) => [[{ json: status === null ? { error: 'The connection was aborted' } : { statusCode: status, body } }]];
const pg = (zeilen) => (zeilen === null ? [[], [{ json: { error: 'Fehler' } }]] : [zeilen.map((z) => ({ json: z })), []]);

// Dienste in der Form, in der n8n sie ablegt (Ausgaenge des Knotens), dazu dieselben Dienste fuer abFrage direkt
function dienste(o) {
  const werte = Object.assign({ rest: '9.5', einbetten: 200, suche: TREFFER, rerank: 200, scores: [0.9, 0.3], modell: 200, text: ANTWORT }, o);
  const n8n = {
    kostenrest: () => pg(werte.rest === null ? null : [{ rest: werte.rest }]),
    einbetten: () => (werte.einbetten === 200 ? http(200, { data: [{ embedding: new Array(1024).fill(0.01) }], usage: { total_tokens: 20 } })
      : http(werte.einbetten, 'nicht gefunden')),
    suche: () => pg(werte.suche === null ? null : (werte.suche.length ? werte.suche : [{}])),
    rerank: (a) => (werte.rerank === 200 ? http(200, { results: a[0].documents.map((_, i) => ({ index: i, relevance_score: werte.scores[i] })),
      usage: { total_tokens: 100 } }) : http(werte.rerank, 'nicht gefunden')),
    modell: () => (werte.modell === 200 ? http(200, { content: [{ type: 'text', text: werte.text }], stop_reason: 'end_turn',
      usage: { input_tokens: 1000, output_tokens: 50 } }) : http(werte.modell, { type: 'error' })),
  };
  const fehler = (status) => { throw Object.assign(new Error('x'), { status: status === null ? undefined : status }); };
  const direkt = {
    kostenrest: async () => (werte.rest === null ? fehler(null) : werte.rest),
    einbetten: async () => (werte.einbetten === 200 ? { vektor: new Array(1024).fill(0.01), usage: { total_tokens: 20 } } : fehler(werte.einbetten)),
    suche: async () => (werte.suche === null ? fehler(null) : werte.suche),
    rerank: async (a) => (werte.rerank === 200 ? { results: a.documents.map((_, i) => ({ index: i, relevance_score: werte.scores[i] })),
      usage: { total_tokens: 100 } } : fehler(werte.rerank)),
    modell: async () => (werte.modell === 200 ? { content: [{ type: 'text', text: werte.text }], stop_reason: 'end_turn',
      usage: { input_tokens: 1000, output_tokens: 50 } } : fehler(werte.modell)),
    zaehle: async (login, kosten, f, art, v) => { direkt.zaehlung = { login, kosten, fehler: f, art, teilfragenVerworfen: v }; },
    zaehlung: null,
  };
  return { n8n, direkt };
}

// n8n nachgebildet: $(<Knoten>).isExecuted / .all(ausgang, lauf) / .first(); letzter Lauf, wenn keiner genannt
async function lauf(login, frage, d) {
  const laeufe = { Webhook: [{ main: [[{ json: { headers: { 'x-wa-login': login }, body: { frage } } }]] }] };
  const $ = (name) => ({
    get isExecuted() { return Object.prototype.hasOwnProperty.call(laeufe, name); },
    all(ausgang, nr) {
      const l = laeufe[name] || [];
      const x = l[nr === undefined ? l.length - 1 : nr];
      return (x && x.main[ausgang || 0]) || [];
    },
    first(ausgang, nr) { return this.all(ausgang, nr)[0]; },
  });
  const code = KNOTEN.Schritt.parameters.jsCode;
  const reihe = [];
  const schluessel = [];
  for (let i = 0; i < 20; i++) {
    const aus = await vm.runInNewContext('(async () => {\n' + code + '\n})()', { $ });
    assert.equal(aus.length, 1);
    const j = JSON.parse(JSON.stringify(aus[0].json));
    (laeufe.Schritt = laeufe.Schritt || []).push({ main: [aus] });
    assert.ok(REIHE.includes(j.naechstes), String(j.naechstes));
    // "Was fehlt?" (Switch): das Item des Schritts auf dem Ausgang des naechsten Dienstes, die uebrigen Ausgaenge leer
    (laeufe['Was fehlt?'] = laeufe['Was fehlt?'] || []).push({ main: REIHE.map((x) => (x === j.naechstes ? aus : [])) });
    if (j.naechstes === 'ende') return { j, reihe, schluessel, laeufe };
    reihe.push(j.naechstes);
    schluessel.push(j.schluessel);
    // Dienst-Knoten: jeder Aufruf ein weiterer Lauf des Knotens
    (laeufe[DIENSTKNOTEN[j.naechstes]] = laeufe[DIENSTKNOTEN[j.naechstes]] || []).push({ main: d.n8n[j.naechstes](j.argumente) });
  }
  throw new Error('mehr als 19 Schritte');
}

test('Export: Knoten und Kanten der Schleife, Switch-Reihenfolge = Kanten, jeder Dienst-Ausgang zurueck zu Schritt', () => {
  assert.deepEqual(Object.keys(KNOTEN).sort(), ['Antworten', 'Antworten trotz Zählfehler', 'Claude fragen', 'Fehler antworten', 'Fehler melden',
    'Fehler zählen', 'Fehler?', 'Frage einbetten', 'Kostenrest lesen', 'Reranker', 'Schritt', 'Suche', 'Teilfragen formulieren', 'Was fehlt?',
    'Webhook', 'Zählen', 'Zählen nötig?']);
  const k = (q) => WF.connections[q].main.map((a) => a.map((x) => x.node));
  const m = /^=\{\{ (\[.*\])\.indexOf\(\$json\.naechstes\) \}\}$/.exec(KNOTEN['Was fehlt?'].parameters.output);
  assert.ok(m, 'Switch-Ausdruck');
  assert.deepEqual(JSON.parse(m[1]), REIHE);
  assert.equal(KNOTEN['Was fehlt?'].parameters.numberOutputs, REIHE.length);
  assert.deepEqual(k('Was fehlt?'), REIHE.map((d) => [d === 'ende' ? 'Fehler?' : DIENSTKNOTEN[d]]));
  for (const n of Object.values(DIENSTKNOTEN)) assert.ok(k(n).length >= 1 && k(n).every((a) => a.length === 1 && a[0] === 'Schritt'), n);
  assert.deepEqual([k('Kostenrest lesen').length, k('Suche').length], [2, 2], 'Postgres: Fehlerausgang ebenfalls zu Schritt');
  assert.deepEqual([KNOTEN['Kostenrest lesen'].onError, KNOTEN.Suche.onError, KNOTEN.Suche.alwaysOutputData], ['continueErrorOutput', 'continueErrorOutput', true]);
  for (const n of ['Frage einbetten', 'Reranker', 'Claude fragen', 'Teilfragen formulieren']) {
    assert.equal(KNOTEN[n].onError, 'continueRegularOutput', n);
    assert.deepEqual(KNOTEN[n].parameters.options.response.response, { neverError: true, fullResponse: true }, n);
  }
  assert.ok(KNOTEN.Reranker.parameters.url.endsWith('/v1/rerank'));
  // Teilfragen (Sitzung F): gleicher Aufruf wie "Claude fragen" (Adresse, Credential-Typ, Kopfzeilen, Rumpf aus den Argumenten)
  assert.deepEqual(KNOTEN['Teilfragen formulieren'].parameters, KNOTEN['Claude fragen'].parameters);
  assert.equal(KNOTEN['Teilfragen formulieren'].onError, 'continueRegularOutput');
  assert.ok(KNOTEN['Teilfragen formulieren'].parameters.url.endsWith('/v1/messages'));
  assert.deepEqual(Object.keys(KNOTEN['Teilfragen formulieren'].credentials || {}), ['anthropicApi']);
  assert.deepEqual([k('Fehler?'), k('Zählen nötig?'), k('Zählen')], [[['Fehler zählen'], ['Zählen nötig?']], [['Zählen'], ['Antworten']],
    [['Antworten'], ['Antworten trotz Zählfehler']]]);
  for (const n of ['Antworten', 'Antworten trotz Zählfehler']) {
    assert.ok(KNOTEN[n].parameters.responseBody.startsWith("={{ JSON.stringify(Object.assign({}, $('Fehler?').first().json.antwort, "
      + "Array.isArray($('Fehler?').first().json.teilfragen) ? { teilfragen: $('Fehler?').first().json.teilfragen } : {}, { zeiten_ms:"), n);
  }
  assert.ok(KNOTEN['Fehler antworten'].parameters.responseBody.startsWith("={{ JSON.stringify(Object.assign({}, $('Fehler?').first().json.antwort, { zeiten_ms:"));
  assert.deepEqual([KNOTEN.Antworten.parameters.options.responseCode, KNOTEN['Fehler antworten'].parameters.options.responseCode], [200, 503]);
  // Sitzung H (16.12.2026): fuenftes Argument teilfragenVerworfen; Reranker-Zeitgrenze 10 s je Aufruf (Entscheidung 2)
  for (const n of ['Zählen', 'Fehler zählen']) {
    assert.equal(KNOTEN[n].parameters.query, 'SELECT wissen.zaehle($1, $2::numeric, $3::boolean, $4, $5::boolean)', n);
    assert.equal(KNOTEN[n].parameters.options.queryReplacement, '={{ [ $json.zaehlung.login, $json.zaehlung.kosten, $json.zaehlung.fehler, '
      + '$json.zaehlung.art, $json.zaehlung.teilfragenVerworfen ] }}', n);
  }
  assert.equal(KNOTEN.Reranker.parameters.options.timeout, 10000, 'Reranker: Zeitgrenze 10 s');
  assert.deepEqual(['Frage einbetten', 'Claude fragen', 'Teilfragen formulieren'].map((n) => KNOTEN[n].parameters.options.timeout), [30000, 120000, 120000]);
});

test('Schritt im Export: jeder Weg wie abFrage (Antwort, Zaehlung, Fehler, Meldung), Dienste in Aufrufreihenfolge', async () => {
  const faelle = [
    ['antwort', 'demo-service', {}], ['login unbekannt', 'demo-allgemein', {}], ['rest klein', 'demo-service', { rest: '0.01' }],
    ['rest Postgres-Fehler', 'demo-service', { rest: null }], ['einbettung 404', 'demo-service', { einbetten: 404 }],
    ['einbettung ohne Antwort', 'demo-service', { einbetten: null }], ['suche Postgres-Fehler', 'demo-service', { suche: null }],
    ['suche 0 Zeilen', 'demo-service', { suche: [], rerank: 400 }], ['reranker 404', 'demo-service', { rerank: 404 }],
    ['reranker Zeitueberschreitung', 'demo-service', { rerank: null }], ['schwelle', 'demo-service', { scores: [0.2, 0.1] }],
    ['marke', 'demo-service', { text: 'KEINE_ANTWORT' }], ['zahl ohne Beleg', 'demo-service', { text: ANTWORT.replace('17', '18') }],
    ['modell 529', 'demo-service', { modell: 529 }],
  ];
  const wege = new Set();
  for (const [name, login, o] of faelle) {
    const d = dienste(o);
    const a = await ab.abFrage({ login, frage: 'Spanndruck an der LR-DZ 630?' }, d.direkt, ab.AB_EINSTELLUNG);
    const { j, reihe } = await lauf(login, 'Spanndruck an der LR-DZ 630?', dienste(o));
    wege.add(a.weg);
    assert.deepEqual(j.antwort, JSON.parse(JSON.stringify(a.antwort)), name);
    // Zeiten (Sitzung D): genau die gelaufenen Dienste, je eine Dauer in ms; Start und Abgabe als Zahlen; kein Inhalt
    assert.deepEqual(Object.keys(j.uhr.zeiten), reihe, name + ': Zeiten je gelaufenem Dienst');
    assert.ok(Object.values(j.uhr.zeiten).every((x) => Number.isInteger(x) && x >= 0), name);
    assert.ok(Number.isInteger(j.uhr.start) && Number.isInteger(j.uhr.ab) && j.uhr.ab >= j.uhr.start, name);
    assert.deepEqual(Object.keys(j.uhr).sort(), ['ab', 'start', 'zeiten'], name);
    assert.deepEqual([j.fehler, j.meldung], [a.weg.startsWith('fehler_'), ab.abMeldung(a.weg, a.protokoll.status)], name);
    assert.equal(j.zaehlen, d.direkt.zaehlung !== null, name);
    if (j.zaehlen) assert.deepEqual(j.zaehlung, d.direkt.zaehlung, name);
    assert.deepEqual(reihe, ab.AB_DIENSTE.filter((x) => reihe.includes(x)), name);
    assert.equal(reihe.includes('modell'), a.protokoll.modell, name);
  }
  assert.ok(['antwort', 'login_unbekannt', 'kostenrest', 'fehler_kostenrest', 'fehler_einbettung', 'fehler_suche', 'fehler_reranker', 'schwelle',
    'marke', 'zahl_ohne_beleg', 'fehler_modell'].every((w) => wege.has(w)), [...wege].join(','));
});

test('Schritt im Export: Argumente der Dienste (Suche k 20 Variante C mit Abteilung, Reranker ohne fremde Abteilung), Stelle je Quelle', async () => {
  const d = dienste({});
  const seen = {};
  for (const n of Object.keys(d.n8n)) { const f = d.n8n[n]; d.n8n[n] = (a) => { seen[n] = a; return f(a); }; }
  const { j } = await lauf('demo-service', 'Spanndruck an der LR-DZ 630?', d);
  assert.deepEqual([seen.suche[0], seen.suche[2], seen.suche[3], seen.suche[1].length > 1000], ['Service', 20, 'C', true]);
  assert.equal(seen.einbetten[0], 'Spanndruck an der LR-DZ 630?');
  assert.deepEqual([seen.rerank[0].model, seen.rerank[0].documents.length], ['Qwen/Qwen3-VL-Reranker-8B', 2], 'Personal-Treffer nie an den Reranker');
  assert.ok(!JSON.stringify(seen.modell[0]).includes('Umzugspauschale'));
  assert.deepEqual(j.antwort.quellen, [{ dokument: 'SV-20', abschnitt: '6', titel: 'Wartung LR-DZ 630', stelle: TREFFER[0].text }]);
  assert.deepEqual(j.zaehlung.art, 'antwort');
});

test('Fehler melden: wirft die feste Meldung; ohne Fehlerweg "Zaehlen fehlgeschlagen"; nie ein Doppelpunkt', async () => {
  const code = KNOTEN['Fehler melden'].parameters.jsCode;
  const wirf = (s) => vm.runInNewContext('(async () => {\n' + code + '\n})()', { $: () => ({ first: () => ({ json: s }) }) });
  await assert.rejects(wirf({ fehler: true, meldung: 'Reranker fehlgeschlagen HTTP 404' }), { message: 'Reranker fehlgeschlagen HTTP 404' });
  await assert.rejects(wirf({ fehler: false, meldung: null }), { message: 'Zaehlen fehlgeschlagen' });
});

// Seit 15.12.2026 (Sitzung D): Antwortknoten haengen `zeiten_ms` an die Antwort (Zeiten je Dienst, Zaehler, Gesamtzeit), sonst nichts.
test('Antwortknoten: Antwort unveraendert plus zeiten_ms (Dienste, zaehler, gesamt), keine weiteren Felder', async () => {
  const { j } = await lauf('demo-service', 'Spanndruck an der LR-DZ 630?', dienste({}));
  for (const n of ['Antworten', 'Antworten trotz Zählfehler', 'Fehler antworten']) {
    const ausdruck = KNOTEN[n].parameters.responseBody;
    const m = /^=\{\{ (.*) \}\}$/s.exec(ausdruck);
    assert.ok(m, n);
    const jetzt = j.uhr.ab + 7;
    const body = JSON.parse(new Function('$', 'Date', 'return ' + m[1])(() => ({ first: () => ({ json: j }) }), { now: () => jetzt }));
    assert.deepEqual(Object.keys(body).sort(), ['art', 'quellen', 'text', 'zeiten_ms'], n);
    assert.deepEqual({ art: body.art, text: body.text, quellen: body.quellen }, j.antwort, n);
    assert.deepEqual(Object.keys(body.zeiten_ms), ['kostenrest', 'einbetten', 'suche', 'rerank', 'modell', 'zaehler', 'gesamt'], n);
    assert.equal(body.zeiten_ms.zaehler, 7, n);
    assert.equal(body.zeiten_ms.gesamt, jetzt - j.uhr.start, n);
  }
});

test('Zeiten: Dauer eines Dienstes = Start des naechsten Schritts minus Abgabe des vorigen (am Ausgang von "Was fehlt?")', async () => {
  const d = dienste({});
  const warte = { einbetten: 30, rerank: 60 };
  for (const n of Object.keys(warte)) { const f = d.n8n[n]; d.n8n[n] = (a) => { const bis = Date.now() + warte[n]; while (Date.now() < bis); return f(a); }; }
  const { j } = await lauf('demo-service', 'Spanndruck an der LR-DZ 630?', d);
  assert.ok(j.uhr.zeiten.einbetten >= 30 && j.uhr.zeiten.einbetten < 300, String(j.uhr.zeiten.einbetten));
  assert.ok(j.uhr.zeiten.rerank >= 60 && j.uhr.zeiten.rerank < 300, String(j.uhr.zeiten.rerank));
  assert.ok(j.uhr.zeiten.suche < 30, String(j.uhr.zeiten.suche));
});

// ---- Sitzung F (16.12.2026): Z2 durch den Treiber - Zerlegung, Dienste je Teilfrage wiederholt, teilfragen, fremde Abteilung im Teil ----
const FRAGE2 = 'Was kostet die Probebearbeitung auf der LR-DZ 630 und wie lange dauert sie?';
const TF = ['Was kostet die Probebearbeitung auf der LR-DZ 630?', 'Wie lange dauert die Probebearbeitung auf der LR-DZ 630?'];
const FRAGE3 = 'Bis zu welchem Rabatt darf ich im Außendienst allein entscheiden, und wie hoch ist die Pauschale für Rufbereitschaft am Wochenende?';
const TF3 = ['Bis zu welchem Rabatt darf ich im Außendienst allein entscheiden?', 'Wie hoch ist die Pauschale für Rufbereitschaft am Wochenende?'];
const ST = {
  p: { stueck: 'VT-27/C/4', dokument: 'VT-27', titel: 'Probebearbeitung', abteilung: 'Vertrieb', abschnitte: ['4'],
    text: 'Die Probebearbeitung kostet 165 € je Maschinenstunde.', abstand: 0.3 },
  d: { stueck: 'VT-27/C/6', dokument: 'VT-27', titel: 'Probebearbeitung', abteilung: 'Vertrieb', abschnitte: ['6'],
    text: 'Die Probebearbeitung dauert höchstens 2 Tage.', abstand: 0.35 },
  r: { stueck: 'VT-01/C/2', dokument: 'VT-01', titel: 'Rabatte', abteilung: 'Vertrieb', abschnitte: ['2'],
    text: 'Im Außendienst entscheiden Sie bis 5 % Rabatt allein.', abstand: 0.3 },
  x: { stueck: 'AL-04/C/2', dokument: 'AL-04', titel: 'Arbeitsschutz', abteilung: 'Allgemein', abschnitte: ['2'], text: 'Schutzbrille tragen.', abstand: 0.5 },
  q: { stueck: 'PE-05/C/2', dokument: 'PE-05', titel: 'Rufbereitschaft', abteilung: 'Personal', abschnitte: ['2'],
    text: 'Die Rufbereitschaft am Wochenende wird mit 60 € pauschal vergütet.', abstand: 0.2 },
};
// Dienste fuer mehrteilige Fragen: Treffer und Reranker-Werte je Text (Suche in n8n bekommt nur den Vektor: der zuletzt eingebettete Text zaehlt)
function dienste2(o) {
  const w = Object.assign({ teilfragen: TF.join('\n'), zerlegen: 200,
    suche: { [TF[0]]: ['p', 'x'], [TF[1]]: ['d', 'x'], [FRAGE2]: ['p', 'x'], [TF3[0]]: ['r', 'x'], [TF3[1]]: ['q', 'x'], [FRAGE3]: ['r', 'q'] },
    wert: { [FRAGE2]: { p: 0.9, d: 0.5, x: 0.1 }, [TF[0]]: { p: 0.95 }, [TF[1]]: { d: 0.8 }, [FRAGE3]: { r: 0.8, q: 0.99 }, [TF3[0]]: { r: 0.9 },
      [TF3[1]]: { q: 0.99, x: 0.02 } },
    text: 'Sie kostet 165 € je Maschinenstunde [VT-27 §4] und dauert höchstens 2 Tage [VT-27 §6].' }, o);
  const vek = () => new Array(1024).fill(0.01);
  const score = (q, doc) => (w.wert[q] || {})[Object.keys(ST).find((s) => doc.endsWith(ST[s].text))] || 0.01;
  const z = { content: [{ type: 'text', text: w.teilfragen }], stop_reason: 'end_turn', usage: { input_tokens: 300, output_tokens: 40 } };
  const m = { content: [{ type: 'text', text: w.text }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 50 } };
  const log = [];
  let letzter = null;
  const n8n = {
    kostenrest: () => pg([{ rest: '9.5' }]),
    zerlegen: (a) => { log.push(['zerlegen', a[0].messages[0].content]); return w.zerlegen === 200 ? http(200, z) : http(w.zerlegen, { type: 'error' }); },
    einbetten: (a) => { letzter = a[0]; log.push(['einbetten', a[0]]); return http(200, { data: [{ embedding: vek() }], usage: { total_tokens: 20 } }); },
    suche: (a) => { log.push(['suche', letzter, a[0]]); return pg((w.suche[letzter] || ['x']).map((s) => ST[s])); },
    rerank: (a) => { log.push(['rerank', a[0].query, a[0].documents]);
      return http(200, { results: a[0].documents.map((doc, i) => ({ index: i, relevance_score: score(a[0].query, doc) })), usage: { total_tokens: 100 } }); },
    modell: (a) => { log.push(['modell', a[0].messages[0].content]); return http(200, m); },
  };
  let t2 = null;
  const direkt = {
    kostenrest: async () => '9.5',
    zerlegen: async () => { if (w.zerlegen !== 200) throw Object.assign(new Error('x'), { status: w.zerlegen }); return z; },
    einbetten: async (t) => { t2 = t; return { vektor: vek(), usage: { total_tokens: 20 } }; },
    suche: async () => (w.suche[t2] || ['x']).map((s) => ST[s]),
    rerank: async (a) => ({ results: a.documents.map((doc, i) => ({ index: i, relevance_score: score(a.query, doc) })), usage: { total_tokens: 100 } }),
    modell: async () => m,
    zaehle: async (login, kosten, f, art, v) => { direkt.zaehlung = { login, kosten, fehler: f, art, teilfragenVerworfen: v }; },
    zaehlung: null,
  };
  return { n8n, direkt, log };
}

test('Z2 durch den Treiber: mehrteilige Frage wie abFrage, Schluessel je Aufruf, Zeiten je Dienst summiert, teilfragen = eingebettete Teilfragen', async () => {
  const d = dienste2();
  const a = await ab.abFrage({ login: 'demo-vertrieb', frage: FRAGE2 }, d.direkt, ab.AB_EINSTELLUNG);
  assert.deepEqual([a.weg, a.protokoll.zerlegung, a.protokoll.teile], ['antwort', 'modell', TF]);
  const n = dienste2();
  const { j, reihe, schluessel } = await lauf('demo-vertrieb', FRAGE2, n);
  assert.deepEqual(j.antwort, JSON.parse(JSON.stringify(a.antwort)));
  assert.deepEqual(j.zaehlung, d.direkt.zaehlung);
  assert.deepEqual([j.fehler, j.meldung, j.zaehlen], [false, null, true]);
  assert.equal(j.zaehlung.teilfragenVerworfen, false);
  assert.deepEqual(schluessel, ['kostenrest', 'zerlegen', 'einbetten', 'suche', 'einbetten#1', 'suche#1', 'rerank', 'rerank#1', 'rerank#2', 'modell']);
  assert.deepEqual(reihe, schluessel.map((s) => s.split('#')[0]));
  assert.deepEqual(Object.keys(j.uhr.zeiten), ['kostenrest', 'zerlegen', 'einbetten', 'suche', 'rerank', 'modell']);
  assert.ok(Object.values(j.uhr.zeiten).every((x) => Number.isInteger(x) && x >= 0));
  assert.deepEqual(j.teilfragen, TF);
  assert.deepEqual(j.antwort.quellen.map((q) => q.dokument + ' §' + q.abschnitt), ['VT-27 §4', 'VT-27 §6']);
  // je Teilfrage die eigene Suche, die Antwortanfrage mit der Originalfrage
  assert.deepEqual(n.log.filter((x) => x[0] === 'suche').map((x) => [x[1], x[2]]), [[TF[0], 'Vertrieb'], [TF[1], 'Vertrieb']]);
  assert.deepEqual(n.log.filter((x) => x[0] === 'rerank').map((x) => x[1]), [FRAGE2, TF[0], TF[1]]);
  assert.ok(n.log.find((x) => x[0] === 'modell')[1].endsWith('Frage: ' + FRAGE2));
  // Zeiten summiert: eine Verzoegerung je Einbettung zaehlt zweimal
  const w = dienste2();
  const f = w.n8n.einbetten;
  w.n8n.einbetten = (x) => { const bis = Date.now() + 25; while (Date.now() < bis); return f(x); };
  const { j: j2 } = await lauf('demo-vertrieb', FRAGE2, w);
  assert.ok(j2.uhr.zeiten.einbetten >= 50 && j2.uhr.zeiten.einbetten < 400, String(j2.uhr.zeiten.einbetten));
});

test('Z2 durch den Treiber: Frage ohne erkannte Teile ohne Teilfragen-Aufruf; Teilfragen-Aufruf scheitert -> Weg von R+ ohne Fehler, ohne teilfragen', async () => {
  const { j, schluessel } = await lauf('demo-service', 'Spanndruck an der LR-DZ 630?', dienste({}));
  assert.deepEqual(schluessel, ['kostenrest', 'einbetten', 'suche', 'rerank', 'modell']);
  assert.equal(j.teilfragen, null);
  assert.equal(j.zaehlung.teilfragenVerworfen, false, 'ohne Teilfragen-Aufruf');
  for (const status of [404, null]) {
    const d = dienste2({ zerlegen: status });
    const a = await ab.abFrage({ login: 'demo-vertrieb', frage: FRAGE2 }, d.direkt, Object.assign({}, ab.AB_EINSTELLUNG, { teile: null }));
    const x = await lauf('demo-vertrieb', FRAGE2, dienste2({ zerlegen: status }));
    assert.deepEqual(x.schluessel, ['kostenrest', 'zerlegen', 'einbetten', 'suche', 'rerank', 'modell'], String(status));
    assert.ok(!a.weg.startsWith('fehler_'), a.weg);
    assert.deepEqual([x.j.fehler, x.j.teilfragen, x.j.zaehlung.art], [false, null, ab.abZaehlart(a.weg)], String(status));
    assert.deepEqual(x.j.antwort, JSON.parse(JSON.stringify(a.antwort)), String(status));
    assert.equal(x.j.zaehlung.kosten, a.kosten, 'gescheiterter Aufruf kostet nichts');
    assert.equal(x.j.zaehlung.teilfragenVerworfen, true, 'gescheiterter Aufruf gezaehlt (Sitzung H)');
    assert.ok(Number.isInteger(x.j.uhr.zeiten.zerlegen), 'Zeit des gescheiterten Aufrufs steht in den Zeiten');
  }
});

test('Z2 durch den Treiber: zweiter Teil zielt in eine fremde Abteilung - Stueck nie an Reranker, Modell oder Antwort, auch wenn die Suche es liefert', async () => {
  const o = { teilfragen: TF3.join('\n'), text: 'Im Außendienst entscheiden Sie bis 5 % Rabatt allein [VT-01 §2].' };
  const d = dienste2(o);
  const a = await ab.abFrage({ login: 'demo-vertrieb', frage: FRAGE3 }, d.direkt, ab.AB_EINSTELLUNG);
  const n = dienste2(o);
  const { j } = await lauf('demo-vertrieb', FRAGE3, n);
  assert.deepEqual(j.antwort, JSON.parse(JSON.stringify(a.antwort)));
  assert.deepEqual(j.teilfragen, TF3);
  assert.equal(n.log.filter((x) => x[0] === 'suche').length, 2);
  assert.ok(n.log.filter((x) => x[0] === 'suche').every((x) => x[2] === 'Vertrieb'), 'Abteilung der Suche aus dem Login');
  const alles = JSON.stringify(n.log.filter((x) => x[0] !== 'suche')) + JSON.stringify(j);
  assert.ok(!alles.includes('Rufbereitschaft am Wochenende wird') && !alles.includes('PE-05') && !alles.includes('60 €'), 'Personal-Stueck nirgends');
  assert.deepEqual([j.zaehlung.art, j.antwort.quellen.map((q) => q.dokument)], ['antwort', ['VT-01']]);
});

test('Treiber: belegt "Was fehlt?" im letzten Lauf mehr als einen Ausgang, bricht der Schritt laut ab (kein stilles Weiterrechnen)', async () => {
  const item = [{ json: { naechstes: 'einbetten', stand: { schluessel: ['kostenrest'], texte: [] }, uhr: { start: 1, ab: 2, zeiten: {} } } }];
  const laeufe = { Webhook: [{ main: [[{ json: { headers: { 'x-wa-login': 'demo-service' }, body: { frage: 'x' } } }]] }],
    'Kostenrest lesen': [{ main: pg([{ rest: '9.5' }]) }], 'Was fehlt?': [{ main: REIHE.map((x) => (x === 'kostenrest' || x === 'einbetten' ? item : [])) }] };
  const $ = (name) => ({ get isExecuted() { return name in laeufe; }, all(a, nr) { const l = laeufe[name] || []; const x = l[nr === undefined ? l.length - 1 : nr]; return (x && x.main[a || 0]) || []; },
    first(a, nr) { return this.all(a, nr)[0]; } });
  await assert.rejects(vm.runInNewContext('(async () => {\n' + KNOTEN.Schritt.parameters.jsCode + '\n})()', { $ }), { message: 'Schritt ohne eindeutigen Vorgaenger' });
});

test('Antwortknoten (Sitzung F): teilfragen nur bei zerlegter Frage und nur in Antworten / Antworten trotz Zaehlfehler, nie in der Fehlerantwort', async () => {
  const { j } = await lauf('demo-vertrieb', FRAGE2, dienste2());
  for (const n of ['Antworten', 'Antworten trotz Zählfehler', 'Fehler antworten']) {
    const m = /^=\{\{ (.*) \}\}$/s.exec(KNOTEN[n].parameters.responseBody);
    const body = JSON.parse(new Function('$', 'Date', 'return ' + m[1])(() => ({ first: () => ({ json: j }) }), { now: () => j.uhr.ab + 3 }));
    const soll = n === 'Fehler antworten' ? ['art', 'quellen', 'text', 'zeiten_ms'] : ['art', 'quellen', 'teilfragen', 'text', 'zeiten_ms'];
    assert.deepEqual(Object.keys(body).sort(), soll, n);
    if (n !== 'Fehler antworten') assert.deepEqual(body.teilfragen, TF, n);
    assert.deepEqual(Object.keys(body.zeiten_ms), ['kostenrest', 'zerlegen', 'einbetten', 'suche', 'rerank', 'modell', 'zaehler', 'gesamt'], n);
  }
});
