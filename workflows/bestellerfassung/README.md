# Bestellerfassung

[![Bestellerfassung in drei Schritten: Bestellung als PDF, Ergebnis als Excel-Datei, Gründe für PRÜFEN. Erfundene Beispieldaten.](bild/ergebnis.png)](bild/ergebnis.png)

**Status:** aktiv als Demo · ein Workflow, 21 Nodes · **getestet mit n8n 2.34.4** am 08.12.2026 auf der Fassung, deren Export
hier liegt: 57 erfundene Belege im Prüfstand und ein Lauf von außen über das Formular (Scan mit verdecktem Preis ohne
Belegsumme); die vier Läufe von außen vom 07.12.2026 (Fax, Scan mit zwei Seiten, Text-PDF mit 33 Positionen, Scan in einem
nicht lesbaren Bildformat) liefen auf der Fassung davor, die sich nur in der Regel für fehlende Preise, Mengen und
Positionsbeträge unterscheidet · **das Formular liegt hinter Basic Auth** mit eigenen Zugangsdaten nur
für die Demo · erfolgreiche Läufe werden nicht gespeichert. Alle Daten in diesem Ordner sind erfunden: Lieferant „Lieferant
Beispiel“, Kunden „Kunde Beispiel 01“ und „Kunde Beispiel 02“, Artikel `VP-NNNN`.

