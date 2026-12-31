"""The user's accounts: which sign-ins exist, what each has left, and how to add one more.

Agent Fleet never opens the sign-in files. It asks each tool with the tool's own commands.
"""

import logging
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..core.errors import ConflictError, NotFoundError, ValidationFailedError
from ..core.time import utcnow
from ..database import session_scope
from ..engines import AccountRef, Engine, all_engines, get_engine
from ..engines.base import FULL_PCT, slug
from ..engines.deepseek import DeepSeekEngine
from ..models import Account, WorkspaceSetting

log = logging.getLogger(__name__)

STATE_SECONDS = 120
LIMIT_SECONDS = 300
# Who may do what when the user chose nothing. The first engine with a ready account is used.
ROLE_DEFAULTS: dict[str, tuple[str, ...]] = {
    "planner": ("claude",),
    "builder": ("claude",),
    "tester": ("claude",),
    "reviewer": ("codex", "claude"),
    "researcher": ("antigravity", "deepseek", "claude"),
    "helper": ("deepseek", "antigravity", "claude"),
}

_busy: set[str] = set()
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="accounts")


def to_ref(account: Account) -> AccountRef:
    return AccountRef(account.id, account.engine, account.label, account.home, dict(account.options_json or {}))


def _age(at: datetime | None) -> float:
    return (utcnow() - at).total_seconds() if at else float("inf")


def live_windows(account: Account, now: datetime | None = None) -> list[dict[str, Any]]:
    """The last known limits, with an estimate of when each one runs out at the present speed."""
    now = now or utcnow()
    windows = []
    for window in (account.limits_json or {}).get("windows") or []:
        window = dict(window)
        resets = datetime.fromisoformat(window["resets_at"]) if window.get("resets_at") else None
        window["runs_out_at"] = None
        if resets and resets <= now:
            window.update(used_pct=0.0, resets_at=None, stale=True)  # it started again after the last check
        elif resets and window.get("minutes") and window["used_pct"] > 0:
            left = (resets - now).total_seconds()
            gone = window["minutes"] * 60 - left
            # A forecast from the first few minutes of a window would be a guess.
            if gone > window["minutes"] * 60 * 0.05:
                seconds = (100 - window["used_pct"]) * gone / window["used_pct"]
                if seconds < left:
                    window["runs_out_at"] = datetime.fromtimestamp(now.timestamp() + seconds, UTC).isoformat()
        windows.append(window)
    return windows


def is_full(account: Account) -> bool:
    return any(w["used_pct"] >= FULL_PCT for w in live_windows(account) if w.get("main", True))


def as_dict(account: Account) -> dict[str, Any]:
    engine = get_engine(account.engine)
    state = account.state_json or {}
    limits = account.limits_json or {}
    signed_in = bool(state.get("signed_in"))
    problem = state.get("problem")
    if account.state_json is None:
        status = "checking"
    elif not state.get("installed"):
        status = "not_installed"
    elif problem:
        status = "problem"
    elif not signed_in:
        status = "signed_out"
    else:
        status = "full" if is_full(account) else "ready"
    return {
        "id": account.id,
        "engine": account.engine,
        "engine_name": engine.name,
        "brand": engine.brand,
        "label": account.label,
        "usual": account.home is None,
        "options": account.options_json or {},
        "enabled": account.enabled,
        "status": status,
        "problem": problem,
        "plan": limits.get("plan") or state.get("plan"),
        "email": state.get("email") or limits.get("email"),
        "version": state.get("version"),
        "models": state.get("models") or [],
        "note": engine.note,
        "can_allow": engine.can_allow,
        "runs_commands": engine.runs_commands,
        "can_plan": engine.can_plan,
        "limits_reported": engine.reports_limits,
        "limits_problem": limits.get("problem"),
        "windows": live_windows(account),
        "checked_at": account.state_at,
        "limits_at": account.limits_at,
        "sign_in_hint": engine.sign_in_hint,
        "checking": account.id in _busy,
    }


