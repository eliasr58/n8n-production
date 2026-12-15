#!/usr/bin/env python3
# Wissensassistent, Werkzeug: ein PDF (Layout von pdf_erzeugen.py) zurueck in das Korpusformat (Markdown mit Kopf).
#
#   .venv/bin/python3 werkzeuge/pdf_lesen.py <datei.pdf>     -> Markdown auf stdout (UTF-8)
#
# Laeuft nicht im Workflow, nur lokal, ohne Netz; liest nur das PDF, mit pdfplumber (Version in requirements-pdf.txt).
# Rekonstruktion:
#   - Kopf- und Fusszeilen: alles in den oberen und unteren 7 % jeder Seite faellt weg (Firmenzeile, Seitenzahl)
#   - Titel: die erste fette Zeile mit mindestens 14 pt (umbrochene Folgezeilen gleicher Groesse gehoeren dazu)
#   - Kopffelder: aus der Metazeile vor dem Titel ("Dokument SV-30 · Abteilung Service · Fassung 4 · Stand ... ·
#     erfunden: ..."), Teile getrennt durch " · "; unbekannte Teile "schluessel: wert" werden uebernommen
#   - Abschnitt: fette Zeile "<Nr> <Titel>" kleiner als der Titel; fette Folgezeilen gleicher Groesse gehoeren dazu
#   - Absatz: Zeilen mit normalem Zeilenabstand werden mit Leerzeichen verbunden; groesserer Abstand, Tabelle oder
#     Ueberschrift trennen. Ueber einen Seitenwechsel laeuft ein Absatz weiter, wenn seine letzte Zeile nicht mit
#     . ! ? : … endet (pdf_erzeugen.py bricht Absaetze nur, wenn sie laenger als eine Seite sind).
#   - Tabelle: pdfplumber-Tabellenerkennung (Gitterlinien), als Markdown-Tabelle an ihrer Stelle; eine Tabelle, die eine
#     Seite beendet und auf der naechsten oben weitergeht (gleiche Spaltenzahl, gleiche Kopfzeile oder gleiche
#     Spaltengrenzen), wird zusammengefuehrt, die wiederholte Kopfzeile faellt weg. Zeilenumbrueche in Zellen -> Leerzeichen.
# Nicht erkennbares Dokument (keine Metazeile, kein Titel, keine Abschnitte) -> Fehler, nie geraten.
#   - Tabelle ohne erkennbare Zellgrenzen (seit 15.12.2026, Sitzung D, Entscheidung 20:45 Nr. 4): Liegen auf einer Seite waagrechte
#     Linien an mindestens LINIEN_MIN verschiedenen Hoehen ausserhalb jeder erkannten Tabelle (etwa Zeilenlinien ohne senkrechte
#     Linien), wird das Dokument mit Fehler abgelehnt, statt die Tabelle als Fliesstext zu lesen (dabei ginge die Zuordnung der
#     Zellen zu Zeilen verloren). Eine einzelne Trennlinie bleibt erlaubt. Tabellen ganz ohne Linien erkennt der Leser nicht.
# Fehler -> Meldung auf stderr, Exit 1 (Aufruf falsch: Exit 2).

import re
import sys
from collections import Counter

import pdfplumber

RAND_ANTEIL = 0.07
TITEL_MIN_PT = 14
KOPF_REIHE = ['id', 'titel', 'abteilung', 'fassung', 'stand', 'erfunden']
META_LABEL = {'Dokument': 'id', 'Abteilung': 'abteilung', 'Fassung': 'fassung', 'Stand': 'stand'}
META_TRENNER = ' · '
FETT = re.compile(r'bold|black|heavy|semibold|demibold|bd$', re.I)
SATZENDE = re.compile(r'[.!?:…]["“”»)\]]*$')
NR = re.compile(r'^(\d+)\s+(\S.*)$')
LINIEN_MIN = 2      # verschiedene Hoehen freier waagrechter Linien je Seite, ab denen eine Tabelle ohne Zellgrenzen vorliegt
LINIEN_ABSTAND = 2  # Linien naeher als 2 pt gelten als eine (Ober- und Unterkante einer duennen Linie)


class Fehler(Exception):
    pass


def ist_fett(fontname):
    return bool(FETT.search(str(fontname).split('+', 1)[-1]))


def normal(text):
    return ' '.join(str(text or '').split())


# --- Seiten in Elemente zerlegen: Textzeilen und Tabellen in Lesereihenfolge ----------------------------------------

