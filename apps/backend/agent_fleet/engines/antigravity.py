"""Antigravity CLI (`agy`): Google's models with the user's Google plan. The tool keeps one sign-in only."""

import json
import os
import re
import shutil
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from ..core.config import get_settings
from .base import (
    TEXT_CHARS,
    AccountRef,
    Engine,
    EngineCheck,
    EventReader,
    Launch,
    Limits,
    LimitWindow,
    Mode,
    SessionEvent,
    SessionRequest,
    looks_like_limit,
    number,
    run_tool,
    short,
)

MODES = {Mode.READ: "plan", Mode.EDIT: "accept-edits", Mode.AUTO: "auto"}
TOOL_NAMES = {
    "write_file": "Write",
    "edit_file": "Edit",
    "run_command": "Command",
    "search_web": "Web search",
    "read_file": "Read",
    "view_file": "Read",
    "list_dir": "List",
    "grep_search": "Search",
    "find_by_name": "Search",
    "read_url_content": "Web page",
}
WRITES = ("write_file", "edit_file")
_MODEL = re.compile(r"^[a-z0-9]+(?:[-.][a-z0-9.]+)+$")


class AntigravityReader(EventReader):
    def __init__(self) -> None:
        self.session = ""
        self.usage: dict[int, tuple[int, int]] = {}
        self.text = ""  # the text of the step that is written now

    def feed(self, message: dict[str, Any]) -> list[SessionEvent]:
        kind = message.get("event")
        out: list[SessionEvent] = []
        session = str(message.get("conversation_id") or "")
        if session and not self.session:
            self.session = session
            out.append(SessionEvent("session", text=session))
        if kind == "step_update":
            return out + self._step(message.get("step_update") or {})
        if kind == "result":
            result = message.get("result") or {}
            usage = result.get("usage") or {}
            read = number(usage.get("input_tokens")) + number(usage.get("cache_read_tokens"))
            if read:
                out.append(SessionEvent("usage", input_tokens=read, output_tokens=number(usage.get("output_tokens"))))
            for denied in result.get("denied_actions") or []:
                name = str(denied.get("display_name") or denied.get("action") or "action")
                out.append(SessionEvent("denied", tool=name, detail=str(denied.get("action") or "")))
            text = short(str(result.get("response") or ""), TEXT_CHARS)
            if result.get("status") == "SUCCESS":
                out.append(SessionEvent("final", text=text))
            else:
                error = result.get("error")
                said = error.get("message") if isinstance(error, dict) else error
                why = short(str(said or text or f"Antigravity ended with {result.get('status')}."), 600)
                out.append(SessionEvent("error", text=why, status="limit" if looks_like_limit(why) else ""))
        return out

    def _step(self, step: dict[str, Any]) -> list[SessionEvent]:
        kind, state = step.get("step_type"), step.get("state")
        index = number(step.get("step_index"))
        out: list[SessionEvent] = []
        if kind == "agent_response":
            delta = str(step.get("text_delta") or "")
            if delta:
                self.text += delta
                out.append(SessionEvent("delta", text=delta))
            if state != "ACTIVE":
                if self.text.strip():
                    out.append(SessionEvent("text", text=short(self.text, TEXT_CHARS)))
                self.text = ""
                usage = step.get("usage") or {}
                read = number(usage.get("input_tokens")) + number(usage.get("cache_read_tokens"))
                self.usage[index] = (read, number(usage.get("output_tokens")))
                out.append(
                    SessionEvent(
                        "usage",
                        input_tokens=sum(i for i, _ in self.usage.values()),
                        output_tokens=sum(o for _, o in self.usage.values()),
                    )
                )
        elif kind == "tool":
            info = step.get("tool_info") or {}
            name = str(step.get("tool_name") or info.get("name") or "tool")
            given = info.get("parameters") or {}
            detail = next((given[k] for k in ("Path", "CommandLine", "Query", "Url", "Pattern") if given.get(k)), "")
            out.append(
                SessionEvent(
                    "tool",
                    tool=TOOL_NAMES.get(name, name.replace("_", " ").capitalize()),
                    detail=short(str(detail)),
                    path=str(given.get("Path") or "") if name in WRITES else "",
                    call_id=str(index),
                    status={"ACTIVE": "running", "DONE": "done"}.get(str(state), "failed"),
                )
            )
        return out


