"""Agents that the orchestrator of a coding run plans in the planning phase (define_agent).

Each spec becomes one Claude Code subagent definition in the build phase. Its brief (a Markdown file in
data/runs/<run id>/briefs) becomes the agent's instructions.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base
from ._columns import created_at_column, id_column


class RunAgentSpec(Base):
    __tablename__ = "run_agent_specs"
    __table_args__ = (UniqueConstraint("run_id", "name", name="uq_run_agent_specs_run_name"),)

    id: Mapped[str] = id_column()
    run_id: Mapped[str] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    base_role: Mapped[str] = mapped_column(String(40), nullable=False)
    model: Mapped[str] = mapped_column(String(16), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    tools: Mapped[list[str] | None] = mapped_column(JSON)
    skills: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    owned_files: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    brief_path: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_column()
    extra_json: Mapped[dict[str, Any] | None] = mapped_column(JSON)
