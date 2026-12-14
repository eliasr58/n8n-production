#!/usr/bin/env python3
"""Postfach-Dienst der Bestellerfassung (Auftrag Elias 11.12.2026, Block 1 von 5, Entscheidung Elias: eigener Dienst).

Kleiner HTTP-Dienst im Docker-Netz des Servers, ohne veroeffentlichten Port. n8n ruft ihn auf; er spricht IMAP mit dem
Postfach des Betriebs. Zugang je Anfrage im Kopf Authorization (Basic = IMAP-Benutzer und -Passwort aus der n8n-Credential
des Betriebs); der Dienst speichert nichts, schreibt keine Datei, protokolliert nur Weg, Status, Dauer, Anzahlen.

Datenminimierung: Mailtext, Absender, Empfaenger und Betreff verlassen den Dienst nie. Nach n8n gehen nur UID, Anhaenge
(PDF; Bilder als PDF umgewandelt), Pruefsumme und Typ. Den Betreff der Originalmail liest nur /ablegen, um ihn in die
Ergebnisnachricht im selben Postfach zu setzen.

Wege (alle POST, JSON):
  /abrufen      {host, port, ordner, ergebnis, erledigt, max_mails?}  -> {mails: [...], weitere}
  /ablegen      {host, port, ordner, ergebnis, uid, art, anhang_nr?, beleg_sha?, dateien?: [{name, mime, data}]}
  /verschieben  {host, port, ordner, erledigt, uids: [...]}
  /gesund       GET -> {ok: true}
Fehler: HTTP 4xx/5xx mit {fehlerart} aus FEHLERARTEN, nie Text des Mailservers.

Nur Python-Standardbibliothek und Pillow (Bilder -> PDF). TLS immer mit Pruefung; ohne Pruefung nur fuer Hosts aus
POSTFACH_TESTHOSTS (Test-Mailserver im Docker-Netz).
"""
import base64
import email
import email.policy
import hashlib
import imaplib
import io
import json
import os
import re
import socket
import ssl
import sys
import time
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

FEHLERARTEN = {
    'anmeldung': 'Postfach-Anmeldung fehlgeschlagen',
    'erreichbar': 'Postfach nicht erreichbar',
    'ordner': 'Postfach-Ordner fehlt',
    'anfrage': 'Postfach-Anfrage ungültig',
    'laeuft': 'Abruf läuft noch',
    'pausiert': 'Abruf pausiert',
    'stammdaten': 'Stammdaten des Betriebs fehlen',
    'unbekannt': 'Postfach-Fehler',
}
TESTHOSTS = {h.strip() for h in os.environ.get('POSTFACH_TESTHOSTS', '').split(',') if h.strip()}
TIMEOUT = 30
MAX_KOERPER = 40 * 1024 * 1024
MAX_ANHANG = 20 * 1024 * 1024
KOPF = 'X-Bestellerfassung-Beleg'
ARTEN = {'pdf': 'application/pdf', 'jpg': 'image/jpeg', 'png': 'image/png', 'tiff': 'image/tiff'}
ENDUNG = {'.pdf': 'pdf', '.jpg': 'jpg', '.jpeg': 'jpg', '.png': 'png', '.tif': 'tiff', '.tiff': 'tiff'}
MIME = {'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/pjpeg': 'jpg', 'image/png': 'png',
        'image/tiff': 'tiff', 'image/tif': 'tiff'}
imaplib.Commands.setdefault('MOVE', ('SELECTED',))
_ORDNER = re.compile(r'^[\w .\-/]{1,100}$', re.UNICODE)
_HOST = re.compile(r'^[A-Za-z0-9.\-]{1,253}$')
_KENNUNG = re.compile(r'^[a-z0-9][a-z0-9-]{0,39}$')
BETRIEBE = os.environ.get('POSTFACH_BETRIEBE', '/betriebe')
ZUSTAND = os.environ.get('POSTFACH_ZUSTAND', '/zustand')
PAUSE_NACH = 3  # Fehlanmeldungen in Folge, danach keine Anmeldung mehr bis zur Freigabe (Entscheidung Elias 12.12.2026)


def _zpfad(kennung, art):
    return os.path.join(ZUSTAND, '%s.%s' % (kennung, art))


def pausiert(kennung):
    return os.path.exists(_zpfad(kennung, 'pausiert'))


