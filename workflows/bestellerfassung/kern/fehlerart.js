// Fehler-Alarm Bestellerfassung: Fehlerart aus einer festen Liste statt der Fehlermeldung (seit 09.12.2026, Auftrag Elias).
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Die Mail traegt keinen Text aus dem Lauf mehr: weder message
// noch description des Fehlers. Dort koennen Inhalte des Belegs stehen (etwa der Name eines Bildfilters aus der PDF in der
// Meldung "nicht lesbar") oder Werte einer Datenbankzeile (CHECK-Verletzung: "Failing row contains (...)").
// Gelesen wird nur:
//   - Name und Typ des Knotens (aus dem Workflow, nicht aus dem Lauf; geprueft gegen ein enges Zeichenmuster),
//   - httpCode (nur drei Ziffern),
//   - ob Meldung, Name oder Code auf eine Zeitueberschreitung deuten (nur ja/nein),
//   - Lauf-ID (nur Ziffern), Zeitpunkt (nur Zahl), Workflow-Name (Zeichenmuster).
// Ausgegeben wird nur eine der Fehlerarten aus FA_ARTEN; "KI-Dienst HTTP" mit dem dreistelligen Status.

var FA_ARTEN = ['Zeitüberschreitung', 'KI-Dienst HTTP', 'KI-Dienst nicht erreichbar', 'Beleg nicht lesbar', 'Datenbank',
  'Zählzeile nicht geschrieben', 'Mailversand', 'Wochenbericht-PDF nicht erzeugt', 'unbekannt',
  'Modell-Limit', 'Modell nicht erreichbar', 'Postfach-Anmeldung fehlgeschlagen', 'Postfach nicht erreichbar',
  'Postfach-Ordner fehlt', 'Postfach-Dienst nicht erreichbar', 'Postfach-Fehler', 'Postfach-Anfrage ungültig',
  'Stammdaten des Betriebs fehlen', 'Verarbeitung fehlgeschlagen', 'Abruf pausiert'];

// Seit 11.12.2026 (Postfachabruf, Teil F): Fehler, die der eigene Code mit fester Meldung wirft (IONOS-Aufruf, Postfachabruf).
// Die Meldung wird nur auf genaue Gleichheit mit dieser Liste geprueft (ohne den Zusatz " [line N]" des Code-Nodes) und nie
// selbst ausgegeben, wenn sie nicht in der Liste steht.
var FA_FEST = ['Modell-Limit', 'Modell nicht erreichbar', 'Postfach-Anmeldung fehlgeschlagen', 'Postfach nicht erreichbar',
  'Postfach-Ordner fehlt', 'Postfach-Dienst nicht erreichbar', 'Postfach-Fehler', 'Postfach-Anfrage ungültig',
  'Stammdaten des Betriebs fehlen', 'Verarbeitung fehlgeschlagen', 'Beleg nicht lesbar', 'Abruf pausiert'];

function faFest(meldung) {
  const m = String(meldung ?? '').replace(/\s*\[line [0-9]+\]$/, '').trim();
  if (FA_FEST.includes(m)) return m;
  return /^KI-Dienst HTTP [1-5][0-9]{2}$/.test(m) ? m : null;
}

// Seit 09.12.2026 (Wochenbericht als PDF-Anhang): Gruende aus fester Liste, gesetzt vom Wochenbericht (bericht_pdf.js,
// Treiber meldung_pdf.js); alles andere wird "unbekannt".
var FA_PDF_GRUENDE = {
  'Gruende': 'Prüfgründe teilen die PRÜFEN-Positionen nicht auf', // bis Vorlage Fassung 1 (09.12.2026)
  'Minuten': 'Minuten je Bestellung ungültig',
  'Beginn': 'Beginn liegt nach der Berichtswoche oder ist kein Datum',
  'Positionen': 'Bestellungen ohne Positionen',
  'Vorlage': 'Vorlage hat die Seite nicht erzeugt',
  'Druck': 'Druckdienst lieferte kein PDF mit einer Seite',
  'Versand': 'Versand mit Anhang gescheitert',
};

// Knoten der Bestellerfassung, die am Beleg scheitern (Lesen, Bilder, Fax, Meldung "nicht lesbar", Anfrage ohne Inhalt)
var FA_BELEG_KNOTEN = ['PDF-Text lesen', 'Bilder aus Scan lösen', 'Fax-Bild umwandeln', 'Lesefehler melden',
  'Artikelliste und PDF bereitstellen', 'Anfrage bauen'];
