'use strict';
// ergebnis.js: Antwort pruefen, Position fuer Position entscheiden, Zeilen der Excel-Tabelle bauen. Alle Werte erfunden.
// Jeder Grund in der Spalte "Grund" hat mindestens einen eigenen Test (markiert mit "Grund:").
const test = require('node:test');
const assert = require('node:assert/strict');
const er = require('../kern/ergebnis.js');

const LISTE = [
  { artikelnummer: 'VP-1001', einheit: 'Stk' },
  { artikelnummer: 'VP-2010', einheit: 'Rolle' },
  { artikelnummer: 'VP-2101', einheit: 'Karton' },
  { artikelnummer: 'VP-4002', einheit: 'Stück' },
];
const pos = (o) => Object.assign({ artikelnummer: 'VP-1001', bezeichnung: 'Faltkarton', menge: 5, einheit: 'Stk', einzelpreis: 0.48, sicher: true, grund: 'eindeutig' }, o);
const erf = (...positionen) => ({ kunde: 'Kunde Beispiel 01', bestelldatum: '01.12.2026', wunschliefertermin: '14.12.2026', positionen });
// die eine Positionszeile (Zeile 4) fuer eine Position
const zeile = (p, liste = LISTE) => er.ergZeilen(erf(pos(p)), liste)[3];
const antwort = (text, stop = 'end_turn') => ({ stop_reason: stop, content: [{ type: 'text', text }] });

test('ergErfassung: end_turn, das JSON aus dem Textblock', () => {
  assert.deepEqual(er.ergErfassung(antwort('{"kunde":"K","positionen":[]}')), { kunde: 'K', positionen: [] });
});

test('ergErfassung: der erste Textblock zaehlt, andere Bloecke davor werden uebergangen', () => {
  const a = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"a":1}' }, { type: 'text', text: '{"a":2}' }] };
  assert.deepEqual(er.ergErfassung(a), { a: 1 });
});

test('ergErfassung: stop_reason ungleich end_turn bricht ab, statt Positionen zu verlieren', () => {
  for (const stop of ['max_tokens', 'refusal', 'pause_turn', 'tool_use', 'stop_sequence']) {
    assert.throws(() => er.ergErfassung(antwort('{}', stop)), { message: 'Antwort unvollstaendig - stop_reason ' + stop });
  }
});

test('ergErfassung: fehlender stop_reason bricht ab', () => {
  assert.throws(() => er.ergErfassung({ content: [{ type: 'text', text: '{}' }] }), { message: 'Antwort unvollstaendig - stop_reason unbekannt' });
  assert.throws(() => er.ergErfassung(antwort('{}', null)), { message: 'Antwort unvollstaendig - stop_reason unbekannt' });
});

test('ergErfassung: ohne Textblock oder ohne content Abbruch', () => {
  assert.throws(() => er.ergErfassung({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }] }), { message: 'Antwort ohne Textblock' });
  assert.throws(() => er.ergErfassung({ stop_reason: 'end_turn' }), { message: 'Antwort ohne Textblock' });
});

test('ergErfassung: kaputtes JSON wirft', () => {
  assert.throws(() => er.ergErfassung(antwort('{kaputt')), SyntaxError);
});

test('Kopf: drei Zeilen, Werte getrimmt, fehlende leer', () => {
  const z = er.ergZeilen({ kunde: '  Kunde Beispiel 02 ', bestelldatum: null, wunschliefertermin: 'KW 51/2026', positionen: [] }, LISTE);
  assert.deepEqual(z, [
    { A: 'Kunde', B: 'Kunde Beispiel 02', C: 'Bestelldatum', D: '', E: 'Wunschliefertermin', F: 'KW 51/2026', G: '', H: '' },
    { A: '', B: '', C: '', D: '', E: '', F: '', G: '', H: '' },
    { A: 'Pos', B: 'Artikelnummer', C: 'Bezeichnung', D: 'Menge', E: 'Einheit', F: 'Preis', G: 'Status', H: 'Grund' },
  ]);
});

test('ohne oder mit kaputter Positionsliste: nur der Kopf', () => {
  assert.equal(er.ergZeilen({ kunde: 'K' }, LISTE).length, 3);
  assert.equal(er.ergZeilen({ kunde: 'K', positionen: 'keine' }, LISTE).length, 3);
});

test('Grund: OK - der Grund von Claude steht in der Spalte', () => {
  assert.deepEqual(zeile({}), { A: 1, B: 'VP-1001', C: 'Faltkarton', D: 5, E: 'Stk', F: 0.48, G: 'OK', H: 'eindeutig' });
});

test('Grund: OK ohne Grund von Claude - Spalte leer', () => {
  assert.deepEqual([zeile({ grund: '' }).G, zeile({ grund: '' }).H], ['OK', '']);
  assert.deepEqual([zeile({ grund: null }).G, zeile({ grund: null }).H], ['OK', '']);
});

