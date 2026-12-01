'use strict';
// Hilfen fuer die Tests: kleine Bestellungen und AB-Erfassungen, alle Werte erfunden.
const bt = require('../kern/betrag.js');
const at = require('../kern/arbeitstage.js');

// Bestellposition wie aus bsBestellungen
function bpos(o) {
  const x = Object.assign({ pos: '1', artikelnummer: 'BG-1001', bezeichnung: 'Sechskantschraube M8 x 40 verzinkt', menge: '500', einheit: 'Stk', preis: '0,12', termin: '15.12.2026' }, o);
  return { pos: x.pos, artikelnummer: x.artikelnummer, bezeichnung: x.bezeichnung, menge: bt.btAusDe(x.menge), menge_text: x.menge,
    einheit: x.einheit, preis: bt.btAusDe(x.preis), preis_text: x.preis, termin: at.atDatum(x.termin), termin_text: x.termin };
}

// Position der Erfassung (JSON wie von Claude)
function epos(o) {
  return Object.assign({ artikelnummer: 'BG-1001', bezeichnung: 'Sechskantschraube M8 x 40 verzinkt', menge: 500, einheit: 'Stk', einzelpreis: 0.12,
    preis_je: 1, rabatt: null, positionssumme: 60, liefertermin: '15.12.2026', sicher: true, grund: 'eindeutig' }, o);
}

function erfassung(positionen, o) {
  return Object.assign({ lieferant: 'Beispiel Großhandel GmbH', ab_nr: 'AB-90127', bestell_nr: 'B-26-0412', datum: '03.12.2026',
    zahlungsziel: '30 Tage netto', incoterm: 'DAP Beispielstadt', nettosumme: null, positionen }, o);
}

module.exports = { bpos, epos, erfassung };
