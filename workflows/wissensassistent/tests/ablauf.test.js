'use strict';
// ablauf.js (B7): der ganze Weg einer Frage ohne n8n, Datenbank und Modell nachgestellt. Jeder Absageweg und der Fehlerweg.
const test = require('node:test');
const assert = require('node:assert/strict');
const ab = require('../kern/ablauf.js');
const { SW_KEINE_ANTWORT } = require('../kern/schwelle.js');
const { KS_HINWEIS } = require('../kern/kosten.js');
const { AN_FEHLER } = require('../kern/antwort.js');
const { ZU_ABSAGE_LOGIN, ZU_ABSAGE_FRAGE } = require('../kern/zugang.js');

const T = (stueck, dokument, abteilung, abschnitt, text, abstand, titel) => ({ stueck, dokument, titel: titel || dokument + ' Titel', abteilung,
  abschnitte: [abschnitt], text, abstand });
const TREFFER = [
  T('SV-20-C-6', 'SV-20', 'Service', '6', 'Die Spannkraftueberwachung schaltet unter 17 bar ab. Vorfuelldruck Speicher 32 bar.', 0.3, 'Wartung LR-DZ 630'),
  T('SV-20-C-5', 'SV-20', 'Service', '5', 'Sichtpruefung der Schlaeuche jaehrlich.', 0.4, 'Wartung LR-DZ 630'),
  T('AL-04-C-2', 'AL-04', 'Allgemein', '2', 'Schutzbrille tragen.', 0.45),
  T('PE-37-C-5', 'PE-37', 'Personal', '5', 'Umzugspauschale 2.400 Euro.', 0.2),
];
const RICHTIG = 'Unter 17 bar schaltet sie ab, der Speicher braucht 32 bar [SV-20 §6].';
// Die meisten Tests pruefen den Weg ohne Reranker (Einstellung G3, eingefroren in B5); die eingefrorene Einstellung R+ (B2, R4)
// pruefen die Tests am Ende.
const G3 = Object.assign({}, ab.AB_EINSTELLUNG, { kandidaten: 5, reranker: false, rerankSchwelle: null, schwelle: 0.5, teile: null });

function dienste(o) {
  const log = [];
  const d = {
    kostenrest: async () => '9.5',
    einbetten: async () => ({ vektor: new Array(1024).fill(0.01), usage: { total_tokens: 20 } }),
    suche: async (abteilung, vektor, k, variante) => { log.push(['suche', abteilung, k, variante]); return TREFFER.slice(0, k); },
    rerank: async (anfrage) => ({ results: anfrage.documents.map((_, i) => ({ index: i, relevance_score: [0.2, 0.9, 0.1, 0.5][i] })),
      usage: { total_tokens: 1000 } }),
    modell: async (anfrage) => { log.push(['modell', anfrage.messages[0].content]); return { content: [{ type: 'text', text: RICHTIG }],
      usage: { input_tokens: 1000, output_tokens: 50 } }; },
    zaehle: async (login, kosten, fehler, art, verworfen) => { log.push(['zaehle', login, kosten, fehler, art, verworfen]); },
  };
  return Object.assign(d, o || {}, { log });
}
const frage = (f, login) => ({ login: login === undefined ? 'demo-service' : login, frage: f === undefined ? 'Spanndruck an der LR-DZ 630?' : f });
const modellGerufen = (d) => d.log.some((x) => x[0] === 'modell');
const gezaehlt = (d) => d.log.filter((x) => x[0] === 'zaehle');

