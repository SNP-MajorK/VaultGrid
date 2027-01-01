"""Item-Verlauf (Audit-Log): neue Tabelle item_events + Backfill.

Jedes Item bekommt eine Timeline (angelegt, bearbeitet, umgezogen,
verliehen/zurueck, dupliziert). Bestandsitems erhalten einen
synthetischen 'created'-Eintrag aus items.created_at, damit die
Timeline nicht leer startet.

Revision ID: 0007_item_events
Revises: 0006_purchase_info
Create Date: 2027-01-01

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0007_item_events"
down_revision: Union[str, None] = "0006_purchase_info"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "item_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "item_id",
            sa.Integer(),
            sa.ForeignKey("items.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("event_type", sa.String(length=30), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_item_events_item_id", "item_events", ["item_id"])
    # Backfill: Jedes bestehende Item bekommt seinen Anlege-Eintrag.
    op.execute(
        "INSERT INTO item_events (item_id, event_type, payload, created_at) "
        "SELECT id, 'created', NULL, created_at FROM items"
    )


def downgrade() -> None:
    op.drop_index("ix_item_events_item_id", table_name="item_events")
    op.drop_table("item_events")