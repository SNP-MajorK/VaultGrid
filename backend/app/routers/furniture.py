from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db

router = APIRouter()


def _counts(db: Session) -> tuple[dict[int, int], dict[int, int]]:
    slot_q = db.execute(
        select(models.Slot.furniture_id, func.count()).group_by(models.Slot.furniture_id)
    ).all()
    item_q = db.execute(
        select(models.Slot.furniture_id, func.count(models.Item.id))
        .join(models.Item, models.Item.slot_id == models.Slot.id)
        .group_by(models.Slot.furniture_id)
    ).all()
    items = dict(item_q)
    # Items, die DIREKT am Moebel liegen (z. B. Karton auf dem Schrank)
    direct_q = db.execute(
        select(models.Item.furniture_id, func.count(models.Item.id))
        .where(
            models.Item.furniture_id.isnot(None),
            models.Item.slot_id.is_(None),
        )
        .group_by(models.Item.furniture_id)
    ).all()
    for fid, cnt in direct_q:
        items[fid] = items.get(fid, 0) + cnt
    return dict(slot_q), items


def _to_out(f: models.Furniture, slots: dict[int, int], items: dict[int, int]) -> schemas.FurnitureOut:
    out = schemas.FurnitureOut.model_validate(f)
    out.slot_count = slots.get(f.id, 0)
    out.item_count = items.get(f.id, 0)
    return out


def _get(db: Session, fid: int) -> models.Furniture:
    f = db.get(models.Furniture, fid)
    if not f:
        raise HTTPException(404, "Möbel nicht gefunden")
    return f


@router.post("", response_model=schemas.FurnitureOut, status_code=201)
def create(payload: schemas.FurnitureCreate, db: Session = Depends(get_db)):
    if not db.get(models.Location, payload.location_id):
        raise HTTPException(404, "Location nicht gefunden")
    f = models.Furniture(**payload.model_dump())
    db.add(f)
    db.commit()
    db.refresh(f)
    return _to_out(f, {}, {})


@router.get("", response_model=list[schemas.FurnitureOut])
def list_all(location_id: int | None = None, db: Session = Depends(get_db)):
    q = select(models.Furniture)
    if location_id is not None:
        q = q.where(models.Furniture.location_id == location_id)
    rows = db.scalars(q.order_by(models.Furniture.name)).all()
    s, i = _counts(db)
    return [_to_out(f, s, i) for f in rows]


@router.get("/{furniture_id}", response_model=schemas.FurnitureOut)
def get_one(furniture_id: int, db: Session = Depends(get_db)):
    f = _get(db, furniture_id)
    s, i = _counts(db)
    return _to_out(f, s, i)


@router.patch("/{furniture_id}", response_model=schemas.FurnitureOut)
def update(furniture_id: int, payload: schemas.FurnitureUpdate, db: Session = Depends(get_db)):
    f = _get(db, furniture_id)
    data = payload.model_dump(exclude_unset=True)
    if "location_id" in data and data["location_id"] and not db.get(models.Location, data["location_id"]):
        raise HTTPException(404, "Location nicht gefunden")
    for k, v in data.items():
        setattr(f, k, v)
    db.commit()
    db.refresh(f)
    s, i = _counts(db)
    return _to_out(f, s, i)


@router.delete("/{furniture_id}", status_code=204)
def delete(furniture_id: int, db: Session = Depends(get_db)):
    f = _get(db, furniture_id)
    used_slots = db.scalar(
        select(func.count(models.Item.id))
        .join(models.Slot, models.Item.slot_id == models.Slot.id)
        .where(models.Slot.furniture_id == furniture_id)
    )
    used_direct = db.scalar(
        select(func.count(models.Item.id)).where(
            models.Item.furniture_id == furniture_id,
            models.Item.slot_id.is_(None),
        )
    )
    used = (used_slots or 0) + (used_direct or 0)
    if used:
        raise HTTPException(409, f"Möbel enthält noch {used} Item(s) — bitte zuerst leeren oder umräumen.")
    db.delete(f)
    db.commit()
