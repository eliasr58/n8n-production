---
id: SV-24
titel: Fehlercodes der Steuerung LR-FS 400
abteilung: Service
fassung: 5
stand: 2026-06-18
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Fehlercodes der Steuerung LR-FS 400

## 1 Aufbau der Codes

Die Steuerung der LR-FS 400 meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe LR-FS beginnen mit der Ziffer 7.

Ein E-Code stoppt Vorschub und Spindel sofort, quittiert wird erst nach Behebung der Ursache mit Reset. Ein W-Code lässt das laufende Programm zu Ende laufen; neu gestartet wird erst nach dem Quittieren.

Die Grenzwerte in dieser Liste gelten nur für die LR-FS 400. Die LR-FS 600 und die LR-FS 1000 melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.

Der Meldespeicher hält die letzten 300 Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als 2-mal in einer Schicht, wird ein Service-Ticket angelegt.

## 2 Codeliste

Grenzwerte und Maßnahmen für die LR-FS 400:

| Code | Bedeutung | Grenzwert | Maßnahme |
|---|---|---|---|
| W-703 | Spindeltemperatur erhöht | über 50 °C | Kühlluftfilter ET-FS-4041 prüfen, Zustellung verringern |
| E-704 | Spindeltemperatur zu hoch, Spindel stoppt | über 55 °C | 15 Minuten abkühlen lassen, Lüfter prüfen |
| E-711 | Haltekraft der Magnetspannplatte zu gering | Spannstrom unter 1,7 A | nicht schleifen, Sicherung ET-FS-4017 prüfen |
| E-718 | Unwucht der Schleifscheibe | über 1,5 mm/s | Scheibe Ø 200 mm neu auswuchten und abrichten |
| W-724 | Hydrauliköltemperatur erhöht | über 44 °C | Ölstand prüfen (HLP 46, 60 l), Lüfter reinigen |
| E-731 | Tisch überfährt den Umsteuerpunkt | Überlauf über 3 mm | Umsteuernocken prüfen, Tisch höchstens 25 m/min |
| W-742 | Kühlschmierstoff-Füllstand niedrig | unter 50 l | Tank (150 l) mit 6 bis 8 % nachfüllen |
| E-756 | Schleifscheibe unter Mindestdurchmesser | Ø unter 155 mm | Scheibe tauschen (neu Ø 200 mm), Probelauf 2 Minuten |
| E-783 | Schleppfehler Vertikalachse | über 0,20 mm | Kollision prüfen, Getriebeöl CLP 220 (0,8 l) prüfen |

## 3 W-703 und E-704 Spindeltemperatur

W-703 warnt bei einer Spindeltemperatur über 50 °C. Der Kühlluftfilter (ET-FS-4041) wird geprüft und die Zustellung je Hub verringert; der Schleifzyklus läuft zu Ende. Über 55 °C stoppt die Spindel mit E-704. Die LR-FS 400 kühlt dann 15 Minuten ab, erst danach wird quittiert und mit verringerter Zustellung weitergeschliffen.

## 4 E-711 Magnetspannplatte

E-711 bedeutet: Der Spannstrom der Magnetspannplatte liegt unter 1,7 A, die Haltekraft reicht nicht. Tisch und Spindel stoppen sofort; das Werkstück wird erst abgenommen, wenn die Scheibe steht. Steckverbindung am Tisch und die Sicherung des Steuergeräts (ET-FS-4017) prüfen und die Platte vor dem nächsten Schliff mit der Prüftaste testen.

## 5 E-718 und E-756 Schleifscheibe

E-718 meldet eine Unwucht der Schleifscheibe mit einer Schwinggeschwindigkeit über 1,5 mm/s. Die Scheibe wird mit Flansch abgenommen, auf dem Auswuchtbock neu ausgewuchtet und abgerichtet. E-756 sperrt den Start, wenn die Scheibe durch Abrichten unter Ø 155 mm gekommen ist; sie wird gegen eine neue Scheibe Ø 200 × 20 mm getauscht, danach folgt ein Probelauf von 2 Minuten.
