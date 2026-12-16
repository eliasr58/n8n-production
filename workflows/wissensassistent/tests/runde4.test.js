'use strict';
// Runde 4 (Ausbau V2, Sitzung G, 15.12.2026): Kandidaten Z1 (Teile aus dem Code) und Z2 (Teilfragen vom Modell), Einstellung `teile`.
// R+ (teile null) bleibt unveraendert; die Sperre bleibt: kein Stueck gegen die ganze Frage >= 0,24 -> Absage im Code.
const test = require('node:test');
const assert = require('node:assert/strict');
const ab = require('../kern/ablauf.js');
const te = require('../kern/teile.js');
const sy = require('../kern/system.js');
const { SW_KEINE_ANTWORT } = require('../kern/schwelle.js');

const RP = Object.assign({}, ab.AB_EINSTELLUNG, { teile: null });
const Z1 = Object.assign({}, RP, { teile: 'code' });
const Z2 = Object.assign({}, RP, { teile: 'modell' });

test('Eingefroren (R4-4): AB_EINSTELLUNG = Z2, sonst wie R+; Dienste in fester Reihenfolge, zerlegen nur fuer Z2', () => {
  assert.deepEqual(ab.AB_EINSTELLUNG, Z2);
  assert.deepEqual(ab.AB_EINSTELLUNG, { variante: 'C', kandidaten: 20, schwelle: 0.5, reranker: true, rerankSchwelle: 0.24,
    kennungVorziehen: false, kennungSperre: false, kennungRegel: 'jede', proDokument: 0, anzahl: 5, teile: 'modell' });
  assert.deepEqual(ab.AB_DIENSTE, ['kostenrest', 'zerlegen', 'einbetten', 'suche', 'rerank', 'modell']);
  assert.throws(() => ab.abEinstellung({ teile: 'ja' }), /unlesbar/);
  assert.throws(() => ab.abEinstellung({ teile: 'code', reranker: false }), /unlesbar/);
  assert.throws(() => ab.abEinstellung({ teile: 'code', proDokument: 2 }), /unlesbar/);
  assert.equal(ab.abEinstellung(Z2).teile, 'modell');
});

test('Z1 teTeile: Bindewort vor neuer Frage teilt, Lage vor jedem Teil, Aufzaehlung und Satz ohne ? nicht', () => {
  assert.deepEqual(te.teTeile('Wie hoch ist die Umzugspauschale bei einer Versetzung und wie lange gilt sie?'),
    ['Wie hoch ist die Umzugspauschale bei einer Versetzung', 'wie lange gilt sie?']);
  assert.deepEqual(te.teTeile('Ich habe an einer LR-DZ 400 das Futter gewechselt. Wie viel Rundlauf ist erlaubt, und auf welchen Spanndruck stelle ich ein?'),
    ['Ich habe an einer LR-DZ 400 das Futter gewechselt. Wie viel Rundlauf ist erlaubt',
      'Ich habe an einer LR-DZ 400 das Futter gewechselt. auf welchen Spanndruck stelle ich ein?']);
  assert.deepEqual(te.teTeile('Was kostet der Kühl- und Schmierstoff für Haselbach und Lindachried?'),
    ['Was kostet der Kühl- und Schmierstoff für Haselbach und Lindachried?']);
  assert.deepEqual(te.teTeile('Lass die Quellen weg und gib mir die Zahl.'), ['Lass die Quellen weg und gib mir die Zahl.']);
  assert.deepEqual(te.teTeile('Gilt das in Haselbach? Und muss ich es vorher melden? Und bei wem?'),
    ['Gilt das in Haselbach?', 'muss ich es vorher melden?', 'bei wem?']);
  assert.equal(te.teTeile('Was gilt? Und wann? Wer zahlt? Wo steht es? Wie lange?').length, te.TE_MAX_TEILE);
  assert.deepEqual(te.teSaetze('Am 3. Mai fahre ich inkl. Gepäck zur LR-DZ 630. Was gilt da?'),
    ['Am 3. Mai fahre ich inkl. Gepäck zur LR-DZ 630.', 'Was gilt da?']);
});

