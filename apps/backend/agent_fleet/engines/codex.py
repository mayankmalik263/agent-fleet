"""Codex: ChatGPT models with the user's ChatGPT plan. A second account is a second folder (CODEX_HOME)."""

import json
import re
import subprocess
import sys
import threading
import time
import tomllib
from pathlib import Path
from typing import Any

from ..core.config import get_settings
from ..providers.codex_cli import API_CREDENTIAL_ENV, find_codex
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
    iso,
    looks_like_limit,
    number,
    run_tool,
    short,
)

_SHELL = re.compile(r"^\"?[^\"]*(?:powershell|pwsh|bash|zsh|sh|cmd)(?:\.exe)?\"?\s+(?:-\w+\s+)*", re.IGNORECASE)
SERVER_SECONDS = 25


def window_label(minutes: int | None) -> tuple[str, str]:
    if minutes is None:
        return "limit", "Limit"
    if minutes <= 300:
        return "five_hour", "5 hours"
    if minutes <= 1_440:
        return "one_day", "Day"
    if minutes <= 10_080:
        return "seven_day", "Week"
    return "month", "Month"


def read_limits(rate: dict[str, Any]) -> Limits:
    said = rate.get("rateLimits") or {}
    windows = []
    for part in (said.get("primary"), said.get("secondary")):
        if not isinstance(part, dict) or not isinstance(part.get("usedPercent"), int | float):
            continue
        resets = part.get("resetsAt")
        used = float(part["usedPercent"])
        if isinstance(resets, int | float) and resets < time.time():
            used, resets = 0.0, None  # the window started again since this was measured
        minutes = number(part.get("windowDurationMins")) or None
        key, label = window_label(minutes)
        windows.append(LimitWindow(key=key, label=label, used_pct=used, minutes=minutes, resets_at=iso(resets)))
    plan = said.get("planType")
    return Limits(
        windows=windows,
        plan=str(plan).title() if plan else None,
        problem=None if windows else "Codex did not say its limits.",
    )


