#!/usr/bin/env bash
umask 077

PING_DATEI=/root/.healthcheck-system-url
[ -r "$PING_DATEI" ] || { echo "Ping-URL fehlt"; logger -t roehrner-monitor "Ping-URL fehlt ($0), Exit 1"; exit 1; }
PING=$(cat "$PING_DATEI")

fehler=""

# Seit 27.10.2026 (CJ-2710, Entscheidung Elias): `whisper-dienst` und
# `sms-signatur` sind entfernt - sie gehoerten nur zur alten Telefon-/SMS-
# Annahme. Mit ihnen entfaellt die Funktionsprobe fuer sms-signatur.
# Rueckweg: /root/backups/<SICHERUNG>
# Seit 14.12.2026 (Auftrag Elias, Ueberwachung ergaenzen): auch postfach und gotenberg (Rueckweg:
# /root/backups/<SICHERUNG>).
for c in n8n-caddy-1 n8n-n8n-1 n8n-postgres-1 n8n-postfach-1 n8n-gotenberg-1; do
  status=$(docker inspect -f '{{.State.Status}}' "$c" 2>/dev/null) || status="nicht vorhanden"
  [ "$status" = "running" ] || fehler="${fehler}Container ${c}: ${status}. "
done

# Formularannahme (seit 14.12.2026): n8n antwortet intern (127.0.0.1:5678, ohne Caddy) am Pfad des Bestellformulars wie ein
# registriertes Formular mit Anmeldung - 401 mit "Basic realm=\"Enter credentials\"" (die Anmeldung des Formulars in n8n) oder 200.
# 404 heisst: Formular nicht registriert (Ablauf aus); 5xx oder keine Antwort: n8n gestoert. Belegt nicht, dass die Verarbeitung
# gelingt. Pfad aus FORMULAR_PFAD_DATEI (root, 600), nie ausgegeben.
FORMULAR_PFAD_DATEI=/root/.bestellformular-pfad
if [ -r "$FORMULAR_PFAD_DATEI" ]; then
  fpfad=$(tr -d ' \r\n' < "$FORMULAR_PFAD_DATEI")
  kopf=$(curl -s -o /dev/null -D - -m 10 "http://127.0.0.1:5678/form/${fpfad}" 2>/dev/null | tr -d '\r')
  fcode=$(printf '%s\n' "$kopf" | awk 'NR==1 {print $2}')
  if [ "$fcode" = 200 ] || { [ "$fcode" = 401 ] && printf '%s\n' "$kopf" | grep -qi '^www-authenticate: basic realm="enter credentials"'; }; then
    :
  else
    fehler="${fehler}Formularannahme: HTTP ${fcode:-keine Antwort}. "
  fi
else
  fehler="${fehler}Formularannahme: Pfaddatei fehlt. "
fi
# Formular von aussen (seit 14.12.2026, Auftrag Elias): der Weg ueber DNS, TLS und Caddy, ohne Zugangsdaten. Gueltig ist nur die
# Anmeldeabfrage von n8n (401 mit Basic realm="Enter credentials"). Caddys Sperre fuer andere Pfade (401 realm="restricted"), 404, 5xx,
# Zertifikats- oder Namensfehler (curl-Exit ungleich 0): gescheitert. Host aus der Umgebung des Caddy-Containers (DOMAIN), Pfad aus
# FORMULAR_PFAD_DATEI; beides nie ausgegeben. Sieht den Weg vom Server aus, nicht die Erreichbarkeit aus dem Internet von anderswo.
FORMULAR_HOST=$(docker exec n8n-caddy-1 printenv DOMAIN 2>/dev/null)
if [ -n "${FORMULAR_HOST}" ] && [ -n "${fpfad:-}" ]; then
  akopf=$(curl -s -o /dev/null -D - -m 15 "https://${FORMULAR_HOST}/form/${fpfad}" 2>/dev/null); arc=$?
  akopf=$(printf '%s' "$akopf" | tr -d '\r')
  acode=$(printf '%s\n' "$akopf" | awk 'NR==1 {print $2}')
  if [ "$arc" -ne 0 ]; then
    fehler="${fehler}Formular von aussen: curl-Fehler ${arc}. "
  elif [ "$acode" = 401 ] && printf '%s\n' "$akopf" | grep -qi '^www-authenticate: basic realm="enter credentials"'; then
    :
  else
    fehler="${fehler}Formular von aussen: HTTP ${acode:-keine Antwort}. "
  fi
else
  fehler="${fehler}Formular von aussen: Host oder Pfad nicht bestimmbar. "