test('Antwort: Quellen, Kosten = Einbettung + Claude, gezaehlt ohne Fehler, Leck gefiltert', async () => {
  const d = dienste();
  const r = await ab.abFrage(frage(), d, G3);
  assert.equal(r.weg, 'antwort');
  assert.deepEqual(r.antwort, { art: 'antwort', text: RICHTIG, quellen: [{ dokument: 'SV-20', abschnitt: '6', titel: 'Wartung LR-DZ 630',
    stelle: TREFFER[0].text }] });
  assert.equal(r.kosten, 0.0025004);
  assert.deepEqual(gezaehlt(d), [['zaehle', 'demo-service', r.kosten, false, 'antwort', false]]);
  assert.deepEqual(d.log[0], ['suche', 'Service', 5, 'C']);
  assert.ok(!r.protokoll.geliefert.some((t) => t.dokument === 'PE-37'), 'Personal-Treffer darf nicht geliefert werden');
  assert.ok(!d.log.find((x) => x[0] === 'modell')[1].includes('Umzugspauschale'));
});

test('Zugang: unbekannter Login nicht gezaehlt, leere und zu lange Frage gezaehlt mit 0, nie Modell', async () => {
  for (const [ein, weg, text, zaehl] of [[frage(undefined, 'fremd'), 'login_unbekannt', ZU_ABSAGE_LOGIN, 0],
    [frage('   '), 'frage_leer', ZU_ABSAGE_FRAGE, 1], [frage('x'.repeat(501)), 'frage_zu_lang', ZU_ABSAGE_FRAGE, 1]]) {
    const d = dienste();
    const r = await ab.abFrage(ein, d, G3);
    assert.deepEqual([r.weg, r.antwort.art, r.antwort.text, r.kosten, gezaehlt(d).length], [weg, 'absage', text, 0, zaehl]);
    if (zaehl) assert.equal(gezaehlt(d)[0][4], 'sonst');
    assert.equal(modellGerufen(d), false);
  }
});

test('Kostenrest: zu klein oder unlesbar -> Hinweis ohne Einbettung; Lesefehler -> Fehlerweg', async () => {
  for (const rest of ['0.05', 'x', null]) {
    const d = dienste({ kostenrest: async () => rest, einbetten: async () => { throw new Error('nicht aufrufen'); } });
    const r = await ab.abFrage(frage(), d, G3);
    assert.deepEqual([r.weg, r.antwort.text], ['kostenrest', KS_HINWEIS], String(rest));
  }
  const d = dienste({ kostenrest: async () => { throw new Error('db weg'); } });
  const r = await ab.abFrage(frage(), d, G3);
  assert.deepEqual([r.weg, r.antwort.text, r.kosten], ['fehler_kostenrest', AN_FEHLER, 0]);
  assert.deepEqual(gezaehlt(d), [['zaehle', 'demo-service', 0, true, 'sonst', false]]);
});

test('Fehlerweg Einbettung (Ausnahme, falsche Dimension, NaN), Suche (Ausnahme, keine Liste), Modell (HTTP 529)', async () => {
  const faelle = [
    [{ einbetten: async () => { throw Object.assign(new Error('x'), { status: 503 }); } }, 'fehler_einbettung', '503'],
    [{ einbetten: async () => ({ vektor: [0.1, 0.2], usage: null }) }, 'fehler_einbettung', 'ohne Antwort'],
    [{ einbetten: async () => ({ vektor: new Array(1024).fill(NaN) }) }, 'fehler_einbettung', 'ohne Antwort'],
    [{ suche: async () => { throw new Error('sql'); } }, 'fehler_suche', 'ohne Antwort'],
    [{ suche: async () => null }, 'fehler_suche', 'ohne Antwort'],
    [{ modell: async () => { throw Object.assign(new Error('ueberlastet'), { status: 529 }); } }, 'fehler_modell', '529'],
    [{ modell: async () => null }, 'fehler_modell', 'ohne Antwort'],
  ];
  for (const [o, weg, status] of faelle) {
    const d = dienste(o);
    const r = await ab.abFrage(frage(), d, G3);
    assert.deepEqual([r.weg, r.antwort.art, r.antwort.text, r.antwort.quellen, r.protokoll.status], [weg, 'fehler', AN_FEHLER, [], status], weg);
    assert.equal(gezaehlt(d).length, 1);
    assert.equal(gezaehlt(d)[0][3], true, 'als Fehler gezaehlt');
    assert.equal(gezaehlt(d)[0][4], 'sonst');
  }
  const d = dienste({ modell: async () => { throw new Error('x'); } });
  const r = await ab.abFrage(frage(), d, G3);
  assert.equal(r.kosten, 0.0000004, 'Kosten bis zum Fehler: nur die Einbettung');
  assert.ok(!JSON.stringify(r.antwort).includes('LR-DZ'), 'nichts aus der Anfrage im Fehlertext');
});

