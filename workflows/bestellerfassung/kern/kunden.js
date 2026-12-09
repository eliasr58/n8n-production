// Bestellerfassung, Kundenliste und Kundenzuordnung (seit 09.12.2026): freiwillige Liste neben der Artikelliste, gelesen wie
// diese (XLSX, XLS, CSV; Kopfzeile in den ersten 50 Zeilen, Spalten ueber Namen und Synonyme; Pflicht nur Kundennummer und
// Name). Die Liste bleibt im Workflow und geht nie an das Modell.
//
// Braucht im selben Gueltigkeitsbereich liste.js (liXlsx, liXls, liCsv, liDekodieren, liTrenner, liKopf, liNummer).
// Zuordnung, jeweils nur bei genau einem Treffer, in dieser Reihenfolge:
//   1. Kundennummer laut Beleg steht in der Liste und der Name passt (gleich nach Normalisierung, die Rechtsform darf fehlen
//      oder anders sein)
//   2. USt-IdNr. laut Beleg (ohne Leerraum, gross)
//   3. Name (gleich nach Normalisierung, mit Rechtsform) und Postleitzahl laut Beleg
// Keine Aehnlichkeit als Treffer. Aehnliche Eintraege (gleicher Name ohne Rechtsform, gleiche Nummer mit anderem Namen) stehen
// nur als Vorschlag im Hinweis. Kein Treffer -> Hinweis "Kunde nicht eindeutig - …", ganzer Beleg PRUEFEN (wie jeder Hinweis).
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var KU_FELDER = {
  kundennummer: { stark: ['kundennummer', 'kundennr', 'kdnr', 'kundenr', 'debitor', 'debitornr', 'debitorennummer', 'debitorennr',
    'customerno', 'customernumber', 'customerid'], schwach: ['nummer', 'nr', 'id'], name: 'Kundennummer' },
  name: { stark: ['name', 'firma', 'firmenname', 'kundenname', 'name1', 'kunde', 'customer', 'company'], schwach: ['bezeichnung'], name: 'Name' },
  strasse: { stark: ['strasse', 'str', 'strassehausnummer', 'anschrift', 'adresse', 'street'], schwach: [] },
  plz: { stark: ['plz', 'postleitzahl', 'zip', 'postcode'], schwach: [] },
  ort: { stark: ['ort', 'stadt', 'plzort', 'city'], schwach: [] },
  ust: { stark: ['ustid', 'ustidnr', 'ustidnummer', 'umsatzsteuerid', 'umsatzsteueridnr', 'vat', 'vatid', 'vatno'], schwach: [] },
  email: { stark: ['email', 'mail', 'emailadresse'], schwach: [] },
  domain: { stark: ['domain', 'maildomain'], schwach: [] },
};
var KU_KOPF_SUCHE = 50;
var KU_RECHTSFORMEN = ['gmbh', 'mbh', 'ag', 'kg', 'co', 'ohg', 'ug', 'ek', 'ekfm', 'ekfr', 'gbr', 'se', 'ltd', 'inc', 'kgaa', 'eg',
  'haftungsbeschraenkt', 'und', 'gmbhcokg'];

function kuText(v) {
  return String(v ?? '').trim();
}

