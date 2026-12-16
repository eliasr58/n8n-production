# Mahnlauf

[![Mahnlauf in drei Schritten: offene Rechnungen, Erinnerung aus fester Textvorlage, Bericht an den Betrieb. Erfundene Beispieldaten.](bild/ergebnis.png)](bild/ergebnis.png)

**Problem:** Viele kleine Betriebe schreiben ordentliche Rechnungen und fassen danach unregelmäßig oder gar nicht nach, weil der
Abgleich mit dem Konto lästig ist; eine Mahnung an jemanden, der längst gezahlt hat, kostet mehr Vertrauen als eine späte.\
**Lösung:** Der Mahnlauf gleicht jeden Werktag die offenen Rechnungen mit dem Kontoauszug ab und fasst stufenweise nach, Mahnungen
erst nach Freigabe; unmittelbar vor jeder Mail liest er den Zahlstand neu, und was er nicht sicher entscheiden kann, meldet er.\
**Gemessen:** 17 Testfälle liefen in n8n, mit Test-Kontoauszügen und echtem Versand über Gmail an ein Testpostfach; von 332 vorher
aufgeschriebenen Werten trafen 325 ein. Zwei Läufe im Abstand von 33 Millisekunden schickten genau eine Mail. 26 Sicherungen
wurden einzeln ausgeschaltet, und jede machte mindestens einen Test rot.

**Aufbau in n8n:**

[![Hauptlauf des Mahnlaufs im n8n-Editor: drei Auslöser, dann eine Kette bis zur Sammelmeldung.](bild/hauptlauf.png)](bild/hauptlauf.png)

## Problem und für wen

Viele kleine Betriebe schreiben ordentliche Rechnungen und fassen danach unregelmäßig oder gar nicht nach. Nicht aus
Nachlässigkeit, sondern weil der Abgleich lästig ist: Welche Rechnung ist wirklich offen, wer hat schon überwiesen, wer nur
einen Teil? Eine Mahnung an jemanden, der längst gezahlt hat, kostet mehr Vertrauen als eine zu spät verschickte.

Der Mahnlauf gleicht jeden Werktag die offenen Rechnungen mit dem letzten Kontoauszug ab und fasst stufenweise nach:
Zahlungserinnerung, 1. Mahnung, letzte Mahnung, danach Übergabe an den Betrieb. Die Erinnerung geht automatisch, Mahnungen erst
nach Freigabe, und unmittelbar vor jeder Mail wird der Zahlstand neu gelesen. Was er nicht sicher entscheiden kann — eine Zahlung
ohne Rechnungsnummer, eine Überzahlung, einen zu alten Kontoauszug —, meldet er, statt es zu entscheiden.

**Für wen er sich lohnt:** Betriebe mit etwa 10 bis 150 Ausgangsrechnungen im Monat, deren Rechnungsprogramm nicht selbst mahnt
oder das Konto nicht selbst abgleicht. Voraussetzung: Die Bank liefert den Kontoauszug als CSV oder CAMT.053, und jemand legt
ihn regelmäßig in einen Drive-Ordner.

**Für wen nicht:** Betriebe mit sehr wenigen Rechnungen (dafür reicht ein Kalendereintrag), Vorkasse- und Barbetriebe, und
Betriebe, deren Rechnungsprogramm schon mahnt und den Bankabgleich macht — dort wäre der Mahnlauf eine zweite Buchführung.

## Ablauf

```mermaid
flowchart TB
    Z["Zeitplan Mo–Fr 08:00<br/>Europe/Berlin"] --> E["Einstellungen lesen<br/>Modus, Stichtag, Grenzen"]
    E --> OP["Unterworkflow<br/>Offene Posten lesen<br/>Blätter und Spalten prüfen"]
    OP --> ZS["Unterworkflow<br/>Zahlstand lesen<br/>Drive → CSV/CAMT → Buch<br/>Zuordnung, Frische"]
    ZS --> D["Entscheiden je Rechnung<br/>Stufe, Sperre, Klärfall-Halt,<br/>Frische, Mengenbremse"]
    D --> HP["bezahlt bis jetzt und Status<br/>für alle Zeilen, ein Schreibvorgang"]
    HP --> V{"Vorgänge?"}
    V -- "je Rechnung" --> VS["Unterworkflow Versand<br/>neu lesen → neu entscheiden →<br/>Sperre in der Data Table →<br/>senden oder Entwurf → Nachprüfung"]
    VS --> P["Protokoll anhängen"]
    V -- "keine" --> P
    P --> M["Sammelmeldung an den Betrieb<br/>immer, auch ohne Vorgang"]
    D -. "Tabellenaufbau falsch" .-> F["Fehlerfänger<br/>genau ein Alarm je Fehler"]
    VS -. "Lauf bricht ab" .-> F
```

