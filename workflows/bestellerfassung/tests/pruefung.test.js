'use strict';
// pruefung.js: Zahlenformat, Preiseinheit, Rechenprobe, Vollstaendigkeit, Kunde gegen Empfaenger, Einheiten.
// Faelle nach der Lesepruefung vom 07.12.2026 (L21, S06, S12, S13, L22, Kopf Kunde). Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const pf = require('../kern/pruefung.js');
const er = require('../kern/ergebnis.js');
const aw = require('../kern/antwort.js');

const EMPF = 'Lieferant Beispiel GmbH';
const K = { empfaenger: EMPF, seiten: 1 };
const pos = (menge, einzelpreis, gesamtpreis, extra = {}) => ({ artikelnummer: 'VP-1001', bezeichnung: 'Faltkarton', menge,
  einheit: 'Stk', einzelpreis, preiseinheit: '', rabatt: '', gesamtpreis, sicher: true, grund: 'eindeutig', ...extra });
const erf = (positionen, extra = {}) => ({ kunde: 'Kunde Beispiel 01', bestelldatum: '01.12.2026', wunschliefertermin: '14.12.2026',
  seiten: 1, seiten_laut_beleg: null, anzahl_positionen: positionen.length, anzahl_bestellungen: 1, belegsumme: '', positionen, ...extra });
const zeilen = (e, k = K, liste = null) => pf.pfZeilen(e, liste, k, er.ergZeilen);
const status = (z) => z.slice(3).map((x) => x.G);
const hinweis = (z) => (z[0].G === 'Hinweis' ? z[0].H : '');

test('Zahl wie gedruckt: eindeutig, mehrdeutig, nicht lesbar', () => {
  assert.deepEqual(pf.pfZahl('0,92').werte, [0.92]);
  assert.deepEqual(pf.pfZahl('3.485,00').werte, [3485]);
  assert.deepEqual(pf.pfZahl('9,730.00').werte, [9730]);
  assert.deepEqual(pf.pfZahl('0.650').werte, [0.65], 'fuehrende 0: Dezimaltrenner');
  assert.deepEqual(pf.pfZahl('1.000.000').werte, [1000000]);
  assert.deepEqual(pf.pfZahl('5,000').werte, [5000, 5], 'mehrdeutig');
  assert.deepEqual(pf.pfZahl('1.250').werte, [1250, 1.25], 'mehrdeutig');
  assert.deepEqual(pf.pfZahl('4,35 €').werte, [4.35]);
  assert.deepEqual(pf.pfZahl(12).werte, [12]);
  assert.equal(pf.pfZahl('').leer, true);
  assert.deepEqual(pf.pfZahl('lt. RV').werte, []);
  assert.deepEqual(pf.pfZahl('1,2,3').werte, []);
});

test('Zahlenformat je Beleg: belegt, keins, Widerspruch', () => {
  assert.equal(pf.pfFormat(['0,92', '5,000'].map(pf.pfZahl)), ',');
  assert.equal(pf.pfFormat(['3,250.00', '5,000'].map(pf.pfZahl)), '.');
  assert.equal(pf.pfFormat(['5,000', '500'].map(pf.pfZahl)), null);
  assert.equal(pf.pfFormat(['0,92', '0.65'].map(pf.pfZahl)), 'widerspruch');
  assert.deepEqual(pf.pfLesarten(pf.pfZahl('5,000'), '.'), [5000]);
  assert.deepEqual(pf.pfLesarten(pf.pfZahl('5,000'), ','), [5]);
});

test('Preiseinheit: Ziffern, C, Tausend, sonst 1 ("je m" ist Meter)', () => {
  for (const [t, w] of [['', 1], ['je 100', 100], ['Preis/100 Stk', 100], ['per C', 100], ['pro 1000', 1000], ['je Tausend', 1000],
    ['je Stück', 1], ['je m', 1], [null, 1]]) assert.equal(pf.pfPreiseinheit(t), w, String(t));
});

