# Bestellerfassung

[![Bestellerfassung in drei Schritten: Bestellung als PDF, Ergebnis als Excel-Datei, Gründe für PRÜFEN. Erfundene Beispieldaten.](bild/ergebnis.png)](bild/ergebnis.png)

**Status:** aktiv als Demo · fünf Workflows: Formular (10 Nodes) → Kern (34 Nodes) → IONOS-Aufruf (9 Nodes),
dazu Fehler-Alarm (9 Nodes) und Kennzahlen mit Wochenbericht als PDF (15 Nodes) · **getestet mit n8n 2.34.4** auf
den Fassungen, deren Export hier liegt: 65 erfundene Belege über eine Testkopie des Kerns, drei Läufe über das Formular von außen
(zweimal Text-PDF, einmal Scan), ein Bild (abgewiesen), Fehlerläufe des Fehler-Alarms in einer Testkopie · **das Formular liegt
hinter Basic Auth** mit eigenen Zugangsdaten nur für die Demo · erfolgreiche Läufe werden nicht gespeichert. Alle Daten in diesem
Ordner sind erfunden: Lieferant „Lieferant Beispiel“, Kunden „Kunde Beispiel 01“ und „Kunde Beispiel 02“, Artikel `VP-NNNN`.

**Modell:** `Qwen/Qwen3.8-27B` über den IONOS AI Model Hub. Die Excel-Dateien unter [`beispiele/`](beispiele/) und die
aufgezeichneten Antworten unter `tests/testdaten/` stammen aus einer früheren Fassung mit einem anderen Modell;
das Bild oben aus einem Lauf vor dem Umbau. Die beiden Beispielbelege ergeben in der heutigen Fassung dieselben
Status (siehe [Gemessen, nicht angenommen](#gemessen-nicht-angenommen)).

## Zwei Lesungen je Beleg

```mermaid
flowchart LR
    F["Formular<br/>nur PDF, sonst feste Meldung"] --> K["Kern<br/>Zählzeile, Lesen, Prüfen, Excel"]
    P["Postfachabruf je Betrieb<br/>(vorbereitet)"] -.-> K
    K --> I["IONOS-Aufruf<br/>Modell und Endpunkt an einer Stelle"]
    K -- "Fehler" --> A["Fehler-Alarm<br/>Mail, Zählzeile auf Fehler"]
```

- **Zwei Lesungen:** Der Kern stellt dem Modell dieselbe Anfrage zweimal und vergleicht Artikelnummer, Menge, Einheit und Preis
  je Position sowie Kunde, Bestelldatum und Wunschliefertermin (`kern/lesungen.js`). Weichen die Lesungen ab, steht die Stelle auf
  `PRÜFEN` mit beiden Werten. Dazu die Regel „Menge gleich Positionsnummer“ → `PRÜFEN` (`kern/pruefung.js`). Je Bestellung vier
  Anfragen an das Modell (zwei Lesungen, zwei Kopflesungen), bei ungültiger Antwort bis zu sechs; ist eine Antwort auch nach dem
  neuen Versuch ungültig, endet der Lauf mit einem Fehler statt mit einer Datei.
- **Gemessen, selbst erstellte Belege, mit den Fassungen des Exports:** In über 300 Testläufen kein falsch grüner Beleg (grün = alle
  Positionen `OK` ohne Hinweis, obwohl ein Wert falsch war); ohne die Sicherung wären es mindestens zwei gewesen (dieselben
  Antworten mit nur einer Lesung und ohne die Regel). Jede falsch gelesene kritische Zelle stand auf `PRÜFEN`; kritische Felder
  1444 von 1454 richtig.
- **Grüne Belege:** 39 bis 41 von 65 je Lauf (Messwert mit Streuung zwischen Läufen derselben Belege, keine Zusage).
- **Kosten:** im Mittel 1,8 ct je Bestellung, Median 1,5 ct (65 Belege; Text-PDF 1,76 / 1,47 ct, Scan 1,96 / 1,59 ct, bei
  zwei Seiten bis 4,5 ct), gerechnet aus der Zahl der Token zum Listenpreis (0,40 € / 2,70 € je Million Token Ein-/Ausgabe).
- **Bild im Formular** wird nicht verarbeitet (feste Meldung, kein Lauf des Kerns).
- **Postfachabruf:** ein Dienst im Docker-Netz ohne veröffentlichten Port ([`postfach/`](postfach/)) liest einen benannten Ordner
  eines IMAP-Postfachs; je Betrieb eine eigene Kopie des Abrufs. Bereit, noch an keinen Betrieb angeschlossen.
- **Fehler-Alarm:** Mail mit fester Fehlerart; scheitert die Mail, geht ein Fehlersignal an einen Healthcheck (Adresse im Export
  als Platzhalter).

Die Abschnitte darunter beschreiben den Kern im Einzelnen; Messwerte dort tragen ihr eigenes Datum.

## Problem und für wen

Viele Bestellungen kommen nicht über einen Shop, sondern als PDF: ein ausgefülltes Bestellformular, ein Ausdruck aus der
Warenwirtschaft des Kunden, ein Fax oder ein Scan. Jemand im Innendienst tippt sie ab, Position für Position, und prüft dabei,
ob es die Artikelnummer gibt und ob die Einheit stimmt. Das kostet Zeit, und Fehler fallen erst beim Kommissionieren auf.

Die Bestellerfassung nimmt eine Bestellung als PDF entgegen, als Text-PDF, als Scan mit beliebig vielen Seiten oder als Fax,
dazu optional die Artikelliste des Betriebs. Ein Sprachmodell liest die Bestellung und überträgt sie Wort für Wort in ein festes
JSON-Schema, Zahlen so, wie sie gedruckt sind. **Ob eine Zahl stimmt und ob eine Position stimmt, entscheidet danach Code,
nicht das Modell:** Der Code bestimmt das Zahlenformat, rechnet Menge × Preis gegen den Positionsbetrag nach, prüft die
Vollständigkeit des Belegs und jede Position gegen feste Regeln und die Artikelliste. Heraus kommt eine Excel-Datei mit einer
Zeile je Position und dem Status `OK` oder `PRÜFEN`, bei `PRÜFEN` mit allen Gründen; fehlt etwas am ganzen Beleg, steht es oben
in der Datei.

Die Excel-Datei ist nur die Vorstufe. Ziel ist, das Ergebnis ins System des Kunden zu schreiben, über eine Schnittstelle oder
sonst als Importdatei (siehe [Übergabe ins ERP](#übergabe-ins-erp)).

**Für wen sie sich lohnt:** Betriebe mit vielen wiederkehrenden B2B-Bestellungen per Mail oder PDF, etwa Verbrauchsmaterial,
Verpackung oder Komponenten, deren Artikelstamm als Liste vorliegt.

**Für wen nicht:** Bestellungen, die schon strukturiert ankommen (EDI, Shop, Schnittstelle), und Einzelanfertigungen ohne
Artikelnummern.

## Ablauf

Drei Abläufe: das Formular nimmt die Bestellung an und gibt die Datei zurück, der Kern liest und prüft, der IONOS-Aufruf
spricht mit dem Modell. Gestrichelt: Aufruf eines anderen Ablaufs und seine Rückgabe.

```mermaid
flowchart TB
    subgraph FO["Formular · workflows/bestellerfassung.json"]
        F["Bestellung hochladen<br/>Basic Auth · PDF, optional Artikelliste und Kundenliste, Pflichtfeld Empfänger"] --> AV["Aufruf vorbereiten<br/>Eingangsweg, Lauf, Betrieb; beginnt die Datei mit %PDF-?"]
        AV --> NP{"Nur PDF?"}
        NP -- "nein" --> SP["Abschlussseite nur PDF<br/>feste Meldung, kein Kernlauf"]
        NP -- "ja" --> KA["Kern aufrufen"]
        MG["Modell geantwortet?<br/>sonst Fehler: Modell-Limit oder Modell nicht erreichbar"] --> ID{"Importdatei da?"}
        ID -- "ja" --> AI["Abschlussseite mit Importdatei<br/>Excel und CSV (Entwurf) zum Herunterladen"]
        ID -- "nein" --> AB["Abschlussseite<br/>nur Excel, Hinweis oben"]
        AI --> LF["Lesefehler melden<br/>nur nach einer Meldung: Lauf endet mit Fehler"]
        AB --> LF
    end
    subgraph KE["Kern · workflows/kern.json"]
        KS["Bestellung hochladen<br/>Einstieg für den Aufruf"] --> ZA["Zählzeile anlegen<br/>Postgres: Zeile „läuft“"]
        ZA --> FU["Formular übernehmen"]
        FU --> B["Artikelliste und PDF bereitstellen<br/>kern/liste.js, kern/kunden.js"]
        B --> T["PDF-Text lesen<br/>Extract from File, alle Seiten"]
        T --> O{"Ohne Textebene?"}
        O -- "ja, Scan" --> J["Bilder aus Scan lösen<br/>kern/scan.js, kern/bilder.js"]
        J --> L{"Bilder lesbar?"}
        L -- "nein: JBIG2, JPEG 2000, CMYK …" --> M["Meldung bauen<br/>kern/pruefung.js"]
        L -- "ja" --> FX{"Fax umwandeln?"}
        FX -- "ja, Fax oder Flate" --> G["Fax-Bild umwandeln<br/>Edit Image: TIFF oder PNG → JPEG"]
        FX -- "nein" --> A
        G --> A
        O -- "nein" --> A["Anfrage bauen<br/>kern/anfrage.js"]
        A --> LV["Lesungen vorbereiten<br/>dieselbe Anfrage zweimal"]
        LV --> I1["IONOS fragen<br/>je Lesung ein Aufruf"]
        I1 --> M1{"Modell geantwortet 1?"}
        M1 -- "ja" --> P["Antwort prüfen<br/>kern/antwort.js, je Lesung"]
        P --> N{"Neuer Versuch nötig?"}
        N -- "ja" --> EV["Erneut vorbereiten<br/>nur die ungültige Lesung, genau einmal"]
        EV --> I2["IONOS erneut fragen"]
        I2 --> M2{"Modell geantwortet 2?"}
        M2 -- "ja" --> P2["Zweite Antwort prüfen<br/>kern/antwort.js"]
        N -- "nein" --> KQ
        P2 --> KQ["Kopfanfrage bauen<br/>kern/kopf.js"]
        KQ --> IK["IONOS Kopf fragen<br/>zwei Kopflesungen"]
        IK --> M3{"Modell geantwortet 3?"}
        M3 -- "ja" --> KP["Kopf prüfen<br/>kern/kopf.js"]
        M1 -- "nein" --> MF["Modellfehler zurückgeben<br/>keine Datei"]
        M2 -- "nein" --> MF
        M3 -- "nein" --> MF
        KP --> E["Ergebnis bauen<br/>beide Lesungen gültig, sonst Fehler „Verarbeitung fehlgeschlagen“<br/>kern/lesungen.js, kern/pruefung.js, kern/ergebnis.js, kern/kunden.js, kern/auftrag.js"]
        E --> XL["Excel-Datei bauen<br/>kern/excel.js, kern/import.js: Importdatei nur bei Kopf OK"]
        M --> XL
        XL --> ZB["Zählzeile bauen<br/>kern/zaehlung.js: nur Zahlen und feste Kategorien"]
        ZB --> ZS["Zählzeile abschließen"]
        ZS --> ZG{"Zählzeile geschrieben?"}
        ZG -- "ja" --> DU["Datei übergeben"]
        ZG -- "nein" --> FA["Meldung Zählzeile vorbereiten, Fehler-Alarm aufrufen<br/>Lauf geht weiter"]
        FA --> DU
    end
    subgraph IO["IONOS-Aufruf · workflows/ionos-aufruf.json"]
        AU["Aufruf übernehmen"] --> EI["Einstellungen<br/>Modell und Endpunkt nur hier"]
        EI --> IA["IONOS anfragen<br/>Chat Completions, json_object"]
        IA --> AE["Antwort einordnen"]
        AE --> FE{"Fertig?"}
        FE -- "ja: 2xx mit JSON" --> AA["Antwort ausgeben"]
        FE -- "nein" --> NO{"Nochmal?"}
        NO -- "ja: 429, 5xx, keine Antwort" --> W["Warten<br/>2, 4, 8 Sekunden"]
        W --> IA
        NO -- "nein" --> MM["Modellfehler melden<br/>nach drei Wiederholungen: Modell-Limit oder Modell nicht erreichbar;<br/>anderer HTTP-Status: Fehler „KI-Dienst HTTP …“"]
    end
    KA -.-> KS
    DU -.-> MG
    MF -.-> MG
    I1 -.-> AU
    I2 -.-> AU
    IK -.-> AU
```

1. **Formular.** Pflichtfeld „Bestellung“ (PDF), optional „Artikelliste“ (XLSX, XLS oder CSV), **Pflichtfeld „Empfänger“**:
   die eigene Firma, an die die Bestellung gerichtet ist. Ohne diesen Namen hielt das Modell den Adressblock oft für den Kunden.
   Optional „Kundenliste“ (Abschnitt [Kopffelder und Kundenliste](#kopffelder-und-kundenliste)).
2. **Artikelliste** (`kern/liste.js`, Abschnitt [Artikelliste](#artikelliste)): so, wie sie im Betrieb vorliegt. Die Liste geht
   nie an das Modell; sie wird nur im Code mit den Positionen verglichen (gemessen in den Laufdaten, siehe unten).
3. **Text oder Bild.** Hat das PDF eine Textebene, geht der Text aller Seiten an das Modell, mit Seitenmarken, wenn sich die
   Seiten trennen lassen. Ohne Textebene löst ein Code-Node **alle Bilder** des PDF in Seitenfolge (Seitenbaum, sonst
   Objektfolge; Masken zählen nicht), ohne Bibliothek und ohne OCR, höchstens 20. JPEG (`DCTDecode`) geht unverändert weiter.
   Ein **Fax** (`CCITTFaxDecode`, Group 3 oder 4) wird ohne Umrechnung in ein TIFF gefasst. **Flate-Bilder** (`FlateDecode`,
   Grau, RGB oder mit Farbtabelle, 1 bis 8 Bit) werden ebenfalls nicht entpackt: Mit PNG-Predictor tragen die Zeilen schon die
   Filterbytes eines PNG, die Daten werden unverändert dessen Bildteil; sonst entsteht ein TIFF mit Deflate. Der Knoten
   „Edit Image“ macht aus TIFF und PNG mit GraphicsMagick ein JPEG. Nicht gelesen werden JBIG2, JPEG 2000, Filterketten und bei
   Flate CMYK, Lab und Sonderfarben: Die Datei trägt oben die Meldung „Beleg nicht lesbar – das Bildformat … wird nicht
   unterstützt“ mit dem Grund, danach endet der Lauf mit einem Fehler, damit ein Fehler-Workflow Bescheid gibt.
4. **Modell** (`Qwen/Qwen3.8-27B`, feste Modell-ID, `temperature` 0, `max_tokens` 16 000) überträgt die Bestellung in ein
   festes JSON-Schema: Kunde (der Besteller, nie der Empfänger), Bestelldatum, Wunschliefertermin, Seiten, Seitenzahl laut
   Beleg („Seite x von y“), Zahl der Positionen, Zahl der Bestellungen, Belegsumme und je Position Artikelnummer, Bezeichnung,
   Menge, Einheit, Einzelpreis, Preiseinheit, Rabatt, Positionsbetrag, `sicher` und einen kurzen Grund. **Zahlen kommen als
   Text, so wie sie gedruckt sind** („1.250“, „5,000“, „0,92“); umgerechnet wird nur im Code. Die Anfrage verlangt ein
   JSON-Objekt (`response_format` `json_object`), das Schema steht im Systemtext.
5. **Antwort prüfen** (`kern/antwort.js`). Gültig ist eine Antwort nur mit `finish_reason` `stop`, parsebarem JSON und ohne
   Schemafehler. Der Kern stellt dieselbe Anfrage zweimal („Lesungen vorbereiten“). Ist eine Lesung ungültig, fragt er für
   sie **genau einmal** neu („Erneut vorbereiten“, „IONOS erneut fragen“, „Zweite Antwort prüfen“). Ist eine Lesung auch
   danach ungültig, wirft der Treiber von „Ergebnis bauen“ den Fehler „Verarbeitung fehlgeschlagen“: Der Lauf endet als
   Fehlerlauf, es entsteht keine Datei, der Fehler-Alarm meldet die feste Fehlerart „Verarbeitung fehlgeschlagen“ und setzt die
   Zählzeile auf „Fehler“ (gemessen mit einem Prüfrahmen, der eine Lesung absichtlich abschneidet). Antwortet das
   Modell auch nach drei Wiederholungen nicht (429 oder 5xx), endet der Lauf über „Modellfehler zurückgeben“ und „Modell
   geantwortet?“ im Formular mit der Fehlerart „Modell-Limit“ oder „Modell nicht erreichbar“. Ohne zwei gültige Lesungen wird
   keine Zeile `OK`.
6. **Nachrechnen und Vollständigkeit** (`kern/pruefung.js`), Regeln unten.
7. **Prüfung je Position** (`kern/ergebnis.js`, mit Artikelliste über `kern/pruefung.js`) gegen Pflichtfelder und Artikelliste:
   Artikelnummer, Einheit und Preis je Einheit, soweit die Liste die Spalte hat.
8. **Excel-Datei** (`kern/excel.js`, ohne Bibliothek): Zeilen 1–3 der Kopf, **Zeile 4 der Hinweis** (fett, orange), wenn am
   Beleg etwas nicht stimmt, **Zeile 5 die Artikelliste** (welches Blatt, welche Kopfzeile, welche Spalten, was nicht geprüft
   wird, doppelte Nummern), wenn eine hochgeladen wurde, darunter der Tabellenkopf und die Positionen in den Spalten A–H: Pos,
   Artikelnummer, Bezeichnung, Menge, Einheit, Preis je Einheit (Euro-Format), Status, Grund. `OK` grün, `PRÜFEN` orange.
   Ohne Hinweis und ohne Artikelliste ist die Datei Byte für Byte dieselbe wie vor dem Umbau.

### Artikelliste

| | |
|---|---|
| Formate | Excel als XLSX und als XLS (Excel 97–2003), CSV mit `;`, `,` oder Tabulator in UTF-8, UTF-16 mit BOM oder Windows-1252, Dezimalkomma oder -punkt, Felder in Anführungszeichen auch über mehrere Zeilen. Gelesen ohne Bibliothek im Code-Node (eigener ZIP-, XML- und XLS-Leser, Deflate in `kern/inflate.js`) |
| Kopfzeile | die erste Zeile in den ersten 50 mit einer Spalte für die Artikelnummer; Titel- und Leerzeilen davor fallen weg. Bei mehreren Blättern gilt das erste mit einer solchen Kopfzeile; Zeile 5 der Datei nennt es |
| Spalten | am Namen, ohne Groß-/Kleinschreibung, Punkte, Bindestriche und Leerzeichen; „netto“, „EUR“ am Ende zählen nicht. Artikelnummer: Artikelnummer, Artikel-Nr., Art.-Nr., ArtNr (stark) oder Nummer, Item, SKU (schwach). Bezeichnung: Bezeichnung, Artikelbezeichnung, Beschreibung, Text. Einheit: Einheit, Mengeneinheit, ME. Preis: Preis, Einzelpreis, Listenpreis, VK. Preiseinheit: Preiseinheit, PE, je |
| Pflicht | nur die Artikelnummer. Fehlen Einheit oder Preis, wird ohne diese Prüfung abgeglichen, und Zeile 5 sagt es („ohne Spalte Preis – Preis nicht geprüft“) |
| Werte | Artikelnummern als Text: führende Nullen bleiben (auch aus einem Zahlenformat wie `000000`), „4711.0“ wird „4711“. Preis je Einheit = Preis / Preiseinheit |
| Nicht eindeutig | zwei Spalten für die Artikelnummer: kein Abbruch, oben die Meldung mit den gefundenen Spaltennamen, alle Positionen `PRÜFEN`. Zwei Spalten für Einheit oder Preis: diese Prüfung entfällt, Zeile 5 nennt die Spalten |
| Doppelt | dieselbe Artikelnummer mehrmals mit unterschiedlichen Angaben: Zeile 5 nennt sie, die Positionen dazu stehen auf `PRÜFEN`; mit gleichen Angaben ohne Folge |
| Unbrauchbar | keine Spalte für die Artikelnummer, beschädigte oder fremde Datei: kein Abbruch, oben die Meldung (gefundene Spalten, erwartete Namen), Abgleich ohne Liste, alle Positionen `PRÜFEN` |

**Warum `json_object` und nicht `json_schema`:** Mit `json_schema` lief das Modell in einer Messung nach einem typografischen
Anführungszeichen in eine Schleife aus Leerraum, bis `max_tokens` erreicht war. Deshalb verlangt die Anfrage nur ein
JSON-Objekt, der Systemtext verbietet Anführungszeichen in Textfeldern, und das Schema prüft der Code.

**Regeln für den ganzen Beleg** (`kern/pruefung.js`). Jede setzt einen Hinweis in Zeile 4 und **alle Zeilen auf `PRÜFEN`**:

| Regel | Hinweis |
|---|---|
| das Modell liest weniger Seiten, als die Datei hat, oder der Beleg nennt mehr Seiten („Seite 1 von 2“) | „Möglicherweise unvollständig – gelesen 1 von 2 Seiten“ |
| die gemeldete Zahl der Positionen weicht von den übertragenen ab, oder sie fehlt | „Möglicherweise unvollständig – der Beleg nennt 5 Positionen, übertragen 4“ |
| die gedruckte Belegsumme passt nicht zur Summe der Positionen, oder sie ist nicht prüfbar | „Möglicherweise unvollständig – Belegsumme 3.485,00 weicht von der Summe der Positionen 2595,00 ab“ |
| keine Position erkannt | „Möglicherweise unvollständig – keine Position erkannt“ |
| mehr als eine Bestellung in der Datei | „Mehrere Bestellungen in einer Datei (2) – bitte einzeln erfassen“ |
| Kunde leer oder gleich dem Empfänger (auch verstümmelt: enthalten oder zu 80 % ähnlich) | „Kunde unklar – erfasst ist der Empfänger …“ |

**Regeln je Position**, jede mit eigenem Grund in der Spalte „Grund“:

| Regel | Grund |
|---|---|
| Zahlenformat: Tausender- und Dezimaltrennzeichen je Beleg aus den eindeutigen Zahlen bestimmt; „5,000“ oder „1.250“ ohne solche Zahl ist mehrdeutig | „Zahl mehrdeutig (1,250)“, außer die Rechenprobe passt nur für eine Lesart; Stückzahlen sind ganz („2.500 Stk“ ist 2500) |
| Preiseinheit „je 100“, „per C“, „/1000“: der Preis wird je Einheit umgerechnet | „Preis je 100 umgerechnet (92,00)“, Status bleibt |
| Menge × Preis / Preiseinheit × (1 − Rabatt) ≠ Positionsbetrag | „Menge x Preis passt nicht zum Positionsbetrag (1.188,00)“ |
| … passt nur mit einer anderen Preiseinheit | „Preiseinheit unklar – der Positionsbetrag passt nur zu Preis je 100“ |
| das Modell nennt die Position unsicher | der Grund des Modells |
| Artikelnummer, Bezeichnung, Menge oder Einheit fehlt | „fehlt Menge“, bei mehreren „fehlt Artikelnummer, Menge“ |
| Preis, Menge oder Positionsbetrag fehlt (oder steht ohne Ziffer da, etwa „lt. RV“), während eine andere Position desselben Belegs einen hat; ein Beleg ganz ohne Preise bleibt unberührt | „Preis fehlt – andere Positionen im Beleg haben einen Preis“ |
| Artikelnummer steht nicht in der Artikelliste | „Artikelnummer nicht in der Artikelliste“ |
| Einheit weicht von der Artikelliste ab (nur wenn die Liste eine Spalte Einheit hat) | „Einheit Rolle passt nicht zur Artikelliste (Karton)“ |
| Preis je Einheit weicht vom Listenpreis je Einheit ab, um mehr als 0,5 Cent und 0,1 % (nur wenn Liste und Beleg einen Preis haben und die Einheit passt) | „Preis 0,48 weicht von der Artikelliste ab (0,45)“ |
| Artikelnummer mehrfach in der Liste, mit unterschiedlichen Angaben | „Artikelnummer mehrfach in der Artikelliste mit unterschiedlichen Angaben (Zeilen 2, 9)“ |
| alles erfüllt | Status `OK`, in der Spalte der Grund des Modells |

Als Stück gelten „Stück“, „Stk“, „St“, „pcs“, „pc“, „EA“, „each“, im Beleg wie in der Artikelliste. Eine fehlende Einheit bleibt
`PRÜFEN`. Ein fehlender Preis allein ändert den Status nicht; ein Preistext ohne Ziffern („lt. RV“) gilt als kein Preis.

Die Logik steckt in JavaScript-Modulen unter [`kern/`](kern/). Die Code-Nodes tragen genau diese Bytes vor der Marke
`// ==== Treiber, nicht Teil des Kerns ====`; dahinter steht nur, was n8n braucht. Die Tests unter [`tests/`](tests/) prüfen
dieselben Dateien, `tools/pruefe-kern.py` den Gleichstand mit dem Export.

**Beispiel** ([`beispiele/`](beispiele/)): [`bestellung-text.pdf`](beispiele/bestellung-text.pdf) mit sechs Positionen und
[`artikelliste.csv`](beispiele/artikelliste.csv) ergeben drei Positionen `OK` (eine davon „Stück“ gegen „Stk“ in der Liste) und drei
`PRÜFEN` — Einheit Rolle statt Karton, Artikelnummer nicht in der Liste, Menge fehlt. Der Scan
[`bestellung-scan.pdf`](beispiele/bestellung-scan.pdf) ergibt fünf Positionen `OK`, Preis leer, Liefertermin „KW 51/2026“
wörtlich. Die Excel-Dateien daneben sind die Ausgabe der früheren Fassung (Status und Zahlen gleich, Gründe anders
formuliert).

## Kennzahlen und Wochenbericht

**Eine Zählzeile je Lauf.** Jeder Lauf legt gleich nach dem Formular eine Zeile mit dem Ergebnis „läuft“ an und schließt sie vor
der Abschlussseite ab; bricht der Lauf ab, setzt der Fehler-Workflow sie auf „Fehler“. So hat jeder Lauf genau eine Zeile, auch
ein nicht lesbarer Beleg und ein Fehlerlauf, solange die Datenbank erreichbar ist. **Ist sie es nicht, läuft der Lauf weiter:**
beide Postgres-Knoten fangen den Fehler selbst (`continueRegularOutput`), „Zählzeile geschrieben?“ sieht keine `id`, der
Fehler-Workflow bekommt als Unterlauf nur Lauf-ID, Workflow, Knoten und die Meldung der Datenbank und schickt „Zählzeile nicht
geschrieben“, dann folgt die Abschlussseite mit der Datei. Gemessen bei gesperrter Datenbankrolle: vorher scheiterte der Lauf am
ersten Postgres-Knoten ohne Datei; nachher kam die Datei, genau eine Meldung und keine Zeile, mit erreichbarer Datenbank wieder
genau eine Zeile und keine Meldung. Die Zeile liegt in einer eigenen Postgres-Datenbank
([`kennzahlen/schema.sql`](kennzahlen/schema.sql)) und enthält nur:

| Feld | Inhalt |
|---|---|
| Zeitpunkt, Lauf-ID | Start des Laufs, Ausführungs-ID von n8n |
| Betrieb | das Formularfeld „Empfänger“ (der Betrieb, nicht der Besteller) |
| Eingangsweg | „Formular“ |
| Seiten, Positionen, davon OK, davon PRÜFEN | Zahlen aus der Excel-Tabelle des Laufs |
| Prüfgründe | Zähler je fester Kategorie, etwa „nicht in der Artikelliste“, „Einheit“, „Preis weicht ab“, „Lücke“, „unsicher“ (16 Kategorien) |
| Hinweis „Möglicherweise unvollständig“, mit Artikelliste | Ja/Nein |
| Ergebnis | verarbeitet, nicht lesbar oder Fehler |
| Dauer, Token, Kosten | Hochladen bis fertige Datei; Token beider Anfragen; Kosten in Cent aus den Token |
| Fassung | Kennung aus dem Inhalt des Workflows (n8n gibt die `versionId` im Lauf nicht heraus) |

**Nie in der Zeile:** Belegnummer, Name oder Anschrift des Bestellers, Artikelnummern, Bezeichnungen, Preise, Dateinamen,
Freitext aus dem Beleg. `kern/zaehlung.js` liest aus der Tabelle nur den Status und ordnet jeden Grund über ein festes Muster
einer Kategorie zu; der Text des Grundes wird verworfen. Die Tabelle sperrt sich selbst gegen Text: Ergebnis, Eingangsweg und
Fassung nur aus festen Werten, Prüfgründe nur mit bekannten Schlüsseln und ganzen Zahlen, Positionen müssen aufgehen.
Gemessen: in 128 Zählzeilen aus dem Prüfstand und in allen Zeilen der Läufe von außen kein einziger Wert aus den Belegen
(Positivkontrolle über dieselbe Suche in den Ergebnisdateien schlägt an). Aufbewahrung 12 Monate, ein Löschlauf jeden Tag um
03:30; erfolgreiche Läufe speichert n8n weiterhin nicht.

**Wochenbericht.** Ein eigener Workflow schreibt jeden Montag um 07:00 (Europe/Berlin) je Betrieb eine Mail über die Woche von
Montag bis Sonntag davor (`kern/bericht.js`, fester Textbaustein, jede Zahl aus den Zählzeilen):

- Zahl der Bestellungen und Positionen, Anteil OK und PRÜFEN,
- die drei häufigsten Prüfgründe im Klartext (Zahl der Positionen),
- nicht lesbare und fehlgeschlagene Belege, Läufe ohne Abschluss (Zeile länger als eine Stunde auf „läuft“, zählt nicht als
  fehlgeschlagen), mittlere Durchlaufzeit,
- Vergleich zur Vorwoche, Summe seit Beginn der Zählung,
- „Geschätzte Zeitersparnis, auf Basis Ihrer Angabe von X Minuten je Bestellung“, nur wenn der Betrieb seine Minuten je
  Bestellung von Hand angegeben hat (Bestellungen × Minuten).

Eine Woche ohne Bestellungen ergibt einen kurzen Bericht mit Nullen. Empfänger und Minuten stehen je Betrieb in der Tabelle
`betriebe`; ohne Empfänger geht der Bericht an die eigene Adresse. Ein Fehler im Bericht löst den Fehler-Workflow aus.

```
Guten Tag,

hier die Zahlen der Bestellerfassung für <Betrieb> in der Woche von Montag, 07.12.2026, bis Sonntag, 13.12.2026.

Bestellungen verarbeitet: 1 (Vorwoche: 0)
Positionen: 6 (Vorwoche: 0)
  davon OK: 3 (50,0 %)
  davon PRÜFEN: 3 (50,0 %)
Häufigste Prüfgründe (Zahl der Positionen):
  1. Artikelnummer nicht in der Artikelliste: 1
  2. Einheit weicht von der Artikelliste ab: 1
  3. Artikelnummer, Bezeichnung, Menge oder Einheit fehlt: 1
Nicht lesbare Belege: 1
Fehlgeschlagene Läufe: 1
Läufe ohne Abschluss (Zählung nicht abgeschlossen): 0
Mittlere Durchlaufzeit je Beleg: 26,1 Sekunden

Seit Beginn der Zählung am 08.12.2026: 1 Bestellung, 6 Positionen.
…
```

(Wortlaut aus dem Prüfrahmen, Betriebsname ersetzt.)

### Wochenbericht als PDF

[![Wochenbericht als PDF, Muster mit erfundenen Zahlen](bild/wochenbericht-muster.png)](bild/wochenbericht-muster.png)

Jeder Betrieb bekommt montags eine kurze Mail mit diesem Bericht als PDF im Anhang (A4, eine Seite; Bild:
Muster mit erfundenen Zahlen). Die Seite kommt aus einer festen Vorlage
([`kern/wochenbericht_pdf.js`](kern/wochenbericht_pdf.js), `renderWochenbericht(D)`, ohne Abhängigkeiten; hier wie jeder Export
mit `<ANSCHRIFT>` statt der Geschäftsanschrift im Fuß, ebenso das Bild); die Eingabe `D`
baut [`kern/bericht_pdf.js`](kern/bericht_pdf.js) aus den Zählzeilen und enthält nur Zählwerte und die Firmenbezeichnung:
Berichtsnummer (Kalenderwochen ab dem Beginn je Betrieb, Spalte `betriebe.beginn`; ohne Angabe ab der ersten Zählzeile),
Kalenderwoche nach ISO, die letzten acht Wochen, Vorwoche, Woche, Prüfgründe als Kategorie-Schlüssel aus `kern/zaehlung.js`
(Bezeichnung und Hinweissatz setzt die Vorlage; eine Position darf mehrere Gründe haben, mehr als vier Gründe druckt sie als die
drei häufigsten plus „Weitere Gründe“), Summen seit Beginn aus den aufbewahrten Zeilen und, nur wenn hinterlegt, die Minuten je
Bestellung, auch mit Nachkommastelle (Vorlage Fassung 2).

```
Guten Morgen,

im Anhang finden Sie den Wochenbericht Ihrer Bestellerfassung für die Kalenderwoche 50 (7. bis 13. Dezember 2026).

Kurz: 8 Bestellungen vorerfasst, 100 % der Positionen ohne Nacharbeit.

Bei Fragen antworten Sie einfach auf diese Mail.

Elias Röhrner, Röhrner Automation
```

Anhang `Wochenbericht_KW50-2026_<Betrieb ohne Sonderzeichen>.pdf`. **Gedruckt wird auf dem eigenen Server** mit
[Gotenberg](https://gotenberg.dev) 9.13.0 (Variante nur mit Chromium) als weiterem Container im Docker-Netz, ohne veröffentlichten
Port; Chromium lädt nur die hochgeladene Seite (Allow-Liste `^file:///tmp/`), JavaScript, Download und Webhook sind aus, `/tmp`
liegt im Speicher, die Schrift Inter (SIL Open Font License) wird nur lesend eingehängt und eingebettet. Der Workflow
„Kennzahlen“ hat dafür 15 Nodes: `PDF möglich?` → `PDF drucken` (HTTP, Never Error) → `PDF prüfen` (PDF mit genau einer Seite) →
`PDF da?` → `Bericht mit PDF senden`. **Rückfall:** Ist kein PDF möglich oder scheitert der Druck, geht die bisherige Textmail
von oben, und der Fehler-Workflow meldet die feste Fehlerart „Wochenbericht-PDF nicht erzeugt“ mit Schritt, Zahl und Grund aus
fester Liste, ohne Betrieb und ohne Zahlen. Kein PDF gibt es, wenn ein Betrieb weder Beginn noch Zählzeile hat (dann ohne Alarm),
wenn der Beginn nach der Berichtswoche liegt oder die Vorlage die Seite verweigert. Läufe des Berichts werden nicht gespeichert,
auch nicht im Fehlerfall; der Alarm sagt das, statt auf einen Lauf in n8n zu verweisen.

**Gemessen:**
- Vorlage Fassung 2: der Drucktest `kern/wochenbericht_pdf_test.js` meldet 27 × PASST und drei Gegenproben; die sechs Fälle der
  Fassung 1 ergeben byte-gleiches HTML. Ein Betrieb mit mehreren Gründen je Position bekommt jetzt ein PDF; jede Zahl darin ist
  gegen SQL geprüft (Glyph-Text des Mail-Anhangs gleich dem Druck aus SQL), kein Kategorie-Schlüssel ist sichtbar.
- Die sechs Testfälle der Vorlage (normal, erste Woche, leere Woche, ohne PRÜFEN, ohne Minuten, langer Name mit großen Zahlen)
  über den Druck des Servers: je eine Seite A4, nur Inter 400/500/600 eingebettet (CIDFontType2, keine Type-3-Schrift, keine
  Ersatzschrift); Text gleich dem lokalen Druck. Verglichen wird der Text über die Glyphen: Die Vorlage nutzt `tnum` und `cv11`,
  Chromium schreibt die ersetzten Glyphen (Ziffern, „a“) mit `/ActualText`, ein einfacher Textauszug verliert sie.
- Jede Zahl gegen SQL: Das HTML, das der Workflow an den Druck schickte (mitgeschnitten im Netz des Containers), ist byte-gleich
  mit der Vorlage, gefüllt aus einer eigenen SQL-Abfrage der Zählzeilen; das PDF der Antwort ist byte-gleich mit dem Mail-Anhang.
  Gegenprobe: eine um 1 verfälschte Zahl schlägt an.
- Kein Paket vom Druck-Container nach außen während des Drucks (Positivkontrolle: ein absichtlicher Verbindungsversuch wird
  gesehen). Chromium versuchte beim ersten Start `update.googleapis.com` zu erreichen; die Allow-Liste hat es im Container
  abgewiesen.


## Konnektoren

Gelesen aus den Exporten unter [`workflows/`](workflows/): Typ und Version je Node, Credential mit Typ und dem Namen in meiner
Instanz (die IDs sind im Export durch `<CREDENTIAL_ID>` ersetzt). „Fehler halten den Lauf nicht an“ heißt `onError`
„continueRegularOutput“, „Fehlerausgang“ heißt „continueErrorOutput“.

**Formular** ([`workflows/bestellerfassung.json`](workflows/bestellerfassung.json), „Demo Bestellerfassung“, 10 Nodes)

| Node | Typ | Wofür | Credential |
|---|---|---|---|
| Bestellung hochladen | Form Trigger 2.3 | Formular: Bestellung, optional Artikelliste und Kundenliste, Textfeld Empfänger | Basic Auth (`httpBasicAuth`), „Demo Bestellerfassung Formular“ |
| Nur PDF? | If 2.2 | beginnt die Bestellung mit `%PDF-` → Kern, sonst feste Meldung | – |
| Abschlussseite nur PDF | Form 2.3, Abschluss | „Datei nicht verarbeitet“, kein Kernlauf | – |
| Kern aufrufen | Execute Workflow 1.3, aus der Datenbank, wartet | Kern mit dem Formular-Item | – |
| Importdatei da? | If 2.2 | Importdatei im Ergebnis → Abschlussseite mit Importdatei | – |
| Abschlussseite, Abschlussseite mit Importdatei | Form 2.3, Abschluss | gibt die Excel-Datei (und die Importdatei) zurück, wartet höchstens 15 Minuten | – |

Dazu 3 Code-Nodes (v2): „Lesefehler melden“, „Aufruf vorbereiten“, „Modell geantwortet?“.

**Kern** ([`workflows/kern.json`](workflows/kern.json), „Bestellerfassung Kern“, 34 Nodes)

| Node | Typ | Wofür | Credential |
|---|---|---|---|
| Bestellung hochladen | Execute Workflow Trigger 1.1, alle Daten annehmen | Einstieg für den Aufruf aus dem Formular | – |
| Zählzeile anlegen, Zählzeile abschließen | Postgres 2.5, Abfrage mit Parametern, Fehler halten den Lauf nicht an | Zeile „läuft“ anlegen, dann mit den Zahlen abschließen | Postgres (`postgres`), „Kennzahlen Bestellerfassung (App)“ |
| PDF-Text lesen | Extract from File 1.1, PDF | Textebene, alle Seiten zusammen | – |
| Ohne Textebene? | If 2.2 | Text leer → Scan-Zweig | – |
| Bilder lesbar? | If 2.2 | nicht lesbares Format → Meldung | – |
| Fax umwandeln? | If 2.2 | ein TIFF oder PNG dabei → alle Bilder durch „Fax-Bild umwandeln“ | – |
| Fax-Bild umwandeln | Edit Image 1 | GraphicsMagick: TIFF (Fax, Flate) oder PNG (Flate) → JPEG, Größe 100 %, Qualität 90 | – |
| IONOS fragen, IONOS erneut fragen, IONOS Kopf fragen | Execute Workflow 1.3, aus der Datenbank, je Item, wartet | IONOS-Aufruf: zwei Lesungen, neuer Versuch je ungültiger Lesung, zwei Kopflesungen | – |
| Modell geantwortet 1?, Modell geantwortet 2?, Modell geantwortet 3? | If 2.2 | ein Item mit `__modellfehler` → „Modellfehler zurückgeben“ | – |
| Neuer Versuch nötig? | If 2.2 | `alle_ok` ist `false` → neuer Versuch | – |
| Zählzeile geschrieben? | If 2.2 | keine `id` aus „Zählzeile abschließen“ → Meldung | – |
| Fehler-Alarm aufrufen | Execute Workflow 1.3, aus der Datenbank, wartet, Fehler halten den Lauf nicht an | Fehler-Alarm mit Lauf-ID, Workflow und Knoten, ohne Meldung der Datenbank | – |

Dazu 17 Code-Nodes (v2): „Formular übernehmen“, „Artikelliste und PDF bereitstellen“, „Bilder aus Scan lösen“, „Meldung bauen“, „Anfrage bauen“, „Antwort prüfen“, „Zweite Antwort prüfen“, „Ergebnis bauen“, „Kopfanfrage bauen“, „Kopf prüfen“, „Excel-Datei bauen“, „Zählzeile bauen“, „Datei übergeben“, „Meldung Zählzeile vorbereiten“, „Lesungen vorbereiten“, „Erneut vorbereiten“, „Modellfehler zurückgeben“.

**IONOS-Aufruf** ([`workflows/ionos-aufruf.json`](workflows/ionos-aufruf.json), „Bestellerfassung IONOS-Aufruf“, 9 Nodes)

| Node | Typ | Wofür | Credential |
|---|---|---|---|
| Aufruf übernehmen | Execute Workflow Trigger 1.1, alle Daten annehmen | Einstieg für den Aufruf aus dem Kern | – |
| IONOS anfragen | HTTP Request 4.2, Never Error, volle Antwort, Zeitgrenze 300 s, Fehler halten den Lauf nicht an | `POST` an den Endpunkt aus „Einstellungen“ (`https://openai.inference.de-txl.ionos.com/v1/chat/completions`) | Header Auth (`httpHeaderAuth`), „IONOS AI Model Hub“ |
| Fertig? | If 2.2 | Antwort 2xx mit JSON → „Antwort ausgeben“ | – |
| Nochmal? | If 2.2 | 429, 5xx oder keine Antwort, höchstens drei Mal → „Warten“, sonst „Modellfehler melden“ | – |
| Warten | Wait 1.1 | 2, 4, 8 Sekunden, dann erneut „IONOS anfragen“ | – |

Dazu 4 Code-Nodes (v2): „Einstellungen“, „Antwort einordnen“, „Antwort ausgeben“, „Modellfehler melden“.

**Fehler-Alarm** ([`workflows/fehler-alarm.json`](workflows/fehler-alarm.json), „Fehler-Alarm Bestellerfassung“, 9 Nodes)

| Node | Typ | Wofür | Credential |
|---|---|---|---|
| Error Trigger | Error Trigger 1 | Einstieg als Error Workflow von Formular und Kennzahlen | – |
| Bestellerfassung? | If 2.2 | Lauf der Bestellerfassung mit Lauf-ID → erst die Zählzeile | – |
| Zählzeile auf Fehler | Postgres 2.5, Abfrage mit Parametern, Fehler halten den Lauf nicht an | Zeile des Laufs oder seines Aufrufers von „läuft“ auf „Fehler“ | Postgres (`postgres`), „Kennzahlen Bestellerfassung (App)“ |
| Aufruf aus Bestellerfassung | Execute Workflow Trigger 1.2, alle Daten annehmen | zweiter Einstieg ohne Fehlerlauf: „Zählzeile nicht geschrieben“ (Kern), „Wochenbericht-PDF nicht erzeugt“ (Kennzahlen) | – |
| Mail an kontakt@, Mail Zählzeile an kontakt@ | Send Email 2.1, Fehlerausgang | Alarm-Mail mit fester Fehlerart | SMTP (`smtp`), „SMTP account“ |
| Alarm-Mail fehlgeschlagen melden | HTTP Request 4.2, Fehler halten den Lauf nicht an | scheitert eine der beiden Mails: Fehlersignal an einen Healthcheck, Adresse im Export `<HC_PING_URL>` | – |

Dazu 2 Code-Nodes (v2): „Meldung bauen“, „Meldung Zählzeile bauen“.

**Kennzahlen** ([`workflows/kennzahlen.json`](workflows/kennzahlen.json), „Kennzahlen Bestellerfassung“, 15 Nodes)

| Node | Typ | Wofür | Credential |
|---|---|---|---|
| Montags 07:00 | Schedule Trigger 1.2 | `0 7 * * 1`: Wochenbericht | – |
| Zählzeilen lesen, Betriebe lesen | Postgres 2.5, Abfrage | Zählzeilen und Betriebe lesen | Postgres (`postgres`), „Kennzahlen Bestellerfassung (App)“ |
| PDF möglich?, PDF da? | If 2.2 | PDF-Weg, sonst Bericht ohne PDF und Meldung | – |
| PDF drucken | HTTP Request 4.2, Fehler halten den Lauf nicht an | Gotenberg im Docker-Netz (`http://gotenberg:3000`): HTML → PDF | – |
| Bericht mit PDF senden | Send Email 2.1, Fehlerausgang | Bericht mit PDF; scheitert er, Bericht ohne PDF und Meldung | SMTP (`smtp`), „SMTP account“ |
| Bericht senden | Send Email 2.1 | Bericht ohne PDF | SMTP (`smtp`), „SMTP account“ |
| Fehler-Alarm aufrufen | Execute Workflow 1.3, aus der Datenbank, wartet, Fehler halten den Lauf nicht an | Meldung „Wochenbericht-PDF nicht erzeugt“ an den Fehler-Alarm | – |
| Täglich 03:30 | Schedule Trigger 1.2 | `30 3 * * *`: Löschlauf | – |
| Alte Zählzeilen löschen | Postgres 2.5, Abfrage | Zählzeilen älter als 12 Monate, Testzeilen älter als 30 Tage | Postgres (`postgres`), „Kennzahlen Bestellerfassung (Löschlauf)“ |

Dazu 4 Code-Nodes (v2): „Zeitraum bestimmen“, „Berichte bauen“, „PDF prüfen“, „Meldung PDF vorbereiten“.

Zusammen 30 Code-Nodes in den fünf Exporten (gezählt nach `type` `n8n-nodes-base.code`). Bestellung, Artikelliste und
Ergebnis leben nur für die Dauer des Laufs; dauerhaft bleibt nur die Zählzeile.

## Einrichtung

1. **n8n 2.34.4.** Gemessen ist nur diese Version. „Edit Image“ braucht GraphicsMagick; im offiziellen Image von n8n 2.34.4
   ist es enthalten (gemessen: `GraphicsMagick 1.3.47`, TIFF mit Group 3/4 und Deflate, PNG mit libpng 1.6.58).
2. **Kennzahlen-Datenbank:** erst die drei Rollen anlegen, dann [`kennzahlen/schema.sql`](kennzahlen/schema.sql) als Superuser
   mit `psql -v ON_ERROR_STOP=1` einspielen; ohne die Rollen bricht die Datei in der ersten Anweisung ab. Danach Betriebe mit
   Minuten und Empfängern in `betriebe` eintragen.

   ```sql
   CREATE ROLE kennzahlen_owner NOLOGIN;
   CREATE ROLE kennzahlen_app LOGIN PASSWORD '<eigenes Passwort>';
   CREATE ROLE kennzahlen_cleanup LOGIN PASSWORD '<eigenes Passwort>';
   ```
3. **Credentials** anlegen:
   - „Basic Auth“ mit eigenem Benutzer und Passwort für das Formular (Node „Bestellung hochladen“ im Formular),
   - „Header Auth“ mit Name `Authorization` und Wert `Bearer <Token>` (Token des IONOS AI Model Hub) für den Node
     „IONOS anfragen“ im IONOS-Aufruf,
   - Postgres zweimal, je Rolle eine: `kennzahlen_app` (lesen, anlegen, ändern) für „Zählzeile anlegen“ und „Zählzeile
     abschließen“ im Kern, „Zählzeile auf Fehler“ im Fehler-Alarm, „Zählzeilen lesen“ und „Betriebe lesen“ in den
     Kennzahlen; `kennzahlen_cleanup` (lesen, löschen) nur für „Alte Zählzeilen löschen“,
   - SMTP für die Mail-Nodes im Fehler-Alarm und in den Kennzahlen.
4. **Importieren**, je Datei ein neuer Workflow mit *⋯ → Import from file…*, in dieser Reihenfolge:
   [`fehler-alarm.json`](workflows/fehler-alarm.json), [`ionos-aufruf.json`](workflows/ionos-aufruf.json),
   [`kern.json`](workflows/kern.json), [`bestellerfassung.json`](workflows/bestellerfassung.json) (Formular),
   [`kennzahlen.json`](workflows/kennzahlen.json). Erst kommt, was aufgerufen wird, dann der Aufrufer. Vor dem Import jeden
   Platzhalter `<WEBHOOK_ID>` durch eine eigene UUID ersetzen (je Vorkommen eine neue, etwa mit `uuidgen`): n8n übernimmt
   ihn sonst wörtlich, nur der Form Trigger „Bestellung hochladen“ bekam beim Import von selbst eine neue ID.
5. **Credentials zuordnen** in den unter 3 genannten Nodes. Die IDs im Export sind durch `<CREDENTIAL_ID>` ersetzt.
6. **„Execute Workflow“-Nodes auf die neuen IDs stellen.** Der Export trägt die IDs meiner Instanz: im Formular „Kern
   aufrufen“ → Kern; im Kern „IONOS fragen“, „IONOS erneut fragen“ und „IONOS Kopf fragen“ → IONOS-Aufruf und „Fehler-Alarm
   aufrufen“ → Fehler-Alarm; in den Kennzahlen „Fehler-Alarm aufrufen“ → Fehler-Alarm.
7. **Healthcheck:** Im Fehler-Alarm steht im Node „Alarm-Mail fehlgeschlagen melden“ `<HC_PING_URL>`. Durch die eigene
   Fehler-Adresse eines Healthchecks ersetzen oder den Node abschalten; dann meldet niemand, dass eine Alarm-Mail gescheitert
   ist. Absender der Mail-Nodes und Empfänger der Alarm-Mails (`kontakt@…`) auf die eigene Adresse stellen.
8. **Fehler-Alarm veröffentlichen.** Als Error Workflow ist er erst danach wählbar.
9. **Einstellungen** unter *⋯ → Settings*, der Import übernimmt sie nicht: in allen fünf „Save successful production
   executions“ auf „Do not save“ — die Laufdaten enthalten die hochgeladene Bestellung —, „Save manual executions“ aus,
   Zeitzone „Europe/Berlin“. **Error Workflow** „Fehler-Alarm Bestellerfassung“ im Formular und in den Kennzahlen (so im
   Export; Kern und IONOS-Aufruf tragen keinen). Fehlerläufe speichert n8n mit der hochgeladenen Datei; ein nicht lesbarer
   Beleg endet absichtlich als Fehlerlauf.
10. **Veröffentlichen:** IONOS-Aufruf und Kern (n8n führt einen Ablauf aus der Datenbank nur aus, wenn er veröffentlicht ist),
    dann Formular und Kennzahlen. Die Formularadresse steht im Node „Bestellung hochladen“ (*Production URL*).
11. **Erreichbarkeit.** Liegt n8n hinter einem Proxy mit eigener Anmeldung, braucht der Formularpfad (`/form/<Pfad>`) und der
    Rückweg der Abschlussseite (`/form-waiting/*`) eine Ausnahme. In meiner Instanz ist das eine Caddy-Regel mit Drossel je IP.
12. **Fehler-Alarm, was er tut:** Endet ein Lauf von Formular oder Kennzahlen mit Fehler, setzt er bei der Bestellerfassung die
    Zählzeile des Laufs (oder seines Aufrufers) von „läuft“ auf „Fehler“ und schickt eine Mail. Über den zweiten Einstieg
    „Aufruf aus Bestellerfassung“ melden Kern („Zählzeile nicht geschrieben“) und Kennzahlen („Wochenbericht-PDF nicht
    erzeugt“), ohne dass ihr Lauf scheitert. Meine Alarm-Mail nennt statt der Fehlermeldung nur eine feste
    Fehlerart (`kern/fehlerart.js`: etwa Zeitüberschreitung, KI-Dienst mit HTTP-Status, Beleg nicht lesbar, Datenbank, Zählzeile
    nicht geschrieben, Mailversand, Modell-Limit, Verarbeitung fehlgeschlagen, unbekannt): in einer Fehlermeldung kann
    Beleginhalt stehen.
13. **Probelauf** mit den Dateien aus [`beispiele/`](beispiele/) und dem Empfänger „Lieferant Beispiel“: Text-PDF drei `OK`, drei
    `PRÜFEN`; Scan fünf `OK`, Kopf „KW 51/2026“; kein Hinweis in Zeile 4.

Gemessen auf einer leeren n8n 2.34.4 mit leerem Postgres 16: alle fünf nach diesen Schritten importiert, eingerichtet und
veröffentlicht, ohne Fehlermeldung; jeder Code-Node nach dem Import gleich der Datei. Der Probelauf über das Formular ergab die
Werte aus Schritt 13 und je Lauf eine Zählzeile; eine HTTP-400-Antwort des Modell-Endpunkts endete als Fehlerlauf mit Alarm-Mail und
Zählzeile „Fehler“. An die Stelle von IONOS und Mailserver traten dabei Nachbauten mit festen Antworten; gemessen ist damit die
Einrichtung, nicht das Lesen. Den Wochenbericht und den Druck mit Gotenberg umfasste der Durchgang nicht.

## Gemessen, nicht angenommen

Alle Zahlen in diesem Abschnitt stammen aus selbst erstellten, erfundenen Belegen und gelten für das genannte Datum; sie sind
Messwerte, keine Zusage.

**Prüfstand mit 55 erfundenen Belegen**: 40 Eingaben aus 38 Fällen eines eigenen Lesetests (Text-PDF, Scan, Fax;
Excel, CSV, Mailtext und HTML-Mail als gedrucktes PDF) und 15 künstlich verschlechterte Scans (schief, gedreht, 100 dpi,
Fax-Optik, Handyfoto, blass, Stempel, handschriftliche Menge, Kaffeefleck, zwei Seiten, zwei Bestellungen in einer Datei,
abgeschnittener Rand, ohne Tabellenlinien). Die Belege sind nicht veröffentlicht. Jeder Beleg ging durch denselben Kern und
dasselbe Modell wie das Formular, direkt gegen die API; dieselben Eingaben und Sollwerte vor und nach dem Umbau:

| | vor dem Umbau | nach dem Umbau |
|---|---|---|
| **falsch `OK`** (Status `OK`, aber Artikel, Menge, Einheit oder Preis falsch), mit / ohne Artikelliste | 6 / 8 | **0 / 0** |
| Positionen übersehen | 11 | 0 |
| Beleg mit fehlenden Positionen ohne sichtbaren Hinweis | 4 | 0 |
| Abbruch ohne verständliche Meldung | 1 | 0 |
| Empfänger als Kunde, ohne `PRÜFEN` | 16 von 54 Köpfen | 0 |
| unnötig `PRÜFEN` (Werte richtig, kein Mangel im Beleg) | 5 | 0 |
| kritische Felder richtig (Artikel, Menge, Einheit, Preis, Kunde, Termin) | 1217 / 1296 (93,9 %) | 1289 / 1296 (99,5 %) |
| davon Scans | 86,7 % | 98,2 % |
| ungültige erste Antwort (neuer Versuch nötig) | 6 von 55 | 1 von 56 |
| größte Antwort | 5 801 von 8 000 Token | 7 283 von 16 000 Token |
| Kosten je Beleg (0,40 € / 2,70 € je Million Token Ein-/Ausgabe) | Ø 0,46 Cent | Ø 0,60 Cent |

Die falschen `OK` vor dem Umbau: „Preis je 100“ als Stückpreis (92 € statt 0,92 €) und „5,000“ in einem englischen Fax als 5.
Nach dem Umbau rechnet der Code „je 100“ um und bestimmt das Zahlenformat aus den Beträgen. Zwei Sollwerte sind nach Prüfung
geändert und in beiden Spalten gleich angewendet: ein Preis unter einem Kaffeefleck, den Menge × Preis = Positionsbetrag
belegt, gilt als `OK`; eine im Beleg fehlende Einheit bleibt leer und `PRÜFEN`.

- **Kaffeefleck über Preis und Positionsbetrag** derselben Zeile: Das Modell lässt beide leer und nennt die
  Position trotzdem sicher. Mit gedruckter Belegsumme setzt die Summenprobe den ganzen Beleg auf `PRÜFEN`. Ohne Belegsumme
  stand die Zeile vorher auf `OK` mit leerem Preis (gemessen); jetzt `PRÜFEN` über die Regel „Preis fehlt, andere Positionen
  haben einen“, mit und ohne Artikelliste, im Prüfstand und über das Formular. Alle 57 Eingaben erneut: 0 falsch `OK`,
  0 unnötig `PRÜFEN`, die Beispielbelege siebenmal wie erwartet; schlechter wurde nur ein Wunschtermin in einem Beleg, der
  ohnehin auf `PRÜFEN` steht (zwei Bestellungen in einer Datei).
- **Verdeckte Felder vom Modell melden lassen** (gemessen und nicht übernommen): Mit einer Zeile mehr im Systemtext
  („nenne je Position die verdeckten Felder“) erfand das Modell bei einem Beispielbeleg eine fehlende Menge und nannte die
  Position sicher (4 von 6 bzw. 2 von 6 Läufen in zwei Formulierungen, ohne die Zeile 0 von 9), und lesbare Werte unter einem
  Stempel oder Fleck kippten auf `PRÜFEN`. Die Regel steht deshalb nur im Code.
- **Artikelliste und Flate-Scans** (Fassung des Exports). 17 erzeugte Testlisten mit derselben Modellantwort zum
  Beispielbeleg, vorher (Weg der Fassung davor: XLSX nur erstes Blatt mit Kopf in Zeile 1, CSV nur UTF-8) gegen nachher:

  | Testliste | vorher | nachher |
  |---|---|---|
  | Spalten SKU, Beschreibung, Mengeneinheit, VK (Komma als Trenner) | Abbruch | erkannt, 3 `OK`, 3 `PRÜFEN` wie mit der Standardliste |
  | Kopf in Zeile 4 unter Titelzeilen (XLSX) | Abbruch | erkannt, Kopfzeile 4 |
  | Windows-1252, Semikolon, Dezimalkomma | lief, Umlaute verstümmelt | erkannt, Umlaute richtig |
  | führende Nullen (Text und Zahlenformat 000000), „4713.0“ | 2 von 4 Nummern „nicht in der Artikelliste“ | 4 von 4 gefunden |
  | ohne Preisspalte | lief | lief, Zeile 5 „Preis nicht geprüft“ |
  | zwei Blätter, das erste ohne Tabelle | Abbruch | zweites Blatt, in Zeile 5 genannt |
  | doppelte Nummer mit zwei Preisen | lief, nicht bemerkt | Position `PRÜFEN`, Zeile 5 nennt die Zeilen |
  | ohne Spalte Artikelnummer (Code, Text, ME, VK) | Abbruch | kein Abbruch: Meldung mit den gefundenen Spalten, alle `PRÜFEN` |
  | XLS, zwei Schreiber (xlwt, SheetJS), mit Preiseinheit 100 | nicht annehmbar | erkannt, Preis je Stück 0,48 |
  | ohne Spalte Einheit | alle `PRÜFEN` („Einheit passt nicht“) | Einheit nicht geprüft, Preis schon |
  | Listenpreis 0,45 gegen Belegpreis 0,48 | lief, nicht bemerkt | `PRÜFEN` „Preis 0,48 weicht von der Artikelliste ab (0,45)“ |
  | zwei Spalten für die Artikelnummer | lief (erste genommen) | Meldung „nicht eindeutig“, alle `PRÜFEN` |
  | Tabulator, BOM, Titelzeile, „Preis netto“ | Abbruch | erkannt, Kopfzeile 2 |
  | 10.000 Zeilen (XLSX), 3.000 und 3.007 Zeilen (XLS) | XLSX lief, XLS nicht annehmbar | gelesen in 89, 23 und 15 ms |

  Der eigene XLSX- und XLS-Leser liefert auf allen zehn Excel-Testdateien Zelle für Zelle dasselbe wie SheetJS 0.20.3 (66.257
  Zellen, 0 abweichend, roh oder mit Zahlenformat verglichen), auch bei Texten über mehrere CONTINUE-Sätze. **Gegenprobe:** Die 57 Belege und 7 Beispielläufe des Prüfstands
  schicken Byte für Byte dieselbe Anfrage an das Modell wie vorher; mit den Standardlisten sind alle Positionszeilen gleich
  (128 von 128 Ergebnissen, mit und ohne Liste), neu ist nur Zeile 5; 0 falsch `OK`, 0 unnötig `PRÜFEN`.
  **Flate:** zehn Varianten (Grau, RGB, Farbtabelle als Text und als Flate-Strom, 1 bis 8 Bit, Predictor 1, 2 und 15,
  `/Decode [1 0]`, Bildmaske) ergeben durch GraphicsMagick im Container Pixel für Pixel das erwartete Bild (10 von 10, vorher
  10-mal „nicht lesbar“); der zweiseitige Scan mit Flate-Bildern liest dieselben 30 Positionen wie die JPEG-Fassung.
  **Von außen über das Formular:** Liste mit fremden Spaltennamen wie erwartet, die Anfrage an das Modell enthält keinen Text
  der Liste (Laufdaten); Flate-Scan über „Fax-Bild umwandeln“, 30 von 30 Positionen; Liste mit 10.000 Zeilen in 0,6 s gelesen,
  Datei nach 22 s.
- **Läufe von außen über das Formular** (frühere Fassung): Fax mit CCITT Group 4 über „Fax-Bild umwandeln“
  gelesen, die handschriftlich geänderte Menge auf `PRÜFEN`; Scan mit zwei Seiten: beide Bilder an das Modell, 30 von 30
  Positionen; Text-PDF mit 33 Positionen: 6 975 von 16 000 Token, Datei nach 31 s; Bildformat JBIG2: Datei mit der Meldung in
  Zeile 4, danach Fehlerlauf und die Mail des Fehler-Workflows. Alle Ergebnisse Zeile für Zeile gleich dem Prüfstand.
- **Die beiden Beispielbelege**, sechsmal Text und einmal Scan: alle sieben Läufe mit den erwarteten Status, kein Hinweis.
- **Ungültige erste Antworten:** In zwei Mustern — die Antwort endet mitten im Denken ohne Inhalt, oder der Inhalt ist `{}`.
  Die Ursache ließ sich nicht klären; der neue Versuch war in allen gemessenen Fällen gültig.
- **Erfolgreiche Läufe:** Solange die Abschlussseite wartet, steht der Lauf mit allen Daten in n8n; danach markiert n8n ihn als
  gelöscht und entfernt ihn rund eine Stunde später endgültig (gemessen in 4-Minuten-Abständen).
- **Fehlertexte** der Code-Nodes enthalten kein „: “ vor dem Kern: Der Code-Node v2 in n8n 2.34.4 schneidet eine Meldung bis
  zum ersten „: “ ab.

## Testabdeckung

- **Kernlogik:** 280 Tests, ohne Abhängigkeiten, ohne npm:

  ```bash
  cd workflows/bestellerfassung && node --test "tests/**/*.test.js"   # Node 22 oder neuer
  ```

  Je Modul die Regeln und Fehlerfälle: Deflate gegen Node-zlib in allen Stufen und Strategien (`inflate`); XLSX, XLS (zwei
  Schreiber, CONTINUE-Sätze, Zahlenformat), CSV in drei Kodierungen, Kopfzeile, Synonyme, nicht eindeutige Spalten, Duplikate,
  beschädigte Dateien (`liste`, 15 Testlisten unter `tests/testdaten/listen/`); Bilder in Seitenfolge, Masken, CCITT als TIFF
  mit Photometrie nach `BlackIs1` und `Decode`, Flate als PNG oder TIFF mit nachgerechneten Pixeln, nicht lesbare Formate mit
  Meldung (`bilder`); Listenprüfung mit Preis, Einheit, Duplikaten und unbrauchbarer Liste, Zahlenformat, Preiseinheit, Rechenprobe,
  Vollständigkeit, zwei Bestellungen, Kunde gegen Empfänger, Stück-Einheiten, fehlende Preise, Mengen und Beträge neben
  vorhandenen, „nie `OK` mit Hinweis“ (`pruefung`); Schema,
  Seitenmarken, mehrere Bilder, Empfänger (`anfrage`); `finish_reason`, Schemafehler, neuer Versuch (`antwort`); jeder Grund
  der Spalte „Grund“ (`ergebnis`); Hinweis in Zeile 4, Kopf, Farben, Druck, ZIP (`excel`); Zählzeile je Ergebnisart, Kategorie
je Grund, kein Text aus dem Beleg, Schema-Sperre (`zaehlung`); Woche in Europe/Berlin über die Zeitumstellung, Zahlen,
Vorwoche, Nullbericht, Zeitersparnis nur mit Angabe, Ton (`bericht`); feste Fehlerart ohne Text aus dem Lauf (`fehlerart`). Dazu
Tests, die aus der
  aufgezeichneten Antwort der früheren Fassung Byte für Byte die damals heruntergeladene Excel-Datei bauen.
- **Mutation:** mit der früheren Fassung für die damaligen Module (jede von 68 ausgebauten Regeln machte einen Test rot). `bilder.js`,
  `pruefung.js`, `liste.js`, `inflate.js` und die neuen Teile von `anfrage.js` und `excel.js` sind nicht mutationsgeprüft.
- **In n8n:** die Läufe oben, von außen über das Formular. Dazu ein Prüfrahmen, der eine der
  zwei Lesungen absichtlich abschneidet (`finish_reason` `length`): neuer Versuch nur für diese Lesung, wieder ungültig, Fehlerlauf
  ohne Datei wie unter [Ablauf](#ablauf), Punkt 5. Nicht in n8n gemessen: Fax mit Group 3 (nur im Unit-Test).

## Grenzen

- **Nur erfundene Belege.** 57 Eingaben, sauber erzeugt bzw. künstlich verschlechtert; kein echter Scanner, kein echtes Fax,
  kein echtes Handyfoto. Wie gut echte Bestellungen gelesen werden, ist nicht gemessen.
- **JBIG2 und JPEG 2000 werden nicht gelesen**, bei Flate nicht CMYK, Lab, Sonderfarben, 16 Bit ohne PNG-Predictor und
  Predictor 2 unter 8 Bit. Der Beleg bekommt eine Meldung mit dem Grund statt eines Ergebnisses. Im Container gibt es dafür
  keinen Dekoder, der Code-Node darf keine Bibliothek laden.
- **Kein seitenweises Lesen.** Sehr lange Belege gehen in einer Anfrage an das Modell; reicht `max_tokens` nicht, wird die
  Antwort ungültig, und der Lauf endet nach dem neuen Versuch als Fehlerlauf ohne Datei. Ab wie vielen Positionen das passiert, ist nicht
  ausgemessen (33 Positionen brauchten 6 975 Token).
- **Ein verdeckter Wert, den das Modell trotzdem einträgt,** fällt nur auf, wenn die Rechenprobe (Menge × Preis =
  Positionsbetrag) oder die Belegsumme nicht passt. Das Modell meldet verdeckte Felder nicht einzeln (siehe oben, gemessen).
- **Kunde:** Eine Verstümmelung des Empfängernamens, die weder enthalten noch zu 80 % ähnlich ist, fällt nicht auf.
- **Ein PDF mit Textebene und zusätzlich gescannten Seiten** wird nur über den Text gelesen.
- **Artikelliste:** XLS nur ab Excel 97 (kein Excel 5/95), XLSX nicht verschlüsselt und ohne ZIP64, kein ODS; XLS mit Formeln
  ist nicht getestet. Die Kopfzeile muss in den ersten 50 Zeilen stehen, die Spalten müssen einen der genannten Namen tragen.
  Alle Testlisten sind erzeugt; wie echte Listen von Betrieben aussehen, ist nicht gemessen.
- **Abgleich über Artikelnummer, Einheit und Listenpreis.** Staffel-, Kunden- und Vertragspreise und Rabatte kennt der Code
  nicht: ein Vertragspreis unter dem Listenpreis ergibt `PRÜFEN`. Varianten, Änderungen bestehender Bestellungen, abweichende
  Lieferadressen und fremde Absender prüft der Code nicht.
- **Kein Ziel außer der Datei.** Siehe nächster Abschnitt.

## Kopffelder und Kundenliste

**Kopffelder** liest ein **zweiter, eigener Modellaufruf** (`kern/kopf.js`) mit eigenem Systemtext und derselben Nachricht wie
der erste; der erste Aufruf (Positionen) bleibt Byte für Byte gleich. Drei Zusätze im ersten Aufruf hatten das Modell eine
fehlende Menge erfinden lassen, deshalb ein getrennter Aufruf. Gelesen werden Bestellnummer, Kundennummer, abweichende
Lieferadresse, dazu als Zuordnungshilfe Anschrift, USt-IdNr. und E-Mail des Bestellers. Jedes Feld darf „steht nicht im Beleg“
sein; ein leeres Feld ist ein sichtbarer Hinweis in Excel-Liste und Importdatei, kein `PRÜFEN`.

Sicherungen, gemessen an 58 Lesetest-Eingaben und 7 Demo-Belegen (zwei Lesungen je Beleg):
- **zwei Lesungen müssen gleich sein**, sonst bleibt das Feld leer mit Hinweis — das fing 5 von 6 falschen Kundennummern (meist
  die Lieferantennummer des Empfängers);
- **Anschrift und Lieferadresse nur mit Postleitzahl** (die Anschrift dazu mit Straße und Hausnummer), sonst leer mit dem
  gelesenen Text im Hinweis;
- **die Kundennummer aus dem Beleg trägt immer den Hinweis „laut Beleg, nicht bestätigt“** — bestätigt wird sie nur durch die
  Kundenliste;
- „wörtlich im PDF-Text“ ist gemessen und **nicht** eingeschaltet: jeder falsche Wert stand wörtlich im Text.

| Feld | richtig | leer | falsch ohne Hinweis |
|---|---|---|---|
| Bestellnummer | 53 | 11 | 0 |
| Kundennummer | 7 | 56 | 0 (1 falscher Wert mit Hinweis) |
| Lieferadresse | 4 | 60 | 0 |
| Anschrift Besteller | 38 | 11 | 0 |
| USt-IdNr. Besteller | 13 | 36 | 0 |
| E-Mail Besteller | 12 | 37 | 0 |

(Anschrift, USt-IdNr., E-Mail: 15 Eingaben ohne Stammdaten des Bestellers nicht prüfbar, nicht mitgezählt.) Kosten des
zweiten Aufrufs je Beleg rund 0,5 Cent, Laufzeit rund 7 Sekunden mehr.

**Kundenliste** (`kern/kunden.js`), freiwilliges Formularfeld, gelesen wie die Artikelliste (Excel oder CSV, Kopfzeile gesucht,
Synonyme wie Kd.-Nr., Debitor, Firma, PLZ Ort, USt-ID; Pflicht nur Kundennummer und Name). Die Liste bleibt im Workflow und
steht in keiner Anfrage an das Modell (gemessen in den Laufdaten). Zuordnung, jeweils nur bei **genau einem** Treffer:
1. Kundennummer laut Beleg steht in der Liste und der Name passt (Rechtsform darf abweichen),
2. USt-IdNr.,
3. Name und Postleitzahl.

Keine Ähnlichkeit als Treffer; ein ähnlicher Eintrag steht höchstens als Vorschlag im Hinweis. Kein eindeutiger Treffer:
Hinweis „Kunde nicht eindeutig“, der Beleg steht auf `PRÜFEN`, keine Importdatei. Ohne Kundenliste verhält sich alles wie
vorher. Gemessen an einer erfundenen Liste mit Fallen (fast gleicher Name, Kunde mit zwei Standorten, geänderte Rechtsform,
Empfänger nicht in der Liste): 53 Belege richtig zugeordnet, **0 falsch**, 11 „nicht eindeutig“. Ein im Formular falsch
eingetragener Empfänger, den die Prüfung vorher nicht bemerkte, endet mit Kundenliste auf `PRÜFEN`.

## Übergabe ins ERP

**Gebaut und getestet: Auftragsdatensatz, Importdatei und ein Adapter, der Angebotsentwürfe anlegt. Ein Zielsystem lokal
getestet: Odoo Community 20.0 (Abbild `odoo:20.0-20261203`, Postgres 16), nur mit erfundenen Daten.** Die Live-Fassung der
Bestellerfassung ruft den Adapter nicht auf; sie bietet die Importdatei an.

```mermaid
flowchart LR
    P["Prüfung<br/>kern/pruefung.js, kern/ergebnis.js"] --> D["Auftragsdatensatz, Version 2<br/>kern/auftrag.js"]
    D --> X["Excel-Liste<br/>kern/excel.js, inhaltlich unverändert"]
    D --> K{"Kopf OK?"}
    K -- "nein, Hinweis oben" --> N["keine Importdatei, kein Entwurf<br/>Begründung steht in der Excel-Liste"]
    K -- "ja" --> C["Importdatei CSV, Profil „generisch“<br/>kern/import.js, jede Zeile „Entwurf“"]
    K -- "ja" --> A["Adapter Odoo<br/>adapter/odoo.js, JSON-2-API, nur anlegen"]
    A --> E["Odoo: Angebot im Zustand Entwurf<br/>Bestätigen bleibt beim Menschen"]
```

![Angebots-PDF eines Entwurfs, den der Adapter in Odoo angelegt hat](bild/entwurf-odoo.png)

*Angebots-PDF des Entwurfs S00003 aus dem lokalen Odoo (Demo-Beleg, erfundene Daten; Währung = Vorgabe der Testfirma):
drei Artikelzeilen, darunter drei Positionen als Textzeile mit `PRÜFEN` und Grund — abweichende Einheit, unbekannter Artikel,
fehlende Menge.*

- **Auftragsdatensatz** (`kern/auftrag.js`, Version 2), einzige Quelle aller Ausgaben: Kopf (Besteller, Kundennummer,
  Bestellnummer, Bestelldatum, Wunschtermin, Lieferadresse, Anschrift, USt-IdNr., E-Mail, Status, je Feld mit Herkunft
  gelesen / aus Stammdaten / leer und Hinweis, Kunde laut Kundenliste), Positionen (Nummer, Artikelnummer, Bezeichnung, Menge,
  Einheit, Preis je Einheit, Preiseinheit, Status, Prüfgründe), Hinweise (möglicherweise unvollständig, mehrere Bestellungen,
  Besteller unklar, nicht lesbar). Die Excel-Liste entsteht aus ihm und ist byte-gleich mit der Ausgabe davor.
- **Übergaberegel:** übergeben wird nur als Entwurf. Positionen mit `PRÜFEN` gehen mit und sind markiert. Steht der Kopf auf
  `PRÜFEN` (Hinweis in Zeile 4), gibt es keine Importdatei und keinen Entwurf, nur die Excel-Liste mit Begründung.
- **Importdatei** (`kern/import.js`) über ein Profil: Spalten und Reihenfolge, Trennzeichen, Dezimalzeichen, Datumsformat,
  Zeichensatz. **generisch:** Semikolon, Dezimalkomma, TT.MM.JJJJ, UTF-8 mit BOM, Kopf in jeder Zeile; live auf der
  Abschlussseite; dazu die Kopffelder mit Herkunft und Hinweisen. **odoo:** Komma, Dezimalpunkt, JJJJ-MM-TT, Kopf nur in der
  ersten Zeile, ohne Einheit und Wunschtermin — gegen die Importfunktion von Odoo 20 geprüft (58 Dateien: 40 übernommen und Feld
  für Feld gleich, 18 mit Meldung abgewiesen; die ältere Fassung mit `Delivery Date` und `Order Lines/Unit of Measure` ließ Odoo
  diese zwei Spalten ohne Meldung weg).
- **Belege sind fremde Eingaben:** ein Textfeld, das mit `=`, `+`, `-`, `@`, Tabulator oder Wagenrücklauf beginnt, bekommt in
  der CSV ein führendes Apostroph; in der Excel-Liste landen solche Werte als Text, nie als Formel (gemessen).
- **Adapter Odoo** (`adapter/odoo.js`, eigenes Modul neben dem Kern; je Zielsystem ein Adapter):
  - **Kunde** zuerst über die Kundennummer (Feld „Referenz“ der Kontakte), wenn sie aus der Kundenliste stammt oder der Name
    passt; sonst über den gelesenen Bestellernamen, normalisiert. Genau ein Treffer: schreiben. Kein oder mehrere: nichts
    schreiben, „Kunde nicht eindeutig“. Die eigene Firma zählt nie.
  - **Bestellnummer** in die Kundenreferenz. **Lieferadresse** nur, wenn sie beim Kunden genau so als Lieferanschrift
    hinterlegt ist; sonst eine Textzeile `PRÜFEN: Lieferadresse laut Beleg …`. Nie eine Adresse anlegen.
  - **Artikel** über die Artikelnummer. Unbekannter Artikel, mehrdeutige Nummer, unbekannte oder abweichende Einheit, fehlende
    Menge: Textzeile `PRÜFEN: <Grund> | Pos. … | Artikelnummer | Bezeichnung | Menge | Preis` — nichts geraten.
    `PRÜFEN`-Positionen mit bekanntem Artikel: Beschreibung beginnt mit `PRÜFEN: <Gründe> |`. Ohne Preis im Beleg: 0, nie der
    Listenpreis.
  - **Doppelt:** zwei Schlüssel. Der SHA-256 der Belegdatei im Feld „Herkunft“ (derselbe Beleg, auch wenn das Modell ihn beim
    zweiten Mal anders liest) und Kunde plus Bestellnummer (ein neu gescannter Beleg derselben Bestellung). Beides ergibt
    „bereits vorhanden“ statt eines zweiten Entwurfs.
  - **Nie:** bestätigen, ändern, löschen, Kunden oder Artikel anlegen. Der Adapter ruft nur `search_read`, `read`, `fields_get`
    und `create` auf `sale.order` auf und lehnt alles andere ab, bevor er sendet.
  - **Technischer Benutzer** ohne Passwort, API-Schlüssel (in Odoo 20 höchstens drei Monate gültig), eine eigene Gruppe:
    Verkaufsaufträge und -zeilen nur anlegen und lesen, nur eigene. Kontakte, Artikel, Einheiten nur lesen (Odoo-Standard für
    interne Benutzer).

Gemessen gegen das lokale Odoo: **49 Entwürfe** (47 Lesetest-Eingaben, 2 Demo-Belege) Feld für Feld gegen den
Datensatz — Kunde, Artikel, Menge, Einheit, Preis, Vermerk `PRÜFEN` —, **0 Abweichungen in 1 985 Feldern**; Kontrolle mit
zwei eingebauten Fehlern schlägt an. Die 7 Demo-Tests sind zwei Belege (sechs Läufe derselben Datei): ein Entwurf je Beleg, die
fünf Wiederholungen „bereits vorhanden“, gegen den Entwurf ebenfalls 0 Abweichungen. Alle Aufträge danach im Zustand Entwurf
(`{'draft': 49}`), keiner bestätigt; zweiter Durchlauf: 0 neue. Kopf `PRÜFEN` (6 Eingaben): 0 neue Datensätze. Kunde
unbekannt oder doppelt (2 Gegenproben, 3 Lesetest-Eingaben, deren gelesener Name keinem Kontakt entspricht): 0 neue, Meldung.
Der technische Benutzer scheitert mit `AccessError` an Bestätigen, Ändern und Löschen von Aufträgen und Zeilen und an jeder
Änderung von Kontakten, Artikeln und Einheiten (12 Versuche). Odoo ausgeschaltet: Excel-Liste und Importdatei entstehen, der
Adapter meldet „Odoo nicht erreichbar“. Stammdaten unverändert. Importprofil Odoo: 58 Dateien über die Importfunktion, 40
übernommen und Feld für Feld gleich (0 Abweichungen in 1 178 Feldern; leere Menge und leerer Preis werden 0), 18 von Odoo
abgewiesen, je ganz und mit Meldung: unbekannter Artikel (8), Kundenname nicht genau so in den Kontakten (9), Datum mit
zweistelliger Jahreszahl (1).
Nachmittags mit Kopffeldern und Kundenliste (Datensatz Version 2): 31 neue Entwürfe Feld für Feld einschließlich
Kundenreferenz und Kundennummer, **0 Abweichungen in 1 482 Feldern**; eine Lieferanschrift aus dem Beleg als hinterlegte
Lieferadresse gesetzt; zweiter Durchlauf 0 neue; ein neu gescannter Beleg mit gleicher Bestellnummer ergab keinen zweiten
Entwurf, die Gegenprobe ohne den zweiten Schlüssel einen. Lesetest-Eingaben mit Entwurf: vorher 48 von 51, mit Kundenliste 43
von 43 (8 stehen jetzt auf „Kunde nicht eindeutig“).

**Grenzen:**

- **Ein Zielsystem, lokal getestet:** Odoo Community 20.0 in einem Container auf dem Mac, mit erfundenen Stammdaten. Jedes
  weitere Zielsystem braucht einen eigenen Adapter und einen eigenen Zugang; ein echtes Odoo eines Kunden ist nicht angebunden.
- **Geschrieben wird nur als Entwurf.** Bestätigen, ändern und löschen bleibt beim Menschen im ERP.
- **PDF-Angebotsbaukasten** (`sale_pdf_quote_builder`, kommt mit der Verkaufs-App): sein Vorgabewert für Kopf- und Fußblätter
  liest ein Feld, das nur „Verkauf: Benutzer“ sehen darf — und diese Gruppe darf bestätigen. Der Adapter setzt das Feld beim
  Anlegen leer; mit installiertem Modul besteht der Rechtetest. Kopf- und Fußblätter hängt der Mensch bei Bedarf selbst an.
- **Doppelt** sucht nur in den Aufträgen, die der Adapter selbst angelegt hat (er darf nur eigene lesen). Eine von Hand
  erfasste Bestellung mit derselben Nummer erkennt er nicht.
- **Kopffelder:** nur was zwei Lesungen gleich ergeben; die Kundennummer aus dem Beleg allein ist nie bestätigt. Ohne
  Kundenliste wird der Kunde im ERP über Kundennummer oder Namen gesucht, die Prüfung „falscher Empfänger“ greift nur mit Liste.
- **Importdatei:** kennt das ERP nicht; einen unbekannten Artikel oder einen anders geschriebenen Kundennamen weist der Import
  von Odoo ab, die Datei muss dann von Hand berichtigt werden.

## Dateien

```
workflows/   bestellerfassung.json (Formular), kern.json, ionos-aufruf.json, fehler-alarm.json, kennzahlen.json; bereinigt
             (Platzhalter siehe unten)
postfach/    dienst.py und Dockerfile des Postfach-Dienstes, postfach-freigeben (Pause nach Fehlanmeldungen aufheben)
kennzahlen/  schema.sql: Datenbank, Rollen und Tabellen der Zählzeile
adapter/     odoo.js: Adapter für Odoo 20 (JSON-2-API, nur Entwürfe), nicht in der Live-Fassung
kern/        zwanzig Module (seit dem Umbau auf zwei Lesungen auch lesungen.js und fehlerart.js), byte-gleich mit den Code-Nodes (scan.js und ergebnis.js trägt auch der Belegabgleich;
             artikelliste.js steht seit liste.js nur noch dort); dazu wochenbericht_pdf_test.js, der Drucktest der Vorlage
             (Playwright und Inter nötig, nicht in CI; legt seine HTML- und PDF-Dateien neben sich ab)
tests/       280 Tests (node --test "tests/**/*.test.js"), alle Werte erfunden; testdaten/ mit der aufgezeichneten Antwort und den Zeilen
             der früheren Fassung, testdaten/listen/ mit 15 erzeugten Artikellisten
beispiele/   erfundene Bestellung als Text-PDF und als Scan, Artikelliste als CSV, Excel-Ausgabe der früheren Fassung
bild/        Ergebnisbild aus einem Lauf vor dem Umbau; wochenbericht-muster.png: PDF-Wochenbericht, Muster mit
             erfundenen Zahlen; entwurf-odoo.png: Angebots-PDF eines Entwurfs aus dem lokalen Odoo
             (erfundene Daten)
```

Adressen, IDs und Prüfsummen sind in den Exporten und Dateien durch Platzhalter ersetzt (`<HC_PING_URL>`, `<FORMULAR_PFAD>`,
`<WEBHOOK_ID>`, `<CREDENTIAL_ID>`, `<HEX_WERT>`, in `postfach/dienst.py` auch `<EMAIL>`); `postfach/Dockerfile` und der Dienst
`testpost` in [`../../betrieb/infra/docker-compose.yml`](../../betrieb/infra/docker-compose.yml) sind deshalb nicht direkt
baufähig, ebenso dort `gotenberg`: es fehlen die Prüfsummen der Images und Pakete.
