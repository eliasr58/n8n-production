'use strict';
// kosten.js: Preise wie die Messreihe, Rest unter 0,10 EUR oder unlesbar -> kein Claude-Aufruf.
const test = require('node:test');
const assert = require('node:assert/strict');
const ks = require('../kern/kosten.js');

test('ksRestReicht: Grenze 0,10 inklusive, Text aus Postgres-numeric lesbar, Unlesbares reicht nie', () => {
  assert.equal(ks.ksRestReicht('4.56280288'), true);
  assert.equal(ks.ksRestReicht(0.10), true);
  assert.equal(ks.ksRestReicht('0.10000000'), true);
  assert.equal(ks.ksRestReicht(0.09999999), false);
  assert.equal(ks.ksRestReicht(-1), false);
  for (const v of [null, undefined, '', 'abc', NaN, Infinity, {}, []]) assert.equal(ks.ksRestReicht(v), false, String(v));
});

test('ksClaude: 2,00 / 10,00 EUR je 1 Mio. Token; Beispiel in der Groesse des R3-Hoechstwerts 0,004724', () => {
  assert.equal(ks.ksClaude({ input_tokens: 1000000, output_tokens: 0 }), 2);
  assert.equal(ks.ksClaude({ input_tokens: 0, output_tokens: 1000000 }), 10);
  assert.equal(ks.ksClaude({ input_tokens: 1862, output_tokens: 100 }), 0.004724);
});

test('ksClaude: unlesbare Verbrauchsangabe -> schlimmster Fall, nie 0', () => {
  for (const u of [null, undefined, {}, { input_tokens: 10 }, { input_tokens: 'x', output_tokens: 1 }, { input_tokens: -1, output_tokens: 1 }]) {
    assert.equal(ks.ksClaude(u), ks.KS_CLAUDE_SCHLIMMSTER_FALL_EUR, JSON.stringify(u));
  }
  assert.ok(ks.KS_CLAUDE_SCHLIMMSTER_FALL_EUR >= 4000 / 1e6 * ks.KS_PREIS.claude.aus);
});

test('ksEmbedding: 0,02 EUR je 1 Mio. Token, total_tokens vor prompt_tokens', () => {
  assert.equal(ks.ksEmbedding({ total_tokens: 19 }), 0.00000038);
  assert.equal(ks.ksEmbedding({ prompt_tokens: 50 }), 0.000001);
  assert.equal(ks.ksEmbedding(null), 0);
});

test('Hinweistext und Grenzen fest', () => {
  assert.equal(ks.KS_GRENZE_EUR, 10);
  assert.equal(ks.KS_MIN_REST_EUR, 0.10);
  assert.ok(ks.KS_HINWEIS.length > 20);
  assert.equal(ks.ksRunde(0.1 + 0.2), 0.3);
});
