// Wissensassistent, Kernlogik: der ganze Weg einer Frage als eine Funktion - Zugang, Kostenrest, Einbettung, Suche, Sperren,
// Modell, Zitat- und Zahlenpruefung, Zaehler. Fester Code; Datenbank, IONOS und Claude kommen als Dienste von aussen.
//
// Seit 15.12.2026 (Ausbau V2, Sitzung B, B7). Braucht die Module zugang, kosten, korpus, schwelle, system, zitate, antwort,
// zahlen, kennung, streuung, reranker: im selben Code-Node davor (n8n) oder unter Node per require. Der Messlaeufer
// (bau/wissensassistent/messung/messung.mjs) ruft dieselbe Funktion; die Tests stellen Datenbank und Modell nach.
//
// Einstellung (AB_EINSTELLUNG, eingefroren in B5): Variante, Zahl der Kandidaten aus wissen.suche (1..20), Schwelle auf der
// Aehnlichkeit oder - mit Reranker - auf dem Reranker-Wert, Kennungen vorziehen und/oder sperren, Streuung (hoechstens
// proDokument Stuecke je Dokument, 0 = ohne Grenze), dann hoechstens `anzahl` Stuecke an das Modell. Die Schwelle steht hier
// und nicht in SW_SCHWELLE, weil schwelle.js bis Sitzung C byte-gleich mit dem laufenden Workflow bleibt.
//
// Reihenfolge der Auswahl (abAuswahl): Treffer der sichtbaren Abteilungen -> (Reranker ordnet) -> Schwelle (-> Nachruecker) -> (Kennungen nach
// vorn) -> Streuung und Anzahl -> zu wenig Stuecke: Sperre "schwelle" -> (Kennung fehlt: Sperre "kennung").
//
// Wege (Feld `weg`), jeder mit festem Text aus antwort.js:
//   login_unbekannt, frage_leer, frage_zu_lang         Absage aus zugang.js; nur login_unbekannt wird nicht gezaehlt
//   kostenrest                                         Hinweis KS_HINWEIS (Rest zu klein oder unlesbar), ohne Einbettung und Modell
//   schwelle, kennung                                  Absage SW_KEINE_ANTWORT ohne Modellaufruf
//   marke, ohne_zitat, fremdes_zitat, zahl_ohne_beleg  Absage SW_KEINE_ANTWORT nach dem Modellaufruf
//   antwort                                            Antwort mit Quellen
//   fehler_kostenrest, fehler_einbettung, fehler_suche, fehler_reranker, fehler_modell
//                                                      fester Fehlertext AN_FEHLER, gezaehlt als Fehler mit den Kosten bis dahin
// Zaehlen: dienste.zaehle(login, kosten, fehler, art), art aus abZaehlart(weg) (seit 15.12.2026, Sitzung C: Absage im Code,
// Absage durch das Modell, gesperrte Antwort eigens gezaehlt). Schlaegt das fehl, geht die Antwort trotzdem hinaus (zaehlfehler: true).
//
// n8n (seit Sitzung C): abSchritt fuehrt abFrage mit den Dienst-Antworten aus, die der Workflow schon hat. Fehlt eine, kommt der
// Bedarf zurueck (Dienst und Argumente); der Workflow ruft den Dienst in seinem Knoten und startet den naechsten Schritt mit einer
// Antwort mehr. Entschieden wird also auch in n8n nur hier, in abFrage.

if (typeof zuPruefe === 'undefined' && typeof require === 'function') {
  var { zuPruefe } = require('./zugang.js');
  var { KS_HINWEIS, ksRestReicht, ksEmbedding, ksClaude, ksRunde } = require('./kosten.js');
  var { koSichtbar } = require('./korpus.js');
  var { SW_MIN_TREFFER, SW_KEINE_ANTWORT, swAehnlichkeit, swPruefe, swEndantwort } = require('./schwelle.js');
  var { syAnfrage, syNachricht, syAntworttext } = require('./system.js');
  var { ziPruefe } = require('./zitate.js');
  var { anAntwort, anAbsage, anHinweis, anFehler } = require('./antwort.js');
  var { zaPruefe, zaBelegstuecke } = require('./zahlen.js');
  var { keLies, keVorziehen, kePruefe } = require('./kennung.js');
  var { stVerteile } = require('./streuung.js');
  var { rrAnfrage, rrWerte, rrOrdne, rrKosten } = require('./reranker.js');
}

