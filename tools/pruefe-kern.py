#!/usr/bin/env python3
"""Prueft, dass die Kernlogik in kern/ byte-gleich in den Code-Nodes der Exporte steht.

    python3 tools/pruefe-kern.py [workflows-ordner]

Fuer jeden Ordner workflows/<name>/ mit kern/*.js werden alle Exporte workflows/<name>/workflows/*.json gelesen,
auch die inline eingebetteten Unterlaeufe (executeWorkflow mit source "parameter"). Ein Code-Node mit der Marke
"// ==== Treiber, nicht Teil des Kerns" traegt vor der Marke eine Folge ganzer Kernmodule, mit "\\n" verbunden.

Geprueft wird in beide Richtungen:
  1. Jeder Kernteil eines Code-Nodes besteht genau aus ganzen Modulen von kern/ (sonst: Abweichung im Node).
  2. Jedes Modul in kern/ steht in mindestens einem Code-Node (sonst: Modul fehlt in den Exporten).
Ein Workflow mit kern/, aber ohne Code-Node mit Marke, gilt als Fehler: ohne Gegenstand meldet ein Pruefer sonst gruen.

Ein Modul, das in keinem Code-Node des eigenen Ordners steht, aber in einem anderen Workflow ueber dessen WIEDERVERWENDET
(seit 08.12.2026: artikelliste.js der Bestellerfassung, die der Belegabgleich traegt, die Bestellerfassung selbst seit liste.js
nicht mehr), fehlt nicht: "nur dort". main() sammelt dafuer zuerst, welche wiederverwendeten Module wo in Code-Nodes stehen.

Wiederverwendete Module: Steht in kern/ eine Datei WIEDERVERWENDET (je Zeile ein Pfad relativ zu kern/, "#" leitet einen
Kommentar ein), duerfen die Code-Nodes auch diese Module tragen, byte-gleich mit der Quelle im anderen Ordner. Sie heissen
in der Ausgabe "<ordner>/<datei>"; Pruefung 2 gilt fuer sie nicht (die prueft ihr eigener Ordner). Ein Pfad ohne Datei
ist ein Fehler.

Exit 0: alles gleich. Exit 1: mindestens eine Abweichung, ein fehlendes Modul oder ein Ordner ohne Pruefgegenstand.
"""
import json, pathlib, sys

MARKE = "\n// ==== Treiber, nicht Teil des Kerns"


def zerlege(teil, module):
    """Kernteil -> Liste der Modulnamen, oder None, wenn er nicht genau aus ganzen Modulen besteht."""
    aus, pos = [], 0
    while pos < len(teil):
        treffer = [n for n, t in module.items() if teil.startswith(t, pos)]
        if not treffer:
            return None
        n = max(treffer, key=lambda x: len(module[x]))
        aus.append(n)
        pos += len(module[n])
        if pos < len(teil):
            if teil[pos] != "\n":
                return None
            pos += 1
    return aus


def code_nodes(nodes, pfad):
    for n in nodes:
        typ = n.get("type", "")
        par = n.get("parameters", {})
        if typ.endswith(".code") and MARKE in par.get("jsCode", ""):
            yield pfad + " / " + n["name"], par["jsCode"].split(MARKE)[0]
        if typ.endswith(".executeWorkflow") and par.get("source") == "parameter":
            sub = json.loads(par["workflowJson"])
            yield from code_nodes(sub.get("nodes", []), pfad + " / " + n["name"] + " (inline)")


def wiederverwendet(ordner):
    """kern/WIEDERVERWENDET -> ({"<ordner>/<datei>": Text}, [Fehlerzeilen])."""
    liste = ordner / "kern" / "WIEDERVERWENDET"
    fremd, fehler = {}, []
    if not liste.is_file():
        return fremd, fehler
    for zeile in liste.read_text(encoding="utf-8").splitlines():
        z = zeile.split("#", 1)[0].strip()
        if not z:
            continue
        p = (ordner / "kern" / z).resolve()
        if not p.is_file() or p.suffix != ".js":
            fehler.append(f"  FEHLER wiederverwendetes Modul fehlt: {z}")
            continue
        fremd[p.parent.parent.name + "/" + p.name] = p.read_bytes().decode("utf-8")
    return fremd, fehler


