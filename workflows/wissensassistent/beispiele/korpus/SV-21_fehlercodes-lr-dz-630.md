---
id: SV-21
titel: Fehlercodes der Steuerung LR-DZ 630
abteilung: Service
fassung: 2
stand: 2026-03-15
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Fehlercodes der Steuerung LR-DZ 630

## 1 Aufbau der Codes

Die Steuerung der LR-DZ 630 meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe LR-DZ beginnen mit der Ziffer 6.

Ein E-Code stoppt Vorschub und Spindel sofort, quittiert wird erst nach Behebung der Ursache mit Reset. Ein W-Code lässt das laufende Programm zu Ende laufen; neu gestartet wird erst nach dem Quittieren.

Die Grenzwerte in dieser Liste gelten nur für die LR-DZ 630. Die LR-DZ 250 und die LR-DZ 400 melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.

Der Meldespeicher hält die letzten 200 Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als 2-mal in einer Schicht, wird ein Service-Ticket angelegt.

## 2 Codeliste

Grenzwerte und Maßnahmen für die LR-DZ 630:

| Code | Bedeutung | Grenzwert | Maßnahme |
|---|---|---|---|
| W-601 | Spindeltemperatur erhöht | über 65 °C | Filtermatte ET-DZ-6341 prüfen, Programm zu Ende fahren |
| E-602 | Spindeltemperatur zu hoch, Spindel stoppt | über 71 °C | 40 Minuten abkühlen lassen, Kühlaggregat prüfen |
| E-614 | Spanndruck zu niedrig | unter 17 bar | Druckminderer auf 40 bar stellen, Leitungen prüfen |
| W-623 | Hydraulikdruck niedrig | unter 44 bar | HLP 46 bis zur Marke auffüllen (Tank 80 l) |
| E-631 | Revolver nicht verriegelt | keine Meldung nach 1,9 s | Revolver neu referenzieren, Schalter ET-DZ-6363 prüfen |
| W-645 | Druckluft niedrig | unter 5,6 bar | Wartungseinheit prüfen, Filter ET-DZ-6352 tauschen |
| E-652 | Schleppfehler X-Achse | über 1,0 mm | Kollision prüfen, X mit höchstens 1,8 m/min referenzieren |
| E-667 | Pinolenandruck Reitstock zu gering | unter 11 kN | Andruck auf 13 kN einstellen, Pinole reinigen |
| W-672 | Kühlschmierstoff-Füllstand niedrig | unter 200 l | Tank (680 l) mit 6 bis 8 % nachfüllen |
| E-688 | Spindeldrehzahl überschritten | über 1.900 1/min | Drehzahlbegrenzung im Programm auf 1.800 1/min setzen |

## 3 W-601 und E-602 Spindeltemperatur

W-601 meldet eine Spindeltemperatur über 65 °C; das laufende Programm wird zu Ende gefahren. Die Filtermatte des Spindelkühlaggregats (ET-DZ-6341) wird geprüft und bei Verschmutzung getauscht. Steigt die Temperatur über 71 °C, stoppt die Spindel mit E-602. Die LR-DZ 630 muss dann 40 Minuten abkühlen, bevor sie wieder startet; kommt E-602 danach erneut, wird ein Service-Ticket mit Priorität 2 angelegt.

## 4 E-614 Spanndruck

E-614 bedeutet: Der Spanndruck des Futters liegt unter 17 bar. Die Spindel stoppt sofort, das Futter bleibt geschlossen. Das Werkstück wird nicht von Hand gelöst; zuerst Hydraulikölstand und Druckminderer prüfen, Sollwert für Stahlwerkstücke 40 bar. Leckt eine Leitung am Spannzylinder, bleibt die Maschine aus, bis die Servicetechnik sie getauscht hat.

## 5 E-631 Revolververriegelung

E-631 erscheint, wenn der Revolver nach dem Schwenken länger als 1,9 s keine Verriegelung meldet. Revolver im Handbetrieb auf Station 1 schwenken und die Referenzfahrt des Revolvers starten. Häufigste Ursache sind Späne an der Verzahnung; kommt der Fehler trotz Reinigung wieder, ist meist der Näherungsschalter ET-DZ-6363 defekt.

## 6 E-652 Schleppfehler X-Achse

E-652 meldet einen Schleppfehler der X-Achse über 1,0 mm, meist nach einer Kollision des Revolvers. Erst Revolver und Werkstück auf Schäden prüfen, dann einmal quittieren und die X-Achse im Einrichtbetrieb mit höchstens 1,8 m/min referenzieren. Kommt E-652 erneut, wird nicht weitergefahren, sondern ein Service-Ticket mit Priorität 1 angelegt.
