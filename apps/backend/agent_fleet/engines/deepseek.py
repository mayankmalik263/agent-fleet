"""DeepSeek Harness (`dsh headless`): the free models that the user set up in the desktop app.

The harness opens its own key store. Agent Fleet reads only the names of the providers and models from its
settings, and gives the harness that file by its path. No key is read, copied or shown.
"""

import os
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from ..core.config import get_settings
from .base import (
    TEXT_CHARS,
    AccountRef,
    Engine,
    EngineCheck,
    EventReader,
    Launch,
    Mode,
    SessionEvent,
    SessionRequest,
    looks_like_limit,
    number,
    short,
    slug,
)

_KEY = re.compile(r"^(\s*)(- )?([A-Za-z0-9_.-]+):\s*(.*)$")
_SAFE = re.compile(r"^[A-Za-z0-9@][A-Za-z0-9@/_.:\-]{0,120}$")
TOOL_NAMES = {"write": "Write", "edit": "Edit", "pwsh": "Command", "bash": "Command", "read": "Read", "grep": "Search"}
CLI = ("resources", "app.asar", "dsh", "node_modules", "@deepseek-ai", "dsh-desktop-host", "lib", "cli.js")


@dataclass
class Provider:
    id: str
    label: str = ""
    local: bool = False  # a gateway on this computer: it works only while that program runs
    models: list[dict[str, str]] = field(default_factory=list)


def _value(raw: str) -> str:
    raw = raw.split(" #", 1)[0].strip()
    return raw[1:-1] if len(raw) > 1 and raw[0] == raw[-1] and raw[0] in "'\"" else raw


def read_providers(text: str) -> list[Provider]:
    """The providers in the harness's settings file. Reads only names, model names and whether the address is local."""
    providers: list[Provider] = []
    base: int | None = None  # the indent of "providers:"
    child: int | None = None  # the indent of one provider
    for line in text.splitlines():
        match = _KEY.match(line)
        if not match:
            continue
        indent, dash, key, value = len(match[1]), bool(match[2]), match[3], _value(match[4])
        if base is None:
            if key == "providers" and not value:
                base = indent
            continue
        if indent <= base:
            base = child = None
            continue
        if child is None:
            child = indent
        if indent == child and not dash:
            providers.append(Provider(id=key, label=key))
        elif providers and key == "displayName":
            providers[-1].label = value or providers[-1].label
        elif providers and key == "baseURL":
            providers[-1].local = urlsplit(value).hostname in ("localhost", "127.0.0.1", "::1")
        elif providers and key == "id" and dash and _SAFE.match(value):
            providers[-1].models.append({"id": value, "label": value})
        elif providers and key == "name" and providers[-1].models and value:
            providers[-1].models[-1]["label"] = value
    return [p for p in providers if p.models and _SAFE.match(p.id)]


class DeepSeekReader(EventReader):
    def __init__(self) -> None:
        self.tokens = [0, 0]
        self.error = ""

    def feed(self, message: dict[str, Any]) -> list[SessionEvent]:
        kind = message.get("type")
        if kind == "session":
            return [SessionEvent("session", text=str(message.get("sessionId") or ""))]
        if kind == "text":
            text = short(str(message.get("text") or ""), TEXT_CHARS)
            return [SessionEvent("text", text=text)] if text else []
        if kind == "tool_call":
            given = message.get("input") or {}
            name = str(message.get("tool") or "tool")
            path = str(given.get("file_path") or given.get("path") or "")
            detail = str(given.get("command") or path or given.get("query") or given.get("url") or "")
            return [
                SessionEvent(
                    "tool",
                    tool=TOOL_NAMES.get(name, name.replace("_", " ").capitalize()),
                    detail=short(detail),
                    path=path if name in ("write", "edit") else "",
                    call_id=str(message.get("callId") or ""),
                    status="running",
                )
            ]
        if kind == "tool_result":
            status = "done" if message.get("status") == "completed" else "failed"
            return [SessionEvent("tool", call_id=str(message.get("callId") or ""), status=status)]
        if kind == "status" and message.get("phase") == "step_end":
            usage = message.get("usage") or {}
            self.tokens[0] += number(usage.get("inputTokens")) + number(usage.get("cacheReadTokens"))
            self.tokens[1] += number(usage.get("outputTokens"))
            return [SessionEvent("usage", input_tokens=self.tokens[0], output_tokens=self.tokens[1])]
        if kind == "error":
            self.error = str(message.get("message") or message.get("error") or "")
        if kind == "final":
            reason = message.get("reason") or {}
            if reason.get("kind") == "completed":
                return [SessionEvent("final", text=short(str(message.get("text") or ""), TEXT_CHARS))]
            said = reason.get("error") or reason.get("message") or self.error or "The model did not finish."
            if isinstance(said, dict):
                said = said.get("message") or str(said)
            why = short(str(said), 600)
            return [SessionEvent("error", text=why, status="limit" if looks_like_limit(why) else "")]
        return []


