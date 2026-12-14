// Bestellerfassung, Kernlogik: die Erfassung des Modells nachrechnen, bevor ergZeilen (ergebnis.js) die Zeilen baut
// (seit 08.12.2026). ergebnis.js bleibt unveraendert, der Belegabgleich traegt es mit.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Das Modell uebertraegt Zahlen als Text, wie gedruckt; der
// Code entscheidet:
//   Zahlenformat  je Beleg aus den eindeutigen Zahlen (beide Trenner, mehrere gleiche Trenner, nicht genau drei
//                 Nachkommastellen, fuehrende 0). "5,000" oder "1.250" bleiben ohne solche Zahl mehrdeutig - dann PRUEFEN,
//                 ausser Menge x Preis = Positionsbetrag passt nur fuer eine Lesart.
//   Preiseinheit  "je 100", "per C", "/1000" ... -> Preis je Einheit = Preis / Preiseinheit. Unklar: PRUEFEN.
//   Rechenprobe   Menge x Preis / Preiseinheit x (1 - Rabatt) = Positionsbetrag, sonst PRUEFEN. Passt sie nur mit einer
//                 anderen Preiseinheit, als das Modell nennt: PRUEFEN "Preiseinheit unklar".
//   Vollstaendig  Seiten (Datei und "Seite x von y"), Zahl der Positionen, Belegsumme gegen die Summe der Positionen.
//                 Weicht etwas ab oder fehlt eine Angabe: Hinweis "Moeglicherweise unvollstaendig", ganzer Beleg PRUEFEN.
//   Bestellungen  mehr als eine Bestellung in der Datei: Hinweis, ganzer Beleg PRUEFEN.
//   Kunde         leer oder gleich dem Empfaenger (Parameter, der Betrieb, der die Bestellung bekommt): Hinweis, PRUEFEN.
//   Einheiten     Stueck, Stk, St, pcs, pc, EA, each (und Schreibweisen) gelten als Stk, im Beleg wie in der Artikelliste.
//   Luecken       (Auftrag 08.12.2026, ohne das Modell) Hat eine Position keinen Preis, waehrend mindestens eine andere
//                 Position desselben Belegs einen hat: PRUEFEN. Ebenso fuer Menge und Positionsbetrag. "Vorhanden" heisst:
//                 der Wert enthaelt eine Ziffer ('lt. RV' zaehlt als fehlend). Belege ganz ohne Preise bleiben unberuehrt.
//   Menge = Pos.  (Block 1c, 14.12.2026) Menge gleich Positionsnummer: PRUEFEN.
//   Artikelliste  (Auftrag 08.12.2026) Als Liste kommt entweder wie bisher ein Array [{ artikelnummer, einheit }] (Pruefung
//                 wie ergZeilen) oder das Ergebnis von liLesen (liste.js). Dann je Position: Artikelnummer in der Liste,
//                 Einheit nur, wenn die Liste eine eindeutige Spalte Einheit hat, Preis je Einheit gegen den Listenpreis je
//                 Einheit (Abweichung ueber 0,5 Cent und 0,1 %: PRUEFEN), wenn beide einen Preis haben und die Einheit passt;
//                 steht die Nummer mehrfach mit unterschiedlichen Angaben in der Liste: PRUEFEN. Ist die Liste nicht
//                 verwendbar (meldung): Hinweis, Abgleich ohne Liste, ganzer Beleg PRUEFEN. Was erkannt wurde, steht in I.
// Der Hinweis steht in der Kopfzeile (G "Hinweis", H Text), die Angaben zur Artikelliste in I; excel.js zeigt sie in
// Zeile 4 bzw. 5 der Datei.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var PF_STUECK = ['stück', 'stueck', 'stk', 'stck', 'st', 'pcs', 'pc', 'pce', 'piece', 'pieces', 'ea', 'each'];
var PF_RECHTSFORMEN = ['gmbh', 'mbh', 'ag', 'kg', 'co', 'ohg', 'ug', 'ek', 'gbr', 'se', 'ltd', 'inc', 'kgaa', 'eg',
  'haftungsbeschraenkt', 'und', 'cokg'];
