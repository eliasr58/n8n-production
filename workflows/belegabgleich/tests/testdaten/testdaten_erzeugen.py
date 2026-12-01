#!/usr/bin/env python3
"""Erzeugt den Testbestand des Belegabgleichs: Bestell-Export, Auftragsbestaetigungen, Lieferscheine, Soll-Liste.

Alles ist erfunden: Firmen, Adressen, Artikel, Belege. Postleitzahlen beginnen mit 00 (in Deutschland
nicht vergeben), Mail-Adressen enden auf .example (RFC 2606). Keine Rufnummern, keine Bankdaten.

Ausgabe:
  bestellungen.csv      Bestell-Export, 19 Bestellungen
  soll.csv              jede eingebaute Abweichung und der Status Teillieferung als Zeile (Spalte art)
  randfaelle.csv        Abstaende innerhalb der Toleranz - KEINE Abweichung, Grundlage fuer Gegenprobe 2
  eingang/              die 30 PDFs, die der Workflow bekommt (20 AB, 10 Lieferscheine; 5 davon Bild-PDF)
  quelle/               HTML-Quelle jedes PDFs, Textfassung der Bild-PDFs, manifest.json

Text-PDFs: Chrome headless --print-to-pdf. Bild-PDFs: Chrome-Screenshot mit 200 dpi, gedreht, verrauscht,
als JPEG (DCTDecode) in ein von Hand geschriebenes PDF eingebettet.
Aufruf: python3 testdaten_erzeugen.py [Zielordner]   (Vorgabe: ./testdaten; braucht Pillow und Google Chrome)
Mit Seed 2610 entstehen dieselben Daten wie in beispiele/ (Bestellungen, Belege); die PDFs koennen je nach
Chrome-Version im Byte abweichen. Der Workflow nutzt nur die AB, nicht die Lieferscheine.
"""
import datetime as dt
import hashlib
import html
import io
import json
import random
import shutil
import subprocess
import sys
import tempfile
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from PIL import Image, ImageFilter

ZIEL = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path.cwd() / "testdaten"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SEED = 2610
D = Decimal

# ---------------------------------------------------------------- Kalender (Bayern)

def ostersonntag(j):
    a, b, c = j % 19, j // 100, j % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    return dt.date(j, (h + l - 7 * m + 114) // 31, (h + l - 7 * m + 114) % 31 + 1)


def feiertage_by(j):
    o, t = ostersonntag(j), dt.timedelta
    return {dt.date(j, 1, 1), dt.date(j, 1, 6), o - t(2), o + t(1), dt.date(j, 5, 1), o + t(39),
            o + t(50), o + t(60), dt.date(j, 8, 15), dt.date(j, 10, 3), dt.date(j, 11, 1),
            dt.date(j, 12, 25), dt.date(j, 12, 26)}


def arbeitstag(d):
    return d.weekday() < 5 and d not in feiertage_by(d.year)

# ---------------------------------------------------------------- Stammdaten (erfunden)

KAEUFER = {"name": "Kesselried Anlagenbau GmbH", "abt": "Einkauf", "strasse": "Am Kesselgraben 4",
           "plz": "00217", "ort": "Kesselried"}

LIEFERANTEN = {
    "S1": {"name": "Quellmoos Antriebstechnik GmbH", "strasse": "Mühlenweg 12", "plz": "00341",
           "ort": "Quellmoos", "mail": "auftrag@quellmoos-antriebe.example", "layout": "L1", "kdnr": "K-20417"},
    "S2": {"name": "Farnwinkel Kunststoffteile KG", "strasse": "Am Spritzwerk 3", "plz": "00452",
           "ort": "Farnwinkel", "mail": "vertrieb@farnwinkel-kunststoff.example", "layout": "L2", "kdnr": "40-1187"},
    "S3": {"name": "Brakeloh Normteile GmbH", "strasse": "Industriestraße 7", "plz": "00563",
           "ort": "Brakeloh", "mail": "innendienst@brakeloh-normteile.example", "layout": "L3", "kdnr": "30915"},
    "S4": {"name": "Senkbach Elektrokomponenten GmbH", "strasse": "Leitungsring 21", "plz": "00674",
           "ort": "Senkbach", "mail": "service@senkbach-elektro.example", "layout": "L4", "kdnr": "SK-7720"},
    "S5": {"name": "Moorlach Industriebedarf GmbH", "strasse": "Torfstich 9", "plz": "00785",
           "ort": "Moorlach", "mail": "orders@moorlach-industrie.example", "layout": "L5", "kdnr": "C-004412"},
}

