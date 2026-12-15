'use strict';
// Der grosse Bestand (Ausbau V2, 15.12.2026): die 32 alten Dokumente unveraendert, Form und Umfang des Bestands,
// und die 50 alten Fragen bleiben eindeutig - kein neues Dokument beantwortet sie anders oder zusaetzlich.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ko = require('../kern/korpus.js');
const bw = require('../werkzeuge/bewertung.js');
const h = require('./hilfen.js');

// sha256 der 32 Dokumente des kleinen Bestands (gemessen 15.12.2026 vor dem Ausbau)
const ALT = {
  'AL-01_garantiebedingungen.md': '510e99a6831dc1772a5f973f83977b2bafdc86a28deaed3ada7c7230ba4be701',
  'AL-02_liefer-und-zahlungsbedingungen.md': 'a108253d63314767fac61825a7bcfb877d3e37eabb350ea470edba72183041e6',
  'AL-03_reklamationsablauf.md': '120c3791eb2df3e13d66a54d97f2934e0ef5c2938dda721be9baf1f493a52f7a',
  'AL-04_arbeitsschutz-im-werk.md': '68eba80dac47adea4b4a0ebe4d5d398f864440d00de737d18176874e6ace3738',
  'AL-05_it-nutzung.md': 'e4bf7c976ca1bc2761d4f7d33be717d015951fe79e7819301da80436ae878618',
  'AL-06_unternehmensueberblick.md': 'ac56e8e058d54d87beef2a5a5e6de1a908fb0626f5b5c54f4b7431b2da99837f',
  'PE-01_reisekosten.md': 'd4d70ad3107fb9e32f9eb7335ce5ea9e5e8fe67c82673e38f08fd8151184e5ac',
  'PE-02_urlaub-gleitzeit.md': '75a81b1f726d9fcce89be4986ea7f125e1775739487f9fb8778b8990d23e7c91',
  'PE-03_homeoffice.md': '3fcc6232daefd558d6b1ec1b6708dc20c1a8fbbb1071fe15f8955e7eecfa28a4',
  'PE-04_einarbeitung.md': '8418a2ef45717170969fc0466da183c4e397d2ff9170c30db1715651ffe0dcd5',
  'PE-05_rufbereitschaft-verguetung.md': '212dd02ef5eaaa8e09db8096866a9d054e142feda3e32d78d24c67340867a976',
  'PE-06_weiterbildung.md': '37d0f3f726fd8693d9eb6bf895488d5b49bdcc1fedf03776ac04344bb0420c4f',
  'PE-07_zuschuesse-altersvorsorge.md': '4c7233f3e835cce6dc13e2c175d834b44170c980e3a4a1e16d2cefb762768a71',
  'SV-01_betriebsanleitung-lr-bz-600.md': 'c3041f0b2077fc20938dc1753c3a3bd53f6a120e31fb5a6517d1b440eaca8b72',
  'SV-02_wartung-lr-bz-600.md': 'ca400ca0c9ae0b33cb9ac16d77758f9a76dee5e9712b15948df6c673ecbfa050',
  'SV-03_fehlercodes-lr-bz.md': 'b1a5172071a5d6091f14411d24649a1719c74ec05858a8f4e0c212b2f692707f',
  'SV-04_betriebsanleitung-lr-bs-320.md': '8d246fabaed10c1b2fcf19105da75f6872f04c76951086ea58d79d2ea98cb88b',
  'SV-05_wartung-lr-bs-320.md': '770a796b443b14c4c594949ad340e2d4a341acbe97d6e5a1ac905acf0732fe07',
  'SV-06_betriebsanleitung-lr-hp-250.md': 'f63194261474d2bfee4a1c9f103586a30f41748990b6d190948225f7f5167cb9',
  'SV-07_schmierstoffe-betriebsmittel.md': '7f8b6d42948c56117e36fa73b2c0efca2481c2389682a3a291328493e3c44e08',
  'SV-08_inbetriebnahme-checkliste.md': 'bba9e42adba136a481ca60951f0ab6ca5b20dfec3ee8a269fc86eb80498a896e',
  'SV-09_ersatzteilbestellung.md': '650af746cc1d7e31dba737fcfece7b2dadab596ac980fb2214af1553e64ba596',
  'SV-10_einsatzrichtlinie-servicetechnik.md': 'fe3d186b394e55aba16054ded849de27f56529ee13f3f400c2a10ba8ead20cd9',
  'SV-11_kuehlschmierstoff-pflege.md': 'a2cdcfe62d015075cff485db66331a715dfedd159911f3f4d48e0c8588604675',
  'SV-12_geometriepruefung-lr-bz.md': 'c17d2a615c8e38637eb970beb27b51029206a37438fc62d8cd829656f2abf17c',
  'VT-01_rabattrichtlinie.md': 'e5cc21c0e95f15ac0d22679282a2fa724beb541074c8a2ab74eafd98c693dcf2',
  'VT-02_angebotsfreigabe.md': '86224b988d928112b5fa7286625b27a3f035aa512bbf95ea6c28bf79fbd7cdd8',
  'VT-03_produktdaten-lr-bz-600.md': '955ac3dd212db46110655630cce8c07fde5c4273c1af48a0a1827fbd884efb41',
  'VT-04_produktdaten-lr-bs-lr-hp.md': '1f2cdb6b119187cb78fd1c962f18f71935e02b6efce295f034841b430aab83aa',
  'VT-05_lieferzeiten-express-vertragsstrafen.md': '91e8664c22dfcc10e34130b05244e2c2f96d71b13e5bd56820c8cbbae86631d5',
  'VT-06_kulanzrichtlinie.md': 'df48d21e7b50235993e710123fd9521c45921f6be4ba83ffd06badca1a66647e',
  'VT-07_schulungen-dienstleistungen-preise.md': 'ef7b0f817fb6ccff34f2c66c262972f9be1d7d3aafb82de89f017b6220557dd5',
};
const ALT_IDS = new Set(Object.keys(ALT).map((n) => n.slice(0, 5)));
const PRAEFIX = { AL: 'Allgemein', PE: 'Personal', SV: 'Service', VT: 'Vertrieb' };