def fehlanmeldung(kennung):
    # Zaehler je Betrieb in einer Datei (ueberlebt einen Neustart des Dienstes). Ab PAUSE_NACH: Datei <kennung>.pausiert;
    # Freigabe nur von Hand (postfach-freigeben <kennung> am Server loescht beide Dateien).
    p = _zpfad(kennung, 'fehler')
    try:
        n = int(open(p).read().strip() or 0) + 1
    except (OSError, ValueError):
        n = 1
    with open(p, 'w') as f:
        f.write(str(n))
    if n >= PAUSE_NACH:
        with open(_zpfad(kennung, 'pausiert'), 'w') as f:
            f.write(time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()))
    return n


def anmeldung_gut(kennung):
    try:
        os.remove(_zpfad(kennung, 'fehler'))
    except OSError:
        pass
SPERRE_S = int(os.environ.get('POSTFACH_SPERRE_S', '1200'))
_SPERREN = {}
_SPERREN_LOCK = __import__('threading').Lock()


def sperren(schluessel):
    # Ein Abruf je Postfach und Ordner zugleich (n8n startet Zeitplan-Laeufe auch, wenn der vorige noch laeuft).
    # Freigabe durch /verschieben mit freigeben=true oder nach SPERRE_S Sekunden.
    with _SPERREN_LOCK:
        jetzt = time.time()
        if _SPERREN.get(schluessel, 0) > jetzt:
            raise Fehler('laeuft', 423)
        _SPERREN[schluessel] = jetzt + SPERRE_S


def freigeben(schluessel):
    with _SPERREN_LOCK:
        _SPERREN.pop(schluessel, None)


def stammdaten(kennung):
    # Feste Artikel- und Kundenliste je Betrieb (nur lesend eingebunden). Nur Dateinamen artikelliste.* und kundenliste.*.
    if not _KENNUNG.match(kennung or ''):
        raise Fehler('anfrage', 400)
    ordner = os.path.join(BETRIEBE, kennung)
    if not os.path.isdir(ordner):
        raise Fehler('stammdaten', 409)
    aus = {}
    for name in sorted(os.listdir(ordner)):
        stamm, endung = os.path.splitext(name.lower())
        if stamm in ('artikelliste', 'kundenliste') and endung in ('.csv', '.xlsx', '.xls') and stamm not in aus:
            roh = open(os.path.join(ordner, name), 'rb').read()
            aus[stamm] = {'name': stamm + endung, 'data': base64.b64encode(roh).decode('ascii'), 'bytes': len(roh)}
    return aus

# Feste Bausteine der Nachricht im Ergebnisordner (Regel 5: kein Freitext; Platzhalter nur Zahlen, vom Code geprueft).
BAUSTEINE = {
    'ergebnis': 'Die Bestellerfassung hat Anhang {nr} dieser Nachricht ausgelesen. Beigefügt: {dateien}. '
                'Zeilen mit Status PRÜFEN bitte von Hand ansehen.',
    'nicht_lesbar': 'Anhang {nr} dieser Nachricht konnte nicht gelesen werden. Die beigefügte Excel-Datei nennt den Grund. '
                    'Bitte den Beleg von Hand erfassen.',
    'bereits_vorhanden': 'Anhang {nr} dieser Nachricht ist bereits vorhanden: derselbe Beleg wurde schon verarbeitet, '
                         'das Ergebnis liegt in diesem Ordner. Es wurde kein zweites Ergebnis erzeugt.',
    'kein_anhang': 'Diese Nachricht enthält keinen lesbaren Anhang (PDF, JPG, PNG oder TIFF). Es wurde nichts erfasst.',
    'fehler': 'Anhang {nr} dieser Nachricht konnte wegen eines technischen Fehlers nicht verarbeitet werden. '
              'Röhrner Automation ist informiert.',
    'datei_defekt': 'Anhang {nr} dieser Nachricht ließ sich nicht öffnen (Datei beschädigt oder größer als 20 MB). '
                    'Bitte den Beleg von Hand erfassen.',
}
BETREFF = {
    'ergebnis': 'Bestellerfassung: Ergebnis zu Anhang {nr}',
    'nicht_lesbar': 'Bestellerfassung: Anhang {nr} nicht lesbar',
    'bereits_vorhanden': 'Bestellerfassung: Anhang {nr} bereits vorhanden',
    'kein_anhang': 'Bestellerfassung: kein Anhang',
    'fehler': 'Bestellerfassung: Anhang {nr} nicht verarbeitet',
    'datei_defekt': 'Bestellerfassung: Anhang {nr} nicht lesbar',
}


class Fehler(Exception):
    def __init__(self, art, status, in_folge=None):
        super().__init__(art)
        self.art = art
        self.status = status
        self.in_folge = in_folge