# (Artikel-Nr., Bezeichnung, Einheit, Preis/Einheit)
KATALOG = {
    "S1": [("QA-40112", "Stirnradgetriebemotor 0,37 kW i=20", "Stk", "412.00"),
           ("QA-40135", "Flachgetriebe FG-35 i=15", "Stk", "538.50"),
           ("QA-21040", "Elastische Kupplung KE-40", "Stk", "46.80"),
           ("QA-21065", "Klauenkupplung KK-65", "Stk", "72.30"),
           ("QA-33020", "Antriebswelle D20 x 400 mm", "Stk", "38.90"),
           ("QA-33025", "Antriebswelle D25 x 600 mm", "Stk", "54.20"),
           ("QA-50110", "Passfeder DIN 6885 A 8x7x40, Pkg. 10", "Pkg", "6.40"),
           ("QA-61200", "Kettenrad 1/2 Zoll z=19", "Stk", "24.75"),
           ("QA-61210", "Rollenkette 08B-1", "m", "11.60"),
           ("QA-70300", "Motorschutzschalter 1,0-1,6 A", "Stk", "64.10")],
    "S2": [("FK 2210-08", "Abdeckkappe PA6 schwarz D8", "Stk", "0.38"),
           ("FK 2210-12", "Abdeckkappe PA6 schwarz D12", "Stk", "0.44"),
           ("FK 3105-20", "Gleitbuchse POM 20x23x15", "Stk", "1.92"),
           ("FK 3105-25", "Gleitbuchse POM 25x28x20", "Stk", "2.47"),
           ("FK 4400-01", "Gehäusefuß TPE grau", "Stk", "0.95"),
           ("FK 5120-40", "Kabeldurchführung PA 40 mm", "Stk", "1.36"),
           ("FK 6010-03", "Griffmulde ABS lichtgrau", "Stk", "3.85"),
           ("FK 7200-16", "Distanzhülse PA66 M6x16", "Stk", "0.27"),
           ("FK 8800-10", "Schutzkappe LDPE rot 10 mm", "Stk", "0.12")],
    "S3": [("BN-912-0830", "Zylinderschraube DIN 912 M8x30 8.8 verzinkt", "Stk", "0.0850"),
           ("BN-912-1040", "Zylinderschraube DIN 912 M10x40 8.8 verzinkt", "Stk", "0.1640"),
           ("BN-934-0800", "Sechskantmutter DIN 934 M8 Kl. 8 verzinkt", "Stk", "0.0210"),
           ("BN-934-1000", "Sechskantmutter DIN 934 M10 Kl. 8 verzinkt", "Stk", "0.0340"),
           ("BN-125-0840", "Scheibe DIN 125 A 8,4 verzinkt", "Stk", "0.0095"),
           ("BN-7991-0620", "Senkschraube DIN 7991 M6x20 A2", "Stk", "0.1240"),
           ("BN-985-0600", "Sicherungsmutter DIN 985 M6 A2", "Stk", "0.0560"),
           ("BN-471-0250", "Sicherungsring DIN 471 25x1,2", "Stk", "0.0480")],
    "S4": [("SE.KL.2504", "Reihenklemme 2,5 mm2 grau", "Stk", "0.62"),
           ("SE.KL.2510", "Reihenklemme 2,5 mm2 blau", "Stk", "0.64"),
           ("SE.RL.2403", "Koppelrelais 24 V DC, 1 Wechsler", "Stk", "7.90"),
           ("SE.NT.2405", "Netzteil 24 V DC 5 A, Hutschiene", "Stk", "48.60"),
           ("SE.LT.1500", "Leitung H07V-K 1,5 mm2 schwarz", "m", "0.58"),
           ("SE.LT.2500", "Leitung H07V-K 2,5 mm2 blau", "m", "0.86"),
           ("SE.SI.1006", "Leitungsschutzschalter B6, 1-polig", "Stk", "4.75"),
           ("SE.TS.3501", "Tragschiene TS35 verzinkt, 1 m", "Stk", "3.10"),
           ("SE.EH.0105", "Aderendhülse 1,5 mm2, Pkg. 500", "Pkg", "9.40")],
    "S5": [("MI-7731/B", "Nitrilhandschuh Gr. L, Box 100", "Pkg", "7.20"),
           ("MI-7731/C", "Nitrilhandschuh Gr. XL, Box 100", "Pkg", "7.20"),
           ("MI-2050/A", "Gewebeklebeband 50 mm x 50 m silber", "Rolle", "4.85"),
           ("MI-3310", "Industriereiniger 10 l Kanister", "Stk", "28.40"),
           ("MI-4120", "Putztuchrolle 2-lagig 1000 Blatt", "Rolle", "19.90"),
           ("MI-5005", "Schutzbrille klar EN 166", "Stk", "3.95"),
           ("MI-6102", "Gehörschutzstöpsel, Spender 500 Paar", "Stk", "54.00"),
           ("MI-8840", "Absperrband rot/weiß 500 m", "Rolle", "6.30")],
}

ZAHLUNGSZIEL = {"N30": "30 Tage netto", "N14": "14 Tage netto", "S14_2_N30": "14 Tage 2 % Skonto, 30 Tage netto",
                "S10_3_N45": "10 Tage 3 % Skonto, 45 Tage netto", "N60": "60 Tage netto"}

# Bestellung: (Nr., Lieferant, Positionen, Zahlungsziel, Incoterm)
BESTELLUNGEN = [
    ("O01", "S1", 3, "N30", "DAP"), ("O02", "S1", 4, "N30", "DAP"), ("O03", "S1", 2, "N30", "DAP"),
    ("O04", "S1", 5, "N30", "DAP"), ("O05", "S2", 3, "S14_2_N30", "FCA"), ("O06", "S2", 2, "S14_2_N30", "FCA"),
    ("O07", "S2", 6, "S14_2_N30", "FCA"), ("O08", "S2", 4, "S14_2_N30", "FCA"), ("O09", "S3", 3, "N30", "DAP"),
    ("O10", "S3", 2, "N30", "DAP"), ("O11", "S3", 4, "N30", "DAP"), ("O12", "S3", 3, "N30", "DAP"),
    ("O13", "S4", 5, "S14_2_N30", "CPT"), ("O14", "S4", 3, "S14_2_N30", "CPT"), ("O15", "S4", 2, "S14_2_N30", "CPT"),
    ("O16", "S4", 4, "S14_2_N30", "CPT"), ("O17", "S5", 3, "S10_3_N45", "DDP"), ("O18", "S5", 6, "N60", "DDP"),
    ("O19", "S5", 3, "S10_3_N45", "DDP"),
]
UNBEKANNT = "B-26-0150"

# Feste Werte an Positionen, die eine Abweichung, einen Randfall oder eine Lieferscheinpruefung tragen
MENGE_FEST = {("O02", 1): 10, ("O05", 2): 500, ("O15", 1): 120, ("O04", 2): 6, ("O11", 1): 2000,
              ("O17", 3): 12, ("O14", 2): 200}
WUNSCH_FEST = {("O01", 2): dt.date(2026, 11, 13), ("O06", 1): dt.date(2026, 11, 20),
               ("O12", 2): dt.date(2026, 12, 4), ("O19", 1): dt.date(2027, 1, 15),
               ("O08", 1): dt.date(2026, 12, 23), ("O15", 2): dt.date(2026, 11, 6),
               ("O19", 3): dt.date(2027, 1, 4), ("O19", 2): dt.date(2027, 1, 22)}

# AB: (Kennung, Bestellung oder None, Lieferant, Bild-PDF?, Abweichungen, Randfaelle)
#   Abweichung/Randfall: (Feld, Pos., Wert) - preis: relative Aenderung, termin: Datum, menge: Zahl,
#   zahlungsziel: Code, incoterm: Code, position: None (Position fehlt), bestell_nr: Nummer
#   Pos. "max" = Position mit dem hoechsten Preis (ein kleiner Preis rundet eine Aenderung von 0,3 % sonst weg)
ABS = [
    ("A01", "O01", "S1", False, [("preis", 2, D("0.030")), ("termin", 2, dt.date(2026, 11, 19))], []),
    ("A02", "O02", "S1", False, [("menge", 1, 8)], [("preis", 3, D("0.003"))]),
    ("A03", "O03", "S1", False, [], []),
    ("A04", "O04", "S1", False, [("incoterm", None, "EXW")], []),
    ("A05", "O05", "S2", True, [("menge", 2, 400)], []),
    ("A06", "O06", "S2", False, [("termin", 1, dt.date(2026, 11, 27))], []),
    ("A07", "O07", "S2", True, [], []),
    ("A08", "O08", "S2", False, [("position", 3, None)], [("termin", 1, dt.date(2026, 12, 28))]),
    ("A09", "O09", "S3", False, [("preis", 1, D("-0.025"))], []),
    ("A10", "O10", "S3", False, [], []),
    ("A11", "O11", "S3", False, [("zahlungsziel", None, "N14")], []),
    ("A12", "O12", "S3", False, [("termin", 2, dt.date(2026, 12, 1))], [("preis", "max", D("-0.003"))]),
    ("A13", "O13", "S4", True, [("preis", 3, D("0.012"))], []),
    ("A14", "O14", "S4", False, [], []),
    ("A15", "O15", "S4", False, [("menge", 1, 100)], [("termin", 2, dt.date(2026, 11, 10))]),
    ("A16", "O16", "S4", True, [("zahlungsziel", None, "N30")], []),
    ("A17", "O17", "S5", False, [("preis", 2, D("0.008"))], []),
    ("A18", "O18", "S5", False, [], []),
    ("A19", "O19", "S5", False, [("termin", 1, dt.date(2027, 1, 29))], [("termin", 3, dt.date(2027, 1, 7))]),
    ("A20", None, "S5", False, [("bestell_nr", None, UNBEKANNT)], []),
]

