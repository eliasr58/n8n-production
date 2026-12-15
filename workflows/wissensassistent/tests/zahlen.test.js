'use strict';
// zahlen.js: jede Zahl mit Einheit der Antwort muss in einem zitierten Stueck stehen; Schreibweisen sind fest geregelt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const za = require('../kern/zahlen.js');
const { koLies } = require('../kern/korpus.js');
const { ziLies } = require('../kern/zitate.js');

const stueck = (text, dokument = 'XX-01', abschnitte = ['1'], titel = '') => ({ dokument, abschnitte, titel, text });
const belegt = (antwort, text) => za.zaPruefe(antwort, [stueck(text)]).ok;
const werte = (text) => za.zaLies(text).map((z) => [z.wert, z.einheit]);

// Jede Schreibweise einer Gruppe liest sich gleich und belegt jede andere der Gruppe
function gleichwertig(gruppe, wert, einheit) {
  for (const a of gruppe) {
    assert.deepEqual(za.zaLies(a), [{ roh: a, wert, einheit }], a);
    for (const b of gruppe) assert.equal(belegt(a, 'Im Stueck: ' + b + '.'), true, a + ' belegt durch ' + b);
  }
}

test('ZA_GRUND ist fest', () => {
  assert.equal(za.ZA_GRUND, 'zahl_ohne_beleg');
});

test('Tausender: 1.200, 1200 und 1 200 (U+202F, U+00A0) sind gleich; auch mehrfach', () => {
  gleichwertig(['1.200 €', '1200 €', '1 200 €', '1 200 €'], 1200, '€');
  assert.deepEqual(werte('1.200.000 €'), [[1200000, '€']]);
  assert.deepEqual(werte('1.200,50 €'), [[1200.5, '€']]);
  assert.deepEqual(werte('1 200 €'), [[200, '€']], 'normales Leerzeichen trennt keine Tausender');
});

test('Dezimal: 1,5 = 1.5 = 1,50; Punkt vor 4+ Ziffern und nach fuehrender 0 ist Dezimalpunkt', () => {
  gleichwertig(['1,5 bar', '1.5 bar', '1,50 bar'], 1.5, 'bar');
  assert.deepEqual(werte('1.2000 m und 0.500 mm'), [[1.2, 'm'], [0.5, 'mm']]);
});

test('Prozent: 0,22 %, 0,22%, 0,22 Prozent, 0,22 v. H.', () => {
  gleichwertig(['0,22 %', '0,22%', '0,22 Prozent', '0,22 v. H.'], 0.22, '%');
});

test('Euro: 2.400 €, 2400 Euro, 2.400 EUR, EUR 2.400, € 2.400', () => {
  gleichwertig(['2.400 €', '2400 Euro', '2.400 EUR', 'EUR 2.400', '€ 2.400', '€2400'], 2400, '€');
  assert.deepEqual(werte('0,30 € je km'), [[0.3, '€']]);
  assert.deepEqual(werte('1,5 Mio. € und € 2 Mio.'), [[1.5, 'Mio. €'], [2, 'Mio. €']]);
});

test('Temperatur: 59 °C, 59°C, 59 ° C, 59 Grad, 59 Grad Celsius; Winkel 60° ist kein °C', () => {
  gleichwertig(['59 °C', '59°C', '59 ° C', '59 Grad', '59 Grad Celsius'], 59, '°C');
  assert.equal(belegt('60 °C', 'bis 60° schwenken'), false);
});

test('Volumen und Zeit: 45 l = 45 Liter = 45 L; 25 Minuten = 25 min = 25 Min.', () => {
  gleichwertig(['45 l', '45 Liter', '45 L'], 45, 'l');
  gleichwertig(['25 Minuten', '25 min', '25 Min.'], 25, 'min');
  gleichwertig(['3 h', '3 Stunden', '3 Std.'], 3, 'h');
});

test('Uhrzeit: 14:00 Uhr = 14 Uhr = 14.00 Uhr = 14:00; Wert "HH:MM"', () => {
  gleichwertig(['14:00 Uhr', '14 Uhr', '14.00 Uhr', '14:00'], '14:00', 'Uhr');
  assert.deepEqual(werte('um 7:30 Uhr, um 8 Uhr'), [['07:30', 'Uhr'], ['08:00', 'Uhr']]);
  assert.equal(belegt('15 Uhr', '14:00 Uhr'), false);
});