def log(**k):
    print(json.dumps(dict(k, t=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())), ensure_ascii=False), flush=True)


def _ordner(v):
    s = str(v or '')
    if not _ORDNER.match(s) or '..' in s:
        raise Fehler('anfrage', 400)
    return s


def _q(name):
    return '"' + name.replace('\\', '\\\\').replace('"', '\\"') + '"'


def verbinden(anfrage, zugang):
    host = str(anfrage.get('host') or '')
    port = int(anfrage.get('port') or 993)
    if not _HOST.match(host) or not (0 < port < 65536):
        raise Fehler('anfrage', 400)
    ctx = ssl.create_default_context()
    if host in TESTHOSTS:
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    try:
        m = imaplib.IMAP4_SSL(host, port, ssl_context=ctx, timeout=TIMEOUT)
    except (OSError, ssl.SSLError, imaplib.IMAP4.error):
        raise Fehler('erreichbar', 502)
    try:
        m.login(zugang[0], zugang[1])
    except imaplib.IMAP4.error:
        _zu(m)
        raise Fehler('anmeldung', 401)
    except OSError:
        raise Fehler('erreichbar', 502)
    return m


def _zu(m):
    try:
        m.logout()
    except Exception:
        pass


def _ok(antwort):
    if antwort[0] != 'OK':
        raise Fehler('unbekannt', 502)
    return antwort[1]


def waehlen(m, ordner, nur_lesen):
    typ, _ = m.select(_q(ordner), readonly=nur_lesen)
    if typ != 'OK':
        raise Fehler('ordner', 409)


def ordner_da(m, *namen):
    for n in namen:
        typ, daten = m.list('""', _q(n))
        if typ != 'OK' or not [d for d in daten if d]:
            raise Fehler('ordner', 409)


def uids(m, *kriterien):
    daten = _ok(m.uid('SEARCH', None, *kriterien))
    return [int(x) for x in (daten[0] or b'').split()]


def art_von(teil):
    name = teil.get_filename() or ''
    endung = os.path.splitext(name.lower())[1]
    mime = teil.get_content_type().lower()
    return MIME.get(mime) or ENDUNG.get(endung)


def ist_anhang(teil):
    if teil.is_multipart():
        return False
    disp = (teil.get_content_disposition() or '').lower()
    return disp == 'attachment' or bool(teil.get_filename()) or (disp == 'inline' and teil.get_content_maintype() in ('image', 'application'))


def jpeg_masse(roh):
    """(breite, hoehe, komponenten, dpi) aus dem SOF-Marker einer JPEG-Datei, sonst None."""
    if roh[:2] != b'\xff\xd8':
        return None
    i, dpi = 2, 200
    while i + 4 <= len(roh):
        if roh[i] != 0xFF:
            return None
        marke, laenge = roh[i + 1], int.from_bytes(roh[i + 2:i + 4], 'big')
        if marke == 0xE0 and roh[i + 4:i + 9] == b'JFIF\x00' and roh[i + 11] == 1:
            dpi = int.from_bytes(roh[i + 12:i + 14], 'big') or 200
        if marke in (0xC0, 0xC1, 0xC2):
            h = int.from_bytes(roh[i + 5:i + 7], 'big')
            w = int.from_bytes(roh[i + 7:i + 9], 'big')
            return w, h, roh[i + 9], dpi
        i += 2 + laenge
    return None


def jpeg_als_pdf(roh):
    """JPEG unveraendert als einziges Bild (DCTDecode) in eine PDF-Seite: die Bildbytes am Eingang des Kerns sind dieselben
    wie in der Mail (seit 12.12.2026, Block 1b Teil B4). None bei CMYK oder unlesbarem Kopf (dann Pillow)."""
    m = jpeg_masse(roh)
    if not m or m[2] not in (1, 3):
        return None
    w, h, k, dpi = m
    bw, bh = w * 72.0 / dpi, h * 72.0 / dpi
    inhalt = ('q %.2f 0 0 %.2f 0 0 cm /Im0 Do Q' % (bw, bh)).encode()
    objekte = [b'<< /Type /Catalog /Pages 2 0 R >>',
               b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
               ('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2f %.2f] /Resources << /XObject << /Im0 4 0 R >> >> '
                '/Contents 5 0 R >>' % (bw, bh)).encode(),
               ('<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /%s /BitsPerComponent 8 '
                '/Filter /DCTDecode /Length %d >>\nstream\n' % (w, h, 'DeviceGray' if k == 1 else 'DeviceRGB', len(roh))).encode()
               + roh + b'\nendstream',
               ('<< /Length %d >>\nstream\n' % len(inhalt)).encode() + inhalt + b'\nendstream']
    aus = bytearray(b'%PDF-1.4\n')
    lage = []
    for n, o in enumerate(objekte, 1):
        lage.append(len(aus))
        aus += b'%d 0 obj\n' % n + o + b'\nendobj\n'
    xref = len(aus)
    aus += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objekte) + 1)
    for l in lage:
        aus += b'%010d 00000 n \n' % l
    aus += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objekte) + 1, xref)
    return bytes(aus)