# Lieferschein: (Kennung, Bestellung, Bild-PDF?, {Pos.: (Liefermenge, Teillieferung?)})
LSS = [
    ("L01", "O03", False, {}), ("L02", "O04", False, {2: (4, False)}), ("L03", "O06", False, {}),
    ("L04", "O07", False, {}), ("L05", "O10", False, {}), ("L06", "O11", True, {1: (2100, False)}),
    ("L07", "O14", False, {2: (120, True)}), ("L08", "O16", False, {}), ("L09", "O17", False, {3: (10, False)}),
    ("L10", "O18", False, {}),
]

# ---------------------------------------------------------------- Formate je Layout

MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober",
          "November", "Dezember"]
WOCHENTAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]


def zahl_de(x, stellen=2):
    s = f"{D(x).quantize(D(1).scaleb(-stellen), ROUND_HALF_UP):,.{stellen}f}"
    return s.replace(",", "_").replace(".", ",").replace("_", ".")


def zahl_en(x, stellen=2):
    return f"{D(x).quantize(D(1).scaleb(-stellen), ROUND_HALF_UP):,.{stellen}f}"


def datum(layout, d):
    return {"L1": d.strftime("%d.%m.%Y"), "L2": f"{d.day}. {MONATE[d.month - 1]} {d.year}",
            "L3": d.strftime("%d.%m.%y"), "L4": f"{WOCHENTAGE[d.weekday()]} {d.strftime('%d.%m.%Y')}",
            "L5": d.isoformat()}[layout]


EINHEIT = {"L1": {}, "L2": {"Stk": "Stück", "Pkg": "Pack"}, "L3": {"Stk": "ST", "Pkg": "PK", "m": "M"},
           "L4": {"Stk": "Stk.", "Pkg": "Pkg."}, "L5": {"Stk": "pcs", "Pkg": "box", "Rolle": "roll"}}

ZZ_TEXT = {
    "L1": lambda c: ZAHLUNGSZIEL[c],
    "L2": lambda c: {"N30": "Zahlbar innerhalb von 30 Tagen ohne Abzug.",
                     "N14": "Zahlbar innerhalb von 14 Tagen ohne Abzug.",
                     "S14_2_N30": "Zahlbar innerhalb von 14 Tagen mit 2 % Skonto oder innerhalb von 30 Tagen ohne Abzug."}[c],
    "L3": lambda c: {"N30": "30 TG NETTO", "N14": "14 TG NETTO", "S14_2_N30": "14 TG 2% SKONTO / 30 TG NETTO"}[c],
    "L4": lambda c: {"N30": "30 Tage rein netto", "N14": "14 Tage rein netto",
                     "S14_2_N30": "14 Tage abzgl. 2 % Skonto, 30 Tage rein netto"}[c],
    "L5": lambda c: {"N30": "30 days net / 30 Tage netto", "N60": "60 days net / 60 Tage netto",
                     "S10_3_N45": "10 days 3 % discount, 45 days net / 10 Tage 3 % Skonto, 45 Tage netto"}[c],
}

# ---------------------------------------------------------------- Bestellungen bauen


def bestellungen_bauen(rng):
    out = {}
    tag = dt.date(2026, 10, 5)
    for i, (oid, sid, n, zz, inc) in enumerate(BESTELLUNGEN):
        while not arbeitstag(tag):
            tag += dt.timedelta(days=1)
        nr = f"B-26-{101 + i:04d}"
        start = dt.date(2027, 1, 11) if oid == "O19" else dt.date(2026, 11, 9)
        ende = dt.date(2027, 2, 5) if oid == "O19" else dt.date(2026, 12, 18)
        tage = [start + dt.timedelta(days=k) for k in range((ende - start).days + 1)]
        tage = [d for d in tage if arbeitstag(d)]
        grund = rng.choice(tage)
        pos = []
        for p, (art, bez, eh, preis) in enumerate(rng.sample(KATALOG[sid], n), start=1):
            menge = MENGE_FEST.get((oid, p)) or zufallsmenge(rng, sid, eh)
            wunsch = WUNSCH_FEST.get((oid, p)) or (grund if rng.random() < 0.7 else rng.choice(tage))
            pos.append({"pos": p, "art": art, "bez": bez, "eh": eh, "preis": D(preis), "menge": menge, "wunsch": wunsch})
        out[oid] = {"oid": oid, "nr": nr, "sid": sid, "datum": tag, "zz": zz, "inc": inc, "pos": pos}
        tag += dt.timedelta(days=1)
    return out


def zufallsmenge(rng, sid, eh):
    if sid == "S1":
        return rng.randrange(10, 45, 5) if eh == "m" else rng.randint(2, 12)
    if sid == "S2":
        return rng.randrange(100, 2050, 50)
    if sid == "S3":
        return rng.randrange(500, 5250, 250)
    if sid == "S4":
        return {"m": rng.randrange(50, 550, 50), "Pkg": rng.randint(1, 6)}.get(eh, rng.randrange(10, 210, 10))
    return rng.randint(2, 30)


def preis_ab(layout, preis, rel):
    """Preis/Einheit, wie ihn die AB nennt (L3 rechnet je 100 Stueck, auf Cent gerundet)."""
    if layout == "L3":
        je100 = (preis * 100 * (1 + rel)).quantize(D("0.01"), ROUND_HALF_UP)
        return je100 / 100
    return (preis * (1 + rel)).quantize(D("0.01"), ROUND_HALF_UP)

# ---------------------------------------------------------------- HTML


def h(s):
    return html.escape(str(s))


SEITE = """<!doctype html><html lang="de"><head><meta charset="utf-8"><style>
@page {{ size: A4; margin: 0 }} html, body {{ margin: 0; padding: 0 }}
body {{ width: 210mm; height: 297mm; overflow: hidden; background: #fff; color: #111 }}
td {{ vertical-align: top }} td:not(:nth-child(3)) {{ white-space: nowrap }}
{css}</style></head><body>{body}</body></html>"""

