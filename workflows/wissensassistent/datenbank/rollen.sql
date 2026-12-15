-- Wissensassistent: Rollen und Datenbank "wissen", ohne Passwoerter. Als Superuser ausfuehren, vor schema.sql.
-- Abgeleitet am 15.12.2026 aus der laufenden Instanz (pg_roles, pg_database): Eigner wissen_owner ohne Login,
-- wissen_app (Workflow, nur Funktionen) und wissen_import (Einlesen) mit Login; PUBLIC ohne Rechte an der Datenbank.
-- Passwoerter setzt der Betreiber danach selbst, z. B. in psql mit \password wissen_app (nie in einer Datei).

CREATE ROLE wissen_owner NOLOGIN;
CREATE ROLE wissen_app LOGIN;
CREATE ROLE wissen_import LOGIN;

CREATE DATABASE wissen OWNER wissen_owner;
REVOKE ALL ON DATABASE wissen FROM PUBLIC;
GRANT CONNECT ON DATABASE wissen TO wissen_app;
GRANT CONNECT ON DATABASE wissen TO wissen_import;
