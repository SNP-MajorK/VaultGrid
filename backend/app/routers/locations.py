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
    locs = db.scalars(select(models.Location).order_by(models.Location.name)).all()
    by_id: dict[int, schemas.LocationTreeOut] = {}
    for l in locs:
        node = schemas.LocationTreeOut.model_validate(l)
        # model_validate füllt children bereits aus der ORM-Relationship —
        # sonst landet jedes Kind später ein zweites Mal in der Liste.
        node.children = []
        by_id[l.id] = node
    roots: list[schemas.LocationTreeOut] = []
    for l in locs:
        node = by_id[l.id]
        if l.parent_id and l.parent_id in by_id:
            by_id[l.parent_id].children.append(node)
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
    used = db.scalar(
        select(func.count(models.Item.id)).where(models.Item.location_id == location_id)
    )
    if used:
        raise HTTPException(409, f"Ort enthält noch {used} Item(s) direkt im Raum — bitte zuerst umräumen oder löschen.")
    db.delete(loc)
    db.commit()