def zeilen_und_tabellen(seite, nr):
    hoehe = seite.height
    tabellen = seite.find_tables()
    boxen = [t.bbox for t in tabellen]

    def in_tabelle(o):
        cx, cy = (o['x0'] + o['x1']) / 2, (o['top'] + o['bottom']) / 2
        return any(b[0] <= cx <= b[2] and b[1] <= cy <= b[3] for b in boxen)

    frei = sorted(e['top'] for e in seite.edges if e['orientation'] == 'h' and hoehe * RAND_ANTEIL <= e['top'] <= hoehe * (1 - RAND_ANTEIL)
                  and not any(b[0] - 1 <= e['x0'] and e['x1'] <= b[2] + 1 and b[1] - 1 <= e['top'] <= b[3] + 1 for b in boxen))
    hoehen = [y for i, y in enumerate(frei) if i == 0 or y - frei[i - 1] >= LINIEN_ABSTAND]
    if len(hoehen) >= LINIEN_MIN:
        raise Fehler('Seite %d: Tabelle ohne erkennbare Zellgrenzen (waagrechte Linien an %d Stellen, keine Zellen erkannt); '
                     'nicht gelesen, statt sie als Fliesstext zu uebernehmen' % (nr + 1, len(hoehen)))

    rest = seite.filter(lambda o: o.get('object_type') != 'char' or not in_tabelle(o))
    elemente = []
    for z in rest.extract_text_lines(return_chars=True, strip=True):
        if z['bottom'] < hoehe * RAND_ANTEIL or z['top'] > hoehe * (1 - RAND_ANTEIL):
            continue  # Kopf- oder Fusszeile
        zeichen = [c for c in z['chars'] if c['text'].strip()]
        text = normal(z['text'])
        if not zeichen or not text:
            continue
        groesse = Counter(round(c['size'], 1) for c in zeichen).most_common(1)[0][0]
        fett = sum(1 for c in zeichen if ist_fett(c['fontname'])) * 2 > len(zeichen)
        elemente.append({'art': 'zeile', 'seite': nr, 'top': z['top'], 'text': text, 'groesse': groesse, 'fett': fett})
    for t in tabellen:
        if t.bbox[3] < hoehe * RAND_ANTEIL or t.bbox[1] > hoehe * (1 - RAND_ANTEIL):
            continue
        reihen = [[normal(c) for c in r] for r in t.extract()]
        reihen = [r for r in reihen if any(r)]
        if not reihen:
            continue
        grenzen = sorted({round(c[0], 0) for c in t.cells} | {round(c[2], 0) for c in t.cells})
        elemente.append({'art': 'tabelle', 'seite': nr, 'top': t.bbox[1], 'reihen': reihen, 'grenzen': grenzen})
    elemente.sort(key=lambda e: e['top'])
    return elemente


# --- Kopffelder aus der Metazeile -------------------------------------------------------------------------------------

def lies_meta(text):
    kopf = {}
    for teil in text.split(META_TRENNER):
        teil = teil.strip()
        wort, _, rest = teil.partition(' ')
        if wort in META_LABEL and rest:
            kopf[META_LABEL[wort]] = rest.strip()
            continue
        m = re.match(r'^([a-z_]+):\s*(.*)$', teil)
        if not m:
            raise Fehler('Metazeile: Teil unlesbar: ' + teil)
        kopf[m.group(1)] = m.group(2).strip()
    if not kopf.get('id'):
        raise Fehler('Metazeile ohne "Dokument <ID>": ' + text)
    return kopf


# --- Dokument zusammensetzen ------------------------------------------------------------------------------------------

def markdown_tabelle(reihen):
    zelle = lambda c: c.replace('|', '\\|')  # noqa: E731
    aus = ['| ' + ' | '.join(zelle(c) for c in reihen[0]) + ' |', '|' + '---|' * len(reihen[0])]
    aus += ['| ' + ' | '.join(zelle(c) for c in r) + ' |' for r in reihen[1:]]
    return '\n'.join(aus)


def zeilenabstand(elemente):
    """Haeufigster Abstand zweier aufeinanderfolgender Textzeilen derselben Seite (Abstand innerhalb eines Absatzes)."""
    abstaende = Counter()
    for a, b in zip(elemente, elemente[1:]):
        if a['art'] == b['art'] == 'zeile' and a['seite'] == b['seite'] and not a['fett'] and not b['fett']:
            d = round(b['top'] - a['top'], 1)
            if 0 < d < 3 * a['groesse']:
                abstaende[d] += 1
    return abstaende.most_common(1)[0][0] if abstaende else None


