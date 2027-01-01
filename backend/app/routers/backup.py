"""NAS-Auto-Backup: schreibt komplette Sicherungs-Sets in ein NFS-Mount-Verzeichnis.

Der NAS-Share wird auf dem Host per NFS eingehaengt (Pfad frei waehlbar, in .env
als NAS_BACKUP_DIR gesetzt) und per Bind-Mount unter dem fixen Container-Pfad
/backup-target (BACKUP_TARGET_DIR) eingebunden. Das Backup ist damit ein simpler
Datei-Schreibvorgang — kein Benutzer/Passwort, kein SMB-Protokoll:

  * vaultgrid-<zeitstempel>.json            komplettes Inventar (inkl. Historie)
  * vaultgrid-<zeitstempel>.uploads.tar.gz  alle Fotos/Dateien (UPLOAD_DIR)

Die Aufbewahrung behaelt die neuesten N Sets und laescht aeltere. Ein leichtgewichtiger
Scheduler (alle 5 Minuten) stoesst ein automatisches Backup an, sobald das
konfigurierte Intervall abgelaufen ist. Die Konfiguration liegt im Tab "Orte"
(Sektion "NAS-Backup"); Zeitplan + Aufbewahrung sind dort einstellbar.
"""
import asyncio
import json
import os
import tarfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import models
from ..config import UPLOAD_DIR
from ..database import SessionLocal, get_db
from .export import build_export

router = APIRouter()

# Fixer Container-Pfad (Compose bindet den Host-NFS-Mount hier ein); fuer lokale
# Tests/Entwicklung ueberschreibbar.
BACKUP_TARGET_DIR = os.environ.get("BACKUP_TARGET_DIR", "/backup-target")
# Wake-Intervall des Schedulers; das eigentliche Backup-Intervall stellt der Nutzer ein.
SCHEDULER_TICK_SECONDS = 300