CSS = {
    "L1": """body{font-family:Helvetica,Arial,sans-serif;font-size:9.5pt}.s{padding:16mm 18mm}
.logo{color:#1d4f91;font-size:20pt;font-weight:bold;letter-spacing:1px}.logo small{display:block;font-size:9pt;color:#555;letter-spacing:0}
.kopf{display:flex;justify-content:space-between;margin-top:14mm}.absz{font-size:7pt;color:#666;border-bottom:1px solid #999;margin-bottom:2mm}
.info td{padding:0.6mm 0 0.6mm 4mm}h1{font-size:15pt;color:#1d4f91;margin:12mm 0 4mm}
table.pos{width:100%;border-collapse:collapse;margin-top:4mm}table.pos th{background:#1d4f91;color:#fff;text-align:left;padding:1.5mm;font-size:8.5pt}
table.pos td{padding:1.5mm;border-bottom:1px solid #ccc}.r{text-align:right}.summe{margin-top:4mm;width:70mm;margin-left:auto}
.summe td{padding:0.8mm}.bed{margin-top:8mm}.fuss{position:absolute;bottom:12mm;left:18mm;right:18mm;font-size:7pt;color:#666;border-top:1px solid #ccc;padding-top:2mm}""",
    "L2": """body{font-family:Georgia,'Times New Roman',serif;font-size:10pt}.s{padding:18mm 20mm}
.kopfz{text-align:center;border-bottom:3px double #2e6b3a;padding-bottom:3mm}.kopfz b{font-size:17pt;color:#2e6b3a;font-variant:small-caps}
.zwei{display:flex;justify-content:space-between;margin-top:10mm}h1{font-size:14pt;font-weight:normal;font-style:italic;margin:10mm 0 5mm}
.block{border-left:3px solid #2e6b3a;padding:1.5mm 0 1.5mm 4mm;margin:3mm 0}.block .t{font-weight:bold}.block .w{color:#333}
.bed{margin-top:8mm;font-style:italic}.fuss{position:absolute;bottom:12mm;left:20mm;right:20mm;text-align:center;font-size:7.5pt;color:#555}""",
    "L3": """body{font-family:'Courier New',Courier,monospace;font-size:9pt}.s{padding:14mm 12mm}pre{font-family:inherit;margin:0;line-height:1.35}""",
    "L4": """body{font-family:'Avenir Next','Helvetica Neue',sans-serif;font-size:9pt}.rahmen{display:flex;height:297mm}
.haupt{flex:1;padding:16mm 10mm 16mm 16mm}.seite{width:52mm;background:#23313f;color:#e8eef3;padding:16mm 6mm}
.seite .l{font-size:7pt;text-transform:uppercase;color:#9fb3c4;margin-top:4mm}.seite .v{font-size:9.5pt}
.marke{font-size:16pt;font-weight:600;color:#23313f}.marke span{color:#e07b22}h1{font-size:13pt;font-weight:600;margin:12mm 0 3mm}
table{width:100%;border-collapse:collapse;margin-top:3mm;font-size:8pt}th{font-size:7pt;text-transform:uppercase;color:#555;text-align:left;border-bottom:2px solid #e07b22;padding:1.2mm}
td{padding:1.4mm 1.2mm}tr:nth-child(even) td{background:#f2f5f8}.r{text-align:right}.bed{margin-top:7mm}.bed td{background:none;padding:0.8mm 1.2mm}""",
    "L5": """body{font-family:Verdana,Geneva,sans-serif;font-size:8.5pt}.s{padding:15mm 16mm}
.top{display:flex;justify-content:space-between;align-items:flex-start}.firm{font-size:13pt;font-weight:bold;color:#7a2a2a}
h1{font-size:12pt;margin:10mm 0 2mm}h1 span{font-weight:normal;color:#777}.meta td{padding:0.5mm 3mm 0.5mm 0}
table.pos{width:100%;border-collapse:collapse;margin-top:6mm}table.pos th{border-top:1px solid #000;border-bottom:1px solid #000;text-align:left;padding:1.3mm;font-size:7.5pt}
table.pos td{padding:1.3mm;border-bottom:1px dotted #999}.r{text-align:right}.bed{margin-top:7mm}.bed td{padding:0.6mm 3mm 0.6mm 0}
.fuss{position:absolute;bottom:12mm;left:16mm;right:16mm;font-size:7pt;color:#666}""",
}


def adresse_kaeufer(sep="<br>"):
    k = KAEUFER
    return sep.join([h(k["name"]), h(k["abt"]), h(k["strasse"]), f"{k['plz']} {h(k['ort'])}"])