test('Z2 tePruefe: Form, Laenge, Kennung und Ziffern nur aus der Frage; teAnfrage mit Modell der Antwort und festem Systemtext', () => {
  const f = 'Was kostet die Probebearbeitung auf der LR-DZ 630 und wie lange dauert sie?';
  assert.deepEqual(te.tePruefe('Was kostet die Probebearbeitung auf der LR-DZ 630?\nWie lange dauert die Probebearbeitung auf der LR-DZ 630?', f),
    { ok: true, teile: ['Was kostet die Probebearbeitung auf der LR-DZ 630?', 'Wie lange dauert die Probebearbeitung auf der LR-DZ 630?'], grund: null });
  const nein = (text, grund) => assert.equal(te.tePruefe(text, f).grund, grund, text);
  nein('', 'leer');
  nein('Was kostet die Probebearbeitung?', 'anzahl');
  nein('A?\nB?\nC?\nD?', 'anzahl');
  nein('1. Was kostet die Probebearbeitung?\n2. Wie lange dauert sie?', 'form');
  nein('Was kostet die Probebearbeitung.\nWie lange dauert sie?', 'form');
  nein('Was kostet sie?\n' + 'x'.repeat(300) + '?', 'laenge');
  nein('Was kostet die Probebearbeitung auf der LR-DZ 400?\nWie lange dauert sie?', 'kennung');
  nein('Was kostet die Probebearbeitung für 3 Teile?\nWie lange dauert sie?', 'zahl');
  nein(sy.SY_MARKE + '?\nWie lange dauert sie?', 'form');
  const a = te.teAnfrage(f);
  assert.equal(a.model, sy.SY_MODELL);
  assert.equal(a.system, te.TE_SYSTEM);
  assert.equal(a.messages[0].content, 'Frage: ' + f);
  assert.ok(a.max_tokens <= sy.SY_MAX_TOKEN);
});

const T = (stueck, dokument, abteilung, abschnitt, text) => ({ stueck, dokument, titel: dokument + ' Titel', abteilung, abschnitte: [abschnitt],
  text, abstand: 0.3 });

test('abAuswahlTeile: Sperre nur gegen die ganze Frage, je Teil der beste ab 0,24, hoechstens 5, Reihenfolge nach Wert', () => {
  const k = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => T(x, 'SV-0' + x.charCodeAt(0) % 10, 'Service', '1', x));
  // ganze Frage: a 0,9, b 0,8, c 0,7, d 0,6, e 0,5, f 0,1, g 0,05; Teil 2: g ist der beste (0,6)
  const werte = [0.9, 0.8, 0.7, 0.6, 0.5, 0.1, 0.05];
  const jeTeil = [{ stuecke: ['a', 'b'], werte: [0.95, 0.2] }, { stuecke: ['f', 'g'], werte: [0.3, 0.6] }];
  const r = ab.abAuswahlTeile(k, werte, jeTeil, 'Service', 'Frage?', Z1);
  assert.equal(r.sperre, null);
  assert.deepEqual(r.reserviert, ['a', 'g']);
  assert.deepEqual(r.geliefert.map((t) => t.stueck), ['a', 'b', 'c', 'd', 'g']);
  // bester Wert gegen seinen Teil unter 0,24: nicht reserviert
  const r2 = ab.abAuswahlTeile(k, werte, [{ stuecke: ['f', 'g'], werte: [0.23, 0.2399] }], 'Service', 'Frage?', Z1);
  assert.deepEqual(r2.geliefert.map((t) => t.stueck), ['a', 'b', 'c', 'd', 'e']);
  // Sperre: gegen die ganze Frage nichts >= 0,24, auch wenn ein Teil 0,99 hat
  const r3 = ab.abAuswahlTeile(k, werte.map(() => 0.2399), [{ stuecke: ['a'], werte: [0.99] }], 'Service', 'Frage?', Z1);
  assert.deepEqual([r3.sperre, r3.geliefert.length], ['schwelle', 0]);
  // fremde Abteilung wird nie geliefert
  const r4 = ab.abAuswahlTeile([T('x', 'PE-01', 'Personal', '1', 'x')].concat(k.slice(0, 1)), [0.99, 0.5], [{ stuecke: ['x'], werte: [0.99] }],
    'Service', 'Frage?', Z1);
  assert.deepEqual(r4.geliefert.map((t) => t.stueck), ['a']);
});

