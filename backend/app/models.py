import calendar
from datetime import date, datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Table,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


item_tags = Table(
    "item_tags",
    Base.metadata,
    Column("item_id", ForeignKey("items.id", ondelete="CASCADE"), primary_key=True),
    Column("tag_id", ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True),
)


class Location(Base):
    __tablename__ = "locations"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("locations.id", ondelete="CASCADE"), nullable=True, index=True
    )

    children: Mapped[list["Location"]] = relationship(
        back_populates="parent", cascade="all, delete-orphan"
    )
    parent: Mapped["Location | None"] = relationship(
        back_populates="children", remote_side="Location.id"
    )
    furniture: Mapped[list["Furniture"]] = relationship(
        back_populates="location", cascade="all, delete-orphan"
    )
    items: Mapped[list["Item"]] = relationship(back_populates="location")

    __table_args__ = (UniqueConstraint("name", "parent_id", name="uq_location_name_parent"),)


class Furniture(Base):
    __tablename__ = "furniture"

    id: Mapped[int] = mapped_column(primary_key=True)
    location_id: Mapped[int] = mapped_column(
        ForeignKey("locations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    grid_rows: Mapped[int | None] = mapped_column(Integer, nullable=True)
    grid_cols: Mapped[int | None] = mapped_column(Integer, nullable=True)
    notes: Mapped[str | None] = mapped_column(String(1000), nullable=True)

    location: Mapped[Location] = relationship(back_populates="furniture")
    slots: Mapped[list["Slot"]] = relationship(
        back_populates="furniture",
        cascade="all, delete-orphan",
        foreign_keys="Slot.furniture_id",
    )


class Slot(Base):
    __tablename__ = "slots"

    id: Mapped[int] = mapped_column(primary_key=True)
    furniture_id: Mapped[int] = mapped_column(
        ForeignKey("furniture.id", ondelete="CASCADE"), nullable=False, index=True
    )
    parent_slot_id: Mapped[int | None] = mapped_column(
        ForeignKey("slots.id", ondelete="CASCADE"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slot_type: Mapped[str] = mapped_column(String(20), nullable=False, default="compartment")
    code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    row_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    col_index: Mapped[int | None] = mapped_column(Integer, nullable=True)

    furniture: Mapped[Furniture] = relationship(back_populates="slots")
    parent_slot: Mapped["Slot | None"] = relationship(
        back_populates="child_slots", remote_side="Slot.id"
    )
    child_slots: Mapped[list["Slot"]] = relationship(
        back_populates="parent_slot", cascade="all, delete-orphan"
    )
    items: Mapped[list["Item"]] = relationship(back_populates="slot")


class Tag(Base):
    __tablename__ = "tags"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)

    items: Mapped[list["Item"]] = relationship(secondary=item_tags, back_populates="tags")


class Item(Base):
    __tablename__ = "items"

    id: Mapped[int] = mapped_column(primary_key=True)
    location_id: Mapped[int | None] = mapped_column(
        ForeignKey("locations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # Direkte Platzierung am Moebel (z. B. Karton auf dem Schrank) — ohne Fach.
    # Ausschliesslichkeit: slot_id ODER furniture_id (nie beide gleichzeitig).
    furniture_id: Mapped[int | None] = mapped_column(
        ForeignKey("furniture.id", ondelete="SET NULL"), nullable=True, index=True
    )
    slot_id: Mapped[int | None] = mapped_column(
        ForeignKey("slots.id", ondelete="SET NULL"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(300), nullable=False, index=True)
    code: Mapped[str | None] = mapped_column(String(100), nullable=True, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    notes: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    lent_to: Mapped[str | None] = mapped_column(String(200), nullable=True)
    lent_where: Mapped[str | None] = mapped_column(String(300), nullable=True)
    lent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Kauf-/Garantie-Infos (optional — fuellt der Nutzer nach der Erfassung)
    purchase_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    order_number: Mapped[str | None] = mapped_column(String(200), nullable=True)
    purchase_location: Mapped[str | None] = mapped_column(String(300), nullable=True)
    warranty_months: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    location: Mapped[Location | None] = relationship(back_populates="items")
    slot: Mapped[Slot | None] = relationship(back_populates="items")
    tags: Mapped[list[Tag]] = relationship(secondary=item_tags, back_populates="items")
    images: Mapped[list["ItemImage"]] = relationship(
        back_populates="item", cascade="all, delete-orphan", order_by="ItemImage.sort_order"
    )
    attributes: Mapped[list["ItemAttribute"]] = relationship(
        back_populates="item", cascade="all, delete-orphan", order_by="ItemAttribute.sort_order"
    )
    events: Mapped[list["ItemEvent"]] = relationship(
        back_populates="item", cascade="all, delete-orphan"
    )

    @property
    def warranty_expires(self) -> date | None:
        """Ablaufdatum der Garantie: Kaufdatum + Garantiezeit in Monaten.

        Manuelle Monatsrechnung (kein dateutil im Stack); der Tag wird ans
        Monatsende geklemmt — 31.01. + 1 Monat ist der 28./29.02.
        Nur mit Kaufdatum UND Garantiezeit aussagekraeftig, sonst None.
        """
        if not self.purchase_date or not self.warranty_months:
            return None
        total = (self.purchase_date.month - 1) + self.warranty_months
        year = self.purchase_date.year + total // 12
        month = total % 12 + 1
        day = min(self.purchase_date.day, calendar.monthrange(year, month)[1])
        return date(year, month, day)


class ItemImage(Base):
    __tablename__ = "item_images"

    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    file_path: Mapped[str] = mapped_column(String(500), nullable=False)
    thumb_path: Mapped[str] = mapped_column(String(500), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    item: Mapped["Item"] = relationship(back_populates="images")


class ItemAttribute(Base):
    """Flexibles Schluessel-Wert-Paar pro Item (z. B. Spannung / Staerke bei Netzteilen)."""

    __tablename__ = "item_attributes"

    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    key: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    value: Mapped[str] = mapped_column(String(300), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    item: Mapped["Item"] = relationship(back_populates="attributes")


class ItemEvent(Base):
    """Ein Ereignis im Leben eines Items (Audit-Log / Verlauf).

    Entsteht beim Anlegen, Bearbeiten, Umlagern, Verleihen/Zuruecknehmen
    und Duplizieren; die Timeline liefert GET /items/{id}/events.
    Bei Item-Löschung verschwinden die Einträge mit (FK CASCADE).
    """

    __tablename__ = "item_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event_type: Mapped[str] = mapped_column(String(30), nullable=False)
    # Freies Zusatz-JSON, z. B. {"from": "...", "to": "..."} bei einer Verschiebung
    payload: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    item: Mapped["Item"] = relationship(back_populates="events")


class BackupConfig(Base):
    """Konfiguration fürs automatische NAS-Backup (Singleton, immer id=1).

    Bewusst OHNE Benutzer/Passwort: Der NAS-Share wird auf dem Host per NFS
    eingehängt (Pfad frei wählbar, in .env als NAS_BACKUP_DIR gesetzt) und per
    Bind-Mount unter dem fixen Container-Pfad /backup-target eingebunden. Das
    Backup selbst ist damit ein simpler Datei-Schreibvorgang in dieses
    Verzeichnis — kein SMB-Protokoll, keine Zugangsdaten in der App.
    """

    __tablename__ = "backup_config"

    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Abstand zwischen zwei automatischen Sicherungen in Stunden (24 = täglich)
    interval_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=24)
    # So viele Sicherungs-Sets bleiben auf dem NAS erhalten; ältere werden gelöscht
    keep: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    # Optionaler Unterordner im Mount ("" = Mount-Wurzel)
    subfolder: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # "none" | "ok" | "error"
    last_status: Mapped[str] = mapped_column(String(20), nullable=False, default="none")
    last_error: Mapped[str | None] = mapped_column(String(500), nullable=True)
