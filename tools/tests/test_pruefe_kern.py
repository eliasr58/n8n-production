"""Tests fuer tools/pruefe-kern.py, vor allem die wiederverwendeten Module (kern/WIEDERVERWENDET).

Jeder Test baut einen kleinen workflows-Ordner in einem temporaeren Verzeichnis; alle Inhalte erfunden.
"""
import importlib.util
import json
import pathlib
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location("pruefe_kern", pathlib.Path(__file__).resolve().parents[1] / "pruefe-kern.py")
pk = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pk)

A = "function a() { return 1; }\n"
B = "function b() { return 2; }\n"
FREMD = "function f() { return 3; }\n"


def export(pfad, *code):
    nodes = [{"name": "N%d" % i, "type": "n8n-nodes-base.code", "parameters": {"jsCode": c + pk.MARKE + " ====\nreturn [];\n"}}
             for i, c in enumerate(code)]
    pfad.write_text(json.dumps({"nodes": nodes}), encoding="utf-8")


class PruefeKern(unittest.TestCase):
    def baue(self, liste=None, fremd=FREMD):
        wurzel = pathlib.Path(self.tmp.name)
        (wurzel / "quelle" / "kern").mkdir(parents=True)
        (wurzel / "quelle" / "kern" / "f.js").write_text(fremd, encoding="utf-8")
        (wurzel / "neu" / "kern").mkdir(parents=True)
        (wurzel / "neu" / "workflows").mkdir()
        (wurzel / "neu" / "kern" / "a.js").write_text(A, encoding="utf-8")
        (wurzel / "neu" / "kern" / "b.js").write_text(B, encoding="utf-8")
        if liste is not None:
            (wurzel / "neu" / "kern" / "WIEDERVERWENDET").write_text(liste, encoding="utf-8")
        return wurzel / "neu"

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_ohne_liste_wie_bisher(self):
        o = self.baue()
        export(o / "workflows" / "w.json", A + "\n" + B)
        zeilen, fehler = pk.pruefe(o)
        self.assertEqual(fehler, 0)
        self.assertIn("  gleich   w.json / N0: a.js, b.js", zeilen)
        self.assertEqual(zeilen[-1], "  2 Module, 2 in Code-Nodes, 1 Code-Nodes mit Kernteil, 0 Fehler")

    def test_testdatei_in_kern_ist_kein_modul(self):
        o = self.baue()
        (o / "kern" / "a_test.js").write_text("require('./a.js');\n", encoding="utf-8")
        export(o / "workflows" / "w.json", A + "\n" + B)
        zeilen, fehler = pk.pruefe(o)
        self.assertEqual(fehler, 0)
        self.assertEqual(zeilen[-1], "  2 Module, 2 in Code-Nodes, 1 Code-Nodes mit Kernteil, 0 Fehler")

    def test_wiederverwendetes_modul_gleich(self):
        o = self.baue("# Kommentar\n../../quelle/kern/f.js\n")
        export(o / "workflows" / "w.json", FREMD + "\n" + A + "\n" + B)
        zeilen, fehler = pk.pruefe(o)
        self.assertEqual(fehler, 0)
        self.assertIn("  gleich   w.json / N0: quelle/f.js, a.js, b.js", zeilen)
        self.assertEqual(zeilen[-1], "  2 Module, 2 in Code-Nodes, 1 wiederverwendet (1 in Code-Nodes), 1 Code-Nodes mit Kernteil, 0 Fehler")

    def test_ohne_liste_ist_fremdes_modul_ungleich(self):
        o = self.baue()
        export(o / "workflows" / "w.json", FREMD + "\n" + A + "\n" + B)
        zeilen, fehler = pk.pruefe(o)
        self.assertEqual(fehler, 3)  # der Node ungleich, dazu a.js und b.js in keinem gleichen Node
        self.assertIn("  UNGLEICH w.json / N0: Kernteil besteht nicht aus ganzen Modulen von kern/", zeilen)

    def test_quelle_geaendert_ist_ungleich(self):
        o = self.baue("../../quelle/kern/f.js\n", fremd="function f() { return 4; }\n")
        export(o / "workflows" / "w.json", FREMD + "\n" + A + "\n" + B)
        zeilen, fehler = pk.pruefe(o)
        self.assertEqual(fehler, 3)
        self.assertIn("  UNGLEICH w.json / N0: Kernteil besteht nicht aus ganzen Modulen von kern/", zeilen)

    def test_pfad_ohne_datei_ist_fehler(self):
        o = self.baue("../../quelle/kern/gibt-es-nicht.js\n")
        export(o / "workflows" / "w.json", A + "\n" + B)
        zeilen, fehler = pk.pruefe(o)
        self.assertEqual(fehler, 1)
        self.assertIn("  FEHLER wiederverwendetes Modul fehlt: ../../quelle/kern/gibt-es-nicht.js", zeilen)

    def test_eigenes_modul_muss_weiter_in_einem_node_stehen(self):
        o = self.baue("../../quelle/kern/f.js\n")
        export(o / "workflows" / "w.json", FREMD + "\n" + A)
        zeilen, fehler = pk.pruefe(o)
        self.assertEqual(fehler, 1)
        self.assertIn("  FEHLT    kern/b.js steht in keinem Code-Node", zeilen)

    def test_modul_nur_in_anderem_workflow_fehlt_nicht(self):
        # quelle/f.js steht in keinem Code-Node von quelle, aber neu traegt es (WIEDERVERWENDET): kein Fehler (08.12.2026,
        # artikelliste.js der Bestellerfassung steht seit dem Listenleser liste.js nur noch im Belegabgleich)
        o = self.baue("../../quelle/kern/f.js\n")
        export(o / "workflows" / "w.json", FREMD + "\n" + A + "\n" + B)
        q = o.parent / "quelle"
        (q / "kern" / "g.js").write_text("function g() { return 4; }\n", encoding="utf-8")
        (q / "workflows").mkdir()
        export(q / "workflows" / "q.json", "function g() { return 4; }\n")
        self.assertEqual(pk.fremd_benutzt(o), {"quelle/f.js"})
        zeilen, fehler = pk.pruefe(q)
        self.assertEqual(fehler, 1, "ohne Wissen ueber andere Workflows wie bisher")
        zeilen, fehler = pk.pruefe(q, anderswo={"quelle/f.js"})
        self.assertEqual(fehler, 0)
        self.assertIn("  nur dort  kern/f.js steht nur in Code-Nodes anderer Workflows (WIEDERVERWENDET)", zeilen)
        self.assertEqual(pk.main([str(o.parent)]), 0)

    def test_modul_in_keinem_workflow_bleibt_fehler(self):
        o = self.baue()
        export(o / "workflows" / "w.json", A + "\n" + B)
        q = o.parent / "quelle"
        (q / "workflows").mkdir()
        (q / "kern" / "g.js").write_text("function g() { return 4; }\n", encoding="utf-8")
        export(q / "workflows" / "q.json", "function g() { return 4; }\n")
        self.assertEqual(pk.main([str(o.parent)]), 1, "f.js traegt niemand")


if __name__ == "__main__":
    unittest.main()
