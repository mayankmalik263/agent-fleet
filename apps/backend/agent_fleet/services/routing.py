"""Which account does which job of a team run.

A route is an account and a model. The user picks an account for each role (AccountService.roles) and can change
it for each agent in the plan. Without accounts (a new installation, or a run made before accounts existed) a job
has no route: it uses the usual Claude Code sign-in, as before.
"""

import re
from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session

from ..core.errors import ValidationFailedError
from ..engines import AccountRef, Engine, get_engine
from .accounts import AccountService, to_ref

# The roles of planned agents -> the roles on the Accounts page. Every other role builds.
ROLE_OF = {
    "researcher": "researcher",
    "analyst": "helper",
    "tester": "tester",
    "reviewer": "reviewer",
    "code-reviewer": "reviewer",
}
REVIEWER = "code-reviewer"
# Agents never run on Opus: it plans, and its tokens cost the most of the plan's limit.
CLAUDE_AGENT_MODELS = ("sonnet", "haiku")
ENGINE_PROVIDER = "engine_"  # Agent.provider of an agent that runs on another tool, for example engine_codex


def role_key(base_role: str) -> str:
    return ROLE_OF.get(base_role, "builder")


def model_alias(model: str) -> str:
    """A model name in the form that the agent list accepts."""
    return re.sub(r"[^a-z0-9.\-]+", "-", model.lower()).strip("-.")[:64] or "default"


@dataclass(frozen=True)
class Route:
    ref: AccountRef
    model: str = ""  # empty: the plan's model for Claude, the tool's own default for the others

    @property
    def engine(self) -> Engine:
        return get_engine(self.ref.engine)

    @property
    def claude(self) -> bool:
        return self.ref.engine == "claude"

    @property
    def usual_claude(self) -> bool:
        return self.claude and self.ref.home is None

    @property
    def name(self) -> str:
        return f"{self.engine.brand} ({self.ref.label})" if self.ref.label != self.engine.brand else self.ref.label

    @property
    def provider(self) -> str:
        return "claude_code_local" if self.claude else ENGINE_PROVIDER + self.ref.engine


def load_route(session: Session, workspace_id: str, pick: dict[str, Any] | None) -> Route | None:
    """The route that was stored with the run. Raises when the account is gone: the work never moves to another
    account without the user."""
    if not pick or not pick.get("account_id"):
        return None
    account = AccountService(session, workspace_id).usable(str(pick["account_id"]))
    return Route(to_ref(account), str(pick.get("model") or ""))


def default_pick(session: Session, workspace_id: str, role: str) -> dict[str, Any] | None:
    pick = AccountService(session, workspace_id).roles().get(role) or {}
    return {"account_id": pick["account_id"], "model": pick.get("model") or ""} if pick.get("account_id") else None


def clean_model(engine_id: str, model: str) -> str:
    model = model.strip()[:120]
    if engine_id == "claude" and model and model not in CLAUDE_AGENT_MODELS:
        return ""  # the plan's own choice (Sonnet or Haiku)
    return model


def plan_picks(
    session: Session, workspace_id: str, roles: dict[str, str], chosen: dict[str, dict[str, Any]] | None = None
) -> dict[str, dict[str, Any]]:
    """{agent name: {"account_id", "model"}} for a plan. roles: {agent name: its base role}."""
    chosen = chosen or {}
    unknown = sorted(set(chosen) - set(roles))
    if unknown:
        raise ValidationFailedError(f"The plan has no agent named {unknown[0][:60]}.", details={"field": "routing"})
    service = AccountService(session, workspace_id)
    out: dict[str, dict[str, Any]] = {}
    defaults = service.roles()
    for name, base_role in roles.items():
        pick = chosen.get(name) or defaults.get(role_key(base_role)) or {}
        if not pick.get("account_id"):
            continue
        account = service.usable(str(pick["account_id"]))
        out[name] = {
            "account_id": account.id,
            "model": clean_model(account.engine, str(pick.get("model") or "")),
            "label": account.label,
            "engine": account.engine,
        }
    return out