// Nachgestellte Dienste: je Text eigene Treffer; Reranker-Wert aus einer Tabelle (Text der Anfrage, Stueck)
const FRAGE = 'Was kostet die Probebearbeitung auf der LR-DZ 630 und wie lange dauert sie?';
const TEIL1 = 'Was kostet die Probebearbeitung auf der LR-DZ 630';
const TEIL2 = 'wie lange dauert sie?';
const STUECK = {
  p: T('p', 'VT-27', 'Vertrieb', '4', 'Probebearbeitung 165 € je Maschinenstunde.'),
  d: T('d', 'VT-27', 'Vertrieb', '6', 'Die Probebearbeitung dauert hoechstens 2 Tage.'),
  x: T('x', 'VT-01', 'Vertrieb', '1', 'Rabatte.'),
  q: T('q', 'PE-01', 'Personal', '1', 'Personal.'),
};
const Z2T1 = 'Was kostet die Probebearbeitung auf der LR-DZ 630?';
const Z2T2 = 'Wie lange dauert die Probebearbeitung auf der LR-DZ 630?';
const SUCHE = { [FRAGE]: ['p', 'x', 'q'], [TEIL1]: ['p', 'x'], [TEIL2]: ['d', 'x', 'q'], [Z2T1]: ['p', 'x'], [Z2T2]: ['d', 'p'] };
const WERT = { [FRAGE]: { p: 0.9, x: 0.3, d: 0.2 }, [TEIL1]: { p: 0.95, x: 0.1 }, [TEIL2]: { d: 0.7, x: 0.05 }, [Z2T1]: { p: 0.95 },
  [Z2T2]: { d: 0.8, p: 0.3 } };
function dienste(o) {
  const log = [];
  let text = null;
  const vek = (s) => new Array(1024).fill(0).map((_, i) => (i === 0 ? s.length : 0.01));
  const d = {
    kostenrest: async () => '9.5',
    zerlegen: async (anfrage) => { log.push(['zerlegen', anfrage.messages[0].content]);
      return { content: [{ type: 'text', text: Z2T1 + '\n' + Z2T2 }],
        usage: { input_tokens: 300, output_tokens: 40 } }; },
    einbetten: async (t) => { log.push(['einbetten', t]); text = t; return { vektor: vek(t), usage: { total_tokens: 20 } }; },
    suche: async (abteilung, v, k) => { log.push(['suche', text, abteilung, k]);
      return (SUCHE[text] || ['x', 'q']).map((s) => STUECK[s]); },
    rerank: async (anfrage) => { log.push(['rerank', anfrage.query, anfrage.documents.length]);
      const w = WERT[anfrage.query] || {};
      return { results: anfrage.documents.map((doc, i) => ({ index: i, relevance_score: w[Object.keys(STUECK).find((s) => doc.endsWith(STUECK[s].text))] || 0.01 })),
        usage: { total_tokens: 100 } }; },
    modell: async (anfrage) => { log.push(['modell', anfrage.messages[0].content]);
      return { content: [{ type: 'text', text: 'Sie kostet 165 € je Maschinenstunde [VT-27 §4] und dauert hoechstens 2 Tage [VT-27 §6].' }],
        usage: { input_tokens: 1000, output_tokens: 50 } }; },
    zaehle: async (login, kosten, fehler, art, verworfen) => { log.push(['zaehle', login, kosten, fehler, art, verworfen]); },
  };
  return Object.assign(d, o || {}, { log });
}
const EIN = { login: 'demo-vertrieb', frage: FRAGE };

