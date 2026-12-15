# Wissensassistent

**Status:** im Aufbau, noch kein Workflow in n8n · Stand 14.12.2026: erfundener Korpus, 50 Testfragen und die Kernlogik mit
Tests (`kern/`, `tests/`). Datenbank, Suche, Workflow, Export und Messreihe folgen. Alle Daten in diesem Ordner sind
erfunden: die Firma „Lindachried Maschinenbau GmbH“, ihre Maschinen, Preise und Regeln; Personen kommen nur als Rollen vor.

## Problem und für wen

In einem Maschinenbaubetrieb stecken Antworten in Handbüchern, Wartungsanleitungen, Garantiebedingungen und internen
Richtlinien. Der Wissensassistent beantwortet Fragen aus diesen Unterlagen, und zwar nur aus ihnen:

1. **Jede Antwort nennt ihre Quelle** (Dokument und Abschnitt, etwa `[SV-02 §4]`). Reicht das Gefundene nicht, sagt der
   Assistent das mit einem festen Text, statt zu raten. Die Schwelle dafür steht im Code (`kern/schwelle.js`), nicht im Prompt.
2. **Zugriffsrechte vor dem Modell:** Jedes Dokument gehört genau einer Abteilung. Die Abteilung kommt aus der Anmeldung
   (je Zugang genau eine), nie aus einem Eingabefeld. Gefiltert wird in SQL, bevor das Modell etwas sieht: Der Vertrieb
   bekommt keine Personaldokumente, auch nicht über eine geschickt gestellte Frage.
3. **Gemessen statt geschätzt:** 50 Testfragen mit erwarteter Quelle und Pflichtfakten; verglichen werden drei Arten der
   Zerlegung und Suche nur über Vektoren gegen Vektor plus Volltext.

## Was hier liegt

| Pfad | Inhalt |
|---|---|
| `beispiele/korpus/` | 32 Dokumente: 6 „Allgemein“ (für alle sichtbar), 12 Service, 7 Vertrieb, 7 Personal |
| `beispiele/testfragen.json` | 50 Fragen: 35 beantwortbar, 10 ohne Antwort im Korpus, 5 aus einer fremden Abteilung |
| `kern/korpus.js` | Dokument lesen, Sichtbarkeit je Zugang (dieselbe Regel wie der SQL-Filter) |
| `werkzeuge/chunking.js` | Zerlegung A (feste Länge mit Überlappung), B (je Abschnitt), C (je Abschnitt mit Titel davor); nur beim Einlesen |
| `kern/schwelle.js` | feste Schwelle, fester Text bei zu wenig Gefundenem |
| `kern/zitate.js` | Quellenangaben lesen; eine Antwort ohne Zitat oder mit nicht geliefertem Zitat wird nicht gezeigt |
| `kern/system.js` | Systemtext, Nachricht und Anfrage an Claude (eine Quelle mit der Messreihe) |
| `kern/zugang.js` | feste Tabelle Login → Abteilung, Frage höchstens 500 Zeichen |
| `kern/kosten.js` | Preise, Budgetgrenze, fester Hinweis ohne Modellaufruf |
| `kern/antwort.js` | Antwortform mit festen Texten für Absage, Hinweis, Fehler |
| `werkzeuge/bewertung.js` | Bewertung einer Testfrage und der Messreihe, fester Code, kein Modell als Richter; nur in der Messung |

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