// Firmenname vergleichbar: Umlaute ausgeschrieben, Punkte weg, & -> und, nur Buchstaben und Ziffern, Leerraum einfach
function kuName(s) {
  return kuText(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\./g, '').replace(/&/g, ' und ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

// ... ohne Rechtsform (fuer "Name passt" zur Kundennummer und fuer Vorschlaege, nie allein fuer einen Treffer)
function kuNameKern(s) {
  return kuName(s).split(' ').filter((w) => w && !KU_RECHTSFORMEN.includes(w)).join(' ');
}

function kuSchluessel(s) {
  return kuText(s).toUpperCase().replace(/[\s.\-/]/g, '');
}

function kuPlz(s) {
  const m = kuText(s).match(/(?:^|\D)(\d{5})(?:\D|$)/);
  return m ? m[1] : '';
}

function kuZuordnungSpalten(kopf) {
  const norm = kopf.map(liKopf);
  const spalten = {};
  for (const [feld, f] of Object.entries(KU_FELDER)) {
    for (const gruppe of [f.stark, f.schwach]) {
      const t = norm.map((n, i) => (n && gruppe.includes(n) ? i : -1)).filter((i) => i >= 0);
      if (t.length >= 1) { spalten[feld] = t[0]; break; }
    }
  }
  return spalten;
}

// Blaetter -> { kunden, meldung, info }
function kuAuswerten(blaetter) {
  for (const b of blaetter) {
    const zeilen = b.zeilen || [];
    for (let k = 0; k < Math.min(zeilen.length, KU_KOPF_SUCHE); k++) {
      const sp = kuZuordnungSpalten(zeilen[k] || []);
      if (sp.kundennummer === undefined || sp.name === undefined || sp.kundennummer === sp.name) continue;
      const kunden = [];
      for (const z of zeilen.slice(k + 1)) {
        const nr = liNummer(z[sp.kundennummer]); const name = kuText(z[sp.name]);
        if (!nr || !name) continue;
        const wert = (f) => (sp[f] === undefined ? '' : kuText(z[sp[f]]));
        kunden.push({ kundennummer: nr, name, strasse: wert('strasse'), plz: kuPlz(wert('plz')) || kuPlz(wert('ort')),
          ort: wert('ort'), ust: wert('ust'), email: wert('email'), domain: wert('domain') });
      }
      if (!kunden.length) continue;
      return { kunden, meldung: null, info: kunden.length + ' Kunden aus ' + b.name + ', Kopfzeile ' + (k + 1) };
    }
  }
  return { kunden: [], meldung: 'Kundenliste nicht verwendbar - keine Kopfzeile mit Kundennummer und Name gefunden', info: '' };
}

// Datei (Buffer) und Dateiname -> { kunden: [...], meldung, info }
function kuLesen(b, dateiname) {
  try {
    if (b.length >= 4 && b.readUInt32LE(0) === 0x04034b50) return kuAuswerten(liXlsx(b));
    if (b.length >= 8 && b.readUInt32LE(0) === 0xe011cfd0) return kuAuswerten(liXls(b));
    const endung = String(dateiname || '').toLowerCase().split('.').pop();
    if (['xlsx', 'xls', 'xlsm', 'ods', 'pdf', 'doc', 'docx'].includes(endung)) throw new Error('Inhalt passt nicht zur Endung .' + endung);
    const { text } = liDekodieren(b);
    if (/[\u0000-\u0008\u000e-\u001f]/.test(text.slice(0, 2000))) throw new Error('keine Textdatei');
    return kuAuswerten([{ name: 'CSV', zeilen: liCsv(text, liTrenner(text)) }]);
  } catch (e) {
    return { kunden: [], info: '', meldung: 'Kundenliste nicht lesbar (' + String(e.message).replace(/: /g, ' - ') + ')' };
  }
}

// Liste ({ kunden }) und Angaben laut Beleg ({ besteller, kundennummer, ust_idnr, anschrift }) ->
// { kunde: Eintrag | null, weg: 'kundennummer' | 'ust_idnr' | 'name_plz' | null, vorschlaege: [Text], grund }
function kuZuordnen(liste, beleg) {
  const kunden = liste && Array.isArray(liste.kunden) ? liste.kunden : [];
  const b = beleg || {};
  const name = kuName(b.besteller); const kern = kuNameKern(b.besteller);
  const nr = kuSchluessel(b.kundennummer); const ust = kuSchluessel(b.ust_idnr); const plz = kuPlz(b.anschrift);
  if (nr) {
    const t = kunden.filter((k) => kuSchluessel(k.kundennummer) === nr && kern && kuNameKern(k.name) === kern);
    if (t.length === 1) return { kunde: t[0], weg: 'kundennummer', vorschlaege: [], grund: '' };
  }
  if (ust) {
    const t = kunden.filter((k) => kuSchluessel(k.ust) === ust);
    if (t.length === 1) return { kunde: t[0], weg: 'ust_idnr', vorschlaege: [], grund: '' };
  }
  if (name && plz) {
    const t = kunden.filter((k) => kuName(k.name) === name && k.plz === plz);
    if (t.length === 1) return { kunde: t[0], weg: 'name_plz', vorschlaege: [], grund: '' };
  }
  const vorschlaege = kunden.filter((k) => (kern && kuNameKern(k.name) === kern) || (nr && kuSchluessel(k.kundennummer) === nr))
    .slice(0, 3).map((k) => k.kundennummer + ' ' + k.name + (k.plz ? ' (' + k.plz + ')' : ''));
  const gelesen = [nr && 'Kundennummer', ust && 'USt-IdNr.', plz && 'Postleitzahl'].filter(Boolean);
  return { kunde: null, weg: null, vorschlaege,
    grund: gelesen.length ? 'kein eindeutiger Treffer über Name, ' + gelesen.join(', ') : 'nur der Name gelesen, das reicht nicht' };
}

// Hinweistext fuer die Kopfzeile, wenn kein Treffer
function kuHinweis(z) {
  return 'Kunde nicht eindeutig - ' + z.grund + (z.vorschlaege.length ? ' (Vorschlag, nicht übernommen: ' + z.vorschlaege.join('; ') + ')' : '');
}

// Hinweis in die Zeilen der Tabelle setzen, genau wie pruefung.js es fuer seine Hinweise tut: Kopfzeile G "Hinweis", H mit
// " | " angehaengt, jede Position PRUEFEN mit "Beleg prüfen, siehe Hinweis oben" vorn. Gibt neue Zeilen zurueck.
function kuHinweisSetzen(zeilen, text) {
  const z = zeilen.map((x) => Object.assign({}, x));
  const alt = z[0].G === 'Hinweis' ? String(z[0].H || '') : '';
  z[0].G = 'Hinweis';
  z[0].H = alt ? alt + ' | ' + text : text;
  if (z.length === 3) z.push({ A: 1, B: '', C: '', D: '', E: '', F: '', G: 'PRÜFEN', H: text });
  for (let i = 3; i < z.length; i++) {
    z[i].G = 'PRÜFEN';
    z[i].H = [...new Set(['Beleg prüfen, siehe Hinweis oben', ...String(z[i].H || '').split('; ')].filter(Boolean))].join('; ');
  }
  return z;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { KU_FELDER, KU_RECHTSFORMEN, kuText, kuName, kuNameKern, kuSchluessel, kuPlz, kuZuordnungSpalten, kuAuswerten,
    kuLesen, kuZuordnen, kuHinweis, kuHinweisSetzen };
}
