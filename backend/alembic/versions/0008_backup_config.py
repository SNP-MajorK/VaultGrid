"""NAS-Auto-Backup: neue Tabelle backup_config (Singleton-Konfiguration).

Das Backup laeuft ohne Benutzer/Passwort: Der NAS-Share wird auf dem Host
per NFS eingehaengt (Pfad frei waehlbar, .env: NAS_BACKUP_DIR) und per
Bind-Mount als fixer Container-Pfad /backup-target eingebunden. Die App
schreibt das Sicherungs-Set einfach in dieses Verzeichnis.

Revision ID: 0008_backup_config
Revises: 0007_item_events
Create Date: 2027-01-01

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0008_backup_config"
down_revision: Union[str, None] = "0007_item_events"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "backup_config",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("interval_hours", sa.Integer(), nullable=False, server_default=sa.text("24")),
        sa.Column("keep", sa.Integer(), nullable=False, server_default=sa.text("10")),
        sa.Column("subfolder", sa.String(length=200), nullable=False, server_default=sa.text("''")),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_status", sa.String(length=20), nullable=False, server_default=sa.text("'none'")),
        sa.Column("last_error", sa.String(length=500), nullable=True),
    )
    # Singleton-Datensatz: Konfiguration ist damit sofort bedienbar.
    # Wichtig: "false" statt 0 - PostgreSQL lehnt Integer 0 fuer eine
    # Boolean-Spalte ab (SQLite liess das durch, deshalb fiel der Fehler
    # im lokalen Test nicht auf).
    op.execute(
        "INSERT INTO backup_config (id, enabled, interval_hours, keep, subfolder, last_status) "
        "VALUES (1, false, 24, 10, '', 'none')"
    )


def downgrade() -> None:
    op.drop_table("backup_config")