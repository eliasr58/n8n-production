'use strict';
// vergleich.js (Regeln 5, 6, 7) und ausgabe.js (Excel und abweichungen.csv). Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const vg = require('../kern/vergleich.js');
const ag = require('../kern/ausgabe.js');
const ab = require('../kern/ab.js');
const zu = require('../kern/zuordnung.js');
const { bpos, epos, erfassung } = require('./hilfen.js');

const OPT = { land: 'BY', preisPromille: 5, terminArbeitstage: 2 };
const bestellung = (positionen, o) => Object.assign({ nr: 'B-26-0412', lieferant: 'Beispiel Großhandel GmbH', zahlungsziel: '30 Tage netto', incoterm: 'DAP', positionen }, o);
function lauf(bp, ep, eo, bo, hinweise, opt) {
  const b = bestellung(bp, bo);
  const a = ab.abLesen(erfassung(ep, eo));
  return vg.vgVergleich(b, a, zu.zuOrdnen(b.positionen, a.positionen), hinweise, opt || OPT);
}
// nur die Positionsbefunde, ohne Kopf
const pos = (r) => r.befunde.filter((x) => x.pos !== '').map((x) => [x.feld, x.status]);
const eins = (bo, eo, hinweise) => lauf([bpos(bo || {})], [epos(eo || {})], {}, {}, hinweise);

test('alle Felder gleich: eine Zeile je Position, GLEICH; Kopf gleich', () => {
  const r = eins();
  assert.deepEqual(r.befunde.map((x) => [x.pos, x.feld, x.status]), [['', 'zahlungsziel', 'GLEICH'], ['', 'incoterm', 'GLEICH'], ['1', 'position', 'GLEICH']]);
  assert.equal(r.warnung, '');
});

test('Regel 5 Preis: genau 0,5 % ist keine Abweichung, knapp darueber eine', () => {
  assert.deepEqual(pos(eins({ preis: '10,00' }, { einzelpreis: 10.05 })), [['position', 'GLEICH']]);
  assert.equal(eins({ preis: '10,00' }, { einzelpreis: 10.05 }).befunde[2].grund, 'Preis +0,50 %, innerhalb der Toleranz');
  const r = eins({ preis: '10,00' }, { einzelpreis: 10.051 });
  assert.deepEqual(r.befunde[2], { pos: '1', feld: 'preis', soll: '10,00', ist: '10,05', status: 'ABWEICHUNG', grund: 'Preis +0,51 % (Toleranz 0,5 %)', csv: true });
  assert.equal(eins({ preis: '10,00' }, { einzelpreis: 9.949 }).befunde[2].status, 'ABWEICHUNG');
});

test('Regel 5 Preis: Ist mit so vielen Stellen wie die Bestellung, mindestens zwei; Preis je 100 umgerechnet', () => {
  const r = eins({ preis: '0,0340', menge: '2000' }, { einzelpreis: 3.32, preis_je: 100, menge: 2000 });
  assert.deepEqual([r.befunde[2].soll, r.befunde[2].ist, r.befunde[2].status, r.befunde[2].grund], ['0,0340', '0,0332', 'ABWEICHUNG', 'Preis -2,35 % (Toleranz 0,5 %)']);
});

test('Regel 5 Preis: Toleranz ist Parameter', () => {
  const r = lauf([bpos({ preis: '10,00' })], [epos({ einzelpreis: 10.03 })], {}, {}, {}, { land: 'BY', preisPromille: 0, terminArbeitstage: 2 });
  assert.equal(r.befunde[2].status, 'ABWEICHUNG');
});

test('Regel 5 Termin: genau 2 Arbeitstage ist keine Abweichung, 3 sind eine - Feiertage Bayern', () => {
  assert.deepEqual(pos(eins({ termin: '23.12.2026' }, { liefertermin: '28.12.2026' })), [['position', 'GLEICH']]);
  const r = eins({ termin: '04.12.2026' }, { liefertermin: '01.12.2026' });
  assert.deepEqual(r.befunde[2], { pos: '1', feld: 'termin', soll: '04.12.2026', ist: '01.12.2026', status: 'ABWEICHUNG', grund: 'Termin 3 Arbeitstage früher (Toleranz 2, BY)', csv: true });
  assert.equal(eins({ termin: '04.01.2027' }, { liefertermin: '07.01.2027' }).befunde[2].status, 'GLEICH');
});

test('Regel 5 Termin: Bundesland ist Parameter - in NRW ist der 06.01. Arbeitstag', () => {
  const r = lauf([bpos({ termin: '04.01.2027' })], [epos({ liefertermin: '07.01.2027' })], {}, {}, {}, { land: 'NW', preisPromille: 5, terminArbeitstage: 2 });
  assert.equal(r.befunde[2].status, 'ABWEICHUNG');
});

