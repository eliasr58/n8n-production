---
id: SV-15
titel: Fehlercodes der Steuerung LR-DZ 250
abteilung: Service
fassung: 5
stand: 2026-08-02
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Fehlercodes der Steuerung LR-DZ 250

## 1 Aufbau der Codes

Die Steuerung der LR-DZ 250 meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe LR-DZ beginnen mit der Ziffer 6.

Bei einem E-Code stoppen Vorschub und Spindel sofort; quittiert wird mit Reset, nachdem die Ursache behoben ist. Bei einem W-Code läuft das aktuelle Programm zu Ende, ein neuer Start ist erst nach dem Quittieren möglich.

Die Grenzwerte in dieser Liste gelten nur für die LR-DZ 250. Die LR-DZ 400 und die LR-DZ 630 melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.

Der Meldespeicher hält die letzten 500 Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als 2-mal in einer Schicht, wird ein Service-Ticket angelegt.

## 2 Codeliste

Grenzwerte und Maßnahmen für die LR-DZ 250:

| Code | Bedeutung | Grenzwert | Maßnahme |
|---|---|---|---|
| W-601 | Spindeltemperatur erhöht | über 58 °C | Filtermatte ET-DZ-2541 prüfen, Programm zu Ende fahren |
| E-602 | Spindeltemperatur zu hoch, Spindel stoppt | über 64 °C | 20 Minuten abkühlen lassen, Kühlaggregat prüfen |
| E-614 | Spanndruck zu niedrig | unter 10 bar | Druckminderer auf 28 bar stellen, Leitungen prüfen |
| W-623 | Hydraulikdruck niedrig | unter 37 bar | HLP 46 bis zur Marke auffüllen (Tank 30 l) |
| E-631 | Revolver nicht verriegelt | keine Meldung nach 1,1 s | Revolver neu referenzieren, Schalter ET-DZ-2563 prüfen |
| W-645 | Druckluft niedrig | unter 5,1 bar | Wartungseinheit prüfen, Filter ET-DZ-2552 tauschen |
| E-652 | Schleppfehler X-Achse | über 0,6 mm | Kollision prüfen, X mit höchstens 1,2 m/min referenzieren |
| E-667 | Pinolenandruck Reitstock zu gering | unter 2 kN | Andruck auf 4 kN einstellen, Pinole reinigen |
| W-672 | Kühlschmierstoff-Füllstand niedrig | unter 80 l | Tank (260 l) mit 6 bis 8 % nachfüllen |
| E-688 | Spindeldrehzahl überschritten | über 4.750 1/min | Drehzahlbegrenzung im Programm auf 4.500 1/min setzen |

## 3 W-601 und E-602 Spindeltemperatur

W-601 meldet eine Spindeltemperatur über 58 °C; das laufende Programm wird zu Ende gefahren. Die Filtermatte des Spindelkühlaggregats (ET-DZ-2541) wird geprüft und bei Verschmutzung getauscht. Steigt die Temperatur über 64 °C, stoppt die Spindel mit E-602. Die LR-DZ 250 muss dann 20 Minuten abkühlen, bevor sie wieder startet; kommt E-602 danach erneut, wird ein Service-Ticket mit Priorität 2 angelegt.

## 4 E-614 Spanndruck

E-614 bedeutet: Der Spanndruck des Futters liegt unter 10 bar. Die Spindel stoppt sofort, das Futter bleibt geschlossen. Nicht von Hand lösen, sondern zuerst Hydraulikölstand und Druckminderer prüfen, Sollwert für Stahlwerkstücke 28 bar. Leckt eine Leitung am Spannzylinder, bleibt die Maschine aus, bis die Servicetechnik sie getauscht hat.

## 5 E-631 Revolververriegelung

E-631 erscheint, wenn der Revolver nach dem Schwenken länger als 1,1 s keine Verriegelung meldet. Revolver im Handbetrieb auf Station 1 schwenken und die Referenzfahrt des Revolvers starten. Häufigste Ursache sind Späne an der Verzahnung; kommt der Fehler trotz Reinigung wieder, ist meist der Näherungsschalter ET-DZ-2563 defekt.

## 6 E-652 Schleppfehler X-Achse

E-652 meldet einen Schleppfehler der X-Achse über 0,6 mm, meist nach einer Kollision des Revolvers. Erst Revolver und Werkstück auf Schäden prüfen, dann einmal quittieren und die X-Achse im Einrichtbetrieb mit höchstens 1,2 m/min referenzieren. Kommt E-652 erneut, wird nicht weitergefahren, sondern ein Service-Ticket mit Priorität 1 angelegt.