test('L21: "Preis je 100" - mit Preiseinheit umgerechnet und OK, ohne Preiseinheit PRUEFEN (vorher 92 € OK)', () => {
  const mit = zeilen(erf([pos('2.000', '92,00', '1.840,00', { preiseinheit: 'je 100' })], { belegsumme: '1.840,00' }));
  assert.deepEqual(status(mit), ['OK']);
  assert.equal(mit[3].F, 0.92);
  assert.equal(mit[3].D, 2000);
  assert.match(mit[3].H, /^Preis je 100 umgerechnet \(92,00\)/);
  assert.equal(hinweis(mit), '');
  const ohne = zeilen(erf([pos('2.000', '92,00', '1.840,00')]));
  assert.deepEqual(status(ohne), ['PRÜFEN']);
  assert.match(ohne[3].H, /^Preiseinheit unklar - der Positionsbetrag passt nur zu Preis je 100/);
});

test('S06: "5,000" und "1,250" - englisches Format aus den Betraegen, dann eindeutig (vorher 5 und 1,25)', () => {
  const e = erf([pos('5,000', '0.650', '3,250.00'), pos('1,250', '2.400', '3,000.00')], { belegsumme: '6,250.00' });
  const z = zeilen(e);
  assert.deepEqual(z.slice(3).map((x) => x.D), [5000, 1250]);
  assert.deepEqual(status(z), ['OK', 'OK']);
});

test('mehrdeutige Zahl ohne Format: Rechenprobe entscheidet, sonst PRUEFEN', () => {
  const probe = zeilen(erf([pos('1,250', '3', '3750')]));
  assert.equal(probe[3].D, 1250, '1250 x 3 = 3750, 1,25 x 3 nicht');
  assert.deepEqual(status(probe), ['OK']);
  const belegt = zeilen(erf([pos('1,250', '2,4', '3000')]));
  assert.deepEqual(status(belegt), ['PRÜFEN'], '2,4 belegt das Dezimalkomma: 1,25 x 2,4 passt nicht zu 3000');
  const ohne = zeilen(erf([pos('1,250', '', '', { einheit: 'kg' })]));
  assert.deepEqual(status(ohne), ['PRÜFEN']);
  assert.match(ohne[3].H, /^Zahl mehrdeutig \(1,250\)/);
});

test('Stueckzahlen sind ganz: "2.500 Stk" ist ohne weitere Zahl eindeutig 2500', () => {
  const z = zeilen(erf([pos('2.500', 'lt. RV', '')]));
  assert.equal(z[3].D, 2500);
  assert.deepEqual(status(z), ['OK']);
  assert.equal(z[3].F, '', 'lt. RV ist kein Preis');
  assert.match(z[3].H, /Preis laut Beleg lt\. RV/);
  assert.deepEqual(status(zeilen(erf([pos('500', '4,3,5', '')]))), ['PRÜFEN'], 'Ziffern, aber nicht lesbar');
  assert.deepEqual(status(zeilen(erf([pos('5,000', '', '')]))), ['PRÜFEN'], '5,000 und 5 sind beide ganz');
});

test('Rechenprobe mit Rabatt; passt sie nicht: PRUEFEN mit Grund', () => {
  assert.deepEqual(status(zeilen(erf([pos('1.000', '0,291', '282,27', { rabatt: '3,0' })]))), ['OK']);
  const falsch = zeilen(erf([pos('360', '4,95', '1.188,00')]));
  assert.deepEqual(status(falsch), ['PRÜFEN']);
  assert.match(falsch[3].H, /^Menge x Preis passt nicht zum Positionsbetrag \(1\.188,00\)/);
});

test('Belegsumme fehlt im Ergebnis (Seite 2 nicht gelesen): Hinweis oben, ganzer Beleg PRUEFEN', () => {
  const z = zeilen(erf([pos('500', '4,35', '2.175,00'), pos('200', '2,10', '420,00')], { belegsumme: '3.485,00' }));
  assert.match(hinweis(z), /^Möglicherweise unvollständig - Belegsumme 3\.485,00 weicht von der Summe der Positionen 2595,00 ab$/);
  assert.deepEqual(status(z), ['PRÜFEN', 'PRÜFEN']);
  assert.ok(z.slice(3).every((x) => x.H.startsWith('Beleg prüfen, siehe Hinweis oben')));
});