class AntigravityEngine(Engine):
    id = "antigravity"
    runs_commands = False  # without a person at the keyboard it refuses every command
    name = "Antigravity"
    brand = "Antigravity"
    strip_env = ("GEMINI_API_KEY", "GOOGLE_API_KEY")
    install_hint = "Install the Antigravity CLI: https://antigravity.google/docs/"
    sign_in_hint = "agy"
    note = "Antigravity keeps one sign-in only."
    reports_limits = True

    def find(self) -> str | None:
        configured = get_settings().antigravity_path
        if configured:
            path = Path(configured).expanduser()
            return str(path) if path.is_file() else None
        for name in ("agy.exe", "agy"):
            found = shutil.which(name)
            if found and not found.lower().endswith((".cmd", ".bat")):
                return found
        for folder in (Path.home() / ".gemini" / "bin", Path.home() / ".local" / "bin"):
            for name in ("agy.exe", "agy"):
                if (folder / name).is_file():
                    return str(folder / name)
        return None

    def sign_in_args(self) -> list[str] | None:
        return []  # the tool itself opens the sign-in when nobody is signed in

    def check(self, account: AccountRef) -> EngineCheck:
        exe = self.find()
        if exe is None:
            return EngineCheck(installed=False, problem=self.install_hint)
        info = EngineCheck(installed=True, executable=exe)
        try:
            version = run_tool([exe, "--version"], env=self.env(account), timeout=20).stdout.split()
            info.version = version[-1][:40] if version else None
            listed = run_tool([exe, "models"], env=self.env(account), timeout=30)
        except subprocess.TimeoutExpired:
            info.problem = "Antigravity did not answer in time."
            return info
        except OSError as exc:
            info.problem = f"Antigravity could not start: {exc.strerror or exc}"
            return info
        info.models = parse_models(listed.stdout)
        info.signed_in = listed.returncode == 0 and bool(info.models)
        return info

    def limits(self, account: AccountRef) -> Limits:
        exe = self.find()
        if exe is None:
            return Limits(problem=self.install_hint)
        try:
            said = run_tool([exe, "usage", "--json"], env=self.env(account), timeout=30).stdout
        except (OSError, subprocess.TimeoutExpired):
            return Limits(problem="Antigravity did not say its limits.")
        return read_usage(said)

    def launch(self, account: AccountRef, request: SessionRequest) -> Launch:
        exe = self.find()
        if exe is None:
            raise OSError(self.install_hint)
        args = [exe, "--mode", MODES[request.mode], "--disable-slash-commands"]
        if request.model:
            args += ["--model", request.model]
        if request.session_id:
            args += ["--conversation", request.session_id]
        args += ["--input-format", "stream-json", "--output-format", "stream-json"]
        said = json.dumps({"event": "user", "message": {"content": request.prompt}})
        return Launch(args, said + os.linesep, self.env(account))

    def reader(self) -> EventReader:
        return AntigravityReader()


def read_usage(text: str) -> Limits:
    """The answer of `agy usage --json`: groups of models, each with a limit for five hours and one for the week."""
    try:
        groups = json.loads(text)["command"]["data"]["groups"]
        windows = []
        for index, group in enumerate(groups):
            for bucket in group.get("buckets") or []:
                minutes = {"5h": 300, "weekly": 10_080}.get(bucket.get("window"))
                left = bucket.get("remaining_fraction")
                if minutes is None or not isinstance(left, int | float):
                    continue
                key, label = ("five_hour", "5 hours") if minutes == 300 else ("seven_day", "Week")
                windows.append(
                    LimitWindow(
                        key=key if index == 0 else f"{key}_{index}",
                        label=label if index == 0 else f"{label}, {str(group.get('name') or 'other models')[:40]}",
                        used_pct=round(min(max(1 - left, 0), 1) * 100, 1),
                        minutes=minutes,
                        resets_at=_iso(bucket.get("reset_time")),
                        main=index == 0,
                    )
                )
    except (ValueError, KeyError, TypeError, AttributeError):
        windows = []
    return Limits(windows=windows, problem=None if windows else "Antigravity did not say its limits.")


def _iso(value: Any) -> str | None:
    try:
        return datetime.fromisoformat(str(value)).astimezone(UTC).isoformat()
    except ValueError:
        return None


def parse_models(text: str) -> list[dict[str, str]]:
    """The lines of `agy models`: "<id><tab><label>"."""
    models = []
    for line in text.splitlines():
        name, _, label = line.strip().partition("\t")
        if _MODEL.match(name):
            models.append({"id": name, "label": label.strip() or name})
    return models
