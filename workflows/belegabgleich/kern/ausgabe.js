// Belegabgleich, Kernlogik: Excel-Zeilen und abweichungen.csv aus den Befunden.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar.
// Excel, Spalten A bis F: Kopf (Lieferant, AB-Nr., Bestell-Nr.), Hinweiszeile (Warnung bei fremder Bestell-Nr.),
// Leerzeile, Spaltenkoepfe, dann je Befund Pos., Feld, Bestellung, AB, Status, Grund.
// abweichungen.csv im Format von soll.csv: Beleg;Pos.;Feld;Soll;Ist;art - Beleg = Dateiname der AB, Pos. = Position
// der Bestellung (leer bei Kopffeldern), art = abweichung oder pruefen. Nur Befunde mit csv = true.

var AG_FELD = {
  preis: 'Preis', menge: 'Menge', termin: 'Termin', zahlungsziel: 'Zahlungsziel', incoterm: 'Incoterm',
  position: 'Position', bestell_nr: 'Bestell-Nr.', einheit: 'Einheit', bezeichnung: 'Bezeichnung',
};

function agZeile(r) {
  return { A: r[0], B: r[1], C: r[2], D: r[3], E: r[4], F: r[5] };
}

function agTabelle(ab, ergebnis) {
  return [
    agZeile(['Lieferant', ab.lieferant, 'AB-Nr.', ab.ab_nr, 'Bestell-Nr.', ab.bestell_nr]),
    agZeile(['Hinweis', ergebnis.warnung || '', '', '', '', '']),
    agZeile(['', '', '', '', '', '']),
    agZeile(['Pos.', 'Feld', 'Bestellung', 'AB', 'Status', 'Grund']),
    ...ergebnis.befunde.map((b) => agZeile([b.pos, AG_FELD[b.feld] || b.feld, b.soll, b.ist, b.status, b.grund])),
  ];
}

function agFeld(v) {
  const s = String(v ?? '');
  return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function agCsv(beleg, befunde) {
  const z = ['Beleg;Pos.;Feld;Soll;Ist;art'];
  for (const b of befunde) {
    if (!b.csv) continue;
    z.push([beleg, b.pos, b.feld, b.soll, b.ist, b.status === 'ABWEICHUNG' ? 'abweichung' : 'pruefen'].map(agFeld).join(';'));
  }
  return z.join('\n') + '\n';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AG_FELD, agTabelle, agCsv };
}