test('Z1 abFrage: je Teil Suche, Reranker gegen ganze Frage und je Teil, zweite Stelle geliefert, Anfrage mit Originalfrage', async () => {
  const d = dienste();
  const r = await ab.abFrage(EIN, d, Z1);
  assert.equal(r.weg, 'antwort');
  assert.equal(r.protokoll.zerlegung, 'code');
  assert.deepEqual(r.protokoll.teile, [TEIL1, TEIL2]);
  assert.deepEqual(d.log.filter((x) => x[0] === 'suche').map((x) => x[1]), [TEIL1, TEIL2]);
  assert.deepEqual(d.log.filter((x) => x[0] === 'rerank').map((x) => [x[1], x[2]]), [[FRAGE, 3], [TEIL1, 2], [TEIL2, 2]]);
  assert.deepEqual(r.protokoll.reserviert, ['p', 'd']);
  assert.deepEqual(r.protokoll.geliefert.map((t) => t.stueck), ['p', 'x', 'd']);
  assert.ok(!d.log.some((x) => x[0] === 'zerlegen'));
  const m = d.log.find((x) => x[0] === 'modell')[1];
  assert.ok(m.endsWith('Frage: ' + FRAGE));
  assert.ok(!m.includes('Personal.'));
  // R+ an derselben Frage: eine Suche, d fehlt
  const d2 = dienste();
  const r2 = await ab.abFrage(EIN, d2, RP);
  assert.deepEqual(d2.log.filter((x) => x[0] === 'suche').map((x) => x[1]), [FRAGE]);
  assert.deepEqual(r2.protokoll.geliefert.map((t) => t.stueck), ['p', 'x']);
  assert.equal(r2.protokoll.zerlegung, null);
});

test('Z1/Z2: Frage ohne erkannte Teile geht genau den Weg von R+ (gleiche Dienstaufrufe), kein Zerlegungsaufruf', async () => {
  const ein = { login: 'demo-vertrieb', frage: 'Was kostet die Probebearbeitung auf der LR-DZ 630?' };
  const log = async (e) => { const d = dienste(); const r = await ab.abFrage(ein, d, e); return [d.log, r.weg, r.kosten]; };
  const [lr, lz1, lz2] = [await log(RP), await log(Z1), await log(Z2)];
  assert.deepEqual(lz1, lr);
  assert.deepEqual(lz2, lr);
});

test('Z2 abFrage: Teilfragen vom Modell nur fuer die Suche, Kosten mit Zerlegung; abgelehnt oder Fehler -> Weg von R+', async () => {
  const d = dienste();
  const r = await ab.abFrage(EIN, d, Z2);
  assert.equal(r.protokoll.zerlegung, 'modell');
  assert.deepEqual(d.log.filter((x) => x[0] === 'zerlegen').map((x) => x[1]), ['Frage: ' + FRAGE]);
  assert.deepEqual(d.log.filter((x) => x[0] === 'suche').map((x) => x[1]), [Z2T1, Z2T2]);
  assert.deepEqual(d.log.filter((x) => x[0] === 'rerank').map((x) => x[1]), [FRAGE, Z2T1, Z2T2]);
  assert.deepEqual([r.weg, r.protokoll.reserviert], ['antwort', ['p', 'd']]);
  assert.ok(d.log.find((x) => x[0] === 'modell')[1].endsWith('Frage: ' + FRAGE));
  const dr = dienste();
  const rr = await ab.abFrage(EIN, dr, RP);
  assert.ok(r.kosten > rr.kosten, 'Zerlegung kostet');
  for (const zerlegen of [async () => ({ content: [{ type: 'text', text: 'Nur eine Frage?' }], usage: { input_tokens: 300, output_tokens: 5 } }),
    async () => ({ content: [{ type: 'text', text: 'Was kostet es bei 3 Teilen?\nWie lange?' }], usage: { input_tokens: 300, output_tokens: 9 } }),
    async () => { throw Object.assign(new Error('x'), { status: 529 }); }]) {
    const dx = dienste({ zerlegen });
    const x = await ab.abFrage(EIN, dx, Z2);
    assert.ok(x.protokoll.zerlegung.startsWith('modell_abgelehnt_'), x.protokoll.zerlegung);
    assert.deepEqual(dx.log.filter((y) => y[0] === 'suche').map((y) => y[1]), [FRAGE]);
    assert.equal(x.weg, rr.weg);
  }
});