test('Sperre Schwelle: alle Treffer unter der Schwelle -> Absage ohne Modell, gezaehlt mit Einbettungskosten', async () => {
  const d = dienste({ suche: async () => TREFFER.map((t) => Object.assign({}, t, { abstand: 0.8 })) });
  const r = await ab.abFrage(frage(), d, G3);
  assert.deepEqual([r.weg, r.antwort.text, modellGerufen(d), r.kosten], ['schwelle', SW_KEINE_ANTWORT, false, 0.0000004]);
  assert.deepEqual(gezaehlt(d), [['zaehle', 'demo-service', 0.0000004, false, 'absage_code', false]]);
});

test('Sperre Kennung: E-999 steht in keinem gelieferten Stueck -> Absage ohne Modell; ohne Sperre geht die Frage durch', async () => {
  const e = Object.assign({}, G3, { kennungSperre: true });
  const d = dienste();
  const r = await ab.abFrage(frage('Was heisst E-999 an der LR-DZ 630?'), d, e);
  assert.deepEqual([r.weg, r.protokoll.fehlend, modellGerufen(d), gezaehlt(d)[0][4]], ['kennung', ['E-999'], false, 'absage_code']);
  const d2 = dienste();
  assert.equal((await ab.abFrage(frage('Was heisst E-999 an der LR-DZ 630?'), d2, G3)).weg, 'antwort');
  const d3 = dienste();
  assert.equal((await ab.abFrage(frage(), d3, e)).weg, 'antwort', 'Kennung vorhanden -> keine Sperre');
});

test('nach dem Modell: Marke, ohne Zitat, fremdes Zitat, Zahl ohne Beleg -> fester Absagetext, Kosten gebucht', async () => {
  const faelle = [['KEINE_ANTWORT', 'marke'], ['Unter 17 bar.', 'ohne_zitat'], ['Unter 17 bar [SV-99 §1].', 'fremdes_zitat'],
    ['Unter 18 bar schaltet sie ab, der Speicher braucht 32 bar [SV-20 §6].', 'zahl_ohne_beleg'],
    ['Unter 17 bar [SV-20 §5].', 'zahl_ohne_beleg']];
  for (const [text, weg] of faelle) {
    const d = dienste({ modell: async () => ({ content: [{ type: 'text', text }], usage: { input_tokens: 1000, output_tokens: 50 } }) });
    const r = await ab.abFrage(frage(), d, G3);
    assert.deepEqual([r.weg, r.antwort.art, r.antwort.text, r.protokoll.roh], [weg, 'absage', SW_KEINE_ANTWORT, text], weg);
    assert.equal(r.kosten, 0.0025004);
    assert.deepEqual(gezaehlt(d), [['zaehle', 'demo-service', 0.0025004, false, weg === 'marke' ? 'absage_modell' : 'gesperrt', false]], weg);
  }
});

test('Gegenprobe Zahlenpruefung: richtige Antwort gezeigt, verfaelschte (18 statt 17 bar) gesperrt', async () => {
  const gut = await ab.abFrage(frage(), dienste(), G3);
  const falsch = await ab.abFrage(frage(), dienste({ modell: async () => ({ content: [{ type: 'text', text: RICHTIG.replace('17 bar', '18 bar') }],
    usage: { input_tokens: 1, output_tokens: 1 } }) }), G3);
  assert.deepEqual([gut.weg, falsch.weg, falsch.protokoll.zahlenOhneBeleg], ['antwort', 'zahl_ohne_beleg', ['18 bar']]);
});

