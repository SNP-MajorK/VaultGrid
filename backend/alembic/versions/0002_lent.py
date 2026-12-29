"""Verleih-Felder für Items: lent_to, lent_where, lent_at

Revision ID: 0002_lent
Revises: 0001_initial
Create Date: 2026-12-29

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_lent"
down_revision: Union[str, None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("items", sa.Column("lent_to", sa.String(length=200), nullable=True))
    op.add_column("items", sa.Column("lent_where", sa.String(length=300), nullable=True))
    op.add_column("items", sa.Column("lent_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("items", "lent_at")
    op.drop_column("items", "lent_where")
    op.drop_column("items", "lent_to")