var PF_UNVOLLSTAENDIG = 'Möglicherweise unvollständig';
// Menge gleich Positionsnummer (seit 14.12.2026, Block 1c)
var PF_MENGE_POS = 'Menge gleich Positionsnummer - bitte mit dem Beleg vergleichen';
// Luecken im Beleg: Feld, Name, Artikel
var PF_LUECKEN = [['einzelpreis', 'Preis', 'einen'], ['menge', 'Menge', 'eine'], ['gesamtpreis', 'Positionsbetrag', 'einen']];

function pfText(v) {
  return String(v ?? '').trim();
}

// Einheit: Stueck-Schreibweisen -> 'Stk', sonst unveraendert (getrimmt)
function pfEinheit(e) {
  const t = pfText(e);
  return PF_STUECK.includes(t.toLowerCase().replace(/[.\s]/g, '')) ? 'Stk' : t;
}

// Eine Zahl wie gedruckt -> { leer, werte: [Lesart ...], trenner, beleg: Dezimaltrenner, den die Zahl belegt | null }
// werte hat 0 (nicht lesbar), 1 (eindeutig) oder 2 Eintraege (Tausender- oder Dezimaltrenner, mehrdeutig).
function pfZahl(roh) {
  if (typeof roh === 'number') return Number.isFinite(roh) ? { leer: false, werte: [roh], trenner: null, beleg: null, zahl: true } : { leer: true, werte: [] };
  let s = pfText(roh).replace(/[  \s]/g, '').replace(/€|EUR|USD|\$|%|Stk\.?$/gi, '');
  if (!s) return { leer: true, werte: [] };
  let vz = 1;
  if (/^-/.test(s) || /-$/.test(s)) { vz = -1; s = s.replace(/^-|-$/g, ''); }
  s = s.replace(/'/g, '');
  if (!/^\d[\d.,]*$/.test(s) || /[.,]$/.test(s) || /[.,]{2}/.test(s)) return { leer: false, werte: [] };
  const punkte = (s.match(/\./g) || []).length;
  const kommas = (s.match(/,/g) || []).length;
  const wert = (t, dez) => vz * Number(t.split(dez === ',' ? '.' : ',').join('').replace(',', '.'));
  const gruppenOk = (teile) => teile.slice(1).every((g) => g.length === 3) && teile[0].length >= 1 && teile[0].length <= 3;
  if (!punkte && !kommas) return { leer: false, werte: [vz * Number(s)], trenner: null, beleg: null };
  if (punkte && kommas) {
    const dez = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const tausend = dez === ',' ? '.' : ',';
    const [ganz, nach] = [s.slice(0, s.lastIndexOf(dez)), s.slice(s.lastIndexOf(dez) + 1)];
    if (ganz.includes(dez) || !gruppenOk(ganz.split(tausend)) || !nach) return { leer: false, werte: [] };
    return { leer: false, werte: [wert(s, dez)], trenner: dez, beleg: dez };
  }
  const t = punkte ? '.' : ',';
  const teile = s.split(t);
  if (teile.length > 2) {
    if (!gruppenOk(teile)) return { leer: false, werte: [] };
    return { leer: false, werte: [vz * Number(teile.join(''))], trenner: t, beleg: t === '.' ? ',' : '.' };
  }
  const [vor, nach] = teile;
  if (nach.length !== 3 || /^0+$/.test(vor)) return { leer: false, werte: [wert(s, t)], trenner: t, beleg: t };
  return { leer: false, werte: [vz * Number(vor + nach), wert(s, t)], trenner: t, beleg: null };
}

// Belegte Dezimaltrenner aller Zahlen -> ',' | '.' | null (keiner belegt) | 'widerspruch'
function pfFormat(zahlen) {
  const belegt = new Set(zahlen.filter((z) => z && z.beleg).map((z) => z.beleg));
  if (belegt.size > 1) return 'widerspruch';
  return belegt.size ? [...belegt][0] : null;
}

// Zahl mit bekanntem Format -> Lesarten (mehrdeutige werden aufgeloest, wenn das Format feststeht)
function pfLesarten(z, format) {
  if (!z || z.leer || !z.werte.length) return [];
  if (z.werte.length === 1) return z.werte;
  if (format === ',' || format === '.') return [format === z.trenner ? z.werte[1] : z.werte[0]];
  return z.werte;
}

// Preiseinheit wie gedruckt -> Zahl: Ziffern ("je 100", "/1000"), C oder hundert -> 100, Tausend -> 1000, sonst 1 (leer,
// "je Stueck", "je m" - "m" ist Meter, nicht tausend). Passt die Zahl nicht zum Positionsbetrag, meldet das die Rechenprobe.
function pfPreiseinheit(roh) {
  const t = pfText(roh).toLowerCase();
  if (!t) return 1;
  const m = t.replace(/[.\s]/g, '').match(/\d+/);
  if (m && Number(m[0]) > 0) return Number(m[0]);
  if (/(^|[^a-z])(c|hundert)([^a-z]|$)/.test(t)) return 100;
  if (/(^|[^a-z])(tsd|tausend|mille)([^a-z]|$)/.test(t)) return 1000;
  return 1;
}

function pfNahe(a, b) {
  return Math.abs(a - b) <= Math.max(0.015, 0.002 * Math.abs(b));
}

function pfRund(x) {
  return Math.round(x * 1e6) / 1e6;
}

// Firmenname -> Vergleichsform (klein, ohne Umlaute, Rechtsform und Satzzeichen)
function pfName(s) {
  return pfText(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/e\.\s*k\./g, 'ek').replace(/[^a-z0-9]+/g, ' ').split(' ')
    .filter((w) => w && !PF_RECHTSFORMEN.includes(w)).join('');
}

function pfDice(a, b) {
  const bi = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) || 0) + 1); return m; };
  const x = bi(a); const y = bi(b);
  let gemein = 0;
  for (const [k, n] of x) gemein += Math.min(n, y.get(k) || 0);
  const summe = Math.max(0, a.length - 1) + Math.max(0, b.length - 1);
  return summe ? (2 * gemein) / summe : 0;
}

