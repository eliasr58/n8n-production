---
id: SV-33
titel: Fehlercodes der Steuerung LR-LS 3015
abteilung: Service
fassung: 4
stand: 2026-03-17
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Fehlercodes der Steuerung LR-LS 3015

## 1 Aufbau der Codes

Die Steuerung der LR-LS 3015 meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe LR-LS beginnen mit der Ziffer 8.

Bei einem E-Code stoppen Achsen und Laser sofort; quittiert wird mit Reset, nachdem die Ursache behoben ist. Bei einem W-Code läuft das aktuelle Programm zu Ende, ein neuer Start ist erst nach dem Quittieren möglich.

Die Grenzwerte in dieser Liste gelten nur für die LR-LS 3015. Die LR-LS 4020 und die LR-LS 6025 melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.

Der Meldespeicher hält die letzten 200 Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als 3-mal in einer Schicht, wird ein Service-Ticket angelegt.

## 2 Codeliste

Grenzwerte und Maßnahmen für die LR-LS 3015:

| Code | Bedeutung | Grenzwert | Maßnahme |
|---|---|---|---|
| W-802 | Kühlwassertemperatur erhöht | über 26 °C | Lamellen des Kühlaggregats reinigen, Wasserstand (90 l) prüfen |
| E-803 | Kühlwassertemperatur zu hoch, Laser aus | über 29 °C | 15 Minuten abkühlen lassen, Kühlaggregat prüfen |
| E-815 | Schutzglas verschmutzt | Streulicht über 32 % | Schutzglas reinigen oder tauschen (ET-LS-3016) |
| E-821 | Kollision Schneidkopf | Auslenkung über 1,2 mm | Kopf mit höchstens 2,5 m/min freifahren, Abstandsregelung kalibrieren |
| W-828 | Stickstoffdruck niedrig | unter 16 bar | Versorgung prüfen, Stickstoffschnitte erst ab 18 bar fortsetzen |
| E-834 | Palettenwechsel nicht abgeschlossen | Endlage nach 22 s nicht erreicht | Wechselbereich räumen, HLP 46 (25 l) prüfen |
| W-846 | Filterpatronen der Absaugung zugesetzt | Differenzdruck über 1.600 Pa | Abreinigung starten, Patronen ET-LS-3046 prüfen |
| E-857 | Laserleistung unter Sollwert | Abweichung über 5 % | Schutzglas und Düse prüfen, Leistungsmessung (Nennleistung 6 kW) |
| W-866 | Fettbehälter der Zentralschmierung fast leer | Inhalt unter 0,4 kg | LR-Fett EP2 nachfüllen (Behälter 2 kg) |
| E-879 | Gleichlauffehler Portal X1/X2 | Abweichung über 0,20 mm | nicht quittieren, Zahnstangen (3.050 mm) prüfen, Service-Ticket Priorität 1 |

## 3 W-802 und E-803 Kühlwasser

W-802 warnt, wenn das Kühlwasser der Laserquelle über 26 °C steigt. Lamellen des Kühlaggregats absaugen und den Wasserstand prüfen (Füllmenge 90 l vollentsalztes Wasser). Über 29 °C schaltet E-803 den Laser ab; die Laserquelle bleibt 15 Minuten aus, bevor sie wieder angefordert wird.

## 4 E-815 Schutzglas

E-815 meldet ein verschmutztes Schutzglas: Das Streulicht am Sensor liegt über 32 % des Referenzwerts. Schutzglas über die Wechselschublade ausbauen und gegen Licht prüfen; leichte Beläge werden mit Isopropanol entfernt, Einbrände oder Spritzer bedeuten Tausch (ET-LS-3016). Danach wird der Sensor mit der Taste Referenz Schutzglas neu abgeglichen.

## 5 E-821 Kollision Schneidkopf

E-821 erscheint, wenn die Magnetkupplung des Schneidkopfs um mehr als 1,2 mm auslenkt, meist durch hochstehende Teile. Kopf im Einrichtbetrieb mit höchstens 2,5 m/min freifahren, Kupplung einrasten lassen und die Düse auf Beschädigung prüfen. Danach Abstandsregelung kalibrieren und den Zentriertest machen.

## 6 E-834 Palettenwechsel

E-834 bedeutet: Der Palettenwechsler hat seine Endlage nicht innerhalb von 22 s erreicht (normal 15 s). Wechselbereich auf Schlacke, Restgitter und hochstehende Teile prüfen und den Wechsel mit dem Handbediengerät im Einrichtbetrieb zu Ende fahren. Hydraulikölstand prüfen (HLP 46, 25 l); bei Ölverlust bleibt der Wechsler stehen, bis der Service ihn geprüft hat.