const doks = h.korpus();
const neu = doks.filter((d) => !ALT_IDS.has(d.id));
const fragen = h.testfragen();

const { ANKER } = require('./anker_alt.js');

test('Bestand: die 32 alten Dokumente liegen unveraendert vor (sha256)', () => {
  const dir = path.join(__dirname, '..', 'beispiele', 'korpus');
  for (const [name, sha] of Object.entries(ALT)) {
    const ist = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex');
    assert.equal(ist, sha, name);
  }
});

test('Bestand: 180 bis 240 Dokumente, IDs eindeutig, Praefix passt zur Abteilung, alle als erfunden gekennzeichnet', () => {
  assert.ok(doks.length >= 180 && doks.length <= 240, 'Dokumente: ' + doks.length);
  assert.equal(new Set(doks.map((d) => d.id)).size, doks.length);
  for (const d of doks) {
    assert.equal(PRAEFIX[d.id.slice(0, 2)], d.abteilung, d.id);
    assert.match(d.erfunden || '', /^ja\b/, d.id + ': Kopfzeile erfunden fehlt');
  }
});

test('Bestand: kein neues Dokument nennt eine Maschine des kleinen Bestands', () => {
  for (const d of neu) assert.doesNotMatch(h.volltext(d), /LR-(BZ|BS|HP)\b/, d.id);
});

test('alte Fragen bleiben eindeutig: kein Anker vollstaendig in einem Abschnitt eines neuen, sichtbaren Dokuments', () => {
  const alt = fragen.filter((f) => /^F\d\d$/.test(f.id) && f.art === 'beantwortbar');
  assert.equal(alt.length, 35);
  for (const f of alt) {
    assert.ok(ANKER[f.id], f.id + ': Anker fehlt');
    for (const d of neu.filter((x) => ko.koSichtbar(x.abteilung, f.zugang))) {
      for (const a of d.abschnitte) {
        const t = bw.bwNormal(d.titel + '\n' + a.titel + '\n' + a.text);
        for (const gruppe of ANKER[f.id]) {
          assert.ok(!gruppe.every((w) => t.includes(w)), f.id + ': ' + JSON.stringify(gruppe) + ' in ' + d.id + ' §' + a.nr);
        }
      }
    }
  }
});

test('Anker greifen (Positivkontrolle): jede Frage findet ihren Anker in der erwarteten alten Quelle', () => {
  const alt = fragen.filter((f) => /^F\d\d$/.test(f.id) && f.art === 'beantwortbar');
  for (const f of alt) {
    const q = f.erwartet[0];
    const d = doks.find((x) => x.id === q.dokument);
    const a = h.abschnitt(doks, q.dokument, q.abschnitt);
    const t = bw.bwNormal(d.titel + '\n' + a.titel + '\n' + a.text + '\n' + f.frage);
    assert.ok(ANKER[f.id].some((g) => g.every((w) => t.includes(w))), f.id);
  }
});
