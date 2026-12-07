# Bestellerfassung

[![Bestellerfassung in drei Schritten: Bestellung als PDF, Ergebnis als Excel-Datei, Gründe für PRÜFEN. Erfundene Beispieldaten.](bild/ergebnis.png)](bild/ergebnis.png)

**Status:** aktiv als Demo · ein Workflow, 16 Nodes · **getestet mit n8n 2.34.4** am 04. und 07.12.2026 (drei Läufe mit
Text-PDF und zwei mit Scan, von außen über das Formular, auf der Fassung, deren Export hier liegt) · **das Formular liegt hinter Basic Auth**
mit eigenen Zugangsdaten nur für die Demo · erfolgreiche Läufe werden nicht gespeichert. Alle Daten in diesem Ordner sind
erfunden: Lieferant „Lieferant Beispiel“, Kunden „Kunde Beispiel 01“ und „Kunde Beispiel 02“, Artikel `VP-NNNN`.

**Modell:** seit 04.12.2026 `Qwen/Qwen3.8-27B` über den IONOS AI Model Hub. Bis dahin fragte die Demo Claude
(`claude-sonnet-5-5`); aus dieser Fassung stammen die Beispieldateien und die aufgezeichneten Antworten unter
`tests/testdaten/`. Das Bild oben zeigt einen Lauf mit IONOS vom 07.12.2026 (siehe
[Gemessen, nicht angenommen](#gemessen-nicht-angenommen)).

## Problem und für wen

Viele Bestellungen kommen nicht über einen Shop, sondern als PDF: ein ausgefülltes Bestellformular, ein Ausdruck aus der
Warenwirtschaft des Kunden, ein Fax oder ein Scan. Jemand im Innendienst tippt sie ab, Position für Position, und prüft dabei,
ob es die Artikelnummer gibt und ob die Einheit stimmt. Das kostet Zeit, und Fehler fallen erst beim Kommissionieren auf.

Die Bestellerfassung nimmt eine Bestellung als PDF entgegen, als Text-PDF oder als Scan, dazu optional die Artikelliste des
Betriebs. Ein Sprachmodell liest die Bestellung und gibt Kunde, Daten und Positionen als JSON zurück; der Code prüft die
Antwort gegen ein festes Schema. **Ob eine Position stimmt, entscheidet danach Code, nicht das Modell:** Jede Position wird
gegen feste Regeln und die Artikelliste geprüft. Heraus kommt eine Excel-Datei mit einer Zeile je Position und dem Status `OK`
oder `PRÜFEN`, bei `PRÜFEN` mit allen Gründen.

Die Excel-Datei ist nur das Ausgabeformat dieser Demo. Die Prüfung liefert Zeilen mit Status und Grund; im Betrieb gehen sie
dorthin, wo sie gebraucht werden, etwa als CSV-Import in die Warenwirtschaft oder direkt an ein ERP. Dafür wird nur der letzte
Schritt getauscht.

**Für wen sie sich lohnt:** Betriebe mit vielen wiederkehrenden B2B-Bestellungen per Mail oder PDF, etwa Verbrauchsmaterial,
Verpackung oder Komponenten, deren Artikelstamm als Liste vorliegt.

**Für wen nicht:** Bestellungen, die schon strukturiert ankommen (EDI, Shop, Schnittstelle), und Einzelanfertigungen ohne
Artikelnummern.

## Ablauf

```mermaid
flowchart TB
    F["Formular „Bestellung hochladen“<br/>Basic Auth · PDF, optional Artikelliste XLSX oder CSV"] --> S{"Artikelliste?"}
    S -- "XLSX" --> X["Artikelliste lesen<br/>Extract from File"]
    S -- "CSV oder keine" --> B
    X --> B["Artikelliste und PDF bereitstellen<br/>kern/artikelliste.js"]
    B --> T["PDF-Text lesen<br/>Extract from File"]
    T --> O{"Ohne Textebene?"}
    O -- "ja, Scan" --> J["JPEG aus Scan lösen<br/>kern/scan.js"]
    O -- "nein" --> A["Anfrage bauen<br/>kern/anfrage.js"]
    J --> A
    A --> I["IONOS fragen<br/>Chat Completions, json_object"]
    I --> P["Antwort prüfen<br/>kern/antwort.js: finish_reason, JSON, Schema"]
    P --> N{"Neuer Versuch nötig?"}
    N -- "ja, genau einmal" --> I2["IONOS erneut fragen<br/>dieselbe Anfrage und der Fehler"]
    I2 --> P2["Zweite Antwort prüfen<br/>kern/antwort.js"]
    N -- "nein" --> E
    P2 --> E["Ergebnis bauen<br/>kern/ergebnis.js: Prüfung je Position<br/>ungültige Antwort: alle Zeilen PRÜFEN"]
    E --> XL["Excel-Datei bauen<br/>kern/excel.js: Kopf, Farben, Euro-Format, Druck"]
    XL --> AB["Abschlussseite<br/>Excel zum Herunterladen"]
```

1. **Formular.** Pflichtfeld „Bestellung“ (PDF), optional „Artikelliste“ (XLSX oder CSV mit den Spalten Artikelnummer und
   Einheit). Ein Switch leitet nach der Endung der Artikelliste: XLSX über „Extract from File“, CSV liest der Code selbst.
2. **Artikelliste.** CSV mit `;`, `,` oder Tabulator (erkannt an der Kopfzeile), Felder in Anführungszeichen, BOM am Anfang,
   LF oder CRLF. Spalten werden am Namen erkannt, auch als „Art.-Nr.“, „Artikel-Nr.“, „Mengeneinheit“ oder „ME“. Eine Liste
   ohne Spalte Artikelnummer oder ohne Zeilen bricht den Lauf ab.
3. **Text oder Bild.** Hat das PDF eine Textebene, geht der Text an das Modell. Ohne Textebene löst ein Code-Node das
   eingebettete JPEG (Filter `DCTDecode`) aus dem PDF, ohne Bibliothek und ohne OCR, und schickt das Bild unverändert.
4. **Modell** (`Qwen/Qwen3.8-27B`, feste Modell-ID, Chat Completions im OpenAI-Format, `temperature` 0, `max_tokens` 8000)
   überträgt die Bestellung in ein festes JSON-Schema: Kunde, Bestelldatum, Wunschliefertermin und je Position Artikelnummer,
   Bezeichnung, Menge, Einheit, Einzelpreis, `sicher` und einen kurzen Grund. Die Anfrage verlangt nur ein JSON-Objekt
   (`response_format` `json_object`), das Schema steht im Systemtext. Das Modell soll nur übernehmen, was im Beleg steht;
   Unleserliches bleibt leer und heißt `sicher=false`. Es denkt vor der Antwort; die Denk-Token zählen zu `max_tokens` und zu
   den Kosten.
5. **Antwort prüfen** (`kern/antwort.js`). Gültig ist eine Antwort nur mit `finish_reason` `stop`, parsebarem JSON und ohne
   Schemafehler (eigener Prüfer für `type`, `properties`, `required`, `additionalProperties`, `items`). Gelesen wird nur der
   Antworttext, nicht das Denken. Ist die Antwort ungültig, fragt der Workflow **genau einmal** neu: dieselbe Anfrage und dazu
   eine Nachricht mit dem Fehler. Ist auch die zweite Antwort ungültig, steht jede Position auf `PRÜFEN` mit dem Grund
   „KI-Antwort unvollständig, bitte von Hand prüfen“. Ohne gültige Antwort wird keine Zeile `OK`.
6. **Prüfung im Code.** Eine Position ist nur `OK`, wenn alle Regeln unten halten.
7. **Excel-Datei**, gebaut im Code-Node „Excel-Datei bauen“ (`kern/excel.js`, ohne Bibliothek): Zeilen 1–3 der Kopf
   untereinander (Kunde, Bestelldatum, Wunschliefertermin; Beschriftung fett, Wert in Spalte C, Daten als echtes
   Excel-Datum, eine Kalenderwoche bleibt Text), Zeile 4 leer, Zeile 5 der Tabellenkopf fett auf Grau, fixiert und beim Druck
   auf jeder Seite wiederholt. Ab Zeile 6 die Positionen in den Spalten A–H: Pos, Artikelnummer, Bezeichnung, Menge,
   Einheit, Preis (Euro-Format), Status, Grund. `OK` grün, `PRÜFEN` orange, die ganze `PRÜFEN`-Zeile hellorange. A4 quer, eine
   Seite breit. Die Abschlussseite bietet die Datei zum Herunterladen an.

**Warum `json_object` und nicht `json_schema`:** Mit `json_schema` lief das Modell am 03.12.2026 nach einem typografischen
Anführungszeichen in eine Schleife aus Leerraum, bis `max_tokens` erreicht war (`finish_reason` `length`).
Deshalb verlangt die Anfrage nur ein JSON-Objekt, der Systemtext verbietet Anführungszeichen in Textfeldern, und das Schema
prüft der Code.

**Prüfregeln je Position** (`kern/ergebnis.js`, bei ungültiger Antwort `kern/antwort.js`), jede mit eigenem Grund in der
Spalte „Grund“:

| Regel | Grund |
|---|---|
| Antwort auch nach dem neuen Versuch ungültig | „KI-Antwort unvollständig, bitte von Hand prüfen“, für jede Position |
| das Modell nennt die Position unsicher | der Grund des Modells, sonst „vom Modell als unsicher markiert“ |
| Artikelnummer, Bezeichnung, Menge oder Einheit fehlt | „fehlt Menge“, bei mehreren „fehlt Artikelnummer, Menge“ |
| Artikelnummer steht nicht in der Artikelliste | „Artikelnummer nicht in der Artikelliste“ |
| Einheit weicht von der Artikelliste ab | „Einheit Rolle passt nicht zur Artikelliste (Karton)“ |
| alles erfüllt | Status `OK`, in der Spalte der Grund des Modells |

Artikelnummern werden ohne Leerraum und ohne Groß- und Kleinschreibung verglichen, Einheiten zusätzlich ohne Punkt; „Stück“,
„Stueck“, „Stk“ und „St“ gelten als dieselbe Einheit. Ohne Artikelliste entfällt der Abgleich. Ein fehlender Preis ändert den
Status nicht.

Die Logik steckt in sechs JavaScript-Modulen unter [`kern/`](kern/). Die Code-Nodes tragen genau diese Bytes vor der Marke
`// ==== Treiber, nicht Teil des Kerns ====`; dahinter steht nur, was n8n braucht (Items lesen, Binärdaten holen). Die Tests
unter [`tests/`](tests/) prüfen dieselben Dateien, `tools/pruefe-kern.py` den Gleichstand mit dem Export.

**Beispiel** ([`beispiele/`](beispiele/)): [`bestellung-text.pdf`](beispiele/bestellung-text.pdf) mit sechs Positionen und
[`artikelliste.csv`](beispiele/artikelliste.csv) ergeben [`ergebnis-text.xlsx`](beispiele/ergebnis-text.xlsx), die echte Ausgabe
des Workflows in der Fassung mit Claude vom 01.12.2026: drei Positionen `OK` (eine davon „Stück“ gegen „Stk“ in der Liste),
drei `PRÜFEN` — Einheit Rolle statt Karton, Artikelnummer nicht in der Liste, Menge fehlt. Der Scan
[`bestellung-scan.pdf`](beispiele/bestellung-scan.pdf) (Graustufen-JPEG, leicht gedreht und verrauscht) ergibt
[`ergebnis-scan.xlsx`](beispiele/ergebnis-scan.xlsx): fünf Positionen `OK`, Preis leer, Liefertermin „KW 51/2026“ wörtlich. Mit
IONOS ergaben dieselben Belege am 04.12.2026 dieselben Status und denselben Kopf; anders waren die Gründe und in einer Zeile die
Bezeichnung (unten).

## Konnektoren

| Node | Typ | Wofür | Credential |
|---|---|---|---|
| Bestellung hochladen | Form Trigger 2.3 | Formular mit zwei Dateifeldern | Basic Auth (`httpBasicAuth`) |
| Artikelliste? | Switch 3.2 | nach Endung: XLSX, CSV, keine | – |
| Artikelliste lesen | Extract from File 1.1, XLSX | Zeilen der XLSX-Artikelliste | – |
| PDF-Text lesen | Extract from File 1.1, PDF | Textebene, alle Seiten zusammen | – |
| Ohne Textebene? | If 2.2 | Text leer → Scan-Zweig | – |
| IONOS fragen | HTTP Request 4.2 | `POST https://openai.inference.de-txl.ionos.com/v1/chat/completions`, Zeitgrenze 300 s, Wiederholung bei Fehler | Header Auth (`httpHeaderAuth`) |
| Neuer Versuch nötig? | If 2.2 | `pruefung.ok` ist `false` → neuer Versuch | – |
| IONOS erneut fragen | HTTP Request 4.2 | wie „IONOS fragen“, mit der Anfrage aus „Antwort prüfen“ | Header Auth (`httpHeaderAuth`) |
| Excel-Datei bauen | Code 2 | formatierte XLSX, Blatt „Bestellung“ (`kern/excel.js`); Convert to File kennt weder Schrift, Füllung, Spaltenbreite noch Druckeinrichtung | – |
| Abschlussseite | Form 2.3, Abschluss | gibt die Excel-Datei zurück, wartet höchstens 15 Minuten | – |

Dazu sechs weitere Code-Nodes (v2): „Artikelliste und PDF bereitstellen“, „JPEG aus Scan lösen“, „Anfrage bauen“, „Antwort
prüfen“, „Zweite Antwort prüfen“, „Ergebnis bauen“. Kein Postfach, keine Tabelle, keine Datenbank: die Daten leben nur für die
Dauer des Laufs.

## Einrichtung

1. **n8n 2.34.4.** Gemessen ist nur diese Version.
2. **Credentials** anlegen: „Header Auth“ mit Name `Authorization` und Wert `Bearer <Token>` (Token des IONOS AI Model Hub)
   und „Basic Auth“ mit eigenem Benutzer und Passwort für das Formular.
3. **Importieren:** neuen Workflow anlegen, *⋯ → Import from file…*,
   [`workflows/bestellerfassung.json`](workflows/bestellerfassung.json).
4. **Credentials zuordnen** in „Bestellung hochladen“ (Basic Auth), „IONOS fragen“ und „IONOS erneut fragen“ (Header Auth).
   Die IDs im Export sind absichtlich entfernt.
5. **Einstellungen** unter *⋯ → Settings*: „Save successful production executions“ auf „Do not save“ — die Laufdaten enthalten
   die hochgeladene Bestellung —, „Save manual executions“ aus, Zeitzone „Europe/Berlin“. Der Import übernimmt Einstellungen
   nicht.
6. **Veröffentlichen.** Die Formularadresse steht im Node „Bestellung hochladen“ (*Production URL*); n8n vergibt beim Import
   einen neuen Pfad.
7. **Erreichbarkeit.** Liegt n8n hinter einem Proxy mit eigener Anmeldung, braucht der Formularpfad (`/form/<Pfad>`) und der
   Rückweg der Abschlussseite (`/form-waiting/*`) eine Ausnahme. In meiner Instanz ist das eine Caddy-Regel mit Drossel je IP;
   ohne sie stünde das Formular hinter zwei Passwörtern.
8. **Probelauf** mit den Dateien aus [`beispiele/`](beispiele/): Kopf in Zeilen 1–3 und ab Zeile 6 Pos, Artikelnummer, Menge,
   Einheit, Preis und Status (Spalten A, B, D bis G) wie in [`ergebnis-text.xlsx`](beispiele/ergebnis-text.xlsx). Bezeichnung und
   Grund (C und H) weichen ab: die Beispieldatei stammt aus der Fassung mit Claude, und das Modell formuliert anders (siehe
   unten).

## Gemessen, nicht angenommen

- **Läufe von außen über das Formular** am 04.12.2026, je mit `artikelliste.csv`, auf der Fassung, deren Export hier liegt:
  zwei Läufe mit dem Text-PDF (908 Token Eingabe, 3 111 bzw. 3 401 Ausgabe, im ersten Lauf davon 2 630 Denken) und einer mit dem
  Scan (4 344 und 847 Token). Zu 0,40 € / 2,70 € je Million Token Ein-/Ausgabe (IONOS, netto) sind das 0,88–0,95 Cent je
  Text-PDF und 0,40 Cent je Scan, berechnet aus den Token der Antwort. Text: drei `OK`, drei `PRÜFEN` wie im Beispiel; Scan:
  fünf `OK`, Kopf „KW 51/2026“. In keinem Lauf war ein neuer Versuch nötig.
- **Läufe für das Bild oben** am 07.12.2026, gleiche Belege und Fassung: Text-PDF 908 Token Eingabe und 3 638 Ausgabe
  (3 161 davon Denken), 1,02 Cent, die Datei stand nach 22 s bereit; Scan 4 344 und 956 Token, 0,43 Cent, Datei nach 6 s
  (gemessen vom Aufruf des Formulars bis zur heruntergeladenen Datei). Status wie oben, kein neuer Versuch.
- **Vor dem Einspielen sieben Aufrufe direkt gegen die API** (fünfmal derselbe Text, dazu Text- und Scan-Beispiel): alle mit
  `finish_reason` `stop`, alle gültig, kein neuer Versuch, Status je Beleg gleich. Die Ausgabe-Token schwankten beim
  selben Text zwischen 2 883 und 4 065, fast nur im Denken.
- **Falscher Token:** Ein Lauf mit einem Credential mit Zufallswert endete in „IONOS fragen“ mit HTTP 401; keine Datei.
- **Gegen die Fassung mit Claude, Zelle für Zelle:** Status, Artikelnummer, Menge, Einheit und Preis gleich, 0 Zeilen
  falsch `OK`. Anders waren die Gründe (Spalte H) und beim Text-PDF in Zeile 11 die Bezeichnung: das Modell übernahm
  „Versandtasche DIN A4, selbstklebend, 100 Stück“ mit dem Zusatz, Claude im Vergleichslauf ohne.
- **Mit Claude** (`claude-sonnet-5-5`, Läufe am 01.12.2026): Text-PDF 1 731 Token Eingabe und 783 Ausgabe, Scan 5 992 und 639
  Token; die Datei stand nach 8 bzw. 11 s bereit; zu 2 $ / 10 $ je Million Token rund 1,1 Cent und 1,8 Cent (US-Dollar) je
  Bestellung.
- **Claude formulierte den Grund jedes Mal anders, auch bei gleicher Anfrage.** Zwei Läufe mit byte-gleicher Anfrage ergaben
  in fünf von sechs Positionen einen anderen Grund und einmal `sicher` = falsch statt wahr — die Position stand ohnehin auf
  `PRÜFEN`, weil die Einheit nicht zur Liste passt. Artikelnummer, Menge, Einheit und Preis waren in allen vier Läufen je
  Beleg gleich; die Bezeichnung einmal nicht - im vierten Lauf ließ Claude bei einer Position den Zusatz „100 Stück“ weg (Status
  unverändert `PRÜFEN`). Deshalb entscheidet über den Status der Code, und der Probelauf vergleicht nur Status und Zahlen.
- **Erfolgreiche Läufe:** Solange die Abschlussseite wartet, steht der Lauf mit allen Daten in n8n; danach markiert n8n ihn als
  gelöscht und entfernt ihn rund eine Stunde später endgültig, Datenbank und Binärdateien (gemessen am 30.11.2026 in 4-Minuten-
  Abständen).
- **Fehlertexte** der Code-Nodes enthalten kein „: “ vor dem Kern: Der Code-Node v2 in n8n 2.34.4 schneidet eine Meldung bis
  zum ersten „: “ ab (gemessen an einem anderen Workflow derselben Instanz).

## Testabdeckung

- **Kernlogik:** 121 Tests, ohne Abhängigkeiten, ohne npm:

  ```bash
  cd workflows/bestellerfassung && node --test        # Node 22 oder neuer
  ```

  Je Modul die Regeln und Fehlerfälle: CSV-Trenner, Anführungszeichen, BOM, Spaltenvarianten (`artikelliste`); Länge,
  Zeilenenden, Filterketten, fehlendes `endstream`, unvollständiges JPEG (`scan`); Modell, Systemtext mit Schema,
  `json_object` (`anfrage`); `finish_reason`, kein JSON, Schemafehler, der neue Versuch und neun ungültige Antwortformen, von
  denen keine eine Zeile `OK` ergibt (`antwort`); jeder Grund der Spalte „Grund“ mit eigenem Test, Einheiten (`ergebnis`); Kopf
  in Zeilen 1–3 mit Datum, Tabellenkopf fett, grau und fixiert, Euro-Format, Farben je Status, Spalten A–H, Druck, ZIP und CRC
  (`excel`, gelesen aus der erzeugten Datei). Dazu Tests, die aus der aufgezeichneten Antwort von Claude (Fassung vom
  01.12.2026) und der Beispiel-Artikelliste genau die Zeilen des Laufs und Byte für Byte die heruntergeladene Excel-Datei
  bauen.
- **Mutation:** Am 01.12.2026, vor dem Wechsel zu IONOS, 68 Regeln (42 in den ersten vier Modulen, 26 in `excel.js`) je
  einzeln im Code ausgebaut: jede machte mindestens einen Test rot. Seitdem neu bzw. geändert: `antwort.js` und `anfrage.js`.
  In `antwort.js` sind zwei Regeln so geprüft (nur `finish_reason` `stop` ist gültig; ungültig heißt `PRÜFEN`), beide machen
  einen Test rot; die übrigen neuen Regeln nicht.
- **In n8n:** drei Läufe mit Text-PDF, zwei mit Scan und einer mit falschem Token, von außen über das Formular (siehe oben).
  Nicht in n8n gemessen: der neue Versuch („IONOS erneut fragen“ ist am Server nie gelaufen), XLSX-Artikelliste in dieser
  Fassung (der Zweig lief am 30.11.2026 in einer früheren Fassung), mehrseitige Scans.

## Grenzen

- **Der neue Versuch ist an echten Antworten nicht vorgekommen** (0 von 12 Aufrufen). Belegt ist er nur in den Tests und
  offline mit einer aufgezeichneten ungültigen Antwort.
- **Die Kosten schwanken mit dem Denken des Modells.** Dieselbe Anfrage brauchte zwischen 2 883 und 4 065
  Ausgabe-Token.
- **Von einem Scan geht nur das erste Bild an das Modell.** Ein mehrseitiger Scan mit einem Bild je Seite wird nur mit Seite 1
  erfasst, ohne Warnung. Text-PDFs werden mit allen Seiten gelesen.
- **Nur JPEG-Scans.** Ein Scan mit anderer Kompression (etwa CCITT, JBIG2, JPEG 2000 oder Flate) bricht mit Nennung des
  Filters ab. Ein PDF mit Textebene und zusätzlich gescannten Seiten wird nur über den Text gelesen.
- **CSV nur in UTF-8.** Eine Datei in Windows-1252 (ältere Excel-Exporte) wird nicht erkannt; Umlaute in Spaltennamen
  oder Einheiten gehen dann kaputt. Felder über mehrere Zeilen werden nicht unterstützt.
- **Abgleich nur über die Artikelnummer.** Keine Suche über die Bezeichnung, kein Preisabgleich mit der Liste; gleichwertige
  Einheiten kennt der Code nur für Stück.
- **Kein Fehler-Workflow.** Ein Fehler (etwa eine Artikelliste ohne Spalte Artikelnummer) beendet den Lauf, und niemand wird
  benachrichtigt. Für eine Demo genügt das, für den Betrieb nicht.
- **Kein Ziel außer der Datei.** Ein Weg in eine Warenwirtschaft oder ein ERP ist nicht gebaut.

## Dateien

```
workflows/   der Workflow, bereinigt (Credential-IDs und Webhook-IDs entfernt)
kern/        sechs Module, byte-gleich mit den Code-Nodes
tests/       121 Tests (node --test), alle Werte erfunden; testdaten/ mit der aufgezeichneten Antwort von Claude und den
             Zeilen des Laufs (Fassung vom 01.12.2026)
beispiele/   erfundene Bestellung als Text-PDF und als Scan, Artikelliste als CSV, echte Excel-Ausgabe des Workflows
             (Fassung vom 01.12.2026)
```