**Modell:** `Qwen/Qwen3.8-27B` über den IONOS AI Model Hub. Die Excel-Dateien unter [`beispiele/`](beispiele/) und die
aufgezeichneten Antworten unter `tests/testdaten/` stammen aus einer früheren Fassung vom 01.12.2026 mit einem anderen Modell;
das Bild oben aus einem Lauf vom 07.12.2026 vor dem Umbau. Die beiden Beispielbelege ergeben in der heutigen Fassung dieselben
Status (siehe [Gemessen, nicht angenommen](#gemessen-nicht-angenommen)).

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
sonst als Importdatei (siehe [Nächster Schritt](#nächster-schritt-übergabe-ins-erp-geplant)).

**Für wen sie sich lohnt:** Betriebe mit vielen wiederkehrenden B2B-Bestellungen per Mail oder PDF, etwa Verbrauchsmaterial,
Verpackung oder Komponenten, deren Artikelstamm als Liste vorliegt.

**Für wen nicht:** Bestellungen, die schon strukturiert ankommen (EDI, Shop, Schnittstelle), und Einzelanfertigungen ohne
Artikelnummern.

## Ablauf

```mermaid
flowchart TB
    F["Formular „Bestellung hochladen“<br/>Basic Auth · PDF, optional Artikelliste, Pflichtfeld Empfänger"] --> S{"Artikelliste?"}
    S -- "XLSX" --> X["Artikelliste lesen<br/>Extract from File"]
    S -- "CSV oder keine" --> B
    X --> B["Artikelliste und PDF bereitstellen<br/>kern/artikelliste.js"]
    B --> T["PDF-Text lesen<br/>Extract from File, alle Seiten"]
    T --> O{"Ohne Textebene?"}
    O -- "ja, Scan" --> J["Bilder aus Scan lösen<br/>kern/scan.js, kern/bilder.js: alle Bilder in Seitenfolge"]
    J --> L{"Bilder lesbar?"}
    L -- "nein: JBIG2, JPEG 2000, Flate …" --> M["Meldung bauen<br/>kern/pruefung.js"]
    L -- "ja" --> FX{"Fax umwandeln?"}
    FX -- "ja, CCITT" --> G["Fax-Bild umwandeln<br/>Edit Image: TIFF → JPEG"]
    FX -- "nein" --> A
    G --> A
    O -- "nein" --> A["Anfrage bauen<br/>kern/anfrage.js: Text oder alle Bilder, Empfänger"]
    A --> I["IONOS fragen<br/>Chat Completions, json_object"]
    I --> P["Antwort prüfen<br/>kern/antwort.js: finish_reason, JSON, Schema"]
    P --> N{"Neuer Versuch nötig?"}
    N -- "ja, genau einmal" --> I2["IONOS erneut fragen<br/>dieselbe Anfrage und der Fehler"]
    I2 --> P2["Zweite Antwort prüfen<br/>kern/antwort.js"]
    N -- "nein" --> E
    P2 --> E["Ergebnis bauen<br/>kern/pruefung.js: nachrechnen, Vollständigkeit, Kunde<br/>kern/ergebnis.js: Prüfung je Position"]
    E --> XL["Excel-Datei bauen<br/>kern/excel.js: Hinweis in Zeile 4, Farben, Druck"]
    M --> XL
    XL --> AB["Abschlussseite<br/>Excel zum Herunterladen"]
    AB --> LF["Lesefehler melden<br/>nur nach einer Meldung: Lauf endet mit Fehler"]
```

1. **Formular.** Pflichtfeld „Bestellung“ (PDF), optional „Artikelliste“ (XLSX oder CSV mit den Spalten Artikelnummer und
   Einheit), **Pflichtfeld „Empfänger“**: die eigene Firma, an die die Bestellung gerichtet ist. Ohne diesen Namen hielt das
   Modell den Adressblock oft für den Kunden.
2. **Artikelliste.** CSV mit `;`, `,` oder Tabulator (erkannt an der Kopfzeile), Felder in Anführungszeichen, BOM am Anfang,
   LF oder CRLF. Spalten werden am Namen erkannt, auch als „Art.-Nr.“, „Artikel-Nr.“, „Mengeneinheit“ oder „ME“.
3. **Text oder Bild.** Hat das PDF eine Textebene, geht der Text aller Seiten an das Modell, mit Seitenmarken, wenn sich die
   Seiten trennen lassen. Ohne Textebene löst ein Code-Node **alle Bilder** des PDF in Seitenfolge (Seitenbaum, sonst
   Objektfolge; Masken zählen nicht), ohne Bibliothek und ohne OCR, höchstens 20. JPEG (`DCTDecode`) geht unverändert weiter.
   Ein **Fax** (`CCITTFaxDecode`, Group 3 oder 4) wird ohne Umrechnung in ein TIFF gefasst; der Knoten „Edit Image“ macht
   daraus mit GraphicsMagick ein JPEG. Andere Formate (JBIG2, JPEG 2000, Flate, Filterketten) werden nicht gelesen: Die Datei
   trägt oben die Meldung „Beleg nicht lesbar – das Bildformat … wird nicht unterstützt“, danach endet der Lauf mit einem
   Fehler, damit ein Fehler-Workflow Bescheid gibt.
4. **Modell** (`Qwen/Qwen3.8-27B`, feste Modell-ID, `temperature` 0, `max_tokens` 16 000) überträgt die Bestellung in ein
   festes JSON-Schema: Kunde (der Besteller, nie der Empfänger), Bestelldatum, Wunschliefertermin, Seiten, Seitenzahl laut
   Beleg („Seite x von y“), Zahl der Positionen, Zahl der Bestellungen, Belegsumme und je Position Artikelnummer, Bezeichnung,
   Menge, Einheit, Einzelpreis, Preiseinheit, Rabatt, Positionsbetrag, `sicher` und einen kurzen Grund. **Zahlen kommen als
   Text, so wie sie gedruckt sind** („1.250“, „5,000“, „0,92“); umgerechnet wird nur im Code. Die Anfrage verlangt ein
   JSON-Objekt (`response_format` `json_object`), das Schema steht im Systemtext.
5. **Antwort prüfen** (`kern/antwort.js`). Gültig ist eine Antwort nur mit `finish_reason` `stop`, parsebarem JSON und ohne
   Schemafehler. Ist sie ungültig, fragt der Workflow **genau einmal** neu. Ist auch die zweite ungültig, steht jede Position
   auf `PRÜFEN` mit dem Grund „KI-Antwort unvollständig, bitte von Hand prüfen“, und oben steht „Möglicherweise
   unvollständig“. Ohne gültige Antwort wird keine Zeile `OK`.
6. **Nachrechnen und Vollständigkeit** (`kern/pruefung.js`), Regeln unten.
7. **Prüfung je Position** (`kern/ergebnis.js`) gegen Pflichtfelder und Artikelliste.
8. **Excel-Datei** (`kern/excel.js`, ohne Bibliothek): Zeilen 1–3 der Kopf, **Zeile 4 der Hinweis** (fett, orange), wenn am
   Beleg etwas nicht stimmt, Zeile 5 der Tabellenkopf, ab Zeile 6 die Positionen in den Spalten A–H: Pos, Artikelnummer,
   Bezeichnung, Menge, Einheit, Preis je Einheit (Euro-Format), Status, Grund. `OK` grün, `PRÜFEN` orange. Ohne Hinweis ist
   die Datei Byte für Byte dieselbe wie vor dem Umbau.

**Warum `json_object` und nicht `json_schema`:** Mit `json_schema` lief das Modell am 03.12.2026 nach einem typografischen
Anführungszeichen in eine Schleife aus Leerraum, bis `max_tokens` erreicht war. Deshalb verlangt die Anfrage nur ein
JSON-Objekt, der Systemtext verbietet Anführungszeichen in Textfeldern, und das Schema prüft der Code.

**Regeln für den ganzen Beleg** (`kern/pruefung.js`). Jede setzt einen Hinweis in Zeile 4 und **alle Zeilen auf `PRÜFEN`**:

| Regel | Hinweis |
|---|---|
| das Modell liest weniger Seiten, als die Datei hat, oder der Beleg nennt mehr Seiten („Seite 1 von 2“) | „Möglicherweise unvollständig – gelesen 1 von 2 Seiten“ |
| die gemeldete Zahl der Positionen weicht von den übertragenen ab, oder sie fehlt | „Möglicherweise unvollständig – der Beleg nennt 5 Positionen, übertragen 4“ |
| die gedruckte Belegsumme passt nicht zur Summe der Positionen, oder sie ist nicht prüfbar | „Möglicherweise unvollständig – Belegsumme 3.485,00 weicht von der Summe der Positionen 2595,00 ab“ |
| keine Position erkannt; KI-Antwort ungültig | „Möglicherweise unvollständig – keine Position erkannt“ |
| mehr als eine Bestellung in der Datei | „Mehrere Bestellungen in einer Datei (2) – bitte einzeln erfassen“ |
| Kunde leer oder gleich dem Empfänger (auch verstümmelt: enthalten oder zu 80 % ähnlich) | „Kunde unklar – erfasst ist der Empfänger …“ |

**Regeln je Position**, jede mit eigenem Grund in der Spalte „Grund“:

| Regel | Grund |
|---|---|
| Zahlenformat: Tausender- und Dezimaltrennzeichen je Beleg aus den eindeutigen Zahlen bestimmt; „5,000“ oder „1.250“ ohne solche Zahl ist mehrdeutig | „Zahl mehrdeutig (1,250)“, außer die Rechenprobe passt nur für eine Lesart; Stückzahlen sind ganz („2.500 Stk“ ist 2500) |
| Preiseinheit „je 100“, „per C“, „/1000“: der Preis wird je Einheit umgerechnet | „Preis je 100 umgerechnet (92,00)“, Status bleibt |
| Menge × Preis / Preiseinheit × (1 − Rabatt) ≠ Positionsbetrag | „Menge x Preis passt nicht zum Positionsbetrag (1.188,00)“ |
| … passt nur mit einer anderen Preiseinheit | „Preiseinheit unklar – der Positionsbetrag passt nur zu Preis je 100“ |
| Antwort auch nach dem neuen Versuch ungültig | „KI-Antwort unvollständig, bitte von Hand prüfen“ |
| das Modell nennt die Position unsicher | der Grund des Modells |
| Artikelnummer, Bezeichnung, Menge oder Einheit fehlt | „fehlt Menge“, bei mehreren „fehlt Artikelnummer, Menge“ |
| Preis, Menge oder Positionsbetrag fehlt (oder steht ohne Ziffer da, etwa „lt. RV“), während eine andere Position desselben Belegs einen hat; ein Beleg ganz ohne Preise bleibt unberührt | „Preis fehlt – andere Positionen im Beleg haben einen Preis“ |
| Artikelnummer steht nicht in der Artikelliste | „Artikelnummer nicht in der Artikelliste“ |
| Einheit weicht von der Artikelliste ab | „Einheit Rolle passt nicht zur Artikelliste (Karton)“ |
| alles erfüllt | Status `OK`, in der Spalte der Grund des Modells |

Als Stück gelten „Stück“, „Stk“, „St“, „pcs“, „pc“, „EA“, „each“, im Beleg wie in der Artikelliste. Eine fehlende Einheit bleibt
`PRÜFEN`. Ein fehlender Preis allein ändert den Status nicht; ein Preistext ohne Ziffern („lt. RV“) gilt als kein Preis.

Die Logik steckt in acht JavaScript-Modulen unter [`kern/`](kern/). Die Code-Nodes tragen genau diese Bytes vor der Marke
`// ==== Treiber, nicht Teil des Kerns ====`; dahinter steht nur, was n8n braucht. Die Tests unter [`tests/`](tests/) prüfen
dieselben Dateien, `tools/pruefe-kern.py` den Gleichstand mit dem Export.

**Beispiel** ([`beispiele/`](beispiele/)): [`bestellung-text.pdf`](beispiele/bestellung-text.pdf) mit sechs Positionen und
[`artikelliste.csv`](beispiele/artikelliste.csv) ergeben drei Positionen `OK` (eine davon „Stück“ gegen „Stk“ in der Liste) und drei
`PRÜFEN` — Einheit Rolle statt Karton, Artikelnummer nicht in der Liste, Menge fehlt. Der Scan
[`bestellung-scan.pdf`](beispiele/bestellung-scan.pdf) ergibt fünf Positionen `OK`, Preis leer, Liefertermin „KW 51/2026“
wörtlich. Die Excel-Dateien daneben sind die Ausgabe der Fassung vom 01.12.2026 (Status und Zahlen gleich, Gründe anders
formuliert).

## Konnektoren

| Node | Typ | Wofür | Credential |
|---|---|---|---|
| Bestellung hochladen | Form Trigger 2.3 | Formular: zwei Dateifelder, Textfeld Empfänger | Basic Auth (`httpBasicAuth`) |
| Artikelliste? | Switch 3.2 | nach Endung: XLSX, CSV, keine | – |
| Artikelliste lesen | Extract from File 1.1, XLSX | Zeilen der XLSX-Artikelliste | – |
| PDF-Text lesen | Extract from File 1.1, PDF | Textebene, alle Seiten zusammen | – |
| Ohne Textebene? | If 2.2 | Text leer → Scan-Zweig | – |
| Bilder lesbar? | If 2.2 | nicht lesbares Format → Meldung | – |
| Fax umwandeln? | If 2.2 | ein TIFF dabei → alle Bilder durch „Fax-Bild umwandeln“ | – |
| Fax-Bild umwandeln | Edit Image 1 | GraphicsMagick: TIFF (Fax) → JPEG, Größe 100 %, Qualität 90 | – |
| IONOS fragen | HTTP Request 4.2 | `POST https://openai.inference.de-txl.ionos.com/v1/chat/completions`, Zeitgrenze 300 s, Wiederholung bei Fehler | Header Auth (`httpHeaderAuth`) |
| Neuer Versuch nötig? | If 2.2 | `pruefung.ok` ist `false` → neuer Versuch | – |
| IONOS erneut fragen | HTTP Request 4.2 | wie „IONOS fragen“, mit der Anfrage aus „Antwort prüfen“ | Header Auth (`httpHeaderAuth`) |
| Abschlussseite | Form 2.3, Abschluss | gibt die Excel-Datei zurück, wartet höchstens 15 Minuten | – |

Dazu neun Code-Nodes (v2): „Artikelliste und PDF bereitstellen“, „Bilder aus Scan lösen“, „Meldung bauen“, „Anfrage bauen“,
„Antwort prüfen“, „Zweite Antwort prüfen“, „Ergebnis bauen“, „Excel-Datei bauen“, „Lesefehler melden“. Kein Postfach, keine
Tabelle, keine Datenbank: die Daten leben nur für die Dauer des Laufs.

## Einrichtung

1. **n8n 2.34.4.** Gemessen ist nur diese Version. „Edit Image“ braucht GraphicsMagick; im offiziellen Image von n8n 2.34.4
   ist es enthalten (gemessen: `GraphicsMagick 1.3.47`, TIFF mit Group 3/4).
2. **Credentials** anlegen: „Header Auth“ mit Name `Authorization` und Wert `Bearer <Token>` (Token des IONOS AI Model Hub)
   und „Basic Auth“ mit eigenem Benutzer und Passwort für das Formular.
3. **Importieren:** neuen Workflow anlegen, *⋯ → Import from file…*,
   [`workflows/bestellerfassung.json`](workflows/bestellerfassung.json).
4. **Credentials zuordnen** in „Bestellung hochladen“ (Basic Auth), „IONOS fragen“ und „IONOS erneut fragen“ (Header Auth).
   Die IDs im Export sind absichtlich entfernt.
5. **Einstellungen** unter *⋯ → Settings*: „Save successful production executions“ auf „Do not save“ — die Laufdaten enthalten
   die hochgeladene Bestellung —, „Save manual executions“ aus, Zeitzone „Europe/Berlin“, als „Error Workflow“ ein eigener
   Fehler-Workflow (der Export verweist auf einen Workflow meiner Instanz). Der Import übernimmt Einstellungen nicht.
   Fehlerläufe speichert n8n mit der hochgeladenen Datei; ein nicht lesbarer Beleg endet absichtlich als Fehlerlauf.
6. **Veröffentlichen.** Die Formularadresse steht im Node „Bestellung hochladen“ (*Production URL*); n8n vergibt beim Import
   einen neuen Pfad.
7. **Erreichbarkeit.** Liegt n8n hinter einem Proxy mit eigener Anmeldung, braucht der Formularpfad (`/form/<Pfad>`) und der
   Rückweg der Abschlussseite (`/form-waiting/*`) eine Ausnahme. In meiner Instanz ist das eine Caddy-Regel mit Drossel je IP.
8. **Probelauf** mit den Dateien aus [`beispiele/`](beispiele/) und dem Empfänger „Lieferant Beispiel“: Text-PDF drei `OK`, drei
   `PRÜFEN`; Scan fünf `OK`, Kopf „KW 51/2026“; kein Hinweis in Zeile 4.

## Gemessen, nicht angenommen

**Prüfstand mit 55 erfundenen Belegen** (07.12.2026): 40 Eingaben aus 38 Fällen eines eigenen Lesetests (Text-PDF, Scan, Fax;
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

- **Kaffeefleck über Preis und Positionsbetrag** derselben Zeile (08.12.2026): Das Modell lässt beide leer und nennt die
  Position trotzdem sicher. Mit gedruckter Belegsumme setzt die Summenprobe den ganzen Beleg auf `PRÜFEN`. Ohne Belegsumme
  stand die Zeile vorher auf `OK` mit leerem Preis (gemessen); jetzt `PRÜFEN` über die Regel „Preis fehlt, andere Positionen
  haben einen“, mit und ohne Artikelliste, im Prüfstand und über das Formular. Alle 57 Eingaben erneut: 0 falsch `OK`,
  0 unnötig `PRÜFEN`, die Beispielbelege siebenmal wie erwartet; schlechter wurde nur ein Wunschtermin in einem Beleg, der
  ohnehin auf `PRÜFEN` steht (zwei Bestellungen in einer Datei).
- **Verdeckte Felder vom Modell melden lassen** (08.12.2026, gemessen und nicht übernommen): Mit einer Zeile mehr im Systemtext
  („nenne je Position die verdeckten Felder“) erfand das Modell bei einem Beispielbeleg eine fehlende Menge und nannte die
  Position sicher (4 von 6 bzw. 2 von 6 Läufen in zwei Formulierungen, ohne die Zeile 0 von 9), und lesbare Werte unter einem
  Stempel oder Fleck kippten auf `PRÜFEN`. Die Regel steht deshalb nur im Code.
- **Läufe von außen über das Formular** (07.12.2026, Fassung des Exports): Fax mit CCITT Group 4 über „Fax-Bild umwandeln“
  gelesen, die handschriftlich geänderte Menge auf `PRÜFEN`; Scan mit zwei Seiten: beide Bilder an das Modell, 30 von 30
  Positionen; Text-PDF mit 33 Positionen: 6 975 von 16 000 Token, Datei nach 31 s; Bildformat JBIG2: Datei mit der Meldung in
  Zeile 4, danach Fehlerlauf und die Mail des Fehler-Workflows. Alle Ergebnisse Zeile für Zeile gleich dem Prüfstand.
- **Die beiden Beispielbelege**, sechsmal Text und einmal Scan: alle sieben Läufe mit den erwarteten Status, kein Hinweis.
- **Ungültige erste Antworten:** In zwei Mustern — die Antwort endet mitten im Denken ohne Inhalt, oder der Inhalt ist `{}`.
  Die Ursache ließ sich nicht klären; der neue Versuch war in allen gemessenen Fällen gültig.
- **Erfolgreiche Läufe:** Solange die Abschlussseite wartet, steht der Lauf mit allen Daten in n8n; danach markiert n8n ihn als
  gelöscht und entfernt ihn rund eine Stunde später endgültig (gemessen am 30.11.2026 in 4-Minuten-Abständen).
- **Fehlertexte** der Code-Nodes enthalten kein „: “ vor dem Kern: Der Code-Node v2 in n8n 2.34.4 schneidet eine Meldung bis
  zum ersten „: “ ab.

## Testabdeckung

- **Kernlogik:** 157 Tests, ohne Abhängigkeiten, ohne npm:

  ```bash
  cd workflows/bestellerfassung && node --test        # Node 22 oder neuer
  ```

  Je Modul die Regeln und Fehlerfälle: CSV (`artikelliste`); Bilder in Seitenfolge, Masken, CCITT als TIFF mit Photometrie
  nach `BlackIs1` und `Decode`, nicht lesbare Formate mit Meldung (`bilder`); Zahlenformat, Preiseinheit, Rechenprobe,
  Vollständigkeit, zwei Bestellungen, Kunde gegen Empfänger, Stück-Einheiten, fehlende Preise, Mengen und Beträge neben
  vorhandenen, „nie `OK` mit Hinweis“ (`pruefung`); Schema,
  Seitenmarken, mehrere Bilder, Empfänger (`anfrage`); `finish_reason`, Schemafehler, neuer Versuch (`antwort`); jeder Grund
  der Spalte „Grund“ (`ergebnis`); Hinweis in Zeile 4, Kopf, Farben, Druck, ZIP (`excel`). Dazu Tests, die aus der
  aufgezeichneten Antwort der Fassung vom 01.12.2026 Byte für Byte die damals heruntergeladene Excel-Datei bauen.
- **Mutation:** am 01.12.2026 für die damaligen Module (jede von 68 ausgebauten Regeln machte einen Test rot). `bilder.js`,
  `pruefung.js` und die neuen Teile von `anfrage.js` und `excel.js` sind nicht mutationsgeprüft.
- **In n8n:** die vier Läufe oben, von außen über das Formular. Nicht in n8n gemessen: Fax mit Group 3 (nur im Unit-Test), eine
  abgeschnittene Antwort (`finish_reason` `length`, kam nicht vor), der neue Versuch am Server.

## Grenzen

- **Nur erfundene Belege.** 57 Eingaben, sauber erzeugt bzw. künstlich verschlechtert; kein echter Scanner, kein echtes Fax,
  kein echtes Handyfoto. Wie gut echte Bestellungen gelesen werden, ist nicht gemessen.
- **JBIG2, JPEG 2000 und Flate werden nicht gelesen.** Der Beleg bekommt eine Meldung statt eines Ergebnisses. Im Container
  gibt es dafür keinen Dekoder, der Code-Node darf keine Bibliothek laden.
- **Kein seitenweises Lesen.** Sehr lange Belege gehen in einer Anfrage an das Modell; reicht `max_tokens` nicht, wird die
  Antwort ungültig, alles `PRÜFEN` und oben „Möglicherweise unvollständig“. Ab wie vielen Positionen das passiert, ist nicht
  ausgemessen (33 Positionen brauchten 6 975 Token).
- **Ein verdeckter Wert, den das Modell trotzdem einträgt,** fällt nur auf, wenn die Rechenprobe (Menge × Preis =
  Positionsbetrag) oder die Belegsumme nicht passt. Das Modell meldet verdeckte Felder nicht einzeln (siehe oben, gemessen).
- **Kunde:** Eine Verstümmelung des Empfängernamens, die weder enthalten noch zu 80 % ähnlich ist, fällt nicht auf.
- **Ein PDF mit Textebene und zusätzlich gescannten Seiten** wird nur über den Text gelesen.
- **CSV nur in UTF-8.** Felder über mehrere Zeilen werden nicht unterstützt.
- **Abgleich nur über Artikelnummer und Einheit.** Kein Preisabgleich mit Vertrags- oder Listenpreisen; Varianten, Rabatte,
  Duplikate, Änderungen bestehender Bestellungen, abweichende Lieferadressen und fremde Absender prüft der Code nicht.
- **Kein Ziel außer der Datei.** Siehe nächster Abschnitt.

## Nächster Schritt: Übergabe ins ERP (geplant)

**Geplant, nicht gebaut, nicht getestet.**

- **Einheitlicher Auftragsdatensatz:** Kopf (Kunde mit Kundennummer, Bestellnummer, Bestelldatum, Wunschtermin, Lieferadresse),
  Positionen (eigene Artikelnummer, Menge, Einheit, Preis je Einheit) sowie Status und Gründe — unabhängig vom Zielsystem, als
  Ausgang der Prüfung statt der Excel-Zeilen.
- **Importdatei:** als erster Weg eine Datei im Importformat der jeweiligen Warenwirtschaft (CSV oder XML), die der Innendienst
  wie bisher einliest.
- **Adapter mit Schreibzugriff:** legt den Auftrag im ERP nur als **Entwurf** an, nie freigegeben; `PRÜFEN`-Positionen bleiben
  beim Menschen. Die Freigabe bleibt im ERP.

## Dateien

```
workflows/   der Workflow, bereinigt (Credential-IDs und Webhook-IDs entfernt)
kern/        acht Module, byte-gleich mit den Code-Nodes (scan.js, artikelliste.js und ergebnis.js trägt auch der
             Belegabgleich)
tests/       157 Tests (node --test), alle Werte erfunden; testdaten/ mit der aufgezeichneten Antwort und den Zeilen
             der Fassung vom 01.12.2026
beispiele/   erfundene Bestellung als Text-PDF und als Scan, Artikelliste als CSV, Excel-Ausgabe der Fassung vom 01.12.2026
bild/        Ergebnisbild aus einem Lauf vom 07.12.2026 (vor dem Umbau)
```
