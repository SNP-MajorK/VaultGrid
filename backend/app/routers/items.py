import os
import shutil
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from .. import models, schemas
from ..config import UPLOAD_DIR
from ..database import get_db
from ..path_utils import item_path_segments, item_path_str, item_path_targets
from ..thumbnails import delete_files
from .images import image_out

router = APIRouter()


def _resolve_tags(db: Session, names: list[str]) -> list[models.Tag]:
    tags: list[models.Tag] = []
    for raw in names:
        name = raw.strip().lower()
        if not name:
            continue
        tag = db.scalar(select(models.Tag).where(models.Tag.name == name))
        if not tag:
            tag = models.Tag(name=name)
            db.add(tag)
            db.flush()
        tags.append(tag)
    return tags


def _build_attributes(rows: list[schemas.ItemAttributeIn]) -> list[models.ItemAttribute]:
    """Aus Schluessel-Wert-Paaren werden ItemAttribute; leere Zeilen werden
    uebersprungen, die Formularreihenfolge bleibt erhalten (sort_order)."""
    attrs: list[models.ItemAttribute] = []
    for i, r in enumerate(rows or []):
        k, v = r.key.strip(), r.value.strip()
        if k and v:
            attrs.append(models.ItemAttribute(key=k, value=v, sort_order=i))
    return attrs


def _get(db: Session, item_id: int) -> models.Item:
    item = db.scalar(
        select(models.Item).options(
            selectinload(models.Item.tags),
            selectinload(models.Item.images),
            selectinload(models.Item.attributes),
        ).where(models.Item.id == item_id)
    )
    if not item:
        raise HTTPException(404, "Item nicht gefunden")
    return item


def _log_event(db: Session, item_id: int, event_type: str, payload: dict | None = None) -> None:
    """Ereignis fuer den Item-Verlauf (Audit-Log) eintragen.

    Wird in der Transaktion des aufrufenden Routers mitgecommittet;
    die Timeline liefert GET /items/{id}/events.
    """
    db.add(models.ItemEvent(item_id=item_id, event_type=event_type, payload=payload))


def _validate_place(
    db: Session,
    location_id: int | None,
    slot_id: int | None,
    furniture_id: int | None = None,
) -> None:
    if slot_id is not None and not db.get(models.Slot, slot_id):
        raise HTTPException(404, "Slot nicht gefunden")
    if furniture_id is not None and not db.get(models.Furniture, furniture_id):
        raise HTTPException(404, "Möbel nicht gefunden")
    if location_id is not None and not db.get(models.Location, location_id):
        raise HTTPException(404, "Location nicht gefunden")


def _to_out(db: Session, item: models.Item) -> schemas.ItemOut:
    out = schemas.ItemOut.model_validate(item)
    out.tags = sorted(t.name for t in item.tags)
    out.path = item_path_segments(db, item)
    out.path_str = " > ".join(out.path)
    out.path_targets = [schemas.PathTarget(**t) for t in item_path_targets(db, item)]
    out.images = [image_out(img) for img in item.images]
    return out


@router.post("", response_model=schemas.ItemOut, status_code=201)
def create(payload: schemas.ItemCreate, db: Session = Depends(get_db)):
    _validate_place(db, payload.location_id, payload.slot_id, payload.furniture_id)
    if not payload.location_id and not payload.slot_id and not payload.furniture_id:
        raise HTTPException(400, "Item braucht einen Ort: slot_id, furniture_id oder location_id")
    location_id = payload.location_id
    furniture_id = None
    if payload.slot_id:
        # Ort immer synchron zum Fach — wie bei update(); sonst waere
        # location_id NULL und der Loeschschutz/ die Raumansicht wuerden
        # das Item nicht sehen.
        slot = db.get(models.Slot, payload.slot_id)
        furn = db.get(models.Furniture, slot.furniture_id) if slot and slot.furniture_id else None
        if furn is None:
            raise HTTPException(400, "Slot hängt an keinem Möbel")
        if location_id and location_id != furn.location_id:
            raise HTTPException(400, "Das Fach liegt in einem anderen Ort")
        location_id = furn.location_id
    elif payload.furniture_id:
        # Direkt am Moebel (z. B. Karton auf dem Schrank) — ohne Fach.
        furn = db.get(models.Furniture, payload.furniture_id)
        if location_id and location_id != furn.location_id:
            raise HTTPException(400, "Das Möbel liegt in einem anderen Ort")
        location_id = furn.location_id
        furniture_id = furn.id
    item = models.Item(
        name=payload.name.strip(),
        code=(payload.code or None),
        quantity=payload.quantity,
        notes=(payload.notes or None),
        location_id=location_id,
        furniture_id=furniture_id,
        slot_id=payload.slot_id,
        purchase_date=payload.purchase_date,
        order_number=payload.order_number,
        purchase_location=payload.purchase_location,
        warranty_months=payload.warranty_months,
    )
    item.tags = _resolve_tags(db, payload.tags)
    item.attributes = _build_attributes(payload.attributes)
    db.add(item)
    db.flush()  # ID holen — der erste Verlaufseintrag referenziert sie
    _log_event(db, item.id, "created", {"path": item_path_str(db, item) or None})
    db.commit()
    db.refresh(item)
    return _to_out(db, item)


