"""Accounts, chats, schedules and settings of a workspace (migration 0007)."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..core.time import utcnow
from ..database.base import Base
from ..database.types import UTCDateTime
from ._columns import created_at_column, id_column


class Account(Base):
    """One sign-in of one tool. Holds no key and no password: only the folder where the tool keeps its sign-in."""

    __tablename__ = "accounts"

    id: Mapped[str] = id_column()
    workspace_id: Mapped[str] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    engine: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(80), nullable=False)
    home: Mapped[str | None] = mapped_column(Text)  # NULL: the usual folder of the tool
    options_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # A removed account stays as a mark, so the usual sign-in does not come back by itself.
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    # What the tool said the last time.
    state_json: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    state_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    limits_json: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    limits_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    created_at: Mapped[datetime] = created_at_column()


class Chat(Base):
    __tablename__ = "chats"
    __table_args__ = (Index("ix_chats_workspace_updated", "workspace_id", "updated_at"),)

    id: Mapped[str] = id_column()
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    folder: Mapped[str | None] = mapped_column(Text)  # NULL: the chat's own folder in data/workspaces
    # The choice for the next message.
    account_id: Mapped[str | None] = mapped_column(String(36))
    model: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    mode: Mapped[str] = mapped_column(String(16), nullable=False, default="edit")
    # {account id: {"session": id of the tool's own session, "turn": last turn it knows}}
    sessions_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    allow_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    seen_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    archived_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)


class ChatTurn(Base):
    """One message and its answer. status: queued, running, done, failed, stopped, limit."""

    __tablename__ = "chat_turns"
    __table_args__ = (
        Index("ix_chat_turns_chat_position", "chat_id", "position", unique=True),
        Index("ix_chat_turns_status", "status"),
    )

    id: Mapped[str] = id_column()
    chat_id: Mapped[str] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="queued")
    message: Mapped[str] = mapped_column(Text, nullable=False)
    account_id: Mapped[str | None] = mapped_column(String(36), index=True)
    account_label: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    engine: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    model: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    mode: Mapped[str] = mapped_column(String(16), nullable=False, default="edit")
    handed_over: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    items_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    denied_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    answer: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = created_at_column()
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())


class Schedule(Base):
    """A message that starts by itself. It runs only while Agent Fleet is open."""

    __tablename__ = "schedules"

    id: Mapped[str] = id_column()
    workspace_id: Mapped[str] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    folder: Mapped[str | None] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    account_id: Mapped[str] = mapped_column(String(36), nullable=False)
    model: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    mode: Mapped[str] = mapped_column(String(16), nullable=False, default="read")
    every_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    next_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False)
    last_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    last_chat_id: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = created_at_column()


class WorkspaceSetting(Base):
    """Small settings by name, for example the default account and model of each role."""

    __tablename__ = "workspace_settings"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value_json: Mapped[Any | None] = mapped_column(JSON, nullable=True)
