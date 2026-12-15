// Wissensassistent, Kernlogik: Dokumente in Suchstuecke zerlegen - drei Varianten fuer die Messreihe.
//
// Werkzeug zum Einlesen (seit 15.12.2026 in werkzeuge/, laeuft nicht im Workflow). Ohne Abhaengigkeit. Eingabe ist ein Dokument aus koLies (korpus.js).
// Jedes Stueck traegt Dokument, Abteilung und die Abschnitte, die es beruehrt; daraus entsteht die Quellenangabe.
// Ein Stueck gehoert immer zu genau einem Dokument und damit zu genau einer Abteilung (der SQL-Filter haengt daran).
//
//   A  feste Laenge: Fenster ueber den ganzen Text (Ueberschriften inline), opt.zeichen lang, opt.ueberlappung
//      Zeichen Ueberlappung, geschnitten an Leerraum. Ein Stueck kann mehrere Abschnitte beruehren.
//   B  je Abschnitt: nur der Abschnittstext; laenger als opt.maxZeichen -> an Satzgrenzen geteilt, gleiche Nummer.
//   C  je Abschnitt mit Kopf: wie B, davor "<Dokumenttitel> - <Nr> <Abschnittstitel>" als Zusammenhang.
// Tabellen (Zeilen, die mit "|" beginnen; seit 15.12.2026, grosser Bestand) teilen B und C nie an Satzgrenzen, sondern nur
// zwischen Zeilen, und jedes Teil traegt Kopf- und Trennzeile: so steht jeder Zellwert mit Spalten- und Zeilenbezug in einem
// Stueck. Abschnitte ohne Tabelle werden genau wie vorher zerlegt.
//
// Stueck: { id, dokument, titel, abteilung, variante, nr, abschnitte: ['2', ...], text } (A zusaetzlich von, bis).

var CH_VARIANTEN = ['A', 'B', 'C'];
var CH_VORGABE = { zeichen: 600, ueberlappung: 120, maxZeichen: 1200 };

function chOpt(opt) {
  const o = Object.assign({}, CH_VORGABE, opt || {});
  if (!(Number.isInteger(o.zeichen) && o.zeichen >= 50)) throw new Error('zeichen muss eine ganze Zahl ab 50 sein');
  if (!(Number.isInteger(o.ueberlappung) && o.ueberlappung >= 0 && o.ueberlappung < o.zeichen / 2)) {
    throw new Error('ueberlappung muss zwischen 0 und der halben Laenge liegen');
  }
  if (!(Number.isInteger(o.maxZeichen) && o.maxZeichen >= 50)) throw new Error('maxZeichen muss eine ganze Zahl ab 50 sein');
  return o;
}

function chStueck(dok, variante, nr, abschnitte, text) {
  return { id: dok.id + '/' + variante + '/' + nr, dokument: dok.id, titel: dok.titel, abteilung: dok.abteilung,
    variante, nr, abschnitte, text };
}

// Variante A: feste Laenge mit Ueberlappung
function chFest(dok, opt) {
  const o = chOpt(opt);
  let body = '';
  const bereiche = [];
  dok.abschnitte.forEach((a, i) => {
    if (i) body += '\n\n';
    const von = body.length;
    body += a.nr + ' ' + a.titel + '\n' + a.text;
    bereiche.push({ nr: a.nr, von, bis: body.length });
  });
  const aus = [];
  let von = 0;
  while (von < body.length) {
    let bis = Math.min(von + o.zeichen, body.length);
    if (bis < body.length) {
      let k = bis;
      while (k > von + o.zeichen / 2 && !/\s/.test(body[k])) k--;
      if (k > von + o.zeichen / 2) bis = k;
    }
    const text = body.slice(von, bis).trim();
    if (text) {
      const abschnitte = bereiche.filter((b) => b.von < bis && b.bis > von).map((b) => b.nr);
      const s = chStueck(dok, 'A', aus.length + 1, abschnitte, text);
      s.von = von;
      s.bis = bis;
      aus.push(s);
    }
    if (bis >= body.length) break;
    let weiter = Math.max(bis - o.ueberlappung, von + 1);
    while (weiter < bis && !/\s/.test(body[weiter - 1])) weiter++;
    von = weiter;
  }
  return aus;
}

