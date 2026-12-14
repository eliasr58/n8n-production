-- Kennzahlen der Bestellerfassung (Auftrag Elias 08.12.2026): eigene Datenbank "kennzahlen" im Postgres des Servers,
-- Aufbau wie "crm" (Eigentuemer ohne Anmeldung, je eine Rolle fuer die App und den Loeschlauf).
-- Ausgefuehrt als n8n (Superuser) mit psql -v ON_ERROR_STOP=1, nach dem Teil mit den Rollen (Passwoerter nur ueber stdin,
-- nicht in dieser Datei). Rueckweg: DROP DATABASE kennzahlen; DROP ROLE kennzahlen_app, kennzahlen_cleanup, kennzahlen_owner.
--
-- Die Tabelle nimmt nur Zahlen, Ja/Nein und feste Werte; Text nur im Feld betrieb (Parameter Empfaenger des Formulars).
-- Pruefgruende als jsonb, Schluessel nur aus der festen Liste (= ZL_SCHLUESSEL in kern/zaehlung.js), Werte ganze Zahlen > 0.

CREATE DATABASE kennzahlen OWNER kennzahlen_owner;
REVOKE ALL ON DATABASE kennzahlen FROM PUBLIC;
GRANT CONNECT ON DATABASE kennzahlen TO kennzahlen_app, kennzahlen_cleanup;
\connect kennzahlen
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO kennzahlen_app, kennzahlen_cleanup;
SET ROLE kennzahlen_owner;

