"""JSON-Import / Restore: Ersetzt das komplette Inventar durch einen früheren Export.

Der Export (GET /export/json) ist ein vollständiger Snapshot. Der Import
löscht das aktuelle Inventar vollständig und setzt es mit den Original-IDs
neu ein — in EINE Transaktion; bei Fehlern Rollback (alles oder nichts).
Vor dem Löschen wird ein Pre-Restore-Backup des aktuellen Zustands nach
uploads/backups/ geschrieben.

Bilder stecken nicht in der JSON-Datei (sie liegen in UPLOAD_DIR): Sie werden
nur neu verknüpft, wenn die Dateien auf dem Server noch existieren — fehlende
Dateien werden übersprungen und in skipped_images gezählt.
"""
import os
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import models
from ..config import UPLOAD_DIR
from ..database import get_db
from .export import export_json

router = APIRouter()

SUPPORTED_VERSION = 1

# Löschreihenfolge: Kinder vor Eltern (FK-sicher)
_WIPE_ORDER = (
    "item_events",
    "item_images",
    "item_attributes",
    "item_tags",
    "items",
    "slots",
    "furniture",
    "tags",
    "locations",
)


def _parse_dt(value):
    """ISO-String -> aware datetime; naive Werte gelten als UTC."""
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value)
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _upload_rel(rel):
    """Relativer Pfad aus dem Backup -> absoluter Pfad, aber nur wenn er in
    UPLOAD_DIR bleibt (Schutz gegen Path-Traversierung via manipulierte Datei)."""
    if not rel or not isinstance(rel, str):
        return None
    root = os.path.realpath(UPLOAD_DIR)
    full = os.path.realpath(os.path.join(root, rel))
    if full != root and not full.startswith(root + os.sep):
        return None
    return full