| Stufe | fällig, wenn | Standard | Wirkung |
|---|---|---|---|
| 1 Zahlungserinnerung | Fälligkeit + 7 Tage | automatisch | Mail an den Kunden |
| 2 1. Mahnung | Versand Stufe 1 + 14 Tage | Gmail-Entwurf | geht erst nach „Freigabe = ja“ im Blatt |
| 3 letzte Mahnung | Versand Stufe 2 + 14 Tage | Gmail-Entwurf | wie Stufe 2 |
| 4 Übergabe | Versand Stufe 3 + 14 Tage | nur Meldung | keine Mail an den Kunden, danach keine Automatik |

Höchstens eine Stufe je Rechnung und Lauf, keine wird übersprungen; eine Stufe gilt erst mit dem bestätigten Versand. Die
Rechnungs-PDF hängt auf Wunsch an (Link je Rechnung, höchstens 8 000 000 Byte).

**Die fünf Workflows:**

| Datei | Workflow | Aufgabe |
|---|---|---|
| `workflows/1-fehlerfaenger.json` | Mahnlauf – Fehlerfänger | `errorWorkflow` der anderen vier; Alarm per SMTP an die Meldeadresse |
| `workflows/2-offene-posten-lesen.json` | Mahnlauf – Offene Posten lesen | Blatt „Offene Posten“ lesen und prüfen, Vertrag `{quelle, stichtag}` |
| `workflows/3-zahlstand-lesen.json` | Mahnlauf – Zahlstand lesen | Kontoauszüge lesen, Buch „Zahlungseingänge“ fortschreiben, zuordnen |
| `workflows/4-versand.json` | Mahnlauf – Versand | eine Rechnung: neu entscheiden, sperren, senden oder Entwurf |
| `workflows/5-hauptlauf.json` | Mahnlauf – Hauptlauf | Zeitplan, Entscheidung, Mengenbremse, Protokoll, Sammelmeldung |

Die Logik steckt nicht in Ausdrücken, sondern in 14 JavaScript-Modulen unter [`kern/`](kern/). Die Code-Nodes tragen genau diese
Bytes (vor der Marke `// ==== Treiber, nicht Teil des Kerns …`), die Tests unter [`tests/`](tests/) prüfen dieselben Dateien.

## Stand

