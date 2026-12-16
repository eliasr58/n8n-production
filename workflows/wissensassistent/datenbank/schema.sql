-- Wissensassistent: Schema der Datenbank "wissen" (Tabellen, Funktionen, Rechte), ohne Daten, ohne Passwoerter.
-- Erzeugt am 16.12.2026 (neu nach Sitzung H: Zaehler-Spalte teilfragen_verworfen, wissen.zaehle mit fuenf Argumenten) mit `pg_dump --schema-only --no-comments` aus der
-- laufenden Datenbank (Postgres 16.16 mit pgvector 0.8.7);
-- entfernt sind nur die zwei Zeilen \restrict/\unrestrict mit dem Zufallsschluessel des Dumps.
-- Reihenfolge: zuerst rollen.sql als Superuser, dann diese Datei als Superuser in der Datenbank wissen:
--   psql -v ON_ERROR_STOP=1 -d wissen -f schema.sql
-- Rechte: wissen_app darf nur wissen.suche, wissen.zaehle und wissen.kostenrest ausfuehren (SECURITY DEFINER, Eigner wissen_owner),
-- keine Tabelle lesen; wissen_import darf dokumente und stuecke lesen, schreiben und loeschen (Einlesen), die Suche nicht.
--
-- PostgreSQL database dump
--


