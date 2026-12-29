from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..path_utils import slot_path_segments

router = APIRouter()


def _counts(db: Session) -> tuple[dict[int, int], dict[int, int]]:
    item_q = db.execute(
        select(models.Item.slot_id, func.count()).where(models.Item.slot_id.isnot(None)).group_by(models.Item.slot_id)
    ).all()
    child_q = db.execute(
        select(models.Slot.parent_slot_id, func.count())
        .where(models.Slot.parent_slot_id.isnot(None))
        .group_by(models.Slot.parent_slot_id)
    ).all()
    return dict(item_q), dict(child_q)


def _to_out(s: models.Slot, items: dict[int, int], children: dict[int, int]) -> schemas.SlotOut:
    out = schemas.SlotOut.model_validate(s)
    out.item_count = items.get(s.id, 0)
    out.child_count = children.get(s.id, 0)
    return out


def _get(db: Session, slot_id: int) -> models.Slot:
    s = db.get(models.Slot, slot_id)
    if not s:
        raise HTTPException(404, "Slot nicht gefunden")
    return s


def _validate_parent(db: Session, furniture_id: int, parent_slot_id: int | None, self_id: int | None = None) -> None:
    if parent_slot_id is None:
        return
    parent = _get(db, parent_slot_id)
    if parent.furniture_id != furniture_id:
        raise HTTPException(400, "Eltern-Slot gehört zu einem anderen Möbelstück")
    seen = {self_id} if self_id else set()
    cur: models.Slot | None = parent
    while cur:
        if cur.id in seen:
            raise HTTPException(400, "Zirkulare Eltern-Kind-Beziehung nicht erlaubt")
        seen.add(cur.id)
        cur = cur.parent_slot


@router.post("", response_model=schemas.SlotOut, status_code=201)
def create(payload: schemas.SlotCreate, db: Session = Depends(get_db)):
    if not db.get(models.Furniture, payload.furniture_id):
        raise HTTPException(404, "Möbel nicht gefunden")
    _validate_parent(db, payload.furniture_id, payload.parent_slot_id)
    s = models.Slot(**payload.model_dump())
    db.add(s)
    db.commit()
    db.refresh(s)
    return _to_out(s, {}, {})


@router.get("", response_model=list[schemas.SlotOut])
def list_all(furniture_id: int | None = None, parent_slot_id: int | None = None, db: Session = Depends(get_db)):
    q = select(models.Slot)
    if furniture_id is not None:
        q = q.where(models.Slot.furniture_id == furniture_id)
    if parent_slot_id is not None:
        q = q.where(models.Slot.parent_slot_id == parent_slot_id)
    rows = db.scalars(q.order_by(models.Slot.row_index, models.Slot.col_index, models.Slot.name)).all()
    items, children = _counts(db)
    return [_to_out(s, items, children) for s in rows]


@router.get("/tree", response_model=list[schemas.SlotTreeOut])
def tree(furniture_id: int = 0, db: Session = Depends(get_db)):
    if not furniture_id:
        raise HTTPException(400, "furniture_id erforderlich")
    slots = db.scalars(select(models.Slot).where(models.Slot.furniture_id == furniture_id)).all()
    by_id = {s.id: schemas.SlotTreeOut.model_validate(s) for s in slots}
    roots: list[schemas.SlotTreeOut] = []
    for s in slots:
        node = by_id[s.id]
        if s.parent_slot_id and s.parent_slot_id in by_id:
            by_id[s.parent_slot_id].children.append(node)
        else:
            roots.append(node)
    return roots


@router.get("/{slot_id}", response_model=schemas.SlotOut)
def get_one(slot_id: int, db: Session = Depends(get_db)):
    s = _get(db, slot_id)
    items, children = _counts(db)
    return _to_out(s, items, children)


@router.get("/{slot_id}/path", response_model=list[str])
def get_path(slot_id: int, db: Session = Depends(get_db)):
    return slot_path_segments(db, _get(db, slot_id))


@router.patch("/{slot_id}", response_model=schemas.SlotOut)
def update(slot_id: int, payload: schemas.SlotUpdate, db: Session = Depends(get_db)):
    s = _get(db, slot_id)
    data = payload.model_dump(exclude_unset=True)
    if "parent_slot_id" in data:
        _validate_parent(db, s.furniture_id, data["parent_slot_id"], self_id=slot_id)
    for k, v in data.items():
        setattr(s, k, v)
    db.commit()
    db.refresh(s)
    items, children = _counts(db)
    return _to_out(s, items, children)


@router.delete("/{slot_id}", status_code=204)
def delete(slot_id: int, db: Session = Depends(get_db)):
    s = _get(db, slot_id)
    # gesamte Unterbaum schützen: Items in Slot oder beliebigen Kind-Slots
    all_slots = db.scalars(select(models.Slot).where(models.Slot.furniture_id == s.furniture_id)).all()
    children: dict[int | None, list[models.Slot]] = {}
    for x in all_slots:
        children.setdefault(x.parent_slot_id, []).append(x)
    subtree: list[int] = []
    stack = [slot_id]
    while stack:
        cur = stack.pop()
        subtree.append(cur)
        stack.extend(x.id for x in children.get(cur, []))
    used = db.scalar(
        select(func.count(models.Item.id)).where(models.Item.slot_id.in_(subtree))
    )
    if used:
        raise HTTPException(409, f"Fach (inkl. Unterfächern) enthält noch {used} Item(s) — bitte zuerst leeren.")
    db.delete(s)
    db.commit()
