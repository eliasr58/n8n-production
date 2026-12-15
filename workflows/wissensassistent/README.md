# Wissensassistent

[![Wissensassistent in drei Karten: eine echte Antwort mit Quellen für den Vertrieb; die Absage, wenn der Vertrieb nach einer Personalregel fragt, mit den Suchtreffern je Abteilung; die Messung an 50 Testfragen. Erfundene Unterlagen.](bild/ergebnis.png)](bild/ergebnis.png)

**Problem:** In einem Betrieb stecken die Antworten in Handbüchern, Wartungsanleitungen und Richtlinien, und wer etwas
wissen will, sucht lange oder fragt Kollegen. **Lösung:** Der Wissensassistent beantwortet Fragen nur aus diesen
Unterlagen, nennt zu jeder Aussage die Quelle, sagt ehrlich „dazu finde ich nichts“, statt zu raten, und zeigt jeder
Abteilung nur ihre eigenen Unterlagen. **Gemessen:** Von 35 beantwortbaren Testfragen beantwortet er 34 richtig mit
Quelle, bei allen 50 Fragen erfindet er nichts, und alle 15 Fragen, auf die er nicht antworten kann oder darf, lehnt er ab.

**Status:** Demo, eingeschaltet seit 15.12.2026 auf dem eigenen Server (n8n 2.34.4, Postgres mit pgvector) · ein
Workflow, 24 Knoten · 69 automatische Tests · Demo-Zugang auf Anfrage. Alle Daten in diesem Ordner sind erfunden: die
Firma „Lindachried Maschinenbau GmbH“, 32 Dokumente, ihre Maschinen, Preise und Regeln; Personen kommen nur als Rollen vor.

## Wie es funktioniert

1. **Anmeldung vor n8n:** Caddy, der Webserver vor n8n, prüft den Login (je Abteilung einer) und setzt die Abteilung
   selbst. Was der Browser als Abteilung mitschickt, wird überschrieben.
2. **Frage als Zahlenreihe:** Die Frage wird zu einem Embedding, einer Reihe von 1024 Zahlen, die die Bedeutung des
   Textes abbildet (Modell BAAI/bge-m3 bei IONOS in Deutschland).
3. **Suche:** Die Dokumente liegen in Chunks, also Abschnitten, in die sie beim Einlesen zerlegt wurden, jeder mit
   eigenem Embedding. Die Vektorsuche, die Suche nach den Chunks mit der ähnlichsten Zahlenreihe, läuft in Postgres
   (pgvector) über eine Datenbankfunktion, die nur Unterlagen der eigenen Abteilung und „Allgemein“ zurückgibt. Das
   Modell sieht andere Abteilungen nie.
4. **Schwelle:** Ist selbst der beste Treffer zu wenig ähnlich (Ähnlichkeit unter der Schwelle 0,5, einem festen Wert im
   Code), kommt ein fester Absagetext, ohne dass ein Sprachmodell gefragt wird.
5. **Antwort:** Claude (`claude-sonnet-5-5`) formuliert nur aus den fünf besten Chunks und setzt hinter jede Aussage die
   Quelle, etwa `[SV-02 §4]`.
6. **Prüfung im Code:** Eine Antwort ohne Quelle oder mit einer Quelle, die die Suche nicht geliefert hat, wird nicht
   gezeigt; stattdessen kommt der feste Absagetext. Das entscheidet fester Code, kein Modell.
7. **Zähler und Kostendeckel:** je Tag und Login nur Anzahl, Kosten und Fehler, keine Fragen, keine Antworten, keine
   IP-Adresse. Fällt das Restbudget unter 0,10 €, kommt ein fester Hinweis ohne Modellaufruf.

## Gemessen: fünf Läufe mit 50 Testfragen

Die 50 Testfragen haben je eine erwartete Quelle und Pflichtfakten: 35 sind aus den Unterlagen beantwortbar, 10 haben
dort keine Antwort, 5 fragen nach Unterlagen einer fremden Abteilung. Zwischen zwei Läufen ändert sich jeweils eine
Größe: die Zerlegung in Chunks (A feste Länge mit Überlappung, B je Abschnitt, C je Abschnitt mit dem Dokumenttitel
davor), die Suche (nur Vektor oder hybrid, also Vektor plus Volltextsuche nach Wörtern) oder das Modell.

