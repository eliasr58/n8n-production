// Bestellerfassung, Kopffelder (seit 09.12.2026): ein zweiter, eigener Modellaufruf nur fuer Angaben des Bestellers -
// Bestellnummer, Kundennummer, abweichende Lieferadresse, dazu als Zuordnungshilfe Anschrift, USt-IdNr. und E-Mail. Der erste
// Aufruf (anfrage.js, Positionen) bleibt Byte fuer Byte gleich; dieser nutzt dieselbe Nutzernachricht (Text oder Bilder und
// Empfaenger) mit eigenem Systemtext und Schema.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Jedes Feld darf null sein ("steht nicht im Beleg") - leer ist
// kein Fehler, erfinden schon. Sicherungen, gemessen an 58 Lesetest-Eingaben und 7 Demo-Belegen (Beleg
// 2026-12-09_kopffelder-nachweis.md), je Feld:
//   gleich    zwei Lesungen muessen nach Normalisierung uebereinstimmen, sonst leer mit Hinweis (fing 5 von 6 falschen
//             Kundennummern - meist die Lieferantennummer des Empfaengers)
//   Anschrift und Lieferadresse nur mit fuenfstelliger Postleitzahl, die Anschrift dazu mit einem Teil aus Strasse und
//             Hausnummer, sonst leer mit Hinweis samt gelesenem Text (fing einen Ort allein, Postleitzahl mit Ort, "Wareneingang Tor 3")
//   Kundennummer  gelesen immer mit Hinweis "laut Beleg, nicht bestätigt" - bestaetigt nur die Kundenliste (kunden.js)
//   woertlich (bei Text-PDF im Text) gemessen ohne Wirkung - jeder falsche Wert stand woertlich im Text; nicht eingeschaltet
// Ergebnis je Feld: { wert, herkunft: 'gelesen' | 'leer', hinweis } - ein leeres Feld ist ein Hinweis, kein PRUEFEN.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var KF_FELDER = ['bestellnummer', 'kundennummer', 'lieferadresse', 'anschrift', 'ust_idnr', 'email'];
var KF_NAMEN = { bestellnummer: 'Bestellnummer', kundennummer: 'Kundennummer', lieferadresse: 'Lieferadresse',
  anschrift: 'Anschrift Besteller', ust_idnr: 'USt-IdNr. Besteller', email: 'E-Mail Besteller' };
var KF_MAX_TOKENS = 8000;

var KF_SYSTEM = [
  'Du liest aus einer Kundenbestellung nur einige Kopfangaben des Bestellers. Positionen und Preise interessieren hier nicht.',
  'Regeln:',
  '- Übernimm nur, was wörtlich im Beleg steht. Nichts ergänzen, nichts schätzen, nichts zusammensetzen, nichts aus Erfahrung einsetzen.',
  '- Steht eine Angabe nicht im Beleg oder ist sie nicht eindeutig lesbar, ist das Feld null. Leer lassen ist richtig, erfinden ist falsch.',
  '- Der Besteller ist die Firma, von der die Bestellung kommt. Angaben des Empfängers, der in der Nachricht genannt ist (seine Anschrift, Nummern, E-Mail), gehören in kein Feld.',
  '- bestellnummer: die Nummer, unter der der Besteller bestellt (Bestell-Nr., Bestellung Nr., Ihre Bestellung, PO, Order No.).',
  '- kundennummer: die Kundennummer des Bestellers beim Empfänger (Kunden-Nr., Kd.-Nr., Kundennummer, Debitor), nicht die Lieferantennummer des Empfängers beim Besteller.',
  '- lieferadresse: nur wenn der Beleg ausdrücklich eine abweichende Lieferanschrift nennt (Lieferadresse, Lieferanschrift, Warenempfänger, Anlieferung an), sonst null. Zeilen mit Komma getrennt.',
  '- anschrift: Straße mit Hausnummer, Postleitzahl und Ort des Bestellers aus Briefkopf oder Absender, mit Komma getrennt.',
  '- ust_idnr: die USt-IdNr. des Bestellers, so wie gedruckt.',
  '- email: eine E-Mail-Adresse des Bestellers, so wie gedruckt.',
  '- In Textfeldern keine Anführungszeichen, auch keine typografischen.',
].join('\n');

var KF_SCHEMA = {
  type: 'object',
  properties: Object.fromEntries(KF_FELDER.map((f) => [f, { type: ['string', 'null'] }])),
  required: KF_FELDER,
  additionalProperties: false,
};