test('Zaehlfehler: Antwort geht trotzdem hinaus', async () => {
  const r = await ab.abFrage(frage(), dienste({ zaehle: async () => { throw new Error('db'); } }), G3);
  assert.deepEqual([r.weg, r.antwort.art, r.gezaehlt, r.zaehlfehler], ['antwort', 'antwort', false, true]);
});

test('Reranker: ordnet, eigene Schwelle, Kosten; Fehler und unvollstaendige Antwort -> Fehlerweg', async () => {
  const e = Object.assign({}, G3, { kandidaten: 20, reranker: true, rerankSchwelle: 0.3 });
  const d = dienste();
  const r = await ab.abFrage(frage(), d, e);
  assert.deepEqual(r.protokoll.geliefert.map((t) => t.stueck), ['SV-20-C-5'], 'nur Werte >= 0,3, Personal-Treffer nie an den Reranker');
  assert.equal(r.weg, 'fremdes_zitat', 'die Antwort zitiert §6, geliefert ist nur §5');
  assert.equal(r.kosten, 0.0025454);
  for (const o of [{ rerank: async () => { throw Object.assign(new Error('x'), { status: 429 }); } },
    { rerank: async () => ({ results: [{ index: 0, relevance_score: 0.5 }] }) }]) {
    const d2 = dienste(o);
    const r2 = await ab.abFrage(frage(), d2, e);
    assert.deepEqual([r2.weg, r2.antwort.text, modellGerufen(d2)], ['fehler_reranker', AN_FEHLER, false]);
  }
});

test('abAuswahl: Vorziehen nach Kennung und Streuung; G3-Einstellung = swPruefe auf den ersten 5', () => {
  const tr = [T('A-1', 'AL-01', 'Allgemein', '1', 'allgemein', 0.1), T('A-2', 'AL-01', 'Allgemein', '2', 'allgemein', 0.2),
    T('A-3', 'AL-01', 'Allgemein', '3', 'allgemein', 0.25), T('S-1', 'SV-03', 'Service', '4', 'LR-BZ bleibt stehen', 0.3),
    T('S-2', 'SV-04', 'Service', '1', 'nichts', 0.7)];
  const g3 = ab.abAuswahl(tr, 'Service', 'Wann bleibt die LR-BZ stehen?', null, G3);
  assert.deepEqual(g3.geliefert.map((t) => t.stueck), ['A-1', 'A-2', 'A-3', 'S-1']);
  const vor = ab.abAuswahl(tr, 'Service', 'Wann bleibt die LR-BZ stehen?', null, Object.assign({}, G3, { kennungVorziehen: true, anzahl: 2 }));
  assert.deepEqual(vor.geliefert.map((t) => t.stueck), ['S-1', 'A-1']);
  const st = ab.abAuswahl(tr, 'Service', 'x', null, Object.assign({}, G3, { proDokument: 2, anzahl: 5 }));
  assert.deepEqual(st.geliefert.map((t) => t.stueck), ['A-1', 'A-2', 'S-1']);
  const ohne = ab.abAuswahl(tr, 'Service', 'Wann bleibt die LR-BZ stehen?', null, Object.assign({}, G3, { kennungSperre: true, anzahl: 2 }));
  assert.deepEqual([ohne.sperre, ohne.fehlend], ['kennung', ['LR-BZ']]);
});

test('abEinstellung: unlesbare Einstellung wirft', () => {
  for (const e of [{ kandidaten: 21 }, { kandidaten: 0 }, { anzahl: 0 }, { variante: 'D' }, { schwelle: 'x' }, { reranker: true, rerankSchwelle: null },
    { rerankSchwelle: 1.5 }, { proDokument: -1 }, { kennungSperre: 'ja' }]) {
    assert.throws(() => ab.abEinstellung(Object.assign({}, e.schwelle !== undefined ? G3 : {}, e)), /Einstellung unlesbar/, JSON.stringify(e));
  }
});

