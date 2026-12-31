"""Backfill: Items in einem Fach bekommen ihren Ort synchron gesetzt

Frueher hat nur das Update (Umlagern) location_id zum Fach synchron
gesetzt, beim Anlegen nicht — Items, die direkt in ein Fach erfasst
wurden, hatten location_id = NULL. Das hat Ansichten und den
Loeschschutz verwirrt. Diese Migration ergaenzt fehlende Werte.

Revision ID: 0003_backfill_loc
Revises: 0002_lent
Create Date: 2026-12-31

"""
from typing import Sequence, Union

from alembic import op

revision: str = "0003_backfill_loc"
down_revision: Union[str, None] = "0002_lent"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Korreliert über slots -> furniture; funktioniert in SQLite und Postgres.
    op.execute(
        """
        UPDATE items
           SET location_id = (
                 SELECT f.location_id
                   FROM slots s
                   JOIN furniture f ON f.id = s.furniture_id
                  WHERE s.id = items.slot_id
               )
         WHERE items.slot_id IS NOT NULL
           AND items.location_id IS NULL
        """
    )


def downgrade() -> None:
    # Nicht umkehrbar: nicht rekonstruierbar, welche Werte urspruenglich
    # NULL waren. Bewusst No-op.
    pass