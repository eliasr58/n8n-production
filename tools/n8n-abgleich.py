#!/usr/bin/env python3
"""Vergleicht einen laufenden Workflow mit seinem Export im Repository.

Rein lesend. Holt den Workflow ueber die Public API wie tools/n8n-export.py, bereinigt ihn mit tools/sanitize.py wie beim
Export und vergleicht das Ergebnis Byte fuer Byte mit der Datei im Repository. Die Rohfassung liegt nur in einem temporaeren
Verzeichnis und ist nach dem Lauf geloescht.

    N8N_API_KEY=... python3 tools/n8n-abgleich.py http://127.0.0.1:5678 --id <workflow-id> \\
        --datei workflows/<name>/workflows/<name>.json

Ausgabe: "gleich" mit SHA-256 beider Seiten, oder "UNGLEICH" mit den Knoten, die sich unterscheiden (nur Namen).
Exit 0: gleich. Exit 1: ungleich. Exit 2: Abruf, Bereiniger oder Datei gescheitert.
"""
import argparse, hashlib, json, os, pathlib, subprocess, sys, tempfile
import urllib.error, urllib.request

WURZEL = pathlib.Path(__file__).resolve().parent.parent


def hole(basis, pfad, key):
    req = urllib.request.Request(basis.rstrip("/") + pfad, headers={"X-N8N-API-KEY": key, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def unterschiede(a_text, b_text):
    """Zwei Workflow-JSON-Texte -> Liste der Unterschiede (Knotennamen und Felder ausser nodes), leer bei gleichem Inhalt."""
    a, b = json.loads(a_text), json.loads(b_text)
    aus = []
    na = {n.get("name"): n for n in a.get("nodes", [])}
    nb = {n.get("name"): n for n in b.get("nodes", [])}
    for name in sorted(set(na) | set(nb)):
        if name not in na or name not in nb:
            aus.append(f"Knoten nur {'Server' if name in na else 'Repository'}: {name}")
        elif json.dumps(na[name], sort_keys=True) != json.dumps(nb[name], sort_keys=True):
            aus.append(f"Knoten anders: {name}")
    for feld in sorted((set(a) | set(b)) - {"nodes"}):
        if json.dumps(a.get(feld), sort_keys=True) != json.dumps(b.get(feld), sort_keys=True):
            aus.append(f"Feld anders: {feld}")
    return aus


def main():
    p = argparse.ArgumentParser(description="laufenden Workflow mit dem Export im Repository vergleichen")
    p.add_argument("basis", help="Basis-URL der Instanz, serverintern z. B. http://127.0.0.1:5678")
    p.add_argument("--id", required=True, help="Workflow-ID")
    p.add_argument("--datei", required=True, help="Export im Repository (relativ zur Wurzel oder absolut)")
    arg = p.parse_args()
    key = os.environ.get("N8N_API_KEY", "").strip()
    if not key:
        print("N8N_API_KEY fehlt.", file=sys.stderr)
        return 2
    datei = pathlib.Path(arg.datei)
    if not datei.is_absolute():
        datei = WURZEL / datei
    try:
        liste = hole(arg.basis, "/api/v1/workflows?limit=250", key).get("data", [])
    except (urllib.error.URLError, ValueError) as e:
        print(f"Abruf fehlgeschlagen: {type(e).__name__}", file=sys.stderr)
        return 2
    treffer = [w for w in liste if w.get("id") == arg.id]
    if len(treffer) != 1:
        print(f"Workflow {arg.id}: {len(treffer)} Treffer", file=sys.stderr)
        return 2
    with tempfile.TemporaryDirectory(prefix="n8n-abgleich-") as tmp:
        roh, sauber = pathlib.Path(tmp) / "roh.json", pathlib.Path(tmp) / "sauber.json"
        roh.write_text(json.dumps(treffer[0], ensure_ascii=False, indent=2), encoding="utf-8")
        r = subprocess.run([sys.executable, str(WURZEL / "tools" / "sanitize.py"), str(roh), str(sauber)],
                           capture_output=True, text=True)
        roh.unlink()
        if r.returncode != 0 or not sauber.is_file():
            print("Bereiniger meldet Restverdacht oder scheiterte; nichts verglichen.", file=sys.stderr)
            return 2
        server = sauber.read_bytes()
    repo = datei.read_bytes()
    h = lambda b: hashlib.sha256(b).hexdigest()[:16]
    if server == repo:
        print(f"gleich: Server (bereinigt) = {datei.relative_to(WURZEL) if datei.is_relative_to(WURZEL) else datei.name} | "
              f"{len(repo)} Byte | sha256 {h(server)} = {h(repo)}")
        return 0
    print(f"UNGLEICH: Server sha256 {h(server)} ({len(server)} Byte), Repository sha256 {h(repo)} ({len(repo)} Byte)")
    for z in unterschiede(server.decode("utf-8"), repo.decode("utf-8")) or ["Inhalt gleich, Form (Bytes) anders"]:
        print("  " + z)
    return 1


if __name__ == "__main__":
    sys.exit(main())