test('Vollstaendigkeit: Seiten, Zahl der Positionen, Seite x von y, nicht gemeldet', () => {
  const p2 = [pos('500', '', ''), pos('200', '', '')];
  assert.match(hinweis(zeilen(erf(p2, { seiten: 1 }), { empfaenger: EMPF, seiten: 2 })), /gelesen 1 von 2 Seiten/);
  assert.match(hinweis(zeilen(erf(p2, { anzahl_positionen: 3 }))), /der Beleg nennt 3 Positionen, übertragen 2/);
  assert.match(hinweis(zeilen(erf(p2, { seiten_laut_beleg: 2 }))), /der Beleg nennt 2 Seiten, die Datei hat 1/);
  assert.match(hinweis(zeilen(erf(p2, { anzahl_positionen: null, seiten: null }))), /Zahl der Positionen nicht gemeldet; Seitenzahl nicht gemeldet/);
  assert.match(hinweis(zeilen(erf(p2), { empfaenger: EMPF, seiten: 2, bilder: 1 })), /1 Bilder für 2 Seiten/);
  assert.equal(hinweis(zeilen(erf(p2))), '');
});

test('S13: zwei Bestellungen in einer Datei - Hinweis, ganzer Beleg PRUEFEN', () => {
  const z = zeilen(erf([pos('500', '', ''), pos('200', '', '')], { anzahl_bestellungen: 2 }));
  assert.equal(hinweis(z), 'Mehrere Bestellungen in einer Datei (2) - bitte einzeln erfassen');
  assert.deepEqual(status(z), ['PRÜFEN', 'PRÜFEN']);
});

test('keine Position: Hinweis und eine Zeile PRUEFEN', () => {
  const z = zeilen(erf([]));
  assert.match(hinweis(z), /keine Position erkannt/);
  assert.equal(z.length, 4);
  assert.equal(z[3].G, 'PRÜFEN');
});

test('Kunde: leer, gleich dem Empfaenger (auch verstuemmelt), Empfaenger fehlt -> Hinweis, PRUEFEN', () => {
  const p = [pos('500', '', '')];
  for (const kunde of ['Lieferant Beispiel GmbH', 'Lieferant Beispiel', 'ferant Beispiel GmbH', 'Lieferant Beispeil GmbH']) {
    const z = zeilen(erf(p, { kunde }));
    assert.equal(hinweis(z), 'Kunde unklar - erfasst ist der Empfänger Lieferant Beispiel GmbH', kunde);
    assert.deepEqual(status(z), ['PRÜFEN']);
  }
  assert.equal(hinweis(zeilen(erf(p, { kunde: '' }))), 'Kunde fehlt');
  assert.equal(hinweis(zeilen(erf(p), { seiten: 1 })), 'Kunde nicht prüfbar - Empfänger nicht angegeben');
  assert.equal(hinweis(zeilen(erf(p, { kunde: 'Kunde Beispiel 01' }))), '');
  assert.equal(pf.pfGleicheFirma('Huber Kunststofftechnik GmbH', 'Beispielwerk Kunststoffteile GmbH'), false);
});

test('Einheiten: pcs, pc, EA, each, St. gelten als Stk - im Beleg und in der Artikelliste; fehlende bleibt PRUEFEN', () => {
  for (const e of ['pcs', 'pc', 'EA', 'each', 'St.', 'Stück', 'STK']) assert.equal(pf.pfEinheit(e), 'Stk', e);
  const liste = [{ artikelnummer: 'VP-1001', einheit: 'ST' }];
  assert.deepEqual(status(zeilen(erf([pos('500', '', '', { einheit: 'pcs' })]), K, liste)), ['OK'], 'L22: vorher PRUEFEN');
  assert.deepEqual(status(zeilen(erf([pos('500', '', '', { einheit: '' })]), K, liste)), ['PRÜFEN']);
});

test('ungueltige Antwort (antwZeilen): Kopf mit Hinweis, alle Zeilen PRUEFEN mit dem festen Grund', () => {
  const p = { ok: false, erfassung: null, fehler: 'Antwort unvollstaendig - finish_reason length' };
  const z = aw.antwZeilen(p, null, (e, l) => pf.pfZeilen(e, l, { ...K, antwort_ok: false }, er.ergZeilen));
  assert.match(hinweis(z), /^Möglicherweise unvollständig - KI-Antwort unvollständig oder ungültig/);
  assert.deepEqual(status(z), ['PRÜFEN']);
  assert.equal(z[3].H, aw.ANTW_GRUND_UNGUELTIG);
});

test('Meldung statt Ergebnis: Kopf mit Hinweis, eine Zeile PRUEFEN, Aufbau wie ergZeilen', () => {
  const z = pf.pfMeldungZeilen('Beleg nicht lesbar - JBIG2');
  assert.equal(z[0].A, 'Kunde');
  assert.equal(z[2].A, 'Pos');
  assert.equal(hinweis(z), 'Beleg nicht lesbar - JBIG2');
  assert.deepEqual(status(z), ['PRÜFEN']);
});

