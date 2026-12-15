'use strict';
// Seit 15.12.2026 (Ausbau V2, Sitzung C): der Code-Knoten "Schritt" aus dem Export, so ausgefuehrt, wie n8n ihn ausfuehrt (Rumpf einer
// async-Funktion, ohne require), mit einem nachgebildeten $ und der Schleife "Schritt" -> "Was fehlt?" -> Dienst-Knoten -> "Schritt".
// Geprueft wird der Treiber: Er liest die Dienst-Knoten wie n8n sie ablegt (Postgres: Fehler auf Ausgang 1; HTTP: volle Antwort mit
// statusCode) und kommt zum selben Ergebnis wie abFrage mit denselben Diensten. Die Schleife selbst belegt erst der Lauf am Server.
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
const REIHE = ['kostenrest', 'einbetten', 'suche', 'rerank', 'modell', 'ende'];
const DIENSTKNOTEN = { kostenrest: 'Kostenrest lesen', einbetten: 'Frage einbetten', suche: 'Suche', rerank: 'Reranker', modell: 'Claude fragen' };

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
    zaehle: async (login, kosten, f, art) => { direkt.zaehlung = { login, kosten, fehler: f, art }; },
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
  for (let i = 0; i < 8; i++) {
    const aus = await vm.runInNewContext('(async () => {\n' + code + '\n})()', { $ });
    assert.equal(aus.length, 1);
    const j = JSON.parse(JSON.stringify(aus[0].json));
    (laeufe.Schritt = laeufe.Schritt || []).push({ main: [aus] });
    assert.ok(REIHE.includes(j.naechstes), String(j.naechstes));
    // "Was fehlt?" (Switch): das Item des Schritts auf dem Ausgang des naechsten Dienstes
    (laeufe['Was fehlt?'] = laeufe['Was fehlt?'] || []).push({ main: REIHE.map((d) => (d === j.naechstes ? aus : [])) });
    if (j.naechstes === 'ende') return { j, reihe, laeufe };
    reihe.push(j.naechstes);
    laeufe[DIENSTKNOTEN[j.naechstes]] = [{ main: d.n8n[j.naechstes](j.argumente) }];
  }
  throw new Error('mehr als 7 Schritte');
}

test('Export: Knoten und Kanten der Schleife, Switch-Reihenfolge = Kanten, jeder Dienst-Ausgang zurueck zu Schritt', () => {
  assert.deepEqual(Object.keys(KNOTEN).sort(), ['Antworten', 'Antworten trotz Zählfehler', 'Claude fragen', 'Fehler antworten', 'Fehler melden',
    'Fehler zählen', 'Fehler?', 'Frage einbetten', 'Kostenrest lesen', 'Reranker', 'Schritt', 'Suche', 'Was fehlt?', 'Webhook', 'Zählen',
    'Zählen nötig?']);
  const k = (q) => WF.connections[q].main.map((a) => a.map((x) => x.node));
  const m = /^=\{\{ (\[.*\])\.indexOf\(\$json\.naechstes\) \}\}$/.exec(KNOTEN['Was fehlt?'].parameters.output);
  assert.ok(m, 'Switch-Ausdruck');
  assert.deepEqual(JSON.parse(m[1]), REIHE);
  assert.equal(KNOTEN['Was fehlt?'].parameters.numberOutputs, REIHE.length);
  assert.deepEqual(k('Was fehlt?'), REIHE.map((d) => [d === 'ende' ? 'Fehler?' : DIENSTKNOTEN[d]]));
  for (const n of Object.values(DIENSTKNOTEN)) assert.ok(k(n).length >= 1 && k(n).every((a) => a.length === 1 && a[0] === 'Schritt'), n);
  assert.deepEqual([k('Kostenrest lesen').length, k('Suche').length], [2, 2], 'Postgres: Fehlerausgang ebenfalls zu Schritt');
  assert.deepEqual([KNOTEN['Kostenrest lesen'].onError, KNOTEN.Suche.onError, KNOTEN.Suche.alwaysOutputData], ['continueErrorOutput', 'continueErrorOutput', true]);
  for (const n of ['Frage einbetten', 'Reranker', 'Claude fragen']) {
    assert.equal(KNOTEN[n].onError, 'continueRegularOutput', n);
    assert.deepEqual(KNOTEN[n].parameters.options.response.response, { neverError: true, fullResponse: true }, n);
  }
  assert.ok(KNOTEN.Reranker.parameters.url.endsWith('/v1/rerank'));
  assert.deepEqual([k('Fehler?'), k('Zählen nötig?'), k('Zählen')], [[['Fehler zählen'], ['Zählen nötig?']], [['Zählen'], ['Antworten']],
    [['Antworten'], ['Antworten trotz Zählfehler']]]);
  for (const n of ['Antworten', 'Antworten trotz Zählfehler', 'Fehler antworten']) {
    assert.ok(KNOTEN[n].parameters.responseBody.startsWith("={{ JSON.stringify(Object.assign({}, $('Fehler?').first().json.antwort, { zeiten_ms:"), n);
  }
  assert.deepEqual([KNOTEN.Antworten.parameters.options.responseCode, KNOTEN['Fehler antworten'].parameters.options.responseCode], [200, 503]);
  for (const n of ['Zählen', 'Fehler zählen']) assert.equal(KNOTEN[n].parameters.query, 'SELECT wissen.zaehle($1, $2::numeric, $3::boolean, $4)', n);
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
