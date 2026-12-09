// Bestellerfassung, Importprofil fuer Odoo 20 (seit 09.12.2026), gegen die Importfunktion eines lokalen Odoo Community
// 20.0-20261203 geprueft (base_import, Spaltenzuordnung durch Odoo selbst). Ein Profil-Objekt fuer imDatei (kern/import.js).
// Ersetzt das Profil "odoo" in kern/import.js: dort ordnet Odoo 20 zwei Spalten nicht zu ("Delivery Date",
// "Order Lines/Unit of Measure"); geaendert wird kern/import.js erst mit dem naechsten Umbau der Live-Fassung, deren
// Code-Node den Kern byte-gleich traegt.
// Gegenueber dem alten Profil: ohne Wunschtermin ("Promised Delivery" ist eine Zusage des Verkaeufers und nimmt nur ein Datum,
// der Beleg nennt oft eine Kalenderwoche) und ohne Einheit (Odoo nimmt die Einheit des Artikels; "Stk" heisst in Odoo
// "Units"). Weicht die Einheit des Belegs von der Artikelliste ab, steht die Position ohnehin auf PRUEFEN, und der Vermerk steht
// in der Beschreibung. Grenzen (gemessen, siehe README): eine unbekannte Artikelnummer laesst den Import der Datei scheitern.
var OD_PROFIL = {
  name: 'odoo', dateiname: 'Angebot Import Odoo.csv', trenner: ',', dezimal: '.', datum: 'JJJJ-MM-TT',
  zeichensatz: 'utf-8', zeilenende: '\n', kopfJedeZeile: false,
  spalten: [['besteller', 'Customer'], ['bestellnummer', 'Customer Reference'], ['bestelldatum', 'Order Date'],
    ['artikelnummer', 'Order Lines/Product'], ['bezeichnung_mit_pruefen', 'Order Lines/Description'],
    ['menge', 'Order Lines/Quantity'], ['preis', 'Order Lines/Unit Price']],
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { OD_PROFIL };
}