def ask_server(exe: str, env: dict[str, str], questions: dict[str, str]) -> dict[str, dict[str, Any]]:
    """Ask Codex over its own protocol (`codex app-server`). questions: {name: method}."""
    child = subprocess.Popen(  # noqa: S603
        [exe, "app-server"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env=env,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    assert child.stdin and child.stdout
    stdin, stdout = child.stdin, child.stdout
    timer = threading.Timer(SERVER_SECONDS, child.kill)
    timer.start()
    got: dict[str, dict[str, Any]] = {}
    names = dict(enumerate(questions, start=2))

    def say(message: dict[str, Any]) -> None:
        stdin.write((json.dumps(message) + "\n").encode())
        stdin.flush()

    try:
        about = {"name": "agent-fleet", "title": "Agent Fleet", "version": "2"}
        say({"id": 1, "method": "initialize", "params": {"clientInfo": about}})
        for raw in stdout:
            try:
                message = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(message, dict):
                continue
            if message.get("id") == 1:
                if "result" not in message:
                    break
                say({"method": "initialized"})
                for number_, name in names.items():
                    say({"id": number_, "method": questions[name], "params": {}})
            elif message.get("id") in names:
                got[names[message["id"]]] = message.get("result") or {}
                if len(got) == len(names):
                    break
    except OSError:
        pass
    finally:
        timer.cancel()
        child.kill()
        child.wait()
        stdout.close()
    return got


def clean_command(command: str) -> str:
    """Without the shell in front: only what the agent wanted to run."""
    text = _SHELL.sub("", command, count=1).strip()
    if len(text) > 1 and text[0] == text[-1] and text[0] in "'\"":
        text = text[1:-1]
    return text


class CodexReader(EventReader):
    """`codex exec --json`."""

    def __init__(self) -> None:
        self.answer = ""
        self.error = ""
        self.tokens = [0, 0]

    def feed(self, message: dict[str, Any]) -> list[SessionEvent]:
        kind = message.get("type")
        if kind == "thread.started":
            return [SessionEvent("session", text=str(message.get("thread_id") or ""))]
        if kind in ("item.started", "item.updated", "item.completed"):
            return self._item(message.get("item") or {}, kind == "item.completed")
        if kind == "turn.completed":
            usage = message.get("usage") or {}
            self.tokens[0] += number(usage.get("input_tokens"))
            self.tokens[1] += number(usage.get("output_tokens"))
            return [
                SessionEvent("usage", input_tokens=self.tokens[0], output_tokens=self.tokens[1]),
                SessionEvent("final", text=self.answer),
            ]
        if kind == "turn.failed":
            text = explain(str((message.get("error") or {}).get("message") or self.error or "Codex could not finish."))
            return [SessionEvent("error", text=text, status="limit" if looks_like_limit(text) else "")]
        if kind == "error":
            self.error = str(message.get("message") or "")  # perhaps only a retry: turn.failed decides
        return []

    def _item(self, item: dict[str, Any], done: bool) -> list[SessionEvent]:
        kind = item.get("type")
        call = str(item.get("id") or "")
        if kind == "agent_message" and done:
            text = short(str(item.get("text") or ""), TEXT_CHARS)
            self.answer = text or self.answer
            return [SessionEvent("text", text=text)] if text else []
        if kind == "command_execution":
            failed = done and item.get("exit_code") not in (0, None)
            status = "running" if not done else "failed" if failed else "done"
            detail = short(clean_command(str(item.get("command") or "")))
            return [SessionEvent("tool", tool="Command", detail=detail, call_id=call, status=status)]
        if kind == "file_change" and done:
            failed = item.get("status") == "failed"
            return [
                SessionEvent(
                    "tool",
                    tool={"add": "Write", "delete": "Delete"}.get(str(change.get("kind")), "Edit"),
                    detail=short(str(change.get("path") or "")),
                    path=str(change.get("path") or ""),
                    call_id=f"{call}:{index}",
                    status="failed" if failed else "done",
                )
                for index, change in enumerate(item.get("changes") or [])
                if isinstance(change, dict)
            ]
        if kind in ("web_search", "mcp_tool_call"):
            name = "Web search" if kind == "web_search" else str(item.get("tool") or "Tool")
            detail = short(str(item.get("query") or item.get("server") or ""))
            return [SessionEvent("tool", tool=name, detail=detail, call_id=call, status="done" if done else "running")]
        return []


def explain(error: str) -> str:
    try:  # the service sends its errors as JSON text
        error = str(json.loads(error)["error"]["message"])
    except (ValueError, KeyError, TypeError):
        pass
    return short(" ".join(error.split()), 600)


class CodexEngine(Engine):
    id = "codex"
    name = "Codex"
    brand = "ChatGPT"
    home_env = "CODEX_HOME"
    usual_home = ".codex"
    marker = "auth.json"
    many_accounts = True
    reports_limits = True
    strip_env = API_CREDENTIAL_ENV
    install_hint = "Install Codex: https://developers.openai.com/codex/cli"
    sign_in_hint = "codex login"

    def find(self) -> str | None:
        return find_codex()

    def sign_in_args(self) -> list[str] | None:
        return ["login"]

    def _models(self, exe: str, account: AccountRef) -> list[dict[str, str]]:
        try:
            said = run_tool([exe, "debug", "models"], env=self.env(account), timeout=20)
            data = json.loads(said.stdout)
            rows = data.get("models") if isinstance(data, dict) else data
        except (OSError, ValueError, subprocess.TimeoutExpired):
            return []
        return [
            {"id": m["slug"], "label": str(m.get("display_name") or m["slug"])}
            for m in rows or []
            if isinstance(m, dict) and isinstance(m.get("slug"), str) and m.get("visibility", "list") == "list"
        ]

    def check(self, account: AccountRef) -> EngineCheck:
        exe = self.find()
        if exe is None:
            return EngineCheck(installed=False, problem=self.install_hint)
        timeout = get_settings().claude_detect_timeout_seconds
        info = EngineCheck(installed=True, executable=exe)
        if account.home:
            Path(account.home).mkdir(parents=True, exist_ok=True)  # Codex refuses a folder that is not there
        try:
            version = run_tool([exe, "--version"], env=self.env(account), timeout=timeout).stdout.split()
            info.version = version[-1][:40] if version else None
            login = run_tool([exe, "login", "status"], env=self.env(account), timeout=timeout)
        except subprocess.TimeoutExpired:
            info.problem = "Codex did not answer in time."
            return info
        except OSError as exc:
            info.problem = f"Codex could not start: {exc.strerror or exc}"
            return info
        said = f"{login.stdout} {login.stderr}".lower()
        info.signed_in = login.returncode == 0 and "using chatgpt" in said
        if not info.signed_in:
            if login.returncode == 0 and "api key" in said:
                info.problem = "Codex uses an API key, not a ChatGPT plan. Sign in with ChatGPT."
            return info
        info.models = self._models(exe, account)
        return info

    def limits(self, account: AccountRef) -> Limits:
        exe = self.find()
        if exe is None:
            return Limits(problem=self.install_hint)
        questions = {"rate": "account/rateLimits/read", "who": "account/read"}
        try:
            got = ask_server(exe, self.env(account), questions)
        except OSError as exc:
            return Limits(problem=f"Codex could not start: {exc.strerror or exc}")
        said = read_limits(got.get("rate") or {})
        email = ((got.get("who") or {}).get("account") or {}).get("email")
        said.email = email if isinstance(email, str) else None
        return said

    def _sandbox(self, account: AccountRef) -> list[str]:
        """The Windows sandbox kind. The user's settings are not loaded, so only this one value is taken from them."""
        if sys.platform != "win32":
            return []
        kind = "unelevated"
        home = self.home_of(account)
        try:
            data = tomllib.loads((home / "config.toml").read_text(encoding="utf-8")) if home else {}
            said = (data.get("windows") or {}).get("sandbox")
            kind = said if said in ("elevated", "unelevated") else kind
        except (OSError, ValueError, AttributeError):
            pass
        return ["-c", f'windows.sandbox="{kind}"']

    def launch(self, account: AccountRef, request: SessionRequest) -> Launch:
        exe = self.find()
        if exe is None:
            raise OSError(self.install_hint)
        # Not the user's Codex settings: their MCP servers and plugins would fill the context.
        args = [exe, "exec", "--json", "--skip-git-repo-check", "--ignore-user-config", *self._sandbox(account)]
        if request.mode == Mode.AUTO:
            args += ["--approve-for-me"]
        else:
            sandbox = "read-only" if request.mode == Mode.READ else "workspace-write"
            args += ["--sandbox", sandbox, "-c", 'approval_policy="never"']
        if not request.web:
            args += ["-c", 'web_search="disabled"']
        if request.model:
            args += ["--model", request.model]
        if request.effort:
            args += ["--effort", request.effort]
        if request.session_id:
            args += ["resume", request.session_id]
        return Launch([*args, "-"], request.prompt, self.env(account))

    def reader(self) -> EventReader:
        return CodexReader()
