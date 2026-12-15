// Wissensassistent, Kernlogik: Wer fragt, und ist die Frage zulaessig? Entschieden im Code, vor jeder bezahlten Anfrage.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar.
// - Der Login kommt aus der Kopfzeile, die Caddy nach der Anmeldung setzt, nie aus einem Eingabefeld. Die feste Tabelle
//   ZU_LOGINS ordnet ihm genau eine Abteilung zu. Ein unbekannter Login bekommt den festen Absagetext.
// - "Allgemein" ist kein Zugang; Allgemein-Dokumente sieht jeder Login (Filter in wissen.suche, gleiche Regel wie koSichtbar).
// - Die Frage ist Text mit 1 bis ZU_MAX_ZEICHEN Zeichen nach dem Abschneiden der Leerraender. Sonst fester Absagetext,
//   ohne Modellaufruf.

var ZU_LOGINS = { 'demo-vertrieb': 'Vertrieb', 'demo-service': 'Service', 'demo-personal': 'Personal' };
var ZU_MAX_ZEICHEN = 500;
var ZU_ABSAGE_LOGIN = 'Dieser Zugang ist für den Wissensassistenten nicht freigegeben.';
var ZU_ABSAGE_FRAGE = 'Bitte stellen Sie eine Frage mit höchstens 500 Zeichen.';

// Login -> Abteilung; unbekannt oder kein Text -> null
function zuAbteilung(login) {
  return typeof login === 'string' && Object.prototype.hasOwnProperty.call(ZU_LOGINS, login) ? ZU_LOGINS[login] : null;
}

// -> { ok, login, abteilung, frage, grund, text }; grund 'ok' | 'login_unbekannt' | 'frage_leer' | 'frage_zu_lang'
function zuPruefe(login, frage) {
  const abteilung = zuAbteilung(login);
  if (!abteilung) return { ok: false, login: null, abteilung: null, frage: null, grund: 'login_unbekannt', text: ZU_ABSAGE_LOGIN };
  const f = typeof frage === 'string' ? frage.trim() : '';
  if (!f) return { ok: false, login, abteilung, frage: null, grund: 'frage_leer', text: ZU_ABSAGE_FRAGE };
  if ([...f].length > ZU_MAX_ZEICHEN) return { ok: false, login, abteilung, frage: null, grund: 'frage_zu_lang', text: ZU_ABSAGE_FRAGE };
  return { ok: true, login, abteilung, frage: f, grund: 'ok', text: null };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ZU_LOGINS, ZU_MAX_ZEICHEN, ZU_ABSAGE_LOGIN, ZU_ABSAGE_FRAGE, zuAbteilung, zuPruefe };
}