test('Drehzahl: 12.000 1/min = 12.000 U/min', () => {
  gleichwertig(['12.000 1/min', '12.000 U/min', '12000 U/min'], 12000, 'U/min');
});

test('Teilzahlen belegen nicht: 5 % nicht durch 15 % oder 0,5 %, 1.200 € nicht durch 11.200 €', () => {
  assert.equal(belegt('5 %', 'Rabatt 15 %'), false);
  assert.equal(belegt('5 %', 'Rabatt 0,5 %'), false);
  assert.equal(belegt('15 %', 'Rabatt 5 %'), false);
  assert.equal(belegt('0,5 %', 'Rabatt 5 %'), false);
  assert.equal(belegt('1.200 €', 'Preis 11.200 €'), false);
  assert.equal(belegt('11.200 €', 'Preis 1.200 €'), false);
  assert.equal(belegt('1.200 €', 'Preis 1.200,50 €'), false);
  assert.equal(belegt('5 %', 'Rabatt 5 %'), true);
});

test('gleicher Wert, andere Einheit belegt nicht; keine Umrechnung', () => {
  assert.equal(belegt('5 Tage', '5 Arbeitstage'), false);
  assert.equal(belegt('5 Arbeitstage', '5 Werktage'), false);
  assert.equal(belegt('500 h', 'alle 500 Betriebsstunden'), false);
  assert.equal(belegt('90 Minuten', '1,5 h'), false);
  assert.equal(belegt('17 bar', '17 %'), false);
});

test('Einheit nur als ganzes Wort', () => {
  assert.deepEqual(werte('45 lange Rohre'), []);
  assert.deepEqual(werte('5 mal'), []);
  assert.deepEqual(werte('3 Abschnitte'), []);
  assert.deepEqual(werte('Absicherung 3 A.'), [[3, 'A']]);
  assert.deepEqual(werte('45 l, 5 m, 45l'), [[45, 'l'], [5, 'm'], [45, 'l']]);
  assert.deepEqual(werte('3 Tage, 3 Arbeitstage, 3 Werktagen'), [[3, 'Tag'], [3, 'Arbeitstag'], [3, 'Werktag']]);
});

test('Bereiche: beide Zahlen tragen die Einheit', () => {
  for (const b of ['10–15 bar', '10 - 15 bar', '10-15 bar', '10 bis 15 bar', 'zwischen 10 und 15 bar', 'Zwischen 10 und 15 bar']) {
    assert.deepEqual(za.zaLies(b), [{ roh: '10', wert: 10, einheit: 'bar' }, { roh: '15 bar', wert: 15, einheit: 'bar' }], b);
  }
  // seit B2 (Entscheidung Elias 19:05 Nr. 2): "10 und 15 bar" ist eine Aufzaehlung, beide Zahlen tragen bar (vorher nur 15)
  assert.deepEqual(werte('10 und 15 bar'), [[10, 'bar'], [15, 'bar']], 'Aufzaehlung mit und');
  assert.deepEqual(werte('Soll 6 bis 8 %'), [[6, '%'], [8, '%']]);
  assert.deepEqual(werte('von 6:00 bis 20:00 Uhr, nachts zwischen 22 und 6 Uhr'),
    [['06:00', 'Uhr'], ['20:00', 'Uhr'], ['22:00', 'Uhr'], ['06:00', 'Uhr']]);
  assert.equal(belegt('9 bar', 'Druck 6 bis 8 bar'), false);
});

test('Masse: 3,6 × 2,0 × 2,1 m und 3x400 V tragen die Einheit an jeder Zahl', () => {
  assert.deepEqual(werte('Stellfläche 3,6 × 2,0 × 2,1 m'), [[3.6, 'm'], [2, 'm'], [2.1, 'm']]);
  assert.deepEqual(werte('Ø 200 × 20 mm'), [[200, 'mm'], [20, 'mm']]);
  assert.deepEqual(werte('3x400 V'), [[3, 'V'], [400, 'V']]);
});