var AB_DIMENSION = 1024;
// Eingefroren 15.12.2026 (Ausbau V2, Sitzung B2, R4) nach der Auswahlregel R3: R+ - Variante C, 20 Kandidaten aus wissen.suche,
// Reranker ordnet, Absage im Code unter dem Reranker-Wert 0,24 (kalibriert am Entwicklungssatz), hoechstens 5 Stuecke, ohne Kennung
// und Streuung, mit Zitat- und Zahlenpruefung und Systemtext Regel 5. Entwicklungssatz: 88 von 90 korrekt (gezeigt), 0 erfunden,
// 19 von 20 nicht beantwortbaren Fragen im Code abgesagt, Median 1,5 s. `schwelle` gilt nur ohne Reranker (vorher G3, B5).
// Runde 3 (Sitzung E): `nachrueck` (M1) - erreicht der beste Reranker-Wert die Sperre, fuellen Stuecke mit Wert >= nachrueck die
// freien Plaetze bis `anzahl` auf (null = aus); `faelle` (M2) - Systemtext mit Regel 6 (kern/system.js). Beide aus = R+.
var AB_EINSTELLUNG = { variante: 'C', kandidaten: 20, schwelle: 0.5, reranker: true, rerankSchwelle: 0.24,
  kennungVorziehen: false, kennungSperre: false, kennungRegel: 'jede', proDokument: 0, anzahl: 5, nachrueck: null, faelle: false };

// Einstellung pruefen und mit AB_EINSTELLUNG auffuellen; unlesbar -> Error
function abEinstellung(e) {
  const x = Object.assign({}, AB_EINSTELLUNG, e || {});
  const zahl = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (!['A', 'B', 'C'].includes(x.variante) || !Number.isInteger(x.kandidaten) || x.kandidaten < 1 || x.kandidaten > 20
    || !Number.isInteger(x.anzahl) || x.anzahl < 1 || !Number.isInteger(x.proDokument) || x.proDokument < 0
    || typeof x.reranker !== 'boolean' || typeof x.kennungVorziehen !== 'boolean' || typeof x.kennungSperre !== 'boolean'
    || (x.reranker ? !zahl(x.rerankSchwelle, 0, 1) : !zahl(x.schwelle, -1, 1))
    || typeof x.faelle !== 'boolean'
    || (x.nachrueck !== null && !(x.reranker && zahl(x.nachrueck, 0, 1) && x.nachrueck <= x.rerankSchwelle))) {
    throw new Error('Einstellung unlesbar');
  }
  return x;
}

// Treffer aus wissen.suche (Suchreihenfolge), Abteilung des Zugangs, Frage, Reranker-Werte (oder null), Einstellung
// -> { geliefert, sperre: null | 'schwelle' | 'kennung', kennungen, fehlend, passend }
function abAuswahl(treffer, abteilung, frage, werte, einstellung) {
  const e = abEinstellung(einstellung);
  let liste = (Array.isArray(treffer) ? treffer : [])
    .filter((t) => t && typeof t.stueck === 'string' && koSichtbar(t.abteilung, abteilung))
    .map((t) => Object.assign({}, t, { aehnlichkeit: swAehnlichkeit(t.abstand) }));
  let passend;
  if (e.reranker) {
    liste = rrOrdne(liste, werte);
    passend = liste.filter((t) => t.rerank >= e.rerankSchwelle);
    // M1 Nachruecker: nur wenn die Sperre erreicht ist; die Liste ist absteigend geordnet, also erst alle >= Sperre, dann >= nachrueck
    if (e.nachrueck !== null && passend.length > 0) passend = liste.filter((t) => t.rerank >= e.nachrueck);
  } else {
    passend = swPruefe(liste, { schwelle: e.schwelle, minTreffer: 1 }).geliefert;
  }
  const kennungen = keLies(frage);
  if (e.kennungVorziehen) passend = keVorziehen(passend, kennungen);
  const geliefert = stVerteile(passend, { proDokument: e.proDokument, anzahl: e.anzahl });
  if (geliefert.length < SW_MIN_TREFFER) return { geliefert, sperre: 'schwelle', kennungen, fehlend: [], passend: passend.length };
  if (e.kennungSperre) {
    const k = kePruefe(geliefert, kennungen, e.kennungRegel);
    if (k.gesperrt) return { geliefert, sperre: 'kennung', kennungen, fehlend: k.fehlend, passend: passend.length };
  }
  return { geliefert, sperre: null, kennungen, fehlend: [], passend: passend.length };
}