def als_pdf(art, roh):
    """PDF bleibt, wie es ist. JPG, PNG, TIFF (alle Seiten) -> PDF mit einer Seite je Bild, Bilder als JPEG (Pillow).
    Wirft ValueError, wenn das Bild nicht lesbar ist."""
    if art == 'pdf':
        return roh, 1 if roh[:5] == b'%PDF-' else 0
    if art == 'jpg':
        pdf = jpeg_als_pdf(roh)
        if pdf:
            return pdf, 1
    from PIL import Image, ImageSequence
    try:
        bild = Image.open(io.BytesIO(roh))
        seiten = []
        for rahmen in ImageSequence.Iterator(bild):
            r = rahmen.copy()
            if r.mode in ('RGBA', 'LA', 'P', 'PA'):
                r = r.convert('RGBA')
                grund = Image.new('RGB', r.size, (255, 255, 255))
                grund.paste(r, mask=r.split()[-1])
                r = grund
            elif r.mode not in ('RGB', 'L'):
                r = r.convert('RGB') if r.mode != '1' else r.convert('L')
            seiten.append(r)
        if not seiten:
            raise ValueError('leer')
        aus = io.BytesIO()
        dpi = bild.info.get('dpi') or (200, 200)
        seiten[0].save(aus, 'PDF', save_all=True, append_images=seiten[1:], quality=92, resolution=float(dpi[0] or 200))
        return aus.getvalue(), len(seiten)
    except Exception:
        raise ValueError('nicht lesbar')


def abrufen(a, zugang):
    ordner, ergebnis, erledigt = _ordner(a.get('ordner')), _ordner(a.get('ergebnis')), _ordner(a.get('erledigt'))
    max_mails = max(1, min(int(a.get('max_mails') or 5), 50))
    kennung = str(a.get('betrieb') or '')
    if not _KENNUNG.match(kennung):
        raise Fehler('anfrage', 400)
    if pausiert(kennung):
        raise Fehler('pausiert', 423)  # keine Anmeldung, bis Elias freigibt
    schluessel = (str(a.get('host')), zugang[0], ordner)
    sperren(schluessel)  # vor der Anmeldung: ein zweiter Abruf meldet sich gar nicht erst an
    try:
        m = verbinden(a, zugang)
    except Fehler as f:
        freigeben(schluessel)
        if f.art == 'anmeldung':
            n = fehlanmeldung(kennung)
            raise Fehler('pausiert' if n >= PAUSE_NACH else 'anmeldung', 401, n)
        raise
    except Exception:
        freigeben(schluessel)
        raise
    anmeldung_gut(kennung)
    try:
        stamm = stammdaten(kennung)
        ordner_da(m, ordner, ergebnis, erledigt)
        # Pruefsummen schon abgelegter Ergebnisse (nur der eigene Kopf, sonst nichts aus dem Ergebnisordner)
        waehlen(m, ergebnis, True)
        vorhanden = set()
        # Kopf aller Nachrichten lesen statt SEARCH HEADER: dovecot mit Volltextindex findet den Kopf per Suche nicht
        # (gemessen 11.12.2026, Ergebnis leer trotz Treffer); FETCH haengt nicht vom Suchindex des Servers ab.
        if uids(m, 'ALL'):
            daten = _ok(m.uid('FETCH', '1:*', '(BODY.PEEK[HEADER.FIELDS (%s)])' % KOPF))
            for d in daten:
                if isinstance(d, tuple):
                    # Kopf kann gefaltet sein (Wert in der Folgezeile, gemessen 11.12.2026): ueber den Parser entfalten
                    w = str(email.message_from_bytes(d[1], policy=email.policy.default)[KOPF] or '').strip().lower()
                    if re.fullmatch(r'[0-9a-f]{64}', w):
                        vorhanden.add(w)
        waehlen(m, ordner, True)
        alle = uids(m, 'ALL')
        mails = []
        for u in alle[:max_mails]:
            daten = _ok(m.uid('FETCH', str(u), '(BODY.PEEK[])'))
            roh = next((d[1] for d in daten if isinstance(d, tuple)), None)
            if roh is None:
                continue
            msg = email.message_from_bytes(roh, policy=email.policy.default)
            anhaenge, abgelehnt, nr = [], 0, 0
            for teil in msg.walk():
                if not ist_anhang(teil):
                    continue
                art = art_von(teil)
                inhalt = teil.get_payload(decode=True) or b''
                if not art or not inhalt:
                    abgelehnt += 1
                    continue
                nr += 1
                sha = hashlib.sha256(inhalt).hexdigest()
                eintrag = {'nr': nr, 'art': art, 'bytes': len(inhalt), 'sha256': sha, 'vorhanden': sha in vorhanden,
                           'lesbar': True, 'seiten': 0, 'data': None}
                if not eintrag['vorhanden']:
                    if len(inhalt) > MAX_ANHANG:
                        eintrag['lesbar'] = False
                    else:
                        try:
                            pdf, seiten = als_pdf(art, inhalt)
                            eintrag['seiten'] = seiten
                            eintrag['data'] = base64.b64encode(pdf).decode('ascii')
                        except ValueError:
                            eintrag['lesbar'] = False
                vorhanden.add(sha)  # derselbe Beleg zweimal im selben Abruf -> der zweite gilt als vorhanden
                anhaenge.append(eintrag)
            mails.append({'uid': u, 'anhaenge': anhaenge, 'abgelehnt': abgelehnt})
        if not mails:
            freigeben(schluessel)  # nichts zu tun: kein Verschieben folgt, Sperre sofort frei
        log(weg='abrufen', mails=len(mails), anhaenge=sum(len(x['anhaenge']) for x in mails), im_ordner=len(alle))
        return {'mails': mails, 'weitere': len(alle) > max_mails, 'im_ordner': len(alle), 'stammdaten': stamm}
    except Exception:
        freigeben(schluessel)
        raise
    finally:
        _zu(m)


