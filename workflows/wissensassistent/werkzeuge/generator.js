'use strict';
// Wissensassistent, Werkzeug: erfundene Maschinendokumente fuer den grossen Bestand (Ausbau V2, 15.12.2026).
//
// Ohne Abhaengigkeit, laeuft nicht im Workflow. Die Grundwerte je Maschine stehen in werkzeuge/maschinen.json
// (3 Baureihen in je 3 Groessen, m = 0..8). Alle uebrigen Details - Intervalle, Grenzwerte, Optionspreise,
// Formulierungen, Fassung und Stand - zieht ein eigener Zufallsgenerator (mulberry32) aus einem festen Startwert,
// stets innerhalb plausibler Bereiche: gleicher Startwert -> byte-gleiche Ausgabe.
//
// Je Maschine vier Dokumente, gleicher Aufbau je Typ, andere Werte (Verwechslungsgefahr ist gewollt):
//   SV-(13+3m) Betriebsanleitung, SV-(14+3m) Wartungsanleitung, SV-(15+3m) Fehlercodes, VT-(8+m) Produktdatenblatt.
// Grenzwerte, die je Groesse verschieden sein muessen, kommen aus Bereichen, die sich zwischen den Groessen nicht
// ueberschneiden. Werte, die in mehreren Dokumenten einer Maschine stehen, zieht ein Generator je Maschine (geWerte),
// damit die Dokumente einander nie widersprechen; Formulierungen zieht ein Generator je Dokument.
// SV-30 und SV-35 sind PDF-Dokumente: das CLI schreibt ihre Markdown-Quelle nach <ausgabe>/pdf-quellen/.
//
// Aufruf: node werkzeuge/generator.js <ausgabeordner> [--seed N]
// Modul:  geErzeuge(seed) -> [{ datei, text, pdf }]

const fs = require('node:fs');
const path = require('node:path');

const GE_SEED = 20261215;
const GE_PDF = ['SV-30', 'SV-35'];
const GE_TABELLE = JSON.parse(fs.readFileSync(path.join(__dirname, 'maschinen.json'), 'utf8'));

// ---------------------------------------------------------------- Zufall und Zahlen

