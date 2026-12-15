---
id: SV-52
titel: Sicherung der Maschinenparameter
abteilung: Service
fassung: 2
stand: 2026-05-19
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Sicherung der Maschinenparameter

## 1 Zweck

Maschinenparameter enthalten Achsdaten, Kompensationstabellen, Sicherheitsparameter, das Anpassprogramm der Maschine und bei LR-LS zusätzlich die Schneidtechnologie-Tabellen. Gehen sie verloren, steht die Maschine bis zur Neuvermessung. Deshalb sichert die Servicetechnik die Parameter vor jedem Eingriff, der sie verändern kann.

## 2 Anlass und Umfang

| Anlass | Sicherungsumfang | Ablage |
|---|---|---|
| Vor jedem Steuerungs-Update | Vollsicherung | Maschinenakte im Servicesystem |
| Vor Tausch von Antrieb, Motor oder Messsystem | Vollsicherung | Maschinenakte |
| Vor Parameteränderungen im Servicebetrieb | Teilsicherung der betroffenen Gruppe | Maschinenakte |
| Nach Abschluss jedes Wartungseinsatzes | Vollsicherung | Maschinenakte und Datenträger beim Kunden |
| Vor einer Maschinenverlagerung | doppelte Vollsicherung | Maschinenakte und zweiter Datenträger |
| Vor Retrofit oder Steuerungstausch | Vollsicherung und Bildschirmfotos aller Parameterseiten | Projektordner Retrofit |

## 3 Dateiname und Ablage

Dateinamen folgen dem Schema Seriennummer, Datum, Anlass und Kürzel des Technikers, getrennt durch Unterstriche. Gesichert wird auf die verschlüsselten Datenträger aus dem Fahrzeugbestand (SV-41), nie auf Datenträger oder Rechner des Kunden. Der Techniker lädt die Sicherung spätestens am folgenden Werktag in die Maschinenakte hoch und löscht sie danach vom Datenträger.

## 4 Aufbewahrung je Baureihe

Für LR-DZ und LR-FS bleiben die letzten 5 Vollsicherungen in der Maschinenakte. Für LR-LS bleiben wegen der Schneidtechnologie-Tabellen die letzten 10 Vollsicherungen. Der Auslieferungsstand bleibt bei allen Baureihen dauerhaft erhalten. Teilsicherungen werden nach 2 Jahren gelöscht.

## 5 Prüfung der Sicherung

Jede Sicherung wird sofort nach dem Erstellen geprüft: Prüfsumme, Lesbarkeit und plausible Dateigröße. Zusätzlich spielt die Software-Freigabestelle jede 20. hochgeladene Vollsicherung probeweise auf das Testsystem im Werk Lindachried zurück.

## 6 Wiederherstellen

Parameter stellt nur ein Techniker mit Baureihenfreigabe wieder her. Nach dem Wiederherstellen von Sicherheitsparametern werden alle Sicherheitsfunktionen geprüft. Der Kunde wird vorher informiert und bestätigt das Wiederherstellen im Servicebericht.
