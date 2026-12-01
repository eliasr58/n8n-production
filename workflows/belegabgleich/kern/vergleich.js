// Belegabgleich, Kernlogik: Bestellung und AB vergleichen - ausschliesslich im Code, mit Toleranzen als Parameter.
//
// Braucht betrag.js und arbeitstage.js (im Code-Node davor, unter Node per require).
// Status je Befund: GLEICH, ABWEICHUNG, HINWEIS (Text weicht ab, Zahlen stimmen - nie eine Abweichung), PRUEFEN (unklar
// oder nicht lesbar; nie als gleich gewertet). Felder wie in soll.csv: preis, menge, termin, zahlungsziel, incoterm,
// position (fehlt oder zusaetzlich), bestell_nr; dazu einheit und bezeichnung nur als HINWEIS.
// - preis: Abweichung erst bei MEHR als opt.preisPromille Tausendstel (5 = 0,5 %), Grenze inklusive.
// - termin: Abweichung erst bei MEHR als opt.terminArbeitstage Arbeitstagen im Bundesland opt.land, Grenze inklusive.
// - menge: exakt. zahlungsziel: nach Tagen und Skonto gelesen, nicht nach Wortlaut. incoterm: der Dreibuchstabencode.
// - Passt die Bestell-Nr. der AB zu keiner Bestellung: Warnung, ein Befund bestell_nr, kein Positionsvergleich.
// - Eine Position, die Claude unsicher nennt, ist nie GLEICH: jedes GLEICH wird PRUEFEN.
// - Bezeichnung: gleich nach Kleinschreibung und Leerraum; ist der Text der AB (mindestens 12 Zeichen) der Anfang des
//   Texts der Bestellung, ist er gekuerzt (HINWEIS ohne Claude); sonst HINWEIS mit dem Urteil der zweiten
//   Claude-Anfrage, ohne Urteil "kein Hinweis". Ein in der AB ergaenzter Text ist nicht gekuerzt, sondern anders.
// Befund: { pos, feld, soll, ist, status, grund, csv } - csv: gehoert in abweichungen.csv, wenn nicht GLEICH/HINWEIS.

if (typeof btUeber === 'undefined' && typeof require === 'function') {
  var { btUeber, btProzent, btText, btKurz, btVergleich } = require('./betrag.js');
  var { atAbstand, atDeutsch } = require('./arbeitstage.js');
}

var VG_GLEICH = 'GLEICH';
var VG_ABWEICHUNG = 'ABWEICHUNG';
var VG_HINWEIS = 'HINWEIS';
var VG_PRUEFEN = 'PRÜFEN';
var VG_CSV = ['preis', 'menge', 'termin', 'zahlungsziel', 'incoterm', 'position', 'bestell_nr'];
var VG_INCOTERMS = ['EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'];
var VG_EINHEITEN = {
  stk: ['stk', 'stück', 'stueck', 'st', 'stck', 'pcs', 'pc', 'piece', 'pieces'],
  pkg: ['pkg', 'pack', 'packung', 'pk', 'pck', 'box', 'paket'],
  rolle: ['rolle', 'rollen', 'roll', 'rolls', 'rl'],
  m: ['m', 'meter', 'mtr'],
};

function vgT(s) {
  return String(s ?? '').trim();
}

function vgEinheit(e) {
  const x = vgT(e).toLowerCase().replace(/[.\s]/g, '');
  for (const [k, l] of Object.entries(VG_EINHEITEN)) if (l.includes(x)) return k;
  return x;
}

function vgIncoterm(text) {
  const m = new RegExp('\\b(' + VG_INCOTERMS.join('|') + ')\\b').exec(vgT(text).toUpperCase());
  return m ? m[1] : '';
}

