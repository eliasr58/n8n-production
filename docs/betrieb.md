# Server und Betrieb

## Aufbau

Ein Hetzner-Server, alles in Docker Compose, kein Dienst direkt auf dem Host.

- **Caddy** ist der einzige Eingang. Er läuft mit einem selbst gebauten Rate-Limit-Plugin, einer Body-Grenze und
  Security-Headern. Das Kontaktformular der Website spricht **nur mit `roehrner.eu`** (gleiche Herkunft, kein CORS). Caddy
  reicht den Pfad an n8n weiter, und die Drossel greift, bevor überhaupt eine Ausführung startet.
- **n8n** ist nur an `127.0.0.1:5678` gebunden und wird ausschließlich über Caddy erreicht; die Oberfläche liegt zusätzlich
  hinter Basic Auth.
- **Postgres 16** hält zwei getrennte Datenbanken mit getrennten Rollen: `n8n` für die Instanz, `crm` für Anfragen und
  Kundendaten. Die Rolle, mit der n8n auf die Anfragen zugreift, darf nur lesen und einfügen; das Aufräumen nach Ablauf der
  Frist läuft mit eigenen Rechten.
- **n8n ist auf 2.34.4 festgesetzt** (`n8nio/n8n:2.34.4`), aus zwei Gründen. Erstens behandelt diese Version Fehlerausgänge je
  Node-Typ unterschiedlich; das ist für genau diese Version gemessen (siehe [Wie ich arbeite](arbeitsweise.md)), und ein
  Update verlangt die Messung neu. Zweitens liest die tägliche Workflow-Versionierung die n8n-Tabellen mit einer namentlichen
  Spaltenliste; ein Update, das eine Spalte ändert, würde sonst still ein unvollständiges Abbild versionieren.
- **Alarmweg:** Scheitert ein Workflow, schreibt der hinterlegte Fehler-Workflow (`errorWorkflow`) einen Eintrag ins
  Fehler-Log und meldet an Healthchecks. Scheitert ein Serverjob (Backup, Löschfrist, Versionierung), schickt systemd über
  `OnFailure` eine Mail mit den letzten Journalzeilen. Läuft ein Job gar nicht, schweigt er nicht still: Das Backup meldet
  jeden Erfolg nach außen, bleibt die Meldung aus, kommt der Alarm (Dead-man-Switch). Der Alarmweg selbst testet sich
  wöchentlich. Mahnlauf, Wartungserinnerung und Bewertungsantworten haben je einen eigenen Fehler-Workflow und schicken nach
  jedem Lauf eine Sammelmeldung, auch ohne Vorgang.
- **Backup** nächtlich: `pg_dumpall` beider Datenbanken, n8n-Volume und Konfiguration, AES-256, Kopie auf eine Storage Box in
  einem anderen Rechenzentrum über einen eigenen Sub-Account. Der Restore ist vollständig geprobt, auch von der Storage Box.
- **Löschfristen**, technisch erzwungen: Server-Logs 7 Tage, n8n-Ausführungen 7 Tage, Kontaktanfragen 6 Monate, Backups 14
  Tage.

```mermaid
flowchart TB
    B["Browser"]
    EXT["Google · Notion · Anthropic · SMTP"]
    HC["Healthchecks<br/>externer Ping-Dienst"]
    BOX[("Storage Box<br/>anderes Rechenzentrum")]

    subgraph Server["Hetzner · Ubuntu · Docker Compose"]
        C["Caddy<br/>Rate-Limit · Body-Grenze · Header"]
        S["Website<br/>statisch"]
        N["n8n 2.34.4<br/>nur 127.0.0.1:5678"]
        E["Fehler-Workflow<br/>errorWorkflow"]
        P[("Postgres 16<br/>DB n8n · DB crm<br/>getrennte Rollen")]
        T["systemd-Timer<br/>Backup · Löschfrist · Versionierung · Systemprüfung"]
        A["OnFailure<br/>Alarmmail"]
    end

    B -- "GET /" --> C
    B -- "POST /api/kontakt<br/>gleiche Herkunft" --> C
    C --> S
    C -- "rewrite auf den Webhook" --> N
    N --> P
    N <--> EXT
    N -. "Workflow scheitert" .-> E
    E -.-> HC
    T --> P
    T -- "verschlüsselte Kopie" --> BOX
    T -. "Erfolg (Dead-man)" .-> HC
    T -. "Lauf scheitert" .-> A
```

Mehr zum Aufbau und warum das Formular nicht über die n8n-Subdomain läuft: [`docs/architektur.md`](architektur.md).

## Was läuft

