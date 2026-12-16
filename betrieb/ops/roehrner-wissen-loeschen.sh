#!/usr/bin/env bash
# Wissensassistent-Demo (B-0912 S8, Entscheidung Elias 15.12.2026 12:30 "Loeschen statt warten"):
# Laeufe des Workflows XZ7y2e5vdroNgrIn loeschen, damit Fragetexte nie in eine Sicherung gelangen.
# Ausgabe nur Anzahlen, nie Inhalte.
#   roehrner-wissen-loeschen.sh timer     Zeilen aelter als 15 Minuten, egal welcher Status (Timer alle 15 min)
#   roehrner-wissen-loeschen.sh vor-dump  hoechstens 3 min warten (alle 10 s), bis kein Lauf mehr laeuft, dann alle Zeilen
# "Laeuft" heisst status 'running' UND deletedAt leer: n8n laesst fertige, nicht zu speichernde Laeufe auf 'running'
# und setzt nur deletedAt (gemessen 15.12.2026). execution_data, execution_metadata, execution_annotations folgen per
# ON DELETE CASCADE (gemessen 15.12.2026). Laeufe dauern hoechstens etwa 2,5 min; ein aelterer 'running' ist tot.
set -euo pipefail
WF=XZ7y2e5vdroNgrIn
psql_n8n() { docker exec n8n-postgres-1 psql -U n8n -d n8n -X -v ON_ERROR_STOP=1 -tAc "$1"; }
case "${1:-}" in
  timer)
    N=$(psql_n8n "with weg as (delete from execution_entity where \"workflowId\" = '$WF' and \"createdAt\" < now() - interval '15 minutes' returning 1) select count(*) from weg")
    echo "Geloescht: $N Laeufe des Wissensassistenten aelter als 15 Minuten"
    ;;
  vor-dump)
    R=unbekannt
    for _ in $(seq 1 18); do
      R=$(psql_n8n "select count(*) from execution_entity where \"workflowId\" = '$WF' and status = 'running' and \"deletedAt\" is null") || R=unbekannt
      [ "$R" = 0 ] && break
      sleep 10
    done
    N=$(psql_n8n "with weg as (delete from execution_entity where \"workflowId\" = '$WF' returning 1) select count(*) from weg")
    echo "Vor dem Dump geloescht: $N Laeufe des Wissensassistenten (laufend beim Loeschen: $R)"
    ;;
  *)
    echo "Aufruf: $0 timer|vor-dump" >&2
    exit 2
    ;;
esac
