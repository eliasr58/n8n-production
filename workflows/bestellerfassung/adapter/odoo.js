// Bestellerfassung, Adapter Odoo (seit 09.12.2026): legt aus dem Auftragsdatensatz Version 1 (kern/auftrag.js) einen
// Verkaufsauftrag im Zustand Entwurf (Angebot) an. Ein Adapter je Zielsystem; dieser gilt fuer Odoo 20 ueber die JSON-2-API
// (POST /json/2/<model>/<method>, Authorization: bearer <API-Schluessel>, benannte Argumente; Odoo-Dokumentation 20.0,
// "External JSON-2 API"). Ohne Abhaengigkeit, braucht nur fetch (Node 18+). Die Live-Fassung der Bestellerfassung ruft ihn
// nicht auf.
//
// Regeln:
//   Kopf PRUEFEN       (auftrag.uebergabe.erlaubt nicht true): nichts lesen, nichts schreiben -> "nicht übergeben".
//   Doppelt            Schluessel ist der SHA-256 der Belegdatei (Parameter beleg). Er steht im Feld origin ("Herkunft") als
//                      "Bestellerfassung <sha256>". Gibt es schon einen Auftrag mit diesem Wert -> "bereits vorhanden", nichts
//                      geschrieben. Begruendung: derselbe Beleg ist dieselbe Datei; die Lesung des Modells kann zwischen zwei
//                      Laeufen abweichen, die Datei nicht. Kundennummer und Bestellnummer sind leer und taugen nicht.
//                      Grenze: ein neu gescannter Beleg ist eine andere Datei und ergaebe einen zweiten Entwurf.
//   Kunde              Bestellername gegen die Kontakte des ERP, beide normalisiert (odName). Genau ein Treffer: schreiben.
//                      Kein oder mehrere Treffer -> "Kunde nicht eindeutig", nichts geschrieben. Eigene Firmen zaehlen nie.
//   Artikel            ueber die Artikelnummer (default_code, ohne Leerraum und Gross-/Kleinschreibung). Genau ein Artikel,
//                      Einheit gefunden und gleich der Einheit des Artikels, Menge vorhanden: Artikelzeile. Sonst eine
//                      Textzeile "PRÜFEN: <Grund> | Pos. … | <Artikelnummer> | <Bezeichnung> | Menge … | Preis …" - nichts
//                      geraten, kein Artikel angelegt.
//   PRUEFEN-Position   Artikelzeile, deren Beschreibung mit "PRÜFEN: <Gruende> | " beginnt.
//   Preis              Preis je Einheit aus dem Beleg; ohne Preis 0 (nie der Listenpreis des ERP).
//   Nie                bestaetigen, aendern, loeschen, Stammdaten anlegen: erlaubt sind nur search_read, search_count, read,
//                      create auf sale.order (odRuf prueft das vor jedem Aufruf).
// Ergebnis: { ergebnis: 'angelegt' | 'bereits vorhanden' | 'nicht übergeben' | 'Kunde nicht eindeutig' | 'Fehler',
//             meldung, id?, name?, zeilen? }. Der Adapter wirft nicht; ein Fehler (etwa Odoo nicht erreichbar) ist ein Ergebnis.

var OD_ERLAUBT = { search_read: true, search_count: true, read: true };
var OD_ANLEGEN = { 'sale.order': true };
var OD_STUECK = ['stk', 'stück', 'stueck', 'st', 'pcs', 'pc', 'units', 'unit', 'ea'];

function odText(v) {
  return String(v ?? '').trim();
}