def ab_html(layout, L, kopf, zeilen, summe):
    """kopf: abnr, datum, bestnr, bestdatum, zz, inc. zeilen: anzeige, art, bez, eh, menge, preis, termin."""
    eh = lambda e: EINHEIT[layout].get(e, e)
    if layout == "L1":
        rows = "".join(f"<tr><td>{z['anzeige']}</td><td>{h(z['art'])}</td><td>{h(z['bez'])}</td><td class=r>{z['menge']}</td>"
                       f"<td>{h(eh(z['eh']))}</td><td>{datum('L1', z['termin'])}</td><td class=r>{zahl_de(z['preis'])}</td>"
                       f"<td class=r>{zahl_de(z['menge'] * z['preis'])}</td></tr>" for z in zeilen)
        body = f"""<div class=s><div class=logo>QUELLMOOS<small>{h(L['name'])}</small></div>
<div class=kopf><div><div class=absz>{h(L['name'])} · {h(L['strasse'])} · {L['plz']} {h(L['ort'])}</div>{adresse_kaeufer()}</div>
<table class=info><tr><td>AB-Nr.</td><td>{kopf['abnr']}</td></tr><tr><td>Datum</td><td>{datum('L1', kopf['datum'])}</td></tr>
<tr><td>Kunden-Nr.</td><td>{L['kdnr']}</td></tr><tr><td>Ihre Bestellung</td><td>{kopf['bestnr']}</td></tr>
<tr><td>Bestelldatum</td><td>{datum('L1', kopf['bestdatum'])}</td></tr></table></div>
<h1>Auftragsbestätigung</h1><p>Sehr geehrte Damen und Herren,<br>vielen Dank für Ihre Bestellung. Wir bestätigen wie folgt:</p>
<table class=pos><tr><th>Pos.</th><th>Artikel-Nr.</th><th>Bezeichnung</th><th class=r>Menge</th><th>Einh.</th><th>Liefertermin</th>
<th class=r>Preis/Einh. EUR</th><th class=r>Gesamt EUR</th></tr>{rows}</table>
<table class=summe><tr><td>Summe netto</td><td class=r>{zahl_de(summe)}</td></tr><tr><td>USt. 19 %</td><td class=r>{zahl_de(summe * D('0.19'))}</td></tr>
<tr><td><b>Gesamtbetrag</b></td><td class=r><b>{zahl_de(summe * D('1.19'))}</b></td></tr></table>
<div class=bed>Zahlungsbedingung: {h(ZZ_TEXT['L1'](kopf['zz']))}<br>Lieferbedingung: {kopf['inc']} Kesselried (Incoterms 2020)</div>
<div class=fuss>{h(L['name'])} · {h(L['strasse'])} · {L['plz']} {h(L['ort'])} · {L['mail']} · Amtsgericht Quellmoos HRB 4471</div></div>"""
    elif layout == "L2":
        rows = "".join(f"<div class=block><div class=t>Pos. {z['anzeige']} — {h(z['art'])}</div><div>{h(z['bez'])}</div>"
                       f"<div class=w>Menge: {z['menge']} {h(eh(z['eh']))} · Einzelpreis: {zahl_de(z['preis'])} € · "
                       f"Liefertermin: {datum('L2', z['termin'])}</div></div>" for z in zeilen)
        body = f"""<div class=s><div class=kopfz><b>{h(L['name'])}</b><br>{h(L['strasse'])} · {L['plz']} {h(L['ort'])} · {L['mail']}</div>
<div class=zwei><div>{adresse_kaeufer()}</div><div>Unser Auftrag {kopf['abnr']}<br>{h(L['ort'])}, {datum('L2', kopf['datum'])}<br>
Ihre Bestellung {kopf['bestnr']} vom {datum('L2', kopf['bestdatum'])}<br>Kundennummer {L['kdnr']}</div></div>
<h1>Auftragsbestätigung</h1><p>Wir danken für Ihren Auftrag und bestätigen die Lieferung folgender Positionen:</p>{rows}
<p>Warenwert netto: {zahl_de(summe)} € zzgl. 19 % USt.</p>
<div class=bed>{h(ZZ_TEXT['L2'](kopf['zz']))}<br>Lieferung {kopf['inc']} Farnwinkel, Incoterms 2020.</div>
<div class=fuss>{h(L['name'])} · Sitz Farnwinkel · Registergericht Farnwinkel HRA 2290</div></div>"""
    elif layout == "L3":
        lines = [f"{L['name'].upper()} * {L['strasse'].upper()} * {L['plz']} {L['ort'].upper()}", "",
                 f"AN: {KAEUFER['name'].upper()}", f"    {KAEUFER['abt'].upper()}", f"    {KAEUFER['strasse'].upper()}",
                 f"    {KAEUFER['plz']} {KAEUFER['ort'].upper()}", "",
                 f"AUFTRAGSBESTAETIGUNG NR. {kopf['abnr']:<14}DATUM: {datum('L3', kopf['datum'])}",
                 f"KD-NR.: {L['kdnr']}", f"IHRE BESTELLUNG: {kopf['bestnr']} VOM {datum('L3', kopf['bestdatum'])}", "",
                 "-" * 92,
                 f"{'POS':<4}{'ARTIKEL':<14}{'BEZEICHNUNG':<40}{'MENGE':>7} {'ME':<3}{'PREIS/100':>10} {'TERMIN':<8}", "-" * 92]
        for z in zeilen:
            p = zahl_de(z["preis"] * 100) if z["eh"] == "Stk" else zahl_de(z["preis"])
            lines.append(f"{z['anzeige']:<4}{z['art']:<14}{z['bez'].upper()[:39]:<40}{z['menge']:>7} {eh(z['eh']):<3}"
                         f"{p:>10} {datum('L3', z['termin'])}")
        lines += ["-" * 92, f"{'WARENWERT NETTO EUR':<70}{zahl_de(summe):>14}", "",
                  f"ZAHLUNG: {ZZ_TEXT['L3'](kopf['zz'])}", f"LIEFERBED.: {kopf['inc']} KESSELRIED", "",
                  "PREISE JE 100 STUECK, SOWEIT NICHT ANDERS ANGEGEBEN.", "ES GELTEN UNSERE ALLGEMEINEN LIEFERBEDINGUNGEN."]
        body = f"<div class=s><pre>{h(chr(10).join(lines))}</pre></div>"
    elif layout == "L4":
        rows = "".join(f"<tr><td>{z['anzeige']}</td><td>{h(z['art'])}</td><td>{h(z['bez'])}</td><td>{datum('L4', z['termin'])}</td>"
                       f"<td class=r>{z['menge']}</td><td>{h(eh(z['eh']))}</td><td class=r>{zahl_de(z['preis'])}</td>"
                       f"<td class=r>{zahl_de(z['menge'] * z['preis'])}</td></tr>" for z in zeilen)
        body = f"""<div class=rahmen><div class=haupt><div class=marke>Senkbach<span>.</span></div><div>{h(L['name'])}</div>
<div style="margin-top:12mm">{adresse_kaeufer()}</div><h1>Auftragsbestätigung {kopf['abnr']}</h1>
<table><tr><th>Nr</th><th>Artikel</th><th>Beschreibung</th><th>Termin</th><th class=r>Menge</th><th>Einheit</th><th class=r>Einzelpreis</th><th class=r>Betrag</th></tr>{rows}</table>
<table class=bed><tr><td>Nettobetrag</td><td class=r>{zahl_de(summe)} EUR</td></tr><tr><td>Zahlungsziel:</td><td>{h(ZZ_TEXT['L4'](kopf['zz']))}</td></tr>
<tr><td>Incoterm:</td><td>{kopf['inc']} Kesselried</td></tr></table></div>
<div class=seite><div class=l>Datum</div><div class=v>{datum('L4', kopf['datum'])}</div><div class=l>Kunde</div><div class=v>{L['kdnr']}</div>
<div class=l>Ihre Bestellung</div><div class=v>{kopf['bestnr']}</div><div class=l>Bestellt am</div><div class=v>{datum('L4', kopf['bestdatum'])}</div>
<div class=l>Kontakt</div><div class=v>{L['mail']}</div><div class=l>Anschrift</div><div class=v>{h(L['strasse'])}<br>{L['plz']} {h(L['ort'])}</div></div></div>"""
    else:
        rows = "".join(f"<tr><td>{z['anzeige']}</td><td>{h(z['art'])}</td><td>{h(z['bez'])}</td><td class=r>{z['menge']}</td>"
                       f"<td>{h(eh(z['eh']))}</td><td>{datum('L5', z['termin'])}</td><td class=r>{zahl_en(z['preis'])}</td>"
                       f"<td class=r>{zahl_en(z['menge'] * z['preis'])}</td></tr>" for z in zeilen)
        body = f"""<div class=s><div class=top><div><div class=firm>MOORLACH</div>{h(L['name'])}<br>{h(L['strasse'])}<br>{L['plz']} {h(L['ort'])}</div>
<div>{adresse_kaeufer()}</div></div><h1>Order confirmation <span>/ Auftragsbestätigung</span></h1>
<table class=meta><tr><td>No. / Nr.</td><td>{kopf['abnr']}</td></tr><tr><td>Date / Datum</td><td>{datum('L5', kopf['datum'])}</td></tr>
<tr><td>Customer / Kunde</td><td>{L['kdnr']}</td></tr><tr><td>Your order / Ihre Bestellung</td><td>{kopf['bestnr']} ({datum('L5', kopf['bestdatum'])})</td></tr></table>
<table class=pos><tr><th>Line</th><th>Item no. / Art.-Nr.</th><th>Description / Bezeichnung</th><th class=r>Qty / Menge</th><th>Unit</th>
<th>Delivery / Liefertermin</th><th class=r>Unit price EUR</th><th class=r>Amount EUR</th></tr>{rows}</table>
<table class=bed><tr><td>Net total / Nettosumme</td><td>EUR {zahl_en(summe)}</td></tr><tr><td>Payment terms / Zahlungsbedingungen</td><td>{h(ZZ_TEXT['L5'](kopf['zz']))}</td></tr>
<tr><td>Delivery terms / Lieferbedingungen</td><td>{kopf['inc']} Kesselried (Incoterms 2020)</td></tr></table>
<div class=fuss>{h(L['name'])} · {L['mail']} · Registergericht Moorlach HRB 7781</div></div>"""
    return SEITE.format(css=CSS[layout], body=body)