var FA_ZEIT = /ECONNABORTED|ETIMEDOUT|ESOCKETTIMEDOUT|timed? ?out|timeout|aborted/i;
var FA_NAME = /^[\p{L}\p{N} ?!.,()&@'\-]{1,80}$/u;

// Wo die Ursache steht, je Workflow (seit 09.12.2026): Workflows ohne gespeicherte Laeufe (saveDataErrorExecution none)
// bekommen einen eigenen Satz; alle anderen den bisherigen mit der Lauf-ID.
var FA_OHNE_LAUFDATEN = ['D81KlSdG9KAjjXgF']; // Kennzahlen Bestellerfassung (Wochenbericht)
var FA_SATZ_OHNE_LAUFDATEN = 'Läufe des Wochenberichts werden nicht gespeichert; in n8n ist dazu kein Lauf abrufbar, die Ursache zeigen nur die Angaben oben.';

function faWoUrsache(workflowId, laufId) {
  return FA_OHNE_LAUFDATEN.includes(String(workflowId ?? '')) ? FA_SATZ_OHNE_LAUFDATEN
    : 'Die Fehlermeldung selbst steht nur in n8n beim Lauf ' + laufId + '.';
}

function faName(v) {
  const s = String(v ?? '').trim();
  return FA_NAME.test(s) ? s : 'unbekannt';
}

function faLaufId(v) {
  const s = String(v ?? '').trim();
  return /^[0-9]{1,15}$/.test(s) ? s : 'unbekannt';
}

function faZeitpunkt(v) {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && /^[0-9]{10,15}$/.test(v) ? Number(v) : NaN);
  const d = Number.isFinite(n) ? new Date(n) : new Date();
  return (Number.isFinite(d.getTime()) ? d : new Date()).toISOString();
}

// Fehler aus dem Payload des Error Triggers (execution.error) -> Fehlerart (Text aus FA_ARTEN, bei HTTP mit Status).
// schritt: execution.lastNodeExecuted, falls der Fehler keinen Knoten traegt (Code-Node, Lauf 17631).
function faArt(fehler, schritt) {
  const e = fehler && typeof fehler === 'object' ? fehler : {};
  const knoten = e.node && typeof e.node === 'object' ? e.node : {};
  const name = String(knoten.name || schritt || '');
  const typ = String(knoten.type ?? '');
  const code = String(e.httpCode ?? '').trim();
  const fest = faFest(e.message);
  if (fest) return fest;
  const zeit = [e.message, e.name, e.code, e.description].some((x) => typeof x === 'string' && FA_ZEIT.test(x));
  if (zeit) return 'Zeitüberschreitung';
  if (typ === 'n8n-nodes-base.httpRequest' || /^IONOS/.test(name)) {
    return /^[1-5][0-9]{2}$/.test(code) ? 'KI-Dienst HTTP ' + code : 'KI-Dienst nicht erreichbar';
  }
  if (typ === 'n8n-nodes-base.postgres') return 'Datenbank';
  if (typ === 'n8n-nodes-base.emailSend') return 'Mailversand';
  if (FA_BELEG_KNOTEN.includes(name)) return 'Beleg nicht lesbar';
  return 'unbekannt';
}

// Ausgabe von "Zählzeile auf Fehler" (Postgres, continueRegularOutput) -> Zeile fuer die Mail; null = nicht gelaufen
function faZaehlzeile(ausgabe) {
  if (ausgabe === null || ausgabe === undefined) return null;
  const j = typeof ausgabe === 'object' ? ausgabe : {};
  if (j.error !== undefined || j.message !== undefined) {
    return 'Zählzeile: nicht geschrieben (Kennzahlen-Datenbank nicht erreichbar oder Abfrage gescheitert)';
  }
  if (j.keine === true) return 'Zählzeile: keine offene Zählzeile in diesem Abruf';
  if (j.id !== undefined && j.id !== null && String(j.id) !== '') return 'Zählzeile: auf Fehler gesetzt';
  if (j.id === null || j.success === true) return 'Zählzeile: schon abgeschlossen (etwa als nicht lesbar), nicht geändert';
  return 'Zählzeile: nicht geschrieben (keine Antwort der Datenbank)';
}

