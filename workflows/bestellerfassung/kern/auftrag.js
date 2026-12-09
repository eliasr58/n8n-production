// Bestellerfassung, Auftragsdatensatz (seit 09.12.2026): eine versionierte Struktur je Beleg, aus der alle Ausgaben entstehen -
// die Zeilen der Excel-Datei (auZeilen -> excel.js) und die Importdatei (import.js).
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Der Datensatz entsteht aus dem Ergebnis der Pruefung
// (pfZeilen, antwZeilen oder pfMeldungZeilen - deren Regeln bleiben unveraendert) und aus drei Kopffeldern der Erfassung, die
// nicht in der Excel-Datei stehen (Kundennummer, Bestellnummer, Lieferadresse). auZeilen(auAusZeilen(z, e)) ergibt genau z.
// Die drei Kopffelder fragt die Anfrage (anfrage.js) derzeit nicht ab - sie bleiben leer: mit ihnen im Systemtext erfand das
// Modell in 2 von 6 Demo-Laeufen eine fehlende Menge (Messung 09.12.2026), wie schon am 08.12.2026 bei anderen Zusaetzen.
//
// Version 2 (seit 09.12.2026 nachmittags): Kopffelder aus dem zweiten Modellaufruf (kopf.js) mit Herkunft je Feld
// ('gelesen', 'stammdaten' aus der Kundenliste, 'leer') und Hinweis, dazu die Zuordnung zur Kundenliste (kunden.js). Ein
// leeres Feld ist ein Hinweis, kein PRUEFEN. auZeilen gibt die Kopffelder in der ersten Zeile unter "K" mit (excel.js zeigt
// sie ueber dem Tabellenkopf); ohne "K" ist alles wie in Version 1.
// Aufbau, Version 1:
//   version      1
//   art          'bestellung' | 'meldung' (Beleg nicht lesbar)
//   kopf         besteller, kundennummer, bestellnummer, bestelldatum, wunschtermin, lieferadresse (Text wie im Beleg,
//                leer wenn nicht angegeben), status 'OK' | 'PRÜFEN'
//   positionen   nr, artikelnummer, bezeichnung, menge (Zahl|null), einheit, preis (Zahl|null, je 1 Einheit),
//                preiseinheit (1, wenn ein Preis da ist, sonst null - ein Preis "je 100" ist schon umgerechnet, der Grund
//                sagt es), status 'OK' | 'PRÜFEN', grund (Text der Spalte Grund), pruefgruende (nur bei PRÜFEN, einzeln)
//   hinweise     moeglicherweise_unvollstaendig, mehrere_bestellungen, besteller_unklar, nicht_lesbar (ja/nein), texte
//   artikelliste was von der Artikelliste erkannt wurde (Text) oder null
//   uebergabe    erlaubt (ja/nein), gruende: Regel - uebergeben wird nur ein Beleg, dessen Kopf OK ist und der mindestens
//                eine Position hat, und immer nur als Entwurf. Positionen mit PRÜFEN gehen mit, sichtbar markiert.
// Der Kopf steht auf PRÜFEN, sobald pruefung.js einen Hinweis setzt (Besteller unklar, moeglicherweise unvollstaendig,
// mehrere Bestellungen, Artikelliste nicht verwendbar, Beleg nicht lesbar); dann ist jede Position PRÜFEN.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var AU_VERSION = 2;
var AU_KOPFFELDER = [['bestellnummer', 'Bestellnummer'], ['kundennummer', 'Kundennummer'], ['lieferadresse', 'Lieferadresse'],
  ['anschrift', 'Anschrift Besteller'], ['ust_idnr', 'USt-IdNr. Besteller'], ['email', 'E-Mail Besteller']];
var AU_TABELLENKOPF = { A: 'Pos', B: 'Artikelnummer', C: 'Bezeichnung', D: 'Menge', E: 'Einheit', F: 'Preis', G: 'Status', H: 'Grund' };

function auText(v) {
  return String(v ?? '').trim();
}

// Kopffeld aus der Erfassung: Text, Zeilenumbrueche zu ", ", Leerraum zusammengefasst
function auKopfFeld(v) {
  if (v === null || v === undefined) return '';
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  return String(v).split(/\s*[\r\n]+\s*/).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ');
}

function auZahlOderLeer(v, feld, nr) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  throw new Error('Zeile ' + nr + ' ' + feld + ' weder Zahl noch leer');
}