def ls_html(layout, L, kopf, zeilen):
    """kopf: lsnr, datum, bestnr, abnr. zeilen: anzeige, art, bez, eh, menge, bemerkung."""
    eh = lambda e: EINHEIT[layout].get(e, e)
    if layout == "L3":
        lines = [f"{L['name'].upper()} * {L['strasse'].upper()} * {L['plz']} {L['ort'].upper()}", "",
                 f"AN: {KAEUFER['name'].upper()}", f"    WARENANNAHME", f"    {KAEUFER['strasse'].upper()}",
                 f"    {KAEUFER['plz']} {KAEUFER['ort'].upper()}", "",
                 f"LIEFERSCHEIN NR. {kopf['lsnr']:<14}DATUM: {datum('L3', kopf['datum'])}",
                 f"IHRE BESTELLUNG: {kopf['bestnr']}   UNSERE AB: {kopf['abnr']}", "", "-" * 92,
                 f"{'POS':<4}{'ARTIKEL':<14}{'BEZEICHNUNG':<40}{'MENGE':>7} {'ME':<3} BEMERKUNG", "-" * 92]
        for z in zeilen:
            lines.append(f"{z['anzeige']:<4}{z['art']:<14}{z['bez'].upper()[:39]:<40}{z['menge']:>7} {eh(z['eh']):<3} {z['bemerkung'].upper()}")
        lines += ["-" * 92, "", "WARE ERHALTEN: ________________________   DATUM: ____________"]
        body = f"<div class=s><pre>{h(chr(10).join(lines))}</pre></div>"
        return SEITE.format(css=CSS[layout], body=body)
    titel = {"L1": "Lieferschein", "L2": "Lieferschein", "L4": "Lieferschein", "L5": "Delivery note <span>/ Lieferschein</span>"}[layout]
    kopfzeilen = {
        "L1": f"Lieferschein-Nr. {kopf['lsnr']}<br>Datum {datum('L1', kopf['datum'])}<br>Ihre Bestellung {kopf['bestnr']}<br>Unsere AB {kopf['abnr']}",
        "L2": f"Lieferschein {kopf['lsnr']}<br>{h(L['ort'])}, {datum('L2', kopf['datum'])}<br>Ihre Bestellung {kopf['bestnr']}<br>Unser Auftrag {kopf['abnr']}",
        "L4": f"Lieferschein {kopf['lsnr']}<br>Datum: {datum('L4', kopf['datum'])}<br>Ihre Bestellung: {kopf['bestnr']}<br>Auftrag: {kopf['abnr']}",
        "L5": f"No. / Nr. {kopf['lsnr']}<br>Date / Datum {datum('L5', kopf['datum'])}<br>Your order / Ihre Bestellung {kopf['bestnr']}<br>Order confirmation / AB {kopf['abnr']}",
    }[layout]
    kopfspalten = {"L1": ["Pos.", "Artikel-Nr.", "Bezeichnung", "Menge", "Einh.", "Bemerkung"],
                   "L2": ["Pos.", "Artikel", "Bezeichnung", "Menge", "Einheit", "Bemerkung"],
                   "L4": ["Nr", "Artikel", "Beschreibung", "Menge", "Einheit", "Hinweis"],
                   "L5": ["Line", "Item no. / Art.-Nr.", "Description / Bezeichnung", "Qty / Menge", "Unit", "Remark / Bemerkung"]}[layout]
    th = "".join(f"<th{' class=r' if s.startswith(('Menge', 'Qty')) else ''}>{s}</th>" for s in kopfspalten)
    rows = "".join(f"<tr><td>{z['anzeige']}</td><td>{h(z['art'])}</td><td>{h(z['bez'])}</td><td class=r>{z['menge']}</td>"
                   f"<td>{h(eh(z['eh']))}</td><td>{h(z['bemerkung'])}</td></tr>" for z in zeilen)
    css_tab = {"L1": "pos", "L2": "pos", "L4": "", "L5": "pos"}[layout]
    extra = "table.pos{width:100%;border-collapse:collapse;margin-top:6mm}table.pos th{text-align:left;border-bottom:1px solid #333;padding:1.5mm}table.pos td{padding:1.5mm;border-bottom:1px solid #ccc}.r{text-align:right}"
    marke = {"L1": f"<div class=logo>QUELLMOOS<small>{h(L['name'])}</small></div>",
             "L2": f"<div class=kopfz><b>{h(L['name'])}</b><br>{h(L['strasse'])} · {L['plz']} {h(L['ort'])}</div>",
             "L4": f"<div class=marke>Senkbach<span>.</span></div><div>{h(L['name'])}</div>",
             "L5": f"<div class=firm>MOORLACH</div>{h(L['name'])}"}[layout]
    body = f"""<div class=s style="padding:16mm 18mm">{marke}<div style="display:flex;justify-content:space-between;margin-top:12mm">
<div>{KAEUFER['name']}<br>Warenannahme<br>{h(KAEUFER['strasse'])}<br>{KAEUFER['plz']} {h(KAEUFER['ort'])}</div><div>{kopfzeilen}</div></div>
<h1>{titel}</h1><table class="{css_tab}" style="width:100%"><tr>{th}</tr>{rows}</table>
<p style="margin-top:14mm">Ware erhalten: ______________________ &nbsp; Datum: __________</p></div>"""
    return SEITE.format(css=CSS[layout] + extra, body=body)