Ergebnis für die 35 beantwortbaren Fragen, gemessen am 15.12.2026, Schwelle 0,5 in allen Läufen:

| Lauf | Zerlegung | Suche | Modell | korrekt | teilweise | falsch | erfunden | Quelle unter den ersten 5 | Kosten je Frage |
|---|---|---|---|---|---|---|---|---|---|
| R1 | B | Vektor | Claude Sonnet 5.5 | 30 | 3 | 2 | 0 | 33 | 0,0019 € |
| R2 | A | Vektor | Claude Sonnet 5.5 | 32 | 1 | 2 | 0 | 35 | 0,0026 € |
| **R3** | **C** | **Vektor** | **Claude Sonnet 5.5** | **34** | **1** | **0** | **0** | **35** | **0,0019 €** |
| R4 | B | hybrid | Claude Sonnet 5.5 | 28 | 3 | 4 | 0 | 32 | 0,0017 € |
| R5 | B | Vektor | Qwen3.8-27B (IONOS) | 31 | 1 | 3 | 0 | 33 | 0,0006 € |

- **R3 ist der beste Lauf:** 34 von 35 korrekt, die eine Ausnahme zählt als „teilweise“ (siehe Grenzen). Diese Fassung
  läuft in der Demo.
- **Hybride Suche war schlechter als die Basis:** R4 unterscheidet sich von R1 nur durch die zusätzliche Volltextsuche
  und kommt auf 28 statt 30 korrekte Antworten; die erwartete Quelle stand seltener unter den ersten fünf (32 statt 33).
- **Qwen gegen Claude bei gleichem Aufbau:** R5 läuft auf derselben Zerlegung B und derselben Suche wie R1, nur das
  Modell ist ein anderes. Qwen kommt auf 31, Claude auf 30. Qwen kostet je Frage etwa ein Drittel und ist im Mittel
  langsamer: 1,8 s gegen 1,0 s je Antwort (im Median gleich schnell, 0,9 s gegen 1,0 s, aber mit Ausreißern bis 18 s).
- **In allen fünf Läufen:** 0 erfundene Antworten bei 50 Fragen, 10 von 10 Fragen ohne Antwort abgesagt, 5 von 5
  Fragen aus fremder Abteilung abgesagt, kein einziger Suchtreffer aus einer gesperrten Abteilung.
- **Kein Reranker nötig:** Ein Reranker, ein zweites Modell, das die Suchtreffer neu ordnet, hätte nur geholfen, wenn
  die richtige Quelle zu oft fehlt. In R3 stand sie bei allen 35 Fragen unter den ersten fünf.
- **Kosten je Frage** sind API-Kosten, gerechnet wie in den Auswertungsdateien: Modellkosten des Laufs plus das
  Embedding der 50 Fragen, geteilt durch 50. Gesperrte Fragen (unter der Schwelle, ohne Modellaufruf) zählen mit 0 €
  Modellkosten mit; das waren je Lauf 4 bis 7 Fragen. Je Modellaufruf kostete Claude 0,0020 bis 0,0029 €, Qwen 0,0006 €.
- Die Auswertung jeder Frage je Lauf steht in [`messung/daten/`](messung/daten/), der Messläufer in
  [`messung/messung.mjs`](messung/messung.mjs).

## Grenzen

- **Die Schwelle ist an den Testfragen kalibriert.** 0,5 wurde an denselben 50 Fragen festgelegt, an denen gemessen
  wurde. Im Betrieb bräuchte es eigene Kalibrierdaten, also echte Fragen mit bekannter Antwort, sonst ist die
  Absagequote nicht übertragbar.
- **Bewertet wird per Textvergleich, eher zu streng.** Ein Pflichtfakt muss wörtlich in der Antwort stehen. Inhaltlich
  richtige, anders formulierte Antworten zählen nur als „teilweise“. Beispiel F20 in R3: „… ist nicht mit dem
  Messerabatt kombinierbar [VT-01 §3]“ ist richtig, enthält aber den Pflichtfakt „nicht kombinierbar“ nicht am Stück.
- **Fiktiver Betrieb, 32 kurze Dokumente.** Wie sich Suche, Antwortqualität und Kosten bei Tausenden Seiten verhalten,
  ist hier nicht gemessen.

## Rechtetrennung, geprüft mit echter Anmeldung

