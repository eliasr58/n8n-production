# Belegabgleich

[![Belegabgleich in drei Schritten: Auftragsbestätigung, Abweichungsliste, Messung an 20 Bestätigungen. Erfundene Beispieldaten.](bild/ergebnis.png)](bild/ergebnis.png)

**Status:** nicht aktiv (Demo) · ein Workflow, 14 Nodes · **getestet mit n8n 2.34.4** am 01.12.2026: alle 20
Auftragsbestätigungen des Testbestands je einmal über das Formular, ausgewertet gegen die Soll-Liste (siehe
[Gemessen](#gemessen-nicht-angenommen)) · Formular hinter Basic Auth. Alle Daten in diesem Ordner sind erfunden: fünf
Lieferanten in fünf Layouts, Kunde „Kesselried Anlagenbau GmbH“, Postleitzahlen `00…`, Mailadressen unter `.example`.

## Problem und für wen

Auf jede Bestellung schickt der Lieferant eine Auftragsbestätigung (AB) – oft mit kleinen Änderungen: ein paar Cent mehr
je Stück, eine Woche später, eine Position weniger, ein anderes Zahlungsziel. Wer ABs nur abheftet, merkt das erst bei der
Rechnung oder beim Wareneingang. Wer sie Zeile für Zeile gegen die Bestellung hält, verbringt damit Zeit, die meist nichts
findet.

Der Belegabgleich nimmt eine AB als PDF (Text-PDF oder Scan) und den Bestell-Export der Warenwirtschaft als CSV. Claude
liest die AB ab – nur ab: Alle Zahlen rechnet und vergleicht der Code. Heraus kommt eine Abweichungsliste als Excel-Datei
und als `abweichungen.csv`, je Befund mit Status `GLEICH`, `ABWEICHUNG`, `HINWEIS` oder `PRÜFEN` und Grund.

**Für wen er sich lohnt:** Einkauf mit vielen Bestellungen bei wiederkehrenden Lieferanten, deren ABs als PDF kommen.

**Für wen nicht:** wer ABs schon strukturiert bekommt (EDI) oder kaum bestellt.

## Ablauf

```mermaid
flowchart TB
    F["Formular „Unterlagen hochladen“<br/>Basic Auth · AB als PDF, Bestellungen als CSV"] --> U["Unterlagen bereitstellen<br/>CSV vorab geprüft"]
    U --> T["PDF-Text lesen"]
    T --> A["Anfrage bauen<br/>Text oder JPEG aus dem Scan"]
    A --> C["Claude fragen<br/>AB ablesen, festes JSON-Schema"]
    C --> G["Abgleichen<br/>nachrechnen · Bestellung suchen · zuordnen"]
    G -- "Rechnung geht nicht auf" --> X["Abbruch mit Grund und Zeilen"]
    G --> B{"Bezeichnungen<br/>abweichend?"}
    B -- "ja" --> H["Claude Bezeichnungen<br/>nur die Texte"]
    B -- "nein" --> E
    H --> E["Ergebnis bauen<br/>Vergleich mit Toleranzen"]
    E --> XL["Excel und abweichungen.csv<br/>gepackt auf der Abschlussseite"]
```

1. **Formular** mit zwei Pflichtfeldern: AB (PDF) und Bestellungen (CSV im Format des Bestell-Exports, siehe
   [`beispiele/bestellungen.csv`](beispiele/bestellungen.csv)). Die CSV wird geprüft, bevor Claude gefragt wird; fehlt eine
   Spalte oder ist eine Zahl unlesbar, bricht der Lauf ab.
2. **Ablesen:** Text-PDF als Text, Scan als eingebettetes JPEG – mit `scan.js` aus der [Bestellerfassung](../bestellerfassung/).
   Claude (`claude-sonnet-5-5`, feste Modell-ID) überträgt Kopf (Lieferant, AB-Nr., Bestell-Nr., Datum, Zahlungsziel,
   Incoterm, Nettosumme) und Positionen (Artikelnummer, Bezeichnung, Menge, Einheit, Einzelpreis mit Preiseinheit, Rabatt,
   Positionssumme, Liefertermin, `sicher`, Grund) in ein festes JSON-Schema (Structured Outputs). Kein Adapter je Lieferant;
   Preis je 100 übernimmt Claude, wie er dasteht, geteilt wird im Code.
3. **Nachrechnen statt glauben:** Menge × Einzelpreis / Preiseinheit, abzüglich Rabatt, muss je Position auf den Cent die
   Positionssumme ergeben (wo die AB eine nennt), die Summe der Positionen die Nettosumme. Geht das nicht auf, gibt es kein
   Ergebnis, sondern einen Abbruch mit Grund und betroffenen Zeilen.
4. **Bestellung suchen:** über die Bestell-Nr. der AB. Passt sie zu keiner Bestellung, steht oben eine Warnung und es gibt
   keinen Positionsvergleich.
5. **Zuordnen:** nie über Positionsnummer oder Preis. Erst die exakte Artikelnummer; was offen bleibt, ordnet die Ungarische
   Methode über Artikelnummer-Kern (nur Buchstaben und Ziffern), Menge und Bezeichnung zu. Unklar ist `PRÜFEN`, nicht
   geraten.
6. **Vergleichen**, ausschließlich im Code. Die Regeln stehen unten.
7. **Bezeichnungen:** Weicht ein Text nach der Zuordnung ab, geht nur das Textpaar ein zweites Mal an Claude – ohne Preise,
   Mengen, Adressen oder Bankdaten – mit der Frage „dieselbe Ausführung?“: identisch, wahrscheinlich, abweichung, dazu ein
   Satz. Unbekannte Paare und Urteile werden verworfen; ist die Antwort kaputt, bleibt der Rechenbefund ohne Hinweis. Ein
   gekürzter Text (die AB druckt nur den Anfang) geht nicht an Claude.

**Vergleichsregeln** (`kern/vergleich.js`, Toleranzen und Bundesland als Parameter im Node „Abgleichen“):

| Feld | ABWEICHUNG, wenn | sonst |
|---|---|---|
| `preis` | mehr als 0,5 % vom Bestellpreis (genau 0,5 % ist keine) | `GLEICH`, mit Vermerk, wenn nicht genau gleich |
| `termin` | mehr als 2 Arbeitstage (Mo–Fr ohne Feiertage Bayern; genau 2 ist keine) | `GLEICH`, mit Vermerk; unlesbar `PRÜFEN` |
| `menge` | anders als bestellt | `GLEICH` |
| `zahlungsziel` | andere Tage oder anderes Skonto (gelesen, nicht nach Wortlaut) | unlesbar `PRÜFEN` |
| `incoterm` | anderer Dreibuchstabencode | fehlt `PRÜFEN` |
| `position` | fehlt in der AB oder steht nur in der AB | Zuordnung unklar `PRÜFEN` |
| `bestell_nr` | passt zu keiner Bestellung (Warnung, kein Positionsvergleich) | – |
| Bezeichnung, Einheit | – | anders: `HINWEIS`, nie `ABWEICHUNG` |

Beträge rechnet der Code als exakte Brüche aus ganzen Zahlen, nie mit Gleitkomma, und rundet erst am Ende auf ganze Cent;
Einzelpreise haben im Bestand bis zu vier Nachkommastellen (0,0340 € je Stück). Eine Position, die Claude unsicher nennt,
ist nie `GLEICH`. `abweichungen.csv` hat das Format der Soll-Liste (`Beleg;Pos.;Feld;Soll;Ist;art`) mit `art` =
`abweichung` oder `pruefen`.

Die Logik steckt in acht Modulen unter [`kern/`](kern/); dazu drei aus der Bestellerfassung, wiederverwendet statt kopiert
(Liste in [`kern/WIEDERVERWENDET`](kern/WIEDERVERWENDET)). Die Code-Nodes tragen genau diese Bytes vor der Marke
`// ==== Treiber, nicht Teil des Kerns ====`; `tools/pruefe-kern.py` prüft das, auch für die wiederverwendeten Module.

## Konnektoren

| Node | Typ | Wofür | Credential |
|---|---|---|---|
| Unterlagen hochladen | Form Trigger 2.3 | AB (PDF) und Bestellungen (CSV) | Basic Auth (`httpBasicAuth`) |
| PDF-Text lesen | Extract from File 1.1, PDF | Textebene, alle Seiten | – |
| Claude fragen | HTTP Request 4.2 | `POST https://api.anthropic.com/v1/messages`, AB ablesen, Zeitgrenze 120 s, Wiederholung | Anthropic (`anthropicApi`) |
| Bezeichnungen abweichend? | If 2.2 | zweite Anfrage nur, wenn nötig | – |
| Claude Bezeichnungen | HTTP Request 4.2 | Textpaare, „Never Error“: ein Fehler lässt den Rechenbefund stehen | Anthropic (`anthropicApi`) |
| Als Excel-Datei | Convert to File 1.1, XLSX | Blatt „Abgleich“ | – |
| Zusammenpacken | Compression 1.1, ZIP | `abgleich.xlsx` und `abweichungen.csv` | – |
| Abschlussseite | Form 2.3, Abschluss | gibt die ZIP-Datei zurück, wartet höchstens 15 Minuten | – |

Dazu sechs Code-Nodes (v2). Kein Postfach, keine Datenbank, keine Verbindung zu einer Warenwirtschaft.

## Einrichtung

1. **n8n 2.34.4.** Gemessen ist nur diese Version.
2. **Credentials:** Anthropic (API-Schlüssel) und Basic Auth für das Formular.
3. **Importieren:** neuen Workflow anlegen, *⋯ → Import from file…*, [`workflows/belegabgleich.json`](workflows/belegabgleich.json).
4. **Credentials zuordnen** in „Unterlagen hochladen“, „Claude fragen“ und „Claude Bezeichnungen“.
5. **Einstellungen** unter *⋯ → Settings*: „Save successful production executions“ auf „Do not save“ (die Laufdaten
   enthalten die Belege), „Save manual executions“ aus, Zeitzone „Europe/Berlin“. Der Import übernimmt Einstellungen nicht.
6. **Toleranzen und Bundesland** stehen oben im Code-Node „Abgleichen“ (`EINSTELLUNGEN`).
7. **Veröffentlichen.** Liegt n8n hinter einem Proxy mit eigener Anmeldung, brauchen `/form/<Pfad>` und `/form-waiting/*`
   eine Ausnahme (wie bei der Bestellerfassung).
8. **Probelauf** mit einer AB aus [`beispiele/`](beispiele/) und `beispiele/bestellungen.csv`: `abweichungen.csv` muss der
   Datei `<Beleg>-abweichungen.csv` daneben gleichen.

## Gemessen, nicht angenommen

**Testbestand:** 19 Bestellungen (67 Positionen) als Bestell-Export und 20 ABs von fünf erfundenen Lieferanten in fünf
Layouts – Tabelle (L1), Positionsblöcke mit ausgeschriebenem Datum (L2), Nadeldrucker mit Preis je 100 und gekürzten
Bezeichnungen (L3), Seitenleiste mit Wochentag am Datum (L4), zweisprachig mit Dezimalpunkt und ISO-Datum (L5). Vier ABs
sind Scans (gedreht, verrauscht, JPEG). Eingebaut sind 16 Abweichungen auf 15 ABs, eine AB mit fremder Bestell-Nr., fünf ABs
ohne Abweichung und fünf Randfälle knapp innerhalb der Toleranz. Erzeugt mit [`tests/testdaten/testdaten_erzeugen.py`](tests/testdaten/testdaten_erzeugen.py).

**Messung am 01.12.2026**, jede AB einmal über das Formular, Fassung `263ab844`, ausgewertet gegen
[`soll.csv`](beispiele/soll.csv) (nur AB-Zeilen) und [`randfaelle.csv`](beispiele/randfaelle.csv):

| Feld | Soll | gefunden | nur PRÜFEN | übersehen | Fehlalarme |
|---|---|---|---|---|---|
| preis | 4 | 4 | 0 | 0 | 0 |
| menge | 3 | 3 | 0 | 0 | 0 |
| termin | 4 | 4 | 0 | 0 | 0 |
| zahlungsziel | 2 | 2 | 0 | 0 | 0 |
| incoterm | 1 | 1 | 0 | 0 | 0 |
| position | 1 | 1 | 0 | 0 | 0 |
| bestell_nr | 1 | 1 | 0 | 0 | 0 |
| **zusammen** | **16** | **16** | **0** | **0** | **0** |

| | Soll | gefunden | Fehlalarme |
|---|---|---|---|
| je Layout L1 / L2 / L3 / L4 / L5 | 4 / 3 / 3 / 3 / 3 | 4 / 3 / 3 / 3 / 3 | 0 |
| Text-PDF (16 ABs) | 13 | 13 | 0 |
| Scan (4 ABs) | 3 | 3 | 0 |

- **Alle 16 mit Soll und Ist im Wortlaut der Soll-Liste**, auch 0,0340 → 0,0332 aus einem Preis je 100.
- **Randfälle:** keiner der fünf als Abweichung; vier stehen als `GLEICH` mit Vermerk („Preis +0,30 %, innerhalb der
  Toleranz“, „Termin 2 Arbeitstage später, innerhalb der Toleranz“ – zweimal über Feiertage), der fünfte (Preis −0,32 %)
  gehört zu einer Position, die wegen des Termins ohnehin abweicht.
- **Kein Abbruch:** Die Nachrechnung ging bei allen 20 ABs auf. Die zweite Claude-Anfrage war nicht nötig: Die einzigen
  abweichenden Bezeichnungen (drei) waren in L3 gekürzt und gingen als `HINWEIS` ohne Claude durch. In einem eigenen Rauchtest
  mit umformulierter Bezeichnung lief sie und urteilte „dieselbe Ausführung“.
- **Kosten** zu 2 $ / 10 $ je Million Token (Sonnet 5.5): zusammen 0,26 $, je AB 0,009–0,023 $ (Text im Mittel 0,011 $,
  Scan 0,021 $). **Dauer** je AB 5–9 s bis zur Datei.
- **Die Messtabelle** mit allen Gruppen: [`beispiele/messtabelle.md`](beispiele/messtabelle.md).

**Was diese Zahlen nicht sagen:** Testbelege und Workflow kommen aus derselben Hand – das Ergebnis gilt für diesen Bestand,
nicht für fremde Belege. Echte ABs haben Layouts, Abkürzungen und Scanqualitäten, die hier fehlen. Gemessen ist ein Lauf je
AB; Claude liest nicht jedes Mal gleich (in der [Bestellerfassung](../bestellerfassung/#gemessen-nicht-angenommen) gemessen).

## Testabdeckung

- **Kernlogik:** 74 Tests, ohne Abhängigkeiten, ohne npm:

  ```bash
  cd workflows/belegabgleich && node --test        # Node 22 oder neuer
  ```

  Jede Regel einzeln: Beträge exakt und Teilen ohne Rest, Rundung auf den Cent; Zuordnung bei vertauschten
  Positionsnummern und gleichem Preis an zwei Stellen, doppelte Artikelnummer, unklare Zuordnung; Nachrechnen mit
  Positionssumme, Nettosumme, Preis je 100 und Rabatt; Toleranzgrenzen genau auf der Grenze und knapp darüber; Feiertage
  Bayern und Bundesland als Parameter; Zahlungsziel und Incoterm; fremde Bestell-Nr.; leere AB; Preis fehlt; Einheit
  Stück/Stk/St/pcs. Dazu drei Tests, die aus der aufgezeichneten Erfassung eines echten Laufs genau dessen Excel-Zeilen und
  `abweichungen.csv` bauen. 34 Regeln, jede einzeln im Code ausgebaut (Mutation): jede macht mindestens einen Test rot.
- **In n8n:** die Messung oben (20 Läufe) und zwei Rauchtests mit einem eigenen Beleg (zweite Claude-Anfrage, ZIP auf der
  Abschlussseite).
- **Nicht in n8n gemessen:** der Abbruch bei einer Rechnung, die nicht aufgeht (nur im Kern und offline), eine kaputte
  zweite Antwort (nur offline), mehrseitige ABs, Rabatte (keine im Bestand).

## Grenzen

- **Ein Beleg je Lauf.** Mehrere ABs zu einer Bestellung (geänderte AB, Teil-AB) vergleicht er einzeln, ohne Bezug
  untereinander. Lieferscheine liest er nicht.
- **Scans nur als JPEG und nur das erste Bild** (Grenzen von `scan.js`, siehe [Bestellerfassung](../bestellerfassung/#grenzen)).
- **CSV nur in UTF-8**, Spalten wie im Bestell-Export; eine andere Warenwirtschaft braucht eine Umsetzung ihres Exports.
- **Toleranzen gelten für alle Lieferanten gleich**; je Lieferant verschiedene Toleranzen sind nicht gebaut.
- **Feiertage:** nach dem Stand 2026, ohne örtliche Feiertage (etwa Augsburger Friedensfest, Fronleichnam in Teilen
  Sachsens und Thüringens).
- **Kein Fehler-Workflow;** ein Abbruch steht nur in der Ausführungsliste von n8n.

## Dateien

```
workflows/   der Workflow, bereinigt (Credential-IDs und Webhook-IDs entfernt), nicht aktiv
kern/        acht Module, byte-gleich mit den Code-Nodes; WIEDERVERWENDET nennt die drei aus der Bestellerfassung
tests/       74 Tests (node --test), alle Werte erfunden; testdaten/ mit aufgezeichneten Erfassungen und
             testdaten_erzeugen.py - erzeugt den ganzen Testbestand (Pillow und Google Chrome nötig)
beispiele/   drei ABs (L1, L3 mit Preis je 100, L4 als Scan), bestellungen.csv, die echten Ausgaben je AB
             (<Beleg>-abgleich.xlsx, <Beleg>-abweichungen.csv), soll.csv, randfaelle.csv, messtabelle.md
```
