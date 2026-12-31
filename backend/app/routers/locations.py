from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db

router = APIRouter()


def _get(db: Session, location_id: int) -> models.Location:
    loc = db.get(models.Location, location_id)
    if not loc:
        raise HTTPException(404, "Location nicht gefunden")
    return loc


def _check_parent(db: Session, parent_id: int | None, self_id: int | None = None) -> None:
    if parent_id is None:
        return
    _get(db, parent_id)
    # Zyklus verhindern
    seen = {self_id} if self_id else set()
    cur = db.get(models.Location, parent_id)
    while cur:
        if cur.id in seen:
            raise HTTPException(400, "Zirkulare Eltern-Kind-Beziehung nicht erlaubt")
        seen.add(cur.id)
        cur = cur.parent


@router.post("", response_model=schemas.LocationOut, status_code=201)
def create(payload: schemas.LocationCreate, db: Session = Depends(get_db)):
    _check_parent(db, payload.parent_id)
    loc = models.Location(name=payload.name.strip(), parent_id=payload.parent_id)
    db.add(loc)
    db.commit()
    db.refresh(loc)
    return loc


@router.get("", response_model=list[schemas.LocationOut])
def list_all(db: Session = Depends(get_db)):
    return db.scalars(select(models.Location).order_by(models.Location.name)).all()


@router.get("/tree", response_model=list[schemas.LocationTreeOut])
def tree(db: Session = Depends(get_db)):
    # Spalten direkt lesen: model_validate über die ORM-Objekte würde die
    # children-Relationship pro Knoten lazy laden (N+1) — nur um sie danach
    # wieder wegzuwerfen.
    rows = db.execute(
        select(models.Location.id, models.Location.name, models.Location.parent_id).order_by(
            models.Location.name
        )
    ).all()
    by_id: dict[int, schemas.LocationTreeOut] = {
        r.id: schemas.LocationTreeOut(id=r.id, name=r.name, parent_id=r.parent_id, children=[])
        for r in rows
    }
    roots: list[schemas.LocationTreeOut] = []
    for r in rows:
        node = by_id[r.id]
        if r.parent_id and r.parent_id in by_id:
            by_id[r.parent_id].children.append(node)
        else:
            roots.append(node)
    return roots


@router.get("/{location_id}", response_model=schemas.LocationOut)
def get_one(location_id: int, db: Session = Depends(get_db)):
    return _get(db, location_id)


@router.patch("/{location_id}", response_model=schemas.LocationOut)
def update(location_id: int, payload: schemas.LocationUpdate, db: Session = Depends(get_db)):
    loc = _get(db, location_id)
    data = payload.model_dump(exclude_unset=True)
    if "parent_id" in data:
        _check_parent(db, data["parent_id"], self_id=location_id)
    if "name" in data and data["name"]:
        data["name"] = data["name"].strip()
    for k, v in data.items():
        setattr(loc, k, v)
    db.commit()
    db.refresh(loc)
    return loc


@router.delete("/{location_id}", status_code=204)
def delete(location_id: int, db: Session = Depends(get_db)):
    loc = _get(db, location_id)
    # Schutz muss den GESAMTEN Teilbaum abdecken (Ort + Unterorte + deren
    # Moebel/Faecher): sonst verschwinden per Cascade Moebel und Faecher
    # und die Items darin werden obdachlos (slot/location -> NULL).
    all_locs = db.scalars(select(models.Location)).all()
    subtree = {location_id}
    changed = True
    while changed:
        changed = False
        for l in all_locs:
            if l.parent_id in subtree and l.id not in subtree:
                subtree.add(l.id)
                changed = True
    used = db.scalar(
        select(func.count(models.Item.id)).where(models.Item.location_id.in_(subtree))
    )
    if not used:
        # Zusaetzlich absichern: Items in Faechern, deren location_id
        # (Altbestand) NULL sein koennte — direkt ueber die Fächer zaehlen.
        slot_ids = db.scalars(
            select(models.Slot.id)
            .join(models.Furniture, models.Slot.furniture_id == models.Furniture.id)
            .where(models.Furniture.location_id.in_(subtree))
        ).all()
        if slot_ids:
            used = db.scalar(
                select(func.count(models.Item.id)).where(models.Item.slot_id.in_(slot_ids))
            )
    if used:
        raise HTTPException(409, f"Ort (oder Unterorte) enthält noch {used} Item(s) — bitte zuerst umräumen oder löschen.")
    db.delete(loc)
    db.commit()