test('Regel 5 Termin: Formate des Belegs werden gelesen; fehlend oder unlesbar ist PRUEFEN', () => {
  assert.deepEqual(pos(eins({}, { liefertermin: 'Di 15.12.2026' })), [['position', 'GLEICH']]);
  assert.deepEqual(pos(eins({}, { liefertermin: '15. Dezember 2026' })), [['position', 'GLEICH']]);
  assert.deepEqual(eins({}, { liefertermin: 'KW 51' }).befunde.slice(2).map((x) => [x.feld, x.status, x.grund]), [['termin', 'PRÜFEN', 'Liefertermin nicht lesbar']]);
  assert.deepEqual(eins({}, { liefertermin: '' }).befunde.slice(2).map((x) => [x.feld, x.status]), [['termin', 'PRÜFEN']]);
});

test('Regel 5 Menge: exakt - weniger oder mehr ist ABWEICHUNG', () => {
  assert.deepEqual(eins({ menge: '500' }, { menge: 400, positionssumme: null }).befunde[2], { pos: '1', feld: 'menge', soll: '500', ist: '400', status: 'ABWEICHUNG', grund: 'AB bestätigt weniger', csv: true });
  assert.equal(eins({ menge: '500' }, { menge: 501 }).befunde[2].grund, 'AB bestätigt mehr');
  assert.equal(eins({ menge: '1.000' }, { menge: 1000 }).befunde[2].feld, 'position');
});

test('Regel 5 Zahlungsziel: nach Tagen und Skonto, nicht nach Wortlaut', () => {
  for (const t of ['Zahlbar innerhalb von 30 Tagen ohne Abzug.', '30 TG NETTO', '30 days net / 30 Tage netto', '30 Tage rein netto']) {
    assert.equal(lauf([bpos({})], [epos({})], { zahlungsziel: t }).befunde[0].status, 'GLEICH', t);
  }
  const s = lauf([bpos({})], [epos({})], { zahlungsziel: '14 TG 2% SKONTO / 30 TG NETTO' }, { zahlungsziel: '14 Tage 2 % Skonto, 30 Tage netto' });
  assert.equal(s.befunde[0].status, 'GLEICH');
  const r = lauf([bpos({})], [epos({})], { zahlungsziel: 'Zahlbar innerhalb von 14 Tagen ohne Abzug.' });
  assert.deepEqual(r.befunde[0], { pos: '', feld: 'zahlungsziel', soll: '30 Tage netto', ist: '14 Tage netto', status: 'ABWEICHUNG', grund: 'anderes Zahlungsziel', csv: true });
  const k = lauf([bpos({})], [epos({})], { zahlungsziel: '10 days 3 % discount, 45 days net / 10 Tage 3 % Skonto, 45 Tage netto' });
  assert.equal(k.befunde[0].ist, '10 Tage 3 % Skonto, 45 Tage netto');
});

test('Regel 5 Zahlungsziel: fehlt oder unlesbar ist PRUEFEN', () => {
  assert.equal(lauf([bpos({})], [epos({})], { zahlungsziel: '' }).befunde[0].status, 'PRÜFEN');
  assert.equal(lauf([bpos({})], [epos({})], { zahlungsziel: 'sofort' }).befunde[0].grund, 'Zahlungsziel nicht lesbar');
  assert.equal(vg.vgZahlungsziel('30 Tage netto, 60 Tage netto'), null);
});

test('Regel 5 Incoterm: der Code zaehlt, nicht der Ort', () => {
  assert.equal(lauf([bpos({})], [epos({})], { incoterm: 'DAP Kesselried (Incoterms 2020)' }).befunde[1].status, 'GLEICH');
  assert.deepEqual(lauf([bpos({})], [epos({})], { incoterm: 'EXW Beispielstadt' }).befunde[1], { pos: '', feld: 'incoterm', soll: 'DAP', ist: 'EXW', status: 'ABWEICHUNG', grund: 'anderer Incoterm', csv: true });
  assert.equal(lauf([bpos({})], [epos({})], { incoterm: 'frei Haus' }).befunde[1].status, 'PRÜFEN');
});

