from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db

router = APIRouter()


def _counts(db: Session) -> dict[int, int]:
    rows = db.execute(
        select(models.item_tags.c.tag_id, func.count())
        .group_by(models.item_tags.c.tag_id)
    ).all()
    return dict(rows)


def _to_out(t: models.Tag, counts: dict[int, int]) -> schemas.TagOut:
    out = schemas.TagOut.model_validate(t)
    out.item_count = counts.get(t.id, 0)
    return out


@router.post("", response_model=schemas.TagOut, status_code=201)
def create(payload: schemas.TagCreate, db: Session = Depends(get_db)):
    existing = db.scalar(select(models.Tag).where(models.Tag.name == payload.name))
    if existing:
        raise HTTPException(409, "Tag existiert bereits")
    t = models.Tag(name=payload.name)
    db.add(t)
    db.commit()
    db.refresh(t)
    return _to_out(t, {})


@router.get("", response_model=list[schemas.TagOut])
def list_all(db: Session = Depends(get_db)):
    rows = db.scalars(select(models.Tag).order_by(models.Tag.name)).all()
    counts = _counts(db)
    return [_to_out(t, counts) for t in rows]


@router.get("/{tag_id}", response_model=schemas.TagOut)
def get_one(tag_id: int, db: Session = Depends(get_db)):
    t = db.get(models.Tag, tag_id)
    if not t:
        raise HTTPException(404, "Tag nicht gefunden")
    return _to_out(t, _counts(db))


@router.patch("/{tag_id}", response_model=schemas.TagOut)
def update(tag_id: int, payload: schemas.TagCreate, db: Session = Depends(get_db)):
    t = db.get(models.Tag, tag_id)
    if not t:
        raise HTTPException(404, "Tag nicht gefunden")
    clash = db.scalar(select(models.Tag).where(models.Tag.name == payload.name, models.Tag.id != tag_id))
    if clash:
        raise HTTPException(409, "Tag-Name bereits vergeben")
    t.name = payload.name
    db.commit()
    db.refresh(t)
    return _to_out(t, _counts(db))


@router.delete("/{tag_id}", status_code=204)
def delete(tag_id: int, db: Session = Depends(get_db)):
    t = db.get(models.Tag, tag_id)
    if not t:
        raise HTTPException(404, "Tag nicht gefunden")
    db.delete(t)
    db.commit()