# ---------------------------------------------------------------- Rendern


def chrome(args, profil):
    r = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
                        f"--user-data-dir={profil}", *args], capture_output=True, timeout=120)
    if r.returncode != 0:
        raise SystemExit(f"Chrome-Fehler {r.returncode}: {r.stderr.decode(errors='replace')[-400:]}")


def text_pdf(html_pfad, ziel, profil):
    chrome(["--no-pdf-header-footer", f"--print-to-pdf={ziel}", html_pfad.as_uri()], profil)


def bild_pdf(html_pfad, ziel, profil, rng, tmp):
    png = tmp / (ziel.stem + ".png")
    chrome(["--window-size=794,1123", "--force-device-scale-factor=2.0833333", f"--screenshot={png}",
            html_pfad.as_uri()], profil)
    im = Image.open(png).convert("L")
    winkel = rng.uniform(0.6, 1.4) * rng.choice([-1, 1])
    im = im.rotate(winkel, resample=Image.BICUBIC, expand=False, fillcolor=255)
    im = im.point(lambda v: int(28 + v * 0.87))
    rauschen = Image.effect_noise(im.size, 40)
    im = Image.blend(im, rauschen, 0.07).filter(ImageFilter.GaussianBlur(0.55))
    puffer = io.BytesIO()
    im.save(puffer, "JPEG", quality=72, dpi=(200, 200))
    jpeg = puffer.getvalue()
    pdf_mit_jpeg(jpeg, im.size, ziel)
    return {"winkel_grad": round(winkel, 2), "pixel": list(im.size), "jpeg_byte": len(jpeg),
            "jpeg_sha256": hashlib.sha256(jpeg).hexdigest()}


