// Belegabgleich, Kernlogik: die Erfassung der AB in exakte Werte umsetzen und nachrechnen.
//
// Braucht betrag.js und arbeitstage.js (im Code-Node davor, unter Node per require).
// Nachrechnen statt glauben: Je Position Menge x Einzelpreis / Preiseinheit, abzueglich Rabatt, auf den Cent gleich der
// Positionssumme, wenn die AB eine nennt; die Summe der Positionen gleich der Nettosumme der AB. Als Summe gilt die
// exakte Summe auf den Cent gerundet oder die Summe der auf den Cent gerundeten Positionen - beide Arten, eine
// Rechnung zu runden, kommen vor. Fehlt eine Zahl, die dafuer noetig ist, geht die Rechnung nicht auf.
// abNachrechnen gibt die Fehler zurueck (leer = geht auf); der Workflow bricht dann ab, statt ein Ergebnis zu liefern.

if (typeof btAusZahl === 'undefined' && typeof require === 'function') {
  var { btNeu, btAusZahl, btAusGanz, btPlus, btMinus, btMal, btTeile, btVergleich, btCent, btText } = require('./betrag.js');
  var { atDatum } = require('./arbeitstage.js');
}

function abT(s) {
  return String(s ?? '').trim();
}

// Erfassung (JSON nach ANF_SCHEMA) -> AB mit Bruechen. preis = Preis je einer Einheit, null wenn nicht bestimmbar.
function abLesen(e) {
  const x = e || {};
  return {
    lieferant: abT(x.lieferant), ab_nr: abT(x.ab_nr), bestell_nr: abT(x.bestell_nr), datum: abT(x.datum),
    zahlungsziel: abT(x.zahlungsziel), incoterm: abT(x.incoterm), nettosumme: btAusZahl(x.nettosumme),
    positionen: (Array.isArray(x.positionen) ? x.positionen : []).map((p, i) => {
      const preisBeleg = btAusZahl(p.einzelpreis);
      const je = p.preis_je === null || p.preis_je === undefined ? btAusGanz(1) : btAusZahl(p.preis_je);
      const jeGanz = je && je.n === 1n && je.z >= 1n;
      return {
        zeile: i + 1, artikelnummer: abT(p.artikelnummer), bezeichnung: abT(p.bezeichnung), einheit: abT(p.einheit),
        menge: btAusZahl(p.menge), preis_beleg: preisBeleg, preis_je: jeGanz ? je : null,
        preis: preisBeleg && jeGanz ? btTeile(preisBeleg, je) : null,
        rabatt: btAusZahl(p.rabatt), positionssumme: btAusZahl(p.positionssumme),
        termin_text: abT(p.liefertermin), termin: atDatum(p.liefertermin), sicher: p.sicher === true, grund: abT(p.grund),
      };
    }),
  };
}

// exakter Betrag einer Position oder null
function abBetrag(p) {
  if (!p.menge || !p.preis) return null;
  const r = p.rabatt || btAusGanz(0);
  if (btVergleich(r, btAusGanz(0)) < 0 || btVergleich(r, btAusGanz(100)) > 0) return null;
  return btMal(btMal(p.menge, p.preis), btTeile(btMinus(btAusGanz(100), r), btAusGanz(100)));
}

function abEuro(c) {
  return btText(btNeu(c, 100n), 2);
}

// -> Liste der Fehler als Text (leer: die Rechnung geht auf)
function abNachrechnen(ab) {
  const fehler = [];
  if (ab.positionen.length === 0) return ['AB ohne Positionen'];
  let exakt = btAusGanz(0);
  let gerundet = 0n;
  let vollstaendig = true;
  for (const p of ab.positionen) {
    const wer = 'Zeile ' + p.zeile + (p.artikelnummer ? ' (' + p.artikelnummer + ')' : '');
    if (!p.menge) fehler.push(wer + ' Menge fehlt');
    if (!p.preis_beleg) fehler.push(wer + ' Einzelpreis fehlt');
    else if (!p.preis_je) fehler.push(wer + ' Preiseinheit ungueltig');
    if (p.rabatt && (btVergleich(p.rabatt, btAusGanz(0)) < 0 || btVergleich(p.rabatt, btAusGanz(100)) > 0)) fehler.push(wer + ' Rabatt ungueltig');
    const b = abBetrag(p);
    if (!b) { vollstaendig = false; continue; }
    exakt = btPlus(exakt, b);
    gerundet += btCent(b);
    if (p.positionssumme && btCent(p.positionssumme) !== btCent(b)) {
      fehler.push(wer + ' Menge x Einzelpreis ergibt ' + abEuro(btCent(b)) + ', die AB nennt ' + abEuro(btCent(p.positionssumme)));
    }
  }
  if (!ab.nettosumme) {
    fehler.push('Nettosumme fehlt, Summe nicht nachrechenbar');
  } else if (vollstaendig) {
    const n = btCent(ab.nettosumme);
    if (n !== btCent(exakt) && n !== gerundet) {
      fehler.push('Summe der Positionen ' + abEuro(btCent(exakt)) + ', Nettosumme der AB ' + abEuro(n));
    }
  }
  return fehler;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { abLesen, abBetrag, abNachrechnen };
}
