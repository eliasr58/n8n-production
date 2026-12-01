// Belegabgleich, Kernlogik: Bestell-Export (CSV wie aus einer Warenwirtschaft) in Bestellungen umsetzen.
//
// Braucht btAusDe aus betrag.js und atDatum aus arbeitstage.js (im Code-Node davor, unter Node per require). Die CSV
// liest alCsvZeilen aus kern/artikelliste.js der Bestellerfassung (wiederverwendet); hier kommen die Zeilen an.
// Spalten (Name ohne Gross-/Kleinschreibung, Satz- und Leerzeichen): Bestell-Nr., Pos., Lieferant, Artikel-Nr.,
// Bezeichnung, Menge, Einheit, Preis/Einheit, Wunschtermin, Zahlungsziel, Incoterm. Werte im deutschen Format. Eine
// fehlende Spalte, eine unlesbare Zahl oder ein unlesbares Datum bricht ab - eine falsch gelesene Bestellung ergaebe
// falsche Abweichungen. Zahlungsziel und Incoterm stehen je Zeile; es gilt die erste Zeile einer Bestellung.

if (typeof btAusDe === 'undefined' && typeof require === 'function') {
  var { btAusDe } = require('./betrag.js');
  var { atDatum } = require('./arbeitstage.js');
}

var BS_SPALTEN = {
  nr: 'Bestell-Nr.', pos: 'Pos.', lieferant: 'Lieferant', artikelnummer: 'Artikel-Nr.', bezeichnung: 'Bezeichnung',
  menge: 'Menge', einheit: 'Einheit', preis: 'Preis/Einheit', termin: 'Wunschtermin', zahlungsziel: 'Zahlungsziel',
  incoterm: 'Incoterm',
};

function bsName(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
}

// Bestell-Nr. -> Schluessel: ohne Leerraum, Grossbuchstaben
function bsSchluessel(nr) {
  return String(nr ?? '').toUpperCase().replace(/\s+/g, '');
}

// Zeilen (Objekte je CSV-Zeile) -> { <Schluessel>: { nr, lieferant, zahlungsziel, incoterm, positionen: [...] } }
// Position: { pos, artikelnummer, bezeichnung, menge, menge_text, einheit, preis, preis_text, termin, termin_text }
function bsBestellungen(zeilen) {
  if (!Array.isArray(zeilen) || zeilen.length === 0) throw new Error('Bestellungen ohne Zeilen');
  const namen = Object.keys(zeilen[0]);
  const spalte = {};
  for (const [k, soll] of Object.entries(BS_SPALTEN)) {
    const n = namen.find((x) => bsName(x) === bsName(soll));
    if (n === undefined) throw new Error('Bestellungen ohne Spalte ' + soll);
    spalte[k] = n;
  }
  const aus = {};
  zeilen.forEach((z, i) => {
    const w = (k) => String(z[spalte[k]] ?? '').trim();
    const zeile = 'Bestellungen Zeile ' + (i + 2);
    const nr = w('nr');
    if (!nr) throw new Error(zeile + ' ohne Bestell-Nr.');
    const menge = btAusDe(w('menge'));
    const preis = btAusDe(w('preis'));
    const termin = atDatum(w('termin'));
    if (!menge) throw new Error(zeile + ' Menge unlesbar - ' + w('menge'));
    if (!preis) throw new Error(zeile + ' Preis unlesbar - ' + w('preis'));
    if (!termin) throw new Error(zeile + ' Wunschtermin unlesbar - ' + w('termin'));
    const k = bsSchluessel(nr);
    if (!aus[k]) aus[k] = { nr, lieferant: w('lieferant'), zahlungsziel: w('zahlungsziel'), incoterm: w('incoterm'), positionen: [] };
    aus[k].positionen.push({
      pos: w('pos'), artikelnummer: w('artikelnummer'), bezeichnung: w('bezeichnung'), menge, menge_text: w('menge'),
      einheit: w('einheit'), preis, preis_text: w('preis'), termin, termin_text: w('termin'),
    });
  });
  return aus;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { BS_SPALTEN, bsSchluessel, bsBestellungen };
}
