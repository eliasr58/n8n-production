"""Tests fuer tools/n8n-abgleich.py: die Auswertung der Unterschiede zwischen Server (bereinigt) und Repository.

Der Abruf ueber die API ist nicht Teil der Tests (braucht eine Instanz); belegt ist er im Abgleich am Server. Inhalte erfunden.
"""
import importlib.util
import json
import pathlib
import unittest

SPEC = importlib.util.spec_from_file_location("abgleich", pathlib.Path(__file__).resolve().parents[1] / "n8n-abgleich.py")
ab = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ab)

WF = {"name": "W", "nodes": [{"name": "A", "parameters": {"x": 1}}, {"name": "B", "parameters": {"y": 2}}],
      "connections": {"A": {"main": [[{"node": "B", "type": "main", "index": 0}]]}}, "settings": {"executionOrder": "v1"}}


def text(w):
    return json.dumps(w, ensure_ascii=False, indent=2)


class Unterschiede(unittest.TestCase):
    def test_gleich(self):
        self.assertEqual(ab.unterschiede(text(WF), text(WF)), [])

    def test_ein_parameter_anders(self):
        w = json.loads(text(WF))
        w["nodes"][1]["parameters"]["y"] = 3
        self.assertEqual(ab.unterschiede(text(WF), text(w)), ["Knoten anders: B"])

    def test_knoten_nur_einer_seite_und_feld(self):
        w = json.loads(text(WF))
        w["nodes"].append({"name": "C", "parameters": {}})
        w["settings"]["errorWorkflow"] = "x"
        self.assertEqual(ab.unterschiede(text(WF), text(w)), ["Knoten nur Repository: C", "Feld anders: settings"])
        self.assertEqual(ab.unterschiede(text(w), text(WF)), ["Knoten nur Server: C", "Feld anders: settings"])

    def test_reihenfolge_der_schluessel_zaehlt_nicht_als_inhalt(self):
        w = {k: WF[k] for k in reversed(list(WF))}
        self.assertEqual(ab.unterschiede(text(WF), text(w)), [])


if __name__ == "__main__":
    unittest.main()
