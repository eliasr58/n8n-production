'use strict';
// Adapter Odoo (adapter/odoo.js) mit nachgebildetem fetch: Regeln Kopf PRUEFEN, Doppelt, Kunde, Artikel, Einheit, Menge,
// Preis, erlaubte Aufrufe, Fehler. Alle Werte erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const od = require('../adapter/odoo.js');
const { OD_PROFIL } = require('../adapter/odoo_profil.js');
const im = require('../kern/import.js');

const BELEG = 'a'.repeat(64);
const pos = (nr, artikelnummer, menge, einheit, preis, status = 'OK', pruefgruende = []) => ({ nr, artikelnummer,
  bezeichnung: 'Teil ' + nr, menge, einheit, preis, preiseinheit: preis === null ? null : 1, status, grund: pruefgruende.join('; '),
  pruefgruende });
const auftrag = (positionen, kopf = {}) => ({ version: 1, art: 'bestellung',
  kopf: Object.assign({ besteller: 'Müller & Söhne GmbH', kundennummer: '', bestellnummer: '', bestelldatum: '01.12.2026',
    wunschtermin: 'KW 51/2026', lieferadresse: '', status: 'OK' }, kopf),
  positionen, hinweise: { texte: [] }, artikelliste: null, uebergabe: { erlaubt: true, gruende: [] } });

function odoo({ vorhanden = [], kontakte = [{ id: 7, name: 'Mueller und Soehne G.m.b.H.' }], artikel = {}, fehler = null } = {}) {
  const aufrufe = [];
  const fetch = async (url, init) => {
    const [, model, methode] = url.match(/\/json\/2\/([^/]+)\/([^/]+)$/);
    const rumpf = JSON.parse(init.body);
    aufrufe.push({ model, methode, rumpf, auth: init.headers.Authorization, db: init.headers['X-Odoo-Database'] });
    if (fehler) return fehler(model, methode);
    let antwort;
    if (model === 'sale.order' && methode === 'search_read') antwort = vorhanden;
    else if (model === 'res.company') antwort = [{ id: 1, partner_id: [1, 'Lieferant Beispiel'] }];
    else if (model === 'res.partner') antwort = kontakte;
    else if (model === 'uom.uom') antwort = [{ id: 1, name: 'Units' }, { id: 20, name: 'Rolle' }, { id: 21, name: 'Karton' }];
    else if (model === 'product.product') antwort = artikel[rumpf.domain[0][2]] || [];
    else if (model === 'sale.order' && methode === 'create') antwort = [42];
    else if (model === 'sale.order' && methode === 'read') antwort = [{ id: 42, name: 'S00042', state: 'draft' }];
    return { ok: true, status: 200, text: async () => JSON.stringify(antwort) };
  };
  return { cfg: { url: 'http://127.0.0.1:8069/', db: 'test', schluessel: 'k', fetch }, aufrufe };
}

test('Kopf PRUEFEN: kein einziger Aufruf, "nicht übergeben"', async () => {
  const o = odoo();
  const a = auftrag([pos(1, 'A-1', 5, 'Stk', 1)]);
  a.uebergabe = { erlaubt: false, gruende: ['Kunde fehlt'] };
  const r = await od.odBuchen(a, BELEG, o.cfg);
  assert.equal(r.ergebnis, 'nicht übergeben');
  assert.match(r.meldung, /Kunde fehlt/);
  assert.equal(o.aufrufe.length, 0);
});

test('Doppelt: Herkunft mit SHA-256 schon da -> "bereits vorhanden", kein create', async () => {
  const o = odoo({ vorhanden: [{ id: 3, name: 'S00003', state: 'draft' }] });
  const r = await od.odBuchen(auftrag([pos(1, 'A-1', 5, 'Stk', 1)]), BELEG, o.cfg);
  assert.equal(r.ergebnis, 'bereits vorhanden');
  assert.equal(r.name, 'S00003');
  assert.deepEqual(o.aufrufe[0].rumpf.domain, [['origin', '=', 'Bestellerfassung ' + BELEG]]);
  assert.ok(!o.aufrufe.some((x) => x.methode === 'create'));
});

test('Kunde: kein oder zwei Treffer -> "Kunde nicht eindeutig", nichts geschrieben; eigene Firma zaehlt nie', async () => {
  for (const kontakte of [[], [{ id: 7, name: 'Müller & Söhne GmbH' }, { id: 8, name: 'Mueller und Soehne GmbH.' }],
    [{ id: 1, name: 'Müller & Söhne GmbH' }]]) {
    const o = odoo({ kontakte });
    const r = await od.odBuchen(auftrag([pos(1, 'A-1', 5, 'Stk', 1)]), BELEG, o.cfg);
    assert.equal(r.ergebnis, 'Kunde nicht eindeutig');
    assert.match(r.meldung, /^Kunde nicht eindeutig - \d Treffer/);
    assert.ok(!o.aufrufe.some((x) => x.methode === 'create'));
  }
});