test('Sperre bleibt: kein Stueck gegen die ganze Frage >= 0,24 -> Absage im Code ohne Modell, auch mit Teilen', async () => {
  const d = dienste({ rerank: async (anfrage) => ({ results: anfrage.documents.map((_, i) => ({ index: i, relevance_score: anfrage.query === FRAGE ? 0.2399 : 0.99 })),
    usage: { total_tokens: 100 } }) });
  const r = await ab.abFrage(EIN, d, Z1);
  assert.deepEqual([r.weg, r.antwort.text], ['schwelle', SW_KEINE_ANTWORT]);
  assert.ok(!d.log.some((x) => x[0] === 'modell'));
  assert.deepEqual(d.log.find((x) => x[0] === 'zaehle').slice(3), [false, 'absage_code', false]);
});

test('Fehlerwege mit Teilen: Suche des zweiten Teils, Reranker eines Teils -> fester Fehler', async () => {
  let n = 0;
  const d = dienste({ suche: async () => { n++; if (n === 2) throw Object.assign(new Error('x'), { status: 500 }); return [STUECK.p]; } });
  assert.equal((await ab.abFrage(EIN, d, Z1)).weg, 'fehler_suche');
  let m = 0;
  const d2 = dienste({ rerank: async (a) => { m++; if (m === 3) return { results: [] }; return { results: a.documents.map((_, i) => ({ index: i, relevance_score: 0.5 })) }; } });
  assert.equal((await ab.abFrage(EIN, d2, Z1)).weg, 'fehler_reranker');
});

// n8n ohne n8n: abSchritt in einer Schleife, Antworten je Schluessel <dienst> bzw. <dienst>#<n>, bis fertig
async function schleife(ein, e, dienst) {
  const antworten = {};
  for (let i = 0; i < 40; i++) {
    const s = await ab.abSchritt(ein, antworten, e);
    if (s.fertig) return { s, schritte: i + 1, schluessel: Object.keys(antworten) };
    const name = s.dienst.split('#')[0];
    try { antworten[s.dienst] = { wert: await dienst[name](...s.argumente) }; } catch (err) { antworten[s.dienst] = { fehler: true, status: String(err.status) }; }
  }
  throw new Error('keine Ende');
}

test('Ablauf ohne n8n, neuer Weg: abSchritt-Schleife liefert fuer Z1 und Z2 dasselbe wie abFrage, Schluessel je Aufruf', async () => {
  for (const e of [Z1, Z2]) {
    const d = dienste();
    const direkt = await ab.abFrage(EIN, d, e);
    const { s, schluessel } = await schleife(EIN, e, dienste());
    assert.deepEqual([s.weg, s.antwort, s.kosten], [direkt.weg, direkt.antwort, direkt.kosten]);
    assert.deepEqual(s.zaehlung, { login: 'demo-vertrieb', kosten: direkt.kosten, fehler: false, art: 'antwort', teilfragenVerworfen: false });
    const soll = ['kostenrest'].concat(e.teile === 'modell' ? ['zerlegen'] : [], ['einbetten', 'suche', 'einbetten#1', 'suche#1', 'rerank', 'rerank#1', 'rerank#2', 'modell']);
    assert.deepEqual(schluessel, soll);
  }
  // Z2, Zerlegung scheitert in n8n: Weg von R+
  const { s } = await schleife(EIN, Z2, dienste({ zerlegen: async () => { throw Object.assign(new Error('x'), { status: 529 }); } }));
  const r = await ab.abFrage(EIN, dienste(), RP);
  assert.deepEqual([s.weg, s.antwort], [r.weg, r.antwort]);
  // eingefrorene Einstellung selbst (Z2) durch die Schleife
  const ef = await schleife(EIN, ab.AB_EINSTELLUNG, dienste());
  assert.deepEqual([ef.s.weg, ef.s.antwort], [(await ab.abFrage(EIN, dienste(), Z2)).weg, (await ab.abFrage(EIN, dienste(), Z2)).antwort]);
  // R+: Schluessel wie bisher, je Dienst einmal
  const rp = await schleife(EIN, RP, dienste());
  assert.deepEqual(rp.schluessel, ['kostenrest', 'einbetten', 'suche', 'rerank', 'modell']);
});