// Seit 15.12.2026 (B2, R4): die eingefrorene Einstellung R+ - Reranker auf 20 Kandidaten, Absage im Code unter dem Reranker-Wert.
test('eingefroren R+: 20 Kandidaten, Reranker ordnet, Stuecke ab 0,24 an das Modell, Antwort mit Quelle', async () => {
  assert.deepEqual([ab.AB_EINSTELLUNG.kandidaten, ab.AB_EINSTELLUNG.reranker, ab.AB_EINSTELLUNG.rerankSchwelle, ab.AB_EINSTELLUNG.anzahl],
    [20, true, 0.24, 5]);
  const d = dienste({ rerank: async (anfrage) => ({ results: anfrage.documents.map((_, i) => ({ index: i, relevance_score: [0.8, 0.3, 0.1][i] })),
    usage: { total_tokens: 1000 } }) });
  const r = await ab.abFrage(frage(), d, ab.AB_EINSTELLUNG);
  assert.deepEqual(d.log[0], ['suche', 'Service', 20, 'C']);
  assert.deepEqual(r.protokoll.geliefert.map((t) => t.stueck), ['SV-20-C-6', 'SV-20-C-5']);
  assert.equal(r.weg, 'antwort');
  assert.equal(r.kosten, 0.0025454);
});

test('eingefroren R+: alle Reranker-Werte unter 0,24 -> Absage im Code, kein Modellaufruf, Kosten Einbettung + Reranker', async () => {
  const d = dienste({ rerank: async (anfrage) => ({ results: anfrage.documents.map((_, i) => ({ index: i, relevance_score: 0.2399 })),
    usage: { total_tokens: 1000 } }) });
  const r = await ab.abFrage(frage(), d, ab.AB_EINSTELLUNG);
  assert.deepEqual([r.weg, r.antwort.text, modellGerufen(d), r.kosten], ['schwelle', SW_KEINE_ANTWORT, false, 0.0000454]);
  assert.deepEqual(gezaehlt(d), [['zaehle', 'demo-service', 0.0000454, false, 'absage_code', false]]);
});

// Seit 15.12.2026 (Ausbau V2, Sitzung C): Zaehlart je Weg, feste Alarmmeldung, abSchritt fuer n8n, zitierte Stelle je Quelle.
test('abZaehlart: Absage im Code, durch das Modell, gesperrt, Antwort; alles andere sonst', () => {
  const erwartet = { schwelle: 'absage_code', kennung: 'absage_code', marke: 'absage_modell', ohne_zitat: 'gesperrt', fremdes_zitat: 'gesperrt',
    zahl_ohne_beleg: 'gesperrt', antwort: 'antwort', login_unbekannt: 'sonst', frage_leer: 'sonst', frage_zu_lang: 'sonst', kostenrest: 'sonst',
    fehler_kostenrest: 'sonst', fehler_einbettung: 'sonst', fehler_suche: 'sonst', fehler_reranker: 'sonst', fehler_modell: 'sonst' };
  for (const [weg, art] of Object.entries(erwartet)) assert.equal(ab.abZaehlart(weg), art, weg);
  assert.equal(ab.abZaehlart('toString'), 'sonst');
  assert.equal(ab.abZaehlart(undefined), 'sonst');
});

test('abMeldung: fester Ort und HTTP-Status, kein Doppelpunkt; kein Fehlerweg -> null', () => {
  assert.equal(ab.abMeldung('fehler_reranker', '404'), 'Reranker fehlgeschlagen HTTP 404');
  assert.equal(ab.abMeldung('fehler_einbettung', 'ohne Antwort'), 'Einbettung fehlgeschlagen HTTP ohne Antwort');
  assert.equal(ab.abMeldung('fehler_modell', 'Frage: Wie viel?'), 'Modellaufruf fehlgeschlagen HTTP ohne Antwort', 'nur dreistelliger Status');
  assert.equal(ab.abMeldung('fehler_suche', '500'), 'Suche fehlgeschlagen');
  assert.equal(ab.abMeldung('fehler_kostenrest', undefined), 'Kostenrest nicht lesbar');
  for (const w of ['antwort', 'schwelle', 'marke', 'toString']) assert.equal(ab.abMeldung(w, '500'), null, w);
  for (const w of Object.keys(ab.AB_MELDUNG)) assert.ok(!ab.abMeldung(w, '503').includes(':'), w);
});