def ablegen(a, zugang):
    ordner, ergebnis = _ordner(a.get('ordner')), _ordner(a.get('ergebnis'))
    art = str(a.get('art') or '')
    if art not in BAUSTEINE:
        raise Fehler('anfrage', 400)
    nr = a.get('anhang_nr')
    nr = str(int(nr)) if nr not in (None, '') and str(nr).isdigit() else ''
    sha = str(a.get('beleg_sha') or '').lower()
    if sha and not re.fullmatch(r'[0-9a-f]{64}', sha):
        raise Fehler('anfrage', 400)
    uid = int(a.get('uid'))
    dateien = a.get('dateien') or []
    m = verbinden(a, zugang)
    try:
        ordner_da(m, ordner, ergebnis)
        waehlen(m, ordner, True)
        kopf = b''
        for d in _ok(m.uid('FETCH', str(uid), '(BODY.PEEK[HEADER.FIELDS (SUBJECT MESSAGE-ID)])')):
            if isinstance(d, tuple):
                kopf = d[1]
        orig = email.message_from_bytes(kopf, policy=email.policy.default) if kopf else None
        n = EmailMessage()
        n['From'] = 'Bestellerfassung <<EMAIL>>'
        n['Date'] = formatdate(localtime=False)
        n['Message-ID'] = make_msgid(domain='bestellerfassung.invalid')
        betreff = BETREFF[art].format(nr=nr or '?')
        if orig is not None and orig['Subject']:
            betreff += ' – ' + str(orig['Subject'])[:200]
        n['Subject'] = betreff
        if orig is not None and orig['Message-ID']:
            n['In-Reply-To'] = str(orig['Message-ID'])
            n['References'] = str(orig['Message-ID'])
        if sha and art in ('ergebnis', 'nicht_lesbar', 'bereits_vorhanden'):
            n[KOPF] = sha
        namen = []
        for f in dateien:
            namen.append('Excel-Liste' if str(f.get('name', '')).endswith('.xlsx') else 'Importdatei (CSV, als Entwurf)')
        n.set_content(BAUSTEINE[art].format(nr=nr or '?', dateien=' und '.join(namen) or 'keine Datei'))
        for f in dateien:
            name = re.sub(r'[^\w.\-]', '_', str(f.get('name') or 'datei'))[:100]
            mime = str(f.get('mime') or 'application/octet-stream')
            haupt, _, unter = mime.partition('/')
            n.add_attachment(base64.b64decode(f.get('data') or ''), maintype=haupt or 'application',
                             subtype=unter or 'octet-stream', filename=name)
        _ok(m.append(_q(ergebnis), None, imaplib.Time2Internaldate(time.time()), n.as_bytes()))
        log(weg='ablegen', art=art, dateien=len(dateien))
        return {'ok': True}
    finally:
        _zu(m)


