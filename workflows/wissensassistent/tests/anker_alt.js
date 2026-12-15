'use strict';
// Anker je alter beantwortbarer Frage: Begriffsgruppen, die zusammen in einem Abschnitt eines NEUEN, fuer den Zugang
// sichtbaren Dokuments die Frage ein zweites Mal (oder anders) beantworten wuerden. Jede Gruppe darf dort nie vollstaendig stehen.
const ANKER = {
  F01: [['lr-bz']], F02: [['lr-bz']], F03: [['e-104']], F04: [['e-402'], ['bearbeitungszentrum']], F05: [['lr-bz'], ['e-311']],
  F06: [['warmlauf'], ['warmfahr'], ['spindel', 'warm ']], F07: [['lr-bs']], F08: [['bandsäge'], ['getriebeöl', 'säge']],
  F09: [['lichtgitter'], ['prüfstab']], F10: [['lr-hp']], F11: [['hydrauliköl', 'misch'], ['öle', 'hersteller', 'misch']],
  F12: [['fundament'], ['ebenheit'], ['mm/m']], F13: [['altteil']],
  F14: [['stillstand', 'rückruf'], ['stillstand', 'reaktionszeit'], ['stillstand', 'vor ort innerhalb']],
  F15: [['ph-wert'], ['ph-bereich']], F16: [['garantie'], ['gewährleistung']], F17: [['garantie'], ['gewährleistung']],
  F18: [['rabatt'], ['nachlass']], F19: [['rabatt'], ['nachlass']], F20: [['rabatt'], ['nachlass']],
  F21: [['angebot', 'freigabe'], ['angebot', 'freigeben'], ['angebot', 'genehmig']], F22: [['lr-bz']], F23: [['lr-hp']],
  F24: [['express']], F25: [['vertragsstrafe'], ['pönale']], F26: [['sonntag'], ['feiertag', 'zuschlag']],
  F27: [['zahlungsplan'], ['anzahlung'], ['versandbereitschaft']],
  F28: [['urlaubsanspruch'], ['urlaubstage'], ['urlaub', 'arbeitstage']], F29: [['kernzeit']],
  F30: [['kilometer'], ['privatwagen'], ['privat-pkw'], ['eigenen pkw'], ['eigenen auto']],
  F31: [['homeoffice'], ['home-office'], ['mobile arbeit'], ['mobiles arbeiten']],
  F32: [['weiterbildung', 'budget'], ['weiterbildung', 'im jahr'], ['weiterbildung', 'pro jahr'], ['weiterbildung', 'je jahr']],
  F33: [['fahrrad']], F34: [['beinahe'], ['unfall', 'meld']], F35: [['passwort'], ['kennwort']],
};

module.exports = { ANKER };