@router.post("/json")
def import_json(payload: dict, db: Session = Depends(get_db)) -> dict:
    # ---- 1) Form prüfen, bevor irgendetwas passiert ----
    if not isinstance(payload, dict) or payload.get("app") != "vaultgrid":
        raise HTTPException(400, "Das ist keine VaultGrid-Sicherungsdatei.")
    version = payload.get("version")
    if not isinstance(version, int) or version > SUPPORTED_VERSION:
        raise HTTPException(
            400, f"Backup-Version {version!r} wird nicht unterstützt (max. {SUPPORTED_VERSION})."
        )
    for key in ("locations", "furniture", "slots", "tags", "items"):
        if not isinstance(payload.get(key), list):
            raise HTTPException(400, f"Sicherungsdatei ist unvollständig: '{key}' fehlt.")

    # ---- 2) Pre-Restore-Backup des aktuellen Zustands ----
    backup_name = f"pre-restore-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}.json"
    backup_dir = os.path.join(UPLOAD_DIR, "backups")
    os.makedirs(backup_dir, exist_ok=True)
    with open(os.path.join(backup_dir, backup_name), "w", encoding="utf-8") as fh:
        fh.write(export_json(db).body.decode("utf-8"))

    # ---- 3) Alles löschen + mit Original-IDs neu einfügen (eine Transaktion) ----
    try:
        for table in _WIPE_ORDER:
            db.execute(text(f"DELETE FROM {table}"))
        db.flush()

        # Orte: Eltern vor Kindern (parent_id kann auf jede beliebige ID zeigen)
        inserted = set()
        pending = list(payload["locations"])
        while pending:
            moved = False
            for loc in pending[:]:
                parent = loc.get("parent_id")
                if parent is not None and parent not in inserted:
                    continue
                db.add(models.Location(id=loc["id"], name=loc["name"], parent_id=parent))
                inserted.add(loc["id"])
                pending.remove(loc)
                moved = True
            if not moved:
                raise HTTPException(400, "Backup ist inkonsistent: Ein Ort verweist auf einen fehlenden Eltern-Ort.")

        for f in payload["furniture"]:
            db.add(models.Furniture(
                id=f["id"], location_id=f["location_id"], name=f["name"],
                grid_rows=f.get("grid_rows"), grid_cols=f.get("grid_cols"), notes=f.get("notes"),
            ))

        # Fächer: wie Orte (parent_slot_id ist selbstreferenzierend)
        inserted_slots = set()
        pending = list(payload["slots"])
        while pending:
            moved = False
            for s in pending[:]:
                parent = s.get("parent_slot_id")
                if parent is not None and parent not in inserted_slots:
                    continue
                db.add(models.Slot(
                    id=s["id"], furniture_id=s["furniture_id"], parent_slot_id=parent,
                    name=s["name"], slot_type=s.get("slot_type") or "compartment",
                    code=s.get("code"), row_index=s.get("row_index"), col_index=s.get("col_index"),
                ))
                inserted_slots.add(s["id"])
                pending.remove(s)
                moved = True
            if not moved:
                raise HTTPException(400, "Backup ist inkonsistent: Ein Fach verweist auf ein fehlendes Eltern-Fach.")

        tag_ids = {}
        for t in payload["tags"]:
            db.add(models.Tag(id=t["id"], name=t["name"]))
            tag_ids[t["name"]] = t["id"]

        item_count = image_count = skipped_images = 0
        tag_links = []
        for i in payload["items"]:
            created_at = _parse_dt(i.get("created_at")) or models.utcnow()
            db.add(models.Item(
                id=i["id"],
                name=i["name"],
                code=i.get("code"),
                quantity=i.get("quantity") or 1,
                notes=i.get("notes"),
                location_id=i.get("location_id"),
                furniture_id=i.get("furniture_id"),
                slot_id=i.get("slot_id"),
                lent_to=i.get("lent_to"),
                lent_where=i.get("lent_where"),
                lent_at=_parse_dt(i.get("lent_at")),
                purchase_date=date.fromisoformat(i["purchase_date"]) if i.get("purchase_date") else None,
                order_number=i.get("order_number"),
                purchase_location=i.get("purchase_location"),
                warranty_months=i.get("warranty_months"),
                created_at=created_at,
            ))
            item_count += 1
            for tname in i.get("tags") or []:
                if tname in tag_ids:
                    tag_links.append({"item_id": i["id"], "tag_id": tag_ids[tname]})
            for idx, a in enumerate(i.get("attributes") or []):
                db.add(models.ItemAttribute(item_id=i["id"], key=a["key"], value=a["value"], sort_order=idx))
            for img in i.get("images") or []:
                orig = _upload_rel(img.get("file_path"))
                thumb = _upload_rel(img.get("thumb_path"))
                if orig and thumb and os.path.isfile(orig) and os.path.isfile(thumb):
                    db.add(models.ItemImage(
                        id=img["id"], item_id=i["id"],
                        file_path=img["file_path"], thumb_path=img["thumb_path"],
                        sort_order=img.get("sort_order") or 0,
                    ))
                    image_count += 1
                else:
                    skipped_images += 1

        # Item-Historie wiederherstellen. Neue Exporte (ab v1.12.0) tragen die
        # komplette Event-Liste mit Original-IDs; alte Exporte ohne "events"-Key
        # erhalten den bisherigen synthetischen "created"-Eintrag pro Item.
        event_list = payload.get("events")
        if isinstance(event_list, list) and event_list:
            for e in event_list:
                db.add(models.ItemEvent(
                    id=e["id"],
                    item_id=e["item_id"],
                    event_type=e["event_type"],
                    payload=e.get("payload"),
                    created_at=_parse_dt(e.get("created_at")) or models.utcnow(),
                ))
        else:
            for i in payload["items"]:
                created_at = _parse_dt(i.get("created_at")) or models.utcnow()
                path = i.get("path") or []
                db.add(models.ItemEvent(
                    item_id=i["id"],
                    event_type="created",
                    payload={"path": " > ".join(path)} if path else None,
                    created_at=created_at,
                ))

        if tag_links:
            db.execute(models.item_tags.insert(), tag_links)
        db.flush()

        # Sequenzen nachziehen (nur Postgres: explizite IDs verschieben sie nicht;
        # SQLite vergibt künftige rowids automatisch über max+1)
        if db.get_bind().dialect.name == "postgresql":
            for table in ("locations", "furniture", "slots", "tags", "items", "item_images", "item_events"):
                db.execute(text(
                    f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                    f"(SELECT COALESCE(MAX(id), 0) + 1 FROM {table}), false)"
                ))

        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except (IntegrityError, KeyError, TypeError, ValueError) as exc:
        db.rollback()
        raise HTTPException(
            400,
            "Sicherungsdatei ist beschädigt oder inkonsistent — Import zurückgerollt, "
            f"es wurde nichts geändert ({type(exc).__name__}).",
        )

    return {
        "locations": len(payload["locations"]),
        "furniture": len(payload["furniture"]),
        "slots": len(payload["slots"]),
        "tags": len(payload["tags"]),
        "items": item_count,
        "images": image_count,
        "skipped_images": skipped_images,
        "pre_restore_backup": f"backups/{backup_name}",
    }