**Getestet mit n8n 2.34.4** (Testkatalog Version 1 im Modus `test`, Schattenbetrieb im Modus `trocken`, ein Lauf im Modus
`scharf`) · fünf Workflows, 129 Nodes · **Modus `scharf` ist im Export gesperrt**, bewusst, siehe
[Modi](#modi-trocken-test-scharf). Alle Daten in diesem Ordner sind erfunden: Betrieb „Tischlerei Beispiel GmbH“, Kunden,
Rechnungen, IBANs, Kontoauszüge. Der Mahnlauf läuft nicht im Kundenbetrieb.

## Sicherungen gegen falsche Mahnungen

Jede Sicherung steht im Kern an einer markierten Stelle (`// Sicherung …`). 26 davon wurden einzeln auskommentiert; jede
machte zwischen 1 und 10 Tests rot.

- **Frische des Kontoauszugs.** Ist der neueste lesbare Auszug älter als „Max. Alter“ (Standard 3 Tage, deckt Montag mit
  Freitagsauszug) oder fehlt er, geht **keine** Mail hinaus, auch keine Erinnerung — Alarm in der Sammelmeldung. Der Stand ist
  das Datum aus dem Inhalt, nie das Änderungsdatum der Datei.
- **Mengenbremse.** Würden mehr Mails fällig als „Höchstzahl Mails je Lauf“, wird nichts versendet. Das fängt den Fall, dass ein
  falsch gelesenes Datumsformat plötzlich alle Rechnungen überfällig macht.
- **Neu-Lesen vor jedem Versand.** Der Unterworkflow Versand liest Zeile, Buch, Textbausteine und Einstellungen frisch und
  entscheidet neu. Weicht das Ergebnis vom Plan am Laufbeginn ab — neue Zahlung, gesetzte Sperre —, wird nichts versendet.
- **Sperre gegen Doppelversand** in einer n8n Data Table (`mahnlauf-sperre`, legt der Hauptlauf selbst an): erst eine Zeile
  `reserviert` einfügen, dann lesen; nur die früheste Reservierung sendet. Die Reservierung eines abgebrochenen Laufs wird nie
  überschrieben: Der nächste Lauf sucht im Gesendet-Ordner und sendet nicht noch einmal.
- **Klärfall-Halt.** Eine Zahlung ohne Rechnungsnummer wird nie automatisch verbucht, auch wenn der Betrag genau passt. Jede
  Rechnung, die als Kandidat in Frage kommt, bekommt bis zur Klärung keine Mahnung — so wird niemand gemahnt, der ohne Nummer
  bezahlt hat.
- **Mahnsperre** (Spalte „Mahnsperre“) gewinnt immer, auch über einen freigegebenen Entwurf.
- **Freigabe verfällt,** wenn sich der Restbetrag seit dem Entwurf geändert hat: alter Entwurf gelöscht, neuer angelegt.
- **Feste Texte.** Jede Kundenmail kommt aus den Textbausteinen des Betriebs; jeder Platzhalter wird geprüft, ein unbekannter
  oder leerer sperrt die Mail. Jeder Betreff muss `{rechnungsnr}` tragen, sonst wird im ganzen Lauf nichts versendet. Kein
  Modell formuliert Text an Kunden.
- **Fail-closed beim Tabellenaufbau:** fehlt ein Blatt oder eine Spalte, bricht der Lauf vor jedem Versand ab und alarmiert.

## Modi: trocken, test, scharf

| Modus | Kundenmails | Sammelmeldung und Alarm | Blatt |
|---|---|---|---|
| `trocken` (Vorlage) | keine; die Sammelmeldung listet, was versendet worden wäre, Betreff mit „[TROCKEN – nichts versendet]“ | an die Meldeadresse | nur das Protokoll wird geschrieben |
| `test` | jede an den **Testempfänger**, im Code erzwungen; der „Stichtag (nur Test)“ ersetzt „heute“ | an die Meldeadresse | wie scharf |
| `scharf` | an die Kundenadresse der Zeile | an die Meldeadresse | wie beschrieben |

**Schattenbetrieb:** Vor dem Scharfschalten läuft der Mahnlauf einige Wochen im Modus `trocken` beim Betrieb mit. Jeden Morgen
kommt die Sammelmeldung mit der Liste dessen, was er versendet hätte; der Betrieb vergleicht sie mit seinem eigenen Stand.

**Modus `scharf` ist im Export gesperrt.** Der Knoten „Einstellungen prüfen“ im Hauptlauf wirft bei `scharf` mit „Modus scharf
ist in dieser Fassung gesperrt – vor dem Scharfschalten Schattenbetrieb im Modus trocken, dann diese Zeile entfernen“. Das ist
eine bewusste Grenze: Wer den Workflow importiert, entfernt diese eine Zeile erst nach dem Schattenbetrieb. Gemessen ist `scharf`
trotzdem: ein regulärer Lauf aus dem Zeitplan mit entfernter Sperrzeile, vier Kundenmails an Plus-Adressen einer
Testadresse (To-Kopf jeder Mail gleich der E-Mail ihrer Zeile, keine an eine andere Adresse), eine Sammelmeldung an die
Meldeadresse, danach wieder gesperrt.

## Einrichtung

1. **n8n 2.34.4.** Die Fehlerausgänge sind für genau diese Version gemessen (siehe unten); eine andere Version verlangt die
   Messung neu.
2. **Credentials** anlegen: Google Sheets OAuth2, Google Drive OAuth2, Gmail OAuth2 (das Konto, von dem die Kundenmails
   gehen) und SMTP (für Sammelmeldung und Alarm — über einen anderen Weg als Gmail, damit ein Gmail-Ausfall gemeldet wird).
3. **Tabelle:** [`vorlage/mahnlauf-vorlage.xlsx`](vorlage/mahnlauf-vorlage.xlsx) in Google Sheets importieren, Zeitzone
   „Europe/Berlin“ und Gebietsschema Deutschland einstellen. Blätter und Spaltennamen nicht ändern — der Workflow prüft sie.
4. **Einstellungen** ausfüllen (Blatt „Einstellungen“, Spalte B). Die Vorlage hat nur „Modus = trocken“; bewährte Werte:
   Intervalle 7/14/14/14, Zahlungsfrist 10, Freigabemodus `automatisch`/`Entwurf`/`Entwurf`/`Meldung`, Max. Alter 3,
   Rechnungsnummer-Muster `RE-\d{4}-\d{3,5}`, Mindestbetrag 5,00, Höchstzahl 20, Quelle `Sheet`, PDF anhängen `ja` oder `nein`.
   Dazu Absendername, Absenderadresse (das Gmail-Konto oder ein Alias dort), Meldeadresse, Firmenname, IBAN, Signatur, und die
   CSV-Zuordnung der eigenen Bank (Trennzeichen, Zeichensatz, Kopfzeile, Spaltennamen). [`beispiele/`](beispiele/) zeigt einen
   CSV-Auszug mit Vorspann und Soll/Haben-Spalte und CAMT.053 in `.001.02` und `.001.08`; die zweite CSV-Form, die der Parser
   kennt (ohne Vorspann, Betrag mit Vorzeichen), liegt unter [`tests/testdaten/csv/`](tests/testdaten/csv/).
5. **Textbausteine** schreiben: je Stufe 1–3 und Kundentyp B2B/B2C ein Betreff und ein Text. Platzhalter: `{kunde}`,
   `{rechnungsnr}`, `{rechnungsdatum}`, `{betrag}`, `{bezahlt}`, `{rest}`, `{frist_datum}`, `{firma}`, `{iban}`, `{signatur}`.
   Beispieltexte stehen in [`tests/testdaten/tabelle/testbetrieb.json`](tests/testdaten/tabelle/testbetrieb.json).
6. **Drive-Ordner** für die Kontoauszüge anlegen, seine ID in „Kontoauszug-Ordner“ eintragen.
7. **Importieren in dieser Reihenfolge:** `1-fehlerfaenger`, `2-offene-posten-lesen`, `3-zahlstand-lesen`, `4-versand`,
   `5-hauptlauf`. Je Datei einen neuen Workflow anlegen, oben rechts *⋯ → Import from file…* wählen; der Name kommt aus der
   Datei, gespeichert wird selbsttätig. Erst zum nächsten Workflow wechseln, wenn gespeichert ist.
8. **Credentials in den Knoten zuordnen.** Der Import übernimmt nur die SMTP-Zuordnung („Alarm senden“, „Sammelmeldung“), in
   den übrigen 27 Knoten ist sie leer — gleich, wie die Credentials heißen. Jeden dieser Knoten einmal öffnen: Gibt es für den
   Typ genau eine Credential, setzt n8n sie beim Öffnen selbst, sonst im Feld wählen. Solange ein Knoten keine hat, lässt sich
   der Workflow nicht veröffentlichen.
   - Fehlerfänger: „Einstellungen lesen“ (Sheets)
   - Offene Posten lesen: „Tabelle lesen“, „Werte lesen“ (Sheets)
   - Zahlstand lesen: „Tabelle lesen“, „Buch schreiben“ (Sheets); „Ordner lesen“, „Datei laden“ (Drive)
   - Versand: „Tabelle lesen“, „Zustand schreiben“ (Sheets); „PDF Metadaten“, „PDF laden“ (Drive); „Entwurf lesen“, „Alten
     Entwurf löschen“, „Gmail senden“, „Entwurf anlegen“, „drafts.send“, „Nachprüfung“, „Entwurf löschen“, „Gesendet suchen“,
     „Treffer lesen“, „Entwürfe suchen“, „Gefundenen Entwurf löschen“ (Gmail)
   - Hauptlauf: „Einstellungen lesen“, „Zustand lesen“, „Spalte A lesen“, „H und P schreiben“, „Protokoll anhängen“ (Sheets)
9. **Tabellen-ID** an **zwei** Stellen eintragen, wo `<GOOGLE_ID>` steht: Code-Knoten „Lauf vorbereiten“ im Hauptlauf und
   „Fehler lesen“ im Fehlerfänger (im Code-Editor mit Strg+F bzw. Cmd+F suchen und ersetzen).
10. **Zeitzone.** Der Import übernimmt die Workflow-Einstellungen nicht. In allen fünf unter *⋯ → Settings* „Timezone“ auf
    „Europe/Berlin“ stellen — der Zeitplan (Mo–Fr 08:00) richtet sich nach ihr, sonst gilt die Zeitzone der Instanz.
11. **Fehlerfänger veröffentlichen** (*Publish*), danach in den Workflows 2 bis 5 unter *⋯ → Settings → Error Workflow*
    „Mahnlauf – Fehlerfänger“ wählen. Vorher ist er dort ausgegraut: n8n 2.34.4 bietet nur einen veröffentlichten
    Fehler-Workflow an und startet auch nur einen solchen.
12. **Unterworkflows verweisen.** Die Knoten „Offene Posten lesen“, „Zahlstand lesen“ und „Versand“ im Hauptlauf tragen noch
    die Workflow-IDs meiner Instanz; der Editor zeigt dafür keine Warnung. Je Knoten bei *Workflow* von „By ID“ auf „From list“
    umstellen und den importierten Workflow wählen.
13. **Veröffentlichen:** die drei Unterworkflows, zuletzt den Hauptlauf — ab dann läuft sein Zeitplan. Die Unterworkflows liefen
    in allen Tests veröffentlicht.
14. **Schattenbetrieb** im Modus `trocken`, dann `test` mit der eigenen Adresse als Testempfänger, erst dann die Sperrzeile
    entfernen und `scharf`.

Gemessen auf einer leeren n8n 2.34.4: alle fünf nach diesen Schritten importiert und veröffentlicht, ohne
Fehlermeldung. Ein Probeaufruf aus einem zusätzlichen Workflow erreichte alle drei Unterworkflows über die neu gesetzten Verweise, und
der Fehler eines Unterworkflows startete den Fehlerfänger. Ohne verbundenes Google-Konto endet jeder Lauf am ersten
Google-Aufruf („Unable to sign without access token“).

**Optional: Healthchecks.** Der Mahnlauf meldet jeden Lauf per Sammelmeldung — aber wenn er gar nicht läuft (Instanz aus,
Workflow inaktiv), meldet niemand etwas. Wer das absichern will, hängt ans Ende des Hauptlaufs einen `httpRequest` auf eine
Healthchecks-Ping-URL (Never Error) und lässt Healthchecks alarmieren, wenn der Ping ausbleibt. Nicht Teil von Version 1.

## Im Betrieb

- **Freigabe:** Für eine wartende 1. oder letzte Mahnung setzt der Betrieb in „Offene Posten“ die Spalte „Freigabe“ auf `ja`.
  Der nächste Lauf prüft alles neu und schickt den Entwurf ab — so, wie er im Postfach steht, also auch mit Änderungen des
  Betriebs. Ein von Hand in Gmail gesendeter Entwurf wird erkannt und die Stufe mit dem Versanddatum nachgezogen.
- **Klärfälle** klärt der Betrieb im Blatt „Zahlungseingänge“, Spalte „manuelle Zuordnung“; der nächste Lauf verbucht sie.
- **„Versandstatus unklar“** entsteht, wenn ein Lauf mitten im Versand abbrach und die Mail auch im Gesendet-Ordner nicht zu
  finden ist. Der Mahnlauf sendet dann nie von selbst noch einmal. Der Betrieb prüft sein Postfach und trägt in „Offene
  Posten“, Spalte „Versandstatus klären“, `versendet` oder `nicht versendet` ein. Bei `versendet` zieht der nächste Lauf Stufe
  und Datum nach (Datum = Tag dieses Laufs, die Tabelle kennt kein Bearbeitungsdatum je Zelle); bei `nicht versendet` gibt er
  die Reservierung frei, und der Lauf danach entscheidet normal. In beiden Fällen leert er die Zelle und nennt die Klärung in der
  Sammelmeldung. Ein Wert ohne offene Reservierung ändert nichts, die Zeile wird dann nicht versendet und gemeldet.
- **Belastungen** (Lastschriften, Abbuchungen) zählen nicht und stehen nur im Protokoll. Storno und Rücklastschrift werden
  Klärfall.
- **Verarbeitete Auszüge dürfen archiviert werden.** Jede Buchung steht nach dem ersten Lauf im Blatt „Zahlungseingänge“ und
  zählt über ihren Buchungsschlüssel genau einmal. Im Ordner muss nur der jüngste Auszug bleiben, denn sein Stand ist die
  Frische.

## Quellen: Sheet und sevDesk

Der Hauptlauf kennt die Quelle nicht. Er ruft „Offene Posten lesen“ mit `{quelle, stichtag}` und „Zahlstand lesen“ mit
`{quelle, stichtag, posten, schreiben}`; welche Quelle dahinter steckt, bestimmt die Einstellung „Quelle“.

- **Sheet** — gebaut und getestet: offene Rechnungen im Blatt, Zahlstand aus den Kontoauszügen.
- **sevDesk** — vorbereitet, **nicht gebaut, nicht getestet.** Heute ergibt `Quelle = sevDesk` den Status
  `quelle_nicht_gebaut`, und es wird nichts gelesen. Gebaut kämen Rechnungen und Zahlstand aus dem Bankabgleich von sevDesk;
  Kontoauszug, Parser und Klärfälle entfielen. Vor dem Bau zu messen: API im Tarif, Felder für Brutto, gezahlt, Fälligkeit und
  Status, Herkunft der Kunden-E-Mail, und ob sevDesk selbst mahnt. Der Zustand des Mahnlaufs bliebe im Sheet; er schreibt nie
  nach sevDesk.

## Was er nicht tut

Kein Inkasso, kein gerichtliches Mahnverfahren, keine Mahngebühren, keine Verzugszinsen und keine Pauschale (Version 2), keine
Buchung in der Finanzbuchhaltung, keine Ratenvereinbarung, keine Bankanbindung (der Kontoauszug kommt als Datei), keine frei
formulierten Texte an Kunden, keine automatische Verbuchung einer unklaren Zahlung.

## Gemessen, nicht angenommen

Jeder dieser Punkte hat den Bau verändert. Gemessen auf n8n 2.34.4 an einer Kopie der Workflows, mit Laufnummern in meinen
Arbeitsbelegen.

- **Google Sheets verliert beim gleichzeitigen Anhängen Zeilen.** Zwei Unterläufe, 11–218 ms nacheinander, hängen je eine
  Zeile an dasselbe Blatt: Mit dem Standard-Anhängen des Sheets-Knotens ging in 10 von 10 Runden eine Zeile verloren, mit
  `useAppend` in 3 von 10. Die Sheets-API mit `INSERT_ROWS` verlor keine, verschob aber Zeilen nachträglich — ein Lauf, der
  zwischen zwei Einfügungen liest, hält sich für den ersten. **Deshalb liegt die Sperre in einer n8n Data Table** (10 von 10,
  `id` aufsteigend, beide Läufe einig). Das Blatt „Protokoll“ ist nur zum Lesen da.
- **Der `xml`-Knoten 1 verschluckt ein Item, wenn er `onError` trägt:** Die kaputte Datei landet weder auf Ausgang 0 noch 1,
  und der Lauf meldet `success`. Er läuft deshalb ohne `onError`; ein Code-Knoten davor prüft das XML und nennt im Fehler den
  Dateinamen, den der `xml`-Knoten nicht nennt.
- **Der `errorWorkflow` feuert auch für einen Unterlauf, dessen Fehler der Aufrufer abfängt.** Ein Wurf im Unterworkflow ist
  also immer ein Alarm. Unterworkflows werfen deshalb nur bei Unerwartetem und geben sonst einen Status zurück. Der Fehler des
  Aufrufers trägt die Laufnummer des Unterlaufs — daran erkennt der Fehlerfänger, dass schon gemeldet wurde, und schickt genau
  einen Alarm je Fehler.
- **Sheets-Zahlenformat:** Gelesen wird mit `UNFORMATTED_VALUE` und `SERIAL_NUMBER` — ein Datum kommt als Seriennummer, ein
  Betrag als Zahl, ein getipptes Text-Datum ist damit als ungültig erkennbar. Geschrieben wird `RAW`; eine leere Zeichenkette
  mit `RAW` entfernt dabei das Zahlenformat der Zelle, mit `USER_ENTERED` bleibt es.
- **`httpRequest` 4.5 bedient seinen Fehlerausgang nicht** (das Item liegt auf Ausgang 0). Alle 25 HTTP-Knoten laufen deshalb
  mit „Never Error“ und voller Antwort, der Folgeknoten prüft den Statuscode. `onError` tragen nur `emailSend` 2.1 und
  `googleDrive` 3 — beide gemessen bedient.
- **Der Gmail-Knoten 2.2 setzt den Absendernamen ohne Anführungszeichen:** Aus „Tischlerei Beispiel GmbH (Test)“ wurde im
  Gesendet-Ordner „Tischlerei Beispiel GmbH“, der Klammerteil galt als Kommentar. Einen Entwurf senden kann der Knoten nicht.
  Die Kundenmail ist deshalb eine eigene MIME-Nachricht (`kern/mime.js`, RFC 2047 für Umlaute), gesendet per `messages.send`
  bzw. `drafts.send`.
- **PDF-Anhang:** `messages.send` nahm PDFs mit 3, 5, 7 und 10 MB an (JSON-Rumpf bis 18 246 474 Byte); eine Obergrenze war bis
  10 MB nicht zu finden. Die Grenze im Versand liegt mit Abstand bei 8 000 000 Byte.
- **`n8n execute` (CLI) lädt das Data-Table-Modul nicht** und startet keinen Workflow, dessen einziger Trigger ein Zeitplan
  ist. Alles mit Sperre wurde deshalb in kurzen Veröffentlichungsfenstern über Zeitplan- oder Aufruf-Trigger getestet.

## Testabdeckung

- **Kernlogik:** 225 Tests, ohne Abhängigkeiten, ohne npm:

  ```bash
  cd workflows/mahnlauf && node --test        # Node 20 oder neuer; gemessen mit Node 24
  ```

  Dazu 26 Sicherungen, jede einzeln auskommentiert (Mutation): jede macht 1 bis 10 Tests rot.
- **In n8n, Testkatalog Version 1 — 17 Fälle** im Modus `test` mit eigener Test-Tabelle, Test-Postfach und Test-Kontoauszügen:
  pünktlich bezahlt, Teilzahlung, Überzahlung, Zahlung ohne Rechnungsnummer, zwei gleiche Beträge, Mahnsperre, Auszug zu alt,
  doppelter Lauf (nacheinander und binnen 33 ms gleichzeitig: genau eine Mail), Zahlung zwischen Entwurf und Versand, kaputte
  CSV, leeres und falsch aufgebautes Blatt, CAMT-Sammelbuchung, ganze Stufenfolge über reguläre Läufe aus dem Zeitplan,
  unbekannter Platzhalter, von Hand gesendeter Entwurf, Mengenbremse, erzwungener Testempfänger. Jede Vorhersage stand vor dem
  Lauf fest; getroffen wurden 325 von 332 verglichenen Größen (die übrigen: ein Simulator, der zwei gleichzeitige Läufe
  nacheinander rechnete, und zwei Textdetails).
- **Danach** die letzten Änderungen (Meldungen an die Meldeadresse, Belastungen ins Protokoll, „Versandstatus klären“) in einem
  eigenen Fenster: 7 Mails, jede wie vorhergesagt. Und der eine Lauf im Modus `scharf` (siehe Modi).
- Nicht in n8n gemessen, nur im Kern getestet: PDF-Laden scheitert nach der Sperre, HTTP 4xx/5xx beim Senden, Alarm an die
  Absenderadresse bei ungültiger Meldeadresse, `entwurf_klaeren` mit gefundenem Entwurf (Entwurfssuche nach einem abgebrochenen
  Lauf).
- Ungemessen: der Fehlerausgang von `dataTable` 1.1; der `errorWorkflow` bei einem manuellen Lauf eines Workflows mit eigener
  Einstellung (gemessen nur: ein `integrated`-Unterlauf eines manuellen Aufrufers löst ihn aus).

## Grenzen und Ausblick

- **Version 2:** Verzugsbeginn, Verzugszinsen und die 40-€-Pauschale (B2B) mit einer Basiszins-Tabelle im Einstellungsblatt und
  Alarm, wenn sie veraltet ist; die Spalte „Verzugshinweis auf Rechnung“ ist dafür schon da. Kandidat: ein KI-Vorschlag für
  Klärfälle, nur in der internen Meldung, nie verbuchend.
- Zwei vollkommen gleiche Buchungen am selben Tag in unterschiedlich geschnittenen CSV-Dateien kann nur eine Bankreferenz
  trennen.
- Kein Healthchecks-Ping (siehe Einrichtung).
- **Auftragsverarbeitung, zwei Fälle.** Kundennamen, Adressen und Beträge liegen in Google Sheets, Drive und Gmail.
  - *Betrieb durch Röhrner Automation* (n8n und Google Workspace von Röhrner Automation): Der Betrieb schließt einen
    Auftragsverarbeitungsvertrag nach Art. 28 DSGVO mit Röhrner Automation; Google ist Unterauftragsverarbeiter, das Cloud Data
    Processing Addendum von Google ist Bestandteil des Workspace-Vertrags.
  - *Eigenbetrieb durch den Betrieb* (eigene n8n-Instanz, eigene Konten): Das Data Processing Addendum kommt mit dem eigenen
    Workspace-Vertrag; die Drittlandübermittlung (Art. 44 ff. DSGVO) prüft der Betrieb selbst.
  - In beiden Fällen ergänzt der Betrieb seine Datenschutzhinweise um den Mahnlauf.
  - Geprüft für diese Fassung; Arbeitsstand, keine Rechtsberatung.

## Keine Rechtsberatung

Der Mahnlauf versendet feste Texte nach festen Fristen. Auch eine Zahlungserinnerung kann rechtliche Wirkung haben. Welche
Fristen, Texte und Stufen im eigenen Betrieb richtig sind, gehört vor dem Einsatz mit einer Rechtsberatung geklärt. Diese
Beschreibung ist Arbeitsstand, nicht anwaltlich geprüft.

## Verweise im Code

Kommentare in `kern/`, `tests/` und in den Code-Nodes der Exporte verweisen mit „BAUPLAN …“ auf Abschnitte und mit
„Baustein …“ auf Bauschritte des internen Bauplans. Der Bauplan ist nicht veröffentlicht; was die Kürzel regeln:

| Kürzel | Regelt |
|---|---|
| BAUPLAN b | Datenmodell: Blätter „Offene Posten“ und „Einstellungen“, die weiteren Blätter, ihre Spalten |
| BAUPLAN c | Stufen: Erinnerung, 1. Mahnung, letzte Mahnung, Übergabe, mit Intervallen und Zahlungsfrist |
| BAUPLAN d | Zahlungsabgleich: Eingang der Auszüge, CSV- und CAMT.053-Parser, Zuordnung zu Rechnungen |
| BAUPLAN e | Sicherungen gegen falsche Mahnungen: Blattprüfung, Frische des Auszugs, Mengenbremse |
| BAUPLAN e 6 | Prüfungen je Versand unmittelbar davor: Zeile neu lesen, Rest neu summieren, Mahnsperre und Klärfall-Halt, Mindestbetrag, Idempotenzsperre in der Data Table |
| BAUPLAN g | zweite Datenquelle sevDesk: vorbereitet, nicht gebaut |
| BAUPLAN h | Alarmweg: Fehler-Workflow, Sammelmeldung, Alarm an die Meldeadresse |
| BAUPLAN j | Testdaten: alle Werte erfunden |
| Baustein 1 | Vormessung der Fehlerausgänge je Node-Typ vor dem Bau |
| Baustein 3 | Tabellenvorlage, Einstellungen, Textbausteine, Testdaten |
| Baustein 4 | Unterworkflow „Offene Posten lesen“ |
| Baustein 5 | Unterworkflow „Zahlstand lesen“: Auszüge aus Drive, Parser, Buch „Zahlungseingänge“, Summen, Frische |
| Baustein 6 | Hauptlauf: Entscheidung, Mengenbremse, Protokoll, Modus `trocken` |
| Baustein 7 | Versand: Neu-Lesen, Sperre, Reservierung, Senden oder Entwurf, Nachprüfung im Gesendet-Ordner |
| Baustein 8 | Alarmweg: Sammelmeldung, `errorWorkflow` |
| Baustein 9 | Testkatalog Version 1 in n8n |
| Baustein 10 | Export, Bereinigung, README |

## Dateien

```
workflows/   die fünf Workflows, bereinigt (Credential-IDs, Tabellen-ID entfernt), Importreihenfolge 1 bis 5
kern/        14 Module, byte-gleich mit den Code-Nodes
tests/       225 Tests (node --test) und erfundene Testdaten: Kontoauszüge CSV und CAMT, Test-Tabelle
vorlage/     leere Tabellenvorlage, Modus trocken
beispiele/   ein CSV-Auszug mit Vorspann und Soll/Haben-Spalte, CAMT.053 .001.02 und .001.08
```
