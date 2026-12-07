// Bestellerfassung, Kernlogik: die Antwort des Modells (Chat Completions, OpenAI-Format; IONOS AI Model Hub) pruefen.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Gelesen wird nur choices[0].message.content, das Denken
// (message.reasoning) nicht. Gueltig ist eine Antwort nur mit finish_reason stop, parsebarem JSON und ohne Schemafehler
// gegen ANFRAGE_SCHEMA (anfrage.js); response_format json_object erzwingt das Schema nicht, deshalb prueft der Code.
// Ist die Antwort ungueltig, baut antwNeueAnfrage genau einen neuen Versuch: dieselbe Anfrage plus ein Hinweis auf den
// Fehler. Bleibt auch der ungueltig, gibt antwZeilen die ganze Bestellung mit allen Zeilen PRUEFEN aus, Grund
// ANTW_GRUND_UNGUELTIG - nie eine Zeile OK ohne gueltige Antwort.
// ergebnis.js bleibt unveraendert (auch der Belegabgleich traegt es); antwZeilen bekommt dessen ergZeilen uebergeben.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var ANTW_GRUND_UNGUELTIG = 'KI-Antwort unvollständig, bitte von Hand prüfen';

// JSON-Typ eines Werts: null, array, integer, number, string, boolean, object (sonst typeof)
function antwTyp(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : Number.isFinite(v) ? 'number' : 'nicht-endlich';
  return typeof v;
}

// Wert gegen ein JSON-Schema -> Liste der Fehler (leer = gueltig). Unterstuetzt die Teilmenge, die ANFRAGE_SCHEMA
// benutzt: type (auch als Liste), properties, required, additionalProperties false, items.
function antwSchemaFehler(wert, schema, pfad) {
  const ort = pfad || '$';
  const typ = antwTyp(wert);
  const erlaubt = [].concat(schema.type || []);
  if (erlaubt.length && !erlaubt.some((t) => t === typ || (t === 'number' && typ === 'integer'))) {
    return [ort + ' hat Typ ' + typ + ', erwartet ' + erlaubt.join(' oder ')];
  }
  const fehler = [];
  if (typ === 'object') {
    const props = schema.properties || {};
    (schema.required || []).forEach((k) => {
      if (!Object.prototype.hasOwnProperty.call(wert, k)) fehler.push(ort + '.' + k + ' fehlt');
    });
    Object.keys(wert).forEach((k) => {
      if (Object.prototype.hasOwnProperty.call(props, k)) fehler.push(...antwSchemaFehler(wert[k], props[k], ort + '.' + k));
      else if (schema.additionalProperties === false) fehler.push(ort + '.' + k + ' ist nicht vorgesehen');
    });
  }
  if (typ === 'array' && schema.items) {
    wert.forEach((x, i) => fehler.push(...antwSchemaFehler(x, schema.items, ort + '[' + i + ']')));
  }
  return fehler;
}

// Antwort der Chat Completions API und Schema -> { ok, erfassung, fehler }.
// ok nur bei finish_reason stop, parsebarem JSON und 0 Schemafehlern. erfassung ist das geparste JSON, auch wenn die
// Antwort ungueltig ist (null, wenn es sich nicht parsen laesst); antwZeilen verwendet sie dann nur mit Status PRUEFEN.
function antwPruefen(antwort, schema) {
  const wahl = antwort && Array.isArray(antwort.choices) ? antwort.choices[0] : undefined;
  if (!wahl) return { ok: false, erfassung: null, fehler: 'Antwort ohne choices' };
  const inhalt = wahl.message ? wahl.message.content : undefined;
  let erfassung = null;
  let lesefehler = '';
  if (typeof inhalt !== 'string' || !inhalt.trim()) {
    lesefehler = 'Antwort ohne Inhalt';
  } else {
    try {
      erfassung = JSON.parse(inhalt);
    } catch (e) {
      lesefehler = 'Antwort ist kein gueltiges JSON';
    }
  }
  if (wahl.finish_reason !== 'stop') {
    return { ok: false, erfassung, fehler: 'Antwort unvollstaendig - finish_reason ' + String(wahl.finish_reason ?? 'unbekannt') };
  }
  if (lesefehler) return { ok: false, erfassung: null, fehler: lesefehler };
  const sf = antwSchemaFehler(erfassung, schema);
  if (sf.length) return { ok: false, erfassung, fehler: 'Schemafehler - ' + sf.slice(0, 5).join('; ') };
  return { ok: true, erfassung, fehler: '' };
}

// Anfrage fuer genau einen neuen Versuch: dieselbe Anfrage, dazu eine Nutzernachricht mit dem Fehler.
function antwNeueAnfrage(anfrage, fehler) {
  const hinweis = 'Die vorige Antwort war ungültig (' + String(fehler || 'unbekannter Fehler') + '). Antworte nur mit dem ' +
    'vollständigen JSON-Objekt nach dem Schema, ohne Anführungszeichen in Textfeldern.';
  return Object.assign({}, anfrage, { messages: anfrage.messages.concat([{ role: 'user', content: hinweis }]) });
}

// Pruefung, Artikelliste und ergZeilen (ergebnis.js) -> Zeilen der Tabelle. Gueltig: ergZeilen unveraendert.
// Ungueltig: Kopf und Positionen, soweit lesbar, sonst eine leere Position; jede Position Status PRUEFEN mit
// ANTW_GRUND_UNGUELTIG.
function antwZeilen(pruefung, liste, zeilenBauen) {
  if (pruefung && pruefung.ok === true) return zeilenBauen(pruefung.erfassung, liste);
  const e = pruefung && antwTyp(pruefung.erfassung) === 'object' ? pruefung.erfassung : {};
  const positionen = Array.isArray(e.positionen) && e.positionen.length
    ? e.positionen.map((p) => (antwTyp(p) === 'object' ? p : {}))
    : [{}];
  const zeilen = zeilenBauen({ kunde: e.kunde, bestelldatum: e.bestelldatum, wunschliefertermin: e.wunschliefertermin,
    positionen }, liste);
  return zeilen.map((z, i) => (i < 3 ? z : Object.assign({}, z, { G: 'PRÜFEN', H: ANTW_GRUND_UNGUELTIG })));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ANTW_GRUND_UNGUELTIG, antwTyp, antwSchemaFehler, antwPruefen, antwNeueAnfrage, antwZeilen };
}