// Ist der Kunde derselbe Betrieb wie der Empfaenger? (gleich, enthalten ab 6 Zeichen oder Bigramm-Aehnlichkeit >= 0,8)
function pfGleicheFirma(a, b) {
  const x = pfName(a); const y = pfName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x))) return true;
  return pfDice(x, y) >= 0.8;
}

function pfSchluessel(s) {
  return pfText(s).toUpperCase().replace(/\s+/g, '');
}

// Preis fuer einen Grund: 2 Nachkommastellen, mehr nur wenn noetig (hoechstens 4), Dezimalkomma
function pfPreisText(x) {
  const r = Math.round(x * 10000) / 10000;
  return (Math.abs(r * 100 - Math.round(r * 100)) < 1e-6 ? r.toFixed(2) : String(r)).replace('.', ',');
}

function pfGanzzahl(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

// Eine Position nachrechnen -> { norm (fuer ergZeilen), gruende, pruefen, betrag (fuer die Belegsumme) | null }
function pfPosition(p, format) {
  const gruende = [];
  let pruefen = false;
  const mZ = pfZahl(p.menge); const pZ = pfZahl(p.einzelpreis); const gZ = pfZahl(p.gesamtpreis); const rZ = pfZahl(p.rabatt);
  let mL = pfLesarten(mZ, format); const pL = pfLesarten(pZ, format); const gL = pfLesarten(gZ, format);
  // Stueckzahlen sind ganz: "2.500 Stk" kann nicht 2,5 Stueck sein
  if (mL.length > 1 && pfEinheit(p.einheit) === 'Stk' && mL.filter(Number.isInteger).length === 1) mL = mL.filter(Number.isInteger);
  const rL = rZ.leer ? [0] : pfLesarten(rZ, format);
  const pe = pfPreiseinheit(p.preiseinheit);
  if (!mZ.leer && !mL.length) { pruefen = true; gruende.push('Menge nicht lesbar (' + pfText(p.menge) + ')'); }
  let preisText = '';
  if (!pZ.leer && !pL.length) {
    // Preistext ohne Ziffern ('lt. RV', 'nach Vereinbarung') heisst: kein Preis im Beleg - wie ein fehlender Preis
    if (/\d/.test(pfText(p.einzelpreis))) { pruefen = true; gruende.push('Preis nicht lesbar (' + pfText(p.einzelpreis) + ')'); }
    else preisText = pfText(p.einzelpreis);
  }
  let menge = mL.length === 1 ? mL[0] : null;
  let preis = pL.length === 1 ? pL[0] : null;
  let betrag = gL.length === 1 ? gL[0] : null;
  if (mL.length && pL.length && gL.length && rL.length && pe !== null) {
    const treffer = (einheit) => {
      const t = [];
      for (const m of mL) for (const pr of pL) for (const g of gL) for (const r of rL) {
        if (pfNahe(m * pr / einheit * (1 - r / 100), g)) t.push({ m, pr, g });
      }
      return t;
    };
    const t = treffer(pe);
    const arten = new Set(t.map((x) => x.m + '|' + x.pr));
    if (arten.size === 1) {
      ({ m: menge, pr: preis, g: betrag } = t[0]);
    } else if (arten.size > 1) {
      pruefen = true; gruende.push('Zahlen mehrdeutig, auch mit dem Positionsbetrag');
    } else {
      pruefen = true;
      const andere = [1, 10, 100, 1000].filter((e) => e !== pe && treffer(e).length);
      gruende.push(andere.length
        ? 'Preiseinheit unklar - der Positionsbetrag passt nur zu Preis je ' + andere[0]
        : 'Menge x Preis passt nicht zum Positionsbetrag (' + pfText(p.gesamtpreis) + ')');
    }
  } else {
    const mehr = [[mL, p.menge], [pL, p.einzelpreis], [gL, p.gesamtpreis]].filter(([l]) => l.length > 1).map(([, r]) => pfText(r));
    if (mehr.length) { pruefen = true; gruende.push('Zahl mehrdeutig (' + mehr.join(', ') + ')'); }
  }
  if (betrag === null && menge !== null && preis !== null && pe !== null && rL.length === 1 && gZ.leer) {
    betrag = menge * preis / pe * (1 - rL[0] / 100);
  }
  const einzel = preis !== null && pe ? pfRund(preis / pe) : null;
  if (pe && pe !== 1 && einzel !== null && !pruefen) gruende.push('Preis je ' + pe + ' umgerechnet (' + pfText(p.einzelpreis) + ')');
  if (preisText) gruende.push('Preis laut Beleg ' + preisText);
  return {
    norm: { artikelnummer: p.artikelnummer, bezeichnung: p.bezeichnung, menge, einheit: pfEinheit(p.einheit),
      einzelpreis: einzel, sicher: p.sicher, grund: p.grund },
    gruende, pruefen, betrag,
  };
}

// Belegweite Pruefungen -> Liste der Hinweise (leer = nichts zu melden)
function pfHinweise(e, pos, k, format) {
  const unvoll = [];
  const hinweise = [];
  if (k.antwort_ok === false) unvoll.push('KI-Antwort unvollständig oder ungültig');
  const n = pos.length;
  if (!pfGanzzahl(e.anzahl_positionen)) unvoll.push('Zahl der Positionen nicht gemeldet');
  else if (e.anzahl_positionen !== n) unvoll.push('der Beleg nennt ' + e.anzahl_positionen + ' Positionen, übertragen ' + n);
  const seitenDatei = pfGanzzahl(k.seiten) && k.seiten > 0 ? k.seiten : null;
  if (!pfGanzzahl(e.seiten)) unvoll.push('Seitenzahl nicht gemeldet');
  else if (seitenDatei && e.seiten < seitenDatei) unvoll.push('gelesen ' + e.seiten + ' von ' + seitenDatei + ' Seiten');
  if (pfGanzzahl(e.seiten_laut_beleg) && seitenDatei && e.seiten_laut_beleg > seitenDatei) {
    unvoll.push('der Beleg nennt ' + e.seiten_laut_beleg + ' Seiten, die Datei hat ' + seitenDatei);
  }
  if (pfGanzzahl(k.bilder) && seitenDatei && k.bilder < seitenDatei) unvoll.push(k.bilder + ' Bilder für ' + seitenDatei + ' Seiten');
  if (format === 'widerspruch') unvoll.push('Zahlenformat widersprüchlich');
  const sZ = pfZahl(e.belegsumme);
  if (!sZ.leer) {
    const sL = pfLesarten(sZ, format);
    const betraege = pos.map((p) => p.betrag);
    if (!sL.length) unvoll.push('Belegsumme nicht lesbar (' + pfText(e.belegsumme) + ')');
    else if (betraege.some((b) => b === null) || !n) unvoll.push('Belegsumme nicht prüfbar');
    else {
      const summe = betraege.reduce((a, b) => a + b, 0);
      if (!sL.some((s) => pfNahe(summe, s))) {
        unvoll.push('Belegsumme ' + pfText(e.belegsumme) + ' weicht von der Summe der Positionen ' + summe.toFixed(2).replace('.', ',') + ' ab');
      }
    }
  }
  if (!n && k.antwort_ok !== false) unvoll.push('keine Position erkannt');
  if (unvoll.length) hinweise.push(PF_UNVOLLSTAENDIG + ' - ' + unvoll.join('; '));
  if (!pfGanzzahl(e.anzahl_bestellungen)) {
    if (!unvoll.length) hinweise.push(PF_UNVOLLSTAENDIG + ' - Zahl der Bestellungen nicht gemeldet');
  } else if (e.anzahl_bestellungen > 1) {
    hinweise.push('Mehrere Bestellungen in einer Datei (' + e.anzahl_bestellungen + ') - bitte einzeln erfassen');
  }
  const kunde = pfText(e.kunde);
  if (!pfText(k.empfaenger)) hinweise.push('Kunde nicht prüfbar - Empfänger nicht angegeben');
  else if (!kunde) hinweise.push('Kunde fehlt');
  else if (pfGleicheFirma(kunde, k.empfaenger)) hinweise.push('Kunde unklar - erfasst ist der Empfänger ' + pfText(k.empfaenger));
  return hinweise;
}

// Erfassung, Artikelliste, Kontext ({ empfaenger, seiten, bilder, antwort_ok }) und ergZeilen -> Zeilen der Tabelle
function pfZeilen(e, liste, kontext, zeilenBauen) {
  const k = kontext || {};
  const erf = e && typeof e === 'object' && !Array.isArray(e) ? e : {};
  const roh = Array.isArray(erf.positionen) ? erf.positionen.filter((p) => p && typeof p === 'object' && !Array.isArray(p)) : [];
  const zahlen = [];
  roh.forEach((p) => ['menge', 'einzelpreis', 'gesamtpreis', 'rabatt'].forEach((f) => zahlen.push(pfZahl(p[f]))));
  zahlen.push(pfZahl(erf.belegsumme));
  const format = pfFormat(zahlen);
  const pos = roh.map((p) => pfPosition(p, format === 'widerspruch' ? null : format));
  PF_LUECKEN.forEach(([f, name, artikel]) => {
    const hat = roh.map((p) => /\d/.test(pfText(p[f])));
    if (!hat.some(Boolean)) return;
    hat.forEach((h, i) => {
      if (h) return;
      pos[i].pruefen = true;
      pos[i].gruende.push(name + ' fehlt - andere Positionen im Beleg haben ' + artikel + ' ' + name);
    });
  });
  // Menge gleich Positionsnummer (seit 14.12.2026, Block 1c, ohne das Modell): in der Demo-Bestellung setzte das Modell bei
  // gleicher Anfrage 5 von 36 Mal die Positionsnummer neben einer Packungsangabe als Menge ein. Gerechnet auf den gespeicherten
  // Antworten von Block 1b: fing 5 von 5 (Pruefstand 2 von 2), schickte 0 richtige Positionen zusaetzlich nach PRUEFEN
  // (Beleg 2026-12-14_postfachabruf-1c-nachweis.md, Teil B). Menge nach der Normalisierung, Positionsnummer = Zeile.
  pos.forEach((p, i) => {
    if (p.norm.menge !== null && p.norm.menge === i + 1) { p.pruefen = true; p.gruende.push(PF_MENGE_POS); }
  });
  const hinweise = pfHinweise(erf, pos, k, format);
  const lst = liste && !Array.isArray(liste) && typeof liste === 'object' && Array.isArray(liste.artikel) ? liste : null;
  const kopfDaten = { kunde: erf.kunde, bestelldatum: erf.bestelldatum, wunschliefertermin: erf.wunschliefertermin };
  let zeilen;
  if (!lst) {
    const listeN = Array.isArray(liste) ? liste.map((a) => Object.assign({}, a, { einheit: pfEinheit(a.einheit) })) : liste;
    zeilen = zeilenBauen(Object.assign({}, kopfDaten, { positionen: pos.map((p) => p.norm) }), listeN);
  } else if (lst.meldung) {
    hinweise.push(lst.meldung);
    zeilen = zeilenBauen(Object.assign({}, kopfDaten, { positionen: pos.map((p) => p.norm) }), null);
  } else {
    // je Position wie ergZeilen mit einer Liste aus genau dem Artikel, den ergZeilen finden wuerde (letzter mit der Nummer)
    const katalog = new Map();
    for (const a of lst.artikel) katalog.set(pfSchluessel(a.artikelnummer), a);
    const doppelt = new Map((lst.doppelt || []).map((d) => [pfSchluessel(d.artikelnummer), d]));
    const mitEinheit = !!(lst.spalten && lst.spalten.einheit);
    const mitPreis = !!(lst.spalten && lst.spalten.preis);
    const gleicheEinheit = (a, b) => pfEinheit(a).toLowerCase().replace(/[.\s]/g, '') === pfEinheit(b).toLowerCase().replace(/[.\s]/g, '');
    zeilen = zeilenBauen(Object.assign({}, kopfDaten, { positionen: [] }), null).slice(0, 3);
    pos.forEach((p, i) => {
      const schluessel = pfSchluessel(p.norm.artikelnummer);
      const a = schluessel ? katalog.get(schluessel) : undefined;
      const einzeln = a ? [{ artikelnummer: a.artikelnummer, einheit: pfEinheit(mitEinheit ? a.einheit : p.norm.einheit) }] : [];
      const z = Object.assign({}, zeilenBauen(Object.assign({}, kopfDaten, { positionen: [p.norm] }), einzeln)[3], { A: i + 1 });
      zeilen.push(z);
      if (!a) return;
      const d = doppelt.get(schluessel);
      if (d) {
        p.pruefen = true;
        p.gruende.push('Artikelnummer mehrfach in der Artikelliste mit unterschiedlichen Angaben (Zeilen ' + d.zeilen.join(', ') + ')');
      } else if (mitPreis && a.preis !== null && a.preis !== undefined && p.norm.einzelpreis !== null &&
        (!mitEinheit || gleicheEinheit(a.einheit, p.norm.einheit)) &&
        Math.abs(p.norm.einzelpreis - a.preis) > 0.005 + 0.001 * Math.abs(a.preis)) {
        p.pruefen = true;
        p.gruende.push('Preis ' + pfPreisText(p.norm.einzelpreis) + ' weicht von der Artikelliste ab (' + pfPreisText(a.preis) + ')');
      }
    });
  }
  if (lst && lst.info) zeilen[0] = Object.assign({}, zeilen[0], { I: lst.info });
  pos.forEach((p, i) => {
    const z = zeilen[3 + i];
    if (!z || !p.gruende.length) return;
    if (p.pruefen) z.G = 'PRÜFEN';
    z.H = [...new Set([...p.gruende, ...String(z.H || '').split('; ')].filter(Boolean))].join('; ');
  });
  if (hinweise.length) {
    zeilen[0] = Object.assign({}, zeilen[0], { G: 'Hinweis', H: hinweise.join(' | ') });
    if (zeilen.length === 3) zeilen.push({ A: 1, B: '', C: '', D: '', E: '', F: '', G: 'PRÜFEN', H: hinweise.join(' | ') });
    for (let i = 3; i < zeilen.length; i++) {
      zeilen[i] = Object.assign({}, zeilen[i], { G: 'PRÜFEN',
        H: [...new Set(['Beleg prüfen, siehe Hinweis oben', ...String(zeilen[i].H || '').split('; ')].filter(Boolean))].join('; ') });
    }
  }
  return zeilen;
}

// Meldung statt Ergebnis (Beleg nicht lesbar) -> Zeilen der Tabelle: Kopf mit Hinweis, eine Zeile PRUEFEN
function pfMeldungZeilen(meldung) {
  const m = pfText(meldung) || 'Beleg nicht lesbar';
  return [
    { A: 'Kunde', B: '', C: 'Bestelldatum', D: '', E: 'Wunschliefertermin', F: '', G: 'Hinweis', H: m },
    { A: '', B: '', C: '', D: '', E: '', F: '', G: '', H: '' },
    { A: 'Pos', B: 'Artikelnummer', C: 'Bezeichnung', D: 'Menge', E: 'Einheit', F: 'Preis', G: 'Status', H: 'Grund' },
    { A: 1, B: '', C: '', D: '', E: '', F: '', G: 'PRÜFEN', H: m },
  ];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PF_STUECK, PF_UNVOLLSTAENDIG, PF_MENGE_POS, PF_LUECKEN, pfText, pfEinheit, pfZahl, pfFormat, pfLesarten, pfPreiseinheit,
    pfNahe, pfName, pfDice, pfGleicheFirma, pfSchluessel, pfPreisText, pfPosition, pfHinweise, pfZeilen, pfMeldungZeilen };
}