def kern_module(ordner):
    """kern/*.js -> {Name: Text}, ohne Testdateien "*_test.js" (seit 09.12.2026: wochenbericht_pdf_test.js liegt neben der
    Vorlage, weil es sie unter ./wochenbericht_pdf.js laedt; es ist kein Modul eines Code-Nodes)."""
    return {p.name: p.read_bytes().decode("utf-8") for p in sorted((ordner / "kern").glob("*.js"))
            if not p.name.endswith("_test.js")}


def fremd_benutzt(ordner):
    """Welche wiederverwendeten Module ("<ordner>/<datei>") stehen in Code-Nodes der Exporte dieses Workflows?"""
    module = kern_module(ordner)
    fremd, _ = wiederverwendet(ordner)
    alle = dict({n: t for n, t in module.items() if t}, **{n: t for n, t in fremd.items() if t})
    aus = set()
    for export in sorted((ordner / "workflows").glob("*.json")):
        wf = json.loads(export.read_text(encoding="utf-8"))
        for _, teil in code_nodes(wf.get("nodes", []), export.name):
            aus.update(n for n in (zerlege(teil, alle) or []) if n in fremd)
    return aus


def pruefe(ordner, anderswo=frozenset()):
    """Gibt (zeilen, fehler) fuer einen Workflow-Ordner zurueck; anderswo: wiederverwendete Module in anderen Workflows."""
    module = kern_module(ordner)
    zeilen, fehler, benutzt, anzahl = [], 0, set(), 0
    leer = [n for n, t in module.items() if not t]
    for n in leer:
        zeilen.append(f"  FEHLER leeres Modul: kern/{n}")
        fehler += 1
    module = {n: t for n, t in module.items() if t}
    fremd, fehlzeilen = wiederverwendet(ordner)
    zeilen += fehlzeilen
    fehler += len(fehlzeilen)
    alle = dict(module, **{n: t for n, t in fremd.items() if t})
    for export in sorted((ordner / "workflows").glob("*.json")):
        wf = json.loads(export.read_text(encoding="utf-8"))
        for pfad, teil in code_nodes(wf.get("nodes", []), export.name):
            anzahl += 1
            liste = zerlege(teil, alle)
            if liste is None:
                zeilen.append(f"  UNGLEICH {pfad}: Kernteil besteht nicht aus ganzen Modulen von kern/")
                fehler += 1
            else:
                benutzt.update(liste)
                zeilen.append(f"  gleich   {pfad}: {', '.join(liste)}")
    if anzahl == 0:
        zeilen.append("  FEHLER kein Code-Node mit Kernteil in workflows/*.json")
        fehler += 1
    for n in sorted(set(module) - benutzt):
        if f"{ordner.name}/{n}" in anderswo:
            zeilen.append(f"  nur dort  kern/{n} steht nur in Code-Nodes anderer Workflows (WIEDERVERWENDET)")
            continue
        zeilen.append(f"  FEHLT    kern/{n} steht in keinem Code-Node")
        fehler += 1
    zusatz = f", {len(fremd)} wiederverwendet ({len(benutzt & set(fremd))} in Code-Nodes)" if fremd else ""
    zeilen.append(f"  {len(module)} Module, {len(benutzt & set(module))} in Code-Nodes{zusatz}, {anzahl} Code-Nodes mit "
                  f"Kernteil, {fehler} Fehler")
    return zeilen, fehler


def main(argv):
    wurzel = pathlib.Path(argv[0]) if argv else pathlib.Path(__file__).resolve().parent.parent / "workflows"
    ordner = sorted(p for p in wurzel.iterdir() if (p / "kern").is_dir())
    if not ordner:
        print(f"Kein Workflow mit kern/ unter {wurzel}", file=sys.stderr)
        return 1
    gesamt = 0
    anderswo = set().union(*(fremd_benutzt(o) for o in ordner))
    for o in ordner:
        zeilen, fehler = pruefe(o, anderswo)
        print(o.name)
        print("\n".join(zeilen))
        gesamt += fehler
    print(f"{len(ordner)} Workflows mit kern/ geprueft, {gesamt} Fehler")
    return 1 if gesamt else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
