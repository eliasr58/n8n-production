# Aufbau des Repositorys und Export


```
workflows/<name>/   Export (bereinigt) und README je Workflow
workflows/mahnlauf/ dazu kern/ und tests/ — die Logik als JavaScript-Module, 225 Tests mit `node --test`, ohne npm
workflows/wartungserinnerung/
                    ebenso kern/ und tests/ — 160 Tests mit `node --test`, ohne npm; vorlage/ mit der Tabellenvorlage
workflows/bewertungsantworten/
                    ebenso kern/ und tests/ — 170 Tests mit `node --test`, ohne npm; vorlage/ mit der Tabellenvorlage
workflows/bestellerfassung/
                    ebenso kern/ und tests/ — 280 Tests mit `node --test`, ohne npm; beispiele/ mit erfundener Bestellung
                    und der echten Excel-Ausgabe
workflows/belegabgleich/
                    ebenso kern/ und tests/ — 74 Tests; drei Module aus der Bestellerfassung wiederverwendet
                    (kern/WIEDERVERWENDET); beispiele/ mit ABs, Ausgaben und Messtabelle; der Generator in tests/testdaten/
workflows/wissensassistent/
                    ebenso kern/ und tests/ — 207 Tests; datenbank/ mit Schema und Rollen, messung/ mit Messläufer und
                    Messdaten, beispiele/ mit dem erfundenen Bestand und den Fragensätzen, werkzeuge/ mit Generator,
                    Zerlegung in Stücke, Bewertung und PDF-Werkzeugen, betrieb/ mit einem Caddy-Beispiel
betrieb/infra/      Caddyfile, docker-compose.yml, .env.example, Dockerfile für Caddy mit Rate-Limit
betrieb/ops/        Backup, Löschfrist, Alarmweg, Systemprüfung und Workflow-Versionierung: Skripte und systemd-Units
                    smoke-test.sh — Nachweis der Drossel gegen gefälschte Absender-IPs
betrieb/tools/      n8n-status.py — welche Workflows laufen, wann zuletzt, mit welchem Ergebnis
                    n8n-fehler.py — fehlgeschlagene Ausführungen mit Node und Meldung
                    server-artefakte-holen.sh — Betriebsdateien vom Server holen, durch den Sanitizer
docs/               Server und Betrieb, Architektur, Arbeitsweise, Case-Study Kontaktformular
tools/              n8n-export.py — Ist-Stand der Workflows über die Public API ziehen
                    sanitize.py — macht Exporte veröffentlichungsfähig
                    tests/fixtures/ — Testkorpus mit ausschließlich erfundenen Werten
```

Die Bereinigung ist selbst versioniert: [`tools/sanitize.py`](../tools/sanitize.py) ersetzt Credential-IDs, Server-IPs (IPv4 und
IPv6), Notion-IDs, Google-IDs (Drive-Ordner, Dateien, Tabellen — auch in URLs und im Code), Webhook-IDs **und Webhook-Pfade** (der Pfad kann selbst das
Geheimnis sein; stehen bleibt nur der öffentliche Kontaktpfad), lokale Pfade, Namen interner Repositories und Sicherungspfade am Server, Tokens und API-Keys, Werte hinter Schlüsselnamen wie `password` oder `apiKey`, Passwörter in
Connection-Strings, Überwachungs-URLs, den n8n-Host der eigenen Domain, deutsche Rufnummern (erlaubt bleiben die Platzhalter
`0000 …` und `+49 000 …`) und Impressumsangaben aus Mailsignaturen, und wirft n8n-interne Laufzeitfelder weg. Danach
prüft ein breiter gefasster Mustersatz das Ergebnis; bleibt ein Verdacht, wird nichts geschrieben (fail-closed). n8n-eigene
IDs von Knoten, Bedingungen und Zuweisungen bleiben stehen: sie werden am Ort im Workflow erkannt, nicht an ihrer Form, und
die Restprüfung läuft trotzdem über sie (Tests: `python3 -m unittest discover -s tools/tests`). Dieselbe
Bereinigung läuft über die Betriebsdateien, die `betrieb/tools/server-artefakte-holen.sh` vom Server holt; danach prüft das
Skript jede Datei noch einmal unabhängig auf den eigenen n8n-Host, bevor es schreibt.

## Export aktualisieren

```bash
# alle Workflows der Instanz, je nach workflows/<name>/workflow.json
python3 tools/n8n-export.py https://n8n.example.eu
# einen Workflow an eine feste Stelle
python3 tools/n8n-export.py https://n8n.example.eu --id <workflow-id> --ziel workflows/kontaktformular/workflow.json
# Betriebsdateien vom Server
./betrieb/tools/server-artefakte-holen.sh <benutzer>@<SERVER_IP>
```

Die Werkzeuge fragen Zugangsdaten verdeckt ab oder nehmen sie aus `N8N_API_KEY`, `N8N_UI_USER` und `N8N_UI_PASS`. Die
ungereinigte Rohfassung liegt nur während des Laufs in einem temporären Verzeichnis.

Import in n8n 2.34.4: neuen Workflow anlegen, *⋯ → Import from file…*. Danach in jedem Knoten die Credentials zuordnen — die
IDs sind absichtlich entfernt — und die Workflow-Einstellungen (Zeitzone, Error Workflow) neu setzen; der Import übernimmt sie
nicht (gemessen am Mahnlauf mit n8n 2.34.4, siehe dessen Einrichtung).
