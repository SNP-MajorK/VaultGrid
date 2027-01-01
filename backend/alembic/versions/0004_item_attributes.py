"""Item-Attribute: flexible Schluessel-Wert-Paare (z. B. Spannung / Staerke bei Netzteilen)

Revision ID: 0004_item_attributes
Revises: 0003_backfill_loc
Create Date: 2027-01-01

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_item_attributes"
down_revision: Union[str, None] = "0003_backfill_loc"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "item_attributes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "item_id",
            sa.Integer(),
            sa.ForeignKey("items.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("key", sa.String(length=100), nullable=False, index=True),
        sa.Column("value", sa.String(length=300), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_table("item_attributes")