// Zeilen der Tabelle (Kopfblock, Leerzeile, Tabellenkopf, Positionen), Erfassung des Modells (oder null), art und zusatz
// ({ kopf: Ergebnis von kfSichern | null, zuordnung: Ergebnis von kuZuordnen | null }) -> Auftrag
function auAusZeilen(zeilen, erfassung, art, zusatz) {
  if (!Array.isArray(zeilen) || zeilen.length < 3 || !zeilen[0] || zeilen[0].A !== 'Kunde' || !zeilen[2] || zeilen[2].A !== 'Pos') {
    throw new Error('Zeilen nicht im erwarteten Aufbau - Kopfblock oder Tabellenkopf fehlt');
  }
  const k = zeilen[0];
  const e = erfassung && typeof erfassung === 'object' && !Array.isArray(erfassung) ? erfassung : {};
  const texte = k.G === 'Hinweis' ? String(k.H ?? '').split(' | ') : [];
  const positionen = zeilen.slice(3).map((z, i) => {
    const status = z.G === 'OK' ? 'OK' : 'PRÜFEN';
    if (z.G !== 'OK' && z.G !== 'PRÜFEN') throw new Error('Zeile ' + (i + 4) + ' Status weder OK noch PRÜFEN');
    const grund = String(z.H ?? '');
    const preis = auZahlOderLeer(z.F, 'Preis', i + 4);
    return {
      nr: z.A, artikelnummer: String(z.B ?? ''), bezeichnung: String(z.C ?? ''), menge: auZahlOderLeer(z.D, 'Menge', i + 4),
      einheit: String(z.E ?? ''), preis, preiseinheit: preis === null ? null : 1, status, grund,
      pruefgruende: status === 'PRÜFEN' && grund ? grund.split('; ') : [],
    };
  });
  const zs = zusatz || {};
  const kf = zs.kopf || null;
  const feld = (f) => (kf && kf[f] ? kf[f] : { wert: '', herkunft: 'leer', hinweis: kf ? 'steht nicht im Beleg' : 'nicht gelesen' });
  const herkunft = {}; const kopfhinweise = {}; const werte = {};
  for (const [f] of AU_KOPFFELDER) { const x = feld(f); werte[f] = x.wert; herkunft[f] = x.wert ? x.herkunft : 'leer'; kopfhinweise[f] = x.hinweis || ''; }
  const zu = zs.zuordnung || null;
  if (zu && zu.kunde) {
    werte.kundennummer = zu.kunde.kundennummer;
    herkunft.kundennummer = 'stammdaten';
    kopfhinweise.kundennummer = 'aus Kundenliste (' + ({ kundennummer: 'Kundennummer und Name', ust_idnr: 'USt-IdNr.', name_plz: 'Name und Postleitzahl' }[zu.weg] || zu.weg) + ')';
  }
  const auftrag = {
    version: AU_VERSION,
    art: art === 'meldung' ? 'meldung' : 'bestellung',
    kopf: {
      besteller: String(k.B ?? ''), kundennummer: auKopfFeld(werte.kundennummer || e.kundennummer),
      bestellnummer: auKopfFeld(werte.bestellnummer || e.bestellnummer), bestelldatum: String(k.D ?? ''), wunschtermin: String(k.F ?? ''),
      lieferadresse: auKopfFeld(werte.lieferadresse || e.lieferadresse), anschrift: auKopfFeld(werte.anschrift),
      ust_idnr: auKopfFeld(werte.ust_idnr), email: auKopfFeld(werte.email),
      status: texte.length ? 'PRÜFEN' : 'OK',
      herkunft, hinweise: kopfhinweise,
      kunde: zu && zu.kunde ? { kundennummer: zu.kunde.kundennummer, name: zu.kunde.name, weg: zu.weg } : null,
      kundenliste: !!zu,
    },
    positionen,
    hinweise: {
      moeglicherweise_unvollstaendig: texte.some((t) => t.startsWith('Möglicherweise unvollständig')),
      mehrere_bestellungen: texte.some((t) => t.startsWith('Mehrere Bestellungen')),
      besteller_unklar: texte.some((t) => t.startsWith('Kunde')),
      kunde_nicht_eindeutig: texte.some((t) => t.startsWith('Kunde nicht eindeutig')),
      nicht_lesbar: art === 'meldung' || texte.some((t) => t.startsWith('Beleg nicht lesbar')),
      texte,
    },
    artikelliste: Object.prototype.hasOwnProperty.call(k, 'I') ? String(k.I) : null,
    uebergabe: { erlaubt: false, gruende: [] },
  };
  if (auftrag.kopf.status !== 'OK') auftrag.uebergabe.gruende.push(...texte);
  if (!positionen.length) auftrag.uebergabe.gruende.push('keine Position');
  auftrag.uebergabe.erlaubt = auftrag.uebergabe.gruende.length === 0;
  return auftrag;
}

// Kopffeld fuer die Excel-Datei: Wert (mit Herkunft) oder sichtbarer Hinweis
function auKopfText(a, f) {
  const w = a.kopf[f]; const h = a.kopf.hinweise[f]; const her = a.kopf.herkunft[f];
  if (!w) return '– ' + (h || 'steht nicht im Beleg');
  return w + (her === 'stammdaten' ? ' (' + h + ')' : h ? ' (' + h + ')' : '');
}

// Auftrag -> Zeilen der Tabelle fuer excel.js (Spalten A bis H, I nur mit Angaben zur Artikelliste, K mit den Kopffeldern)
function auZeilen(a) {
  if (!a || (a.version !== AU_VERSION && a.version !== 1)) throw new Error('Auftragsdatensatz in unbekannter Version ' + String(a && a.version));
  const k = a.kopf;
  const kopf = { A: 'Kunde', B: k.besteller, C: 'Bestelldatum', D: k.bestelldatum, E: 'Wunschliefertermin', F: k.wunschtermin,
    G: a.hinweise.texte.length ? 'Hinweis' : '', H: a.hinweise.texte.join(' | ') };
  if (a.artikelliste !== null && a.artikelliste !== undefined) kopf.I = a.artikelliste;
  if (a.version >= 2) {
    kopf.K = AU_KOPFFELDER.map(([f, n]) => [n, auKopfText(a, f), a.kopf[f] ? 'wert' : 'hinweis']);
    if (a.kopf.kunde) kopf.K.push(['Kunde laut Kundenliste', a.kopf.kunde.kundennummer + ' ' + a.kopf.kunde.name, 'wert']);
  }
  return [
    kopf,
    { A: '', B: '', C: '', D: '', E: '', F: '', G: '', H: '' },
    Object.assign({}, AU_TABELLENKOPF),
    ...a.positionen.map((p) => ({ A: p.nr, B: p.artikelnummer, C: p.bezeichnung, D: p.menge ?? '', E: p.einheit,
      F: p.preis ?? '', G: p.status, H: p.grund })),
  ];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AU_VERSION, AU_KOPFFELDER, AU_TABELLENKOPF, auText, auKopfFeld, auZahlOderLeer, auAusZeilen, auKopfText, auZeilen };
}
