from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import models
from ..database import get_db
from ..path_utils import item_path_segments

router = APIRouter()


def build_export(db: Session) -> dict:
    """Vollständiger Inventar-Snapshot als Dict — Basis für Download UND NAS-Backup.

    Die Bilder selbst stecken nicht mit; sie liegen in UPLOAD_DIR und werden für
    das NAS-Backup separat als Archiv (uploads tar.gz) mitgesichert.
    """
    locations = db.scalars(select(models.Location).order_by(models.Location.id)).all()
    furniture = db.scalars(select(models.Furniture).order_by(models.Furniture.id)).all()
    slots = db.scalars(select(models.Slot).order_by(models.Slot.id)).all()
    tags = db.scalars(select(models.Tag).order_by(models.Tag.id)).all()
    items = db.scalars(
        select(models.Item)
        .options(
            selectinload(models.Item.tags),
            selectinload(models.Item.images),
            selectinload(models.Item.attributes),
        )
        .order_by(models.Item.id)
    ).all()
    events = db.scalars(select(models.ItemEvent).order_by(models.ItemEvent.id)).all()

    return {
        "app": "vaultgrid",
        "version": 1,
        "locations": [
            {"id": l.id, "name": l.name, "parent_id": l.parent_id} for l in locations
        ],
        "furniture": [
            {
                "id": f.id,
                "location_id": f.location_id,
                "name": f.name,
                "grid_rows": f.grid_rows,
                "grid_cols": f.grid_cols,
                "notes": f.notes,
            }
            for f in furniture
        ],
        "slots": [
            {
                "id": s.id,
                "furniture_id": s.furniture_id,
                "parent_slot_id": s.parent_slot_id,
                "name": s.name,
                "slot_type": s.slot_type,
                "code": s.code,
                "row_index": s.row_index,
                "col_index": s.col_index,
            }
            for s in slots
        ],
        "tags": [{"id": t.id, "name": t.name} for t in tags],
        "items": [
            {
                "id": i.id,
                "name": i.name,
                "code": i.code,
                "quantity": i.quantity,
                "notes": i.notes,
                "location_id": i.location_id,
                "slot_id": i.slot_id,
                "furniture_id": i.furniture_id,
                "lent_to": i.lent_to,
                "lent_where": i.lent_where,
                "lent_at": i.lent_at.isoformat() if i.lent_at else None,
                "purchase_date": i.purchase_date.isoformat() if i.purchase_date else None,
                "order_number": i.order_number,
                "purchase_location": i.purchase_location,
                "warranty_months": i.warranty_months,
                "warranty_expires": i.warranty_expires.isoformat() if i.warranty_expires else None,
                "created_at": i.created_at.isoformat() if i.created_at else None,
                "updated_at": i.updated_at.isoformat() if i.updated_at else None,
                "tags": sorted(t.name for t in i.tags),
                "attributes": [{"key": a.key, "value": a.value} for a in i.attributes],
                "path": item_path_segments(db, i),
                "images": [
                    {
                        "id": img.id,
                        "file_path": img.file_path,
                        "thumb_path": img.thumb_path,
                        "sort_order": img.sort_order,
                    }
                    for img in i.images
                ],
            }
            for i in items
        ],
        # Item-Historie (Audit-Log). Seit v1.12.0 dabei; ein alter Export ohne
        # diesen-Key bleibt importierbar (der Import behandelt ihn optional).
        "events": [
            {
                "id": e.id,
                "item_id": e.item_id,
                "event_type": e.event_type,
                "payload": e.payload,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in events
        ],
    }


@router.get("/export/json")
def export_json(db: Session = Depends(get_db)):
    return JSONResponse(build_export(db))