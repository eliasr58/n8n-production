#!/usr/bin/env python3
# Wissensassistent, Werkzeug: ein Dokument im Korpusformat (Markdown mit Kopf) als A4-PDF setzen.
#
#   .venv/bin/python3 werkzeuge/pdf_erzeugen.py <quelle.md> <ziel.pdf>
#
# Laeuft nicht im Workflow, nur lokal (reportlab, Versionen in werkzeuge/requirements-pdf.txt). Gegenstueck ist
# pdf_lesen.py; beide teilen das Layout:
#   - Kopfzeile jeder Seite (oberer Rand): "Lindachried Maschinenbau GmbH – erfundenes Beispieldokument"
#   - Fusszeile jeder Seite (unterer Rand): "Seite <n>"
#   - Seite 1: Metazeile mit den Kopffeldern ("Dokument SV-30 · Abteilung Service · Fassung 4 · Stand 2026-11-02 ·
#     erfunden: ja (...)"), darunter der Titel gross und fett
#   - Abschnitt: Ueberschrift fett "<Nr> <Titel>", Absaetze, Tabellen mit Gitter, fetter Kopfzeile (wiederholt bei Umbruch)
# Schrift: Bitstream Vera (liegt reportlab bei, wird eingebettet). Zeichen, die die Schrift nicht hat, sind ein Fehler,
# nie ein stilles Kaestchen. Deterministisch: reportlab invariant=1, zweiter Lauf byte-gleich.
# Fehler -> Meldung auf stderr, Exit 1 (Aufruf falsch: Exit 2). Das Ziel wird nur bei Erfolg geschrieben.

import io
import os
import re
import sys
from xml.sax.saxutils import escape

from reportlab import rl_config

rl_config.invariant = 1

import reportlab  # noqa: E402
from reportlab.lib import colors  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.styles import ParagraphStyle  # noqa: E402
from reportlab.lib.units import mm  # noqa: E402
from reportlab.pdfbase import pdfmetrics  # noqa: E402
from reportlab.pdfbase.ttfonts import TTFont  # noqa: E402
from reportlab.platypus import (BaseDocTemplate, CondPageBreak, Frame, PageTemplate, Paragraph, Table,  # noqa: E402
                                TableStyle)

KOPFZEILE = 'Lindachried Maschinenbau GmbH – erfundenes Beispieldokument'
KOPF_REIHE = ['id', 'titel', 'abteilung', 'fassung', 'stand', 'erfunden']
META_LABEL = {'id': 'Dokument', 'abteilung': 'Abteilung', 'fassung': 'Fassung', 'stand': 'Stand'}
META_TRENNER = ' · '

SCHRIFT, SCHRIFT_FETT = 'Vera', 'VeraBd'
_FONTS = os.path.join(os.path.dirname(reportlab.__file__), 'fonts')
pdfmetrics.registerFont(TTFont(SCHRIFT, os.path.join(_FONTS, 'Vera.ttf')))
pdfmetrics.registerFont(TTFont(SCHRIFT_FETT, os.path.join(_FONTS, 'VeraBd.ttf')))

# Seite: A4, Satzspiegel 170 x 247 mm. pdf_lesen.py wirft alles in den oberen und unteren 7 % der Seite weg (Kopf, Fuss).
RAND_LR, RAND_OU = 20 * mm, 25 * mm
KOPF_Y, KOPF_LINIE_Y, FUSS_Y = 13 * mm, 15 * mm, 12 * mm
ZELL_PAD = 4

ST_META = ParagraphStyle('meta', fontName=SCHRIFT, fontSize=8.5, leading=11, textColor=colors.Color(0.25, 0.25, 0.25),
                         spaceAfter=4 * mm)