class AccountService:
    def __init__(self, session: Session, workspace_id: str):
        self.session = session
        self.workspace_id = workspace_id

    def _query(self, removed: bool = False) -> Any:
        query = select(Account).where(Account.workspace_id == self.workspace_id)
        return query if removed else query.where(Account.removed_at.is_(None))

    def all(self) -> list[Account]:
        return list(self.session.scalars(self._query().order_by(Account.position, Account.created_at)))

    def get(self, account_id: str) -> Account:
        account = self.session.get(Account, account_id)
        if account is None or account.workspace_id != self.workspace_id or account.removed_at is not None:
            raise NotFoundError("This account does not exist.", details={"account_id": account_id})
        return account

    def usable(self, account_id: str) -> Account:
        account = self.get(account_id)
        if not account.enabled:
            raise ConflictError(f"The account '{account.label}' is switched off.")
        return account

    # ---------- add and remove ----------
    def _missing_usual(self) -> list[tuple[Engine, dict[str, Any]]]:
        known = {a.engine for a in self.session.scalars(self._query(removed=True)) if a.home is None}
        found: list[tuple[Engine, dict[str, Any]]] = []
        for engine in all_engines():
            if engine.id in known or engine.find() is None:
                continue
            options: dict[str, Any] = {}
            if isinstance(engine, DeepSeekEngine):
                providers = engine.providers()
                if not providers:
                    continue
                options = {"provider": providers[0].id}
            found.append((engine, options))
        return found

    def needs_seed(self) -> bool:
        return bool(self._missing_usual())

    def seed(self) -> list[Account]:
        """Add the usual sign-in of each installed tool, one time only."""
        return [self._add(engine, engine.brand, None, options) for engine, options in self._missing_usual()]

    def _add(self, engine: Engine, label: str, home: str | None, options: dict[str, Any]) -> Account:
        last = self.session.scalar(select(func.max(Account.position)).where(Account.workspace_id == self.workspace_id))
        account = Account(
            workspace_id=self.workspace_id,
            engine=engine.id,
            label=self._label(label),
            home=home,
            options_json=options,
            position=(last if last is not None else -1) + 1,
        )
        self.session.add(account)
        self.session.flush()
        return account

    def _label(self, label: str, own: str | None = None) -> str:
        label = " ".join(label.split())[:80]
        if not label:
            raise ValidationFailedError("Give the account a name.", details={"field": "label"})
        if any(a.label.lower() == label.lower() for a in self.all() if a.id != own):
            raise ConflictError(f"You already have an account with the name '{label}'.")
        return label

    def add(self, engine_id: str, label: str, *, home: str | None = None, provider: str | None = None) -> Account:
        engine = get_engine(engine_id)
        if isinstance(engine, DeepSeekEngine):
            if provider not in {p.id for p in engine.providers()}:
                raise ValidationFailedError("DeepSeek Harness has no such provider.", details={"field": "provider"})
            return self._add(engine, label, None, {"provider": provider})
        usual = engine.usual()
        if not engine.many_accounts or usual is None:
            raise ValidationFailedError(f"{engine.name} keeps one sign-in only.")
        if home:
            # Only a folder that found() offers: this must not become a way to point a tool at any folder.
            folder = next((Path(f["home"]) for f in self.found() if f["home"] == home), None)
            if folder is None:
                raise ValidationFailedError("Agent Fleet did not find a sign-in in this folder.")
        else:
            name = slug(label)
            if not name:
                raise ValidationFailedError("Use letters or numbers in the name.", details={"field": "label"})
            folder = usual.with_name(f"{usual.name}-{name}")
            if any(a.home == str(folder) for a in self.all()):
                raise ConflictError("An account already uses this folder. Choose another name.")
        account = self._add(engine, label, str(folder), {})
        folder.mkdir(parents=True, exist_ok=True)
        return account

    def update(self, account_id: str, *, label: str | None = None, enabled: bool | None = None) -> Account:
        account = self.get(account_id)
        if label is not None:
            account.label = self._label(label, own=account.id)
        if enabled is not None:
            account.enabled = enabled
        return account

    def move(self, ids: list[str]) -> None:
        """Set the order. Accounts that are not in the list keep their place after the others."""
        accounts = self.all()
        order = {account_id: index for index, account_id in enumerate(ids)}
        for index, account in enumerate(sorted(accounts, key=lambda a: order.get(a.id, len(order) + a.position))):
            account.position = index

    def remove(self, account_id: str) -> None:
        """Take the account out of Agent Fleet. The sign-in and its folder stay on the computer."""
        self.get(account_id).removed_at = utcnow()

    def found(self) -> list[dict[str, Any]]:
        """Sign-ins that are on this computer but not in Agent Fleet. Only names of files are looked at."""
        accounts = self.all()
        homes = {(a.engine, a.home) for a in accounts}
        out: list[dict[str, Any]] = []
        for engine in all_engines():
            if engine.find() is None:
                continue
            if isinstance(engine, DeepSeekEngine):
                used = {(a.options_json or {}).get("provider") for a in accounts if a.engine == engine.id}
                out += [
                    {"engine": engine.id, "label": p.label, "home": None, "provider": p.id, "local": p.local}
                    for p in engine.providers()
                    if p.id not in used
                ]
                continue
            usual = engine.usual()
            if usual is None or engine.marker is None or not usual.parent.is_dir():
                continue
            for folder in sorted(usual.parent.glob(f"{usual.name}-*")):
                if (engine.id, str(folder)) not in homes and (folder / engine.marker).is_file():
                    name = folder.name[len(usual.name) + 1 :].replace("-", " ").capitalize()
                    out.append({"engine": engine.id, "label": name, "home": str(folder), "provider": None})
        return out

    # ---------- roles ----------
    def roles(self) -> dict[str, dict[str, Any]]:
        """{role: {"account_id", "model", "chosen"}}. A role without a ready account has account_id None."""
        row = self.session.get(WorkspaceSetting, (self.workspace_id, "roles"))
        chosen = row.value_json if row and isinstance(row.value_json, dict) else {}
        accounts = [a for a in self.all() if a.enabled]
        by_id = {a.id: a for a in accounts}
        out: dict[str, dict[str, Any]] = {}
        for role, engines in ROLE_DEFAULTS.items():
            pick = chosen.get(role) or {}
            if pick.get("account_id") in by_id:
                out[role] = {"account_id": pick["account_id"], "model": pick.get("model") or "", "chosen": True}
                continue
            ready = [a for e in engines for a in accounts if a.engine == e and (a.state_json or {}).get("signed_in")]
            out[role] = {"account_id": ready[0].id if ready else None, "model": "", "chosen": False}
        return out

    def set_roles(self, roles: dict[str, dict[str, Any] | None]) -> None:
        row = self.session.get(WorkspaceSetting, (self.workspace_id, "roles"))
        value = dict(row.value_json) if row and isinstance(row.value_json, dict) else {}
        for role, pick in roles.items():
            if role not in ROLE_DEFAULTS:
                raise ValidationFailedError(f"There is no role '{role[:40]}'.")
            if not pick or not pick.get("account_id"):
                value.pop(role, None)
                continue
            account = self.usable(str(pick["account_id"]))
            if role == "planner" and not get_engine(account.engine).can_plan:
                raise ValidationFailedError("Only a Claude account can plan a team run.")
            value[role] = {"account_id": account.id, "model": str(pick.get("model") or "")[:120]}
        if row is None:
            self.session.add(WorkspaceSetting(workspace_id=self.workspace_id, key="roles", value_json=value))
        else:
            row.value_json = value

    def with_room(self, *, besides: str | None = None) -> list[Account]:
        """Accounts that can take over work now."""
        return [
            a
            for a in self.all()
            if a.id != besides and a.enabled and (a.state_json or {}).get("signed_in") and not is_full(a)
        ]