// Weg -> Art fuer den Zaehler: Absage im Code (ohne Modellaufruf), Absage durch das Modell (Marke), gesperrte Antwort (Zitat- oder
// Zahlenpruefung nach dem Modell), Antwort; alles andere (Zugang, Kostenrest, Fehlerwege) 'sonst'. Abgrenzung wie die Auswertung
// in Sitzung B/B2 (Absagen im Code = Wege schwelle und kennung).
var AB_ZAEHLART = { schwelle: 'absage_code', kennung: 'absage_code', marke: 'absage_modell', ohne_zitat: 'gesperrt',
  fremdes_zitat: 'gesperrt', zahl_ohne_beleg: 'gesperrt', antwort: 'antwort' };
function abZaehlart(weg) {
  return Object.prototype.hasOwnProperty.call(AB_ZAEHLART, weg) ? AB_ZAEHLART[weg] : 'sonst';
}

// Fehlerweg -> feste Meldung fuer den Fehler-Alarm: Ort und HTTP-Status, nie etwas aus der Anfrage, kein Doppelpunkt (der
// Code-Node kuerzt eine Fehlermeldung bis zum ersten ": "). Kein Fehlerweg -> null.
var AB_MELDUNG = { fehler_kostenrest: 'Kostenrest nicht lesbar', fehler_einbettung: 'Einbettung fehlgeschlagen',
  fehler_suche: 'Suche fehlgeschlagen', fehler_reranker: 'Reranker fehlgeschlagen', fehler_modell: 'Modellaufruf fehlgeschlagen' };
function abMeldung(weg, status) {
  if (!Object.prototype.hasOwnProperty.call(AB_MELDUNG, weg)) return null;
  if (weg === 'fehler_kostenrest' || weg === 'fehler_suche') return AB_MELDUNG[weg];
  return AB_MELDUNG[weg] + ' HTTP ' + (typeof status === 'string' && /^\d{3}$/.test(status) ? status : 'ohne Antwort');
}

function abStatus(err) {
  return err && typeof err.status === 'number' ? String(err.status) : 'ohne Antwort';
}

// eingabe { login, frage }, dienste { kostenrest, einbetten, suche, rerank, modell, zaehle } (async), einstellung
// -> { antwort: { art, text, quellen }, weg, kosten, gezaehlt, zaehlfehler, protokoll }
async function abFrage(eingabe, dienste, einstellung) {
  const e = abEinstellung(einstellung);
  const ein = eingabe || {};
  const d = dienste || {};
  const p = { kennungen: [], kandidaten: null, geliefert: [], fehlend: [], modell: false, roh: null, zitate: [], zahlenOhneBeleg: [],
    status: null, usage: null };
  let kosten = 0;
  let login = null;

  async function ende(antwort, weg, zaehlen, fehler) {
    const r = { antwort, weg, kosten: ksRunde(kosten), gezaehlt: false, zaehlfehler: false, protokoll: p };
    if (zaehlen) {
      try {
        await d.zaehle(login, r.kosten, fehler === true, abZaehlart(weg));
        r.gezaehlt = true;
      } catch (err) {
        r.zaehlfehler = true;
      }
    }
    return r;
  }
  const fehler = (ort, err) => { p.status = abStatus(err); return ende(anFehler(), 'fehler_' + ort, true, true); };

  const z = zuPruefe(ein.login, ein.frage);
  if (!z.ok) {
    login = z.login;
    return ende(anAbsage(z.text), z.grund, z.grund !== 'login_unbekannt', false);
  }
  login = z.login;

  let rest;
  try { rest = await d.kostenrest(); } catch (err) { return fehler('kostenrest', err); }
  if (!ksRestReicht(rest)) return ende(anHinweis(KS_HINWEIS), 'kostenrest', true, false);

  let emb;
  try { emb = await d.einbetten(z.frage); } catch (err) { return fehler('einbettung', err); }
  const v = emb && emb.vektor;
  if (!Array.isArray(v) || v.length !== AB_DIMENSION || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) {
    return fehler('einbettung', null);
  }
  kosten += ksEmbedding(emb.usage);

  let treffer;
  try { treffer = await d.suche(z.abteilung, '[' + v.join(',') + ']', e.kandidaten, e.variante); } catch (err) { return fehler('suche', err); }
  if (!Array.isArray(treffer)) return fehler('suche', null);
  p.kandidaten = treffer.length;

  let werte = null;
  if (e.reranker) {
    const sichtbar = treffer.filter((t) => t && typeof t.stueck === 'string' && koSichtbar(t.abteilung, z.abteilung));
    let r;
    try { r = await d.rerank(rrAnfrage(z.frage, sichtbar)); } catch (err) { return fehler('reranker', err); }
    werte = rrWerte(r, sichtbar.length);
    if (werte === null) return fehler('reranker', null);
    kosten += rrKosten(r.usage);
    treffer = sichtbar;
  }

  const a = abAuswahl(treffer, z.abteilung, z.frage, werte, e);
  p.kennungen = a.kennungen.map((k) => k.kennung);
  p.geliefert = a.geliefert.map((t) => ({ stueck: t.stueck, dokument: t.dokument, abschnitte: t.abschnitte }));
  p.fehlend = a.fehlend;
  if (a.sperre) return ende(anAbsage(SW_KEINE_ANTWORT), a.sperre, true, false);

  const geliefert = a.geliefert.map((t) => ({ dokument: t.dokument, abschnitte: t.abschnitte, titel: t.titel, text: t.text }));
  let body;
  p.modell = true;
  try { body = await d.modell(syAnfrage(syNachricht(geliefert, z.frage), { faelle: e.faelle })); } catch (err) { return fehler('modell', err); }
  if (!body || typeof body !== 'object') return fehler('modell', null);
  p.usage = body.usage || null;
  kosten += ksClaude(body.usage);

  const t = swEndantwort(syAntworttext(body));
  p.roh = syAntworttext(body);
  if (t.keineAntwort) return ende(anAbsage(SW_KEINE_ANTWORT), 'marke', true, false);
  const zi = ziPruefe(t.text, geliefert);
  p.zitate = zi.zitate;
  if (!zi.freigegeben) return ende(anAbsage(SW_KEINE_ANTWORT), zi.grund, true, false);
  const za = zaPruefe(t.text, zaBelegstuecke(zi.zitate, geliefert));
  p.zahlenOhneBeleg = za.ohneBeleg.map((x) => x.roh);
  if (!za.ok) return ende(anAbsage(SW_KEINE_ANTWORT), 'zahl_ohne_beleg', true, false);
  return ende(anAntwort(t.text, zi.zitate, geliefert), 'antwort', true, false);
}

