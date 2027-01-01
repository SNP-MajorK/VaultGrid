"""Schnellsuche: Items (Name/Code/Notizen), Tags und vollständiger Ortspfad.

Strategie: Bei leerem Query die neuesten Items. Bei Query baut die Suche
zuerst einen In-Memory-Index der Ortshierografie (Locations/Möbel/Slots —
für Haushaltsgröße problemlos) und übersetzt Orts-Treffer (z. B.
„Schublade 3“, „Keller“, „BOX-K-04“) in ID-Mengen für die SQL-Abfrage.
"""

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from .. import models, schemas
from .images import file_ver


class _PlaceIndex:
    """In-Memory-Index der Ortshierarchie für Pfad-Bau und Orts-Suche."""

    def __init__(self, db: Session):
        self.locations = {l.id: l for l in db.scalars(select(models.Location)).all()}
        self.furniture = {f.id: f for f in db.scalars(select(models.Furniture)).all()}
        self.slots = {s.id: s for s in db.scalars(select(models.Slot)).all()}
        self._loc_children: dict[int | None, list[int]] = {}
        self._slot_children: dict[int | None, list[int]] = {}
        for l in self.locations.values():
            self._loc_children.setdefault(l.parent_id, []).append(l.id)
        for s in self.slots.values():
            self._slot_children.setdefault(s.parent_slot_id, []).append(s.id)

    # ---------- Pfade ----------

    def loc_path(self, loc_id: int | None) -> str:
        names: list[str] = []
        seen: set[int] = set()
        cur = self.locations.get(loc_id) if loc_id else None
        while cur and cur.id not in seen:
            seen.add(cur.id)
            names.append(cur.name)
            cur = self.locations.get(cur.parent_id) if cur.parent_id else None
        return " > ".join(reversed(names))

    def slot_path(self, slot_id: int | None) -> str:
        slot = self.slots.get(slot_id) if slot_id else None
        if not slot:
            return ""
        furn = self.furniture.get(slot.furniture_id)
        segs = [self.loc_path(furn.location_id)] if furn else []
        if furn:
            segs.append(furn.name)
        chain: list[str] = []
        seen: set[int] = set()
        cur: models.Slot | None = slot
        while cur and cur.id not in seen:
            seen.add(cur.id)
            chain.append(cur.name)
            cur = self.slots.get(cur.parent_slot_id) if cur.parent_slot_id else None
        chain.reverse()
        segs.extend(chain)
        return " > ".join(s for s in segs if s)

    def item_path(self, item: models.Item) -> str:
        if item.slot_id:
            return self.slot_path(item.slot_id)
        if item.furniture_id:
            # Direkt am Moebel (z. B. Karton auf dem Schrank) — ohne Fach.
            furn = self.furniture.get(item.furniture_id)
            if furn:
                lp = self.loc_path(furn.location_id)
                return f"{lp} > {furn.name}" if lp else furn.name
        return self.loc_path(item.location_id)

    # ---------- Orts-Treffer ----------

    def matching_location_ids(self, q: str) -> set[int]:
        """Orte, die q im Namen haben, plus alle Nachkommen."""
        roots = [lid for lid, l in self.locations.items() if q in l.name.lower()]
        out: set[int] = set()
        stack = list(roots)
        while stack:
            cur = stack.pop()
            if cur in out:
                continue
            out.add(cur)
            stack.extend(self._loc_children.get(cur, []))
        return out

    def matching_furniture_ids(self, q: str, loc_ids: set[int]) -> set[int]:
        """Moebel, deren Name zu q passt oder die in passenden Orten liegen —
        fuer Fächer UND Items, die direkt am Moebel liegen."""
        return {
            f.id
            for f in self.furniture.values()
            if q in f.name.lower() or f.location_id in loc_ids
        }

    def matching_slot_ids(self, q: str, loc_ids: set[int]) -> set[int]:
        """Slots, deren Name/Code matcht, Slots von Möbeln mit Namens-Treffer
        oder in passenden Orten, plus jeweils alle Kind-Slots."""
        furn_ids = self.matching_furniture_ids(q, loc_ids)
        roots = {
            s.id
            for s in self.slots.values()
            if s.furniture_id in furn_ids
            or q in s.name.lower()
            or (s.code and q in s.code.lower())
        }
        out: set[int] = set()
        stack = list(roots)
        while stack:
            cur = stack.pop()
            if cur in out:
                continue
            out.add(cur)
            stack.extend(self._slot_children.get(cur, []))
        return out


def _brief(item: models.Item, path_str: str) -> schemas.ItemBrief:
    out = schemas.ItemBrief.model_validate(item)
    img = item.images[0] if item.images else None
    # ?v=-Cache-Buster wie in image_out, damit gedrehte Bilder hier nicht
    # aus dem 7-Tage-Cache als alt ausgespielt werden
    out.thumb_url = f"/api/v1/images/{img.id}/thumb?v={file_ver(img.file_path)}" if img else None
    out.path_str = path_str
    return out