Alles, was die Workflows trägt, liegt unter [`betrieb/`](../betrieb/). Ausführlich beschrieben in
[`betrieb/ops/README.md`](../betrieb/ops/README.md).

| Bereich | Was läuft | Dateien |
|---|---|---|
| Reverse Proxy | Caddy mit Rate-Limit-Plugin, Body-Grenze, Security-Header, Same-Origin-Proxy fürs Kontaktformular | [`betrieb/infra/Caddyfile`](../betrieb/infra/Caddyfile), [`betrieb/infra/caddy-build/`](../betrieb/infra/caddy-build/) |
| Container-Stack | n8n, Postgres und Caddy per Compose, Healthcheck-Abhängigkeit, n8n nur an localhost gebunden | [`betrieb/infra/docker-compose.yml`](../betrieb/infra/docker-compose.yml) |
| Backup | nächtlicher systemd-Timer, AES-256, Kopie auf die Storage Box über einen eigenen Sub-Account | [`betrieb/ops/roehrner-backup.sh`](../betrieb/ops/roehrner-backup.sh) |
| Löschfristen | Kontaktanfragen nach sechs Monaten, dazu Log- und Ausführungsfristen in der Konfiguration | [`betrieb/ops/roehrner-loeschfrist.sh`](../betrieb/ops/roehrner-loeschfrist.sh), [`betrieb/infra/`](../betrieb/infra/) |
| Alarmweg | `OnFailure`-Mail mit Journalzeilen; Sofortmeldung und wöchentlicher Selbsttest über einen externen Ping-Dienst | [`betrieb/ops/README.md`](../betrieb/ops/README.md#alarmweg) |
| Dead-man-Switch | Das Backup meldet jeden erfolgreichen Lauf; bleibt die Meldung aus, kommt der Alarm | [`betrieb/ops/README.md`](../betrieb/ops/README.md#dead-man-switch) |
| Workflow-Versionierung | täglich eine lesende Abfrage an Postgres, je Workflow eine Datei in einem lokalen git ohne Remote | [`betrieb/ops/roehrner-workflow-export.sh`](../betrieb/ops/roehrner-workflow-export.sh) |
| Serverzugang | nur SSH-Schlüssel, `ufw` mit 22/80/443, `fail2ban` | [`betrieb/ops/README.md`](../betrieb/ops/README.md#zugang-zum-server) |

**Drei Entscheidungen, die den Unterschied machen:**

- **Die Drossel sitzt vor n8n, nicht darin.** Ein Zähler im Code-Node hält parallelen Anfragen nicht stand: n8n schreibt
  `staticData` erst am Ende einer Ausführung zurück, parallele Anfragen lesen denselben Stand. Deshalb begrenzt Caddy (drei
  Anfragen je IP in zehn Minuten, 600 je Stunde für den Pfad). Der Code-Node bleibt als zweite Linie.
- **Gemessen statt angenommen.** Am 17.08.2026 habe ich die Härtung gegen den Live-Server geprüft statt gegen meine
  Konfigurationsdatei: Über die n8n-Subdomain war der Webhook an allen Grenzen vorbei erreichbar, 200 KB Nutzlast gingen
  durch. Die Messwerte stehen als Kommentar im [Caddyfile](../betrieb/infra/Caddyfile).
- **Ein Fehler in der Datenbank hält die Benachrichtigung nicht auf.** Im Kontaktformular laufen Speichern und
  Benachrichtigen parallel. Klemmt Postgres, kommt die Anfrage trotzdem per Mail.

**Was gemessen wurde**, jeweils an einem echten Lauf:

- **Restore** vollständig durchgespielt, null Fehler, Hash des Encryption Keys danach identisch; Restore von der Storage Box
  separat geprobt.
- **Fehlerfall des Backups:** Mit verfälschtem Zielhost bricht der Dienst mit Exit-Code 1 ab, statt still durchzulaufen.
- **Kontotrennung auf der Storage Box**, belegt durch den Entzug: Die Box weist den Server-Schlüssel ab, der Backup-Lauf geht
  weiter über den Sub-Account.
- **Alarmweg** mit echten Fehlern, ohne die Produktivkonfiguration anzufassen.
- **Workflow-Versionierung:** Anlegen, Ändern, Archivieren und Löschen eines Test-Workflows erzeugen je genau einen Commit;
  ein Lauf ohne Änderung erzeugt keinen.
- **Drossel gegen gefälschte Absender-IPs:** [`betrieb/ops/smoke-test.sh`](../betrieb/ops/smoke-test.sh).

Kommentare in den Betriebsdateien tragen Kürzel wie `C167`, `CJ-2710` oder `9cv`: Das sind Nummern interner Belege und
Aufträge, die nicht veröffentlicht sind.
