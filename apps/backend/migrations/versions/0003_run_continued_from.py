"""run follow-up link (continued_from_run_id)

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-01

A plain ADD COLUMN, without a table rebuild: SQLite adds a nullable column in place, so no rows of
other tables can be touched. The link is not a foreign key for the same reason; the service checks it.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("runs", sa.Column("continued_from_run_id", sa.String(length=36), nullable=True))
    op.create_index("ix_runs_continued_from_run_id", "runs", ["continued_from_run_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_runs_continued_from_run_id", table_name="runs")
    with op.batch_alter_table("runs", schema=None) as batch_op:
        batch_op.drop_column("continued_from_run_id")
