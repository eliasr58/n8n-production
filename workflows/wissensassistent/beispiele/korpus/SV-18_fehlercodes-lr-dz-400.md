---
id: SV-18
titel: Fehlercodes der Steuerung LR-DZ 400
abteilung: Service
fassung: 5
stand: 2026-11-20
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Fehlercodes der Steuerung LR-DZ 400

## 1 Aufbau der Codes

Die Steuerung der LR-DZ 400 meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe LR-DZ beginnen mit der Ziffer 6.

Ein E-Code stoppt Vorschub und Spindel sofort, quittiert wird erst nach Behebung der Ursache mit Reset. Ein W-Code lässt das laufende Programm zu Ende laufen; neu gestartet wird erst nach dem Quittieren.

Die Grenzwerte in dieser Liste gelten nur für die LR-DZ 400. Die LR-DZ 250 und die LR-DZ 630 melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.

Der Meldespeicher hält die letzten 200 Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als 3-mal in einer Schicht, wird ein Service-Ticket angelegt.

## 2 Codeliste

Grenzwerte und Maßnahmen für die LR-DZ 400:

| Code | Bedeutung | Grenzwert | Maßnahme |
|---|---|---|---|
| W-601 | Spindeltemperatur erhöht | über 62 °C | Filtermatte ET-DZ-4041 prüfen, Programm zu Ende fahren |
| E-602 | Spindeltemperatur zu hoch, Spindel stoppt | über 68 °C | 30 Minuten abkühlen lassen, Kühlaggregat prüfen |
| E-614 | Spanndruck zu niedrig | unter 12 bar | Druckminderer auf 33 bar stellen, Leitungen prüfen |
| W-623 | Hydraulikdruck niedrig | unter 41 bar | HLP 46 bis zur Marke auffüllen (Tank 45 l) |
| E-631 | Revolver nicht verriegelt | keine Meldung nach 1,6 s | Revolver neu referenzieren, Schalter ET-DZ-4063 prüfen |
| W-645 | Druckluft niedrig | unter 5,3 bar | Wartungseinheit prüfen, Filter ET-DZ-4052 tauschen |
| E-652 | Schleppfehler X-Achse | über 0,8 mm | Kollision prüfen, X mit höchstens 1,7 m/min referenzieren |
| E-667 | Pinolenandruck Reitstock zu gering | unter 7 kN | Andruck auf 9 kN einstellen, Pinole reinigen |
| W-672 | Kühlschmierstoff-Füllstand niedrig | unter 130 l | Tank (420 l) mit 6 bis 8 % nachfüllen |
| E-688 | Spindeldrehzahl überschritten | über 3.100 1/min | Drehzahlbegrenzung im Programm auf 3.000 1/min setzen |

## 3 W-601 und E-602 Spindeltemperatur

W-601 meldet eine Spindeltemperatur über 62 °C; das laufende Programm wird zu Ende gefahren. Die Filtermatte des Spindelkühlaggregats (ET-DZ-4041) wird geprüft und bei Verschmutzung getauscht. Steigt die Temperatur über 68 °C, stoppt die Spindel mit E-602. Die LR-DZ 400 muss dann 30 Minuten abkühlen, bevor sie wieder startet; kommt E-602 danach erneut, wird ein Service-Ticket mit Priorität 2 angelegt.

## 4 E-614 Spanndruck

E-614 bedeutet: Der Spanndruck des Futters liegt unter 12 bar. Die Spindel stoppt sofort, das Futter bleibt geschlossen. Nicht von Hand lösen, sondern zuerst Hydraulikölstand und Druckminderer prüfen, Sollwert für Stahlwerkstücke 33 bar. Leckt eine Leitung am Spannzylinder, bleibt die Maschine aus, bis die Servicetechnik sie getauscht hat.

## 5 E-631 Revolververriegelung

E-631 erscheint, wenn der Revolver nach dem Schwenken länger als 1,6 s keine Verriegelung meldet. Revolver im Handbetrieb auf Station 1 schwenken und die Referenzfahrt des Revolvers starten. Häufigste Ursache sind Späne an der Verzahnung; kommt der Fehler trotz Reinigung wieder, ist meist der Näherungsschalter ET-DZ-4063 defekt.

## 6 E-652 Schleppfehler X-Achse

E-652 meldet einen Schleppfehler der X-Achse über 0,8 mm, meist nach einer Kollision des Revolvers. Erst Revolver und Werkstück auf Schäden prüfen, dann einmal quittieren und die X-Achse im Einrichtbetrieb mit höchstens 1,7 m/min referenzieren. Kommt E-652 erneut, wird nicht weitergefahren, sondern ein Service-Ticket mit Priorität 1 angelegt.