# ---------- ask the tools (slow, never inside a database transaction) ----------
def refresh(account_id: str, *, limits: bool = True) -> None:
    """Ask the tool how this account is and store what it says."""
    with session_scope(readonly=True) as session:
        account = session.get(Account, account_id)
        if account is None or account.removed_at is not None:
            return
        ref = to_ref(account)
    engine = get_engine(ref.engine)
    state = asdict(engine.check(ref))
    state.pop("executable", None)
    said = asdict(engine.limits(ref)) if limits and engine.reports_limits and state["signed_in"] else None
    values: dict[str, Any] = {"state_json": state, "state_at": utcnow()}
    with session_scope() as session:
        account = session.get(Account, account_id)
        if account is None:
            return
        if said is not None:
            values["limits_at"] = utcnow()
            if not said["windows"] and account.limits_json:
                # The tool did not answer this time: keep the last known limits and say that they are old.
                values["limits_json"] = {**account.limits_json, "problem": said["problem"]}
                values.pop("limits_at")
            else:
                values["limits_json"] = said
        session.execute(update(Account).where(Account.id == account_id).values(**values))


def _work(account_id: str, limits: bool) -> None:
    try:
        refresh(account_id, limits=limits)
    except Exception:
        log.exception("account check failed")
    finally:
        with _lock:
            _busy.discard(account_id)


def refresh_later(accounts: list[Account], *, force: bool = False) -> None:
    """Check accounts in the background when what we know is old."""
    for account in accounts:
        want_limits = force or _age(account.limits_at) > LIMIT_SECONDS
        if not force and _age(account.state_at) < STATE_SECONDS:
            continue
        with _lock:
            if account.id in _busy:
                continue
            _busy.add(account.id)
        _pool.submit(_work, account.id, want_limits)


def open_sign_in(ref: AccountRef) -> dict[str, Any]:
    """Open the tool's own sign-in in a new window. The user signs in there; Agent Fleet sees nothing of it."""
    engine = get_engine(ref.engine)
    exe = engine.find()
    if exe is None:
        raise ConflictError(engine.install_hint)
    if ref.home:
        Path(ref.home).mkdir(parents=True, exist_ok=True)
    args = engine.sign_in_args()
    command = engine.sign_in_hint
    if ref.home and engine.home_env:
        command = f'$env:{engine.home_env} = "{ref.home}"; {command}'
        if sys.platform != "win32":
            command = f"{engine.home_env}='{ref.home}' {engine.sign_in_hint}"
    opened = False
    if sys.platform == "win32":
        flags = subprocess.CREATE_NEW_CONSOLE if args is not None else 0
        subprocess.Popen([exe, *(args or [])], env=engine.env(ref), creationflags=flags, close_fds=True)  # noqa: S603
        opened = True
    return {"opened": opened, "command": command}