test('nie OK, wenn ein Hinweis da ist', () => {
  const faelle = [
    erf([pos('500', '', '')], { anzahl_bestellungen: 2 }), erf([pos('500', '', '')], { kunde: EMPF }),
    erf([pos('500', '4,35', '2.175,00')], { belegsumme: '9.999,00' }), erf([pos('500', '', '')], { anzahl_positionen: 7 }),
  ];
  for (const e of faelle) {
    const z = zeilen(e);
    assert.ok(hinweis(z), JSON.stringify(e).slice(0, 80));
    assert.ok(status(z).every((s) => s === 'PRÜFEN'));
  }
});

// Verdeckter Preis (Auftrag 08.12.2026): S16/S17 aus dem Prüfstand - Fleck ueber Preis und Positionsbetrag von Pos. 2; das
// Modell laesst beide leer und nennt die Position sicher. Die Regel im Kern haengt nicht vom Modell ab.
const s17 = (p2, extra = {}) => erf([pos('150', '3,80', '570,00'), { ...pos('80', '', ''), ...p2 }, pos('2.500', '1,05', '2.625,00'),
  pos('1.500', '0,79', '1.185,00')], extra);

test('S17: Preis und Positionsbetrag fehlen, keine Belegsumme - Pos. 2 PRUEFEN, die anderen OK, kein Hinweis (vorher OK)', () => {
  for (const leer of ['', null]) {
    const z = zeilen(s17({ einzelpreis: leer, gesamtpreis: leer, grund: 'Preise im Beleg unlesbar.' }));
    assert.deepEqual(status(z), ['OK', 'PRÜFEN', 'OK', 'OK'], String(leer));
    assert.equal(hinweis(z), '');
    assert.match(z[4].H, /^Preis fehlt - andere Positionen im Beleg haben einen Preis; Positionsbetrag fehlt - andere Positionen im Beleg haben einen Positionsbetrag/);
    assert.equal(z[4].F, '');
    assert.deepEqual(status(zeilen(s17({ einzelpreis: leer, gesamtpreis: leer }), K, [{ artikelnummer: 'VP-1001', einheit: 'Stk' }])),
      ['OK', 'PRÜFEN', 'OK', 'OK'], 'mit Artikelliste');
  }
});

test('Regel ohne das Modell: nur der Preis fehlt, oder steht als Text ohne Ziffer - PRUEFEN', () => {
  const nurPreis = zeilen(s17({ gesamtpreis: '464,00' }));
  assert.deepEqual(status(nurPreis), ['OK', 'PRÜFEN', 'OK', 'OK']);
  assert.doesNotMatch(nurPreis[4].H, /Positionsbetrag fehlt/);
  const textPreis = zeilen(s17({ einzelpreis: 'lt. RV', gesamtpreis: '464,00' }));
  assert.deepEqual(status(textPreis), ['OK', 'PRÜFEN', 'OK', 'OK'], 'Text ohne Ziffer ist kein Preis');
  assert.match(textPreis[4].H, /Preis fehlt - andere Positionen im Beleg haben einen Preis/);
});

test('Regel ohne das Modell: dasselbe fuer Menge und Positionsbetrag', () => {
  const menge = zeilen(erf([pos('500', '', ''), pos('', '', ''), pos('200', '', '')]));
  assert.deepEqual(status(menge), ['OK', 'PRÜFEN', 'OK']);
  assert.match(menge[4].H, /Menge fehlt - andere Positionen im Beleg haben eine Menge/);
  const betrag = zeilen(erf([pos('500', '4,35', '2.175,00'), pos('200', '2,10', '')]));
  assert.deepEqual(status(betrag), ['OK', 'PRÜFEN']);
  assert.match(betrag[4].H, /^Positionsbetrag fehlt - andere Positionen im Beleg haben einen Positionsbetrag/);
});

test('Beleg ganz ohne Preise (und ohne Betraege): normale Bestellung, kein Pruefgrund', () => {
  const z = zeilen(erf([pos('500', '', ''), pos('200', '', ''), pos('40', null, null)]));
  assert.deepEqual(status(z), ['OK', 'OK', 'OK']);
  assert.ok(z.slice(3).every((x) => !/fehlt/.test(x.H)));
  assert.equal(hinweis(z), '');
  assert.deepEqual(status(zeilen(erf([pos('500', 'lt. RV', ''), pos('200', 'lt. RV', '')]))), ['OK', 'OK'], 'nur Text, nirgends ein Preis');
});

