"""accounts, chats, schedules, workspace settings; account and routing of a run

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-31

New tables, and plain ADD COLUMN for runs (no table rebuild, so no cascade risk).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import agent_fleet.database.types

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UTC = agent_fleet.database.types.UTCDateTime


def upgrade() -> None:
    op.add_column("runs", sa.Column("account_id", sa.String(length=36), nullable=True))
    op.add_column("runs", sa.Column("routing_json", sa.JSON(), nullable=True))
    op.add_column("agents", sa.Column("account_label", sa.String(length=80), nullable=True))
    op.create_table(
        "accounts",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("engine", sa.String(length=32), nullable=False),
        sa.Column("label", sa.String(length=80), nullable=False),
        sa.Column("home", sa.Text(), nullable=True),
        sa.Column("options_json", sa.JSON(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("removed_at", UTC(timezone=True), nullable=True),
        sa.Column("state_json", sa.JSON(), nullable=True),
        sa.Column("state_at", UTC(timezone=True), nullable=True),
        sa.Column("limits_json", sa.JSON(), nullable=True),
        sa.Column("limits_at", UTC(timezone=True), nullable=True),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_accounts_workspace_id", "accounts", ["workspace_id"], unique=False)
    op.create_table(
        "chats",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("folder", sa.Text(), nullable=True),
        sa.Column("account_id", sa.String(length=36), nullable=True),
        sa.Column("model", sa.String(length=120), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("sessions_json", sa.JSON(), nullable=False),
        sa.Column("allow_json", sa.JSON(), nullable=False),
        sa.Column("seen_at", UTC(timezone=True), nullable=True),
        sa.Column("archived_at", UTC(timezone=True), nullable=True),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
        sa.Column("updated_at", UTC(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_chats_workspace_updated", "chats", ["workspace_id", "updated_at"], unique=False)
    op.create_table(
        "chat_turns",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("chat_id", sa.String(length=36), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("account_id", sa.String(length=36), nullable=True),
        sa.Column("account_label", sa.String(length=80), nullable=False),
        sa.Column("engine", sa.String(length=32), nullable=False),
        sa.Column("model", sa.String(length=120), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("handed_over", sa.Boolean(), nullable=False),
        sa.Column("items_json", sa.JSON(), nullable=False),
        sa.Column("denied_json", sa.JSON(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("input_tokens", sa.Integer(), nullable=False),
        sa.Column("output_tokens", sa.Integer(), nullable=False),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
        sa.Column("started_at", UTC(timezone=True), nullable=True),
        sa.Column("completed_at", UTC(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["chat_id"], ["chats.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_chat_turns_chat_position", "chat_turns", ["chat_id", "position"], unique=True)
    op.create_index("ix_chat_turns_status", "chat_turns", ["status"], unique=False)
    op.create_index("ix_chat_turns_account_id", "chat_turns", ["account_id"], unique=False)
    op.create_table(
        "schedules",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("folder", sa.Text(), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("account_id", sa.String(length=36), nullable=False),
        sa.Column("model", sa.String(length=120), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("every_minutes", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("next_at", UTC(timezone=True), nullable=False),
        sa.Column("last_at", UTC(timezone=True), nullable=True),
        sa.Column("last_chat_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", UTC(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_schedules_workspace_id", "schedules", ["workspace_id"], unique=False)
    op.create_table(
        "workspace_settings",
        sa.Column("workspace_id", sa.String(length=36), nullable=False),
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("value_json", sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("workspace_id", "key"),
    )


def downgrade() -> None:
    op.drop_table("workspace_settings")
    op.drop_table("schedules")
    op.drop_table("chat_turns")
    op.drop_table("chats")
    op.drop_table("accounts")
    with op.batch_alter_table("agents", schema=None) as batch_op:
        batch_op.drop_column("account_label")
    with op.batch_alter_table("runs", schema=None) as batch_op:
        batch_op.drop_column("routing_json")
        batch_op.drop_column("account_id")