ST_TITEL = ParagraphStyle('titel', fontName=SCHRIFT_FETT, fontSize=17, leading=21, spaceAfter=5 * mm)
ST_H = ParagraphStyle('h', fontName=SCHRIFT_FETT, fontSize=12, leading=15, spaceBefore=5 * mm, spaceAfter=2 * mm)
ST_TEXT = ParagraphStyle('text', fontName=SCHRIFT, fontSize=10, leading=14, spaceAfter=6)
ST_ZELLE = ParagraphStyle('zelle', fontName=SCHRIFT, fontSize=9, leading=11)
ST_ZELLE_KOPF = ParagraphStyle('zellekopf', parent=ST_ZELLE, fontName=SCHRIFT_FETT)
for _st in (ST_META, ST_TITEL, ST_H, ST_TEXT, ST_ZELLE, ST_ZELLE_KOPF):
    _st.hyphenationLang = ''      # keine Silbentrennung: Zeilen brechen nur an Leerraum
    _st.embeddedHyphenation = 0   # kein Umbruch nach "-" in Woertern (pdf_lesen.py fuegt Zeilen mit Leerzeichen)


class Fehler(Exception):
    pass


# --- Markdown lesen (dieselben Regeln wie koLies in kern/korpus.js) ---------------------------------------------------

def lies_md(text):
    zeilen = text.replace('\r\n', '\n').replace('\t', ' ').split('\n')
    if not zeilen or zeilen[0] != '---':
        raise Fehler('Kopf fehlt')
    try:
        ende = zeilen.index('---', 1)
    except ValueError:
        raise Fehler('Kopf nicht abgeschlossen')
    kopf = {}
    for z in zeilen[1:ende]:
        m = re.match(r'^([a-z_]+):\s*(.*)$', z)
        if not m:
            raise Fehler('Kopfzeile unlesbar: ' + z)
        kopf[m.group(1)] = m.group(2).strip()
    for k in ('id', 'titel'):
        if not kopf.get(k):
            raise Fehler('Kopffeld fehlt: ' + k)
    for k, v in kopf.items():
        if META_TRENNER in v:
            raise Fehler('Kopffeld ' + k + ' enthaelt den Trenner "' + META_TRENNER.strip() + '"')

    vorspann, abschnitte, aktuell = [], [], None
    for z in zeilen[ende + 1:]:
        m = re.match(r'^## (\d+) (.+)$', z)
        if m:
            aktuell = {'nr': m.group(1), 'titel': m.group(2).strip(), 'zeilen': []}
            abschnitte.append(aktuell)
        elif z.startswith('## '):
            raise Fehler('Abschnitt ohne Nummer: ' + z)
        elif aktuell is None:
            if not re.match(r'^# ', z):
                vorspann.append(z)
        else:
            aktuell['zeilen'].append(z)
    if not abschnitte:
        raise Fehler('keine Abschnitte')
    for i, a in enumerate(abschnitte):
        if a['nr'] != str(i + 1):
            raise Fehler('Abschnitt ' + a['nr'] + ' an Stelle ' + str(i + 1))
        a['bloecke'] = bloecke(a.pop('zeilen'))
        if not a['bloecke']:
            raise Fehler('Abschnitt ' + a['nr'] + ' ist leer')
    return kopf, bloecke(vorspann), abschnitte


def bloecke(zeilen):
    """Zeilen -> [('absatz', text) | ('tabelle', [[zelle, ...], ...])]; Leerzeile trennt Absaetze."""
    aus, absatz, tabelle = [], [], []

    def absatz_zu():
        if absatz:
            aus.append(('absatz', ' '.join(absatz)))
            absatz.clear()

    def tabelle_zu():
        if tabelle:
            aus.append(('tabelle', lies_tabelle(tabelle)))
            tabelle.clear()

    for z in zeilen:
        s = z.strip()
        if s.startswith('|'):
            absatz_zu()
            tabelle.append(s)
        elif not s:
            absatz_zu()
            tabelle_zu()
        else:
            tabelle_zu()
            absatz.append(' '.join(s.split()))
    absatz_zu()
    tabelle_zu()
    return aus


def zellen(zeile):
    s = zeile.strip()
    if s.startswith('|'):
        s = s[1:]
    if s.endswith('|') and not s.endswith('\\|'):
        s = s[:-1]
    return [' '.join(c.replace('\\|', '|').split()) for c in re.split(r'(?<!\\)\|', s)]


