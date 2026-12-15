---
id: SV-27
titel: Fehlercodes der Steuerung LR-FS 600
abteilung: Service
fassung: 2
stand: 2026-06-11
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Fehlercodes der Steuerung LR-FS 600

## 1 Aufbau der Codes

Die Steuerung der LR-FS 600 meldet Fehler mit E und Warnungen mit W, jeweils gefolgt von drei Ziffern. Alle Codes der Baureihe LR-FS beginnen mit der Ziffer 7.

Bei einem E-Code stoppen Vorschub und Spindel sofort; quittiert wird mit Reset, nachdem die Ursache behoben ist. Bei einem W-Code läuft das aktuelle Programm zu Ende, ein neuer Start ist erst nach dem Quittieren möglich.

Die Grenzwerte in dieser Liste gelten nur für die LR-FS 600. Die LR-FS 400 und die LR-FS 1000 melden dieselben Codes mit eigenen Grenzwerten; vor jeder Maßnahme wird deshalb das Typschild geprüft.

Der Meldespeicher hält die letzten 300 Meldungen mit Datum und Uhrzeit. Kommt derselbe Code mehr als 3-mal in einer Schicht, wird ein Service-Ticket angelegt.

## 2 Codeliste

Grenzwerte und Maßnahmen für die LR-FS 600:

| Code | Bedeutung | Grenzwert | Maßnahme |
|---|---|---|---|
| W-703 | Spindeltemperatur erhöht | über 54 °C | Kühlluftfilter ET-FS-6041 prüfen, Zustellung verringern |
| E-704 | Spindeltemperatur zu hoch, Spindel stoppt | über 59 °C | 25 Minuten abkühlen lassen, Lüfter prüfen |
| E-711 | Haltekraft der Magnetspannplatte zu gering | Spannstrom unter 2,6 A | nicht schleifen, Sicherung ET-FS-6017 prüfen |
| E-718 | Unwucht der Schleifscheibe | über 1,9 mm/s | Scheibe Ø 300 mm neu auswuchten und abrichten |
| W-724 | Hydrauliköltemperatur erhöht | über 47 °C | Ölstand prüfen (HLP 46, 110 l), Lüfter reinigen |
| E-731 | Tisch überfährt den Umsteuerpunkt | Überlauf über 5 mm | Umsteuernocken prüfen, Tisch höchstens 23 m/min |
| W-742 | Kühlschmierstoff-Füllstand niedrig | unter 80 l | Tank (260 l) mit 6 bis 8 % nachfüllen |
| E-756 | Schleifscheibe unter Mindestdurchmesser | Ø unter 230 mm | Scheibe tauschen (neu Ø 300 mm), Probelauf 3 Minuten |
| E-783 | Schleppfehler Vertikalachse | über 0,30 mm | Kollision prüfen, Getriebeöl CLP 220 (1,2 l) prüfen |

## 3 W-703 und E-704 Spindeltemperatur

W-703 warnt bei einer Spindeltemperatur über 54 °C. Der Kühlluftfilter (ET-FS-6041) wird geprüft und die Zustellung je Hub verringert; der Schleifzyklus läuft zu Ende. Über 59 °C stoppt die Spindel mit E-704. Die LR-FS 600 kühlt dann 25 Minuten ab, erst danach wird quittiert und mit verringerter Zustellung weitergeschliffen.

## 4 E-711 Magnetspannplatte

E-711 bedeutet: Der Spannstrom der Magnetspannplatte liegt unter 2,6 A, die Haltekraft reicht nicht. Tisch und Spindel stoppen sofort; das Werkstück wird erst abgenommen, wenn die Scheibe steht. Steckverbindung am Tisch und die Sicherung des Steuergeräts (ET-FS-6017) prüfen und die Platte vor dem nächsten Schliff mit der Prüftaste testen.

## 5 E-718 und E-756 Schleifscheibe

E-718 meldet eine Unwucht der Schleifscheibe mit einer Schwinggeschwindigkeit über 1,9 mm/s. Die Scheibe wird mit Flansch abgenommen, auf dem Auswuchtbock neu ausgewuchtet und abgerichtet. E-756 sperrt den Start, wenn die Scheibe durch Abrichten unter Ø 230 mm gekommen ist; sie wird gegen eine neue Scheibe Ø 300 × 40 mm getauscht, danach folgt ein Probelauf von 3 Minuten.
