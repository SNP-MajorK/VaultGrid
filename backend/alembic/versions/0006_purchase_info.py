"""Item: Kauf-/Garantie-Infos (purchase_date, order_number, purchase_location, warranty_months)

Erlaubt die Einschätzung, wann die Garantie abläuft. Alle Spalten nullable —
Bestandsdaten bleiben unveraendert (NULL = nicht angegeben).

Batch-Mode, damit die Migration auch auf SQLite (Tests) laeuft.

Revision ID: 0006_purchase_info
Revises: 0005_item_furniture
Create Date: 2027-01-01

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0006_purchase_info"
down_revision: Union[str, None] = "0005_item_furniture"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.add_column(sa.Column("purchase_date", sa.Date(), nullable=True))
        batch_op.add_column(sa.Column("order_number", sa.String(length=200), nullable=True))
        batch_op.add_column(sa.Column("purchase_location", sa.String(length=300), nullable=True))
        batch_op.add_column(sa.Column("warranty_months", sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.drop_column("warranty_months")
        batch_op.drop_column("purchase_location")
        batch_op.drop_column("order_number")
        batch_op.drop_column("purchase_date")