def pdf_mit_jpeg(jpeg, groesse, ziel):
    """Einseitiges PDF (A4), Seite = ein Graustufen-JPEG mit /Filter /DCTDecode, keine Textebene."""
    b, hoehe = groesse
    inhalt = b"q 595.28 0 0 841.89 0 0 cm /Im0 Do Q"
    objekte = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>",
        (f"<< /Type /XObject /Subtype /Image /Width {b} /Height {hoehe} /ColorSpace /DeviceGray "
         f"/BitsPerComponent 8 /Filter /DCTDecode /Length {len(jpeg)} >>\nstream\n").encode() + jpeg + b"\nendstream",
        f"<< /Length {len(inhalt)} >>\nstream\n".encode() + inhalt + b"\nendstream",
        b"<< /Producer (Testscanner R-2610, erfunden) /Title (Scan) >>",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    lagen = []
    for n, o in enumerate(objekte, start=1):
        lagen.append(out.tell())
        out.write(f"{n} 0 obj\n".encode() + o + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objekte) + 1}\n0000000000 65535 f \n".encode())
    for lage in lagen:
        out.write(f"{lage:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objekte) + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    ziel.write_bytes(out.getvalue())

# ---------------------------------------------------------------- Hauptlauf


def main():
    rng = random.Random(SEED)
    best = bestellungen_bauen(rng)
    for unter in ("eingang", "quelle"):
        shutil.rmtree(ZIEL / unter, ignore_errors=True)
        (ZIEL / unter).mkdir(parents=True)

    # bestellungen.csv
    kopf = ["Bestell-Nr.", "Pos.", "Lieferant", "Artikel-Nr.", "Bezeichnung", "Menge", "Einheit", "Preis/Einheit",
            "Wunschtermin", "Zahlungsziel", "Incoterm"]
    z = [";".join(kopf)]
    for o in best.values():
        for p in o["pos"]:
            stellen = 4 if o["sid"] == "S3" else 2
            z.append(";".join([o["nr"], str(p["pos"]), LIEFERANTEN[o["sid"]]["name"], p["art"], p["bez"], str(p["menge"]),
                               p["eh"], zahl_de(p["preis"], stellen).replace(".", ""), p["wunsch"].strftime("%d.%m.%Y"),
                               ZAHLUNGSZIEL[o["zz"]], o["inc"]]))
    (ZIEL / "bestellungen.csv").write_text("\n".join(z) + "\n", encoding="utf-8")

    soll = [["Beleg", "Pos.", "Feld", "Soll", "Ist", "art"]]
    rand = [["Beleg", "Pos.", "Feld", "Soll", "Ist", "Grund"]]
    manifest = []
    abnr_von = {}
    tmp = Path(tempfile.mkdtemp(prefix="r2610-"))
    profil = tmp / "chrome-profil"
    scan_nr = 0
    try:
        for k, (aid, oid, sid, bild, abw, rf) in enumerate(ABS):
            L, layout = LIEFERANTEN[sid], LIEFERANTEN[sid]["layout"]
            abnr = {"L1": f"26-{4471 + k * 7}", "L2": f"2026/{1002 + k * 3}", "L3": f"{771203 + k * 11}",
                    "L4": f"2026-11-{40 + k:04d}", "L5": f"OC-26-{3318 + k * 5}"}[layout]
            if oid:
                o = best[oid]
                abnr_von[oid] = abnr
                bestnr, bestdatum, zz, inc = o["nr"], o["datum"], o["zz"], o["inc"]
                positionen = [dict(p) for p in o["pos"]]
            else:
                bestnr, bestdatum, zz, inc = UNBEKANNT, dt.date(2026, 10, 14), "S10_3_N45", "DDP"
                positionen = [{"pos": i + 1, "art": a, "bez": b, "eh": e, "preis": D(pr), "menge": m, "wunsch": w}
                              for i, ((a, b, e, pr), m, w) in enumerate(zip(KATALOG["S5"][3:5], [4, 10],
                                                                          [dt.date(2026, 11, 24)] * 2))]
            datum_ab = bestdatum + dt.timedelta(days=3 + k % 4)
            if not oid:
                datum_ab = dt.date(2026, 10, 21)
            while not arbeitstag(datum_ab):
                datum_ab += dt.timedelta(days=1)
            if bild:
                scan_nr += 1
                name = f"Scan_{datum_ab.strftime('%Y%m%d')}_{scan_nr:04d}.pdf"
            else:
                name = {"L1": f"AB_{abnr}.pdf", "L2": f"Auftragsbestaetigung_{abnr.replace('/', '-')}.pdf",
                        "L3": f"AB{abnr}.pdf", "L4": f"AB_{abnr}.pdf", "L5": f"{abnr}.pdf"}[layout]
            maxpos = max(positionen, key=lambda p: p["preis"])["pos"]
            rf = [(f, maxpos if pp == "max" else pp, w) for f, pp, w in rf]
            aend = {(f, p): w for f, p, w in abw + rf}
            zeilen = []
            for p in positionen:
                if ("position", p["pos"]) in aend:
                    soll.append([name, str(p["pos"]), "position", p["art"], "", "abweichung"])
                    continue
                rel = aend.get(("preis", p["pos"]), D(0))
                preis = preis_ab(layout, p["preis"], rel) if p["eh"] == "Stk" or layout != "L3" else p["preis"]
                menge = aend.get(("menge", p["pos"]), p["menge"])
                termin = aend.get(("termin", p["pos"]), p["wunsch"])
                anzeige = {"L1": str(p["pos"]), "L2": str(p["pos"] * 10), "L3": f"{p['pos']:03d}", "L4": str(p["pos"]),
                           "L5": str(p["pos"])}[layout]
                zeilen.append({**p, "anzeige": anzeige, "preis": preis, "menge": menge, "termin": termin})
                stellen = 4 if sid == "S3" else 2
                for (f, pp, w), ziel_liste in [(x, soll) for x in abw] + [(x, rand) for x in rf]:
                    if pp != p["pos"]:
                        continue
                    if f == "preis":
                        prozent = (preis - p["preis"]) / p["preis"] * 100
                        if ziel_liste is soll:
                            assert abs(prozent) > D("0.5"), (name, pp, prozent)
                        else:
                            assert D(0) < abs(prozent) < D("0.5"), (name, pp, prozent)
                        zeile = [name, str(pp), "preis", zahl_de(p["preis"], stellen), zahl_de(preis, stellen)]
                        grund = f"Preis {prozent:+.2f} % (Toleranz ±0,5 %)".replace(".", ",")
                    elif f == "menge":
                        zeile = [name, str(pp), "menge", str(p["menge"]), str(menge)]
                        grund = ""
                    else:
                        zeile = [name, str(pp), "termin", p["wunsch"].strftime("%d.%m.%Y"), termin.strftime("%d.%m.%Y")]
                        grund = "Termin innerhalb ±2 Arbeitstage (Bayern)"
                    ziel_liste.append(zeile + (["abweichung"] if ziel_liste is soll else [grund]))
            for f, pp, w in abw:
                if f == "zahlungsziel":
                    soll.append([name, "", "zahlungsziel", ZAHLUNGSZIEL[zz], ZAHLUNGSZIEL[w], "abweichung"])
                    zz = w
                elif f == "incoterm":
                    soll.append([name, "", "incoterm", inc, w, "abweichung"])
                    inc = w
                elif f == "bestell_nr":
                    soll.append([name, "", "bestell_nr", "", w, "abweichung"])
            summe = sum(zz_["menge"] * zz_["preis"] for zz_ in zeilen)
            doc = ab_html(layout, L, {"abnr": abnr, "datum": datum_ab, "bestnr": bestnr, "bestdatum": bestdatum,
                                      "zz": zz, "inc": inc}, zeilen, summe)
            manifest.append(rendern(doc, name, "ab", aid, sid, layout, bild, oid, rng, tmp, profil))

        for k, (lid, oid, bild, abw) in enumerate(LSS):
            o = best[oid]
            sid = o["sid"]
            L, layout = LIEFERANTEN[sid], LIEFERANTEN[sid]["layout"]
            lsnr = {"L1": f"LS-{55102 + k * 13}", "L2": f"{2026}-L{301 + k}", "L3": f"{884120 + k * 9}",
                    "L4": f"LS-2026-{1200 + k}", "L5": f"DN-26-{7004 + k * 3}"}[layout]
            datum_ls = max(p["wunsch"] for p in o["pos"]) - dt.timedelta(days=1)
            while not arbeitstag(datum_ls):
                datum_ls -= dt.timedelta(days=1)
            if bild:
                scan_nr += 1
                name = f"Scan_{datum_ls.strftime('%Y%m%d')}_{scan_nr:04d}.pdf"
            else:
                name = f"Lieferschein_{lsnr.replace('/', '-')}.pdf"
            zeilen = []
            for p in o["pos"]:
                menge, teil = abw.get(p["pos"], (p["menge"], False))
                bem = ""
                if teil:
                    rest = p["menge"] - menge
                    bem = {"L1": f"Teillieferung, Restmenge {rest} folgt", "L2": f"Teillieferung – Rest {rest} folgt",
                           "L3": f"TEILLIEFERUNG REST {rest} FOLGT", "L4": f"Teillieferung · Rest {rest} {p['eh']}. folgt",
                           "L5": f"Partial delivery / Teillieferung, Rest {rest} folgt"}[layout]
                anzeige = {"L1": str(p["pos"]), "L2": str(p["pos"] * 10), "L3": f"{p['pos']:03d}", "L4": str(p["pos"]),
                           "L5": str(p["pos"])}[layout]
                zeilen.append({**p, "anzeige": anzeige, "menge": menge, "bemerkung": bem})
                if menge != p["menge"]:
                    soll.append([name, str(p["pos"]), "menge", str(p["menge"]), str(menge), "status" if teil else "abweichung"])
            doc = ls_html(layout, L, {"lsnr": lsnr, "datum": datum_ls, "bestnr": o["nr"], "abnr": abnr_von[oid]}, zeilen)
            manifest.append(rendern(doc, name, "ls", lid, sid, layout, bild, oid, rng, tmp, profil))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    (ZIEL / "soll.csv").write_text("\n".join(";".join(r) for r in soll) + "\n", encoding="utf-8")
    (ZIEL / "randfaelle.csv").write_text("\n".join(";".join(r) for r in rand) + "\n", encoding="utf-8")
    (ZIEL / "quelle" / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(best)} Bestellungen, {sum(len(o['pos']) for o in best.values())} Positionen, "
          f"{len(manifest)} PDFs, {len(soll) - 1} Zeilen soll.csv, {len(rand) - 1} Randfaelle")


def rendern(doc, name, typ, kennung, sid, layout, bild, oid, rng, tmp, profil):
    quelle = ZIEL / "quelle" / (Path(name).stem + ".html")
    quelle.write_text(doc, encoding="utf-8")
    eintrag = {"datei": name, "typ": typ, "kennung": kennung, "lieferant": LIEFERANTEN[sid]["name"], "layout": layout,
               "bild": bild, "bestellung": oid, "quelle": quelle.name,
               "quelle_sha256": hashlib.sha256(doc.encode("utf-8")).hexdigest()}
    if bild:
        eintrag.update(bild_pdf(quelle, ZIEL / "eingang" / name, profil, rng, tmp))
        twin = ZIEL / "quelle" / (Path(name).stem + "_textfassung.pdf")
        text_pdf(quelle, twin, profil)
        eintrag["textfassung"] = twin.name
    else:
        text_pdf(quelle, ZIEL / "eingang" / name, profil)
    return eintrag


if __name__ == "__main__":
    main()