test('S11: Preis unter dem Fleck gelesen, Rechenprobe passt - die Regel greift nicht, OK', () => {
  const z = zeilen(s17({ einzelpreis: '5,80', gesamtpreis: '464,00' }));
  assert.deepEqual(status(z), ['OK', 'OK', 'OK', 'OK']);
  assert.equal(z[4].F, 5.8);
});

test('S16: verdeckter Preis mit gedruckter Belegsumme - Hinweis oben, der ganze Beleg PRUEFEN', () => {
  const z = zeilen(s17({}, { belegsumme: '4.844,00' }));
  assert.match(hinweis(z), /^Möglicherweise unvollständig - Belegsumme nicht prüfbar/);
  assert.deepEqual(status(z), ['PRÜFEN', 'PRÜFEN', 'PRÜFEN', 'PRÜFEN']);
});

// Artikelliste als Ergebnis von liLesen (liste.js, Auftrag 08.12.2026): Preis, Einheit, doppelte Nummern, Meldung, Infozeile
Object.assign(global, require('../kern/inflate.js'), pf);
const li = require('../kern/liste.js');
const liste = (text) => li.liLesen(Buffer.from(text), 'liste.csv');
const vp = (nr, menge, preis, einheit = 'Stk', extra = {}) => pos(menge, preis, '', { artikelnummer: nr, einheit, ...extra });

test('Liste mit Preis: Abweichung ueber 0,5 Cent und 0,1 % -> PRUEFEN mit Grund; innerhalb: OK', () => {
  const l = liste('Artikelnummer;Einheit;Preis\nVP-1001;Stk;0,45\nVP-1004;Stk;1,12\nVP-2010;Rolle;1,354\n');
  const z = zeilen(erf([vp('VP-1001', '500', '0,48'), vp('VP-1004', '200', '1,12'), vp('VP-2010', '36', '1,35', 'Rolle')]), K, l);
  assert.deepEqual(status(z), ['PRÜFEN', 'OK', 'OK']);
  assert.match(z[3].H, /^Preis 0,48 weicht von der Artikelliste ab \(0,45\)/);
  assert.equal(z[0].I, 'Kopfzeile 1, 3 Artikel | Spalten Artikelnummer = Artikelnummer, Einheit = Einheit, Preis = Preis');
});

test('Liste mit Preiseinheit: Listenpreis 48,00 je 100 gegen Belegpreis 0,48 je Stueck -> OK; ohne Belegpreis keine Preispruefung', () => {
  const l = liste('Artikelnummer;Einheit;Preis;PE\nVP-1001;Stk;48,00;100\n');
  assert.deepEqual(status(zeilen(erf([vp('VP-1001', '500', '0,48')]), K, l)), ['OK']);
  assert.deepEqual(status(zeilen(erf([vp('VP-1001', '500', '')]), K, l)), ['OK']);
  assert.deepEqual(status(zeilen(erf([vp('VP-1001', '500', '4,80', 'Stk', { preiseinheit: 'je 10' })]), K, l)), ['OK'], 'Beleg je 10');
});

test('andere Einheit als in der Liste: Grund Einheit, keine zweite Meldung zum Preis', () => {
  const l = liste('Artikelnummer;Einheit;Preis\nVP-2101;Karton;54,90\n');
  const z = zeilen(erf([vp('VP-2101', '6', '9,15', 'Rolle')]), K, l);
  assert.deepEqual(status(z), ['PRÜFEN']);
  assert.equal(z[3].H, 'Einheit Rolle passt nicht zur Artikelliste (Karton)');
});

test('Liste ohne Einheit: Einheit nicht geprueft, Preis schon; Infozeile sagt es', () => {
  const l = liste('Artikelnummer;Preis\nVP-2101;54,90\nVP-1001;0,48\n');
  const z = zeilen(erf([vp('VP-1001', '500', '0,48', 'Karton'), vp('VP-2101', '6', '9,15', 'Rolle')]), K, l);
  assert.deepEqual(status(z), ['OK', 'PRÜFEN']);
  assert.equal(z[4].H.split('; ')[0], 'Preis 9,15 weicht von der Artikelliste ab (54,90)');
  assert.match(z[0].I, /ohne Spalte Einheit - Einheit nicht geprüft/);
});