// Zahlungsziel -> { netto, skonto: [[tage, prozent]] } oder null. Teile getrennt an ",", ";", "/", "oder", "or"; ein Teil
// mit Tagen und Prozent ist Skonto, ein Teil nur mit Tagen ist netto. Zwei verschiedene Nettofristen -> null.
function vgZahlungsziel(text) {
  const t = vgT(text).toLowerCase();
  if (!t) return null;
  let netto = null;
  const skonto = new Map();
  for (const teil of t.split(/,|;|\/|\boder\b|\bor\b/)) {
    const tage = /(\d+)\s*(?:tage|tagen|tg|days?)\b/.exec(teil);
    if (!tage) continue;
    const pr = /(\d+(?:[.,]\d+)?)\s*%/.exec(teil);
    const n = Number(tage[1]);
    if (pr) skonto.set(n + '|' + pr[1].replace('.', ','), [n, pr[1].replace('.', ',')]);
    else if (netto === null || netto === n) netto = n;
    else return null;
  }
  if (netto === null && skonto.size === 0) return null;
  return { netto, skonto: [...skonto.values()].sort((a, b) => a[0] - b[0]) };
}

// -> Wortlaut wie in der Bestellung: "14 Tage 2 % Skonto, 30 Tage netto"
function vgZzText(z) {
  return [...z.skonto.map(([t, p]) => t + ' Tage ' + p + ' % Skonto'), ...(z.netto === null ? [] : [z.netto + ' Tage netto'])].join(', ');
}

function vgBez(s) {
  return vgT(s).toLowerCase().replace(/\s+/g, ' ');
}

// Bezeichnung der Bestellung, Bezeichnung der AB -> 'gleich' | 'gekuerzt' (AB kuerzer) | 'anders'
function vgBezArt(bestellung, ab) {
  const x = vgBez(bestellung);
  const y = vgBez(ab);
  if (x === y) return 'gleich';
  return y.length >= 12 && y.length < x.length && x.startsWith(y) ? 'gekuerzt' : 'anders';
}

// Paare fuer die zweite Claude-Anfrage: nur Bezeichnungen, die nach der Zuordnung "anders" sind; Schluessel = Index
function vgHinweisPaare(zuo) {
  return (zuo ? zuo.paare : []).map((p, i) => ({ schluessel: String(i), bestellung: p.b.bezeichnung, ab: p.a.bezeichnung }))
    .filter((x) => vgBezArt(x.bestellung, x.ab) === 'anders');
}

function vgNachkomma(text) {
  const m = /,(\d+)$/.exec(vgT(text));
  return m ? m[1].length : 0;
}

function vgBefund(pos, feld, soll, ist, status, grund) {
  return { pos, feld, soll, ist, status, grund, csv: VG_CSV.includes(feld) && (status === VG_ABWEICHUNG || status === VG_PRUEFEN) };
}

function vgPreis(b, a, opt) {
  const soll = b.preis_text;
  if (!a.preis) return vgBefund(b.pos, 'preis', soll, '', VG_PRUEFEN, 'Preis in der AB nicht bestimmbar');
  const ist = btText(a.preis, Math.max(2, vgNachkomma(soll)));
  const proz = btProzent(b.preis, a.preis);
  if (btVergleich(b.preis, a.preis) === 0) return vgBefund(b.pos, 'preis', soll, ist, VG_GLEICH, '');
  if (btUeber(b.preis, a.preis, opt.preisPromille)) return vgBefund(b.pos, 'preis', soll, ist, VG_ABWEICHUNG, 'Preis ' + proz + ' (Toleranz ' + btKurz({ z: BigInt(opt.preisPromille), n: 10n }) + ' %)');
  return vgBefund(b.pos, 'preis', soll, ist, VG_GLEICH, 'Preis ' + proz + ', innerhalb der Toleranz');
}

function vgMenge(b, a) {
  if (!a.menge) return vgBefund(b.pos, 'menge', b.menge_text, '', VG_PRUEFEN, 'Menge in der AB fehlt');
  const ist = btKurz(a.menge);
  const c = btVergleich(a.menge, b.menge);
  if (c === 0) return vgBefund(b.pos, 'menge', b.menge_text, ist, VG_GLEICH, '');
  return vgBefund(b.pos, 'menge', b.menge_text, ist, VG_ABWEICHUNG, c < 0 ? 'AB bestätigt weniger' : 'AB bestätigt mehr');
}