test('negative Zahlen mit - und −', () => {
  assert.deepEqual(werte('bei -5 °C und −5 °C'), [[-5, '°C'], [-5, '°C']]);
  assert.equal(belegt('-5 °C', 'ab 5 °C'), false);
});

test('Zitate, Kennungen, Datum, Zahlwoerter und Zahlen ohne Einheit werden nicht gelesen', () => {
  for (const t of ['[SV-02 §4]', 'nach § 4 Monate', 'nach §4 Tage', 'Fehler E-704 h', 'Warnung W-601 A', '## 4 W-310',
    'Teil ET-DZ-4410 Stück', 'die LR-DZ 630 mm', 'die LR-DZ630 mm', 'PE-21 Tage', 'Fett EP2 kg', 'am 15.03.2026 h',
    'am 1.2. Tage', 'Stand 2026-02-09 Tage', 'drei Tage', 'HLP 46, CLP 220', 'im 3. Monat']) {
    assert.deepEqual(za.zaLies(t), [], t);
  }
  assert.deepEqual(werte('Die LR-DZ 630 hat ein Futter mit 630 mm [SV-19 §2].'), [[630, 'mm']]);
  assert.deepEqual(za.zaLies(null), []);
});

test('jede Schreibweise gehoert zu genau einer Einheit', () => {
  const gesehen = new Map();
  for (const [e, liste] of Object.entries(za.ZA_EINHEITEN)) {
    for (const s of liste) {
      assert.ok(!gesehen.has(s), s + ' doppelt: ' + gesehen.get(s) + ' und ' + e);
      gesehen.set(s, e);
    }
  }
});

test('zaBelegstuecke: nur gelieferte Stuecke, die zitiert sind, in Lieferreihenfolge', () => {
  const g = [stueck('A', 'SV-02', ['4']), stueck('B', 'SV-07', ['1', '2']), stueck('C', 'SV-09', ['3'])];
  const zitate = [{ dokument: 'SV-07', abschnitt: '2' }, { dokument: 'SV-02', abschnitt: '4' }];
  assert.deepEqual(za.zaBelegstuecke(zitate, g).map((s) => s.text), ['A', 'B']);
  assert.deepEqual(za.zaBelegstuecke([{ dokument: 'SV-07', abschnitt: '3' }, { dokument: 'VT-03', abschnitt: '1' }], g), []);
  assert.deepEqual(za.zaBelegstuecke([], g), []);
  assert.deepEqual(za.zaBelegstuecke(null, g), []);
  assert.deepEqual(za.zaBelegstuecke(zitate, [null, { dokument: 'SV-02' }, { dokument: 'SV-02', abschnitte: '4' }]), []);
});

test('zaPruefe: ohne Zahl mit Einheit ok; Zahl ohne Stuecke nicht ok; Titel belegt mit', () => {
  assert.deepEqual(za.zaPruefe('HLP 46 [SV-02 §4].', []), { ok: true, zahlen: [], ohneBeleg: [] });
  assert.equal(za.zaPruefe('Bitte an den Service wenden.', undefined).ok, true);
  const r = za.zaPruefe('Füllmenge 25 Liter [SV-02 §4].', []);
  assert.deepEqual([r.ok, r.ohneBeleg], [false, [{ roh: '25 Liter', wert: 25, einheit: 'l' }]]);
  assert.equal(za.zaPruefe('25 Liter', null).ok, false);
  assert.equal(za.zaPruefe('25 Liter', [stueck('', 'SV-02', ['4'], 'Füllmenge 25 l')]).ok, true);
  assert.equal(za.zaPruefe('25 Liter', [null, { dokument: 'SV-02' }]).ok, false);
});

