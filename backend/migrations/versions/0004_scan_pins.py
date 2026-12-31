"""notes on a kept scan's pins

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-30
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Nullable, and null for every existing row: no pin has a note yet.
    op.add_column("saved_scans", sa.Column("pins", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("saved_scans", "pins")
