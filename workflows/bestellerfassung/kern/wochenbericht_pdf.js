// Wochenbericht Bestellerfassung: erzeugt die HTML-Seite, aus der das PDF gedruckt wird (A4, eine Seite).
// Keine Abhaengigkeiten. Eingabe sind nur Zaehlwerte und die Firmenbezeichnung, keine Inhalte aus Bestellungen.
// Schrift: 'RAInter' bzw. 'Inter' muss dort installiert sein, wo gedruckt wird (Gewichte 400, 500, 600).
//
// renderWochenbericht(D) erwartet:
//   betrieb (Text), nr (Zahl), kw (Zahl), jahr (Zahl), zeitraum (Text, z. B. "7. bis 13. Dezember 2026"), erstellt (Text),
//   muster (true/false, optional), minuten_je_bestellung (Zahl, auch mit Nachkommastelle, oder null),
//   wochen: [[kw, bestellungen], ...] aelteste zuerst, letzte = Berichtswoche, hoechstens 8 werden gezeigt,
//   vorwoche: null oder {pos, ok, pruefen, nicht_lesbar, fehlgeschlagen, ohne_abschluss, sek},
//   pos, ok, pruefen, nicht_lesbar, fehlgeschlagen, ohne_abschluss (Zahlen), sek (Zahl oder null),
//   gruende: [[kategorie oder bezeichnung, anzahl], ...] absteigend. Eine Position kann mehrere Gruende haben:
//     jede Anzahl <= pruefen, Summe >= pruefen. Kategorie = Schluessel aus KATEGORIEN (z. B. 'nicht_in_liste'),
//     dann kommen Bezeichnung und Hinweissatz von hier. Unbekannte Texte werden als Bezeichnung gedruckt.
//     Gedruckt werden hoechstens vier Zeilen: bei mehr als vier Gruenden die drei haeufigsten und der Rest als eine Zeile.
//   beginn (Text, Datum), best_gesamt (Zahl), pos_gesamt (Zahl),
//   hinweise (optional): { "<bezeichnung>": "Satz mit {n} und {p}" }
'use strict';

const F = { PETROL: '#16405c', PETROL_HELL: '#9fc3d8', PETROL_TON: '#e7eef3', ORANGE: '#ee5d1a', INK: '#191a1e', GRAU: '#5f5f67', LINIE: '#e2e2e5', LINIE_STARK: '#d4d4d9' };
const LOGO = `<svg viewBox="0 0 72 64" fill="none"><circle cx="17" cy="32" r="8.5" fill="${F.ORANGE}"/><g fill="none" stroke="${F.PETROL}" stroke-width="5.4" stroke-linecap="round"><path d="M32 20.5a15 15 0 0 1 0 23"/><path d="M42.5 13a27 27 0 0 1 0 38"/><path d="M53 5.5a39 39 0 0 1 0 53"/></g></svg>`;
const HINWEISE = {
  'Artikelnummer nicht in der Artikelliste': '{n} der {p} Positionen auf PRÜFEN gehen auf Artikelnummern zurück, die nicht in Ihrer Artikelliste stehen. Mit einer ergänzten Artikelliste laufen solche Positionen künftig ohne Nacharbeit durch.',
  'Preis weicht von der Artikelliste ab': '{n} der {p} Positionen auf PRÜFEN haben einen anderen Preis als Ihre Artikelliste. Sind das vereinbarte Sonderpreise, lohnt sich ein Blick auf die Preise in der Artikelliste.',
  'Menge oder Einheit unklar': '{n} der {p} Positionen auf PRÜFEN hatten eine unklare Menge oder Einheit. Solche Positionen bleiben zur Kontrolle bei Ihnen, damit keine falsche Menge in den Auftrag gelangt.',
};

