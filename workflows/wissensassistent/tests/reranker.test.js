'use strict';
// reranker.js: Anfrage wie die Nachricht an Claude, Antwort nur vollstaendig gueltig, Ordnung stabil, Kosten aus usage.
const test = require('node:test');
const assert = require('node:assert/strict');
const rr = require('../kern/reranker.js');

const tr = [{ stueck: 'a', titel: 'T1', text: 'eins' }, { stueck: 'b', titel: 'T2', text: 'zwei' }, { stueck: 'c', titel: 'T3', text: 'drei' }];

test('rrAnfrage: Modell, Frage, Dokumente als Titel + Zeilenumbruch + Text', () => {
  assert.deepEqual(rr.rrAnfrage('Frage?', tr), { model: rr.RR_MODELL, query: 'Frage?', documents: ['T1\neins', 'T2\nzwei', 'T3\ndrei'] });
});

test('rrWerte: Werte in Eingabereihenfolge, auch wenn die Antwort nach Wert sortiert ist', () => {
  const a = { results: [{ index: 2, relevance_score: 0.9 }, { index: 0, relevance_score: 0.4 }, { index: 1, relevance_score: 0.1 }] };
  assert.deepEqual(rr.rrWerte(a, 3), [0.4, 0.1, 0.9]);
});

test('rrWerte: fehlender, doppelter, ungueltiger Wert oder falsche Form -> null', () => {
  const ok = (i, w) => ({ index: i, relevance_score: w });
  for (const a of [{ results: [ok(0, 0.1), ok(1, 0.2)] }, { results: [ok(0, 0.1), ok(0, 0.2), ok(2, 0.3)] },
    { results: [ok(0, 0.1), ok(1, 1.2), ok(2, 0.3)] }, { results: [ok(0, 0.1), ok(1, 'x'), ok(2, 0.3)] },
    { results: [ok(0, 0.1), ok(1, 0.2), ok(3, 0.3)] }, {}, null]) {
    assert.equal(rr.rrWerte(a, 3), null, JSON.stringify(a));
  }
});

test('rrOrdne: absteigend nach Wert, gleicher Wert stabil, Feld rerank gesetzt; falsche Laenge wirft', () => {
  assert.deepEqual(rr.rrOrdne(tr, [0.2, 0.7, 0.2]).map((t) => [t.stueck, t.rerank]), [['b', 0.7], ['a', 0.2], ['c', 0.2]]);
  assert.throws(() => rr.rrOrdne(tr, [0.1]), /passen nicht/);
});

test('rrKosten: Token aus usage, auf 8 Stellen; unlesbar 0', () => {
  assert.equal(rr.rrKosten({ total_tokens: 5000 }), 0.000225);
  assert.equal(rr.rrKosten({ prompt_tokens: 1e6 }), 0.045);
  assert.equal(rr.rrKosten(null), 0);
  assert.equal(rr.rrKosten({ total_tokens: 'x' }), 0);
});
