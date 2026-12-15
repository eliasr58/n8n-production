---
id: SV-36
titel: Fehlercodes der Steuerung LR-LS 4020
abteilung: Service
fassung: 4
stand: 2026-03-14
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Fehlercodes der Steuerung LR-LS 4020

## 1 Aufbau der Codes

Die Steuerung der LR-LS 4020 meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe LR-LS beginnen mit der Ziffer 8.

Bei einem E-Code stoppen Achsen und Laser sofort; quittiert wird mit Reset, nachdem die Ursache behoben ist. Bei einem W-Code läuft das aktuelle Programm zu Ende, ein neuer Start ist erst nach dem Quittieren möglich.

Die Grenzwerte in dieser Liste gelten nur für die LR-LS 4020. Die LR-LS 3015 und die LR-LS 6025 melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.

Der Meldespeicher hält die letzten 500 Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als 3-mal in einer Schicht, wird ein Service-Ticket angelegt.

## 2 Codeliste

Grenzwerte und Maßnahmen für die LR-LS 4020:

| Code | Bedeutung | Grenzwert | Maßnahme |
|---|---|---|---|
| W-802 | Kühlwassertemperatur erhöht | über 27 °C | Lamellen des Kühlaggregats reinigen, Wasserstand (160 l) prüfen |
| E-803 | Kühlwassertemperatur zu hoch, Laser aus | über 30 °C | 25 Minuten abkühlen lassen, Kühlaggregat prüfen |
| E-815 | Schutzglas verschmutzt | Streulicht über 37 % | Schutzglas reinigen oder tauschen (ET-LS-4016) |
| E-821 | Kollision Schneidkopf | Auslenkung über 1,6 mm | Kopf mit höchstens 3,5 m/min freifahren, Abstandsregelung kalibrieren |
| W-828 | Stickstoffdruck niedrig | unter 18 bar | Versorgung prüfen, Stickstoffschnitte erst ab 20 bar fortsetzen |
| E-834 | Palettenwechsel nicht abgeschlossen | Endlage nach 27 s nicht erreicht | Wechselbereich räumen, HLP 46 (40 l) prüfen |
| W-846 | Filterpatronen der Absaugung zugesetzt | Differenzdruck über 1.700 Pa | Abreinigung starten, Patronen ET-LS-4046 prüfen |
| E-857 | Laserleistung unter Sollwert | Abweichung über 8 % | Schutzglas und Düse prüfen, Leistungsmessung (Nennleistung 12 kW) |
| W-866 | Fettbehälter der Zentralschmierung fast leer | Inhalt unter 0,6 kg | LR-Fett EP2 nachfüllen (Behälter 3 kg) |
| E-879 | Gleichlauffehler Portal X1/X2 | Abweichung über 0,35 mm | nicht quittieren, Zahnstangen (4.050 mm) prüfen, Service-Ticket Priorität 1 |

## 3 W-802 und E-803 Kühlwasser

W-802 warnt, wenn das Kühlwasser der Laserquelle über 27 °C steigt. Lamellen des Kühlaggregats absaugen und den Wasserstand prüfen (Füllmenge 160 l vollentsalztes Wasser). Über 30 °C schaltet E-803 den Laser ab; die Laserquelle bleibt 25 Minuten aus, bevor sie wieder angefordert wird.

## 4 E-815 Schutzglas

E-815 meldet ein verschmutztes Schutzglas: Das Streulicht am Sensor liegt über 37 % des Referenzwerts. Schutzglas über die Wechselschublade ausbauen und gegen Licht prüfen; leichte Beläge werden mit Isopropanol entfernt, Einbrände oder Spritzer bedeuten Tausch (ET-LS-4016). Danach wird der Sensor mit der Taste Referenz Schutzglas neu abgeglichen.

## 5 E-821 Kollision Schneidkopf

E-821 erscheint, wenn die Magnetkupplung des Schneidkopfs um mehr als 1,6 mm auslenkt, meist durch hochstehende Teile. Kopf im Einrichtbetrieb mit höchstens 3,5 m/min freifahren, Kupplung einrasten lassen und die Düse auf Beschädigung prüfen. Danach Abstandsregelung kalibrieren und den Zentriertest machen.

## 6 E-834 Palettenwechsel

E-834 bedeutet: Der Palettenwechsler hat seine Endlage nicht innerhalb von 27 s erreicht (normal 19 s). Wechselbereich auf Schlacke, Restgitter und hochstehende Teile prüfen und den Wechsel mit dem Handbediengerät im Einrichtbetrieb zu Ende fahren. Hydraulikölstand prüfen (HLP 46, 40 l); bei Ölverlust bleibt der Wechsler stehen, bis der Service ihn geprüft hat.