test('Gegenprobe am Korpus SV-20 §6: richtige Antwort frei, verfaelschte (18 statt 17 bar) gesperrt', () => {
  const korpus = path.join(__dirname, '..', 'beispiele', 'korpus');
  const datei = fs.readdirSync(korpus).find((n) => /^SV-20_.*\.md$/.test(n));
  const dok = koLies(fs.readFileSync(path.join(korpus, datei), 'utf8'));
  const a = (nr) => dok.abschnitte.find((x) => x.nr === nr);
  const s6 = { dokument: 'SV-20', abschnitte: ['6'], titel: a('6').titel, text: a('6').text };
  assert.ok(s6.text.includes('unter 17 bar') && s6.text.includes('32 bar'), 'Werte stehen in SV-20 §6');
  assert.ok(!s6.text.includes('18 bar'));
  const geliefert = [{ dokument: 'SV-20', abschnitte: ['5'], titel: a('5').titel, text: a('5').text }, s6];

  const richtig = 'Die Spannkraftüberwachung schaltet unter 17 bar ab, der Speicher braucht 32 bar Vorfülldruck [SV-20 §6].';
  const r = za.zaPruefe(richtig, za.zaBelegstuecke(ziLies(richtig), geliefert));
  assert.deepEqual([r.ok, r.zahlen.map((z) => z.roh), r.ohneBeleg], [true, ['17 bar', '32 bar'], []]);

  const falsch = richtig.replace('17 bar', '18 bar');
  const f = za.zaPruefe(falsch, za.zaBelegstuecke(ziLies(falsch), geliefert));
  assert.equal(f.ok, false);
  assert.deepEqual(f.ohneBeleg, [{ roh: '18 bar', wert: 18, einheit: 'bar' }]);

  // 80 l steht in SV-20 §5 (geliefert, aber nicht zitiert) -> zaehlt nicht als Beleg
  assert.ok(a('5').text.includes('80 l'));
  const fremd = 'Der Speicher braucht 32 bar, das Hydrauliköl 80 l [SV-20 §6].';
  assert.deepEqual(za.zaPruefe(fremd, za.zaBelegstuecke(ziLies(fremd), geliefert)).ohneBeleg,
    [{ roh: '80 l', wert: 80, einheit: 'l' }]);
});

// Seit 15.12.2026 (Sitzung B2, Entscheidung Elias 19:05 Nr. 2): Einheit nur hinter dem letzten Glied einer Aufzaehlung oder Spanne.
test('Ketten: Aufzaehlung und Spanne mit Vorzeichenwoertern tragen die Einheit des letzten Glieds (Fall K10)', () => {
  const stueck = { dokument: 'PE-11', abschnitte: ['3'], titel: 'Ampel',
    text: '| Gelb | plus 61 bis plus 100 oder minus 16 bis minus 40 Stunden | Abbauplan innerhalb von 4 Wochen |' };
  assert.deepEqual(werte(stueck.text), [[61, 'h'], [100, 'h'], [16, 'h'], [40, 'h'], [4, 'Woche']]);
  assert.deepEqual(werte('1, 10 oder 100 µm'), [[1, 'µm'], [10, 'µm'], [100, 'µm']]);
  assert.deepEqual(werte('16, 20 sowie 25 mm'), [[16, 'mm'], [20, 'mm'], [25, 'mm']]);
  assert.deepEqual(werte('3 bzw. 4 Wochen'), [[3, 'Woche'], [4, 'Woche']]);
  // Gegenprobe der Kette: ein Wort, das kein Bindeglied ist, unterbricht sie; ein Leerzeichen allein auch
  assert.deepEqual(werte('3 Maschinen und 40 Stunden'), [[40, 'h']]);
  assert.deepEqual(werte('1 200 €'), [[200, '€']]);
  assert.deepEqual(werte('HLP 46, 25 Liter'), [[25, 'l']], 'Komma vor einer Zahl mit eigener Einheit ist keine Kette');
  assert.deepEqual(werte('Stufe 2, 40 bar'), [[40, 'bar']]);
  // K10: die woertliche Antwort ist belegt, eine verfaelschte nicht
  const gut = za.zaPruefe('Sie sind in Gelb: plus 61 bis plus 100 Stunden; der Abbauplan muss innerhalb von 4 Wochen vorliegen [PE-11 §3].', [stueck]);
  const falsch = za.zaPruefe('Sie sind in Gelb: plus 61 bis plus 110 Stunden [PE-11 §3].', [stueck]);
  assert.deepEqual([gut.ok, falsch.ok, falsch.ohneBeleg.map((x) => x.roh)], [true, false, ['110 Stunden']]);
});