// Payload des Error Triggers und Ausgabe von "Zählzeile auf Fehler" (oder null) -> { betreff, text }
function faMeldung(payload, zaehlzeile) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const ex = p.execution && typeof p.execution === 'object' ? p.execution : {};
  const e = ex.error && typeof ex.error === 'object' ? ex.error : {};
  const name = faName((p.workflow || {}).name);
  const id = faLaufId(ex.id);
  const schritt = faName((e.node && e.node.name) || ex.lastNodeExecuted);
  const z = faZaehlzeile(zaehlzeile);
  const text = ['Workflow: ' + name, 'Ausführung: ' + id, 'Zeitpunkt: ' + faZeitpunkt(e.timestamp), 'Schritt: ' + schritt,
    'Fehlerart: ' + faArt(e, ex.lastNodeExecuted)];
  if (z) text.push(z);
  text.push(faWoUrsache((p.workflow || {}).id, id));
  return { betreff: 'n8n-Fehler: ' + name + ' (Lauf ' + id + ')', text: text.join('\n') };
}

// Aufruf aus der Bestellerfassung (Zaehlzeile nicht geschrieben, der Lauf geht weiter) -> { betreff, text }.
// Gelesen werden nur lauf_id, workflow und knoten; eine mitgeschickte Meldung der Datenbank wird nicht ausgegeben.
function faMeldungZaehlzeile(aufruf) {
  const j = aufruf && typeof aufruf === 'object' ? aufruf : {};
  const name = faName(j.workflow);
  const id = faLaufId(j.lauf_id);
  return {
    betreff: 'n8n-Fehler: Zählzeile nicht geschrieben, ' + name + ' (Lauf ' + id + ')',
    text: ['Workflow: ' + name, 'Ausführung: ' + id, 'Zeitpunkt: ' + faZeitpunkt(null), 'Schritt: ' + faName(j.knoten),
      'Fehlerart: Zählzeile nicht geschrieben',
      'Die Verarbeitung läuft ohne Zählzeile weiter; der Lauf fehlt im Wochenbericht oder steht dort als ohne Abschluss.'].join('\n'),
  };
}

// Aufruf aus dem Wochenbericht (PDF nicht erzeugt, der Bericht geht als Textmail) -> { betreff, text }. Gelesen werden nur
// lauf_id, workflow, knoten, anzahl und gruende (Schluessel aus FA_PDF_GRUENDE, Werte nur Ziffern); kein Betrieb, keine Zahl
// aus dem Bericht.
function faMeldungWochenbericht(aufruf) {
  const j = aufruf && typeof aufruf === 'object' ? aufruf : {};
  const name = faName(j.workflow);
  const id = faLaufId(j.lauf_id);
  const zahl = (v) => (/^[0-9]{1,4}$/.test(String(v ?? '')) ? String(v) : 'unbekannt');
  const g = j.gruende && typeof j.gruende === 'object' && !Array.isArray(j.gruende) ? j.gruende : {};
  const gruende = Object.keys(g).sort().map((k) => (FA_PDF_GRUENDE[k] || 'unbekannt') + ': ' + zahl(g[k]));
  return {
    betreff: 'n8n-Fehler: Wochenbericht-PDF nicht erzeugt, ' + name + ' (Lauf ' + id + ')',
    text: ['Workflow: ' + name, 'Ausführung: ' + id, 'Zeitpunkt: ' + faZeitpunkt(null), 'Schritt: ' + faName(j.knoten),
      'Fehlerart: Wochenbericht-PDF nicht erzeugt', 'Betroffene Berichte: ' + zahl(j.anzahl),
      'Grund: ' + (gruende.length ? gruende.join('; ') : 'unbekannt'),
      'Statt der Mail mit PDF geht die bisherige Textmail ohne Anhang an den Empfänger.',
      FA_SATZ_OHNE_LAUFDATEN].join('\n'),
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { FA_ARTEN, FA_FEST, faFest, FA_BELEG_KNOTEN, FA_PDF_GRUENDE, FA_OHNE_LAUFDATEN, FA_SATZ_OHNE_LAUFDATEN, faWoUrsache, faName, faLaufId, faZeitpunkt, faArt, faZaehlzeile, faMeldung,
    faMeldungZaehlzeile, faMeldungWochenbericht };
}
