"""Dashboard: Uebersicht ueber das ganze Inventar — vier Karten.

- Garantie: abgelaufen + laeuft in <= 60 Tagen ab
- Verliehen: alles, was gerade ausser Haus ist
- Zuletzt erfasst: Items der letzten 14 Tage
- Ohne Foto: Anzahl + die ersten 10 ( nach Name sortiert )

Jeder Eintrag traegt id, name, Brotkrümelpfad und Thumbnail-URL (falls das
Item ein Foto hat) — die Karte verlinkt direkt auf die Item-Seite.
"""
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..path_utils import item_path_str

router = APIRouter()

RECENT_DAYS = 14
SOON_DAYS = 60
NO_PHOTO_LIMIT = 10


def _aware(dt: datetime) -> datetime:
    """SQLite liefert naive Datetimes zurueck — als UTC behandeln."""
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _entry(db: Session, item: models.Item) -> dict:
    img = item.images[0] if item.images else None
    return {
        "id": item.id,
        "name": item.name,
        "path": item_path_str(db, item),
        "thumb_url": f"/api/v1/images/{img.id}/thumb" if img else None,
    }


@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db)) -> dict:
    today = date.today()
    now = datetime.now(timezone.utc)

    warranty_expired: list[tuple[date, dict]] = []
    warranty_soon: list[tuple[date, dict]] = []
    lent: list[dict] = []
    recent: list[tuple[datetime, dict]] = []
    no_photo: list[models.Item] = []

    for item in db.query(models.Item).order_by(models.Item.name).all():
        expires = item.warranty_expires
        if expires:
            if expires < today:
                entry = _entry(db, item)
                entry["expires"] = expires.isoformat()
                warranty_expired.append((expires, entry))
            elif (expires - today).days <= SOON_DAYS:
                entry = _entry(db, item)
                entry["expires"] = expires.isoformat()
                warranty_soon.append((expires, entry))
        if item.lent_to:
            entry = _entry(db, item)
            entry["lent_to"] = item.lent_to
            entry["lent_where"] = item.lent_where
            lent.append(entry)
        created = _aware(item.created_at)
        if now - created <= timedelta(days=RECENT_DAYS):
            entry = _entry(db, item)
            entry["created_at"] = item.created_at.isoformat()
            recent.append((created, entry))
        if not item.images:
            no_photo.append(item)

    # Ablaufnaechste zuerst; Verliehen neuste Verleih-Daten zuerst
    warranty_expired.sort(key=lambda p: p[0])
    warranty_soon.sort(key=lambda p: p[0])
    recent.sort(key=lambda p: p[0], reverse=True)
    lent.sort(key=lambda e: (e.get("lent_to") or "").lower())

    return {
        "warranty_expired": [e for _, e in warranty_expired],
        "warranty_soon": [e for _, e in warranty_soon],
        "lent": lent,
        "recent": [e for _, e in recent][:20],
        "no_photo_count": len(no_photo),
        "no_photo_items": [_entry(db, i) for i in no_photo[:NO_PHOTO_LIMIT]],
    }