"""Tests fuer die OOXML-Konstanten in tools/sanitize.py (Bestellerfassung, kern/excel.js).

Die sechs festen Beziehungspfade von Office Open XML sehen fuer die Restpruefung wie ein Zufallswert aus. Sie gelten als
harmlos - nur im Wortlaut. Ein echter Zufallswert gleicher Laenge wird weiter gemeldet.
"""
import pathlib, sys, unittest

WURZEL = pathlib.Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(WURZEL / "tools"))
import sanitize  # noqa: E402

PFADE = [
    "org/officeDocument/2006/relationships",
    "officeDocument/2006/relationships",
    "officeDocument/2006/relationships/officeDocument",
    "officeDocument/2006/relationships/worksheet",
    "officeDocument/2006/relationships/styles",
    "officeDocument/2006/relationships/sharedStrings",
]
# so stehen sie in excel.js
ZEILEN = [
    "'xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">' +",
    "'<Relationship Id=\"rId1\" Type=\"' + ns + 'officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/>' +",
    "'<workbook xmlns=\"' + ns + 'spreadsheetml/2006/main\" xmlns:r=\"' + ns + 'officeDocument/2006/relationships\">' +",
    "'<Relationship Id=\"rId1\" Type=\"' + ns + 'officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/>' +",
    "'<Relationship Id=\"rId2\" Type=\"' + ns + 'officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>' +",
    "'<Relationship Id=\"rId3\" Type=\"' + ns + 'officeDocument/2006/relationships/sharedStrings\" Target=\"sharedStrings.xml\"/>' +",
]


class OoxmlKonstanten(unittest.TestCase):
    def test_ohne_konstante_wuerde_jeder_pfad_gemeldet(self):
        # Positivkontrolle: das Suchmuster trifft jeden der sechs Pfade
        for p in PFADE:
            self.assertTrue(sanitize.ZUFALL.fullmatch(p), p)

    def test_die_sechs_pfade_sind_harmlos(self):
        for z in ZEILEN:
            self.assertEqual(sanitize.restpruefung(z, "x"), [], z)

    def test_zufallswert_gleicher_laenge_wird_weiter_gemeldet(self):
        for p in PFADE:
            falsch = ("Xq7" * 20)[:len(p)]  # nicht hexadezimal, damit nur die Zufallswert-Regel greift
            self.assertEqual(len(falsch), len(p))
            funde = sanitize.restpruefung("'" + falsch + "'", "x")
            self.assertEqual([f.split(": ")[1] for f in funde], ["Zufallswert"], p)

    def test_nur_im_wortlaut(self):
        # ein Pfad mit angehaengtem Zufallsteil ist keine bekannte Konstante
        funde = sanitize.restpruefung("officeDocument/2006/relationships/Xy9Q", "x")
        self.assertEqual(len(funde), 1)


if __name__ == "__main__":
    unittest.main()