fi
# Zertifikate (seit 14.12.2026): jede Domain, die Caddy ausliefert (Site-Adressen im Caddyfile, Variablen aus der Umgebung des
# Caddy-Containers aufgeloest), noch mindestens ZERT_TAGE gueltig - gelesen am Server ueber 127.0.0.1:443 mit SNI.
ZERT_TAGE=14
domains=""
for v in $(grep -oE '^\{\$[A-Z_]+\}' /opt/n8n/Caddyfile | tr -d '{}$'); do
  d=$(docker exec n8n-caddy-1 printenv "$v" 2>/dev/null) && [ -n "$d" ] && domains="$domains $d"
done
for d in $(grep -E '^[a-z0-9.-]+\.[a-z]{2,}[^{]*\{[[:space:]]*$' /opt/n8n/Caddyfile | awk '{print $1}' | tr -d ','); do
  domains="$domains $d"
done
[ -n "$domains" ] || fehler="${fehler}Zertifikat: keine Domain bestimmbar. "
for d in $domains; do
  if ! echo | timeout 15 openssl s_client -connect 127.0.0.1:443 -servername "$d" 2>/dev/null \
       | openssl x509 -noout -checkend $((ZERT_TAGE * 86400)) >/dev/null 2>&1; then
    fehler="${fehler}Zertifikat ${d}: weniger als ${ZERT_TAGE} Tage gueltig oder nicht lesbar. "
  fi
done
belegt=$(df --output=pcent / | tail -1 | tr -dc '0-9')
[ "$belegt" -lt 85 ] || fehler="${fehler}Datentraeger zu ${belegt} Prozent belegt. "

frei=$(free -m | awk '/^Mem:/ {print $7}')
[ "$frei" -gt 200 ] || fehler="${fehler}Nur ${frei} MB Arbeitsspeicher verfuegbar. "

juengstes=$(find /var/backups/roehrner -name 'roehrner-*.tar.gz.enc' -mmin -1560 2>/dev/null | wc -l)
[ "$juengstes" -gt 0 ] || fehler="${fehler}Keine Sicherung der letzten 26 Stunden. "

# Haertung 10.10.2026 (Diagnose der Alarme vom 08.10.): Bis dahin schrieb dieses
# Skript "OK - alle Pruefungen bestanden" auch dann, wenn der Ping gar nicht
# ankam - das Ergebnis von curl wurde nie ausgewertet, und der Lauf endete mit 0.
# Am 08.10. um 18:06:52Z lief der erste Versuch in eine Zeitueberschreitung der
# Namensaufloesung; ob die Wiederholung ankam, war am Server nicht zu sehen.
# Jetzt: Erfolg nur bei curl-Exit 0 und HTTP 200, sonst Journal-Zeile (Tag
# roehrner-monitor, ohne URL) und Exit ungleich 0. --retry-all-errors, weil ein
# DNS-Fehler (curl 6) fuer --retry allein nicht als voruebergehend gilt.
# Exit-Codes: 0 OK und Ping angekommen · 1 Pruefung gescheitert, /fail angekommen ·
#             2 Pruefung gescheitert, /fail NICHT angekommen · 3 OK, Ping NICHT angekommen.
# $1 = Ziel, $2 = Text (optional; ohne Text ein GET wie bisher). Setzt rc und http.
melde() {
  local daten=()
  [ -n "${2:-}" ] && daten=(--data-raw "$2")
  http=$(curl -fs -o /dev/null -w '%{http_code}' -m 10 --retry 3 --retry-all-errors "${daten[@]}" "$1" 2>/dev/null)
  rc=$?
  # Bei Wiederholungen kann -w je Versuch schreiben - es zaehlt der letzte.
  http=$(printf '%s' "${http:-000}" | tail -c 3)
  [ "$rc" -eq 0 ] && [ "$http" = 200 ]
}

if [ -n "$fehler" ]; then
  if melde "${PING}/fail" "$fehler"; then
    echo "FEHLER: $fehler"
    exit 1
  fi
  logger -t roehrner-monitor "/fail-Ping NICHT angekommen: curl-Exit $rc, HTTP $http, Exit 2 ($0)"
  echo "FEHLER: $fehler /fail-Ping nicht angekommen (curl-Exit $rc, HTTP $http)."
  exit 2
fi

if melde "$PING"; then
  echo "OK - alle Pruefungen bestanden"
  exit 0
fi
logger -t roehrner-monitor "Ping NICHT angekommen: curl-Exit $rc, HTTP $http, Exit 3 ($0)"
echo "FEHLER: alle Pruefungen bestanden, aber Ping nicht angekommen (curl-Exit $rc, HTTP $http)."
exit 3
