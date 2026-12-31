"""The common form of an engine: how to find it, check it, read its limits and run one session with it."""

import re
import subprocess
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from pathlib import Path
from typing import Any

from ..core.redaction import redact_text
from ..core.user_env import user_env

DETAIL_CHARS = 1_200
TEXT_CHARS = 60_000
FULL_PCT = 95.0  # from here on, an account counts as full
_NAME = re.compile(r"[^a-z0-9]+")


class Mode(StrEnum):
    """What an agent may do in the folder."""

    READ = "read"  # read files and the web, change nothing
    EDIT = "edit"  # change files in the folder; other commands need a yes
    AUTO = "auto"  # the tool's own automatic mode decides


@dataclass(frozen=True)
class AccountRef:
    """One sign-in. home is None for the tool's usual folder."""

    id: str
    engine: str
    label: str
    home: str | None = None
    options: dict[str, Any] = field(default_factory=dict)


@dataclass
class EngineCheck:
    installed: bool
    signed_in: bool = False
    version: str | None = None
    plan: str | None = None
    email: str | None = None
    models: list[dict[str, str]] = field(default_factory=list)  # {"id", "label"}
    problem: str | None = None
    executable: str | None = None

    @property
    def ready(self) -> bool:
        return self.installed and self.signed_in and not self.problem


@dataclass
class LimitWindow:
    key: str  # five_hour, seven_day, or another name of the tool
    label: str
    used_pct: float
    minutes: int | None = None
    resets_at: str | None = None  # ISO, UTC
    main: bool = True  # False: a limit of one model only


@dataclass
class Limits:
    reported: bool = True  # False: the tool has no command that says its limits
    windows: list[LimitWindow] = field(default_factory=list)
    plan: str | None = None
    email: str | None = None
    problem: str | None = None


@dataclass
class SessionRequest:
    prompt: str
    cwd: Path
    mode: Mode = Mode.EDIT
    model: str = ""
    session_id: str | None = None  # continue this session
    effort: str = ""
    allow: list[str] = field(default_factory=list)  # tool rules the user said yes to (Claude Code only)
    web: bool = True
    timeout_seconds: int = 10_800


@dataclass
class Launch:
    args: list[str]
    stdin: str
    env: dict[str, str]


@dataclass
class SessionEvent:
    """kind: session, delta, text, tool, usage, limit, denied, final, error."""

    kind: str
    text: str = ""
    tool: str = ""
    detail: str = ""
    call_id: str = ""
    status: str = ""  # running, done, failed
    path: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    data: dict[str, Any] = field(default_factory=dict)


class EventReader:
    """Turns the JSON messages of one session into SessionEvents."""

    def feed(self, message: dict[str, Any]) -> list[SessionEvent]:
        raise NotImplementedError


class Engine:
    id = ""
    name = ""  # the product, for example "Claude Code"
    brand = ""  # the short name on cards, for example "Claude"
    home_env: str | None = None  # the variable that names the sign-in folder
    usual_home: str | None = None  # the usual sign-in folder below the user's home folder
    marker: str | None = None  # a file that shows that a folder holds a sign-in (only its name is used)
    many_accounts = False
    can_allow = False  # the user can allow one refused command
    runs_commands = True  # in the mode "edit" it can run commands, for example the tests
    can_plan = False  # it can plan a team run (needs Agent Fleet's MCP tools)
    reports_limits = False
    strip_env: tuple[str, ...] = ()
    install_hint = ""
    sign_in_hint = ""
    note = ""

    # ---------- where it is ----------
    def find(self) -> str | None:
        raise NotImplementedError

    def usual(self) -> Path | None:
        return Path.home() / self.usual_home if self.usual_home else None

    def home_of(self, account: AccountRef) -> Path | None:
        return Path(account.home) if account.home else self.usual()

    def env(self, account: AccountRef) -> dict[str, str]:
        env = user_env()
        for name in self.strip_env:
            env.pop(name, None)
        if self.home_env:
            # The usual folder is not named: a tool can keep more files beside it only when the name is not set.
            if account.home:
                env[self.home_env] = account.home
            else:
                env.pop(self.home_env, None)
        return env

    # ---------- what it says ----------
    def check(self, account: AccountRef) -> EngineCheck:
        raise NotImplementedError

    def limits(self, account: AccountRef) -> Limits:
        return Limits(reported=False)

    def sign_in_args(self) -> list[str] | None:
        """The official sign-in command. The user signs in; Agent Fleet does not see the password."""
        return None

    # ---------- one session ----------
    def launch(self, account: AccountRef, request: SessionRequest) -> Launch:
        raise NotImplementedError

    def reader(self) -> EventReader:
        raise NotImplementedError


def run_tool(args: list[str], *, env: dict[str, str], timeout: float, cwd: str | None = None, stdin: str | None = None):
    """Run one short command of a tool. Argument array only, no shell, no window."""
    return subprocess.run(  # noqa: S603
        args,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        env=env,
        cwd=cwd,
        input=stdin if stdin is not None else "",
        check=False,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )


def short(value: Any, limit: int = DETAIL_CHARS) -> str:
    return redact_text(value if isinstance(value, str) else str(value), limit).strip()


def slug(text: str) -> str:
    return _NAME.sub("-", text.lower()).strip("-")[:40]


def iso(epoch: Any) -> str | None:
    if isinstance(epoch, bool) or not isinstance(epoch, int | float) or epoch <= 0:
        return None
    return datetime.fromtimestamp(epoch, UTC).isoformat()


def number(value: Any) -> int:
    return int(value) if isinstance(value, int | float) and not isinstance(value, bool) and value > 0 else 0


def looks_like_limit(text: str) -> bool:
    low = text.lower()
    return any(
        part in low
        for part in (
            "usage limit",
            "hit your limit",
            "rate limit",
            "rate_limit",
            "limit reached",
            "quota",
            "resource_exhausted",
            "too many requests",
            "insufficient credits",
        )
    )