function kfSystem() {
  return KF_SYSTEM + '\n\nAntworte nur mit einem JSON-Objekt nach diesem JSON-Schema, ohne Text davor oder danach:\n' +
    JSON.stringify(KF_SCHEMA);
}

// Anfrage des ersten Aufrufs (anfrage.js) -> Anfrage fuer die Kopffelder: dasselbe Modell, dieselbe Nutzernachricht
function kfAnfrage(haupt) {
  const nutzer = (haupt && Array.isArray(haupt.messages) ? haupt.messages : []).find((m) => m.role === 'user');
  if (!nutzer) throw new Error('Anfrage ohne Nutzernachricht');
  return {
    model: haupt.model, temperature: 0, max_tokens: KF_MAX_TOKENS, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: kfSystem() }, { role: 'user', content: nutzer.content }],
  };
}

function kfWert(v) {
  if (v === null || v === undefined) return '';
  return String(v).split(/\s*[\r\n]+\s*/).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ');
}

// Vergleichsform: ohne Leerraum und Satzzeichen ausser @, klein
function kfVergleich(s) {
  return kfWert(s).toLowerCase().replace(/[^\p{L}\p{N}@]+/gu, '');
}

// Antwort (Chat Completions) -> { ok, werte } (Werte je Feld als Text, '' = nicht im Beleg); ungueltig -> ok false
function kfLesung(antwort, pruefen) {
  const p = pruefen(antwort, KF_SCHEMA);
  if (!p || p.ok !== true) return { ok: false, werte: null, fehler: p && p.fehler };
  return { ok: true, werte: Object.fromEntries(KF_FELDER.map((f) => [f, kfWert(p.erfassung[f])])) };
}

// Lesungen (1 oder 2, je { ok, werte }) und Text der PDF ('' bei Scans) -> je Feld { wert, herkunft, hinweis }
function kfSichern(lesungen, pdfText, optionen) {
  const o = Object.assign({ gleich: true, woertlich: false, plausibel: true }, optionen || {});
  const gueltig = (Array.isArray(lesungen) ? lesungen : []).filter((l) => l && l.ok === true);
  const text = kfVergleich(pdfText);
  const aus = {};
  for (const f of KF_FELDER) {
    if (!gueltig.length) { aus[f] = { wert: '', herkunft: 'leer', hinweis: 'nicht gelesen (KI-Antwort ungültig)' }; continue; }
    const werte = gueltig.map((l) => l.werte[f]);
    const w = werte[0];
    if (!werte.some(Boolean)) { aus[f] = { wert: '', herkunft: 'leer', hinweis: 'steht nicht im Beleg' }; continue; }
    if (o.gleich && werte.length > 1 && new Set(werte.map(kfVergleich)).size > 1) {
      aus[f] = { wert: '', herkunft: 'leer', hinweis: 'nicht sicher gelesen (zwei Lesungen verschieden)' }; continue;
    }
    if (o.woertlich && text) {
      const teile = (f === 'lieferadresse' || f === 'anschrift' ? w.split(',') : [w]).map(kfVergleich).filter(Boolean);
      if (!teile.every((t) => text.includes(t))) {
        aus[f] = { wert: '', herkunft: 'leer', hinweis: 'nicht sicher gelesen (nicht wörtlich im Beleg)' }; continue;
      }
    }
    const ohneStrasse = f === 'anschrift' && !w.split(',').some((t) => !/(^|\D)\d{5}(\D|$)/.test(t) && /\p{L}/u.test(t) && /\d/.test(t));
    if (o.plausibel && (f === 'anschrift' || f === 'lieferadresse') && (!/(^|\D)\d{5}(\D|$)/.test(w) || ohneStrasse)) {
      aus[f] = { wert: '', herkunft: 'leer', hinweis: 'unvollständig gelesen (Postleitzahl oder Straße fehlt): ' + w.slice(0, 120) }; continue;
    }
    if (o.plausibel && f === 'email' && !/^[^@\s,]+@[^@\s,]+\.[a-z]{2,}$/i.test(w)) {
      aus[f] = { wert: '', herkunft: 'leer', hinweis: 'keine gültige E-Mail-Adresse gelesen' }; continue;
    }
    aus[f] = { wert: w, herkunft: 'gelesen', hinweis: f === 'kundennummer' ? 'laut Beleg, nicht bestätigt' : '' };
  }
  return aus;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { KF_FELDER, KF_NAMEN, KF_MAX_TOKENS, KF_SYSTEM, KF_SCHEMA, kfSystem, kfAnfrage, kfWert, kfVergleich, kfLesung,
    kfSichern };
}