// Firmenname vergleichbar machen: Umlaute ausgeschrieben, Akzente weg, Punkte weg (G.m.b.H. -> gmbh), & -> und,
// alles andere ausser Buchstaben und Ziffern -> Leerraum, klein, Leerraum zusammengefasst
function odName(s) {
  return odText(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\./g, '').replace(/&/g, ' und ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

// Laengstes Wort des Namens (wie gedruckt, mit Umlauten) fuer die Vorauswahl per ilike
function odSuchwort(s) {
  const w = odText(s).split(/[^\p{L}\p{N}]+/u).filter((x) => x.length >= 3).sort((a, b) => b.length - a.length);
  return w[0] || odText(s);
}

function odSchluessel(s) {
  return odText(s).toUpperCase().replace(/\s+/g, '');
}

function odEinheit(s) {
  const x = odText(s).toLowerCase().replace(/[.\s]/g, '');
  return OD_STUECK.includes(x) ? 'stk' : x;
}

function odZahl(v) {
  return v === null || v === undefined ? '' : String(v).replace('.', ',');
}

// Ein Aufruf der JSON-2-API; nur Lesen und das Anlegen eines Verkaufsauftrags
async function odRuf(cfg, model, methode, argumente) {
  if (!(OD_ERLAUBT[methode] || (methode === 'create' && OD_ANLEGEN[model]))) {
    throw new Error('Aufruf ' + model + '.' + methode + ' im Adapter nicht erlaubt');
  }
  let antwort;
  try {
    antwort = await cfg.fetch(cfg.url.replace(/\/+$/, '') + '/json/2/' + model + '/' + methode, {
      method: 'POST',
      headers: { Authorization: 'bearer ' + cfg.schluessel, 'Content-Type': 'application/json', 'X-Odoo-Database': cfg.db },
      body: JSON.stringify(argumente || {}),
    });
  } catch (e) {
    throw new Error('Odoo nicht erreichbar (' + String(e && (e.cause && e.cause.code || e.message) || e).slice(0, 80) + ')');
  }
  const text = await antwort.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = null; }
  if (!antwort.ok) {
    throw new Error('Odoo HTTP ' + antwort.status + ' bei ' + model + '.' + methode +
      (json && json.name ? ' - ' + String(json.name).split('.').pop() : '') +
      (json && json.message ? ' - ' + String(json.message).slice(0, 160) : ''));
  }
  return json;
}

function odVermerk(p) {
  return p.status === 'PRÜFEN' ? 'PRÜFEN: ' + (p.pruefgruende.length ? p.pruefgruende.join('; ') : 'ohne Grund') + ' | ' : '';
}

// Textzeile fuer eine Position, die nicht als Artikelzeile gehen kann
function odTextzeile(p, grund) {
  return 'PRÜFEN: ' + grund + ' | Pos. ' + p.nr + ' | ' + (p.artikelnummer || '(ohne Artikelnummer)') + ' | ' + p.bezeichnung +
    ' | Menge ' + (p.menge === null ? '(fehlt)' : odZahl(p.menge)) + ' ' + p.einheit +
    ' | Preis ' + (p.preis === null ? '(fehlt)' : odZahl(p.preis)) +
    (p.pruefgruende.length ? ' | ' + p.pruefgruende.join('; ') : '');
}

function odKopfzeile(a) {
  return 'Bestellerfassung, Entwurf - Bestelldatum ' + (a.kopf.bestelldatum || '(fehlt)') + ', Wunschtermin ' +
    (a.kopf.wunschtermin || '(fehlt)') + (a.kopf.lieferadresse ? ', Lieferadresse ' + a.kopf.lieferadresse : '');
}

// Auftrag -> Verkaufsauftrag als Entwurf. cfg: { url, db, schluessel, fetch }; beleg: SHA-256 der Belegdatei (64 Hex)
async function odBuchen(a, beleg, cfg) {
  try {
    if (!a || a.version !== 1) return { ergebnis: 'Fehler', meldung: 'Auftragsdatensatz in unbekannter Version' };
    if (!a.uebergabe || a.uebergabe.erlaubt !== true) {
      return { ergebnis: 'nicht übergeben', meldung: 'Kopf PRÜFEN - ' + ((a.uebergabe && a.uebergabe.gruende.join(' | ')) || 'Übergabe nicht erlaubt') };
    }
    if (!/^[0-9a-f]{64}$/.test(String(beleg || ''))) return { ergebnis: 'Fehler', meldung: 'Belegschlüssel (SHA-256 der Datei) fehlt' };
    const herkunft = 'Bestellerfassung ' + beleg;
    const vorhanden = await odRuf(cfg, 'sale.order', 'search_read', { domain: [['origin', '=', herkunft]], fields: ['id', 'name', 'state'] });
    if (vorhanden.length) {
      return { ergebnis: 'bereits vorhanden', meldung: 'Beleg schon übergeben als ' + vorhanden.map((o) => o.name).join(', '),
        id: vorhanden[0].id, name: vorhanden[0].name };
    }
    const firmen = await odRuf(cfg, 'res.company', 'search_read', { domain: [], fields: ['partner_id'] });
    const eigene = new Set(firmen.map((f) => Array.isArray(f.partner_id) ? f.partner_id[0] : f.partner_id));
    const gesucht = odName(a.kopf.besteller);
    const kandidaten = gesucht ? await odRuf(cfg, 'res.partner', 'search_read',
      { domain: [['name', 'ilike', odSuchwort(a.kopf.besteller)]], fields: ['id', 'name'] }) : [];
    const treffer = kandidaten.filter((k) => !eigene.has(k.id) && odName(k.name) === gesucht);
    if (treffer.length !== 1) {
      return { ergebnis: 'Kunde nicht eindeutig', meldung: 'Kunde nicht eindeutig - ' + treffer.length + ' Treffer für "' +
        a.kopf.besteller + '" in den Kontakten, nichts geschrieben' };
    }
    const einheiten = await odRuf(cfg, 'uom.uom', 'search_read', { domain: [], fields: ['id', 'name'] });
    const zeilen = [[0, 0, { display_type: 'line_note', name: odKopfzeile(a) }]];
    let artikelzeilen = 0;
    for (const p of a.positionen) {
      const nr = odText(p.artikelnummer);
      const artikel = nr ? (await odRuf(cfg, 'product.product', 'search_read',
        { domain: [['default_code', '=ilike', nr]], fields: ['id', 'default_code', 'uom_id'] }))
        .filter((x) => odSchluessel(x.default_code) === odSchluessel(nr)) : [];
      const eh = einheiten.filter((u) => odEinheit(u.name) === odEinheit(p.einheit));
      let grund = null;
      if (!nr || !artikel.length) grund = 'Artikel nicht gefunden';
      else if (artikel.length > 1) grund = 'Artikelnummer mehrfach im ERP';
      else if (p.menge === null) grund = 'Menge fehlt';
      else if (eh.length !== 1) grund = 'Einheit ' + (p.einheit || '(leer)') + ' im ERP nicht gefunden';
      else if ((Array.isArray(artikel[0].uom_id) ? artikel[0].uom_id[0] : artikel[0].uom_id) !== eh[0].id) {
        grund = 'Einheit ' + p.einheit + ' weicht von der Einheit des Artikels ab (' + (artikel[0].uom_id && artikel[0].uom_id[1]) + ')';
      }
      if (grund) {
        zeilen.push([0, 0, { display_type: 'line_note', name: odTextzeile(p, grund) }]);
      } else {
        artikelzeilen += 1;
        zeilen.push([0, 0, { product_id: artikel[0].id, name: odVermerk(p) + p.bezeichnung, product_uom_qty: p.menge,
          product_uom_id: eh[0].id, price_unit: p.preis === null ? 0 : p.preis }]);
      }
    }
    const kopf = { partner_id: treffer[0].id, origin: herkunft, order_line: zeilen };
    if (a.kopf.bestellnummer) kopf.client_order_ref = a.kopf.bestellnummer;
    const ids = await odRuf(cfg, 'sale.order', 'create', { vals_list: [kopf] });
    const id = Array.isArray(ids) ? ids[0] : ids;
    const [neu] = await odRuf(cfg, 'sale.order', 'read', { ids: [id], fields: ['name', 'state'] });
    if (!neu || neu.state !== 'draft') {
      return { ergebnis: 'Fehler', meldung: 'Auftrag ' + id + ' steht nicht auf Entwurf (' + (neu && neu.state) + ')', id };
    }
    return { ergebnis: 'angelegt', meldung: 'Entwurf ' + neu.name + ' angelegt', id, name: neu.name,
      zeilen: { artikel: artikelzeilen, text: a.positionen.length - artikelzeilen } };
  } catch (e) {
    return { ergebnis: 'Fehler', meldung: String(e && e.message || e).slice(0, 300) };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { OD_ERLAUBT, OD_STUECK, odText, odName, odSuchwort, odSchluessel, odEinheit, odZahl, odRuf, odVermerk,
    odTextzeile, odKopfzeile, odBuchen };
}