// Text an Satzgrenzen in Teile von hoechstens max Zeichen; ein einzelner laengerer Satz bleibt ein eigener Teil.
function chSaetze(text, max) {
  const saetze = text.split(/(?<=[.!?])\s+/);
  const teile = [];
  let akt = '';
  for (const s of saetze) {
    if (akt && akt.length + 1 + s.length > max) {
      teile.push(akt);
      akt = s;
    } else {
      akt = akt ? akt + ' ' + s : s;
    }
  }
  if (akt) teile.push(akt);
  return teile;
}

function chIstTabelle(zeile) {
  return /^\|/.test(zeile);
}

// Abschnittstext -> Teile: ohne Tabelle wie chSaetze; mit Tabelle Textbloecke an Satzgrenzen, Tabellen an Zeilengrenzen
// (Kopf und Trennzeile in jedem Teil), danach benachbarte Teile zusammengelegt, solange sie zusammen max nicht ueberschreiten.
function chTeile(text, max) {
  const zeilen = text.split('\n');
  if (!zeilen.some(chIstTabelle)) return chSaetze(text, max);
  const bloecke = [];
  for (const z of zeilen) {
    const letzter = bloecke[bloecke.length - 1];
    if (letzter && letzter.tabelle === chIstTabelle(z)) letzter.zeilen.push(z);
    else bloecke.push({ tabelle: chIstTabelle(z), zeilen: [z] });
  }
  const atome = [];
  for (const b of bloecke) {
    if (!b.tabelle) {
      const t = b.zeilen.join('\n').trim();
      if (t) atome.push(...chSaetze(t, max));
      continue;
    }
    const mitTrenner = b.zeilen.length > 1 && /^\|\s*:?-{3,}/.test(b.zeilen[1]);
    const kopf = b.zeilen.slice(0, mitTrenner ? 2 : 1).join('\n');
    let akt = [];
    for (const r of b.zeilen.slice(mitTrenner ? 2 : 1)) {
      if (akt.length && (kopf + '\n' + akt.concat(r).join('\n')).length > max) {
        atome.push(kopf + '\n' + akt.join('\n'));
        akt = [];
      }
      akt.push(r);
    }
    atome.push(akt.length ? kopf + '\n' + akt.join('\n') : kopf);
  }
  const teile = [];
  for (const a of atome) {
    if (teile.length && (teile[teile.length - 1] + '\n' + a).length <= max) teile[teile.length - 1] += '\n' + a;
    else teile.push(a);
  }
  return teile;
}

function chJeAbschnitt(dok, opt, variante) {
  const o = chOpt(opt);
  const aus = [];
  for (const a of dok.abschnitte) {
    for (const teil of chTeile(a.text, o.maxZeichen)) {
      const text = variante === 'C' ? dok.titel + ' - ' + a.nr + ' ' + a.titel + '\n' + teil : teil;
      aus.push(chStueck(dok, variante, aus.length + 1, [a.nr], text));
    }
  }
  return aus;
}

// Variante B: je Abschnitt, nur der Text
function chAbschnitt(dok, opt) {
  return chJeAbschnitt(dok, opt, 'B');
}

// Variante C: je Abschnitt, mit Dokument- und Abschnittstitel davor
function chAbschnittKopf(dok, opt) {
  return chJeAbschnitt(dok, opt, 'C');
}

function chZerlege(dok, variante, opt) {
  if (variante === 'A') return chFest(dok, opt);
  if (variante === 'B') return chAbschnitt(dok, opt);
  if (variante === 'C') return chAbschnittKopf(dok, opt);
  throw new Error('Variante unbekannt: ' + variante);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CH_VARIANTEN, CH_VORGABE, chFest, chAbschnitt, chAbschnittKopf, chZerlege, chSaetze, chTeile };
}