// Die Dienste von abFrage in der Reihenfolge, in der abFrage sie ruft (zaehle ausgenommen)
var AB_DIENSTE = ['kostenrest', 'einbetten', 'suche', 'rerank', 'modell'];

// Ein Schritt fuer n8n: eingabe { login, frage }, antworten { <dienst>: { wert } | { fehler: true, status } }, einstellung.
// -> { fertig: false, dienst, argumente }, wenn abFrage einen Dienst ohne Antwort ruft (das Ergebnis dieses Durchgangs zaehlt nicht);
// -> { fertig: true, weg, antwort, kosten, zaehlung: { login, kosten, fehler, art } | null, fehler, meldung } sonst.
// Ein Dienst-Fehler geht als Ausnahme mit `status` in abFrage und nimmt dort den Fehlerweg. Gezaehlt wird nicht hier: abFrage
// meldet die Zaehlung, der Workflow bucht sie (wissen.zaehle).
async function abSchritt(eingabe, antworten, einstellung) {
  const a = antworten || {};
  let bedarf = null;
  let zaehlung = null;
  const dienste = { zaehle: async (login, kosten, fehler, art) => { zaehlung = { login, kosten, fehler, art }; } };
  for (const name of AB_DIENSTE) {
    dienste[name] = async (...argumente) => {
      const x = Object.prototype.hasOwnProperty.call(a, name) ? a[name] : undefined;
      if (bedarf || x === undefined || x === null) {
        if (!bedarf) bedarf = { dienst: name, argumente };
        throw new Error('Antwort fehlt');
      }
      if (x.fehler === true) throw Object.assign(new Error('Dienst fehlgeschlagen'), { status: x.status });
      return x.wert;
    };
  }
  const r = await abFrage(eingabe, dienste, einstellung);
  if (bedarf) return { fertig: false, dienst: bedarf.dienst, argumente: bedarf.argumente };
  const fehler = r.weg.startsWith('fehler_');
  return { fertig: true, weg: r.weg, antwort: r.antwort, kosten: r.kosten, zaehlung, fehler,
    meldung: fehler ? abMeldung(r.weg, r.protokoll.status) : null };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AB_DIMENSION, AB_EINSTELLUNG, AB_ZAEHLART, AB_MELDUNG, AB_DIENSTE, abEinstellung, abAuswahl, abZaehlart, abMeldung,
    abFrage, abSchritt };
}