function geMulberry32(a) {
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// FNV-1a, 32 Bit: aus Startwert und Schluessel einen eigenen Strom je Maschine oder Dokument
function geHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function geRund(x) {
  return Math.round(x * 1000) / 1000;
}

function geZufall(seed, schluessel) {
  const f = geMulberry32(geHash(String(seed) + '/' + schluessel));
  const ganz = (a, b) => a + Math.floor(f() * (b - a + 1));
  return {
    ganz,
    // Wert aus [a, b] im Raster s
    stufe: (a, b, s) => geRund(a + s * ganz(0, Math.round((b - a) / s))),
    wahl: (liste) => liste[Math.floor(f() * liste.length)],
    mische: (liste) => {
      const l = liste.slice();
      for (let i = l.length - 1; i > 0; i--) {
        const j = Math.floor(f() * (i + 1));
        [l[i], l[j]] = [l[j], l[i]];
      }
      return l;
    },
  };
}

// Zahl in deutscher Schreibweise: Tausenderpunkt, Dezimalkomma; dez = feste Nachkommastellen, sonst so viele wie noetig
function geZahl(x, dez) {
  if (dez === undefined) {
    dez = 0;
    while (dez < 3 && Math.abs(Math.round(x * 10 ** dez) - x * 10 ** dez) > 1e-6) dez++;
  }
  const [g, n] = Math.abs(x).toFixed(dez).split('.');
  return (x < 0 ? '-' : '') + g.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (n ? ',' + n : '');
}
const Z = geZahl;

// ---------------------------------------------------------------- Bausteine eines Dokuments

function geAbs(...teile) {
  return teile.filter(Boolean).join('\n\n');
}

function geTabelle(kopf, zeilen) {
  if (kopf.length < 2 || kopf.length > 5) throw new Error('Tabelle braucht 2 bis 5 Spalten');
  if (zeilen.length < 1 || zeilen.length > 13) throw new Error('Tabelle mit ' + zeilen.length + ' Zeilen');
  for (const z of [kopf, ...zeilen]) {
    if (z.length !== kopf.length) throw new Error('Tabellenzeile mit falscher Spaltenzahl: ' + z.join(' / '));
    for (const c of z) if (String(c).includes('|') || !String(c).trim()) throw new Error('Tabellenzelle unzulaessig: ' + c);
  }
  return ['| ' + kopf.join(' | ') + ' |', '|' + kopf.map(() => '---').join('|') + '|',
    ...zeilen.map((z) => '| ' + z.join(' | ') + ' |')].join('\n');
}

function geText(kopf, abschnitte) {
  const z = ['---', 'id: ' + kopf.id, 'titel: ' + kopf.titel, 'abteilung: ' + kopf.abteilung, 'fassung: ' + kopf.fassung,
    'stand: ' + kopf.stand, 'erfunden: ja (Beispieldaten, keine echte Firma)', '---', '', '# ' + kopf.titel, ''];
  abschnitte.forEach(([titel, text], i) => z.push('## ' + (i + 1) + ' ' + titel, '', text, ''));
  return z.join('\n');
}

// Stand zwischen 2026-02-02 und 2026-12-10 (UTC, unabhaengig von der Zeitzone)
function geStand(r) {
  const von = Date.UTC(2026, 1, 2);
  const tage = Math.round((Date.UTC(2026, 11, 10) - von) / 864e5);
  return new Date(von + r.ganz(0, tage) * 864e5).toISOString().slice(0, 10);
}

const GE_TEILE = { sichtscheibe: '31', filtermatte: '41', kuehlfilter: '43', druckluftfilter: '52', revolverschalter: '63',
  kssfilter: '24', hydraulikfilter: '18', sicherung: '17', schutzglas: '16', filterpatrone: '46' };

// Artikelnummer im Muster ET-XX-1234: Baureihe, Groesse, Teil (Teilecodes so gewaehlt, dass keine Nummer wie ein
// Maschinenname aussieht, etwa ET-LS-3015)
function geEt(m, teil) {
  return 'ET-' + m.kurz + '-' + m.etnr + GE_TEILE[teil];
}

// ---------------------------------------------------------------- Werte je Maschine

function geWerte(seed, m) {
  const r = geZufall(seed, 'werte/' + m.name);
  const g = m.groesse - 1;
  const b = (bereiche, schritt) => r.stufe(bereiche[g][0], bereiche[g][1], schritt);
  const w = {
    klein_h: r.wahl([400, 500, 600]),
    gross_h: r.wahl([2000, 2500, 3000]),
    erinnerung_h: r.wahl([24, 40, 48]),
    meldespeicher: r.wahl([200, 300, 500]),
    wiederholung: r.wahl([2, 3]),
    zoll: r.wahl([15.6, 19, 21.5]),
    boot_s: r.wahl([40, 45, 55, 60]),
    abstand_m: r.wahl([0.8, 1.0]),
    abstand_vorn_m: r.wahl([1.2, 1.5]),
    scheibe_jahre: r.wahl([2, 3]),
    lager_wochen: r.wahl([4, 6, 8]),
    stapler_t: Math.ceil(m.gewicht_kg * (m.kurz === 'LS' ? 0.7 : 1) * 1.25 / 1000),
  };
  if (m.kurz === 'DZ') {
    w.schall_db = b([[72, 74], [75, 77], [78, 80]], 1);
    w.fliegend_kg = Math.round(m.werkstueckgewicht_kg * r.stufe(0.25, 0.3, 0.01) / 5) * 5;
    w.ueberstand_mm = b([[120, 150], [200, 240], [300, 360]], 10);
    w.spindel_warn = b([[58, 59], [61, 62], [64, 65]], 1);
    w.spindel_stop = w.spindel_warn + 6;
    w.abkuehl_min = b([[20, 25], [30, 35], [40, 45]], 5);
    w.spanndruck_min = b([[8, 10], [12, 14], [16, 18]], 1);
    w.spanndruck_duenn = w.spanndruck_min + r.ganz(3, 5);
    w.spanndruck_soll = m.spanndruck_max_bar - r.ganz(4, 8);
    w.hyd_warn = b([[36, 38], [40, 42], [44, 46]], 1);
    w.hyd_betrieb = w.hyd_warn + 9;
    w.speicher_bar = Math.round(w.hyd_betrieb * 0.6);
    w.revolver_s = b([[1.0, 1.2], [1.4, 1.6], [1.8, 2.0]], 0.1);
    w.druckluft_min = b([[5.1, 5.2], [5.3, 5.4], [5.5, 5.6]], 0.1);
    w.schlepp_mm = b([[0.5, 0.6], [0.7, 0.8], [0.9, 1.0]], 0.1);
    w.reitstock_kn = b([[2, 3], [5, 7], [10, 13]], 1);
    w.kss_warn_l = Math.round(m.kss_l * r.stufe(0.28, 0.34, 0.01) / 10) * 10;
    w.drehzahl_grenze = Math.round(m.drehzahl_max * r.wahl([1.04, 1.05, 1.06]) / 50) * 50;
    w.einricht_v = b([[1.2, 1.4], [1.5, 1.7], [1.8, 2.0]], 0.1);
    w.einricht_n = b([[800, 1000], [500, 700], [250, 400]], 50);
    w.einfahr_override = r.wahl([20, 25, 30]);
    w.behaelter_l = b([[180, 220], [260, 320], [380, 450]], 10);
    w.fett_hub = r.wahl([2, 3]);
  } else if (m.kurz === 'FS') {
    w.schall_db = b([[70, 72], [73, 75], [76, 78]], 1);
    w.spindel_warn = b([[50, 51], [53, 54], [56, 57]], 1);
    w.spindel_stop = w.spindel_warn + 5;
    w.abkuehl_min = b([[15, 20], [25, 30], [35, 40]], 5);
    w.magnet_a = b([[1.6, 1.8], [2.4, 2.7], [3.6, 4.0]], 0.1);
    w.unwucht = b([[1.4, 1.6], [1.8, 2.0], [2.2, 2.4]], 0.1);
    w.hyd_temp = b([[44, 46], [47, 49], [51, 53]], 1);
    w.hyd_betrieb = b([[24, 27], [29, 32], [34, 37]], 1);
    w.hyd_aufbau_s = r.wahl([5, 8, 10]);
    w.umsteuer_mm = b([[3, 4], [5, 6], [7, 9]], 1);
    w.kss_warn_l = Math.round(m.kss_l * r.stufe(0.28, 0.34, 0.01) / 10) * 10;
    w.scheibe_min = b([[150, 160], [225, 235], [300, 310]], 5);
    w.schlepp_mm = b([[0.15, 0.2], [0.25, 0.3], [0.35, 0.4]], 0.05);
    w.einricht_tisch = b([[2, 3], [3.5, 4.5], [5, 6]], 0.5);
    w.probelauf_min = r.wahl([2, 3, 5]);
    w.ausfeuer = r.wahl([2, 3, 4]);
    w.abricht_mm = r.wahl([0.02, 0.03]);
    w.ueberschliff_mm = r.wahl([0.02, 0.03, 0.05]);
    w.ueberlauf_mm = b([[150, 200], [250, 300], [350, 400]], 50);
    w.haube_grad = r.wahl([150, 165, 180]);
    w.entmag_s = r.wahl([3, 4, 6]);
    w.schlamm_l = b([[30, 40], [50, 70], [80, 100]], 10);
    w.trocken_min = r.wahl([1, 2]);
    w.vlies_schichten = b([[20, 30], [12, 18], [8, 10]], 1);
  } else {
    w.schall_db = b([[68, 70], [71, 73], [74, 76]], 1);
    w.kuehl_warn = b([[25, 26], [27, 28], [29, 30]], 1);
    w.kuehl_stop = w.kuehl_warn + 3;
    w.abkuehl_min = b([[10, 15], [20, 25], [30, 35]], 5);
    w.laser_bereit_min = r.wahl([8, 10, 15]);
    w.nachlauf_min = r.wahl([5, 10]);
    w.streulicht = b([[30, 34], [36, 40], [42, 46]], 1);
    w.kollision_mm = b([[1.0, 1.2], [1.5, 1.7], [2.0, 2.2]], 0.1);
    w.n2_max = b([[22, 22], [25, 25], [28, 28]], 1);
    w.n2_warn = b([[15, 16], [17, 18], [19, 20]], 1);
    w.palette_s = m.palettenwechsel_s + r.ganz(6, 8);
    w.filter_pa = b([[1500, 1600], [1700, 1800], [1900, 2000]], 50);
    w.leistung_pct = b([[5, 6], [7, 8], [9, 10]], 1);
    w.schmier_warn_kg = geRund(m.zentralschmierung_kg * 0.2);
    w.gleichlauf_mm = b([[0.2, 0.25], [0.3, 0.35], [0.4, 0.45]], 0.05);
    w.einricht_v = b([[2, 2.5], [3, 3.5], [4, 4.5]], 0.5);
    w.zentrier_h = r.wahl([8, 24]);
    w.duese_max = [3, 4, 5][g];
    w.schubladen = [3, 4, 6][g];
    w.lamellen = b([[28, 32], [38, 42], [48, 54]], 2);
    w.notaus_extra = [2, 3, 4][g];
    w.patronen = [4, 6, 8][g];
    w.filtermatten = [1, 2, 2][g];
  }
  return w;
}

// ---------------------------------------------------------------- gemeinsame Abschnitte

function geAnschlussSatz(m) {
  return `Netzanschluss: 400 V, 50 Hz, Drehstrom mit Schutzleiter. Die Anschlussleistung der ${m.name} beträgt ${Z(m.anschlussleistung_kva)} kVA, bauseits wird mit ${Z(m.absicherung_a)} A träge abgesichert.`;
}

function geSicherungSatz(r) {
  return r.wahl([
    'Arbeiten im Schaltschrank sind nur Elektrofachkräften erlaubt. Vor Arbeiten im Arbeitsraum wird der Hauptschalter ausgeschaltet und mit einem persönlichen Vorhängeschloss gesichert.',
    'Den Schaltschrank öffnen nur Elektrofachkräfte. Wer im Arbeitsraum arbeitet, schaltet vorher den Hauptschalter aus und sichert ihn mit seinem persönlichen Vorhängeschloss.',
  ]);
}

function geSchallSatz(m, w, r) {
  const zusatz = w.schall_db >= 78 ? 'Ab diesem Wert stellt die Schichtleitung Gehörschutz bereit.'
    : r.wahl(['Gehörschutz wird empfohlen, wenn mehrere Maschinen in der Halle gleichzeitig laufen.',
      'Laufen benachbarte Maschinen mit, wird Gehörschutz empfohlen.']);
  return `Der Emissionsschalldruckpegel am Bedienplatz der ${m.name} beträgt ${w.schall_db} dB(A). ${zusatz}`;
}

function geMeldungSatz(m, w) {
  return `Meldungen stehen in der Kopfzeile des Bildschirms: E-Codes rot, W-Codes gelb. Der Meldespeicher hält die letzten ${w.meldespeicher} Meldungen mit Datum und Uhrzeit; die Bedeutung der Codes steht in der Fehlercodeliste der ${m.name}.`;
}

function geNieUeberbrueckt(r) {
  return r.wahl([
    'Schutzeinrichtungen werden nie überbrückt. Ein Defekt wird sofort der Schichtleitung gemeldet, die Maschine bleibt bis zur Reparatur ausgeschaltet.',
    'Keine Schutzeinrichtung darf überbrückt werden. Fällt eine aus, bleibt die Maschine ausgeschaltet, bis die Instandhaltung sie repariert hat; die Schichtleitung wird sofort informiert.',
  ]);
}

function geAufstellung(m, w, r, sicherung, zusatz) {
  const stellen = m.kurz === 'LS'
    ? `Die ${m.name} wird in vier Teilen geliefert: Grundmaschine, Palettenwechsler, Laserquelle mit Kühlaggregat und Absaugung. Das Gesamtgewicht beträgt ${Z(m.gewicht_kg)} kg; die Grundmaschine wird mit dem Hallenkran an den gekennzeichneten Anschlagpunkten oder mit einem Gabelstapler ab ${w.stapler_t} t Tragkraft bewegt.`
    : `Die ${m.name} wiegt ${Z(m.gewicht_kg)} kg. Sie wird mit dem Hallenkran an den vier gekennzeichneten Anschlagpunkten oder mit einem Gabelstapler ab ${w.stapler_t} t Tragkraft bewegt.`;
  return geAbs(
    stellen + ' ' + r.wahl(['Anschlagmittel und Stapler stellt der Kunde, den Hub leitet die Servicetechnik.',
      'Den Hub leitet die Servicetechnik; Stapler und Anschlagmittel stellt der Kunde.']),
    sicherung,
    `Stellfläche (L × B × H): ${Z(m.laenge_m, 1)} × ${Z(m.breite_m, 1)} × ${Z(m.hoehe_m, 1)} m. Vor dem Bedienfeld bleiben ${Z(w.abstand_vorn_m, 1)} m frei, an den übrigen Seiten ${Z(w.abstand_m, 1)} m, damit sich Schaltschrank und Wartungsklappen vollständig öffnen lassen.`,
    zusatz,
    'Ausrichten und erstes Einschalten übernimmt ausschließlich die Servicetechnik.',
  );
}

function geOrtSatz(m) {
  return `Betrieben wird die ${m.name} nur in geschlossenen, trockenen Werkhallen bei 10 bis 35 °C. Bedienen dürfen sie unterwiesene Personen ab 18 Jahren; Auszubildende arbeiten nur unter Aufsicht einer unterwiesenen Fachkraft.`;
}

// ---------------------------------------------------------------- Betriebsanleitung

function geBaDZ(m, w, r) {
  const n = m.name;
  return [
    ['Bestimmungsgemäße Verwendung', geAbs(
      `Das CNC-Drehzentrum ${n} ist für das Drehen, Bohren und Gewindeschneiden von Werkstücken aus Stahl, Gusseisen und Nichteisenmetallen bestimmt. Gespannt wird im hydraulischen Dreibackenfutter mit ${Z(m.futter_mm)} mm Durchmesser; lange Werkstücke stützt der Reitstock ab.`,
      `Der größte Drehdurchmesser beträgt ${Z(m.drehdurchmesser_mm)} mm, die größte Drehlänge ${Z(m.drehlaenge_mm)} mm. Zwischen Futter und Reitstock darf das Werkstück höchstens ${Z(m.werkstueckgewicht_kg)} kg wiegen, fliegend im Futter gespannt höchstens ${Z(w.fliegend_kg)} kg.`,
      r.wahl([
        'Nicht bestimmungsgemäß sind das Bearbeiten von Holz, von Magnesium und von Kunststoffen ohne geeignete Absaugung sowie jeder Automatikbetrieb bei geöffneter Tür.',
        'Nicht zulässig sind Holz, Magnesium und Kunststoffe ohne geeignete Absaugung; ebenso verboten ist jeder Automatikbetrieb bei geöffneter Tür.',
      ]),
      geOrtSatz(m),
    )],
    ['Technische Daten', geAbs(
      r.wahl([`Die Werte gelten für die Grundausführung der ${n}. Optionen wie Stangenlader oder Gegenspindel erhöhen Gewicht und Anschlussleistung.`,
        `Alle Angaben beziehen sich auf die ${n} in Grundausführung; mit Optionen wie Gegenspindel oder Stangenlader ändern sich Gewicht und Anschlussleistung.`]),
      geTabelle(['Merkmal', 'Wert'], [
        ['Max. Drehdurchmesser', Z(m.drehdurchmesser_mm) + ' mm'],
        ['Umlaufdurchmesser über Bett', Z(m.umlaufdurchmesser_mm) + ' mm'],
        ['Max. Drehlänge', Z(m.drehlaenge_mm) + ' mm'],
        ['Spannfutter', Z(m.futter_mm) + ' mm, hydraulisch'],
        ['Stangendurchlass', Z(m.stangendurchlass_mm) + ' mm'],
        ['Spindeldrehzahl', 'bis ' + Z(m.drehzahl_max) + ' 1/min'],
        ['Spindelleistung (S1)', Z(m.spindelleistung_kw) + ' kW'],
        ['Werkzeugrevolver', m.revolver_stationen + ' Stationen, VDI ' + m.vdi],
        ['Verfahrweg X / Z', Z(m.weg_x_mm) + ' mm / ' + Z(m.weg_z_mm) + ' mm'],
        ['Eilgang X und Z', Z(m.eilgang_m_min) + ' m/min'],
        ['Gewicht', Z(m.gewicht_kg) + ' kg'],
      ]),
    )],
    ['Sicherheitshinweise', geAbs(
      `An der ${n} sind Schutzbrille und Sicherheitsschuhe Pflicht. Handschuhe, lose Kleidung und offene lange Haare sind an der drehenden Spindel verboten, weil sie erfasst werden können.`,
      geSchallSatz(m, w, r),
      `Restgefahren sind herausgeschleuderte Werkstücke bei zu geringem Spanndruck, heiße und scharfkantige Späne sowie Kühlschmierstoff auf dem Boden (Rutschgefahr). Ragt ein Werkstück mehr als ${Z(w.ueberstand_mm)} mm aus dem Futter, wird es immer mit dem Reitstock abgestützt.`,
      geSicherungSatz(r),
    )],
    ['Transport und Aufstellung', geAufstellung(m, w, r,
      'Vor dem Transport werden Querschlitten, Reitstock und Revolver mit den rot lackierten Transportsicherungen festgesetzt. Die Sicherungen bleiben bis zur Inbetriebnahme montiert und werden danach im Fach an der Rückwand aufbewahrt.',
      'Der Aufstellort ist trocken und frei von direkter Sonneneinstrahlung, die Umgebungstemperatur liegt zwischen 10 und 35 °C.')],
    ['Elektrischer Anschluss und Medien', geAbs(
      geAnschlussSatz(m),
      'Den Anschluss stellt eine Elektrofachkraft her. Vor dem ersten Einschalten wird das Rechtsdrehfeld gemessen, weil die Hydraulikpumpe bei falscher Drehrichtung trocken läuft und Schaden nimmt.',
      `Druckluft: 6 bar, getrocknet und gefiltert; fällt der Druck unter ${Z(w.druckluft_min, 1)} bar, meldet die Steuerung W-645. Hydraulik: HLP 46, Füllmenge ${Z(m.hydraulik_l)} l, Betriebsdruck ${w.hyd_betrieb} bar. Kühlschmierstoff: Tankinhalt ${Z(m.kss_l)} l, angesetzt mit 6 bis 8 % nach der Freigabeliste.`,
    )],
    ['Einschalten und Referenzfahrt', geAbs(
      `Hauptschalter am Schaltschrank auf I stellen; die Steuerung ist nach etwa ${w.boot_s} Sekunden bereit. Danach den Druck an der Wartungseinheit prüfen (mindestens ${Z(w.druckluft_min, 1)} bar) und die Hydraulik mit der Taste Hydraulik ein starten.`,
      'Not-Halt-Taster entriegeln und mit Reset quittieren. Anschließend die Referenzfahrt starten: zuerst X, dann Z, zuletzt der Revolver. Die Spindel dreht bei der Referenzfahrt nicht.',
      `Vor dem ersten Automatikstart jeder Schicht wird der Spanndruck am Manometer abgelesen. Für das Standardfutter mit Stahlbacken gilt ${w.spanndruck_soll} bar; weicht der Wert um mehr als 3 bar ab, wird er am Druckminderer nachgestellt (Abschnitt 10).`,
    )],
    ['Bedienfeld', geAbs(
      `Das Bedienfeld ist schwenkbar rechts neben der Schiebetür angebracht und hat einen ${Z(w.zoll)}-Zoll-Touchbildschirm. Darunter liegen die Maschinentastatur, der Override-Schalter für den Vorschub (0 bis 120 %) und der Override-Schalter für die Spindeldrehzahl (60 bis 120 %).`,
      r.wahl(['Das elektronische Handrad verfährt die gewählte Achse um 1, 10 oder 100 µm je Raste. Der Schlüsselschalter für die Betriebsart sitzt links neben dem Bildschirm; den Schlüssel verwahrt die Schichtleitung.',
        'Der Schlüsselschalter für die Betriebsart sitzt links neben dem Bildschirm, den Schlüssel verwahrt die Schichtleitung. Das elektronische Handrad verfährt die gewählte Achse um 1, 10 oder 100 µm je Raste.']),
      geMeldungSatz(m, w),
    )],
    ['Betriebsarten', geAbs(
      'Automatik: Das Programm läuft nur bei geschlossener und verriegelter Tür; gestartet wird mit Zyklusstart.',
      `Einrichten: Bei offener Tür verfährt die ${n} nur, solange der Zustimmtaster gedrückt ist. Der Vorschub ist dann auf ${Z(w.einricht_v, 1)} m/min begrenzt, die Spindeldrehzahl auf ${Z(w.einricht_n)} 1/min.`,
      'Handbetrieb: Einzelne Sätze und Achsbewegungen werden über Tastatur oder Handrad ausgeführt, etwa um den Revolver zu schwenken oder das Futter zu öffnen.',
      'Servicebetrieb: Nur die Servicetechnik schaltet ihn mit dem eigenen Serviceschlüssel frei; jede Aktivierung wird im Meldespeicher protokolliert. Die Betriebsart wird nur bei stehender Spindel gewechselt.',
    )],
    ['Schutzeinrichtungen', geAbs(
      `Die Schiebetür hat eine Zuhaltung: Sie bleibt verriegelt, bis die Spindel steht. Die Sichtscheibe aus Polycarbonat wird alle ${w.scheibe_jahre} Jahre getauscht, bei Rissen oder Trübung durch Kühlschmierstoff sofort (Ersatzscheibe ${geEt(m, 'sichtscheibe')}).`,
      `Not-Halt-Taster sitzen am Bedienfeld und am Späneförderer. Die Spannkraftüberwachung verhindert den Spindelstart bei offenem Futter und stoppt die Spindel, wenn der Spanndruck unter ${w.spanndruck_min} bar fällt (E-614).`,
      geNieUeberbrueckt(r),
    )],
    ['Einrichten von Futter und Revolver', geAbs(
      `Das Standardfutter der ${n} wiegt ${Z(m.futtergewicht_kg)} kg; Futter und Teile über 20 kg werden nur mit Hebezeug gewechselt. Nach jedem Futterwechsel wird der Spannweg in der Steuerung neu eingelernt.`,
      `Der Spanndruck wird am Druckminderer eingestellt: Stahlwerkstücke ${w.spanndruck_soll} bar, dünnwandige Teile ab ${w.spanndruck_duenn} bar, höchstens ${m.spanndruck_max_bar} bar. Unter ${w.spanndruck_min} bar lässt die Steuerung keinen Spindelstart zu.`,
      `Der Revolver nimmt Werkzeughalter VDI ${m.vdi} auf, ${m.revolver_stationen} Stationen. Werkzeuglängen und Schneidenradien werden für jeden Platz in den Werkzeugkorrekturspeicher eingetragen, mit der Option Messtaster automatisch.`,
      `Ein neues Programm wird im Einzelsatz mit einem Vorschub-Override von höchstens ${w.einfahr_override} % eingefahren; die Serie startet erst nach dem ersten Gutteil.`,
    )],
    ['Reinigung', geAbs(
      'Späne werden bei Schichtende mit Spänehaken und Pinsel aus dem Arbeitsraum entfernt, nie mit Druckluft: Sie drückt Späne und Kühlschmierstoff unter Abstreifer und Abdeckungen.',
      `Der Spänebehälter am Späneförderer fasst ${Z(w.behaelter_l)} l und wird bei Schichtende geleert, bei Grauguss zusätzlich zur Schichtmitte.`,
      `Sichtscheibe und Bildschirm nur mit Wasser und mildem Reiniger abwischen; Lösemittel greifen das Polycarbonat an. Futterbacken und Spannflächen werden wöchentlich gereinigt und gefettet (Wartungsanleitung ${n}).`,
    )],
    ['Außerbetriebnahme', geAbs(
      'Zum Schichtende: Programm beenden, Revolver in Grundstellung fahren, Hydraulik ausschalten und Hauptschalter auf 0 stellen.',
      `Bleibt die ${n} länger als ${w.lager_wochen} Wochen außer Betrieb, wird der Kühlschmierstoff (${Z(m.kss_l)} l) abgelassen, der Tank gereinigt und alle blanken Flächen mit Korrosionsschutzöl eingesprüht. Der Hauptschalter wird mit Vorhängeschloss gesichert.`,
      `Bei der endgültigen Außerbetriebnahme werden Hydrauliköl (${Z(m.hydraulik_l)} l HLP 46), Getriebeöl (${Z(m.getriebe_l)} l CLP 220) und Kühlschmierstoff getrennt abgelassen und über einen zugelassenen Entsorger entsorgt. Demontage und Abtransport übernimmt der Service.`,
    )],
  ];
}

function geBaFS(m, w, r) {
  const n = m.name;
  const vu = Math.round(Math.PI * m.scheibe_d_mm / 1000 * m.drehzahl_max / 60 * 10) / 10;
  return [
    ['Bestimmungsgemäße Verwendung', geAbs(
      `Die Flachschleifmaschine ${n} ist für das Plan- und Profilschleifen von Werkstücken aus Stahl und Gusseisen bestimmt. Magnetische Werkstücke werden auf der Magnetspannplatte (${Z(m.schleiflaenge_mm)} × ${Z(m.schleifbreite_mm)} mm) gespannt, nichtmagnetische in einem Schleifschraubstock oder auf Spannwinkeln.`,
      `Die Tischbelastung einschließlich Spannmittel darf ${Z(m.tischlast_kg)} kg nicht überschreiten. Verwendet werden nur Schleifscheiben, die für mindestens 35 m/s zugelassen sind; mit der Scheibe Ø ${Z(m.scheibe_d_mm)} mm und ${Z(m.drehzahl_max)} 1/min läuft die ${n} mit rund ${Z(vu, 1)} m/s.`,
      r.wahl([
        'Nicht zulässig sind das Trockenschleifen von Leichtmetall und Magnesium, das Schleifen von Holz oder Kunststoff und das Schruppen mit der Stirnseite der Scheibe.',
        'Nicht bestimmungsgemäß sind Trockenschleifen von Leichtmetall und Magnesium, Holz und Kunststoff sowie Schruppen mit der Stirnseite der Scheibe.',
      ]),
      geOrtSatz(m),
    )],
    ['Technische Daten', geAbs(
      r.wahl([`Die Werte gelten für die Grundausführung der ${n} mit Papierbandfilter und Handabrichtgerät.`,
        `Alle Angaben beziehen sich auf die ${n} in Grundausführung; Optionen wie die automatische Abrichteinrichtung erhöhen das Gewicht.`]),
      geTabelle(['Merkmal', 'Wert'], [
        ['Schleiflänge (Längsweg X)', Z(m.schleiflaenge_mm) + ' mm'],
        ['Schleifbreite (Querweg Y)', Z(m.schleifbreite_mm) + ' mm'],
        ['Max. Abstand Tisch bis Scheibenmitte', Z(m.schleifhoehe_mm) + ' mm'],
        ['Magnetspannplatte', Z(m.schleiflaenge_mm) + ' × ' + Z(m.schleifbreite_mm) + ' mm'],
        ['Schleifscheibe', 'Ø ' + Z(m.scheibe_d_mm) + ' × ' + Z(m.scheibe_b_mm) + ' × ' + Z(m.scheibe_bohrung_mm) + ' mm'],
        ['Spindelleistung', Z(m.spindelleistung_kw) + ' kW'],
        ['Spindeldrehzahl', Z(m.drehzahl_max) + ' 1/min'],
        ['Tischgeschwindigkeit', '1 bis ' + Z(m.tisch_v_max_m_min) + ' m/min'],
        ['Max. Tischbelastung', Z(m.tischlast_kg) + ' kg'],
        ['Anschlussleistung', Z(m.anschlussleistung_kva) + ' kVA'],
        ['Gewicht', Z(m.gewicht_kg) + ' kg'],
      ]),
    )],
    ['Sicherheitshinweise', geAbs(
      `Die größte Gefahr an der ${n} ist ein Bruch der Schleifscheibe. Beim Anlaufen hält sich niemand in der Drehebene der Scheibe auf, und jede neue Scheibe wird vor dem Aufspannen der Klangprobe unterzogen: Eine gesprungene Scheibe klingt dumpf und wird sofort ausgesondert.`,
      'Schutzbrille und Sicherheitsschuhe sind Pflicht. ' + geSchallSatz(m, w, r),
      'Restgefahren sind Funkenflug, Schleifschlamm und Kühlschmierstoffnebel. Ohne Ölnebelabsaugung bleibt die Spritzschutzkabine beim Schleifen geschlossen; Schleifschlamm wird nicht mit bloßen Händen berührt.',
      geSicherungSatz(r),
    )],
    ['Transport und Aufstellung', geAufstellung(m, w, r,
      'Vor dem Transport werden Tisch und Spindelkopf mit den rot lackierten Transportsicherungen festgesetzt; die Schleifscheibe ist ausgebaut. Die Sicherungen bleiben bis zur Inbetriebnahme montiert.',
      `Der Tisch fährt beidseitig bis ${Z(w.ueberlauf_mm)} mm über das Maschinenbett hinaus; dieser Bereich wird zusätzlich freigehalten. Die ${n} wird nicht neben Pressen oder Stanzen aufgestellt, weil Erschütterungen das Schliffbild verschlechtern.`)],
    ['Elektrischer Anschluss und Medien', geAbs(
      geAnschlussSatz(m),
      'Den Anschluss stellt eine Elektrofachkraft her. Vor dem ersten Einschalten wird das Rechtsdrehfeld gemessen, weil die Hydraulikpumpe des Tischantriebs bei falscher Drehrichtung trocken läuft.',
      `Hydraulik für den Tischantrieb: HLP 46, Füllmenge ${Z(m.hydraulik_l)} l, Betriebsdruck ${w.hyd_betrieb} bar. Kühlschmierstoff: Tankinhalt ${Z(m.kss_l)} l mit Papierbandfilter, angesetzt mit 6 bis 8 % nach der Freigabeliste. Druckluft braucht die Grundausführung nicht; nur die automatische Abrichteinrichtung benötigt 6 bar.`,
    )],
    ['Einschalten und Referenzfahrt', geAbs(
      `Hauptschalter auf I stellen; die Steuerung ist nach etwa ${w.boot_s} Sekunden bereit. Danach das Hydraulikaggregat einschalten: Der Tisch lässt sich erst bewegen, wenn nach rund ${w.hyd_aufbau_s} Sekunden der Betriebsdruck von ${w.hyd_betrieb} bar ansteht.`,
      'Not-Halt entriegeln, mit Reset quittieren und die Referenzfahrt der Querachse Y und der Vertikalachse Z starten. Die Längsachse X wird hydraulisch umgesteuert und braucht keine Referenzfahrt.',
      `Nach jedem Scheibenwechsel läuft die neue Schleifscheibe ${w.probelauf_min} Minuten im Probelauf bei geschlossener Schutzhaube, ohne Werkstück und ohne Kühlschmierstoff; währenddessen steht niemand in der Drehebene. Vor dem ersten Schliff wird die Magnetspannplatte mit der Prüftaste getestet.`,
    )],
    ['Bedienfeld', geAbs(
      `Das Bedienfeld steht rechts vorne an der ${n} und hat einen ${Z(w.zoll)}-Zoll-Touchbildschirm. Über den Bildschirm werden Schleifzyklus, Zustellung und die Umsteuerpunkte des Tisches eingegeben.`,
      `Das Handrad der Vertikalachse verfährt um 1, 5 oder 10 µm je Raste. Drei Tasten steuern die Magnetspannplatte: Spannen, Lösen und Entmagnetisieren; das Entmagnetisieren dauert ${w.entmag_s} Sekunden.`,
      geMeldungSatz(m, w),
    )],
    ['Betriebsarten', geAbs(
      `Automatik: Der Schleifzyklus läuft mit Schruppen, Schlichten und ${w.ausfeuer} Ausfeuerhüben ohne Zustellung; gestartet wird nur bei geschlossener Spritzschutzkabine.`,
      `Einrichten: Bei offener Kabine bewegt sich der Tisch nur mit gedrücktem Zustimmtaster und höchstens ${Z(w.einricht_tisch, 1)} m/min; die Scheibe darf laufen, die Zustellung ist gesperrt.`,
      'Handbetrieb: Tisch pendeln lassen, Querachse und Vertikalachse einzeln über Handrad oder Tasten verfahren.',
      `Abrichten: eigener Betriebsmodus; der Abrichtdiamant wird je Hub um ${Z(w.abricht_mm, 2)} mm zugestellt, danach korrigiert die Steuerung den Scheibendurchmesser.`,
    )],
    ['Schutzeinrichtungen', geAbs(
      `Die Schutzhaube aus Stahlblech umschließt die Schleifscheibe bis auf einen Öffnungswinkel von ${w.haube_grad}°. Sie bleibt montiert, solange eine Scheibe aufgespannt ist, und wird nach dem Abrichten so nachgestellt, dass höchstens 5 mm Abstand zur Scheibe bleiben.`,
      `Die Spritzschutzkabine hat eine Türüberwachung. Die Spannkraftüberwachung der Magnetspannplatte stoppt Tisch und Spindel, wenn der Spannstrom unter ${Z(w.magnet_a, 1)} A fällt (E-711). Not-Halt-Taster sitzen am Bedienfeld und an der Rückseite; den Tischüberlauf sichert ein Schutzzaun.`,
      geNieUeberbrueckt(r),
    )],
    ['Einrichten von Schleifscheibe und Magnetspannplatte', geAbs(
      `Die Schleifscheibe Ø ${Z(m.scheibe_d_mm)} × ${Z(m.scheibe_b_mm)} mm wird mit Flansch gewechselt. Jede neue Scheibe wird auf dem Auswuchtbock ausgewuchtet, montiert, abgerichtet und danach im Probelauf gefahren (Abschnitt 6).`,
      `Hat die Scheibe durch Abrichten einen Durchmesser von ${Z(w.scheibe_min)} mm erreicht, wird sie getauscht; die Steuerung meldet das mit E-756.`,
      `Nach jeder Montage wird die Magnetspannplatte im eingeschalteten Zustand überschliffen, mit höchstens ${Z(w.ueberschliff_mm, 2)} mm Zustellung je Hub. Werkstücke liegen an der Anschlagleiste an und überdecken mindestens zwei Polteilungen; schmale oder hohe Teile werden mit Anschlagblechen gegen Kippen gesichert.`,
    )],
    ['Reinigung', geAbs(
      'Die Magnetspannplatte wird nach jeder Schicht abgezogen und mit einem fusselfreien Tuch gereinigt; Grat wird mit einem Abziehstein entfernt.',
      `Schleifschlamm aus der Spritzschutzkabine nicht mit Druckluft ausblasen. Der Papierbandfilter schiebt verbrauchtes Vlies selbsttätig in den Schlammbehälter (${Z(w.schlamm_l)} l), der bei Schichtende geleert wird.`,
      'Sichtfenster der Kabine nur mit Wasser und mildem Reiniger abwischen; die Lamellen des Hydraulikaggregats werden wöchentlich abgesaugt.',
    )],
    ['Außerbetriebnahme', geAbs(
      `Zum Schichtende den Kühlschmierstoff abschalten und die Scheibe noch ${w.trocken_min} ${w.trocken_min === 1 ? 'Minute' : 'Minuten'} laufen lassen, damit sie sich frei schleudert und keine Unwucht durch einseitig aufgesogenen Kühlschmierstoff entsteht. Danach Tisch in Mittelstellung, Hydraulik aus, Hauptschalter auf 0.`,
      `Bleibt die ${n} länger als ${w.lager_wochen} Wochen außer Betrieb, wird der Kühlschmierstoff (${Z(m.kss_l)} l) abgelassen, der Tank gereinigt, Magnetspannplatte und Tisch mit Korrosionsschutzöl eingesprüht und die Schleifscheibe ausgebaut und trocken gelagert.`,
      `Bei der endgültigen Außerbetriebnahme werden Hydrauliköl (${Z(m.hydraulik_l)} l HLP 46), Getriebeöl der Vertikalzustellung (${Z(m.getriebe_l)} l CLP 220), Kühlschmierstoff und Schleifschlamm getrennt entsorgt. Demontage und Abtransport übernimmt der Service.`,
    )],
  ];
}

function geBaLS(m, w, r) {
  const n = m.name;
  return [
    ['Bestimmungsgemäße Verwendung', geAbs(
      `Die Laserschneidanlage ${n} schneidet Bleche mit einem Faserlaser von ${Z(m.laserleistung_kw)} kW: Baustahl bis ${Z(m.baustahl_mm)} mm, Edelstahl bis ${Z(m.edelstahl_mm)} mm und Aluminium bis ${Z(m.aluminium_mm)} mm. Das größte Blechformat beträgt ${Z(m.weg_x_mm)} × ${Z(m.weg_y_mm)} mm; geschnitten wird auf zwei Wechselpaletten mit je höchstens ${Z(m.palettenlast_kg)} kg Last.`,
      r.wahl([
        'Kupfer und Messing werden nur mit den hinterlegten Schneidtabellen der Steuerung geschnitten, weil reflektiertes Licht die Laserquelle schädigen kann. Nicht zulässig sind Kunststoffe, Holz, Bleche mit PVC-Folie und Magnesium.',
        'Nicht zulässig sind Kunststoffe, Holz, Magnesium und Bleche mit PVC-Folie. Kupfer und Messing werden nur mit den hinterlegten Schneidtabellen geschnitten, weil reflektiertes Licht die Laserquelle schädigen kann.',
      ]),
      geOrtSatz(m),
    )],
    ['Technische Daten', geAbs(
      r.wahl([`Die Werte gelten für die Grundausführung der ${n} mit Palettenwechsler und Absaugung.`,
        `Alle Angaben beziehen sich auf die ${n} in Grundausführung; die Lade- und Entladeautomatik erhöht Gewicht und Stellfläche.`]),
      geTabelle(['Merkmal', 'Wert'], [
        ['Arbeitsbereich X × Y', Z(m.weg_x_mm) + ' × ' + Z(m.weg_y_mm) + ' mm'],
        ['Hub Z', Z(m.weg_z_mm) + ' mm'],
        ['Laserleistung (Faserlaser)', Z(m.laserleistung_kw) + ' kW'],
        ['Max. Blechdicke Baustahl', Z(m.baustahl_mm) + ' mm'],
        ['Max. Blechdicke Edelstahl', Z(m.edelstahl_mm) + ' mm'],
        ['Max. Blechdicke Aluminium', Z(m.aluminium_mm) + ' mm'],
        ['Positioniergeschwindigkeit', Z(m.positionier_m_min) + ' m/min'],
        ['Beschleunigung', Z(m.beschleunigung_g, 1) + ' g'],
        ['Palettenwechselzeit', Z(m.palettenwechsel_s) + ' s'],
        ['Max. Palettenbelastung', Z(m.palettenlast_kg) + ' kg'],
        ['Gewicht gesamt', Z(m.gewicht_kg) + ' kg'],
      ]),
    )],
    ['Sicherheitshinweise', geAbs(
      `Die Laserquelle der ${n} gehört zur Laserklasse 4. Bei geschlossener Laserschutzkabine erfüllt die Anlage Laserklasse 1; der Laser lässt sich nur einschalten, wenn alle Türen verriegelt sind.`,
      `Beim Schneiden entstehen Rauch und Feinstaub. Die Absaugung (${Z(m.absaugung_m3_h)} m³/h) muss laufen, sonst sperrt die Steuerung den Laser. Ein CO2-Feuerlöscher hängt neben dem Bedienfeld, weil sich Schlacke und Fettreste im Auflagerost entzünden können.`,
      `Schneidgase stehen unter hohem Druck: Stickstoff bis ${w.n2_max} bar, Sauerstoff bis 6 bar. Gasleitungen werden nur drucklos gelöst. ` + geSchallSatz(m, w, r),
      geSicherungSatz(r),
    )],
    ['Transport und Aufstellung', geAufstellung(m, w, r,
      'Vor dem Transport werden Portal und Z-Schlitten mit den rot lackierten Transportsicherungen festgesetzt; sie bleiben bis zur Inbetriebnahme montiert.',
      `Die Laserquelle braucht 15 bis 30 °C und höchstens 80 % relative Luftfeuchte. Das Kühlaggregat steht außerhalb der Kabine mit mindestens ${Z(w.abstand_m, 1)} m Abstand zur Wand.`)],
    ['Elektrischer Anschluss und Medien', geAbs(
      geAnschlussSatz(m),
      'Den Anschluss stellt eine Elektrofachkraft her. Vor dem ersten Einschalten wird das Rechtsdrehfeld gemessen, weil Pumpe und Kompressor des Kühlaggregats bei falscher Drehrichtung Schaden nehmen.',
      `Schneidgase: Sauerstoff mit 3 bis 6 bar, Stickstoff bis ${w.n2_max} bar; unter ${w.n2_warn} bar Stickstoff meldet die Steuerung W-828. Druckluft: 6 bar, ölfrei und getrocknet, für Schneidkopfkühlung und Absaugklappen. Kühlwasser: vollentsalzt, Füllmenge ${Z(m.kuehlwasser_l)} l.`,
    )],
    ['Einschalten und Referenzfahrt', geAbs(
      `Hauptschalter auf I stellen; die Steuerung ist nach etwa ${w.boot_s} Sekunden bereit. Zuerst startet das Kühlaggregat, die Laserquelle meldet sich nach rund ${w.laser_bereit_min} Minuten bereit, sobald das Kühlwasser (${Z(m.kuehlwasser_l)} l) 20 bis 24 °C hat.`,
      'Absaugung einschalten, Not-Halt entriegeln, mit Reset quittieren und die Referenzfahrt starten: Portal X, Querachse Y, dann Z.',
      `Vor dem ersten Schnitt jeder Schicht wird die kapazitive Abstandsregelung an der Kalibrierplatte kalibriert und das Schutzglas per Sichtprüfung kontrolliert. Liegt der letzte Zentriertest der Düse länger als ${w.zentrier_h} Stunden zurück, fordert die Steuerung ihn an.`,
    )],
    ['Bedienfeld', geAbs(
      `Das Bedienfeld steht vor der Laserschutzkabine und hat einen ${Z(w.zoll)}-Zoll-Touchbildschirm mit Schachtelungsansicht und Schneidtabellen.`,
      'Ein Handbediengerät am Palettenwechsler steuert Palettenwechsel und Einrichten; es hat einen eigenen Not-Halt und einen Zustimmtaster. Der Vorschub-Override reicht von 0 bis 100 %; die Laserleistung wird nicht über den Override, sondern über die Schneidtabelle angepasst.',
      geMeldungSatz(m, w),
    )],
    ['Betriebsarten', geAbs(
      'Automatik: Schneidprogramme laufen nur bei geschlossener Kabine; während des Schneidens wird die zweite Palette außerhalb bestückt.',
      `Einrichten: Der Laser ist gesperrt, die Achsen fahren nur mit gedrücktem Zustimmtaster und höchstens ${Z(w.einricht_v, 1)} m/min. Zum Positionieren dient der rote Pilotlaser der Klasse 2.`,
      'Handbetrieb: Einzelne Schnitte und Einstiche werden nur bei geschlossener Kabine ausgelöst.',
      `Palettenwechsel: Ein Wechsel dauert ${Z(m.palettenwechsel_s)} Sekunden und startet nur, wenn der Wechselbereich frei ist und niemand auf der Sicherheitsschaltmatte steht.`,
    )],
    ['Schutzeinrichtungen', geAbs(
      `Die Laserschutzkabine umschließt den ganzen Arbeitsbereich. Ihre Sichtfenster bestehen aus Laserschutzglas für die Wellenlänge des Faserlasers; ein zerkratztes oder gesprungenes Fenster wird sofort getauscht (Ersatzfenster ${geEt(m, 'sichtscheibe')}).`,
      `Alle Kabinentüren haben Zuhaltungen. Den Zugang zum Palettenwechsler sichert ein Schutzzaun mit Sicherheitsschaltmatte; Not-Halt-Taster sitzen am Bedienfeld, am Handbediengerät und an ${w.notaus_extra} weiteren Stellen der Kabine.`,
      `Der Schneidkopf sitzt auf einer Magnetkupplung als Kollisionsschutz: Lenkt er um mehr als ${Z(w.kollision_mm, 1)} mm aus, stoppen alle Achsen (E-821). ` + geNieUeberbrueckt(r),
    )],
    ['Einrichten von Düse und Schneidkopf', geAbs(
      `Düsen von 1,0 bis ${Z(w.duese_max, 1)} mm Bohrung werden von Hand gewechselt, mit der Option Düsenwechsler automatisch; welche Düse zu welchem Blech gehört, steht in der Schneidtabelle. Nach jedem Düsenwechsel wird die Abstandsregelung kalibriert.`,
      'Die Zentrierung der Düse wird mit dem Klebebandtest geprüft: Liegt der Einschuss nicht mittig, wird der Schneidkopf mit den beiden Stellschrauben nachjustiert.',
      `Das Schutzglas (${geEt(m, 'schutzglas')}) wird nur über die staubdichte Wechselschublade getauscht, mit Fingerlingen und ohne die Glasfläche zu berühren. Die Fokuslage stellt der motorische Schneidkopf aus der Schneidtabelle ein; von Hand wird sie nur nach Rücksprache mit der Servicetechnik geändert.`,
    )],
    ['Reinigung', geAbs(
      `Die ${w.schubladen} Schlackeschubladen unter dem Schneidbereich werden bei Schichtende geleert.`,
      `Die Lamellen des Auflagerosts werden wöchentlich entschlackt und bei starkem Abbrand gedreht oder getauscht; ein Satz für eine Palette hat ${w.lamellen} Lamellen.`,
      'Das Schutzglas wird nur mit fusselfreien Reinigungstüchern und Isopropanol gereinigt. Kabine und Laserschutzfenster werden mit mildem Reiniger abgewischt, nie mit Druckluft ausgeblasen.',
    )],
    ['Außerbetriebnahme', geAbs(
      `Zum Schichtende: Programm beenden, Laserquelle ausschalten und die Gasversorgung an der Entnahmestelle schließen. Das Kühlaggregat läuft noch ${w.nachlauf_min} Minuten nach und schaltet sich selbst ab.`,
      `Bleibt die ${n} länger als ${w.lager_wochen} Wochen außer Betrieb oder droht Frost in der Halle, lässt die Servicetechnik das Kühlwasser (${Z(m.kuehlwasser_l)} l) ab und bläst die Laserquelle trocken.`,
      `Bei der endgültigen Außerbetriebnahme werden Hydrauliköl des Palettenwechslers (${Z(m.hydraulik_l)} l HLP 46), Getriebeöl (${Z(m.getriebe_l)} l CLP 220), Kühlwasser und die Filterpatronen mit Schneidstaub getrennt entsorgt. Die Laserquelle baut nur der Service aus.`,
    )],
  ];
}

// ---------------------------------------------------------------- Wartungsanleitung

function geWartung(m, w, r) {
  const n = m.name;
  const k = Z(w.klein_h);
  const G = Z(w.gross_h);
  const ki = 'alle ' + k + ' h';
  const gi = 'alle ' + G + ' h';
  const kss = 'Kühlschmierstoff 6 bis 8 %';
  const uebersicht = geAbs(
    `Die Wartung der ${n} ist in fünf Stufen gegliedert: täglich, wöchentlich, kleine Inspektion alle ${k} Betriebsstunden, große Inspektion alle ${G} Betriebsstunden und eine jährliche Prüfung durch den Service. Die Steuerung zählt die Betriebsstunden (h) und erinnert ${w.erinnerung_h} Stunden vor jeder Fälligkeit.`,
    r.wahl([`Jede Wartung wird mit Datum und Stundenstand im Wartungsheft eingetragen. Im Zweischichtbetrieb entspricht die kleine Inspektion etwa ${Math.round(w.klein_h / 80)} Wochen.`,
      `Im Zweischichtbetrieb ist die kleine Inspektion etwa alle ${Math.round(w.klein_h / 80)} Wochen fällig. Eingetragen wird jede Wartung mit Datum und Stundenstand im Wartungsheft.`]),
  );
  let abschnitte;
  let zeilen;
  if (m.kurz === 'DZ') {
    abschnitte = [
      geAbs('Konzentration des Kühlschmierstoffs mit dem Refraktometer prüfen (Soll 6 bis 8 %) und bei Bedarf nachdosieren. Hydraulikölstand am Schauglas ablesen; liegt er unter der Marke, wird HLP 46 nachgefüllt.',
        `Kondensat an der Wartungseinheit der Druckluft ablassen und den Druck prüfen (mindestens ${Z(w.druckluft_min, 1)} bar). Abstreifer der Teleskopabdeckungen auf Risse sichten.`),
      geAbs(`Spannfutter (${Z(m.futter_mm)} mm) mit LR-Fett EP2 abschmieren: ${w.fett_hub} Hübe der Fettpresse je Schmiernippel, danach das Futter ohne Werkstück fünfmal öffnen und schließen.`,
        'Siebkorb im Kühlschmierstoff-Tank reinigen und die Lüftermatte des Schaltschranks sichten; bei starker Verschmutzung wird sie sofort getauscht.'),
      geAbs(`Alle ${k} Betriebsstunden wird die Zentralschmierung mit LR-Fett EP2 aufgefüllt (Behälter ${Z(m.zentralschmierung_kg)} kg) und das Filterelement des Kühlschmierstoffs gewechselt (${geEt(m, 'kssfilter')}).`,
        `Zusätzlich werden die Riemen des Spindelantriebs auf Risse und Spannung geprüft und die Filtermatte des Spindelkühlaggregats (${geEt(m, 'filtermatte')}) getauscht.`),
      geAbs(`Alle ${G} Betriebsstunden: Hydrauliköl wechseln (HLP 46, Füllmenge ${Z(m.hydraulik_l)} l) und dabei den Hydraulikfilter (${geEt(m, 'hydraulikfilter')}) tauschen. Getriebeöl des Spindelgetriebes wechseln (CLP 220, ${Z(m.getriebe_l)} l).`,
        `Kühlschmierstoff vollständig ablassen (${Z(m.kss_l)} l), Tank und Leitungen reinigen und neu ansetzen.`),
      geAbs(`Einmal im Jahr prüft die Servicetechnik Türzuhaltung, Zustimmtaster, Not-Halt-Taster und die Spannkraftüberwachung (Abschaltung unter ${w.spanndruck_min} bar). Der Vorfülldruck des Hydraulikspeichers muss ${w.speicher_bar} bar betragen.`,
        `Eine Sichtscheibe, die älter als ${w.scheibe_jahre} Jahre ist, wird bei dieser Prüfung getauscht. Das Ergebnis bestätigt der Service im Wartungsheft.`),
    ];
    zeilen = [
      ['Konzentration Kühlschmierstoff prüfen', 'täglich', kss, 'nach Bedarf'],
      ['Hydraulikölstand prüfen', 'täglich', 'HLP 46', 'bis zur Marke'],
      ['Spannfutter abschmieren', 'wöchentlich', 'LR-Fett EP2', w.fett_hub + ' Hübe je Nippel'],
      ['Siebkorb reinigen', 'wöchentlich', '–', '–'],
      ['Zentralschmierung auffüllen', ki, 'LR-Fett EP2', Z(m.zentralschmierung_kg) + ' kg'],
      ['Filterelement Kühlschmierstoff wechseln', ki, geEt(m, 'kssfilter'), '1 Stück'],
      ['Hydrauliköl wechseln', gi, 'HLP 46', Z(m.hydraulik_l) + ' l'],
      ['Hydraulikfilter wechseln', gi, geEt(m, 'hydraulikfilter'), '1 Stück'],
      ['Getriebeöl Spindelgetriebe wechseln', gi, 'CLP 220', Z(m.getriebe_l) + ' l'],
      ['Kühlschmierstoff erneuern', gi, kss, Z(m.kss_l) + ' l'],
      ['Sicherheitsprüfung durch den Service', 'jährlich', '–', '–'],
    ];
  } else if (m.kurz === 'FS') {
    abschnitte = [
      geAbs('Konzentration des Kühlschmierstoffs mit dem Refraktometer prüfen (Soll 6 bis 8 %). Magnetspannplatte abziehen und Grat mit dem Abziehstein entfernen.',
        `Hydraulikölstand am Schauglas des Tischantriebs ablesen und den Vliesvorrat des Papierbandfilters prüfen; eine Rolle reicht an der ${n} für etwa ${w.vlies_schichten} Schichten.`),
      geAbs(`Schleifscheibe (Ø ${Z(m.scheibe_d_mm)} mm) bei stehender Spindel auf Ausbrüche und Risse sichten. Abstreifer der Querführung reinigen und die Lamellen am Lüfter des Hydraulikaggregats absaugen.`,
        'Den Abrichtdiamanten um ein Achtel drehen, damit er gleichmäßig verschleißt.'),
      geAbs(`Alle ${k} Betriebsstunden wird die Zentralschmierung der Querführung mit LR-Fett EP2 aufgefüllt (Behälter ${Z(m.zentralschmierung_kg)} kg) und der Hydraulikfilter (${geEt(m, 'hydraulikfilter')}) gewechselt.`,
        `Der Kühlluftfilter der Spindel (${geEt(m, 'filtermatte')}) wird geprüft und bei Verschmutzung getauscht.`),
      geAbs(`Alle ${G} Betriebsstunden: Hydrauliköl wechseln (HLP 46, Füllmenge ${Z(m.hydraulik_l)} l) und Getriebeöl der Vertikalzustellung wechseln (CLP 220, ${Z(m.getriebe_l)} l).`,
        `Der Kühlschmierstoff wird vollständig erneuert (${Z(m.kss_l)} l); dabei werden Tank und Schlammbehälter gereinigt.`),
      geAbs('Einmal im Jahr prüft die Servicetechnik die Schutzhaube der Schleifscheibe auf Verformung und festen Sitz sowie die Spannflansche.',
        `Die Spannkraftüberwachung der Magnetspannplatte muss unter ${Z(w.magnet_a, 1)} A abschalten. Not-Halt und Türüberwachung der Spritzschutzkabine werden ebenfalls geprüft und im Wartungsheft bestätigt.`),
    ];
    zeilen = [
      ['Konzentration Kühlschmierstoff prüfen', 'täglich', kss, 'nach Bedarf'],
      ['Magnetspannplatte abziehen und entgraten', 'täglich', '–', '–'],
      ['Hydraulikölstand prüfen', 'täglich', 'HLP 46', 'bis zur Marke'],
      ['Vliesvorrat Papierbandfilter prüfen', 'täglich', 'Filtervlies', '1 Rolle je ' + w.vlies_schichten + ' Schichten'],
      ['Schleifscheibe auf Ausbrüche sichten', 'wöchentlich', '–', '–'],
      ['Zentralschmierung Querführung auffüllen', ki, 'LR-Fett EP2', Z(m.zentralschmierung_kg) + ' kg'],
      ['Hydraulikfilter wechseln', ki, geEt(m, 'hydraulikfilter'), '1 Stück'],
      ['Hydrauliköl wechseln', gi, 'HLP 46', Z(m.hydraulik_l) + ' l'],
      ['Getriebeöl Vertikalzustellung wechseln', gi, 'CLP 220', Z(m.getriebe_l) + ' l'],
      ['Kühlschmierstoff erneuern', gi, kss, Z(m.kss_l) + ' l'],
      ['Schutzhaube und Spannkontrolle prüfen', 'jährlich', '–', '–'],
    ];
  } else {
    abschnitte = [
      geAbs('Schutzglas per Sichtprüfung kontrollieren und die Düse auf Spritzer und Verformung prüfen. Die Abstandsregelung an der Kalibrierplatte kalibrieren.',
        `Die ${w.schubladen} Schlackeschubladen leeren und den Stickstoffdruck an der Entnahmestelle ablesen: Er muss über ${w.n2_warn} bar liegen.`),
      geAbs(`Lamellen des Auflagerosts entschlacken; stark abgebrannte Lamellen (Satz zu ${w.lamellen} Stück) drehen oder tauschen. Zahnstangen und Führungen der X-Achse mit dem Pinsel reinigen, nie mit Druckluft.`,
        'Kühlwasserstand am Kühlaggregat ablesen und die Sichtfenster der Kabine reinigen.'),
      geAbs(`Alle ${k} Betriebsstunden wird die Zentralschmierung der Zahnstangen mit LR-Fett EP2 aufgefüllt (Behälter ${Z(m.zentralschmierung_kg)} kg).`,
        `Die Filtermatten des Kühlaggregats werden getauscht (${geEt(m, 'kuehlfilter')}, ${w.filtermatten} Stück) und der Zustand der Filterpatronen an der Differenzdruckanzeige abgelesen.`),
      geAbs(`Alle ${G} Betriebsstunden: Kühlwasser wechseln (vollentsalztes Wasser mit Korrosionsschutzzusatz, ${Z(m.kuehlwasser_l)} l), Hydrauliköl des Palettenwechslers wechseln (HLP 46, ${Z(m.hydraulik_l)} l) und Getriebeöl des Palettenwechslers wechseln (CLP 220, ${Z(m.getriebe_l)} l).`,
        `Die ${w.patronen} Filterpatronen der Absaugung (${geEt(m, 'filterpatrone')}) werden getauscht.`),
      geAbs('Einmal im Jahr prüft die Servicetechnik Laserschutzkabine, Laserschutzfenster, Türzuhaltungen, Sicherheitsschaltmatte und Not-Halt-Taster.',
        `Außerdem misst sie die Ausgangsleistung der Laserquelle (Nennleistung ${Z(m.laserleistung_kw)} kW). Weicht sie um mehr als ${w.leistung_pct} % ab, wird die Quelle nachgestellt; das Ergebnis steht im Wartungsheft.`),
    ];
    zeilen = [
      ['Schutzglas und Düse prüfen', 'täglich', '–', '–'],
      ['Abstandsregelung kalibrieren', 'täglich', '–', '–'],
      ['Schlackeschubladen leeren', 'täglich', '–', w.schubladen + ' Schubladen'],
      ['Auflagerost entschlacken', 'wöchentlich', '–', w.lamellen + ' Lamellen je Palette'],
      ['Kühlwasserstand prüfen', 'wöchentlich', 'vollentsalztes Wasser', 'bis zur Marke'],
      ['Zentralschmierung auffüllen', ki, 'LR-Fett EP2', Z(m.zentralschmierung_kg) + ' kg'],
      ['Filtermatten Kühlaggregat wechseln', ki, geEt(m, 'kuehlfilter'), w.filtermatten + ' Stück'],
      ['Kühlwasser wechseln', gi, 'vollentsalztes Wasser', Z(m.kuehlwasser_l) + ' l'],
      ['Hydrauliköl Palettenwechsler wechseln', gi, 'HLP 46', Z(m.hydraulik_l) + ' l'],
      ['Getriebeöl Palettenwechsler wechseln', gi, 'CLP 220', Z(m.getriebe_l) + ' l'],
      ['Filterpatronen Absaugung wechseln', gi, geEt(m, 'filterpatrone'), w.patronen + ' Stück'],
      ['Sicherheitsprüfung Kabine und Laserquelle', 'jährlich', '–', '–'],
    ];
  }
  return [
    ['Übersicht der Intervalle', uebersicht],
    ['Täglich vor Schichtbeginn', abschnitte[0]],
    ['Wöchentlich', abschnitte[1]],
    ['Kleine Inspektion', abschnitte[2]],
    ['Große Inspektion', abschnitte[3]],
    ['Jährliche Prüfung durch den Service', abschnitte[4]],
    ['Wartungsplan', geAbs(
      r.wahl([`Übersicht für die ${n}; die Mengen gelten für einen vollständigen Wechsel.`,
        `Wartungsplan der ${n}. Mengenangaben gelten für einen vollständigen Wechsel oder eine volle Füllung.`]),
      geTabelle(['Tätigkeit', 'Intervall', 'Betriebsmittel', 'Menge'], zeilen),
    )],
  ];
}

// ---------------------------------------------------------------- Fehlercodes

// Je Baureihe dieselben Codes; Grenzwert und Massnahme haengen an Werten, die je Groesse verschieden sind.
const GE_CODES = {
  DZ: [
    ['W-601', 'Spindeltemperatur erhöht', (m, w) => `über ${w.spindel_warn} °C`, (m, w) => `Filtermatte ${geEt(m, 'filtermatte')} prüfen, Programm zu Ende fahren`],
    ['E-602', 'Spindeltemperatur zu hoch, Spindel stoppt', (m, w) => `über ${w.spindel_stop} °C`, (m, w) => `${w.abkuehl_min} Minuten abkühlen lassen, Kühlaggregat prüfen`],
    ['E-614', 'Spanndruck zu niedrig', (m, w) => `unter ${w.spanndruck_min} bar`, (m, w) => `Druckminderer auf ${w.spanndruck_soll} bar stellen, Leitungen prüfen`],
    ['W-623', 'Hydraulikdruck niedrig', (m, w) => `unter ${w.hyd_warn} bar`, (m) => `HLP 46 bis zur Marke auffüllen (Tank ${Z(m.hydraulik_l)} l)`],
    ['E-631', 'Revolver nicht verriegelt', (m, w) => `keine Meldung nach ${Z(w.revolver_s, 1)} s`, (m) => `Revolver neu referenzieren, Schalter ${geEt(m, 'revolverschalter')} prüfen`],
    ['W-645', 'Druckluft niedrig', (m, w) => `unter ${Z(w.druckluft_min, 1)} bar`, (m) => `Wartungseinheit prüfen, Filter ${geEt(m, 'druckluftfilter')} tauschen`],
    ['E-652', 'Schleppfehler X-Achse', (m, w) => `über ${Z(w.schlepp_mm, 1)} mm`, (m, w) => `Kollision prüfen, X mit höchstens ${Z(w.einricht_v, 1)} m/min referenzieren`],
    ['E-667', 'Pinolenandruck Reitstock zu gering', (m, w) => `unter ${w.reitstock_kn} kN`, (m, w) => `Andruck auf ${w.reitstock_kn + 2} kN einstellen, Pinole reinigen`],
    ['W-672', 'Kühlschmierstoff-Füllstand niedrig', (m, w) => `unter ${Z(w.kss_warn_l)} l`, (m) => `Tank (${Z(m.kss_l)} l) mit 6 bis 8 % nachfüllen`],
    ['E-688', 'Spindeldrehzahl überschritten', (m, w) => `über ${Z(w.drehzahl_grenze)} 1/min`, (m) => `Drehzahlbegrenzung im Programm auf ${Z(m.drehzahl_max)} 1/min setzen`],
  ],
  FS: [
    ['W-703', 'Spindeltemperatur erhöht', (m, w) => `über ${w.spindel_warn} °C`, (m) => `Kühlluftfilter ${geEt(m, 'filtermatte')} prüfen, Zustellung verringern`],
    ['E-704', 'Spindeltemperatur zu hoch, Spindel stoppt', (m, w) => `über ${w.spindel_stop} °C`, (m, w) => `${w.abkuehl_min} Minuten abkühlen lassen, Lüfter prüfen`],
    ['E-711', 'Haltekraft der Magnetspannplatte zu gering', (m, w) => `Spannstrom unter ${Z(w.magnet_a, 1)} A`, (m) => `nicht schleifen, Sicherung ${geEt(m, 'sicherung')} prüfen`],
    ['E-718', 'Unwucht der Schleifscheibe', (m, w) => `über ${Z(w.unwucht, 1)} mm/s`, (m) => `Scheibe Ø ${Z(m.scheibe_d_mm)} mm neu auswuchten und abrichten`],
    ['W-724', 'Hydrauliköltemperatur erhöht', (m, w) => `über ${w.hyd_temp} °C`, (m) => `Ölstand prüfen (HLP 46, ${Z(m.hydraulik_l)} l), Lüfter reinigen`],
    ['E-731', 'Tisch überfährt den Umsteuerpunkt', (m, w) => `Überlauf über ${w.umsteuer_mm} mm`, (m) => `Umsteuernocken prüfen, Tisch höchstens ${Z(m.tisch_v_max_m_min)} m/min`],
    ['W-742', 'Kühlschmierstoff-Füllstand niedrig', (m, w) => `unter ${Z(w.kss_warn_l)} l`, (m) => `Tank (${Z(m.kss_l)} l) mit 6 bis 8 % nachfüllen`],
    ['E-756', 'Schleifscheibe unter Mindestdurchmesser', (m, w) => `Ø unter ${Z(w.scheibe_min)} mm`, (m, w) => `Scheibe tauschen (neu Ø ${Z(m.scheibe_d_mm)} mm), Probelauf ${w.probelauf_min} Minuten`],
    ['E-783', 'Schleppfehler Vertikalachse', (m, w) => `über ${Z(w.schlepp_mm, 2)} mm`, (m) => `Kollision prüfen, Getriebeöl CLP 220 (${Z(m.getriebe_l)} l) prüfen`],
  ],
  LS: [
    ['W-802', 'Kühlwassertemperatur erhöht', (m, w) => `über ${w.kuehl_warn} °C`, (m) => `Lamellen des Kühlaggregats reinigen, Wasserstand (${Z(m.kuehlwasser_l)} l) prüfen`],
    ['E-803', 'Kühlwassertemperatur zu hoch, Laser aus', (m, w) => `über ${w.kuehl_stop} °C`, (m, w) => `${w.abkuehl_min} Minuten abkühlen lassen, Kühlaggregat prüfen`],
    ['E-815', 'Schutzglas verschmutzt', (m, w) => `Streulicht über ${w.streulicht} %`, (m) => `Schutzglas reinigen oder tauschen (${geEt(m, 'schutzglas')})`],
    ['E-821', 'Kollision Schneidkopf', (m, w) => `Auslenkung über ${Z(w.kollision_mm, 1)} mm`, (m, w) => `Kopf mit höchstens ${Z(w.einricht_v, 1)} m/min freifahren, Abstandsregelung kalibrieren`],
    ['W-828', 'Stickstoffdruck niedrig', (m, w) => `unter ${w.n2_warn} bar`, (m, w) => `Versorgung prüfen, Stickstoffschnitte erst ab ${w.n2_warn + 2} bar fortsetzen`],
    ['E-834', 'Palettenwechsel nicht abgeschlossen', (m, w) => `Endlage nach ${w.palette_s} s nicht erreicht`, (m) => `Wechselbereich räumen, HLP 46 (${Z(m.hydraulik_l)} l) prüfen`],
    ['W-846', 'Filterpatronen der Absaugung zugesetzt', (m, w) => `Differenzdruck über ${Z(w.filter_pa)} Pa`, (m) => `Abreinigung starten, Patronen ${geEt(m, 'filterpatrone')} prüfen`],
    ['E-857', 'Laserleistung unter Sollwert', (m, w) => `Abweichung über ${w.leistung_pct} %`, (m) => `Schutzglas und Düse prüfen, Leistungsmessung (Nennleistung ${Z(m.laserleistung_kw)} kW)`],
    ['W-866', 'Fettbehälter der Zentralschmierung fast leer', (m, w) => `Inhalt unter ${Z(w.schmier_warn_kg)} kg`, (m) => `LR-Fett EP2 nachfüllen (Behälter ${Z(m.zentralschmierung_kg)} kg)`],
    ['E-879', 'Gleichlauffehler Portal X1/X2', (m, w) => `Abweichung über ${Z(w.gleichlauf_mm, 2)} mm`, (m) => `nicht quittieren, Zahnstangen (${Z(m.weg_x_mm)} mm) prüfen, Service-Ticket Priorität 1`],
  ],
};

function geDetails(m, w, r) {
  const n = m.name;
  if (m.kurz === 'DZ') {
    return [
      ['W-601 und E-602 Spindeltemperatur', `W-601 meldet eine Spindeltemperatur über ${w.spindel_warn} °C; das laufende Programm wird zu Ende gefahren. Die Filtermatte des Spindelkühlaggregats (${geEt(m, 'filtermatte')}) wird geprüft und bei Verschmutzung getauscht. Steigt die Temperatur über ${w.spindel_stop} °C, stoppt die Spindel mit E-602. Die ${n} muss dann ${w.abkuehl_min} Minuten abkühlen, bevor sie wieder startet; kommt E-602 danach erneut, wird ein Service-Ticket mit Priorität 2 angelegt.`],
      ['E-614 Spanndruck', `E-614 bedeutet: Der Spanndruck des Futters liegt unter ${w.spanndruck_min} bar. Die Spindel stoppt sofort, das Futter bleibt geschlossen. ${r.wahl(['Das Werkstück wird nicht von Hand gelöst;', 'Nicht von Hand lösen, sondern'])} zuerst Hydraulikölstand und Druckminderer prüfen, Sollwert für Stahlwerkstücke ${w.spanndruck_soll} bar. Leckt eine Leitung am Spannzylinder, bleibt die Maschine aus, bis die Servicetechnik sie getauscht hat.`],
      ['E-631 Revolververriegelung', `E-631 erscheint, wenn der Revolver nach dem Schwenken länger als ${Z(w.revolver_s, 1)} s keine Verriegelung meldet. Revolver im Handbetrieb auf Station 1 schwenken und die Referenzfahrt des Revolvers starten. Häufigste Ursache sind Späne an der Verzahnung; kommt der Fehler trotz Reinigung wieder, ist meist der Näherungsschalter ${geEt(m, 'revolverschalter')} defekt.`],
      ['E-652 Schleppfehler X-Achse', `E-652 meldet einen Schleppfehler der X-Achse über ${Z(w.schlepp_mm, 1)} mm, meist nach einer Kollision des Revolvers. Erst Revolver und Werkstück auf Schäden prüfen, dann einmal quittieren und die X-Achse im Einrichtbetrieb mit höchstens ${Z(w.einricht_v, 1)} m/min referenzieren. Kommt E-652 erneut, wird nicht weitergefahren, sondern ein Service-Ticket mit Priorität 1 angelegt.`],
    ];
  }
  if (m.kurz === 'FS') {
    return [
      ['W-703 und E-704 Spindeltemperatur', `W-703 warnt bei einer Spindeltemperatur über ${w.spindel_warn} °C. Der Kühlluftfilter (${geEt(m, 'filtermatte')}) wird geprüft und die Zustellung je Hub verringert; der Schleifzyklus läuft zu Ende. Über ${w.spindel_stop} °C stoppt die Spindel mit E-704. Die ${n} kühlt dann ${w.abkuehl_min} Minuten ab, erst danach wird quittiert und mit verringerter Zustellung weitergeschliffen.`],
      ['E-711 Magnetspannplatte', `E-711 bedeutet: Der Spannstrom der Magnetspannplatte liegt unter ${Z(w.magnet_a, 1)} A, die Haltekraft reicht nicht. Tisch und Spindel stoppen sofort; das Werkstück wird erst abgenommen, wenn die Scheibe steht. Steckverbindung am Tisch und die Sicherung des Steuergeräts (${geEt(m, 'sicherung')}) prüfen und die Platte vor dem nächsten Schliff mit der Prüftaste testen.`],
      ['E-718 und E-756 Schleifscheibe', `E-718 meldet eine Unwucht der Schleifscheibe mit einer Schwinggeschwindigkeit über ${Z(w.unwucht, 1)} mm/s. Die Scheibe wird mit Flansch abgenommen, auf dem Auswuchtbock neu ausgewuchtet und abgerichtet. E-756 sperrt den Start, wenn die Scheibe durch Abrichten unter Ø ${Z(w.scheibe_min)} mm gekommen ist; sie wird gegen eine neue Scheibe Ø ${Z(m.scheibe_d_mm)} × ${Z(m.scheibe_b_mm)} mm getauscht, danach folgt ein Probelauf von ${w.probelauf_min} Minuten.`],
    ];
  }
  return [
    ['W-802 und E-803 Kühlwasser', `W-802 warnt, wenn das Kühlwasser der Laserquelle über ${w.kuehl_warn} °C steigt. Lamellen des Kühlaggregats absaugen und den Wasserstand prüfen (Füllmenge ${Z(m.kuehlwasser_l)} l vollentsalztes Wasser). Über ${w.kuehl_stop} °C schaltet E-803 den Laser ab; die Laserquelle bleibt ${w.abkuehl_min} Minuten aus, bevor sie wieder angefordert wird.`],
    ['E-815 Schutzglas', `E-815 meldet ein verschmutztes Schutzglas: Das Streulicht am Sensor liegt über ${w.streulicht} % des Referenzwerts. Schutzglas über die Wechselschublade ausbauen und gegen Licht prüfen; leichte Beläge werden mit Isopropanol entfernt, Einbrände oder Spritzer bedeuten Tausch (${geEt(m, 'schutzglas')}). Danach wird der Sensor mit der Taste Referenz Schutzglas neu abgeglichen.`],
    ['E-821 Kollision Schneidkopf', `E-821 erscheint, wenn die Magnetkupplung des Schneidkopfs um mehr als ${Z(w.kollision_mm, 1)} mm auslenkt, meist durch hochstehende Teile. Kopf im Einrichtbetrieb mit höchstens ${Z(w.einricht_v, 1)} m/min freifahren, Kupplung einrasten lassen und die Düse auf Beschädigung prüfen. Danach Abstandsregelung kalibrieren und den Zentriertest machen.`],
    ['E-834 Palettenwechsel', `E-834 bedeutet: Der Palettenwechsler hat seine Endlage nicht innerhalb von ${w.palette_s} s erreicht (normal ${Z(m.palettenwechsel_s)} s). Wechselbereich auf Schlacke, Restgitter und hochstehende Teile prüfen und den Wechsel mit dem Handbediengerät im Einrichtbetrieb zu Ende fahren. Hydraulikölstand prüfen (HLP 46, ${Z(m.hydraulik_l)} l); bei Ölverlust bleibt der Wechsler stehen, bis der Service ihn geprüft hat.`],
  ];
}

function geFehlercodes(m, w, r, andere) {
  const n = m.name;
  const stopp = m.kurz === 'LS' ? 'Achsen und Laser' : 'Vorschub und Spindel';
  return [
    ['Aufbau der Codes', geAbs(
      `Die Steuerung der ${n} meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe ${m.baureihe} beginnen mit der Ziffer ${m.codegruppe}.`,
      r.wahl([`Bei einem E-Code stoppen ${stopp} sofort; quittiert wird mit Reset, nachdem die Ursache behoben ist. Bei einem W-Code läuft das aktuelle Programm zu Ende, ein neuer Start ist erst nach dem Quittieren möglich.`,
        `Ein E-Code stoppt ${stopp} sofort, quittiert wird erst nach Behebung der Ursache mit Reset. Ein W-Code lässt das laufende Programm zu Ende laufen; neu gestartet wird erst nach dem Quittieren.`]),
      `Die Grenzwerte in dieser Liste gelten nur für die ${n}. Die ${andere[0]} und die ${andere[1]} melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.`,
      `Der Meldespeicher hält die letzten ${w.meldespeicher} Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als ${w.wiederholung}-mal in einer Schicht, wird ein Service-Ticket angelegt.`,
    )],
    ['Codeliste', geAbs(
      `Grenzwerte und Maßnahmen für die ${n}:`,
      geTabelle(['Code', 'Bedeutung', 'Grenzwert', 'Maßnahme'],
        GE_CODES[m.kurz].map(([code, bed, gw, mn]) => [code, bed, gw(m, w), mn(m, w)])),
    )],
    ...geDetails(m, w, r),
  ];
}

// ---------------------------------------------------------------- Produktdatenblatt (Vertrieb)

const GE_OPTIONEN = {
  DZ: { faktor: [1, 1.3, 1.75], liste: [['Angetriebene Werkzeuge mit C-Achse', 18500], ['Y-Achse für außermittiges Bohren und Fräsen', 27000],
    ['Gegenspindel', 39000], ['Stangenlader', 22500], ['Hochdruck-Kühlmittelanlage 40 bar', 8200],
    ['Messtaster für Werkzeugvermessung', 5400], ['Ölnebelabscheider', 4100]], lang: 'Gegenspindel' },
  FS: { faktor: [1, 1.4, 2.1], liste: [['Automatische Abrichteinrichtung über Tisch', 9600], ['Elektropermanent-Magnetspannplatte', 6300],
    ['Magnetabscheider als Vorabscheider', 3200], ['Ölnebelabsaugung', 4200], ['In-Prozess-Messsteuerung', 11400],
    ['Automatisches Auswuchtsystem', 8700], ['Profilschleif-Software', 3900]], lang: 'In-Prozess-Messsteuerung' },
  LS: { faktor: [1, 1.35, 1.8], liste: [['Lade- und Entladeautomatik', 94000], ['Düsenwechsler, automatisch', 23500],
    ['Kamera zur Blechlageerkennung', 14200], ['Fasenschneidkopf bis 45°', 37000], ['Rohrschneideinrichtung', 66000],
    ['Schlackeförderband', 12600]], lang: 'Lade- und Entladeautomatik' },
};

function geProdukt(m, w, r, reihe) {
  const n = m.name;
  const g = m.groesse - 1;
  const o = GE_OPTIONEN[m.kurz];
  const preise = o.liste.map(([name, basis]) => [name, Math.round(basis * o.faktor[g] * r.stufe(0.94, 1.06, 0.01) / 100) * 100]);
  const plus = r.ganz(2, 4);
  let kurzdaten;
  let ausstattung;
  let argumente;
  let kennwert;
  if (m.kurz === 'DZ') {
    kurzdaten = `Drehdurchmesser bis ${Z(m.drehdurchmesser_mm)} mm, Drehlänge bis ${Z(m.drehlaenge_mm)} mm, Stangendurchlass ${Z(m.stangendurchlass_mm)} mm. Hauptspindel bis ${Z(m.drehzahl_max)} 1/min mit ${Z(m.spindelleistung_kw)} kW, Revolver mit ${m.revolver_stationen} Stationen VDI ${m.vdi}, Eilgang ${Z(m.eilgang_m_min)} m/min. Anschlussleistung ${Z(m.anschlussleistung_kva)} kVA, Gewicht ${Z(m.gewicht_kg)} kg, Stellfläche ${Z(m.laenge_m, 1)} × ${Z(m.breite_m, 1)} m.`;
    ausstattung = `Zur Grundausstattung der ${n} gehören das hydraulische Dreibackenfutter ${Z(m.futter_mm)} mm, der Werkzeugrevolver mit ${m.revolver_stationen} Stationen, der hydraulische Reitstock, der Späneförderer, die Kühlschmierstoffanlage mit ${Z(m.kss_l)} l Tank und die Zentralschmierung. Messtaster und Stangenlader sind nicht enthalten.`;
    argumente = [`Drehdurchmesser bis ${Z(m.drehdurchmesser_mm)} mm bei einer Stellfläche von nur ${Z(m.laenge_m, 1)} × ${Z(m.breite_m, 1)} m.`,
      `Stangendurchlass ${Z(m.stangendurchlass_mm)} mm für die wirtschaftliche Fertigung von der Stange.`,
      `Eilgang ${Z(m.eilgang_m_min)} m/min in X und Z verkürzt die Nebenzeiten.`,
      `Spindelleistung ${Z(m.spindelleistung_kw)} kW (S1) bis ${Z(m.drehzahl_max)} 1/min für hohe Zerspanleistung in Stahl.`,
      `Revolver mit ${m.revolver_stationen} Stationen VDI ${m.vdi}: weniger Umrüsten bei Teilefamilien.`];
    kennwert = `Drehdurchmesser bis ${Z(m.drehdurchmesser_mm)} mm`;
  } else if (m.kurz === 'FS') {
    kurzdaten = `Schleiffläche ${Z(m.schleiflaenge_mm)} × ${Z(m.schleifbreite_mm)} mm, Abstand Tisch bis Scheibenmitte bis ${Z(m.schleifhoehe_mm)} mm, Tischbelastung bis ${Z(m.tischlast_kg)} kg. Schleifspindel ${Z(m.spindelleistung_kw)} kW mit ${Z(m.drehzahl_max)} 1/min, Scheibe Ø ${Z(m.scheibe_d_mm)} × ${Z(m.scheibe_b_mm)} mm, Tischgeschwindigkeit 1 bis ${Z(m.tisch_v_max_m_min)} m/min. Anschlussleistung ${Z(m.anschlussleistung_kva)} kVA, Gewicht ${Z(m.gewicht_kg)} kg, Stellfläche ${Z(m.laenge_m, 1)} × ${Z(m.breite_m, 1)} m.`;
    ausstattung = `Zur Grundausstattung der ${n} gehören die Magnetspannplatte ${Z(m.schleiflaenge_mm)} × ${Z(m.schleifbreite_mm)} mm, das Handabrichtgerät auf dem Tisch, die Spritzschutzkabine, eine Erstausstattung mit Schleifscheibe und die Kühlschmierstoffanlage mit Papierbandfilter und ${Z(m.kss_l)} l Tank.`;
    argumente = [`Schleiffläche ${Z(m.schleiflaenge_mm)} × ${Z(m.schleifbreite_mm)} mm auf nur ${Z(m.laenge_m, 1)} × ${Z(m.breite_m, 1)} m Stellfläche.`,
      `Zustellung der Vertikalachse in Schritten von 1 µm.`,
      `Tischbelastung bis ${Z(m.tischlast_kg)} kg einschließlich Spannmittel.`,
      `Papierbandfilter serienmäßig: sauberer Kühlschmierstoff ohne Aufpreis, Tank ${Z(m.kss_l)} l.`,
      `Schleifspindel ${Z(m.spindelleistung_kw)} kW für Scheiben bis Ø ${Z(m.scheibe_d_mm)} mm.`];
    kennwert = `Schleiffläche ${Z(m.schleiflaenge_mm)} × ${Z(m.schleifbreite_mm)} mm`;
  } else {
    kurzdaten = `Faserlaser ${Z(m.laserleistung_kw)} kW, Arbeitsbereich ${Z(m.weg_x_mm)} × ${Z(m.weg_y_mm)} mm, Blechdicke bis ${Z(m.baustahl_mm)} mm Baustahl, ${Z(m.edelstahl_mm)} mm Edelstahl und ${Z(m.aluminium_mm)} mm Aluminium. Positioniergeschwindigkeit ${Z(m.positionier_m_min)} m/min, Palettenwechsel in ${Z(m.palettenwechsel_s)} s, Palettenlast ${Z(m.palettenlast_kg)} kg. Anschlussleistung ${Z(m.anschlussleistung_kva)} kVA, Gewicht ${Z(m.gewicht_kg)} kg, Stellfläche ${Z(m.laenge_m, 1)} × ${Z(m.breite_m, 1)} m.`;
    ausstattung = `Zur Grundausstattung der ${n} gehören die Laserquelle ${Z(m.laserleistung_kw)} kW mit Kühlaggregat, der Palettenwechsler mit zwei Paletten, die Laserschutzkabine, der motorische Schneidkopf mit kapazitiver Abstandsregelung und die Absaugung mit ${Z(m.absaugung_m3_h)} m³/h. Schlackeschubladen sind enthalten, das Schlackeförderband nicht.`;
    argumente = [`Faserlaser ${Z(m.laserleistung_kw)} kW schneidet Baustahl bis ${Z(m.baustahl_mm)} mm.`,
      `Palettenwechsel in ${Z(m.palettenwechsel_s)} Sekunden: Bestücken während des Schneidens.`,
      `Positioniergeschwindigkeit ${Z(m.positionier_m_min)} m/min bei ${Z(m.beschleunigung_g, 1)} g Beschleunigung.`,
      `Blechformat ${Z(m.weg_x_mm)} × ${Z(m.weg_y_mm)} mm auf zwei Wechselpaletten mit je ${Z(m.palettenlast_kg)} kg.`,
      `Absaugung mit ${Z(m.absaugung_m3_h)} m³/h serienmäßig.`];
    kennwert = `Blechformat bis ${Z(m.weg_x_mm)} × ${Z(m.weg_y_mm)} mm`;
  }
  const namen = reihe.map((x) => x.name);
  const lage = ['kleinste', 'mittlere', 'größte'][g];
  const nachbar = [
    `Wer mehr braucht, ist mit der ${namen[1]} richtig.`,
    `Darunter liegt die ${namen[0]}, darüber die ${namen[2]}.`,
    `Sie ist für Werkstücke gedacht, die für die ${namen[1]} zu groß sind.`][g];
  return [
    ['Listenpreis', geAbs(
      `Der Listenpreis der Grundmaschine ${n} beträgt ${Z(m.listenpreis_eur)} € netto (Preisstand 2026). Gefertigt wird die ${n} im ${m.werk}; geliefert wird ab Werk nach den Allgemeinen Liefer- und Zahlungsbedingungen.`,
      r.wahl(['Im Listenpreis enthalten sind Aufstellung und Inbetriebnahme durch den Service sowie ein Tag Bedienereinweisung beim Kunden.',
        'Aufstellung und Inbetriebnahme durch den Service und ein Tag Bedienereinweisung beim Kunden sind im Listenpreis enthalten.']),
    )],
    ['Technische Kurzdaten', kurzdaten],
    ['Grundausstattung', ausstattung],
    ['Optionen', geAbs(
      `Preise je Option für die ${n}, netto, Preisstand 2026:`,
      geTabelle(['Option', 'Preis netto'], preise.map(([name, p]) => [name, Z(p) + ' €'])),
    )],
    ['Lieferzeit', geAbs(
      `Die Standardlieferzeit der ${n} beträgt ${m.lieferzeit_wochen} Wochen ab Auftragsbestätigung. Mit der Option ${o.lang} verlängert sie sich um ${plus} Wochen.`,
      r.wahl(['Aufstellung und Inbetriebnahme plant der Service nach Eingang der Auftragsbestätigung; der Termin wird mit der Lieferung abgestimmt.',
        'Den Termin für Aufstellung und Inbetriebnahme stimmt der Service mit dem Liefertermin ab.']),
    )],
    ['Verkaufsargumente', r.mische(argumente).slice(0, 3).join(' ')],
    ['Einordnung in die Baureihe', `Die ${n} ist die ${lage} von drei Größen der Baureihe ${m.baureihe} (${namen.join(', ')}), ${kennwert}. ${nachbar}`],
  ];
}

// ---------------------------------------------------------------- Erzeugen

function geMaschinen() {
  const reihen = {};
  for (const b of GE_TABELLE.baureihen) reihen[b.kuerzel] = b;
  return GE_TABELLE.maschinen.map((x) => Object.assign({}, reihen[x.baureihe], x));
}

function geKurzname(m) {
  return m.name.toLowerCase().replace(/\s+/g, '-');
}

// Alle 36 Dokumente zu einem Startwert, sortiert nach Dateiname. pdf: true -> Quelle eines PDF-Dokuments.
function geErzeuge(seed) {
  if (seed === undefined) seed = GE_SEED;
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error('Startwert muss eine ganze Zahl ab 0 sein: ' + seed);
  const alle = geMaschinen();
  const aus = [];
  for (const m of alle) {
    const w = geWerte(seed, m);
    const reihe = alle.filter((x) => x.baureihe === m.baureihe);
    const andere = reihe.filter((x) => x.name !== m.name).map((x) => x.name);
    const typen = [
      ['SV', 13 + 3 * m.m, 'Service', `Betriebsanleitung ${m.typ} ${m.name}`, 'betriebsanleitung',
        (r) => ({ DZ: geBaDZ, FS: geBaFS, LS: geBaLS })[m.kurz](m, w, r)],
      ['SV', 14 + 3 * m.m, 'Service', `Wartungsanleitung ${m.name}`, 'wartung', (r) => geWartung(m, w, r)],
      ['SV', 15 + 3 * m.m, 'Service', `Fehlercodes der Steuerung ${m.name}`, 'fehlercodes', (r) => geFehlercodes(m, w, r, andere)],
      ['VT', 8 + m.m, 'Vertrieb', `Produktdatenblatt ${m.name} (Vertrieb)`, 'produktdaten', (r) => geProdukt(m, w, r, reihe)],
    ];
    for (const [praefix, nr, abteilung, titel, art, bau] of typen) {
      const id = praefix + '-' + String(nr).padStart(2, '0');
      const r = geZufall(seed, 'dok/' + id);
      const kopf = { id, titel, abteilung, fassung: r.ganz(1, 6), stand: geStand(r) };
      aus.push({ datei: id + '_' + art + '-' + geKurzname(m) + '.md', text: geText(kopf, bau(r)), pdf: GE_PDF.includes(id) });
    }
  }
  return aus.sort((a, b) => (a.datei < b.datei ? -1 : 1));
}

// ---------------------------------------------------------------- Aufruf von der Kommandozeile

function geCli(argv) {
  let ordner = null;
  let seed = String(GE_SEED);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seed') seed = argv[++i];
    else if (a.startsWith('--seed=')) seed = a.slice(7);
    else if (!ordner && !a.startsWith('--')) ordner = a;
    else throw new Error('Unbekanntes Argument: ' + a);
  }
  if (!ordner) throw new Error('Aufruf: node werkzeuge/generator.js <ausgabeordner> [--seed N]');
  if (!/^\d+$/.test(String(seed || ''))) throw new Error('--seed braucht eine ganze Zahl ab 0');
  const doks = geErzeuge(Number(seed));
  const pdfOrdner = path.join(ordner, 'pdf-quellen');
  fs.mkdirSync(pdfOrdner, { recursive: true });
  for (const d of doks) fs.writeFileSync(path.join(d.pdf ? pdfOrdner : ordner, d.datei), d.text, 'utf8');
  const pdf = doks.filter((d) => d.pdf).length;
  console.log('Startwert ' + seed + ': ' + (doks.length - pdf) + ' Dokumente nach ' + ordner + ', ' + pdf + ' PDF-Quellen nach ' + pdfOrdner);
}

if (require.main === module) {
  try {
    geCli(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
}

module.exports = { GE_SEED, GE_PDF, GE_TABELLE, geZufall, geZahl, geWerte, geMaschinen, geErzeuge };