test('Grund: Claude nennt die Position unsicher - sein Grund, Status PRÜFEN', () => {
  const z = zeile({ sicher: false, grund: ' Menge schlecht lesbar ' });
  assert.deepEqual([z.G, z.H], ['PRÜFEN', 'Menge schlecht lesbar']);
});

test('Grund: unsicher ohne Grund - "vom Modell als unsicher markiert"', () => {
  for (const grund of ['', '  ', null, undefined]) {
    const z = zeile({ sicher: false, grund });
    assert.deepEqual([z.G, z.H], ['PRÜFEN', 'vom Modell als unsicher markiert'], String(grund));
  }
});

test('nur sicher === true gilt als sicher', () => {
  for (const sicher of ['true', 1, null, undefined]) {
    assert.equal(zeile({ sicher, grund: 'x' }).G, 'PRÜFEN', String(sicher));
  }
});

test('Grund: fehlende Felder - "fehlt <Feld>" je Feld', () => {
  assert.equal(zeile({ artikelnummer: '' }, null).H, 'fehlt Artikelnummer');
  assert.equal(zeile({ bezeichnung: ' ' }).H, 'fehlt Bezeichnung');
  assert.equal(zeile({ menge: null }).H, 'fehlt Menge');
  assert.equal(zeile({ einheit: '' }, null).H, 'fehlt Einheit');
  for (const p of [{ artikelnummer: '' }, { bezeichnung: '' }, { menge: null }, { einheit: '' }]) {
    assert.equal(zeile(p, null).G, 'PRÜFEN', JSON.stringify(p));
  }
});

test('Grund: mehrere fehlende Felder in fester Reihenfolge, ein Grund', () => {
  const z = zeile({ artikelnummer: '', bezeichnung: '', menge: null, einheit: '' }, null);
  assert.equal(z.H, 'fehlt Artikelnummer, Bezeichnung, Menge, Einheit');
});

test('Menge zaehlt nur als endliche Zahl; 0 ist eine Menge', () => {
  for (const menge of ['5', NaN, Infinity, undefined, true]) {
    const z = zeile({ menge });
    assert.deepEqual([z.D, z.G, z.H], ['', 'PRÜFEN', 'fehlt Menge'], String(menge));
  }
  assert.deepEqual([zeile({ menge: 0 }).D, zeile({ menge: 0 }).G], [0, 'OK']);
  assert.equal(zeile({ menge: 2.5 }).D, 2.5);
});

test('Preis: nur eine endliche Zahl, sonst leer; ein fehlender Preis aendert den Status nicht', () => {
  assert.equal(zeile({ einzelpreis: 1.12 }).F, 1.12);
  for (const einzelpreis of [null, '1,12', NaN]) {
    const z = zeile({ einzelpreis });
    assert.deepEqual([z.F, z.G], ['', 'OK'], String(einzelpreis));
  }
});

test('Grund: Artikelnummer nicht in der Artikelliste', () => {
  const z = zeile({ artikelnummer: 'VP-3050' });
  assert.deepEqual([z.G, z.H], ['PRÜFEN', 'Artikelnummer nicht in der Artikelliste']);
});

test('Artikelnummer: Vergleich ohne Leerraum und ohne Gross-/Kleinschreibung, Bindestrich zaehlt', () => {
  assert.equal(zeile({ artikelnummer: ' vp-1001 ' }).G, 'OK');
  assert.equal(zeile({ artikelnummer: 'VP - 10 01' }).G, 'OK');
  assert.equal(zeile({ artikelnummer: 'VP1001' }).H, 'Artikelnummer nicht in der Artikelliste');
  assert.equal(er.ergZeilen(erf(pos({})), [{ artikelnummer: ' vp-1001 ', einheit: 'Stk' }])[3].G, 'OK');
});

test('Grund: Einheit weicht ab - Einheit aus dem Beleg und aus der Liste im Wortlaut', () => {
  const z = zeile({ artikelnummer: 'VP-2101', einheit: 'Rolle' });
  assert.deepEqual([z.G, z.H], ['PRÜFEN', 'Einheit Rolle passt nicht zur Artikelliste (Karton)']);
});

test('Grund: Einheit leer bei Artikelliste - fehlt Einheit und "(leer)" passt nicht', () => {
  const z = zeile({ einheit: '' });
  assert.deepEqual([z.G, z.H], ['PRÜFEN', 'fehlt Einheit; Einheit (leer) passt nicht zur Artikelliste (Stk)']);
});