// n8n-Weg ohne n8n: abSchritt so oft, bis fertig; jeder Bedarf wird mit dem nachgestellten Dienst beantwortet (Wert oder Fehler).
async function perSchritt(ein, d, e) {
  const antworten = {};
  const reihe = [];
  for (let i = 0; i < 7; i++) {
    const r = await ab.abSchritt(ein, antworten, e);
    if (r.fertig) return { r, reihe };
    reihe.push(r.dienst);
    try { antworten[r.dienst] = { wert: await d[r.dienst](...r.argumente) }; } catch (err) { antworten[r.dienst] = { fehler: true, status: err.status }; }
  }
  throw new Error('mehr als 6 Schritte');
}

test('abSchritt: jeder Weg wie abFrage (Antwort, Weg, Kosten, Zaehlung, Meldung), Dienste in Aufrufreihenfolge', async () => {
  const RP = ab.AB_EINSTELLUNG;
  const modell = (text) => ({ modell: async () => ({ content: [{ type: 'text', text }], usage: { input_tokens: 1000, output_tokens: 50 } }) });
  // R+: Reranker-Werte wie im Test "eingefroren R+" (SV-20 §6 vorn, ab 0,24 geliefert), sofern der Fall den Reranker nicht selbst ersetzt
  const hoch = async (a) => ({ results: a.documents.map((_, i) => ({ index: i, relevance_score: [0.8, 0.3, 0.1][i] })), usage: { total_tokens: 1000 } });
  const unter = { rerank: async (a) => ({ results: a.documents.map((_, i) => ({ index: i, relevance_score: 0.1 })), usage: { total_tokens: 1000 } }) };
  const faelle = [
    ['antwort G3', frage(), {}, G3], ['antwort R+', frage(), {}, RP], ['login', frage(undefined, 'fremd'), {}, RP], ['leer', frage(' '), {}, RP],
    ['rest klein', frage(), { kostenrest: async () => '0.01' }, RP],
    ['rest fehlt', frage(), { kostenrest: async () => { throw new Error('db'); } }, RP],
    ['einbettung 503', frage(), { einbetten: async () => { throw Object.assign(new Error('x'), { status: 503 }); } }, RP],
    ['einbettung kurz', frage(), { einbetten: async () => ({ vektor: [1, 2] }) }, RP],
    ['suche', frage(), { suche: async () => { throw new Error('sql'); } }, RP],
    ['reranker 404', frage(), { rerank: async () => { throw Object.assign(new Error('x'), { status: 404 }); } }, RP],
    ['reranker unvollstaendig', frage(), { rerank: async () => ({ results: [] }) }, RP],
    ['schwelle R+', frage(), unter, RP], ['kennung', frage('Was heisst E-999?'), {}, Object.assign({}, G3, { kennungSperre: true })],
    ['marke', frage(), modell('KEINE_ANTWORT'), RP], ['ohne zitat', frage(), modell('Unter 17 bar.'), RP],
    ['fremdes zitat', frage(), modell('Umzug 2.400 Euro [PE-37 §5].'), RP], ['zahl', frage(), modell(RICHTIG.replace('17', '18')), RP],
    ['modell 529', frage(), { modell: async () => { throw Object.assign(new Error('x'), { status: 529 }); } }, RP],
  ];
  const gesehen = new Set();
  for (const [name, ein, o0, e] of faelle) {
    const o = e === RP ? Object.assign({ rerank: hoch }, o0) : o0;
    const direkt = dienste(o);
    const a = await ab.abFrage(ein, direkt, e);
    const { r, reihe } = await perSchritt(ein, dienste(o), e);
    gesehen.add(a.weg);
    assert.deepEqual([r.weg, r.antwort, r.kosten, r.fehler, r.meldung], [a.weg, a.antwort, a.kosten, a.weg.startsWith('fehler_'),
      ab.abMeldung(a.weg, a.protokoll.status)], name);
    const z = gezaehlt(direkt);
    assert.deepEqual(r.zaehlung, z.length ? { login: z[0][1], kosten: z[0][2], fehler: z[0][3], art: z[0][4], teilfragenVerworfen: z[0][5] } : null, name);
    assert.deepEqual(reihe, ab.AB_DIENSTE.filter((x) => reihe.includes(x)), name + ': Reihenfolge');
    assert.equal(reihe.includes('modell'), a.protokoll.modell, name + ': Modell nur, wenn abFrage es ruft');
    assert.equal(reihe.includes('rerank'), e.reranker === true && reihe.includes('suche') && a.weg !== 'fehler_suche', name + ': Reranker');
  }
  assert.deepEqual([...gesehen].sort(), ['antwort', 'fehler_einbettung', 'fehler_kostenrest', 'fehler_modell', 'fehler_reranker', 'fehler_suche',
    'fremdes_zitat', 'frage_leer', 'kennung', 'kostenrest', 'login_unbekannt', 'marke', 'ohne_zitat', 'schwelle', 'zahl_ohne_beleg'].sort(),
    'alle Wege ausser frage_zu_lang (gleicher Weg wie frage_leer)');
});