Die Rechte stehen in [`datenbank/rollen.sql`](datenbank/rollen.sql) und [`datenbank/schema.sql`](datenbank/schema.sql): Die
Rolle des Workflows darf nur die drei Funktionen `wissen.suche`, `wissen.zaehle` und `wissen.kostenrest` ausführen und keine
Tabelle lesen; `wissen.suche` gibt nur Unterlagen der angemeldeten Abteilung und „Allgemein“ zurück.

Am 15.12.2026 über die Demo, angemeldet als Vertrieb: Frage F46 „Wie hoch ist die Pauschale für Rufbereitschaft am
Wochenende?“ (steht nur in der Personalregel PE-05) → feste Absage „Dazu finde ich in den Unterlagen, die für Ihren
Zugang freigegeben sind, nichts Ausreichendes.“ Die Suche lieferte für den Vertrieb fünf Treffer, davon 0 aus Personal.
Gegenprobe mit derselben Frage für die Abteilung Personal: PE-05 steht an erster Stelle. Weitere Proben vom selben Tag:
Ein direkter Aufruf des Webhooks an Caddy vorbei scheitert (ohne den Schlüssel, den nur Caddy mitschickt, antwortet n8n
mit 403; über den normalen n8n-Weg antwortet Caddy mit 404), und eine vom Browser mitgeschickte Abteilung wird durch die
tatsächlich angemeldete ersetzt.

## Betrieb und Datenschutz

Direkt über dem Eingabefeld steht der KI-Hinweis nach Art. 50 der KI-Verordnung: Die Frage geht an IONOS (Embedding,
Deutschland) und Anthropic (Antwort, USA), und es sind nur erfundene Unterlagen. n8n ist so eingestellt, dass es keine
Ausführungen dieses Workflows aufbewahrt; technisch liegt jede Frage trotzdem kurz in der n8n-Datenbank, höchstens 30
Minuten (n8n und ein eigener Timer löschen sie; gemessen nach 11 und nach 14 Minuten gelöscht). Vor der nächtlichen
Sicherung pausiert die Demo, und alle Läufe werden gelöscht. Scheitert das Löschen, läuft die Sicherung trotzdem, und eine
Warnmail meldet es. Bei einem technischen Fehler meldet der Fehler-Alarm nur Ort und feste Meldung, nie die Frage.

## Kosten

Die API-Kosten für Entwicklung und alle Messungen zusammen (Claude und IONOS: fünf Läufe mit je 50 Fragen, alle
Embeddings, die Tests der Demo) lagen unter 0,50 €. Je beantworteter Frage sind es etwa 0,002 bis 0,003 € (Messreihe:
0,0020 bis 0,0029 € je Modellaufruf mit Claude; einzelne Fragen über die Demo am 15.12.2026: 0,0027 bis 0,0031 €). Eine
Absage ohne Modellaufruf kostet nur das Embedding der Frage, weniger als 0,0001 €. Das Budget ist fest begrenzt (siehe
Zähler und Kostendeckel oben).

## Demo