def _aware(dt):
    """SQLite liefert naive Datetimes; diese als UTC behandeln."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def get_config(db: Session) -> models.BackupConfig:
    """Singleton-Konfiguration (id=1); wird beim ersten Zugriff angelegt."""
    cfg = db.get(models.BackupConfig, 1)
    if cfg is None:
        cfg = models.BackupConfig(id=1)
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


def _dest_dir(subfolder: str) -> Path:
    return Path(BACKUP_TARGET_DIR) / subfolder if subfolder else Path(BACKUP_TARGET_DIR)


def _target_ok(subfolder: str) -> bool:
    """Ist das Zielverzeichnis beschreibbar (= NFS-Mount haengt und funktioniert)?"""
    dest = _dest_dir(subfolder)
    try:
        dest.mkdir(parents=True, exist_ok=True)
        probe = dest / ".write-test"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        return True
    except OSError:
        return False


def _apply_retention(dest: Path, keep: int) -> int:
    """Laescht die aeltesten Sicherungs-Sets ueber `keep` hinaus; liefert die Anzahl."""
    sets = sorted(dest.glob("vaultgrid-*.json"))
    excess = len(sets) - keep
    removed = 0
    for old in (sets[:excess] if excess > 0 else []):
        stamp = old.name[len("vaultgrid-"):-len(".json")]
        old.unlink(missing_ok=True)
        tar = dest / f"vaultgrid-{stamp}.uploads.tar.gz"
        if tar.exists():
            tar.unlink()
        removed += 1
    return removed


def run_backup(db: Session) -> dict:
    """Erzeugt ein Sicherungs-Set im Zielverzeichnis; Status landet in der Konfiguration."""
    cfg = get_config(db)
    subfolder = cfg.subfolder or ""
    dest = _dest_dir(subfolder)
    started = datetime.now(timezone.utc)
    try:
        if not _target_ok(subfolder):
            raise RuntimeError(
                f"Backup-Ziel nicht beschreibbar: {dest} — NAS_BACKUP_DIR gesetzt und NFS-Mount aktiv?"
            )
        stamp = started.strftime("%Y%m%d-%H%M%S")
        # 1) Komplettes Inventar als JSON (inkl. Item-Historie)
        data = build_export(db)
        json_path = dest / f"vaultgrid-{stamp}.json"
        json_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        # 2) Alle Fotos/Dateien als tar.gz
        tar_path = dest / f"vaultgrid-{stamp}.uploads.tar.gz"
        with tarfile.open(tar_path, "w:gz") as tar:
            tar.add(UPLOAD_DIR, arcname="uploads")
        # 3) Aufbewahrung: aelteste Sets ueber `keep` entfernen
        removed = _apply_retention(dest, cfg.keep)
        # 4) Erfolg festhalten
        cfg.last_run_at = started
        cfg.last_status = "ok"
        cfg.last_error = None
        db.commit()
        return {
            "status": "ok",
            "json": json_path.name,
            "uploads": tar_path.name,
            "removed": removed,
            "at": started.isoformat(),
        }
    except Exception as exc:  # Ein Backup darf die App nie mitreiessen; Fehler in die Config
        try:
            cfg = get_config(db)
            cfg.last_run_at = started
            cfg.last_status = "error"
            cfg.last_error = str(exc)[:500]
            db.commit()
        except Exception:
            db.rollback()
        return {"status": "error", "error": str(exc)}


def _scheduler_tick() -> None:
    """Ein Scheduler-Durchlauf in eigener Session (laeuft ausserhalb des Event-Loops)."""
    db = SessionLocal()
    try:
        cfg = get_config(db)
        if not cfg.enabled:
            return
        interval = timedelta(hours=cfg.interval_hours or 24)
        now = datetime.now(timezone.utc)
        if cfg.last_run_at is None or (now - _aware(cfg.last_run_at)) >= interval:
            run_backup(db)
    finally:
        db.close()


async def _scheduler_loop() -> None:
    while True:
        await asyncio.sleep(SCHEDULER_TICK_SECONDS)
        try:
            await asyncio.to_thread(_scheduler_tick)
        except Exception:
            pass  # Der Scheduler darf die App nie mitreiessen


def start_scheduler() -> asyncio.Task:
    return asyncio.create_task(_scheduler_loop())


# ---------- Konfiguration / Ausloesung ----------

class BackupConfigIn(BaseModel):
    enabled: bool | None = None
    interval_hours: int | None = None
    keep: int | None = None
    subfolder: str | None = None


def _config_dict(cfg: models.BackupConfig) -> dict:
    return {
        "enabled": cfg.enabled,
        "interval_hours": cfg.interval_hours,
        "keep": cfg.keep,
        "subfolder": cfg.subfolder,
        "last_run_at": _aware(cfg.last_run_at).isoformat() if cfg.last_run_at else None,
        "last_status": cfg.last_status,
        "last_error": cfg.last_error,
        "target_dir": BACKUP_TARGET_DIR,
        "target_ok": _target_ok(cfg.subfolder or ""),
    }


@router.get("/backup/config")
def read_backup_config(db: Session = Depends(get_db)) -> dict:
    return _config_dict(get_config(db))


@router.patch("/backup/config")
def update_backup_config(body: BackupConfigIn, db: Session = Depends(get_db)) -> dict:
    cfg = get_config(db)
    if body.interval_hours is not None and body.interval_hours < 1:
        raise HTTPException(400, "interval_hours muss mindestens 1 sein.")
    if body.keep is not None and body.keep < 1:
        raise HTTPException(400, "keep muss mindestens 1 sein.")
    subfolder = cfg.subfolder
    if body.subfolder is not None:
        # Keine Pfad-Traversierung: Schraegstriche abschneiden, ".." verbieten
        sf = body.subfolder.strip().strip("/\\").replace("\\", "/")
        if ".." in sf.split("/"):
            raise HTTPException(400, "Ungueltiger Unterordner.")
        subfolder = sf
    if body.enabled is not None:
        cfg.enabled = body.enabled
        # Bei Erstaktivierung: nicht sofort sichern, sondern erst nach einem Intervall
        if body.enabled and cfg.last_run_at is None:
            cfg.last_run_at = datetime.now(timezone.utc)
    if body.interval_hours is not None:
        cfg.interval_hours = body.interval_hours
    if body.keep is not None:
        cfg.keep = body.keep
    cfg.subfolder = subfolder
    db.commit()
    db.refresh(cfg)
    return _config_dict(cfg)


@router.post("/backup/run")
def run_backup_now(db: Session = Depends(get_db)) -> dict:
    return run_backup(db)