def lies(pfad):
    with pdfplumber.open(pfad) as pdf:
        elemente = []
        for nr, seite in enumerate(pdf.pages):
            elemente += zeilen_und_tabellen(seite, nr)

    t0 = next((i for i, e in enumerate(elemente)
               if e['art'] == 'zeile' and e['fett'] and e['groesse'] >= TITEL_MIN_PT), None)
    if t0 is None:
        raise Fehler('kein Titel gefunden (fette Zeile ab %d pt)' % TITEL_MIN_PT)
    meta = [e for e in elemente[:t0] if e['art'] == 'zeile']
    if not meta:
        raise Fehler('keine Metazeile vor dem Titel')
    kopf = lies_meta(' '.join(e['text'] for e in meta))

    titel_groesse = elemente[t0]['groesse']
    titel = [elemente[t0]['text']]
    i = t0 + 1
    while (i < len(elemente) and elemente[i]['art'] == 'zeile' and elemente[i]['fett']
           and abs(elemente[i]['groesse'] - titel_groesse) < 0.5):
        titel.append(elemente[i]['text'])
        i += 1
    kopf['titel'] = ' '.join(titel)

    rumpf = elemente[i:]
    abstand = zeilenabstand(rumpf)
    vorspann = []                 # Bloecke vor dem ersten Abschnitt
    abschnitte = []               # {'nr', 'titel', 'bloecke'}
    bloecke = vorspann            # Bloecke des laufenden Abschnitts: ['absatz', [zeilen]] | ['tabelle', reihen, element]
    vorher = None                 # voriges Element
    h_groesse = None
    for e in rumpf:
        neue_seite = vorher is not None and e['seite'] != vorher['seite']
        if e['art'] == 'tabelle':
            letzt = bloecke[-1] if bloecke else None
            v = letzt[2] if letzt and letzt[0] == 'tabelle' else None
            if (v is not None and vorher is v and e['seite'] == v['seite'] + 1
                    and len(e['reihen'][0]) == len(letzt[1][0])):
                if e['reihen'][0] == letzt[1][0]:
                    letzt[1].extend(e['reihen'][1:])      # wiederholte Kopfzeile weg
                    letzt[2] = e
                elif e['grenzen'] == v['grenzen']:
                    letzt[1].extend(e['reihen'])          # Fortsetzung ohne wiederholten Kopf
                    letzt[2] = e
                else:
                    bloecke.append(['tabelle', [list(r) for r in e['reihen']], e])
            else:
                bloecke.append(['tabelle', [list(r) for r in e['reihen']], e])
        elif e['fett'] and e['groesse'] < titel_groesse - 0.5 and NR.match(e['text']):
            m = NR.match(e['text'])
            bloecke = []
            abschnitte.append({'nr': m.group(1), 'titel': m.group(2), 'bloecke': bloecke})
            h_groesse = e['groesse']
        elif (e['fett'] and vorher is not None and vorher['art'] == 'zeile' and vorher['fett'] and not neue_seite
              and abschnitte and not bloecke and h_groesse is not None and abs(e['groesse'] - h_groesse) < 0.5):
            abschnitte[-1]['titel'] += ' ' + e['text']    # umbrochene Ueberschrift
        else:
            letzt = bloecke[-1] if bloecke else None
            weiter = letzt is not None and letzt[0] == 'absatz' and vorher is not None and vorher['art'] == 'zeile'
            if weiter and neue_seite:
                weiter = not SATZENDE.search(letzt[1][-1])
            elif weiter:
                d = e['top'] - vorher['top']
                weiter = abstand is not None and d <= abstand * 1.25
            if weiter:
                letzt[1].append(e['text'])
            else:
                bloecke.append(['absatz', [e['text']]])
        vorher = e

    if not abschnitte:
        raise Fehler('keine Abschnitte gefunden (fette Zeile "<Nr> <Titel>")')

    aus = ['---']
    for k in KOPF_REIHE + [k for k in kopf if k not in KOPF_REIHE]:
        if k in kopf:
            aus.append(k + ': ' + kopf[k])
    aus += ['---', '', '# ' + kopf['titel'], '']

    def bloecke_aus(bl):
        for b in bl:
            aus.append(' '.join(b[1]) if b[0] == 'absatz' else markdown_tabelle(b[1]))
            aus.append('')

    bloecke_aus(vorspann)
    for a in abschnitte:
        aus += ['## ' + a['nr'] + ' ' + a['titel'], '']
        bloecke_aus(a['bloecke'])
    return '\n'.join(aus).rstrip('\n') + '\n'


def main(argv):
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8', errors='backslashreplace')
    if len(argv) != 2:
        sys.stderr.write('Aufruf: pdf_lesen.py <datei.pdf>\n')
        return 2
    try:
        md = lies(argv[1])
    except Fehler as e:
        sys.stderr.write('pdf_lesen: ' + str(e) + '\n')
        return 1
    except Exception as e:  # pdfplumber/pdfminer: Datei fehlt, kein PDF, beschaedigt
        sys.stderr.write('pdf_lesen: ' + type(e).__name__ + ': ' + str(e) + '\n')
        return 1
    sys.stdout.write(md)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