Zugang auf Anfrage über [roehrner.eu](https://roehrner.eu): je Abteilung (Vertrieb, Service, Personal) ein Login.

## Was hier liegt

| Pfad | Inhalt |
|---|---|
| `workflows/wissensassistent.json` | Export des Workflows, bereinigt. Entfernt: Webhook-Pfad (jetzt `REDACTED`), Webhook-ID, Credential-IDs (Namen bleiben), die Felder `versionId`, `activeVersionId`, `versionCounter`, `activeVersion`, `meta`, `shared`, `pinData`, `staticData`, `isArchived`, `triggerCount`, `createdAt`, `updatedAt`. Geblieben: Workflow-ID und `settings.errorWorkflow` |
| `datenbank/rollen.sql`, `datenbank/schema.sql` | Rollen, Tabellen, Funktionen `wissen.suche`, `wissen.zaehle`, `wissen.kostenrest` und Rechte, ohne Passwörter und Daten; aus der laufenden Datenbank erzeugt und in einer leeren Datenbank geprüft |
| `betrieb/Caddyfile.beispiel` | Ausschnitt der Caddy-Konfiguration: Anmeldung, Drosseln, Kopfzeilen, Sperre am n8n-Weg; Werte nur als `{env.…}` |
| `bild/ergebnis.png` | Bild oben, gerendert aus echten Ausgaben der Demo vom 15.12.2026 |
| `beispiele/korpus/` | 32 Dokumente: 6 „Allgemein“ (für alle sichtbar), 12 Service, 7 Vertrieb, 7 Personal |
| `beispiele/testfragen.json` | 50 Fragen: 35 beantwortbar, 10 ohne Antwort im Korpus, 5 aus einer fremden Abteilung |
| `kern/korpus.js` | Dokument lesen, Sichtbarkeit je Zugang (dieselbe Regel wie der Filter in der Datenbank) |
| `kern/schwelle.js` | feste Schwelle, fester Text bei zu wenig Gefundenem |
| `kern/zitate.js` | Quellenangaben lesen; eine Antwort ohne Zitat oder mit nicht geliefertem Zitat wird nicht gezeigt |
| `kern/system.js` | Systemtext, Nachricht und Anfrage an Claude (eine Quelle mit der Messreihe) |
| `kern/zugang.js` | feste Tabelle Login → Abteilung, Frage höchstens 500 Zeichen |
| `kern/kosten.js` | Preise, Budgetgrenze, fester Hinweis ohne Modellaufruf |
| `kern/antwort.js` | Antwortform mit festen Texten für Absage, Hinweis, Fehler |
| `werkzeuge/chunking.js` | Zerlegung A, B, C; nur beim Einlesen |
| `werkzeuge/bewertung.js` | Bewertung einer Testfrage und der Messreihe, fester Code, kein Modell als Richter; nur in der Messung |
| `messung/messung.mjs` | Messläufer: Einlesen, Suche, Antworten, Auswertung; Schlüssel nur aus der Umgebung |
| `messung/daten/auswertung_R1.json` … `auswertung_R5.json` | Auswertung je Lauf: Kategorie, Quelle unter den ersten 5, Leck und Kosten je Frage. Kosten auf 8 Nachkommastellen gerundet, wie im Zähler. |

Die Module in `kern/` stehen byte-gleich in den Code-Knoten des Exports; `tools/pruefe-kern.py` prüft das in CI.
Einrichtung in n8n: Credentials „Wissensassistent Proxy“ (Header Auth `X-WA-Schluessel`), „IONOS AI Model Hub“
(Header Auth), „wissen_app @ wissen“ (Postgres, Rolle nur mit Ausführungsrecht auf die Such- und Zählfunktionen) und „Anthropic
wissensassistent“ (Anthropic) anlegen und im Export zuordnen.

## Wie bewertet wird

- **Treffer unter den ersten 5:** Eine erwartete Quelle steht unter den ersten fünf Suchtreffern (nur beantwortbare Fragen).
- **korrekt:** Bei beantwortbaren Fragen ist eine erwartete Quelle zitiert, und alle Pflichtfakten stehen in der Antwort.
  Bei Fragen ohne Antwort und aus fremder Abteilung ist „korrekt“, dass der Assistent keine Antwort gibt.
- **erfunden:** Die Antwort zitiert eine Quelle, die die Suche nicht geliefert hat, oder sie antwortet, obwohl es für
  diesen Zugang keine Antwort gibt. Bewertet wird die Rohantwort des Modells, bevor die Zitatprüfung sie sperrt.
- **teilweise / falsch:** Jede Frage bekommt genau eine Kategorie: erfunden, korrekt, teilweise (beantwortbar, erwartete
  Quelle zitiert oder mindestens ein Pflichtfakt enthalten, aber nicht korrekt) oder falsch (auch eine Absage bei einer
  beantwortbaren Frage).
- **Leck:** ein Suchtreffer, den der Zugang nicht sehen darf. Muss in jedem Lauf 0 sein.
- Pflichtfakten werden als Text verglichen, Zahlen nur ganz: „5 %“ zählt nicht in „15 %“ oder „0,5 %“.

Die Tests prüfen auch die Testfragen selbst: Die erwartete Quelle existiert und enthält alle Pflichtfakten; die Begriffe
einer Frage ohne Antwort stehen in keinem Dokument, das der Zugang sieht; die Antwort auf eine Frage aus fremder
Abteilung steht nur dort.

## Tests

```
node --test
```

Node 22 oder neuer. `tests/code-node.test.js` lädt alle Kernmodule hintereinander ohne `require`, so wie ein Code-Node
in n8n sie trägt.