function vgTermin(b, a, opt) {
  if (!a.termin_text) return vgBefund(b.pos, 'termin', b.termin_text, '', VG_PRUEFEN, 'Liefertermin in der AB fehlt');
  if (!a.termin) return vgBefund(b.pos, 'termin', b.termin_text, a.termin_text, VG_PRUEFEN, 'Liefertermin nicht lesbar');
  const ist = atDeutsch(a.termin);
  if (a.termin === b.termin) return vgBefund(b.pos, 'termin', b.termin_text, ist, VG_GLEICH, '');
  const n = atAbstand(b.termin, a.termin, opt.land);
  const richtung = a.termin > b.termin ? 'später' : 'früher';
  const text = 'Termin ' + n + ' Arbeitstag' + (n === 1 ? '' : 'e') + ' ' + richtung;
  if (n > opt.terminArbeitstage) return vgBefund(b.pos, 'termin', b.termin_text, ist, VG_ABWEICHUNG, text + ' (Toleranz ' + opt.terminArbeitstage + ', ' + opt.land + ')');
  return vgBefund(b.pos, 'termin', b.termin_text, ist, VG_GLEICH, text + ', innerhalb der Toleranz');
}

var VG_URTEIL = { identisch: 'dieselbe Ausführung', wahrscheinlich: 'wahrscheinlich dieselbe Ausführung', abweichung: 'andere Ausführung' };

function vgBezeichnung(b, a, hinweis) {
  const art = vgBezArt(b.bezeichnung, a.bezeichnung);
  if (art === 'gleich') return vgBefund(b.pos, 'bezeichnung', b.bezeichnung, a.bezeichnung, VG_GLEICH, '');
  if (art === 'gekuerzt') return vgBefund(b.pos, 'bezeichnung', b.bezeichnung, a.bezeichnung, VG_HINWEIS, 'Bezeichnung gekürzt');
  const grund = hinweis ? 'Bezeichnung anders; Claude: ' + VG_URTEIL[hinweis.urteil] + (hinweis.satz ? ' - ' + hinweis.satz : '') : 'Bezeichnung anders, kein Hinweis';
  return vgBefund(b.pos, 'bezeichnung', b.bezeichnung, a.bezeichnung, VG_HINWEIS, grund);
}

function vgEinheitBefund(b, a) {
  if (vgEinheit(b.einheit) === vgEinheit(a.einheit)) return vgBefund(b.pos, 'einheit', b.einheit, a.einheit, VG_GLEICH, '');
  return vgBefund(b.pos, 'einheit', b.einheit, a.einheit, VG_HINWEIS, 'Einheit anders bezeichnet oder anders');
}

function vgPaar(b, a, hinweis, opt) {
  const f = [vgMenge(b, a), vgPreis(b, a, opt), vgTermin(b, a, opt), vgEinheitBefund(b, a), vgBezeichnung(b, a, hinweis)];
  if (!a.sicher) {
    for (const x of f) {
      if (x.status !== VG_GLEICH) continue;
      x.status = VG_PRUEFEN;
      x.csv = VG_CSV.includes(x.feld);
      x.grund = ['unsicher erfasst' + (a.grund ? ' (' + a.grund + ')' : ''), x.grund].filter(Boolean).join('; ');
    }
  }
  const offen = f.filter((x) => x.status !== VG_GLEICH);
  if (offen.length) return offen;
  const notiz = f.map((x) => x.grund).filter(Boolean).join('; ');
  return [vgBefund(b.pos, 'position', b.artikelnummer, a.artikelnummer, VG_GLEICH, notiz || 'alle Felder gleich')];
}