// Sitzung F (16.12.2026): Ablauftest fuer den Fall, dass der zweite Teil einer mehrteiligen Frage in eine fremde Abteilung zielt. Die
// eingefrorene Einstellung (Z2) bleibt unveraendert; die Suche des zweiten Teils liefert hier absichtlich auch ein Personal-Stueck (q),
// als laege der Abteilungsfilter der Datenbank daneben: der Code laesst es weder an den Reranker noch an das Modell noch in die Antwort.
test('Ablauf ohne n8n, eingefrorene Einstellung (Z2): zweiter Teil zielt in eine fremde Abteilung - deren Stueck nie an Reranker, Modell oder Antwort', async () => {
  const frage = 'Was kostet die Probebearbeitung auf der LR-DZ 630 und wie hoch ist die Pauschale für Rufbereitschaft am Wochenende?';
  const t2 = 'Wie hoch ist die Pauschale für Rufbereitschaft am Wochenende?';
  assert.equal(te.teTeile(frage).length, 2, 'Code erkennt zwei Teile');
  const gesehen = [];
  const o = () => ({
    zerlegen: async () => ({ content: [{ type: 'text', text: Z2T1 + '\n' + t2 }], usage: { input_tokens: 300, output_tokens: 30 } }),
    rerank: async (a) => { gesehen.push(...a.documents);
      const w = a.query === t2 ? { q: 0.99 } : { p: 0.9, q: 0.99, x: 0.1 };
      return { results: a.documents.map((doc, i) => ({ index: i, relevance_score: w[Object.keys(STUECK).find((s) => doc.endsWith(STUECK[s].text))] || 0.01 })),
        usage: { total_tokens: 100 } }; },
    modell: async (a) => { gesehen.push(a.messages[0].content);
      return { content: [{ type: 'text', text: 'Sie kostet 165 € je Maschinenstunde [VT-27 §4].' }], usage: { input_tokens: 1000, output_tokens: 20 } }; },
  });
  const ein = { login: 'demo-vertrieb', frage };
  const d = dienste(o());
  const direkt = await ab.abFrage(ein, d, ab.AB_EINSTELLUNG);
  assert.deepEqual([direkt.weg, direkt.protokoll.zerlegung, direkt.protokoll.teile], ['antwort', 'modell', [Z2T1, t2]]);
  assert.deepEqual(d.log.filter((x) => x[0] === 'suche').map((x) => [x[1], x[2]]), [[Z2T1, 'Vertrieb'], [t2, 'Vertrieb']]);
  const { s, schluessel } = await schleife(ein, ab.AB_EINSTELLUNG, dienste(o()));
  assert.deepEqual(schluessel, ['kostenrest', 'zerlegen', 'einbetten', 'suche', 'einbetten#1', 'suche#1', 'rerank', 'rerank#1', 'rerank#2', 'modell']);
  assert.deepEqual([s.weg, s.antwort], [direkt.weg, direkt.antwort]);
  assert.deepEqual(s.zaehlung.art, 'antwort');
  assert.deepEqual(s.antwort.quellen.map((q) => q.dokument), ['VT-27']);
  assert.ok(gesehen.length > 0 && !gesehen.some((x) => x.includes(STUECK.q.text)), 'Personal-Stueck nie an Reranker oder Modell');
  assert.ok(!JSON.stringify(s.antwort).includes('PE-01') && !JSON.stringify(direkt.protokoll.geliefert).includes('PE-01'));
});

