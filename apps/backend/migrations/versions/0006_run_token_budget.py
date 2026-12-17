"""run token budget and live token total (token_budget, tokens_used)

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-17

The user sets a token budget for each run; the runner stops the run when its agents reach it. A plain
ADD COLUMN, without a table rebuild.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


BACKFILL = (
    "UPDATE runs SET tokens_used = (SELECT COALESCE(SUM(COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0)), 0) "
    "FROM agents WHERE agents.run_id = runs.id)"
)


def upgrade() -> None:
    op.add_column("runs", sa.Column("token_budget", sa.Integer(), nullable=True))
    op.add_column("runs", sa.Column("tokens_used", sa.Integer(), nullable=False, server_default="0"))
    op.execute(BACKFILL)  # earlier runs: their agents' totals


def downgrade() -> None:
    with op.batch_alter_table("runs", schema=None) as batch_op:
        batch_op.drop_column("tokens_used")
        batch_op.drop_column("token_budget")