test('Regel 5 Position: fehlt in der AB und zusaetzlich in der AB', () => {
  const r = lauf([bpos({ pos: '1' }), bpos({ pos: '2', artikelnummer: 'FK 6010-03', bezeichnung: 'Griffmulde ABS', menge: '7' })],
    [epos({}), epos({ artikelnummer: 'BG-9', bezeichnung: 'Absperrband', menge: 1 })], {});
  assert.deepEqual(r.befunde.slice(2).map((x) => [x.pos, x.feld, x.soll, x.ist, x.status]),
    [['1', 'position', 'BG-1001', 'BG-1001', 'GLEICH'], ['2', 'position', 'FK 6010-03', '', 'ABWEICHUNG'], ['', 'position', '', 'BG-9', 'ABWEICHUNG']]);
});

test('Regel 2 im Vergleich: unklare Zuordnung erscheint als PRUEFEN', () => {
  const r = lauf([bpos({ pos: '1' }), bpos({ pos: '2' })], [epos({}), epos({})], {});
  assert.deepEqual(pos(r), [['position', 'PRÜFEN'], ['position', 'PRÜFEN']]);
});

test('Regel 6: Textabweichung bei stimmenden Zahlen ist HINWEIS, nie ABWEICHUNG - mit Urteil von Claude', () => {
  const ohne = eins({}, { bezeichnung: 'Schraube 6-kant M8x40 vz' });
  assert.deepEqual(ohne.befunde.slice(2).map((x) => [x.feld, x.status, x.grund, x.csv]), [['bezeichnung', 'HINWEIS', 'Bezeichnung anders, kein Hinweis', false]]);
  for (const [urteil, text] of [['identisch', 'dieselbe Ausführung'], ['wahrscheinlich', 'wahrscheinlich dieselbe Ausführung'], ['abweichung', 'andere Ausführung']]) {
    const r = eins({}, { bezeichnung: 'Schraube 6-kant M8x40 vz' }, { 0: { urteil, satz: 'Satz.' } });
    assert.deepEqual([r.befunde[2].status, r.befunde[2].grund], ['HINWEIS', 'Bezeichnung anders; Claude: ' + text + ' - Satz.'], urteil);
  }
});

test('Regel 6: gekuerzter Text ist HINWEIS ohne Claude; gleicher Text in anderer Schreibweise ist gleich', () => {
  assert.deepEqual(pos(eins({}, { bezeichnung: 'SECHSKANTSCHRAUBE M8 X 40' })), [['bezeichnung', 'HINWEIS']]);
  assert.equal(eins({}, { bezeichnung: 'SECHSKANTSCHRAUBE M8 X 40' }).befunde[2].grund, 'Bezeichnung gekürzt');
  assert.deepEqual(pos(eins({}, { bezeichnung: 'sechskantschraube  m8 x 40  VERZINKT' })), [['position', 'GLEICH']]);
});

test('Regel 6: in der AB ergaenzter Text ist nicht gekuerzt, sondern anders; zu kurzer Anfang zaehlt nicht', () => {
  assert.equal(vg.vgBezArt('Sechskantschraube M8 x 40', 'Sechskantschraube M8 x 40 (Stahl)'), 'anders');
  assert.equal(vg.vgBezArt('Sechskantschraube M8 x 40', 'SECHSKANTSCHRAUBE M8'), 'gekuerzt');
  assert.equal(vg.vgBezArt('Sechskantschraube M8 x 40', 'Sechskant'), 'anders');
  assert.equal(vg.vgBezArt('Mutter  M8', 'mutter m8'), 'gleich');
});

test('Regel 6: nur abweichende Bezeichnungen gehen in die zweite Anfrage, Schluessel = Index des Paars', () => {
  const b = [bpos({ pos: '1' }), bpos({ pos: '2', artikelnummer: 'BG-2', bezeichnung: 'Klebeband PVC gelb 50 mm x 33 m' }), bpos({ pos: '3', artikelnummer: 'BG-3', bezeichnung: 'Absperrband rot/weiss 500 m' })];
  const a = ab.abLesen(erfassung([epos({}), epos({ artikelnummer: 'BG-2', bezeichnung: 'PVC-Klebeband, gelb, 50 mm breit' }), epos({ artikelnummer: 'BG-3', bezeichnung: 'ABSPERRBAND ROT/WEISS' })])).positionen;
  assert.deepEqual(vg.vgHinweisPaare(zu.zuOrdnen(b, a)), [{ schluessel: '1', bestellung: 'Klebeband PVC gelb 50 mm x 33 m', ab: 'PVC-Klebeband, gelb, 50 mm breit' }]);
  assert.deepEqual(vg.vgHinweisPaare(null), []);
});