def lies_tabelle(zeilen):
    reihen = [zellen(z) for z in zeilen]
    if len(reihen) > 1 and all(re.match(r'^:?-+:?$', c) for c in reihen[1]):
        del reihen[1]
    breite = len(reihen[0])
    for r in reihen:
        if len(r) != breite:
            raise Fehler('Tabelle: Zeile mit ' + str(len(r)) + ' statt ' + str(breite) + ' Spalten: ' + ' | '.join(r))
    return reihen


# --- Pruefen und Setzen ------------------------------------------------------------------------------------------------

def pruefe_zeichen(texte):
    """Jedes Zeichen muss in der Schrift vorkommen (sonst Kaestchen im PDF und falscher Text beim Lesen)."""
    vorrat = set(pdfmetrics.getFont(SCHRIFT).face.charToGlyph) & set(pdfmetrics.getFont(SCHRIFT_FETT).face.charToGlyph)
    fehlt = sorted({c for t in texte for c in t if not c.isspace() and ord(c) not in vorrat})
    if fehlt:
        raise Fehler('Zeichen nicht in der Schrift Vera: ' + ', '.join('U+%04X %r' % (ord(c), c) for c in fehlt))


def metazeile(kopf):
    teile = []
    for k in ['id', 'abteilung', 'fassung', 'stand']:
        if kopf.get(k):
            teile.append(META_LABEL[k] + ' ' + kopf[k])
    if kopf.get('erfunden'):
        teile.append('erfunden: ' + kopf['erfunden'])
    for k, v in kopf.items():
        if k not in KOPF_REIHE and v:
            teile.append(k + ': ' + v)
    return META_TRENNER.join(teile)


def spaltenbreiten(reihen, verfuegbar):
    """Spalten so breit, dass das laengste Wort jeder Spalte passt (kein Umbruch mitten im Wort), Rest nach Inhalt."""
    spalten = len(reihen[0])
    mindest, natur = [0.0] * spalten, [0.0] * spalten
    for i, r in enumerate(reihen):
        font = SCHRIFT_FETT if i == 0 else SCHRIFT
        for j, c in enumerate(r):
            woerter = c.split() or ['']
            mindest[j] = max(mindest[j], max(pdfmetrics.stringWidth(w, font, ST_ZELLE.fontSize) for w in woerter))
            natur[j] = max(natur[j], pdfmetrics.stringWidth(c, font, ST_ZELLE.fontSize))
    zugabe = 2 * ZELL_PAD + 2
    mindest = [m + zugabe for m in mindest]
    natur = [n + zugabe for n in natur]
    if sum(natur) <= verfuegbar:
        return [n * verfuegbar / sum(natur) for n in natur]
    if sum(mindest) <= verfuegbar:
        rest = verfuegbar - sum(mindest)
        flex = [n - m for n, m in zip(natur, mindest)]
        return [m + rest * f / sum(flex) for m, f in zip(mindest, flex)]
    sys.stderr.write('pdf_erzeugen: Warnung: Tabelle zu breit, lange Woerter werden umbrochen\n')
    return [m * verfuegbar / sum(mindest) for m in mindest]


def tabelle(reihen, verfuegbar):
    daten = [[Paragraph(escape(c), ST_ZELLE_KOPF if i == 0 else ST_ZELLE) for c in r] for i, r in enumerate(reihen)]
    stil = TableStyle([
        ('GRID', (0, 0), (-1, -1), 0.5, colors.black),
        ('BACKGROUND', (0, 0), (-1, 0), colors.Color(0.9, 0.9, 0.9)),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), ZELL_PAD),
        ('RIGHTPADDING', (0, 0), (-1, -1), ZELL_PAD),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
    ])
    return Table(daten, colWidths=spaltenbreiten(reihen, verfuegbar), repeatRows=1, style=stil, hAlign='LEFT',
                 spaceBefore=2, spaceAfter=10)


def hoehe(flowable, breite):
    return flowable.wrap(breite, 100 * A4[1])[1]