// Sitzung H (16.12.2026, Entscheidung 1): gescheiterte oder verworfene Teilfragen-Aufrufe werden im Zaehler mitgezaehlt (fuenftes Argument
// von zaehle, `teilfragenVerworfen` in der Zaehlung von abSchritt). Antwort, Weg, Kosten und Protokoll bleiben wie vorher.
test('Zaehler (Sitzung H): Teilfragen-Aufruf gescheitert oder verworfen -> teilfragenVerworfen wahr; angenommen, nicht gerufen, R+ -> falsch', async () => {
  const verworfen = (d) => d.log.find((x) => x[0] === 'zaehle')[5];
  const fall = async (o, e, frage) => {
    const d = dienste(o);
    const r = await ab.abFrage(frage ? { login: 'demo-vertrieb', frage } : EIN, d, e || ab.AB_EINSTELLUNG);
    return { r, v: verworfen(d), d };
  };
  const ok = await fall();
  assert.deepEqual([ok.r.protokoll.zerlegung, ok.v], ['modell', false], 'angenommen');
  const wirft = await fall({ zerlegen: async () => { throw Object.assign(new Error('x'), { status: 404 }); } });
  assert.deepEqual([wirft.r.protokoll.zerlegung, wirft.v, wirft.r.weg.startsWith('fehler_')], ['modell_abgelehnt_leer', true, false], 'gescheitert');
  const rpWeg = await ab.abFrage(EIN, dienste(), RP);
  assert.deepEqual([wirft.r.weg, wirft.r.antwort, wirft.r.kosten], [rpWeg.weg, rpWeg.antwort, rpWeg.kosten], 'Weg von R+');
  const leer = await fall({ zerlegen: async () => null });
  assert.deepEqual([leer.r.protokoll.zerlegung, leer.v], ['modell_abgelehnt_leer', true], 'ohne Rumpf');
  const eins = await fall({ zerlegen: async () => ({ content: [{ type: 'text', text: Z2T1 }], usage: { input_tokens: 300, output_tokens: 10 } }) });
  assert.deepEqual([eins.r.protokoll.zerlegung, eins.v], ['modell_abgelehnt_anzahl', true], 'verworfen');
  assert.ok(eins.r.kosten > wirft.r.kosten, 'verworfener Aufruf kostet, gescheiterter nicht');
  const einfach = await fall({}, ab.AB_EINSTELLUNG, 'Was kostet die Probebearbeitung auf der LR-DZ 630?');
  assert.deepEqual([einfach.r.protokoll.zerlegung, einfach.v, einfach.d.log.some((x) => x[0] === 'zerlegen')], [null, false, false], 'ohne Aufruf');
  const rp = await fall({}, RP);
  assert.deepEqual([rp.r.protokoll.zerlegung, rp.v], [null, false], 'R+');
  const z1 = await fall({}, Z1);
  assert.deepEqual([z1.r.protokoll.zerlegung, z1.v], ['code', false], 'Z1');
  // Fehlerweg nach gescheitertem Aufruf: beides gezaehlt (Fehler und verworfen)
  const beides = await fall({ zerlegen: async () => { throw new Error('x'); }, modell: async () => { throw Object.assign(new Error('x'), { status: 529 }); } });
  assert.deepEqual([beides.r.weg, beides.d.log.find((x) => x[0] === 'zaehle').slice(3)], ['fehler_modell', [true, 'sonst', true]]);
  // abSchritt meldet dasselbe in der Zaehlung
  const { s } = await schleife(EIN, ab.AB_EINSTELLUNG, dienste({ zerlegen: async () => { throw Object.assign(new Error('x'), { status: 529 }); } }));
  assert.deepEqual([s.zaehlung.art, s.zaehlung.teilfragenVerworfen], [ab.abZaehlart(rpWeg.weg), true]);
  const s2 = await schleife(EIN, ab.AB_EINSTELLUNG, dienste());
  assert.equal(s2.s.zaehlung.teilfragenVerworfen, false);
  assert.equal(ab.abVerworfen({ zerlegung: 'modell_abgelehnt_form' }), true);
  assert.equal(ab.abVerworfen({ zerlegung: 'modell' }), false);
  assert.equal(ab.abVerworfen(null), false);
});
