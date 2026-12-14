# Postfach-Dienst der Bestellerfassung (11.12.2026). Abbild und Pillow fest per Pruefsumme; Skript wird nur lesend eingebunden.
FROM python:3.13-slim@sha256:<HEX_WERT>
RUN printf 'pillow==13.0.0 --hash=sha256:<HEX_WERT>\n' > /tmp/req.txt \
 && pip install --no-cache-dir --require-hashes --only-binary=:all: -r /tmp/req.txt && rm /tmp/req.txt
USER 65534:65534
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
CMD ["python", "-I", "/dienst/dienst.py"]
