"""Hilfsfunktionen zum Bau vollständiger Ortspfade (Breadcrumbs)."""

from sqlalchemy.orm import Session

from .models import Furniture, Item, Location, Slot


def location_chain(db: Session, location_id: int | None) -> list[Location]:
    """Root -> ... -> Location."""
    chain: list[Location] = []
    seen: set[int] = set()
    current = db.get(Location, location_id) if location_id else None
    while current and current.id not in seen:
        seen.add(current.id)
        chain.append(current)
        current = current.parent
    chain.reverse()
    return chain


def furniture_chain(db: Session, furniture_id: int | None) -> Furniture | None:
    return db.get(Furniture, furniture_id) if furniture_id else None


def slot_chain(db: Session, slot_id: int | None) -> list[Slot]:
    """Root-Slot -> ... -> Slot."""
    chain: list[Slot] = []
    seen: set[int] = set()
    current = db.get(Slot, slot_id) if slot_id else None
    while current and current.id not in seen:
        seen.add(current.id)
        chain.append(current)
        current = current.parent_slot
    chain.reverse()
    return chain


def item_path_segments(db: Session, item: Item) -> list[str]:
    """Vollständiger Pfad zu einem Item als Segmentliste."""
    segments: list[str] = []
    if item.slot_id:
        slot = db.get(Slot, item.slot_id)
        if slot:
            furn = db.get(Furniture, slot.furniture_id)
            segments.extend(loc.name for loc in location_chain(db, furn.location_id if furn else None))
            if furn:
                segments.append(furn.name)
            segments.extend(s.name for s in slot_chain(db, slot.id))
    elif item.furniture_id:
        # Direkt am Moebel (z. B. Karton auf dem Schrank) — ohne Fach.
        furn = db.get(Furniture, item.furniture_id)
        if furn:
            segments.extend(loc.name for loc in location_chain(db, furn.location_id))
            segments.append(furn.name)
    elif item.location_id:
        segments.extend(loc.name for loc in location_chain(db, item.location_id))
    return segments


def item_path_str(db: Session, item: Item) -> str:
    return " > ".join(item_path_segments(db, item))


def item_path_targets(db: Session, item: Item) -> list[dict]:
    """Vollständiger Pfad als klickbare Ziele: [{kind: l|f|s, id, name}].

    Gespiegelt zu item_path_segments — gleiche Reihenfolge, nur mit Typ und
    ID pro Segment, damit die Item-Seite die Brotkrümelpfade verlinken kann
    (Deep-Link in die Ortsansicht, wie bei QR-Codes).
    """
    targets: list[dict] = []
    if item.slot_id:
        slot = db.get(Slot, item.slot_id)
        if slot:
            furn = db.get(Furniture, slot.furniture_id)
            for loc in location_chain(db, furn.location_id if furn else None):
                targets.append({"kind": "l", "id": loc.id, "name": loc.name})
            if furn:
                targets.append({"kind": "f", "id": furn.id, "name": furn.name})
            for s in slot_chain(db, slot.id):
                targets.append({"kind": "s", "id": s.id, "name": s.name})
    elif item.furniture_id:
        furn = db.get(Furniture, item.furniture_id)
        if furn:
            for loc in location_chain(db, furn.location_id):
                targets.append({"kind": "l", "id": loc.id, "name": loc.name})
            targets.append({"kind": "f", "id": furn.id, "name": furn.name})
    elif item.location_id:
        for loc in location_chain(db, item.location_id):
            targets.append({"kind": "l", "id": loc.id, "name": loc.name})
    return targets


def slot_path_segments(db: Session, slot: Slot) -> list[str]:
    furn = db.get(Furniture, slot.furniture_id)
    segments: list[str] = []
    if furn:
        segments.extend(loc.name for loc in location_chain(db, furn.location_id))
        segments.append(furn.name)
    segments.extend(s.name for s in slot_chain(db, slot.id))
    return segments