test('Liste ohne Preis: nur Nummer und Einheit, Infozeile sagt "Preis nicht geprueft"', () => {
  const l = liste('Artikelnummer;Einheit\nVP-1001;Stk\n');
  const z = zeilen(erf([vp('VP-1001', '500', '9,99'), vp('VP-9999', '1', '1,00')]), K, l);
  assert.deepEqual(status(z), ['OK', 'PRÜFEN']);
  assert.match(z[4].H, /^Artikelnummer nicht in der Artikelliste/);
  assert.match(z[0].I, /ohne Spalte Preis - Preis nicht geprüft$/);
});

test('doppelte Nummer mit unterschiedlichen Angaben: die Position dazu PRUEFEN, die anderen nicht', () => {
  const l = liste('Artikelnummer;Einheit;Preis\nVP-1001;Stk;0,48\nVP-1004;Stk;1,12\nVP-1001;Stk;0,52\n');
  const z = zeilen(erf([vp('VP-1001', '500', '0,48'), vp('VP-1004', '200', '1,12')]), K, l);
  assert.deepEqual(status(z), ['PRÜFEN', 'OK']);
  assert.match(z[3].H, /^Artikelnummer mehrfach in der Artikelliste mit unterschiedlichen Angaben \(Zeilen 2, 4\)/);
  assert.match(z[0].I, /1 Artikelnummer mehrfach mit unterschiedlichen Angaben \(VP-1001 Zeilen 2\/4\)/);
});

test('Liste nicht verwendbar: Hinweis mit den gefundenen Spalten, Abgleich ohne Liste, alle Positionen PRUEFEN', () => {
  const l = liste('Code;Text;ME\nVP-1001;Karton;Stk\n');
  const z = zeilen(erf([vp('VP-1001', '500', '0,48')]), K, l);
  assert.deepEqual(status(z), ['PRÜFEN']);
  assert.match(hinweis(z), /^Artikelliste nicht verwendbar - keine Spalte für die Artikelnummer erkannt \(gefundene Spalten in Zeile 1 sind Code, Text, ME\)/);
  assert.equal(z[0].I, undefined);
});

test('Standardliste als liLesen-Ergebnis: Zeilen gleich wie mit dem Array (alter Weg), nur die Infozeile kommt dazu', () => {
  const text = 'Artikelnummer;Einheit\nVP-1001;Stk\nVP-2010;Rolle\nvp-2101 ;Karton\n';
  const al = require('../kern/artikelliste.js');
  const e = erf([vp('VP-1001', '500', ''), vp('VP-2010', '36', '', 'Rolle'), vp('VP-2101', '6', '', 'Rolle'), vp('VP-7777', '1', ''),
    vp('', '2', ''), vp('VP-1001', '5', '', 'pcs')]);
  const alt = zeilen(e, K, al.alArtikel(al.alCsvZeilen(text)));
  const neu = zeilen(e, K, liste(text));
  assert.deepEqual(neu.slice(1), alt.slice(1));
  assert.deepEqual(Object.assign({}, neu[0], { I: undefined }), Object.assign({}, alt[0], { I: undefined }));
  assert.ok(neu[0].I && !alt[0].I);
});

test('Menge gleich Positionsnummer -> PRUEFEN (Block 1c), sonst unveraendert', () => {
  const z = zeilen(erf([pos('500', '0,48', ''), pos('2', '0,48', ''), pos('6', '0,48', '')]));
  assert.deepEqual(status(z), ['OK', 'PRÜFEN', 'OK']);
  assert.match(z[4].H, /^Menge gleich Positionsnummer - bitte mit dem Beleg vergleichen/);
  // Zahlenformat aufgeloest: "3,000" mit belegtem Komma ist 3 an Position 3
  const z2 = zeilen(erf([pos('500', '0,48', ''), pos('7', '0,48', ''), pos('3,000', '0,48', '')]));
  assert.deepEqual(status(z2), ['OK', 'OK', 'PRÜFEN']);
  const zl = require('../kern/zaehlung.js');
  assert.deepEqual(zl.zlZeile({ zeilen: z, lesefehler: null, sicher: [true, true, true], seiten: 1, mitListe: false, usage: [] })
    .pruefgruende, { menge_gleich_position: 1 });
});
