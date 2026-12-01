"""run usage limit (usage_limit_pct)

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-01

Optional: stop a run when it has used this share (percent) of the 5-hour Claude plan limit. A plain
ADD COLUMN, without a table rebuild.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("runs", sa.Column("usage_limit_pct", sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("runs", schema=None) as batch_op:
        batch_op.drop_column("usage_limit_pct")