test('Stück, Stueck, Stk und St sind dieselbe Einheit, mit Punkt, Leerraum und in jeder Schreibweise', () => {
  for (const einheit of ['Stk', 'Stk.', 'STK', 'stk', 'St', 'St.', 'st.', 'Stück', 'STÜCK', 'Stueck', ' Stk ', 'S t k']) {
    assert.equal(zeile({ einheit }).G, 'OK', einheit);
  }
  for (const einheit of ['Stk', 'St.', 'Stueck']) {
    assert.equal(zeile({ artikelnummer: 'VP-4002', einheit }).G, 'OK', 'Liste "Stück", Beleg ' + einheit);
  }
});

test('andere Einheiten: gleich ohne Punkt, Leerraum und Gross-/Kleinschreibung, sonst verschieden', () => {
  assert.equal(zeile({ artikelnummer: 'VP-2010', einheit: 'rolle' }).G, 'OK');
  assert.equal(zeile({ artikelnummer: 'VP-2010', einheit: 'Rolle.' }).G, 'OK');
  assert.equal(zeile({ artikelnummer: 'VP-2010', einheit: 'Rollen' }).G, 'PRÜFEN');
  assert.equal(zeile({ artikelnummer: 'VP-1001', einheit: 'Pck' }).H, 'Einheit Pck passt nicht zur Artikelliste (Stk)');
  assert.equal(zeile({ artikelnummer: 'VP-1001', einheit: 'Stck' }).G, 'PRÜFEN');
});

test('ohne Artikelliste: kein Abgleich, eine unbekannte Nummer und jede Einheit bleiben OK', () => {
  const z = zeile({ artikelnummer: 'VP-3050', einheit: 'Palette' }, null);
  assert.deepEqual([z.G, z.H], ['OK', 'eindeutig']);
  assert.equal(zeile({}, undefined).G, 'OK');
});

test('leere Artikelliste (Feld): jede Nummer fehlt darin', () => {
  assert.equal(zeile({}, []).H, 'Artikelnummer nicht in der Artikelliste');
});

test('ohne Artikelnummer: kein Abgleich mit der Liste, nur "fehlt"', () => {
  assert.equal(zeile({ artikelnummer: '' }).H, 'fehlt Artikelnummer');
});

test('mehrere Gruende in fester Reihenfolge, mit "; " verbunden; Claudes Grund steht dann vorn', () => {
  const z = zeile({ artikelnummer: 'VP-3050', menge: null, sicher: false, grund: 'Menge nicht lesbar' });
  assert.equal(z.H, 'Menge nicht lesbar; fehlt Menge; Artikelnummer nicht in der Artikelliste');
  const y = zeile({ artikelnummer: 'VP-2101', einheit: 'Rolle', sicher: false, grund: '' });
  assert.equal(y.H, 'vom Modell als unsicher markiert; Einheit Rolle passt nicht zur Artikelliste (Karton)');
});

test('bei PRÜFEN fehlt ein Grund von Claude, der die Position sicher nennt', () => {
  assert.equal(zeile({ artikelnummer: 'VP-3050', grund: 'alles klar' }).H, 'Artikelnummer nicht in der Artikelliste');
});

test('doppelte Gruende stehen einmal', () => {
  assert.equal(zeile({ menge: null, sicher: false, grund: 'fehlt Menge' }).H, 'fehlt Menge');
});

test('Positionen werden ab 1 gezaehlt, in der Reihenfolge der Antwort', () => {
  const z = er.ergZeilen(erf(pos({ artikelnummer: 'VP-2010', einheit: 'Rolle' }), pos({}), pos({ artikelnummer: 'X-1' })), LISTE);
  assert.deepEqual(z.slice(3).map((r) => [r.A, r.B, r.G]), [[1, 'VP-2010', 'OK'], [2, 'VP-1001', 'OK'], [3, 'X-1', 'PRÜFEN']]);
});

test('doppelte Artikelnummer in der Liste: der letzte Eintrag gilt', () => {
  const liste = [{ artikelnummer: 'VP-1001', einheit: 'Karton' }, { artikelnummer: 'vp-1001', einheit: 'Stk' }];
  assert.equal(zeile({}, liste).G, 'OK');
});

test('Hilfen: Text, Schluessel, Einheit, Zahl', () => {
  assert.equal(er.ergText(null), '');
  assert.equal(er.ergText(0), '0');
  assert.equal(er.ergSchluessel(' vp - 1 '), 'VP-1');
  assert.equal(er.ergEinheit(' St. '), 'stk');
  assert.equal(er.ergEinheit('Kart.'), 'kart');
  assert.equal(er.ergZahl(-1), -1);
  assert.equal(er.ergZahl('1'), null);
});

test('Fehlertexte ohne ": " (der Code-Node schneidet bis dorthin ab)', () => {
  for (const f of [() => er.ergErfassung(antwort('{}', 'max_tokens')), () => er.ergErfassung({ stop_reason: 'end_turn' })]) {
    assert.throws(f, (e) => !e.message.includes(': '));
  }
});