test('Einheit: Synonyme gleich, sonst HINWEIS ohne CSV', () => {
  for (const e of ['Stück', 'ST', 'pcs', 'Stk.']) assert.deepEqual(pos(eins({}, { einheit: e })), [['position', 'GLEICH']], e);
  assert.equal(vg.vgEinheit('box'), vg.vgEinheit('Pkg'));
  assert.deepEqual(eins({}, { einheit: 'Karton' }).befunde.slice(2).map((x) => [x.feld, x.status, x.csv]), [['einheit', 'HINWEIS', false]]);
});

test('Unsicher erfasst: nie GLEICH - jedes gleiche Feld wird PRUEFEN, Abweichungen bleiben', () => {
  const r = eins({}, { sicher: false, grund: 'Ziffer verdeckt' });
  assert.deepEqual(pos(r), [['menge', 'PRÜFEN'], ['preis', 'PRÜFEN'], ['termin', 'PRÜFEN'], ['einheit', 'PRÜFEN'], ['bezeichnung', 'PRÜFEN']]);
  assert.equal(r.befunde[2].grund, 'unsicher erfasst (Ziffer verdeckt)');
  assert.deepEqual(r.befunde.slice(2).map((x) => x.csv), [true, true, true, false, false]);
  assert.deepEqual(pos(eins({}, { sicher: false, menge: 400, positionssumme: null })).slice(0, 2), [['menge', 'ABWEICHUNG'], ['preis', 'PRÜFEN']]);
});

test('Regel 7: Bestell-Nr. passt zu keiner Bestellung - Warnung, kein Positionsvergleich', () => {
  const a = ab.abLesen(erfassung([epos({})], { bestell_nr: 'B-26-0150' }));
  const r = vg.vgVergleich(null, a, null, {}, OPT);
  assert.equal(r.warnung, 'Bestell-Nr. B-26-0150 passt zu keiner Bestellung - kein Positionsvergleich');
  assert.deepEqual(r.befunde, [{ pos: '', feld: 'bestell_nr', soll: '', ist: 'B-26-0150', status: 'ABWEICHUNG', grund: r.warnung, csv: true }]);
  const leer = vg.vgVergleich(null, ab.abLesen(erfassung([], { bestell_nr: '' })), null, {}, OPT);
  assert.deepEqual([leer.warnung, leer.befunde[0].status], ['AB ohne Bestell-Nr. - kein Positionsvergleich', 'PRÜFEN']);
});

test('Ausgabe Excel: Kopf, Hinweis, Leerzeile, Spaltenkoepfe, Befunde', () => {
  const a = ab.abLesen(erfassung([epos({})], { bestell_nr: 'B-26-0150' }));
  const t = ag.agTabelle(a, vg.vgVergleich(null, a, null, {}, OPT));
  assert.deepEqual(t, [
    { A: 'Lieferant', B: 'Beispiel Großhandel GmbH', C: 'AB-Nr.', D: 'AB-90127', E: 'Bestell-Nr.', F: 'B-26-0150' },
    { A: 'Hinweis', B: 'Bestell-Nr. B-26-0150 passt zu keiner Bestellung - kein Positionsvergleich', C: '', D: '', E: '', F: '' },
    { A: '', B: '', C: '', D: '', E: '', F: '' },
    { A: 'Pos.', B: 'Feld', C: 'Bestellung', D: 'AB', E: 'Status', F: 'Grund' },
    { A: '', B: 'Bestell-Nr.', C: '', D: 'B-26-0150', E: 'ABWEICHUNG', F: 'Bestell-Nr. B-26-0150 passt zu keiner Bestellung - kein Positionsvergleich' },
  ]);
});

test('Ausgabe CSV: Format von soll.csv, nur ABWEICHUNG und PRUEFEN der CSV-Felder, Feld mit Semikolon in Anfuehrungszeichen', () => {
  const befunde = [
    { pos: '2', feld: 'preis', soll: '6,40', ist: '6,59', status: 'ABWEICHUNG', csv: true },
    { pos: '', feld: 'zahlungsziel', soll: '30 Tage netto', ist: 'a;b', status: 'PRÜFEN', csv: true },
    { pos: '1', feld: 'bezeichnung', soll: 'x', ist: 'y', status: 'HINWEIS', csv: false },
    { pos: '3', feld: 'position', soll: 'BG-3', ist: 'BG-3', status: 'GLEICH', csv: false },
  ];
  assert.equal(ag.agCsv('AB_26-4471.pdf', befunde), 'Beleg;Pos.;Feld;Soll;Ist;art\nAB_26-4471.pdf;2;preis;6,40;6,59;abweichung\nAB_26-4471.pdf;;zahlungsziel;30 Tage netto;"a;b";pruefen\n');
});