class DeepSeekEngine(Engine):
    id = "deepseek"
    name = "DeepSeek Harness"
    brand = "DeepSeek"
    many_accounts = True  # one account for each free provider
    install_hint = "Install DeepSeek Harness and set up a free provider in it."
    sign_in_hint = "Open DeepSeek Harness and add a provider"
    note = "Free models. The provider chooses which model answers, so it is not always a DeepSeek model."

    def _program(self) -> tuple[Path, Path] | None:
        """(program, command file). The program is started directly, so no text goes through cmd.exe."""
        configured = get_settings().deepseek_harness_dir
        roots: list[Path] = [Path(configured).expanduser()] if configured else []
        if sys.platform == "win32":
            roots = roots or [Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "DeepSeek Harness"]
            names = ("DeepSeek Harness.exe",)
        else:
            roots = roots or [Path("/Applications/DeepSeek Harness.app/Contents"), Path("/opt/DeepSeek Harness")]
            names = ("MacOS/DeepSeek Harness", "deepseek-harness")
        for root in roots:
            for name in names:
                if (root / name).is_file():
                    folder = root / "Resources" if (root / "Resources").is_dir() else root / "resources"
                    return root / name, folder.joinpath(*CLI[1:])
        return None

    def find(self) -> str | None:
        found = self._program()
        return str(found[0]) if found else None

    def settings_file(self) -> Path:
        home = Path(os.environ.get("DSH_HOME") or Path.home() / ".dsh")
        return home / "profiles" / "desktop" / "cordis.patch.yml"

    def providers(self) -> list[Provider]:
        try:
            return read_providers(self.settings_file().read_text(encoding="utf-8"))
        except OSError:
            return []

    def _provider(self, account: AccountRef) -> Provider | None:
        wanted = account.options.get("provider")
        found = self.providers()
        return next((p for p in found if p.id == wanted), None) if wanted else (found[0] if found else None)

    def check(self, account: AccountRef) -> EngineCheck:
        exe = self.find()
        if exe is None:
            return EngineCheck(installed=False, problem=self.install_hint)
        info = EngineCheck(installed=True, executable=exe, version=self._version(Path(exe)))
        provider = self._provider(account)
        if provider is None:
            info.problem = "DeepSeek Harness has no such provider. Add it in the app."
            return info
        info.signed_in = True
        info.plan = "Free"
        info.models = provider.models
        return info

    def _version(self, exe: Path) -> str | None:
        try:
            text = (exe.parent / "resources" / "runtime" / "versions.json").read_text(encoding="utf-8")
        except OSError:
            return None
        match = re.search(r'"(?:dsh|version|app)"\s*:\s*"(\d[^"]{0,30})"', text)
        return match.group(1) if match else None

    def launch(self, account: AccountRef, request: SessionRequest) -> Launch:
        found = self._program()
        provider = self._provider(account)
        if found is None or provider is None:
            raise OSError(self.install_hint)
        model = request.model or provider.models[0]["id"]
        if not _SAFE.match(model):
            raise OSError("This model name is not valid.")
        folder = get_settings().data_dir / "engines" / "deepseek"
        folder.mkdir(parents=True, exist_ok=True)
        choice = folder / f"{slug(provider.id)}-{slug(model)}.yml"
        # The harness opens its own key store ("credentials"); this file holds only the choice of the model.
        choice.write_text(
            "- id: credentials\n  disabled: false\n- id: agent-default-model\n  config:\n"
            f'    provider: "{provider.id}"\n    model: "{model}"\n',
            encoding="utf-8",
        )
        args = [str(found[0]), "--expose-internals", str(found[1]), "headless"]
        args += ["--patch", str(self.settings_file()), "--patch", str(choice), "--json"]
        args += ["--permission-mode", "read-only" if request.mode == Mode.READ else "workspace-write"]
        args += ["--approval-policy", "never"]
        if request.session_id:
            args += ["--session-id", request.session_id]
        env = self.env(account)
        env["ELECTRON_RUN_AS_NODE"] = "1"
        return Launch([*args, "-"], request.prompt, env)

    def reader(self) -> EventReader:
        return DeepSeekReader()


__all__ = ["DeepSeekEngine", "DeepSeekReader", "Provider", "read_providers"]