def _attr_item_ids(like: str):
    """Item-IDs, deren Attribut-Schluessel oder -Wert dem Suchtext entsprechen.
    Werte werden zusaetzlich ohne Leerzeichen verglichen, damit "12V" auch
    "12 V" findet (und umgekehrt)."""
    return select(models.ItemAttribute.item_id).where(
        or_(
            models.ItemAttribute.key.ilike(like),
            func.replace(models.ItemAttribute.value, " ", "").ilike(like.replace(" ", "")),
        )
    )


def search_items(
    db: Session,
    q: str,
    tag: str | None = None,
    limit: int = 50,
    index: "_PlaceIndex | None" = None,
) -> list[schemas.ItemBrief]:
    q = (q or "").strip().lower()
    stmt = select(models.Item).options(
        selectinload(models.Item.tags), selectinload(models.Item.images)
    )
    if tag:
        stmt = stmt.join(models.item_tags).join(models.Tag).where(
            models.Tag.name == tag.strip().lower()
        )

    if index is None:
        index = _PlaceIndex(db)

    if q:
        like = f"%{q}%"
        loc_ids = index.matching_location_ids(q)
        slot_ids = index.matching_slot_ids(q, loc_ids)
        furn_ids = index.matching_furniture_ids(q, loc_ids)
        stmt = stmt.where(
            or_(
                models.Item.name.ilike(like),
                models.Item.code.ilike(like),
                models.Item.notes.ilike(like),
                models.Item.tags.any(models.Tag.name.ilike(like)),
                models.Item.id.in_(_attr_item_ids(like)),
                models.Item.slot_id.in_(slot_ids) if slot_ids else False,
                models.Item.furniture_id.in_(furn_ids) if furn_ids else False,
                models.Item.location_id.in_(loc_ids) if loc_ids else False,
            )
        )
    stmt = stmt.order_by(models.Item.name if q else models.Item.created_at.desc()).limit(
        min(max(limit, 1), 200)
    )

    briefs: list[schemas.ItemBrief] = []
    for item in db.scalars(stmt).all():
        briefs.append(_brief(item, index.item_path(item)))
        if len(briefs) >= limit:
            break
    return briefs


def search_places(
    db: Session,
    q: str,
    tag: str | None = None,
    limit: int = 50,
    index: "_PlaceIndex | None" = None,
) -> list[schemas.PlaceHit]:
    """Lagerorte nach ihrem Inhalt: welche Orte/Möbel/ Fächer enthalten
    Gegenstände, die q (Name/Code/Notizen/Tags) oder dem Tag matchen?

    Gruppiert wird ins tiefste Lagerfach: Fach > Möbel > Ort.
    """
    q = (q or "").strip().lower()
    if not q:
        return []
    like = f"%{q}%"
    stmt = select(models.Item).options(selectinload(models.Item.tags))
    if tag:
        stmt = stmt.join(models.item_tags).join(models.Tag).where(
            models.Tag.name == tag.strip().lower()
        )
    stmt = stmt.where(
        or_(
            models.Item.name.ilike(like),
            models.Item.code.ilike(like),
            models.Item.notes.ilike(like),
            models.Item.tags.any(models.Tag.name.ilike(like)),
            models.Item.id.in_(_attr_item_ids(like)),
        )
    ).limit(1000)

    if index is None:
        index = _PlaceIndex(db)
    groups: dict[tuple[str, int], dict] = {}
    for it in db.scalars(stmt).all():
        if it.slot_id and it.slot_id in index.slots:
            key = ("s", it.slot_id)
        elif it.furniture_id and it.furniture_id in index.furniture:
            # Direkt am Moebel Liegende (z. B. Karton auf dem Schrank)
            key = ("f", it.furniture_id)
        else:
            key = ("l", it.location_id)
        g = groups.setdefault(key, {"names": [], "count": 0})
        g["count"] += 1
        if len(g["names"]) < 3:
            g["names"].append(it.name)

    out: list[schemas.PlaceHit] = []
    for (kind, pid), g in groups.items():
        if kind == "s":
            name = index.slots[pid].name
            path = index.slot_path(pid)
        elif kind == "f":
            f = index.furniture[pid]
            name = f.name
            loc_path = index.loc_path(f.location_id)
            path = f"{loc_path} > {f.name}" if loc_path else f.name
        else:
            loc = index.locations.get(pid)
            if not loc:
                continue
            name = loc.name
            path = index.loc_path(pid)
        out.append(
            schemas.PlaceHit(
                kind=kind,
                id=pid,
                name=name,
                path_str=path,
                item_count=g["count"],
                names=g["names"],
            )
        )
    out.sort(key=lambda h: (-h.item_count, h.path_str))
    return out[:limit]
