const fs = require('fs'); const path = require('path');
const { chromium } = require('playwright');
const { renderWochenbericht } = require('./wochenbericht_pdf.js');
const N = { muster: true, betrieb: 'Muster Metallbau GmbH', nr: 8, kw: 50, jahr: 2026, zeitraum: '7. bis 13. Dezember 2026', erstellt: '14.12.2026, 07:00 Uhr', minuten_je_bestellung: 5,
  wochen: [[43,38],[44,44],[45,41],[46,52],[47,49],[48,55],[49,57],[50,64]],
  vorwoche: { pos: 371, ok: 330, pruefen: 41, nicht_lesbar: 0, fehlgeschlagen: 0, ohne_abschluss: 0, sek: 15 },
  pos: 412, ok: 375, pruefen: 37, nicht_lesbar: 1, fehlgeschlagen: 0, ohne_abschluss: 0, sek: 14,
  gruende: [['Artikelnummer nicht in der Artikelliste',15],['Preis weicht von der Artikelliste ab',11],['Menge oder Einheit unklar',7],['Sonstige Gründe',4]],
  beginn: '19.10.2026', best_gesamt: 400, pos_gesamt: 2584 };
const F = {
  'normal': N,
  'erste-woche': { ...N, nr: 1, kw: 43, zeitraum: '19. bis 25. Oktober 2026', erstellt: '26.10.2026, 07:00 Uhr', wochen: [[43,38]], vorwoche: null, pos: 236, ok: 198, pruefen: 38, nicht_lesbar: 2, sek: 16, gruende: [['Artikelnummer nicht in der Artikelliste',21],['Preis weicht von der Artikelliste ab',9],['Menge oder Einheit unklar',8]], best_gesamt: 38, pos_gesamt: 236 },
  'leere-woche': { ...N, nr: 11, kw: 53, zeitraum: '28. Dezember 2026 bis 3. Januar 2027', erstellt: '04.01.2027, 07:00 Uhr', wochen: [[46,52],[47,49],[48,55],[49,57],[50,64],[51,61],[52,12],[53,0]], vorwoche: { pos: 70, ok: 70, pruefen: 0, nicht_lesbar: 0, fehlgeschlagen: 0, ohne_abschluss: 0, sek: 13 }, pos: 0, ok: 0, pruefen: 0, nicht_lesbar: 0, sek: null, gruende: [], best_gesamt: 473, pos_gesamt: 3050 },
  'ohne-pruefen': { ...N, pos: 412, ok: 412, pruefen: 0, nicht_lesbar: 0, gruende: [] },
  'ohne-minuten': { ...N, muster: false, minuten_je_bestellung: null },
  'langer-name-grosse-zahlen': { ...N, muster: false, betrieb: 'Müller & Söhne Präzisionsteile und Oberflächentechnik GmbH & Co. KG <Werk 2>', wochen: [[43,1380],[44,1444],[45,1410],[46,1520],[47,1490],[48,1550],[49,1570],[50,1640]], vorwoche: { pos: 13710, ok: 13300, pruefen: 410, nicht_lesbar: 12, fehlgeschlagen: 3, ohne_abschluss: 1, sek: 115 }, pos: 14120, ok: 13750, pruefen: 370, nicht_lesbar: 11, fehlgeschlagen: 2, ohne_abschluss: 0, sek: 104, gruende: [['Ein sehr langer unbekannter Prüfgrund, der nicht in der Liste der Hinweise steht und abgeschnitten werden muss',150],['Preis weicht von der Artikelliste ab',110],['Menge oder Einheit unklar',70],['Sonstige Gründe',40]], best_gesamt: 12004, pos_gesamt: 104584 },
  'mehrere-gruende': { ...N, muster: false, pos: 412, ok: 375, pruefen: 37, gruende: [['nicht_in_liste',21],['preis_abweichend',14],['rechenprobe',9],['zahl_unklar',6],['kunde_unklar',3],['sonstige',1]] },
  'kommaminuten': { ...N, muster: false, minuten_je_bestellung: 2.5, wochen: [[49,57],[50,63]] },
};
const KATS = ['nicht_in_liste','einheit_abweichend','preis_abweichend','liste_doppelt','angabe_fehlt','luecke','zahl_unklar','preiseinheit_unklar','rechenprobe','modell_unsicher','antwort_ungueltig','unvollstaendig','mehrere_bestellungen','kunde_unklar','liste_unbrauchbar','sonstige'];
for (const k of KATS) F['kat-' + k] = { ...N, muster: false, pos: 14120, ok: 13750, pruefen: 370, nicht_lesbar: 11, gruende: [[k, 370], ...KATS.filter((x) => x !== k).slice(0, 5).map((x, i) => [x, 300 - 50 * i])] };
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  for (const [n, d] of Object.entries(F)) {
    fs.writeFileSync(path.join(__dirname, n + '.html'), renderWochenbericht(d));
    await p.goto('file://' + path.join(__dirname, n + '.html')); await p.evaluate(() => document.fonts.ready);
    const m = await p.evaluate(() => { const mm = v => +(v / 96 * 25.4).toFixed(1); const r = [...document.querySelectorAll('.reihe')].pop().getBoundingClientRect(); const f = document.querySelector('.fuss').getBoundingClientRect(); return { inhaltUnten: mm(r.bottom), fussOben: mm(f.top), fussUnten: mm(f.bottom), breiter: [...document.querySelectorAll('th,.kenn td,.band > div,.leg,.fuss div,.meta')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent.slice(0, 25)) }; });
    console.log(n, JSON.stringify(m), m.inhaltUnten <= m.fussOben && m.fussUnten <= 286.1 && !m.breiter.length ? 'PASST' : 'FEHLER');
    await p.pdf({ path: path.join(__dirname, n + '.pdf'), format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  }
  await b.close();
  try { renderWochenbericht({ ...N, ok: 300 }); console.log('Gegenprobe Summenfehler: KEIN Fehler (falsch)'); } catch (e) { console.log('Gegenprobe Summenfehler:', e.message); }
  try { renderWochenbericht({ ...N, gruende: [['nicht_in_liste', 30]] }); console.log('Gegenprobe zu wenige Gruende: KEIN Fehler (falsch)'); } catch (e) { console.log('Gegenprobe zu wenige Gruende:', e.message); }
  try { renderWochenbericht({ ...N, gruende: [['nicht_in_liste', 38]] }); console.log('Gegenprobe Grund groesser als pruefen: KEIN Fehler (falsch)'); } catch (e) { console.log('Gegenprobe Grund groesser als pruefen:', e.message); }
  const h = renderWochenbericht(F['mehrere-gruende']);
  console.log('Bezeichnung aus Kategorie:', h.includes('Rechnung im Beleg geht nicht auf') && !h.includes('rechenprobe') ? 'PASST' : 'FEHLER');
  console.log('Hinweis mehrere Gruende:', h.includes('mehrere je Position möglich') && !renderWochenbericht(N).includes('mehrere je Position') ? 'PASST' : 'FEHLER');
  console.log('Kommaminuten:', renderWochenbericht(F['kommaminuten']).includes('2,5 Minuten') && renderWochenbericht(F['kommaminuten']).includes('>2:38<') ? 'PASST' : 'FEHLER');
})();