@router.get("", response_model=list[schemas.ItemOut])
def list_all(
    slot_id: int | None = None,
    location_id: int | None = None,
    furniture_id: int | None = None,
    tag: str | None = None,
    limit: int = 500,
    db: Session = Depends(get_db),
):
    q = select(models.Item).options(
        selectinload(models.Item.tags),
        selectinload(models.Item.images),
        selectinload(models.Item.attributes),
    )
    if slot_id is not None:
        q = q.where(models.Item.slot_id == slot_id)
    if location_id is not None:
        q = q.where(models.Item.location_id == location_id)
    if furniture_id is not None:
        # Nur Items, die DIREKT am Moebel liegen (ohne Fach) — die haben
        # furniture_id gesetzt und slot_id NULL.
        q = q.where(
            models.Item.furniture_id == furniture_id,
            models.Item.slot_id.is_(None),
        )
    if tag:
        q = q.join(models.item_tags).join(models.Tag).where(models.Tag.name == tag.strip().lower())
    rows = db.scalars(q.order_by(models.Item.name).limit(min(limit, 2000))).all()
    return [_to_out(db, it) for it in rows]


@router.get("/attributes/keys", response_model=list[str])
def attribute_keys(db: Session = Depends(get_db)) -> list[str]:
    """Alle bisher genutzten Attribut-Schluessel (nach Nutzung absteigend) —
    fuer die Autovervollstaendigung im Attribut-Formular."""
    rows = db.execute(
        select(models.ItemAttribute.key, func.count().label("n"))
        .group_by(models.ItemAttribute.key)
        .order_by(func.count().desc(), models.ItemAttribute.key)
        .limit(50)
    ).all()
    return [r[0] for r in rows]


@router.get("/lent", response_model=list[schemas.ItemBrief])
def lent_items(db: Session = Depends(get_db)):
    """Alle Items, die aktuell verliehen oder in Benutzung sind (neueste zuerst)."""
    from ._search_core import _PlaceIndex, _brief

    stmt = (
        select(models.Item)
        .options(selectinload(models.Item.tags), selectinload(models.Item.images))
        .where(models.Item.lent_at.is_not(None))
        .order_by(models.Item.lent_at.desc())
    )
    index = _PlaceIndex(db)
    return [_brief(i, index.item_path(i)) for i in db.scalars(stmt).all()]


@router.get("/{item_id}", response_model=schemas.ItemOut)
def get_one(item_id: int, db: Session = Depends(get_db)):
    return _to_out(db, _get(db, item_id))


@router.get("/{item_id}/events", response_model=list[schemas.ItemEventOut])
def list_item_events(item_id: int, db: Session = Depends(get_db)):
    """Verlauf eines Items als Timeline — neuestes Ereignis zuerst."""
    _get(db, item_id)
    return list(
        db.scalars(
            select(models.ItemEvent)
            .where(models.ItemEvent.item_id == item_id)
            .order_by(models.ItemEvent.created_at.desc(), models.ItemEvent.id.desc())
        ).all()
    )