def verschieben(a, zugang):
    ordner, erledigt = _ordner(a.get('ordner')), _ordner(a.get('erledigt'))
    liste = sorted({int(u) for u in (a.get('uids') or [])})
    m = verbinden(a, zugang)
    schluessel = (str(a.get('host')), zugang[0], ordner)
    try:
        if not liste:
            return {'verschoben': 0}
        ordner_da(m, ordner, erledigt)
        waehlen(m, ordner, False)
        faehig = _ok(m.capability())[0].decode('ascii', 'replace').upper().split()
        n = 0
        for u in liste:
            if 'MOVE' in faehig:
                typ, _ = m.uid('MOVE', str(u), _q(erledigt))
            elif 'UIDPLUS' in faehig:
                typ, _ = m.uid('COPY', str(u), _q(erledigt))
                if typ == 'OK':
                    _ok(m.uid('STORE', str(u), '+FLAGS.SILENT', '(\\Deleted)'))
                    typ, _ = m.uid('EXPUNGE', str(u))
            else:
                raise Fehler('unbekannt', 502)
            if typ != 'OK':
                raise Fehler('unbekannt', 502)
            n += 1
        log(weg='verschieben', anzahl=n)
        return {'verschoben': n}
    finally:
        if a.get('freigeben'):
            freigeben(schluessel)  # erst nach dem Verschieben: ein neuer Abruf sieht die erledigten Mails nicht mehr
        _zu(m)


WEGE = {'/abrufen': abrufen, '/ablegen': ablegen, '/verschieben': verschieben}


class Handler(BaseHTTPRequestHandler):
    server_version = 'postfach'
    sys_version = ''

    def log_message(self, *a):
        pass

    def _antwort(self, status, obj):
        roh = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(roh)))
        self.end_headers()
        self.wfile.write(roh)

    def do_GET(self):
        if self.path == '/gesund':
            return self._antwort(200, {'ok': True})
        self._antwort(404, {'fehlerart': FEHLERARTEN['anfrage']})

    def do_POST(self):
        start = time.time()
        weg = WEGE.get(self.path)
        status, art = 200, None
        try:
            if not weg:
                raise Fehler('anfrage', 404)
            laenge = int(self.headers.get('Content-Length') or 0)
            if laenge <= 0 or laenge > MAX_KOERPER:
                raise Fehler('anfrage', 413)
            anfrage = json.loads(self.rfile.read(laenge))
            kopf = self.headers.get('Authorization') or ''
            if not kopf.startswith('Basic '):
                raise Fehler('anmeldung', 401)
            benutzer, _, passwort = base64.b64decode(kopf[6:]).decode('utf-8').partition(':')
            if not benutzer or not passwort:
                raise Fehler('anmeldung', 401)
            ergebnis = weg(anfrage, (benutzer, passwort))
            self._antwort(200, ergebnis)
        except Fehler as f:
            status, art = f.status, f.art
            antwort = {'fehlerart': FEHLERARTEN[f.art]}
            if f.in_folge is not None:
                antwort['fehler_in_folge'] = f.in_folge
            self._antwort(f.status, antwort)
        except (socket.timeout, TimeoutError, OSError):
            status, art = 502, 'erreichbar'
            self._antwort(502, {'fehlerart': FEHLERARTEN['erreichbar']})
        except (ValueError, KeyError, TypeError):
            status, art = 400, 'anfrage'
            self._antwort(400, {'fehlerart': FEHLERARTEN['anfrage']})
        except Exception:
            status, art = 500, 'unbekannt'
            self._antwort(500, {'fehlerart': FEHLERARTEN['unbekannt']})
        finally:
            if status != 200:
                log(weg=self.path[:20], status=status, fehlerart=art, ms=int((time.time() - start) * 1000))


def main():
    port = int(os.environ.get('POSTFACH_PORT', '8025'))
    log(start=True, port=port, testhosts=sorted(TESTHOSTS))
    ThreadingHTTPServer(('0.0.0.0', port), Handler).serve_forever()


if __name__ == '__main__':
    sys.exit(main())
