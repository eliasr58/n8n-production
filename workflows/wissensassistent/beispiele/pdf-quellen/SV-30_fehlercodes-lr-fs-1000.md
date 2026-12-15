---
id: SV-30
titel: Fehlercodes der Steuerung LR-FS 1000
abteilung: Service
fassung: 5
stand: 2026-05-11
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Fehlercodes der Steuerung LR-FS 1000

## 1 Aufbau der Codes

Die Steuerung der LR-FS 1000 meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe LR-FS beginnen mit der Ziffer 7.

Bei einem E-Code stoppen Vorschub und Spindel sofort; quittiert wird mit Reset, nachdem die Ursache behoben ist. Bei einem W-Code läuft das aktuelle Programm zu Ende, ein neuer Start ist erst nach dem Quittieren möglich.

Die Grenzwerte in dieser Liste gelten nur für die LR-FS 1000. Die LR-FS 400 und die LR-FS 600 melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.

Der Meldespeicher hält die letzten 300 Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als 2-mal in einer Schicht, wird ein Service-Ticket angelegt.

## 2 Codeliste

Grenzwerte und Maßnahmen für die LR-FS 1000:

| Code | Bedeutung | Grenzwert | Maßnahme |
|---|---|---|---|
| W-703 | Spindeltemperatur erhöht | über 56 °C | Kühlluftfilter ET-FS-1041 prüfen, Zustellung verringern |
| E-704 | Spindeltemperatur zu hoch, Spindel stoppt | über 61 °C | 35 Minuten abkühlen lassen, Lüfter prüfen |
| E-711 | Haltekraft der Magnetspannplatte zu gering | Spannstrom unter 3,8 A | nicht schleifen, Sicherung ET-FS-1017 prüfen |
| E-718 | Unwucht der Schleifscheibe | über 2,2 mm/s | Scheibe Ø 400 mm neu auswuchten und abrichten |
| W-724 | Hydrauliköltemperatur erhöht | über 51 °C | Ölstand prüfen (HLP 46, 190 l), Lüfter reinigen |
| E-731 | Tisch überfährt den Umsteuerpunkt | Überlauf über 8 mm | Umsteuernocken prüfen, Tisch höchstens 20 m/min |
| W-742 | Kühlschmierstoff-Füllstand niedrig | unter 120 l | Tank (420 l) mit 6 bis 8 % nachfüllen |
| E-756 | Schleifscheibe unter Mindestdurchmesser | Ø unter 300 mm | Scheibe tauschen (neu Ø 400 mm), Probelauf 5 Minuten |
| E-783 | Schleppfehler Vertikalachse | über 0,35 mm | Kollision prüfen, Getriebeöl CLP 220 (2 l) prüfen |

## 3 W-703 und E-704 Spindeltemperatur

W-703 warnt bei einer Spindeltemperatur über 56 °C. Der Kühlluftfilter (ET-FS-1041) wird geprüft und die Zustellung je Hub verringert; der Schleifzyklus läuft zu Ende. Über 61 °C stoppt die Spindel mit E-704. Die LR-FS 1000 kühlt dann 35 Minuten ab, erst danach wird quittiert und mit verringerter Zustellung weitergeschliffen.

## 4 E-711 Magnetspannplatte

E-711 bedeutet: Der Spannstrom der Magnetspannplatte liegt unter 3,8 A, die Haltekraft reicht nicht. Tisch und Spindel stoppen sofort; das Werkstück wird erst abgenommen, wenn die Scheibe steht. Steckverbindung am Tisch und die Sicherung des Steuergeräts (ET-FS-1017) prüfen und die Platte vor dem nächsten Schliff mit der Prüftaste testen.

## 5 E-718 und E-756 Schleifscheibe

E-718 meldet eine Unwucht der Schleifscheibe mit einer Schwinggeschwindigkeit über 2,2 mm/s. Die Scheibe wird mit Flansch abgenommen, auf dem Auswuchtbock neu ausgewuchtet und abgerichtet. E-756 sperrt den Start, wenn die Scheibe durch Abrichten unter Ø 300 mm gekommen ist; sie wird gegen eine neue Scheibe Ø 400 × 50 mm getauscht, danach folgt ein Probelauf von 5 Minuten.