@router.patch("/{item_id}", response_model=schemas.ItemOut)
def update(item_id: int, payload: schemas.ItemUpdate, db: Session = Depends(get_db)):
    item = _get(db, item_id)
    data = payload.model_dump(exclude_unset=True)
    tags = data.pop("tags", None)
    attributes = data.pop("attributes", None)  # typisiert ueber payload.attributes
    clear_lent = data.pop("clear_lent", False)
    if "location_id" in data or "slot_id" in data or "furniture_id" in data:
        new_slot = data["slot_id"] if "slot_id" in data else item.slot_id
        # furniture_id zaehlt nur, wenn es explizit mitsendet wurde —
        # sonst wuerde ein alter Direkt-Moebel bei einem reinen
        # Ortswechsel fälschlich "gerettet".
        new_furn = data["furniture_id"] if "furniture_id" in data else None
        _validate_place(db, data.get("location_id", item.location_id), new_slot, new_furn)
        if new_slot:
            slot = db.get(models.Slot, new_slot)
            furn = db.get(models.Furniture, slot.furniture_id) if slot and slot.furniture_id else None
            if furn is None:
                raise HTTPException(400, "Slot hängt an keinem Möbel")
            if data.get("location_id") and data["location_id"] != furn.location_id:
                raise HTTPException(400, "Das Fach liegt in einem anderen Ort")
            data["location_id"] = furn.location_id  # Ort immer synchron zum Fach
            data["furniture_id"] = None  # Fach impliziert das Möbel — nicht doppelt speichern
        elif new_furn:
            # Direkt ans Möbel (z. B. Karton auf dem Schrank) — ohne Fach.
            furn = db.get(models.Furniture, new_furn)
            if data.get("location_id") and data["location_id"] != furn.location_id:
                raise HTTPException(400, "Das Möbel liegt in einem anderen Ort")
            data["location_id"] = furn.location_id  # Ort immer synchron zum Möbel
        else:
            # Zurueck auf reine Ortsebene (z. B. Ortswechsel innerhalb des Raums)
            data["furniture_id"] = None
    # --- Verlauf: Ist-Zustand snapshoten, bevor etwas geaendert wird ---
    old_pos = (item.location_id, item.slot_id, item.furniture_id)
    old_path = item_path_str(db, item)
    old_lent = item.lent_at is not None
    old_lent_to, old_lent_where = item.lent_to, item.lent_where
    old_tags = sorted(t.name for t in item.tags)
    old_attrs = sorted((a.key, a.value) for a in item.attributes)
    plain_fields = (
        "name",
        "code",
        "quantity",
        "notes",
        "purchase_date",
        "order_number",
        "purchase_location",
        "warranty_months",
    )
    old_plain = {f: getattr(item, f) for f in plain_fields}

    for k, v in data.items():
        setattr(item, k, v)
    if clear_lent:
        item.lent_to = item.lent_where = item.lent_at = None
    elif (item.lent_to or item.lent_where) and not item.lent_at:
        # erstmals als verliehen/in-Benutzung markiert -> Startdatum setzen
        item.lent_at = models.utcnow()
    if tags is not None:
        item.tags = _resolve_tags(db, tags)
    if attributes is not None:
        item.attributes = _build_attributes(payload.attributes)

    # --- Verlauf: Ereignisse aus den Aenderungen ableiten ---
    is_lent = item.lent_at is not None
    lent_transition = is_lent != old_lent
    if (item.location_id, item.slot_id, item.furniture_id) != old_pos:
        _log_event(
            db,
            item.id,
            "moved",
            {"from": old_path or None, "to": item_path_str(db, item) or None},
        )
    if is_lent and not old_lent:
        _log_event(db, item.id, "lent", {"to": item.lent_to, "where": item.lent_where})
    elif old_lent and not is_lent:
        _log_event(db, item.id, "returned")
    changed = [f for f in plain_fields if getattr(item, f) != old_plain[f]]
    if tags is not None and sorted(t.name for t in item.tags) != old_tags:
        changed.append("tags")
    if attributes is not None and sorted((a.key, a.value) for a in item.attributes) != old_attrs:
        changed.append("attributes")
    if not lent_transition:
        # Verleih-Felder nur als "updated" fuehren, wenn kein lent/returned-
        # Ereignis lief — sonst ware die Info doppelt da.
        if item.lent_to != old_lent_to:
            changed.append("lent_to")
        if item.lent_where != old_lent_where:
            changed.append("lent_where")
    if changed:
        _log_event(db, item.id, "updated", {"fields": changed})

    db.commit()
    db.refresh(item)
    return _to_out(db, item)


