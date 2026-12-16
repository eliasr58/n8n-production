# n8n im Eigenbetrieb: Workflows und Server

[![Tests](https://github.com/eliasr58/n8n-production/actions/workflows/tests.yml/badge.svg)](https://github.com/eliasr58/n8n-production/actions/workflows/tests.yml)

KI-Workflows für Büroarbeit, gebaut mit n8n und Claude, und der Server, auf dem sie laufen. Die KI bereitet vor, ein Mensch oder fester Code entscheidet. Alle Beispieldaten sind erfunden, Zugangsdaten sind entfernt.

[![Mahnlauf in drei Schritten: offene Rechnungen, Erinnerung aus fester Textvorlage, Bericht an den Betrieb. Erfundene Beispieldaten.](workflows/mahnlauf/bild/ergebnis.png)](workflows/mahnlauf/)

## Workflows

| Workflow | Was er macht | Automatische Tests |
|---|---|---|
| [Wissensassistent](workflows/wissensassistent/) | Beantwortet Fragen nur aus den Unterlagen des Betriebs, mit Quelle und zitierter Stelle zu jeder Aussage; jede Abteilung sieht nur ihre eigenen Dokumente; mehrteilige Fragen sucht er je Teilfrage; gemessen an 188 Dokumenten mit 40 neuen Kontrollfragen (39 richtig, 0 erfunden, 8 von 8 Manipulationsversuchen abgewehrt) | 206 |
| [Belegabgleich](workflows/belegabgleich/) | Prüft Auftragsbestätigungen (PDF oder Scan) gegen den Bestell-Export und liefert eine Abweichungsliste | 74 |
| [Bestellerfassung](workflows/bestellerfassung/) | Liest Bestellungen aus PDF oder Scan, prüft jede Position gegen die Artikelliste und gibt das Ergebnis dorthin, wo der Betrieb es braucht (in der Demo als Excel-Datei); zwei Lesungen je Beleg; dazu eine Zählzeile je Lauf und ein Wochenbericht je Betrieb als PDF | 280 |
| [Mahnlauf](workflows/mahnlauf/) | Gleicht offene Rechnungen mit dem Kontoauszug ab und mahnt stufenweise, erst nach Freigabe | 225 |
| [Bewertungsantworten](workflows/bewertungsantworten/) | Claude entwirft Antworten auf Online-Bewertungen, Code prüft, veröffentlicht wird nur Freigegebenes | 170 |
| [Wartungserinnerung](workflows/wartungserinnerung/) | Schreibt Kunden vor der fälligen Wartung an, Claude ordnet die Antworten ein | 160 |
| [Kontaktformular](workflows/kontaktformular/) | Nimmt Anfragen von roehrner.eu an, prüft, speichert, benachrichtigt | – (läuft produktiv) |

**Frühere Workflows** (August 2026, nicht aktiv, entstanden vor Kern und Tests): [Eingangsrechnungen](workflows/eingangsrechnungen/), [Posteingang](workflows/posteingang/)

Jeder Ordner enthält den Export zum Import in n8n und ein README mit Ablauf, Einrichtung und Grenzen.

## Betrieb

Ein Hetzner-Server mit Docker Compose: Caddy als einziger Eingang mit Drossel, n8n nur intern erreichbar, Postgres mit getrennten Rollen, verschlüsseltes Backup mit geprobtem Restore, technisch erzwungene Löschfristen und ein Alarm, wenn etwas scheitert oder gar nicht erst läuft.

**Drei Entscheidungen, die den Unterschied machen:**

- **Die Drossel sitzt vor n8n, nicht darin.** Ein Zähler in n8n hält parallelen Anfragen nicht stand, deshalb begrenzt Caddy, bevor eine Ausführung startet.
- **Gemessen statt angenommen.** Die Härtung wurde am Live-Server geprüft, nicht an der Konfigurationsdatei. Dabei fiel eine Lücke auf, die in der Datei nicht zu sehen war.
- **Ein Fehler in der Datenbank hält die Benachrichtigung nicht auf.** Speichern und Benachrichtigen laufen parallel.

## Mehr dazu

- [Server und Betrieb](docs/betrieb.md): Aufbau, Backup, Löschfristen, Alarmweg und was davon gemessen wurde
- [Wie ich arbeite](docs/arbeitsweise.md): Messen statt annehmen, Prüfung der KI-Ergebnisse und was hier nicht steht
- [Case-Study Kontaktformular](docs/case-study-kontaktformular.md): eine Pipeline von der Eingabe bis zur Löschfrist
- [Aufbau des Repositorys und Export](docs/repository.md): Ordner, Bereinigung der Exporte, Import in n8n

**Tests:** `node --test "workflows/*/tests/*.test.js"` (Node 22 oder neuer), laufen auch automatisch bei jedem Push.

**Werkzeuge:** n8n 2.34.4 · Claude (API, Claude Code, MCP) · JavaScript · Python für Skripte · Docker Compose · Postgres 16 · Caddy · Hetzner

**Elias Röhrner** · Aldersbach · [roehrner.eu](https://roehrner.eu)

MIT-Lizenz, siehe [LICENSE](LICENSE).
