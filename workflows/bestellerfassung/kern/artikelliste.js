// Bestellerfassung, Kernlogik: Artikelliste lesen.
//
// Ohne Abhaengigkeit, 1:1 in einen n8n-Code-Node kopierbar. Die Artikelliste kommt als XLSX (Zeilen aus dem Node
// "Artikelliste lesen", ein Objekt je Zeile) oder als CSV-Text. Ergebnis ist eine Liste { artikelnummer, einheit }.
//
// CSV: Der Trenner wird an der Kopfzeile erkannt - ";", "," oder Tabulator, der haeufigste gewinnt, bei Gleichstand
// in dieser Reihenfolge. Felder in Anfuehrungszeichen duerfen den Trenner enthalten, "" steht dort fuer ein
// Anfuehrungszeichen. Ein BOM am Anfang wird entfernt, Zeilenende LF oder CRLF, leere Zeilen fallen weg. Ein Feld
// ueber mehrere Zeilen wird nicht unterstuetzt.
// Spalten werden am Namen erkannt, ohne Gross- und Kleinschreibung und ohne Satz- und Leerzeichen: "Artikelnummer",
// "Art.-Nr.", "Artikel-Nr." und "Einheit", "Mengeneinheit", "ME". Zeilen ohne Artikelnummer fallen weg.
// Fehlertexte ohne ": " vor dem Kern - der Code-Node v2 schneidet eine Meldung bis zum ersten ": " ab.

var AL_SPALTE_NUMMER = ['artikelnummer', 'artnr', 'artikelnr'];
var AL_SPALTE_EINHEIT = ['einheit', 'mengeneinheit', 'me'];

// Dateiname -> 'xlsx' oder 'csv', sonst Abbruch
function alArt(dateiname) {
  const endung = String(dateiname || '').toLowerCase().split('.').pop();
  if (endung !== 'xlsx' && endung !== 'csv') throw new Error('Artikelliste muss XLSX oder CSV sein');
  return endung;
}

function alTrenner(kopf) {
  return [';', ',', '\t'].sort((a, b) => kopf.split(b).length - kopf.split(a).length)[0];
}

function alFelder(zeile, trenner) {
  const aus = [];
  let feld = '';
  let inAnf = false;
  for (let i = 0; i < zeile.length; i++) {
    const c = zeile[i];
    if (inAnf) {
      if (c === '"' && zeile[i + 1] === '"') { feld += '"'; i++; }
      else if (c === '"') inAnf = false;
      else feld += c;
    } else if (c === '"') inAnf = true;
    else if (c === trenner) { aus.push(feld); feld = ''; }
    else feld += c;
  }
  aus.push(feld);
  return aus;
}

// CSV-Text -> ein Objekt je Zeile, Schluessel aus der Kopfzeile; fehlende Felder werden ''
function alCsvZeilen(text) {
  const t = String(text).replace(/^\uFEFF/, '');
  const trenner = alTrenner(t.split(/\r?\n/, 1)[0]);
  const reihen = t.split(/\r?\n/).filter((z) => z.trim() !== '').map((z) => alFelder(z, trenner));
  const namen = reihen.shift() || [];
  return reihen.map((r) => Object.fromEntries(namen.map((n, i) => [n, r[i] ?? ''])));
}

function alSpalte(zeile, namen) {
  for (const k of Object.keys(zeile)) {
    if (namen.includes(k.toLowerCase().replace(/[^a-z0-9äöüß]/g, ''))) return zeile[k];
  }
  return undefined;
}

// Zeilen (XLSX oder alCsvZeilen) -> [{ artikelnummer, einheit }]; ohne einen Artikel Abbruch
function alArtikel(zeilen) {
  const liste = zeilen
    .map((z) => ({
      artikelnummer: String(alSpalte(z, AL_SPALTE_NUMMER) ?? '').trim(),
      einheit: String(alSpalte(z, AL_SPALTE_EINHEIT) ?? '').trim(),
    }))
    .filter((a) => a.artikelnummer);
  if (liste.length === 0) throw new Error('Artikelliste ohne Spalte Artikelnummer oder ohne Zeilen');
  return liste;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AL_SPALTE_NUMMER, AL_SPALTE_EINHEIT, alArt, alTrenner, alFelder, alCsvZeilen, alSpalte, alArtikel };
}