CREATE FUNCTION kz_gruende_ok(j jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_typeof(j) = 'object' AND NOT EXISTS (
    SELECT 1 FROM jsonb_each(j) e
    WHERE e.key <> ALL (ARRAY['nicht_in_liste', 'einheit_abweichend', 'preis_abweichend', 'liste_doppelt', 'angabe_fehlt',
                              'luecke', 'zahl_unklar', 'preiseinheit_unklar', 'rechenprobe', 'modell_unsicher',
                              'antwort_ungueltig', 'unvollstaendig', 'mehrere_bestellungen', 'kunde_unklar',
                              'liste_unbrauchbar', 'sonstige'])
       OR jsonb_typeof(e.value) <> 'number' OR e.value::text !~ '^[1-9][0-9]*$')
$$;

CREATE TABLE zaehlzeile (
  id bigserial PRIMARY KEY,
  lauf_id bigint NOT NULL UNIQUE,
  zeitpunkt timestamptz NOT NULL DEFAULT now(),
  betrieb text CHECK (betrieb IS NULL OR char_length(betrieb) BETWEEN 1 AND 200),
  eingangsweg text NOT NULL CHECK (eingangsweg IN ('Formular')),
  seiten integer CHECK (seiten >= 0),
  positionen integer CHECK (positionen >= 0),
  positionen_ok integer CHECK (positionen_ok >= 0),
  positionen_pruefen integer CHECK (positionen_pruefen >= 0),
  pruefgruende jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (kz_gruende_ok(pruefgruende)),
  hinweis_unvollstaendig boolean,
  mit_artikelliste boolean,
  ergebnis text NOT NULL CHECK (ergebnis IN ('läuft', 'verarbeitet', 'nicht lesbar', 'Fehler')),
  dauer_ms integer CHECK (dauer_ms >= 0),
  token_ein integer CHECK (token_ein >= 0),
  token_aus integer CHECK (token_aus >= 0),
  kosten_ct numeric(10,3) CHECK (kosten_ct >= 0),
  fassung text CHECK (fassung IS NULL OR fassung ~ '^[0-9a-f]{8}$'),
  CHECK (positionen IS NULL OR positionen = positionen_ok + positionen_pruefen)
);
CREATE INDEX zaehlzeile_zeitpunkt ON zaehlzeile (zeitpunkt);
COMMENT ON TABLE zaehlzeile IS 'Eine Zeile je Lauf der Bestellerfassung; Aufbewahrung 12 Monate (taeglicher Loeschlauf). Nie Belegnummer, Besteller, Artikel, Preise, Dateinamen, Freitext aus dem Beleg.';

CREATE TABLE betriebe (
  betrieb text PRIMARY KEY CHECK (char_length(betrieb) BETWEEN 1 AND 200),
  minuten_je_bestellung numeric(5,1) CHECK (minuten_je_bestellung > 0),
  empfaenger text,
  bericht boolean NOT NULL DEFAULT true
);
COMMENT ON TABLE betriebe IS 'Je Betrieb: Minuten je Bestellung von Hand (Angabe des Betriebs, fuer die Zeitersparnis), Empfaenger des Wochenberichts (leer = kontakt@roehrner.eu), Bericht ja/nein.';

GRANT SELECT, INSERT, UPDATE ON zaehlzeile TO kennzahlen_app;
GRANT USAGE ON SEQUENCE zaehlzeile_id_seq TO kennzahlen_app;
GRANT SELECT ON betriebe TO kennzahlen_app;
GRANT SELECT, DELETE ON zaehlzeile TO kennzahlen_cleanup;
RESET ROLE;

-- Seit 09.12.2026 (Auftrag Elias, Vorlage Fassung 2): Beginn je Betrieb fuer die Berichtsnummer (Kalenderwochen ab der Woche
-- des Beginns, die erste zaehlt als 1). Ausgefuehrt als Superuser mit SET ROLE kennzahlen_owner; kein neues Recht - kennzahlen_app
-- liest betriebe auf Tabellenebene. Befuellt fuer bestehende Betriebe mit dem Ortsdatum der ersten Zaehlzeile.
-- Rueckweg: ALTER TABLE betriebe DROP COLUMN beginn;
ALTER TABLE betriebe ADD COLUMN beginn date;
COMMENT ON COLUMN betriebe.beginn IS 'Beginn der Berichte je Betrieb (seit 09.12.2026): Berichtsnummer = Kalenderwochen ab der Woche des Beginns. Leer: erste aufbewahrte Zaehlzeile.';

-- Seit 11.12.2026 (Postfachabruf): zweiter Eingangsweg und der Lauf des aufrufenden Ablaufs (Formular oder Postfachabruf);
-- lauf_id ist seither der Lauf des Kern-Unterablaufs. Rueckweg: Spalte und Index entfernen, Pruefung auf 'Formular' zuruecksetzen.
SET ROLE kennzahlen_owner;
ALTER TABLE zaehlzeile DROP CONSTRAINT zaehlzeile_eingangsweg_check;
ALTER TABLE zaehlzeile ADD CONSTRAINT zaehlzeile_eingangsweg_check CHECK (eingangsweg IN ('Formular', 'Postfach'));
ALTER TABLE zaehlzeile ADD COLUMN aufrufer_lauf bigint CHECK (aufrufer_lauf IS NULL OR aufrufer_lauf > 0);
CREATE INDEX zaehlzeile_aufrufer_lauf ON zaehlzeile (aufrufer_lauf);
COMMENT ON COLUMN zaehlzeile.aufrufer_lauf IS 'Seit 11.12.2026: Lauf-ID des aufrufenden Ablaufs (Formular oder Postfachabruf); lauf_id ist der Lauf des Kern-Unterablaufs.';

-- Seit 14.12.2026 (Doppellesung, Kopfvergleich): zwei weitere Pruefgruende, lesungen_uneinig (zwei Lesungen weichen ab) und
-- menge_gleich_position (Menge gleich Positionsnummer); dazu eine Tabelle fuer Testlaeufe mit demselben Aufbau, die der
-- Wochenbericht nicht liest und der taegliche Loeschlauf nach 30 Tagen leert. Beide Tabellen ziehen ihre IDs aus zaehlzeile_id_seq.
CREATE OR REPLACE FUNCTION kz_gruende_ok(j jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_typeof(j) = 'object' AND NOT EXISTS (
    SELECT 1 FROM jsonb_each(j) e
    WHERE e.key <> ALL (ARRAY['nicht_in_liste', 'einheit_abweichend', 'preis_abweichend', 'liste_doppelt', 'angabe_fehlt',
                              'luecke', 'zahl_unklar', 'preiseinheit_unklar', 'rechenprobe', 'modell_unsicher',
                              'antwort_ungueltig', 'unvollstaendig', 'mehrere_bestellungen', 'kunde_unklar',
                              'liste_unbrauchbar', 'lesungen_uneinig',
                              'menge_gleich_position', 'sonstige'])
       OR jsonb_typeof(e.value) <> 'number' OR e.value::text !~ '^[1-9][0-9]*$')
$$;
CREATE TABLE zaehlzeile_test (LIKE zaehlzeile INCLUDING ALL);
GRANT SELECT, INSERT, UPDATE ON zaehlzeile_test TO kennzahlen_app;
GRANT SELECT, DELETE ON zaehlzeile_test TO kennzahlen_cleanup;
COMMENT ON TABLE zaehlzeile_test IS 'Zählzeilen der TEST-Abläufe (seit 14.12.2026, Block 1d), Aufbau wie zaehlzeile. Der Live-Wochenbericht liest sie nicht. Nie Belegnummer, Besteller, Artikel, Preise, Dateinamen, Freitext aus dem Beleg.';
RESET ROLE;
