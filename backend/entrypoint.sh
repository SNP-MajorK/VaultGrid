#!/bin/sh
set -e

echo ">>> Alembic-Migrationen anwenden ..."
alembic upgrade head

if [ "${SEED_ON_START}" = "1" ]; then
  echo ">>> Seed-Skript (legt nur bei leerer Datenbank Beispieldaten an) ..."
  python seed.py || echo "!!! Seed fehlgeschlagen (evtl. schon vorhanden) — fahre fort"
fi

echo ">>> Starte uvicorn ..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000