def _copy_image_file(rel: str) -> str:
    """Kopiert eine Bilddatei unter einen neuen UUID-Namen (gleicher Unterordner)
    und gibt den neuen Rel-Pfad zurueck. Roher Dateikopie statt Re-Encoding:
    Qualitaet, Transparenz und Animationen bleiben exakt erhalten — wichtig,
    weil jede Kopie ihre EIGENEN Dateien braucht (delete_files eines Items
    duerfte keine Dateien fremder Items loeschen)."""
    root = os.path.realpath(UPLOAD_DIR)
    src = os.path.realpath(os.path.join(UPLOAD_DIR, rel))
    if not src.startswith(root) or not os.path.isfile(src):
        raise OSError(f"Bilddatei fehlt auf der Platte: {rel}")
    ext = os.path.splitext(rel)[1] or ".bin"
    dst_rel = os.path.join(os.path.dirname(rel), uuid.uuid4().hex + ext)
    shutil.copyfile(src, os.path.join(UPLOAD_DIR, dst_rel))
    return dst_rel


@router.post("/{item_id}/duplicate", response_model=list[schemas.ItemOut], status_code=201)
def duplicate(item_id: int, payload: schemas.ItemDuplicateIn, db: Session = Depends(get_db)):
    """Item duplizieren — fuer gleichartige Einzelstuecke (z. B. drei
    Bohrmaschinen, von denen einzelne verliehen werden). Jede Kopie ist ein
    eigenes Item mit quantity=1 am gleichen Ort; Photos, Tags, Attribute und
    Kauf-/Garantie-Infos werden mitkopiert (Bilder als echte Dateikopien). Der Verleih-Status
    wird NICHT uebernommen — Kopien gelten als im Haus. Mit
    delete_source=true verschwindet das Original nach dem Duplizieren
    (Aufteilen einer Menge in Einzelstuecke)."""
    src = _get(db, item_id)
    created: list[models.Item] = []
    for _ in range(payload.count):
        new = models.Item(
            location_id=src.location_id,
            furniture_id=src.furniture_id,
            slot_id=src.slot_id,
            name=src.name,
            code=src.code,
            quantity=1,
            notes=src.notes,
            # Kauf-/Garantie-Infos gehören zum gleichen Produkt — miterben
            purchase_date=src.purchase_date,
            order_number=src.order_number,
            purchase_location=src.purchase_location,
            warranty_months=src.warranty_months,
        )
        new.tags = list(src.tags)
        new.attributes = [
            models.ItemAttribute(key=a.key, value=a.value, sort_order=a.sort_order)
            for a in src.attributes
        ]
        for img in src.images:
            try:
                orig_rel = _copy_image_file(img.file_path)
                thumb_rel = _copy_image_file(img.thumb_path)
            except OSError:
                continue  # Quelldatei fehlt/beschaedigt: Kopie ohne dieses Bild
            new.images.append(
                models.ItemImage(file_path=orig_rel, thumb_path=thumb_rel, sort_order=img.sort_order)
            )
        db.add(new)
        db.flush()  # ID holen — das duplicated-Ereignis referenziert sie
        _log_event(
            db,
            new.id,
            "duplicated",
            {"from_item_id": src.id, "from_name": src.name},
        )
        created.append(new)
    db.commit()
    for c in created:
        db.refresh(c)

    if payload.delete_source:
        for img in src.images:
            delete_files(img.file_path, img.thumb_path)
        db.delete(src)
        db.commit()

    return [_to_out(db, c) for c in created]


@router.delete("/{item_id}", status_code=204)
def delete(item_id: int, db: Session = Depends(get_db)):
    item = _get(db, item_id)
    for img in item.images:
        delete_files(img.file_path, img.thumb_path)
    db.delete(item)
    db.commit()
