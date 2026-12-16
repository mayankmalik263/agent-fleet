"""local coding mode: run phase, plan, branch, paused time; command approvals; planned agents

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-16

Plain ADD COLUMN for existing tables (no table rebuild, so no cascade risk) and one new table.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import agent_fleet.database.types

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UTC = agent_fleet.database.types.UTCDateTime

RUN_COLUMNS = ("coding_mode", "phase", "plan_json", "git_branch", "paused_seconds", "waiting_since")
APPROVAL_COLUMNS = (
    "tool_name",
    "tool_input_json",
    "tool_use_id",
    "agent_name",
    "reason",
    "expires_at",
    "decision_note",
)


def upgrade() -> None:
    op.add_column("runs", sa.Column("coding_mode", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("runs", sa.Column("phase", sa.String(length=16), nullable=True))
    op.add_column("runs", sa.Column("plan_json", sa.JSON(), nullable=True))
    op.add_column("runs", sa.Column("git_branch", sa.String(length=200), nullable=True))
    op.add_column("runs", sa.Column("paused_seconds", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("runs", sa.Column("waiting_since", UTC(timezone=True), nullable=True))

    op.add_column("approval_requests", sa.Column("tool_name", sa.String(length=64), nullable=True))
    op.add_column("approval_requests", sa.Column("tool_input_json", sa.JSON(), nullable=True))
    op.add_column("approval_requests", sa.Column("tool_use_id", sa.String(length=64), nullable=True))
    op.add_column("approval_requests", sa.Column("agent_name", sa.String(length=200), nullable=True))
    op.add_column("approval_requests", sa.Column("reason", sa.Text(), nullable=True))
    op.add_column("approval_requests", sa.Column("expires_at", UTC(timezone=True), nullable=True))
    op.add_column("approval_requests", sa.Column("decision_note", sa.Text(), nullable=True))

    op.create_table(
        "run_agent_specs",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("run_id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("base_role", sa.String(length=40), nullable=False),
        sa.Column("model", sa.String(length=16), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("tools", sa.JSON(), nullable=True),
        sa.Column("skills", sa.JSON(), nullable=False),
        sa.Column("owned_files", sa.JSON(), nullable=False),
        sa.Column("brief_path", sa.Text(), nullable=False),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
        sa.Column("extra_json", sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(["run_id"], ["runs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("run_id", "name", name="uq_run_agent_specs_run_name"),
    )
    op.create_index("ix_run_agent_specs_run_id", "run_agent_specs", ["run_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_run_agent_specs_run_id", table_name="run_agent_specs")
    op.drop_table("run_agent_specs")
    with op.batch_alter_table("approval_requests", schema=None) as batch_op:
        for name in APPROVAL_COLUMNS:
            batch_op.drop_column(name)
    with op.batch_alter_table("runs", schema=None) as batch_op:
        for name in RUN_COLUMNS:
            batch_op.drop_column(name)