// Feste Pruefgrund-Kategorien des Kerns: [Bezeichnung im Bericht, Hinweissatz]. {n} = Anzahl, {p} = Positionen auf PRUEFEN.
const KATEGORIEN = {
  nicht_in_liste: ['Artikelnummer nicht in der Artikelliste', HINWEISE['Artikelnummer nicht in der Artikelliste']],
  einheit_abweichend: ['Einheit weicht von der Artikelliste ab', '{n} der {p} Positionen auf PRÜFEN nennen eine andere Einheit als Ihre Artikelliste, zum Beispiel Stück statt Karton. Bitte dort die Menge mit dem Beleg vergleichen.'],
  preis_abweichend: ['Preis weicht von der Artikelliste ab', HINWEISE['Preis weicht von der Artikelliste ab']],
  liste_doppelt: ['Artikel doppelt in der Artikelliste', '{n} der {p} Positionen auf PRÜFEN betreffen Artikelnummern, die in Ihrer Artikelliste mehrfach stehen. Ist die Liste bereinigt, laufen solche Positionen künftig ohne Nacharbeit durch.'],
  angabe_fehlt: ['Angabe fehlt in der Bestellung', 'Bei {n} der {p} Positionen auf PRÜFEN fehlt in der Bestellung eine Angabe wie Artikelnummer, Menge oder Einheit. Das lässt sich nur mit dem Besteller klären.'],
  luecke: ['Preis oder Menge fehlt', 'Bei {n} der {p} Positionen auf PRÜFEN fehlt ein Preis, eine Menge oder ein Betrag, den die übrigen Positionen derselben Bestellung haben. Bitte diese Stellen mit dem Beleg vergleichen.'],
  zahl_unklar: ['Zahl nicht eindeutig lesbar', 'Bei {n} der {p} Positionen auf PRÜFEN war eine Zahl im Beleg nicht eindeutig lesbar. Solche Positionen bleiben zur Kontrolle bei Ihnen, damit keine falsche Zahl in den Auftrag gelangt.'],
  preiseinheit_unklar: ['Preiseinheit unklar', 'Bei {n} der {p} Positionen auf PRÜFEN war nicht klar, ob der Preis je Stück oder je Verpackungseinheit gilt. Bitte dort den Betrag mit dem Beleg vergleichen.'],
  rechenprobe: ['Rechnung im Beleg geht nicht auf', 'Bei {n} der {p} Positionen auf PRÜFEN ergibt Menge mal Preis nicht den Betrag aus der Bestellung. Der Fehler steckt im Beleg oder in einer falsch gelesenen Zahl.'],
  modell_unsicher: ['Schlecht lesbare Stelle im Beleg', '{n} der {p} Positionen auf PRÜFEN stammen von Stellen, die im Beleg schlecht lesbar waren. Sie bleiben zur Kontrolle bei Ihnen.'],
  antwort_ungueltig: ['Position nicht sicher ausgelesen', '{n} der {p} Positionen auf PRÜFEN konnte das System nicht sicher auslesen. Sie bleiben zur Kontrolle bei Ihnen. Häuft sich das, prüft Röhrner Automation die Ursache.'],
  unvollstaendig: ['Beleg möglicherweise unvollständig', '{n} der {p} Positionen auf PRÜFEN stammen aus Belegen, die möglicherweise nicht vollständig gelesen wurden. Bitte dort die Zahl der Positionen mit dem Beleg vergleichen.'],
  mehrere_bestellungen: ['Mehrere Bestellungen in einer Datei', '{n} der {p} Positionen auf PRÜFEN stammen aus Dateien mit mehr als einer Bestellung. Einzeln eingereichte Bestellungen laufen ohne diese Rückfrage durch.'],
  kunde_unklar: ['Kunde nicht eindeutig', 'Bei {n} der {p} Positionen auf PRÜFEN war der Besteller nicht eindeutig zuzuordnen. Mit einer aktuellen Kundenliste gelingt die Zuordnung häufiger.'],
  liste_unbrauchbar: ['Artikelliste nicht verwendbar', '{n} der {p} Positionen auf PRÜFEN konnten nicht abgeglichen werden, weil die hochgeladene Artikelliste nicht verwendbar war. Bitte die Liste im vereinbarten Format hochladen.'],
  // seit 14.12.2026 (Block 1c, Doppellesung): Bezeichnung Wortlaut Elias (1d), Hinweissatz Entscheidung Claude (Live-Block)
  lesungen_uneinig: ['Zwei Lesungen stimmen nicht überein', '{n} der {p} Positionen auf PRÜFEN wurden in zwei Lesungen verschieden gelesen. Sie bleiben zur Kontrolle bei Ihnen; bitte dort den Wert am Beleg prüfen.'],
  // seit 14.12.2026 (Block 1d): Regel "Menge gleich Positionsnummer" mit eigenem Grund; Wortlaut Entscheidung Claude (Live-Block)
  menge_gleich_position: ['Menge gleich Positionsnummer', '{n} der {p} Positionen auf PRÜFEN haben als Menge genau ihre Positionsnummer. Das kann stimmen, wird aber gelegentlich falsch gelesen; bitte dort die Menge am Beleg prüfen.'],
  sonstige: ['Sonstiger Grund', '{n} der {p} Positionen auf PRÜFEN haben einen Grund, der in keine der festen Gruppen fällt. Sie bleiben zur Kontrolle bei Ihnen.'],
};

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const de = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const hm = (m0) => { const m = Math.round(m0); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const dez = (x) => String(x).replace('.', ',');
const vz = (v, txt) => (v > 0 ? '+' : v < 0 ? '−' : '±') + txt;
const fehlt = (v) => v === null || v === undefined;
const pct = (a, b) => { if (fehlt(a) || a === 0) return '–'; const v = Math.round((100 * (b - a)) / a); return vz(v, `${Math.abs(v)} %`); };
const diff = (a, b, einheit) => (fehlt(a) || fehlt(b) ? '–' : vz(b - a, `${Math.abs(b - a)}` + (einheit ? ` ${einheit}` : '')));
const oder = (v, f) => (fehlt(v) ? '–' : f ? f(v) : v);
const f1 = (x) => x.toFixed(1);

function renderWochenbericht(D) {
  const minB = fehlt(D.minuten_je_bestellung) ? null : D.minuten_je_bestellung;
  const wochen = D.wochen.slice(-8);
  const best = wochen[wochen.length - 1][1];
  const vor = wochen.length > 1 ? wochen[wochen.length - 2][1] : null;
  const V = D.vorwoche || null;
  const { pos, ok, pruefen: pr } = D;
  const hinweise = Object.assign({}, HINWEISE, D.hinweise || {});
  const gruende = (D.gruende || []).filter((g) => g[1] > 0).map(([k, v]) => (Object.prototype.hasOwnProperty.call(KATEGORIEN, k) ? [KATEGORIEN[k][0], v, hinweise[KATEGORIEN[k][0]] || KATEGORIEN[k][1]] : [k, v, hinweise[k]]));
  if (ok + pr !== pos) throw new Error('Wochenbericht: ok + pruefen ist ungleich pos');
  const grSumme = gruende.reduce((s, g) => s + g[1], 0);
  if (grSumme < pr) throw new Error('Wochenbericht: Summe der Gruende ist kleiner als pruefen');
  if (gruende.some((g) => g[1] > pr)) throw new Error('Wochenbericht: ein Grund zaehlt mehr Positionen als pruefen');
  const mehrfach = grSumme > pr;
  const aAkt = pos ? Math.round((100 * ok) / pos) : null;
  const aVor = V && V.pos ? Math.round((100 * V.ok) / V.pos) : null;
  const mAkt = minB === null ? null : Math.round(best * minB);
  const mVor = minB === null || vor === null ? null : Math.round(vor * minB);
  const g = (k) => (V ? V[k] : null);

  // Saeulen: immer acht Plaetze, feste Breite, kein Gitter, Wert auf jeder Saeule
  const W = 400, H = 380, x0 = 2, x1 = 398, y0 = 28, y1 = 336;
  const mx = Math.max(1, ...wochen.map((w) => w[1])) * 1.02;
  const band = (x1 - x0) / 8, bw = band * 0.62, leer = 8 - wochen.length;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bestellungen je Woche">`;
  wochen.forEach(([kw, v], i) => {
    const cx = x0 + band * (i + leer + 0.5), h = ((y1 - y0) * v) / mx, last = i === wochen.length - 1;
    if (v) s += `<rect x="${f1(cx - bw / 2)}" y="${f1(y1 - h)}" width="${f1(bw)}" height="${f1(h)}" fill="${last ? F.PETROL : F.PETROL_HELL}"/>`;
    s += `<text x="${f1(cx)}" y="${f1(y1 - h - 7)}" text-anchor="middle" class="${last ? 'sv akt' : 'sv'}">${de(v)}</text>`;
    s += `<text x="${f1(cx)}" y="${y1 + 19}" text-anchor="middle" class="${last ? 'sx akt' : 'sx'}">${esc(kw)}</text>`;
  });
  s += `<line x1="${x0}" x2="${x1}" y1="${y1}" y2="${y1}" stroke="${F.INK}" stroke-width="1"/><text x="${x0}" y="${y1 + 38}" class="sx">Kalenderwoche</text></svg>`;
  const einheitChart = wochen.length === 8 ? 'Anzahl vorerfasster Bestellungen, letzte acht Wochen' : wochen.length > 1 ? 'Anzahl vorerfasster Bestellungen seit Beginn' : 'Anzahl vorerfasster Bestellungen, erste Berichtswoche';

  const zeile = (label, a, b, ver, klasse) => `<tr class="${klasse || ''}"><td>${label}</td><td class="z vw">${a}</td><td class="z akt">${b}</td><td class="z ver">${ver}</td></tr>`;
  const tab = [
    zeile('Bestellungen', oder(vor, de), de(best), pct(vor, best), 'haupt'),
    zeile('Positionen', oder(g('pos'), de), de(pos), pct(g('pos'), pos)),
    zeile('davon OK', oder(g('ok'), de), de(ok), pct(g('ok'), ok), 'ein'),
    zeile('davon PRÜFEN', oder(g('pruefen'), de), de(pr), pct(g('pruefen'), pr), 'ein'),
    zeile('Anteil ohne Nacharbeit', oder(aVor, (x) => `${x} %`), oder(aAkt, (x) => `${x} %`), diff(aVor, aAkt, 'Pkt.')),
    zeile('Zeit je Bestellung <span class="u">Sek.</span>', oder(g('sek')), oder(D.sek), diff(g('sek'), D.sek)),
    minB === null ? '' : zeile('Gesparte Tipparbeit<sup>1</sup> <span class="u">Std.</span>', oder(mVor, hm), hm(mAkt), mVor === null ? '–' : vz(mAkt - mVor, hm(Math.abs(mAkt - mVor))), 'haupt'),
    '<tr class="gruppe"><td colspan="4">Nicht verarbeitet</td></tr>',
    zeile('Beleg nicht lesbar', oder(g('nicht_lesbar'), de), de(D.nicht_lesbar), diff(g('nicht_lesbar'), D.nicht_lesbar)),
    zeile('Technischer Fehler', oder(g('fehlgeschlagen'), de), de(D.fehlgeschlagen), diff(g('fehlgeschlagen'), D.fehlgeschlagen)),
    zeile('Ohne Abschluss', oder(g('ohne_abschluss'), de), de(D.ohne_abschluss), diff(g('ohne_abschluss'), D.ohne_abschluss)),
  ].join('');

  let kontrolle, hinweis;
  if (pos === 0) {
    kontrolle = '<p class="einheit">In dieser Woche wurden keine Positionen gelesen.</p>';
    hinweis = 'In dieser Woche ist keine Bestellung eingegangen.';
  } else {
    const okb = (100 * ok) / pos;
    kontrolle = `<p class="einheit">Anteil an ${de(pos)} Positionen in dieser Woche</p>
    <div class="anteil"><i style="width:${f1(okb)}%;background:${F.PETROL}"></i>${pr ? `<i style="flex:1;background:${F.ORANGE}"></i>` : ''}</div>
    <div class="leg"><span style="--c:${F.PETROL}">OK ${de(ok)} · ${aAkt} %</span><span style="--c:${F.ORANGE}">PRÜFEN ${de(pr)} · ${100 - aAkt} %</span></div>`;
    if (pr) {
      // hoechstens vier Zeilen, damit die Seite nicht ueberlaeuft: die drei haeufigsten, der Rest zusammengefasst
      const zeilen = gruende.length > 4 ? [...gruende.slice(0, 3), ['Weitere Gründe', gruende.slice(3).reduce((s2, x) => s2 + x[1], 0)]] : gruende;
      const gmax = Math.max(...zeilen.map((x) => x[1]));
      kontrolle += `<p class="einheit zweite">${mehrfach ? 'Gründe für PRÜFEN · mehrere je Position möglich' : 'Positionen auf PRÜFEN nach Grund'}</p><table class="gr"><tbody>` +
        zeilen.map(([l, v]) => `<tr><td>${esc(l)}</td><td class="b"><i style="width:${f1((100 * v) / gmax)}%"></i></td><td class="z">${de(v)}</td></tr>`).join('') + '</tbody></table>';
      const [l0, n0, h0] = gruende[0];
      const vorlage = h0 || `{n} der {p} Positionen auf PRÜFEN haben denselben Grund: ${l0}.`;
      hinweis = vorlage.replace('{n}', de(n0)).replace('{p}', de(pr));
    } else {
      hinweis = 'Alle Positionen dieser Woche wurden ohne Nacharbeit übernommen.';
    }
  }
  if (D.nicht_lesbar) hinweis += D.nicht_lesbar === 1 ? ' Ein Beleg war nicht lesbar und wurde zurückgemeldet.' : ` ${de(D.nicht_lesbar)} Belege waren nicht lesbar und wurden zurückgemeldet.`;

  const nVor = vor !== null ? `Vorwoche ${de(vor)}` + (best && vor ? ` · ${pct(vor, best)}` : '') : 'Erste Berichtswoche';
  const nAnt = pos ? `${de(ok)} von ${de(pos)}` + (aVor !== null ? ` · Vorwoche ${aVor} %` : '') : 'Keine Positionen';
  const dritte = minB === null
    ? `<div><div class="w">${oder(D.sek)}${fehlt(D.sek) ? '' : '<small>Sek.</small>'}</div><div class="l">Zeit je Bestellung</div><div class="n">${fehlt(g('sek')) ? 'vom Eingang bis zur fertigen Liste' : `Vorwoche ${g('sek')} Sek.`}</div></div>`
    : `<div><div class="w">${hm(mAkt)}<small>Std.</small></div><div class="l">Tipparbeit gespart<sup>1</sup></div><div class="n">${mVor !== null ? `Vorwoche ${hm(mVor)} Std.` : `${de(best)} × ${dez(minB)} Minuten`}</div></div>`;
  const fussnote = minB === null ? '' : `<sup>1</sup> Schätzung: Bestellungen mal ${dez(minB)} Minuten je Bestellung nach Ihrer Angabe, in Stunden:Minuten.<br>`;
  const seitZeit = minB === null ? '' : `<tr><td>Gesparte Tipparbeit<sup>1</sup></td><td class="z">${hm(D.best_gesamt * minB)} Std.</td></tr>`;

  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Wochenbericht Bestellerfassung KW ${D.kw}/${D.jahr}</title>
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html { font-family: 'RAInter','Inter','Liberation Sans',sans-serif; color: ${F.INK}; font-size: 8.8pt; line-height: 1.45; font-feature-settings: 'tnum' 1, 'cv11' 1; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; width: 210mm; height: 297mm; padding: 13mm 18mm 11mm; display: flex; flex-direction: column; background: #fff; overflow: hidden; }
body > * { flex: none; }
.kopf { display: flex; justify-content: space-between; align-items: flex-end; padding-bottom: 3mm; border-bottom: 1.4pt solid ${F.PETROL}; }
.marke { display: flex; align-items: center; gap: 2.4mm; font-size: 11pt; font-weight: 600; letter-spacing: -0.01em; }
.marke svg { width: 7.6mm; height: auto; margin: 0; }
.meta { text-align: right; font-size: 7.4pt; color: ${F.GRAU}; line-height: 1.5; }
.meta b { color: ${F.INK}; font-weight: 600; }
.ober { font-size: 7.6pt; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: ${F.PETROL}; margin-top: 9mm; }
h1 { font-size: 22pt; line-height: 1.15; font-weight: 600; letter-spacing: -0.012em; margin: 2.5pt 0 2pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
h1.lang { font-size: 16pt; }
.zeitraum { font-size: 10.5pt; color: ${F.GRAU}; margin: 0; }
.band { display: grid; grid-template-columns: repeat(3, 1fr); margin-top: 8mm; border-top: 0.6pt solid ${F.INK}; border-bottom: 0.6pt solid ${F.LINIE_STARK}; }
.band > div { padding: 4.5mm 0 4.5mm 6mm; border-left: 0.6pt solid ${F.LINIE_STARK}; }
.band > div:first-child { padding-left: 0; border-left: 0; }
.band .w { font-size: 27pt; font-weight: 600; line-height: 1; letter-spacing: -0.02em; color: ${F.PETROL}; }
.band .w small { font-size: 12pt; font-weight: 600; letter-spacing: 0; margin-left: 2pt; }
.band .l { font-size: 9pt; font-weight: 600; margin-top: 5pt; }
.band .n { font-size: 7.8pt; color: ${F.GRAU}; margin-top: 1pt; }
.reihe { display: grid; grid-template-columns: 0.86fr 1.14fr; gap: 10mm; margin-top: 9mm; }
.reihe.gleich { grid-template-columns: 1fr 1fr; }
h2 { font-size: 7.6pt; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; margin: 0; padding-bottom: 2.2mm; border-bottom: 0.6pt solid ${F.INK}; }
.einheit { font-size: 7.8pt; color: ${F.GRAU}; margin: 2mm 0 0; }
.einheit.zweite { margin-top: 4.5mm; }
svg { display: block; width: 100%; height: auto; margin-top: 1mm; }
svg text { font-family: 'RAInter','Inter',sans-serif; font-feature-settings: 'tnum' 1; }
.sv { font-size: 13.4px; fill: ${F.GRAU}; } .sx { font-size: 12.8px; fill: ${F.GRAU}; }
.akt { fill: ${F.INK}; font-weight: 600; }
table { border-collapse: collapse; width: 100%; }
.kenn { table-layout: fixed; }
.kenn col.n { width: 17mm; } .kenn col.v { width: 20.5mm; }
.kenn th:last-child { padding-right: 0; }
.kenn th { white-space: nowrap; font-size: 7.2pt; font-weight: 500; color: ${F.GRAU}; text-align: right; padding: 2mm 2.5mm 1.6mm 0; vertical-align: bottom; line-height: 1.3; }
.kenn th.akt { color: ${F.INK}; font-weight: 600; }
.kenn td { padding: 1.2mm 2.5mm; border-top: 0.5pt solid ${F.LINIE}; white-space: nowrap; }
.kenn td:first-child, .kenn th:first-child { padding-left: 0; text-align: left; }
.kenn tr.ein td:first-child { padding-left: 3.5mm; color: #3b3c44; }
.kenn tr.haupt td { font-weight: 600; }
.kenn tr.gruppe td { border-top: 0.6pt solid ${F.INK}; font-size: 7.2pt; color: ${F.GRAU}; padding-top: 2.2mm; padding-bottom: 0.6mm; }
.kenn tr.gruppe + tr td { border-top: 0; }
.kenn tr:first-child td { border-top: 0; }
.kenn .u { font-size: 7.2pt; font-weight: 400; color: ${F.GRAU}; margin-left: 2pt; }
.z { text-align: right; white-space: nowrap; }
.kenn .vw { color: ${F.GRAU}; font-weight: 400 !important; }
.kenn td.akt, .kenn th.akt { background: ${F.PETROL_TON}; }
.kenn tr.gruppe td { background: none; }
.kenn .ver { color: ${F.GRAU}; font-weight: 400 !important; padding-right: 0; }
.kenn tbody tr:last-child td { border-bottom: 0.6pt solid ${F.INK}; }
sup { font-size: 6pt; line-height: 0; font-weight: 400; }
.anteil { display: flex; gap: 1.5pt; height: 6pt; margin: 3.2mm 0 1.8mm; }
.anteil i { display: block; }
.leg { display: flex; justify-content: space-between; font-size: 8.4pt; }
.leg span::before { content: ""; display: inline-block; width: 6pt; height: 6pt; margin-right: 4pt; background: var(--c); }
.gr { margin-top: 1.8mm; table-layout: fixed; }
.gr td { padding: 1.7mm 0; border-top: 0.5pt solid ${F.LINIE}; font-size: 8.5pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gr tr:last-child td { border-bottom: 0.5pt solid ${F.LINIE}; }
.gr td:first-child { white-space: normal; text-overflow: clip; line-height: 1.25; } /* seit 14.12.2026: lange Bezeichnung bricht um, statt abgeschnitten zu werden */
.gr td.b { width: 20mm; padding-left: 3mm; }
.gr td.b i { display: block; height: 5.5pt; background: ${F.ORANGE}; }
.gr td.z { width: 9mm; padding-left: 2mm; font-weight: 600; }
.text p { margin: 2.6mm 0 0; font-size: 9.2pt; line-height: 1.5; }
.seit { margin-top: 6mm; }
.seit table td { padding: 1.7mm 0; border-top: 0.5pt solid ${F.LINIE}; }
.seit table tr:first-child td { border-top: 0; }
.seit table tr:last-child td { border-bottom: 0.5pt solid ${F.LINIE}; }
.seit td.z { font-weight: 600; }
.fuss { margin-top: auto; padding-top: 3mm; border-top: 0.6pt solid ${F.INK}; font-size: 6.9pt; color: ${F.GRAU}; line-height: 1.5; display: grid; grid-template-columns: 1fr auto; gap: 10mm; }
.fuss .r { text-align: right; white-space: nowrap; }
</style></head><body>
<div class="kopf"><div class="marke">${LOGO}<span>Röhrner Automation</span></div><div class="meta"><b>Wochenbericht Nr. ${esc(D.nr)}</b> · KW ${esc(D.kw)}/${esc(D.jahr)}<br>${D.muster ? 'Muster mit erfundenen Zahlen · ' : ''}erstellt am ${esc(D.erstellt)}</div></div>

<div class="ober">Wochenbericht Bestellerfassung</div>
<h1${String(D.betrieb).length > 38 ? ' class="lang"' : ''}>${esc(D.betrieb)}</h1>
<p class="zeitraum">Kalenderwoche ${esc(D.kw)} · ${esc(D.zeitraum)}</p>

<div class="band">
  <div><div class="w">${de(best)}</div><div class="l">${best === 1 ? 'Bestellung' : 'Bestellungen'} vorerfasst</div>${D.postfach > 0 ? '<div class="n">davon über das Bestellpostfach: ' + de(D.postfach) + '</div>' : ''}<div class="n">${nVor}</div></div>
  <div><div class="w">${oder(aAkt)}${aAkt !== null ? '<small>%</small>' : ''}</div><div class="l">der Positionen ohne Nacharbeit</div><div class="n">${nAnt}</div></div>
  ${dritte}
</div>

<div class="reihe">
  <div><h2>Bestellungen je Woche</h2><p class="einheit">${einheitChart}</p>${s}</div>
  <div><h2>Die Woche im Vergleich</h2>
    <table class="kenn"><colgroup><col><col class="n"><col class="n"><col class="v"></colgroup><thead><tr><th></th><th>Vorwoche</th><th class="akt">Diese Woche</th><th>Veränderung</th></tr></thead><tbody>${tab}</tbody></table>
  </div>
</div>

<div class="reihe gleich">
  <div><h2>Positionen zur Kontrolle</h2>${kontrolle}</div>
  <div class="text"><h2>Hinweis zur Woche</h2><p>${esc(hinweis)}</p>
    <div class="seit"><h2>Seit Beginn am ${esc(D.beginn)}</h2><table>
      <tr><td>Bestellungen vorerfasst</td><td class="z">${de(D.best_gesamt)}</td></tr>
      <tr><td>Positionen gelesen</td><td class="z">${de(D.pos_gesamt)}</td></tr>
      ${seitZeit}
    </table></div>
  </div>
</div>

<div class="fuss"><div>${fussnote}Der Bericht enthält nur Zählwerte und keine Inhalte aus Bestellungen.<br>Bericht KW ${esc(D.kw)}/${esc(D.jahr)} · Seite 1 von 1</div><div class="r">Röhrner Automation · Inhaber Elias Röhrner<br><ANSCHRIFT> · 94501 Aldersbach<br>kontakt@roehrner.eu</div></div>
</body></html>`;
}

if (typeof module !== 'undefined') module.exports = { renderWochenbericht };