def setze_bloecke(bl, doc, ueberschrift=None):
    """Bloecke als Flowables. Ein Absatz, der auf eine Seite passt, beginnt auf der naechsten Seite, wenn er nicht mehr
    ganz passt (pdf_lesen.py sieht dann keinen Absatz ueber zwei Seiten); nur ein laengerer Absatz wird geteilt.
    Eine Ueberschrift bleibt beim ersten Block: bei einem Absatz ganz (bei einem geteilten mit drei Zeilen), bei einer
    Tabelle mit Kopf und den ersten zwei Zeilen."""
    def platz(h):
        return CondPageBreak(min(h, doc.height - 1))

    aus = []
    for i, (art, inhalt) in enumerate(bl):
        kopf = 0
        if i == 0 and ueberschrift is not None:
            kopf = ST_H.spaceBefore + hoehe(ueberschrift, doc.width) + ST_H.spaceAfter
        ganz = False
        if art == 'absatz':
            fl = Paragraph(escape(inhalt), ST_TEXT)
            bedarf = hoehe(fl, doc.width) + ST_TEXT.spaceAfter
            ganz = kopf + bedarf <= doc.height
            if not ganz:
                bedarf = 3 * ST_TEXT.leading
        else:
            fl = tabelle(inhalt, doc.width)
            hoehe(fl, doc.width)
            bedarf = sum(fl._rowHeights[:3]) + fl.spaceBefore
        if kopf:
            aus += [platz(kopf + bedarf), ueberschrift]
        elif ganz:
            aus.append(platz(bedarf))
        aus.append(fl)
    return aus


def seite(canvas, doc):
    breite, hoehe = A4
    canvas.saveState()
    canvas.setFont(SCHRIFT, 8)
    canvas.setFillColor(colors.Color(0.35, 0.35, 0.35))
    canvas.drawString(RAND_LR, hoehe - KOPF_Y, KOPFZEILE)
    canvas.drawRightString(breite - RAND_LR, FUSS_Y, 'Seite %d' % doc.page)
    canvas.setStrokeColor(colors.Color(0.6, 0.6, 0.6))
    canvas.setLineWidth(0.4)
    canvas.line(RAND_LR, hoehe - KOPF_LINIE_Y, breite - RAND_LR, hoehe - KOPF_LINIE_Y)
    canvas.restoreState()


def erzeuge(text):
    kopf, vorspann, abschnitte = lies_md(text)
    meta = metazeile(kopf)
    texte = [KOPFZEILE, 'Seite ' + ''.join(str(i) for i in range(10)), meta, kopf['titel']]
    for art, inhalt in vorspann + [b for a in abschnitte for b in a['bloecke']]:
        texte.extend([inhalt] if art == 'absatz' else [c for r in inhalt for c in r])
    texte.extend(a['nr'] + ' ' + a['titel'] for a in abschnitte)
    pruefe_zeichen(texte)

    puffer = io.BytesIO()
    doc = BaseDocTemplate(puffer, pagesize=A4, leftMargin=RAND_LR, rightMargin=RAND_LR, topMargin=RAND_OU,
                          bottomMargin=RAND_OU, title=kopf['titel'], subject=kopf['id'],
                          author='Lindachried Maschinenbau GmbH (erfunden)', creator='pdf_erzeugen.py', invariant=1)
    satz = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id='satz', leftPadding=0, rightPadding=0,
                 topPadding=0, bottomPadding=0)  # ohne Innenabstand: doc.width/doc.height sind genau der Satzspiegel
    doc.addPageTemplates([PageTemplate(id='seite', frames=[satz], onPage=seite)])
    inhalt = [Paragraph(escape(meta), ST_META), Paragraph(escape(kopf['titel']), ST_TITEL)]
    inhalt += setze_bloecke(vorspann, doc)
    for a in abschnitte:
        inhalt += setze_bloecke(a['bloecke'], doc, Paragraph(escape(a['nr'] + ' ' + a['titel']), ST_H))
    doc.build(inhalt)
    return puffer.getvalue()


def main(argv):
    sys.stderr.reconfigure(encoding='utf-8', errors='backslashreplace')
    if len(argv) != 3:
        sys.stderr.write('Aufruf: pdf_erzeugen.py <quelle.md> <ziel.pdf>\n')
        return 2
    try:
        with open(argv[1], encoding='utf-8') as f:
            pdf = erzeuge(f.read())
        with open(argv[2], 'wb') as f:
            f.write(pdf)
    except (Fehler, OSError, UnicodeDecodeError) as e:
        sys.stderr.write('pdf_erzeugen: ' + str(e) + '\n')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
