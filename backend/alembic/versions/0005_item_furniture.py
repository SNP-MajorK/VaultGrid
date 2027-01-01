"""Item.furniture_id: Items direkt am Moebel platzierbar (z. B. Karton auf dem Schrank)

Ohne Fach: Ein Item kann kuenftig entweder in einem Fach (slot_id), direkt an
einem Moebel (furniture_id) oder direkt an einem Ort (location_id) liegen.
Bestandsdaten bleiben unveraendert (furniture_id bleibt NULL).

Batch-Mode, damit die Migration auch auf SQLite (Tests) laeuft — dort sind
ALTERs mit Constraints nur ueber die Copy-and-Move-Strategie moeglich.

Revision ID: 0005_item_furniture
Revises: 0004_item_attributes
Create Date: 2027-01-01

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_item_furniture"
down_revision: Union[str, None] = "0004_item_attributes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.add_column(sa.Column("furniture_id", sa.Integer(), nullable=True))
        batch_op.create_index("ix_items_furniture_id", ["furniture_id"])
        batch_op.create_foreign_key(
            "fk_items_furniture_id",
            "furniture",
            ["furniture_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.drop_constraint("fk_items_furniture_id", type_="foreignkey")
        batch_op.drop_index("ix_items_furniture_id")
        batch_op.drop_column("furniture_id")