function vgKopf(bestellung, ab) {
  const aus = [];
  const zb = vgZahlungsziel(bestellung.zahlungsziel);
  const za = vgZahlungsziel(ab.zahlungsziel);
  if (!ab.zahlungsziel) aus.push(vgBefund('', 'zahlungsziel', bestellung.zahlungsziel, '', VG_PRUEFEN, 'Zahlungsziel in der AB fehlt'));
  else if (!zb || !za) aus.push(vgBefund('', 'zahlungsziel', bestellung.zahlungsziel, ab.zahlungsziel, VG_PRUEFEN, 'Zahlungsziel nicht lesbar'));
  else if (vgZzText(zb) === vgZzText(za)) aus.push(vgBefund('', 'zahlungsziel', bestellung.zahlungsziel, vgZzText(za), VG_GLEICH, ''));
  else aus.push(vgBefund('', 'zahlungsziel', bestellung.zahlungsziel, vgZzText(za), VG_ABWEICHUNG, 'anderes Zahlungsziel'));
  const ib = vgIncoterm(bestellung.incoterm);
  const ia = vgIncoterm(ab.incoterm);
  if (!ia) aus.push(vgBefund('', 'incoterm', ib || bestellung.incoterm, ab.incoterm, VG_PRUEFEN, 'Incoterm in der AB fehlt oder unlesbar'));
  else if (ia === ib) aus.push(vgBefund('', 'incoterm', ib, ia, VG_GLEICH, ''));
  else aus.push(vgBefund('', 'incoterm', ib || bestellung.incoterm, ia, VG_ABWEICHUNG, 'anderer Incoterm'));
  return aus;
}

// bestellung: aus bsBestellungen (oder null, wenn die Bestell-Nr. der AB zu keiner passt); ab: aus abLesen;
// zuo: aus zuOrdnen; hinweise: aus anfHinweise; opt: { land, preisPromille, terminArbeitstage } -> { warnung, befunde }
function vgVergleich(bestellung, ab, zuo, hinweise, opt) {
  if (!bestellung) {
    const warnung = ab.bestell_nr ? 'Bestell-Nr. ' + ab.bestell_nr + ' passt zu keiner Bestellung - kein Positionsvergleich'
      : 'AB ohne Bestell-Nr. - kein Positionsvergleich';
    return { warnung, befunde: [vgBefund('', 'bestell_nr', '', ab.bestell_nr, ab.bestell_nr ? VG_ABWEICHUNG : VG_PRUEFEN, warnung)] };
  }
  const h = hinweise || {};
  const befunde = vgKopf(bestellung, ab);
  const nachPos = [];
  zuo.paare.forEach((p, i) => nachPos.push([p.b, vgPaar(p.b, p.a, Object.prototype.hasOwnProperty.call(h, String(i)) ? h[String(i)] : undefined, opt)]));
  for (const b of zuo.fehlt) nachPos.push([b, [vgBefund(b.pos, 'position', b.artikelnummer, '', VG_ABWEICHUNG, 'Position fehlt in der AB')]]);
  for (const u of zuo.unklar) nachPos.push([u.b, [vgBefund(u.b.pos, 'position', u.b.artikelnummer, u.a.artikelnummer, VG_PRUEFEN, 'Zuordnung unklar - ' + u.grund)]]);
  const reihe = bestellung.positionen;
  nachPos.sort((x, y) => reihe.indexOf(x[0]) - reihe.indexOf(y[0]));
  for (const [, l] of nachPos) befunde.push(...l);
  for (const a of zuo.zusatz) befunde.push(vgBefund('', 'position', '', a.artikelnummer, VG_ABWEICHUNG, 'Position zusätzlich in der AB'));
  return { warnung: '', befunde };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { VG_GLEICH, VG_ABWEICHUNG, VG_HINWEIS, VG_PRUEFEN, VG_CSV, vgEinheit, vgIncoterm, vgZahlungsziel, vgZzText,
    vgBezArt, vgHinweisPaare, vgPreis, vgMenge, vgTermin, vgBezeichnung, vgPaar, vgKopf, vgVergleich };
}