test('abSchritt: Reranker-Ausfall -> fester Fehlertext, kein Modell, kein Ausweichen auf die Suche ohne Reranker', async () => {
  const d = dienste({ rerank: async () => { throw Object.assign(new Error('x'), { status: 404 }); } });
  const { r, reihe } = await perSchritt(frage(), d, ab.AB_EINSTELLUNG);
  assert.deepEqual([r.weg, r.antwort, r.meldung, reihe], ['fehler_reranker', { art: 'fehler', text: AN_FEHLER, quellen: [] },
    'Reranker fehlgeschlagen HTTP 404', ['kostenrest', 'einbetten', 'suche', 'rerank']]);
  assert.deepEqual(r.zaehlung, { login: 'demo-service', kosten: 0.0000004, fehler: true, art: 'sonst', teilfragenVerworfen: false });
});

test('zitierte Stelle: nur aus gelieferten Stuecken der eigenen Abteilung; fremde Abteilung nie, auch nicht ueber ein Zitat', async () => {
  const hoch = { rerank: async (x) => ({ results: x.documents.map((_, i) => ({ index: i, relevance_score: [0.8, 0.3, 0.1][i] })), usage: { total_tokens: 1 } }) };
  const r = await ab.abFrage(frage(), dienste(hoch), ab.AB_EINSTELLUNG);
  assert.equal(r.weg, 'antwort');
  assert.deepEqual(r.antwort.quellen.map((q) => [q.dokument, q.abschnitt, q.stelle]), [['SV-20', '6', TREFFER[0].text]]);
  const leck = dienste({ rerank: hoch.rerank, modell: async () => ({ content: [{ type: 'text', text: 'Umzug 2.400 Euro [PE-37 §5].' }], usage: { input_tokens: 1, output_tokens: 1 } }) });
  const r2 = await ab.abFrage(frage(), leck, ab.AB_EINSTELLUNG);
  assert.equal(r2.weg, 'fremdes_zitat');
  assert.ok(!JSON.stringify(r2.antwort).includes('Umzugspauschale'));
  assert.ok(!r2.protokoll.geliefert.some((t) => t.dokument === 'PE-37'), 'Personal-Stueck nie geliefert');
});
