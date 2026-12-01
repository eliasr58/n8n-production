# Wie ich arbeite


Claude ist bei mir kein Beiwerk, sondern die Art, wie ich baue: **Claude Code** für Server- und Frontend-Arbeit, **MCP** für
Werkzeugzugriff aus dem Modell heraus, die **Anthropic-API** direkt in n8n.

- **Messen statt annehmen.** Der Ist-Zustand kommt vom Server und aus der laufenden Instanz, nie aus der eigenen Doku.
- **Ein Nachweis je Änderung.** Jede Korrektur endet mit einer Messung, die ohne die Änderung fehlgeschlagen wäre. Ein
  Alarm, der nie ausgelöst wurde, gilt als Vermutung. Deshalb werden Fehlerfälle echt erzwungen, an einer Kopie des
  Workflows.
- **Korrektheitsbedingungen je Node-Typ.** In n8n 2.34.4 meldet ein Lauf mit `onError: continueErrorOutput` immer
  `success`, und der Fehler-Workflow feuert nicht. Ob das Fehler-Item auf dem Fehlerausgang landet, hängt vom Node-Typ und
  seiner Version ab. Gemessen am 24.09.2026: **`postgres` 2.5 und `emailSend` 2.1 bedienen den Fehlerausgang,
  `httpRequest` 4.5 nicht**; dort liegt das Item auf dem regulären Ausgang, und ein Alarm am Fehlerausgang läuft nie. Jeder
  andere Typ wird vor Verwendung gemessen. Die Herleitung steht in der
  [Case-Study](case-study-kontaktformular.md#9--der-fehlerausgang-bekommt-eine-stimme).
- **Dem Modell wird nicht geglaubt, sondern geprüft.** Im [Posteingang](../workflows/posteingang/) gilt ein Urteil des Modells
  nur für eine Mail, die tatsächlich gelesen wurde, und Aktion und Kategorie müssen aus einer festen Liste stammen; sonst bleibt
  die Mail im Posteingang bzw. wird *Sonstiges*. Unbrauchbares JSON fällt auf dieselbe Regel zurück, und wo das Modell
  unsicher ist, passiert nichts.
- **Gleichzeitigkeit wird gemessen, nicht vermutet.** Für die Sperre gegen doppelte Mahnungen habe ich zwei Läufe im
  Abstand von Millisekunden gegeneinander antreten lassen: Das Anhängen an ein Google Sheet verlor in 10 von 10 Runden eine
  Zeile, eine n8n Data Table in keiner. Dort liegt die Sperre jetzt. Ebenso gemessen: Der `xml`-Knoten verschluckt mit
  `onError` ein fehlerhaftes Item still, und der Fehler-Workflow feuert auch für einen Unterlauf, dessen Fehler der Aufrufer
  abfängt. Beides steht mit den Folgen im [Mahnlauf](../workflows/mahnlauf/#gemessen-nicht-angenommen).
- **Regeln aus Fehlern.** Aus jedem Fehlschlag wird eine Arbeitsregel, die das Modell als Kontext mitbekommt.

Ein Modell beschleunigt das Bauen, aber es ersetzt die Abnahme nicht.

## Was hier nicht steht

- **Acht Workflows, einer davon produktiv.** Zwei sind abgeschaltet; beide stehen als Arbeitsproben hier, weil ihre Bauweise
  unabhängig davon trägt, ob sie gerade laufen. Drei sind fertig getestete Portfolio-Projekte, Mahnlauf, Wartungserinnerung
  und Bewertungsantworten; keines läuft bei einem Betrieb. Die Bestellerfassung läuft als Demo hinter einem Passwort, der
  Belegabgleich ist eine gemessene Demo, nicht aktiv. Das ist kein Betrieb mit Dutzenden Workflows.
- **Die Betriebsdateien sind der Stand des letzten Abgleichs** (24.11.2026, über
  [`server-artefakte-holen.sh`](../betrieb/tools/server-artefakte-holen.sh)). Was am Server läuft, entscheidet der Server, nicht
  dieses Repository.
- **Ein Webhook war anfangs offen.** Ein inzwischen gelöschter Workflow nahm Anfragen ohne Authentifizierung an und ließ über
  den Request-Body einen Modellaufruf erzwingen; aufgefallen ist das erst beim Veröffentlichen hier.
- **Zugangsdaten, Server-Adresse, Ping-URLs und Webhook-Pfade** sind entfernt oder durch Platzhalter ersetzt; ein Import
  läuft deshalb nicht ohne eigene Credentials.
- **Python** setze ich für Skripte und Datenaufbereitung ein, nicht für produktive Services.
- **Offene Punkte** stehen je Workflow unter „Grenzen“ und in der
  [Case-Study](case-study-kontaktformular.md#10--was-offen-ist). Ein Portfolio ohne offene Punkte ist entweder gelogen
  oder unbenutzt.
