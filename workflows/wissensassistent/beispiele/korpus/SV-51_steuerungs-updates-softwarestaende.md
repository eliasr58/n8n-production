---
id: SV-51
titel: Steuerungs-Updates und Software-Stände
abteilung: Service
fassung: 3
stand: 2026-05-19
erfunden: ja (Beispieldaten, keine echte Firma)
---

# Steuerungs-Updates und Software-Stände

## 1 Geltungsbereich

Die Regel gilt für das Einspielen von Software in Maschinen beim Kunden: die Steuerungssoftware LR-Control 8 der LR-DZ und LR-FS, die Steuerungssoftware LR-Cut 5 der LR-LS, die Schneidtechnologie-Tabellen der LR-LS sowie Firmware von Antrieben und Sicherheitssteuerung.

## 2 Freigegebene Stände

Eingespielt werden nur Software-Stände, die im Software-Verzeichnis des Servicesystems als freigegeben geführt sind. Die Freigabe erteilt die Software-Freigabestelle im Werk Lindachried. Vorabstände, die noch nicht freigegeben sind, werden nur mit schriftlicher Zustimmung des Kunden und der Leitung Servicetechnik eingespielt und im Servicebericht als Vorabstand gekennzeichnet.

## 3 Update-Arten und Rhythmus

Die Rhythmen unterscheiden sich je Baureihe; LR-LS bekommt seltener Hauptversionen, aber öfter Technologietabellen.

| Komponente | Baureihe | Freigaberhythmus | Wer spielt ein |
|---|---|---|---|
| LR-Control 8 Hauptversion | LR-DZ, LR-FS | zweimal jährlich, März und September | Servicetechniker vor Ort |
| LR-Control 8 Wartungsstand | LR-DZ, LR-FS | nach Bedarf | Servicetechniker vor Ort oder per Fernzugang |
| LR-Cut 5 Hauptversion | LR-LS | einmal jährlich im Oktober | Servicetechniker vor Ort |
| Schneidtechnologie-Tabellen | LR-LS | vierteljährlich | per Fernzugang zulässig |
| Firmware Sicherheitssteuerung | alle | nur nach Sicherheitsmitteilung | Servicetechniker vor Ort mit Validierung |
| Firmware Antriebe | alle | nur zur Fehlerbehebung | Servicetechniker vor Ort |

## 4 Vor dem Update

Vor jedem Update wird eine Vollsicherung der Maschinenparameter angelegt (SV-52) und der bisherige Software-Stand aller Komponenten erfasst. Der Kunde stimmt dem Update im Servicebericht schriftlich zu. Auf der Maschine läuft kein Fertigungsauftrag. Für Hauptversionen prüft der Techniker vorher im Software-Verzeichnis, ob die Firmware der Sicherheitssteuerung zum neuen Stand passt.

## 5 Nach dem Update

Nach jedem Update prüft der Techniker Not-Halt, Türverriegelungen und Achsreferenzierung. Nach einem Firmware-Update der Sicherheitssteuerung werden alle Sicherheitsfunktionen vollständig validiert und protokolliert. Den neuen Software-Stand trägt der Techniker innerhalb von 2 Werktagen in die Maschinenakte ein.

## 6 Zurück auf den vorherigen Stand

Die Rückkehr zum vorherigen Stand ist bei Wartungsständen jederzeit zulässig. Bei Hauptversionen ist sie nur über die Vollsicherung und mit Zustimmung der Software-Freigabestelle erlaubt. Für das Einspielen von Hauptversionen braucht der Techniker eine Servicekarte mit Berechtigungsstufe 3.