-- Dumped from database version 16.16 (Debian 16.16-1.pgdg13+1)
-- Dumped by pg_dump version 16.16 (Debian 16.16-1.pgdg13+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: wissen; Type: SCHEMA; Schema: -; Owner: wissen_owner
--

CREATE SCHEMA wissen;


ALTER SCHEMA wissen OWNER TO wissen_owner;

--
-- Name: vector; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;


--
-- Name: kostenrest(); Type: FUNCTION; Schema: wissen; Owner: wissen_owner
--

CREATE FUNCTION wissen.kostenrest() RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'wissen', 'pg_temp'
    AS $$ SELECT 10.00000000 - coalesce(sum(kosten_eur), 0) FROM wissen.zaehler $$;


ALTER FUNCTION wissen.kostenrest() OWNER TO wissen_owner;

--
-- Name: suche(text, public.vector, integer, text, text); Type: FUNCTION; Schema: wissen; Owner: wissen_owner
--

CREATE FUNCTION wissen.suche(p_abteilung text, p_vektor public.vector, p_k integer DEFAULT 5, p_variante text DEFAULT 'B'::text, p_volltext text DEFAULT NULL::text) RETURNS TABLE(stueck text, dokument text, titel text, abteilung text, abschnitte text[], text text, abstand double precision, rang_vektor integer, rang_volltext integer, rrf double precision)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'wissen', 'public', 'pg_temp'
    AS $$
  WITH erlaubt AS (
    SELECT s.id, s.dokument, d.titel, d.abteilung, s.abschnitte, s.text, s.einbettung, s.volltext
    FROM wissen.stuecke s JOIN wissen.dokumente d ON d.id = s.dokument
    WHERE p_abteilung IN ('Vertrieb', 'Service', 'Personal')
      AND d.abteilung IN ('Allgemein', p_abteilung)
      AND s.variante = p_variante
      AND p_k BETWEEN 1 AND 20
  ),
  v AS (
    SELECT id, row_number() OVER (ORDER BY einbettung <=> p_vektor, id) AS rang
    FROM erlaubt ORDER BY einbettung <=> p_vektor, id LIMIT 50
  ),
  q AS (
    SELECT to_tsquery('german', replace(plainto_tsquery('german', p_volltext)::text, ' & ', ' | ')) AS q
    WHERE p_volltext IS NOT NULL
  ),
  f AS (
    SELECT e.id, row_number() OVER (ORDER BY ts_rank_cd(e.volltext, q.q) DESC, e.id) AS rang
    FROM erlaubt e, q WHERE e.volltext @@ q.q
    ORDER BY ts_rank_cd(e.volltext, q.q) DESC, e.id LIMIT 50
  )
  SELECT e.id, e.dokument, e.titel, e.abteilung, e.abschnitte, e.text,
         (e.einbettung <=> p_vektor)::double precision,
         v.rang::integer, f.rang::integer,
         (coalesce(1.0 / (60 + v.rang), 0) + coalesce(1.0 / (60 + f.rang), 0))::double precision
  FROM erlaubt e LEFT JOIN v ON v.id = e.id LEFT JOIN f ON f.id = e.id
  WHERE v.id IS NOT NULL OR f.id IS NOT NULL
  ORDER BY 10 DESC, 7 ASC, 1
  LIMIT p_k
$$;


ALTER FUNCTION wissen.suche(p_abteilung text, p_vektor public.vector, p_k integer, p_variante text, p_volltext text) OWNER TO wissen_owner;

--
-- Name: zaehle(text, numeric, boolean, text, boolean); Type: FUNCTION; Schema: wissen; Owner: wissen_owner
--

CREATE FUNCTION wissen.zaehle(p_login text, p_kosten numeric, p_fehler boolean, p_art text, p_teilfragen_verworfen boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'wissen', 'pg_temp'
    AS $$
BEGIN
  IF p_login IS NULL OR p_login NOT IN ('demo-vertrieb', 'demo-service', 'demo-personal') THEN
    RAISE EXCEPTION 'zaehle Login nicht erlaubt';
  END IF;
  IF p_kosten IS NULL OR p_kosten < 0 OR p_fehler IS NULL OR p_teilfragen_verworfen IS NULL THEN
    RAISE EXCEPTION 'zaehle Kosten oder Fehler unlesbar';
  END IF;
  IF p_art IS NULL OR p_art NOT IN ('antwort', 'absage_code', 'absage_modell', 'gesperrt', 'sonst') THEN
    RAISE EXCEPTION 'zaehle Art unbekannt';
  END IF;
  INSERT INTO wissen.zaehler AS z (tag, login, anzahl, kosten_eur, fehler, absage_code, absage_modell, gesperrt, teilfragen_verworfen)
  VALUES ((now() AT TIME ZONE 'Europe/Berlin')::date, p_login, 1, p_kosten, CASE WHEN p_fehler THEN 1 ELSE 0 END,
          CASE WHEN p_art = 'absage_code' THEN 1 ELSE 0 END, CASE WHEN p_art = 'absage_modell' THEN 1 ELSE 0 END,
          CASE WHEN p_art = 'gesperrt' THEN 1 ELSE 0 END, CASE WHEN p_teilfragen_verworfen THEN 1 ELSE 0 END)
  ON CONFLICT (tag, login) DO UPDATE
    SET anzahl = z.anzahl + 1, kosten_eur = z.kosten_eur + excluded.kosten_eur, fehler = z.fehler + excluded.fehler,
        absage_code = z.absage_code + excluded.absage_code, absage_modell = z.absage_modell + excluded.absage_modell,
        gesperrt = z.gesperrt + excluded.gesperrt, teilfragen_verworfen = z.teilfragen_verworfen + excluded.teilfragen_verworfen;
END
$$;


ALTER FUNCTION wissen.zaehle(p_login text, p_kosten numeric, p_fehler boolean, p_art text, p_teilfragen_verworfen boolean) OWNER TO wissen_owner;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: dokumente; Type: TABLE; Schema: wissen; Owner: wissen_owner
--

CREATE TABLE wissen.dokumente (
    id text NOT NULL,
    titel text NOT NULL,
    abteilung text NOT NULL,
    fassung text,
    stand date,
    CONSTRAINT dokumente_abteilung_check CHECK ((abteilung = ANY (ARRAY['Allgemein'::text, 'Vertrieb'::text, 'Service'::text, 'Personal'::text]))),
    CONSTRAINT dokumente_id_check CHECK ((id ~ '^[A-Z]{2}-[0-9]{2}$'::text))
);


ALTER TABLE wissen.dokumente OWNER TO wissen_owner;

--
-- Name: stuecke; Type: TABLE; Schema: wissen; Owner: wissen_owner
--

CREATE TABLE wissen.stuecke (
    id text NOT NULL,
    dokument text NOT NULL,
    variante text NOT NULL,
    nr integer NOT NULL,
    abschnitte text[] NOT NULL,
    text text NOT NULL,
    einbettung public.vector(1024) NOT NULL,
    modell text NOT NULL,
    volltext tsvector GENERATED ALWAYS AS (to_tsvector('german'::regconfig, text)) STORED,
    CONSTRAINT stuecke_abschnitte_check CHECK ((cardinality(abschnitte) >= 1)),
    CONSTRAINT stuecke_nr_check CHECK ((nr >= 1)),
    CONSTRAINT stuecke_text_check CHECK ((text <> ''::text)),
    CONSTRAINT stuecke_variante_check CHECK ((variante = ANY (ARRAY['A'::text, 'B'::text, 'C'::text])))
);


ALTER TABLE wissen.stuecke OWNER TO wissen_owner;

--
-- Name: zaehler; Type: TABLE; Schema: wissen; Owner: wissen_owner
--

CREATE TABLE wissen.zaehler (
    tag date NOT NULL,
    login text NOT NULL,
    anzahl integer DEFAULT 0 NOT NULL,
    kosten_eur numeric(12,8) DEFAULT 0 NOT NULL,
    fehler integer DEFAULT 0 NOT NULL,
    absage_code integer DEFAULT 0 NOT NULL,
    absage_modell integer DEFAULT 0 NOT NULL,
    gesperrt integer DEFAULT 0 NOT NULL,
    teilfragen_verworfen integer DEFAULT 0 NOT NULL,
    CONSTRAINT zaehler_absage_code_check CHECK ((absage_code >= 0)),
    CONSTRAINT zaehler_absage_modell_check CHECK ((absage_modell >= 0)),
    CONSTRAINT zaehler_anzahl_check CHECK ((anzahl >= 0)),
    CONSTRAINT zaehler_fehler_check CHECK ((fehler >= 0)),
    CONSTRAINT zaehler_gesperrt_check CHECK ((gesperrt >= 0)),
    CONSTRAINT zaehler_kosten_eur_check CHECK ((kosten_eur >= (0)::numeric)),
    CONSTRAINT zaehler_login_check CHECK ((login = ANY (ARRAY['demo-vertrieb'::text, 'demo-service'::text, 'demo-personal'::text, 'messung'::text]))),
    CONSTRAINT zaehler_teilfragen_verworfen_check CHECK ((teilfragen_verworfen >= 0))
);


ALTER TABLE wissen.zaehler OWNER TO wissen_owner;

--
-- Name: dokumente dokumente_pkey; Type: CONSTRAINT; Schema: wissen; Owner: wissen_owner
--

ALTER TABLE ONLY wissen.dokumente
    ADD CONSTRAINT dokumente_pkey PRIMARY KEY (id);


--
-- Name: stuecke stuecke_dokument_variante_nr_key; Type: CONSTRAINT; Schema: wissen; Owner: wissen_owner
--

ALTER TABLE ONLY wissen.stuecke
    ADD CONSTRAINT stuecke_dokument_variante_nr_key UNIQUE (dokument, variante, nr);


--
-- Name: stuecke stuecke_pkey; Type: CONSTRAINT; Schema: wissen; Owner: wissen_owner
--

ALTER TABLE ONLY wissen.stuecke
    ADD CONSTRAINT stuecke_pkey PRIMARY KEY (id);


--
-- Name: zaehler zaehler_pkey; Type: CONSTRAINT; Schema: wissen; Owner: wissen_owner
--

ALTER TABLE ONLY wissen.zaehler
    ADD CONSTRAINT zaehler_pkey PRIMARY KEY (tag, login);


--
-- Name: stuecke_variante; Type: INDEX; Schema: wissen; Owner: wissen_owner
--

CREATE INDEX stuecke_variante ON wissen.stuecke USING btree (variante);


--
-- Name: stuecke_volltext; Type: INDEX; Schema: wissen; Owner: wissen_owner
--

CREATE INDEX stuecke_volltext ON wissen.stuecke USING gin (volltext);


--
-- Name: stuecke stuecke_dokument_fkey; Type: FK CONSTRAINT; Schema: wissen; Owner: wissen_owner
--

ALTER TABLE ONLY wissen.stuecke
    ADD CONSTRAINT stuecke_dokument_fkey FOREIGN KEY (dokument) REFERENCES wissen.dokumente(id) ON DELETE CASCADE;


--
-- Name: SCHEMA wissen; Type: ACL; Schema: -; Owner: wissen_owner
--

GRANT USAGE ON SCHEMA wissen TO wissen_app;
GRANT USAGE ON SCHEMA wissen TO wissen_import;


--
-- Name: FUNCTION kostenrest(); Type: ACL; Schema: wissen; Owner: wissen_owner
--

REVOKE ALL ON FUNCTION wissen.kostenrest() FROM PUBLIC;
GRANT ALL ON FUNCTION wissen.kostenrest() TO wissen_app;


--
-- Name: FUNCTION suche(p_abteilung text, p_vektor public.vector, p_k integer, p_variante text, p_volltext text); Type: ACL; Schema: wissen; Owner: wissen_owner
--

REVOKE ALL ON FUNCTION wissen.suche(p_abteilung text, p_vektor public.vector, p_k integer, p_variante text, p_volltext text) FROM PUBLIC;
GRANT ALL ON FUNCTION wissen.suche(p_abteilung text, p_vektor public.vector, p_k integer, p_variante text, p_volltext text) TO wissen_app;


--
-- Name: FUNCTION zaehle(p_login text, p_kosten numeric, p_fehler boolean, p_art text, p_teilfragen_verworfen boolean); Type: ACL; Schema: wissen; Owner: wissen_owner
--

REVOKE ALL ON FUNCTION wissen.zaehle(p_login text, p_kosten numeric, p_fehler boolean, p_art text, p_teilfragen_verworfen boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION wissen.zaehle(p_login text, p_kosten numeric, p_fehler boolean, p_art text, p_teilfragen_verworfen boolean) TO wissen_app;


--
-- Name: TABLE dokumente; Type: ACL; Schema: wissen; Owner: wissen_owner
--

GRANT SELECT,INSERT,DELETE ON TABLE wissen.dokumente TO wissen_import;


--
-- Name: TABLE stuecke; Type: ACL; Schema: wissen; Owner: wissen_owner
--

GRANT SELECT,INSERT,DELETE ON TABLE wissen.stuecke TO wissen_import;


--
-- PostgreSQL database dump complete
--


