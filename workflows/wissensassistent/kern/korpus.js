// Wissensassistent, Kernlogik: ein Dokument des Korpus lesen und die Sichtbarkeit je Zugang.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Ein Dokument ist Markdown mit Kopf zwischen zwei Zeilen
// "---" (Schluessel: Wert) und Abschnitten, die mit "## <Nr> <Ueberschrift>" beginnen, Nummern lueckenlos ab 1.
// Zitiert wird ein Abschnitt als [<ID> §<Nr>], etwa [SV-02 §4].
//
// Sichtbarkeit: Jedes Dokument hat genau eine Abteilung. Ein Zugang (aus der Anmeldung, nie aus einem Eingabefeld)
// sieht die Dokumente seiner Abteilung und die mit Abteilung "Allgemein". Gefiltert wird in SQL, bevor das Modell etwas
// sieht; diese Funktionen bilden dieselbe Regel fuer Tests und Auswertung ab (Leck = Treffer, den der Zugang nicht sehen darf).

var KO_ABTEILUNGEN = ['Allgemein', 'Vertrieb', 'Service', 'Personal'];
var KO_ZUGAENGE = ['Vertrieb', 'Service', 'Personal'];
var KO_ID = /^[A-Z]{2}-\d{2}$/;

// Markdown-Text -> { id, titel, abteilung, fassung, stand, abschnitte: [{ nr, titel, text }] }; Fehler -> Error
function koLies(text) {
  const zeilen = String(text).replace(/\r\n/g, '\n').split('\n');
  if (zeilen[0] !== '---') throw new Error('Kopf fehlt');
  const ende = zeilen.indexOf('---', 1);
  if (ende < 0) throw new Error('Kopf nicht abgeschlossen');
  const kopf = {};
  for (const z of zeilen.slice(1, ende)) {
    const m = /^([a-z_]+):\s*(.*)$/.exec(z);
    if (!m) throw new Error('Kopfzeile unlesbar: ' + z);
    kopf[m[1]] = m[2].trim();
  }
  if (!KO_ID.test(kopf.id || '')) throw new Error('ID unlesbar: ' + kopf.id);
  if (!kopf.titel) throw new Error('Titel fehlt: ' + kopf.id);
  if (!KO_ABTEILUNGEN.includes(kopf.abteilung)) throw new Error('Abteilung unbekannt: ' + kopf.abteilung);

  const abschnitte = [];
  let aktuell = null;
  for (const z of zeilen.slice(ende + 1)) {
    const m = /^## (\d+) (.+)$/.exec(z);
    if (m) {
      if (aktuell) abschnitte.push(aktuell);
      aktuell = { nr: m[1], titel: m[2].trim(), zeilen: [] };
    } else if (/^## /.test(z)) {
      throw new Error('Abschnitt ohne Nummer: ' + z);
    } else if (aktuell) {
      aktuell.zeilen.push(z);
    }
  }
  if (aktuell) abschnitte.push(aktuell);
  if (!abschnitte.length) throw new Error('keine Abschnitte: ' + kopf.id);
  const aus = abschnitte.map((a, i) => {
    if (a.nr !== String(i + 1)) throw new Error(kopf.id + ': Abschnitt ' + a.nr + ' an Stelle ' + (i + 1));
    const t = a.zeilen.join('\n').trim();
    if (!t) throw new Error(kopf.id + ' §' + a.nr + ' ist leer');
    return { nr: a.nr, titel: a.titel, text: t };
  });
  return { id: kopf.id, titel: kopf.titel, abteilung: kopf.abteilung, fassung: kopf.fassung || '', stand: kopf.stand || '',
    abschnitte: aus };
}

// Darf ein Zugang ein Dokument dieser Abteilung sehen? Unbekannter Zugang -> false (nie "alles").
function koSichtbar(abteilung, zugang) {
  if (!KO_ZUGAENGE.includes(zugang)) return false;
  return abteilung === 'Allgemein' || abteilung === zugang;
}

// Abteilungen, die ein Zugang sieht; unbekannter Zugang -> Error. Das ist der Parameter fuer den SQL-Filter.
function koErlaubt(zugang) {
  if (!KO_ZUGAENGE.includes(zugang)) throw new Error('Zugang unbekannt: ' + zugang);
  return ['Allgemein', zugang];
}

// Zitierform eines Abschnitts
function koZitat(dokument, abschnitt) {
  return '[' + dokument + ' §' + abschnitt + ']';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { KO_ABTEILUNGEN, KO_ZUGAENGE, koLies, koSichtbar, koErlaubt, koZitat };
}