test('Zeilen: Artikel, PRUEFEN-Vermerk, unbekannter Artikel, Einheit weicht ab, Menge fehlt, Preis fehlt -> 0', async () => {
  const artikel = { 'A-1': [{ id: 101, default_code: 'A-1', uom_id: [1, 'Units'] }],
    'A-2': [{ id: 102, default_code: 'a-2', uom_id: [21, 'Karton'] }], 'A-3': [{ id: 103, default_code: 'A-3', uom_id: [1, 'Units'] }] };
  const o = odoo({ artikel });
  const a = auftrag([pos(1, 'A-1', 5, 'Stück', 2.5), pos(2, 'A-2', 3, 'Rolle', 9.15, 'PRÜFEN', ['Einheit Rolle passt nicht']),
    pos(3, 'X-9', 4, 'Stk', 1, 'PRÜFEN', ['Artikelnummer nicht in der Artikelliste']), pos(4, 'A-3', null, 'Stk', 6.8, 'PRÜFEN', ['fehlt Menge']),
    pos(5, 'A-3', 2, 'Stk', null), pos(6, 'A-1', 1, 'Stk', 3, 'PRÜFEN', ['unsicher'])]);
  const r = await od.odBuchen(a, BELEG, o.cfg);
  assert.equal(r.ergebnis, 'angelegt');
  assert.deepEqual(r.zeilen, { artikel: 3, text: 3 });
  const c = o.aufrufe.find((x) => x.methode === 'create');
  assert.equal(c.model, 'sale.order');
  const v = c.rumpf.vals_list[0];
  assert.equal(v.partner_id, 7);
  assert.equal(v.origin, 'Bestellerfassung ' + BELEG);
  assert.equal(v.client_order_ref, undefined);
  const z = v.order_line.map((x) => x[2]);
  assert.match(z[0].name, /^Bestellerfassung, Entwurf - Bestelldatum 01\.12\.2026, Wunschtermin KW 51\/2026$/);
  assert.deepEqual(z[1], { product_id: 101, name: 'Teil 1', product_uom_qty: 5, product_uom_id: 1, price_unit: 2.5 });
  assert.equal(z[2].display_type, 'line_note');
  assert.match(z[2].name, /^PRÜFEN: Einheit Rolle weicht von der Einheit des Artikels ab \(Karton\) \| Pos\. 2 \| A-2 /);
  assert.match(z[3].name, /^PRÜFEN: Artikel nicht gefunden \| Pos\. 3 \| X-9 \| Teil 3 \| Menge 4 Stk \| Preis 1 \| Artikelnummer nicht/);
  assert.match(z[4].name, /^PRÜFEN: Menge fehlt \| Pos\. 4 .*Menge \(fehlt\) Stk \| Preis 6,8/);
  assert.equal(z[5].price_unit, 0);
  assert.deepEqual(z[6], { product_id: 101, name: 'PRÜFEN: unsicher | Teil 6', product_uom_qty: 1, product_uom_id: 1, price_unit: 3 });
  assert.ok(o.aufrufe.every((x) => x.auth === 'bearer k' && x.db === 'test'));
  assert.deepEqual([...new Set(o.aufrufe.map((x) => x.methode))].sort(), ['create', 'read', 'search_read']);
});

test('Nie bestaetigen, aendern, loeschen, Stammdaten anlegen: odRuf lehnt ab, bevor gesendet wird', async () => {
  const o = odoo();
  for (const [m, f] of [['sale.order', 'action_confirm'], ['sale.order', 'write'], ['sale.order', 'unlink'], ['res.partner', 'create'],
    ['product.product', 'create'], ['res.partner', 'write']]) {
    await assert.rejects(od.odRuf(o.cfg, m, f, {}), /im Adapter nicht erlaubt/);
  }
  assert.equal(o.aufrufe.length, 0);
});

test('Fehler: Odoo nicht erreichbar, HTTP 403, Entwurf nicht im Zustand draft, fehlender Belegschluessel', async () => {
  const weg = odoo({ fehler: () => { throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); } });
  const r1 = await od.odBuchen(auftrag([pos(1, 'A-1', 5, 'Stk', 1)]), BELEG, weg.cfg);
  assert.deepEqual([r1.ergebnis, r1.meldung], ['Fehler', 'Odoo nicht erreichbar (ECONNREFUSED)']);
  const verboten = odoo({ fehler: () => ({ ok: false, status: 403, text: async () => JSON.stringify({ name: 'odoo.exceptions.AccessError', message: 'nope' }) }) });
  const r2 = await od.odBuchen(auftrag([pos(1, 'A-1', 5, 'Stk', 1)]), BELEG, verboten.cfg);
  assert.match(r2.meldung, /^Odoo HTTP 403 bei sale\.order\.search_read - AccessError - nope$/);
  const r3 = await od.odBuchen(auftrag([pos(1, 'A-1', 5, 'Stk', 1)]), 'kurz', odoo().cfg);
  assert.match(r3.meldung, /Belegschlüssel/);
});

test('Namen und Einheiten normalisiert; Importprofil odoo (adapter/odoo_profil.js) ohne Einheit und Wunschtermin', () => {
  assert.equal(od.odName('Müller & Söhne G.m.b.H.'), od.odName('mueller und soehne gmbh'));
  assert.notEqual(od.odName('Huber GmbH'), od.odName('Huber KG'));
  assert.equal(od.odEinheit('Stück'), od.odEinheit('Units'));
  assert.equal(od.odSuchwort('Brandl Gerätebau GmbH & Co. KG'), 'Gerätebau');
  const d = im.imDatei(auftrag([pos(1, 'A-1', 2.5, 'Stk', null)], { bestelldatum: '01.12.2026' }), OD_PROFIL);
  assert.equal(d.text.split('\n')[0], '"Customer","Customer Reference","Order Date","Order Lines/Product","Order Lines/Description",' +
    '"Order Lines/Quantity","Order Lines/Unit Price"');
  assert.equal(d.text.split('\n')[1], '"Müller & Söhne GmbH","","2026-12-01","A-1","Teil 1",2.5,');
});
