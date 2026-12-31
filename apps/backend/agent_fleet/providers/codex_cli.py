"""Ask a ChatGPT model through the installed, signed-in Codex CLI (`codex exec`).

Agent Fleet uses only documented Codex commands. It never reads the Codex login file, and it removes API keys
from the child process, so the user's ChatGPT plan is used and never paid API billing.

The model gets text only. It runs in an empty temporary folder, in the read-only sandbox, with every tool that
this Codex version lets us turn off (shell, connectors, plugins, browser, web search). It sees what we send and
nothing else on this computer.
"""

import asyncio
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ..core.config import Settings, get_settings
from ..core.redaction import redact_text
from ..core.user_env import user_env
from ..runner import process

log = logging.getLogger(__name__)

CODEX_PROVIDER = "chatgpt_codex"
NO_SECOND_OPINION = "off"  # the user's choice in the plan review: no ChatGPT review in this run
# These would switch Codex from the ChatGPT plan to API billing, or to another server.
API_CREDENTIAL_ENV = ("OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN", "OPENAI_BASE_URL")
# Without these switches the model could run commands on this computer: then we refuse to use Codex.
REQUIRED_SWITCHES = ("shell_tool", "unified_exec")
DISABLED_FEATURES = (
    *REQUIRED_SWITCHES,
    "code_mode_host",
    "apps",
    "plugins",
    "remote_plugin",
    "hooks",
    "multi_agent",
    "browser_use",
    "computer_use",
    "in_app_browser",
    "image_generation",
    "view_image",
    "tool_suggest",
    "skill_search",
    "goals",
)
EFFORTS = ("low", "medium", "high", "xhigh", "max", "ultra")
_MODEL = re.compile(r"^[a-z0-9][a-z0-9.\-]{0,63}$")
_POLL_SECONDS = 1.0
_ANSWER_CHARS = 40_000

KeepGoing = Callable[[], Awaitable[bool]]


@dataclass
class CodexInstallation:
    found: bool
    executable: str | None = None
    version: str | None = None
    logged_in: bool = False
    models: list[str] = field(default_factory=list)
    disable: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)

    @property
    def ready(self) -> bool:
        return self.found and self.logged_in and not self.problems


@dataclass
class CodexAnswer:
    ok: bool
    model: str
    text: str = ""
    error: str | None = None
    cancelled: bool = False
    input_tokens: int = 0
    output_tokens: int = 0


def codex_env() -> dict[str, str]:
    env = user_env()
    for name in API_CREDENTIAL_ENV:
        env.pop(name, None)
    return env


def find_codex(settings: Settings | None = None) -> str | None:
    settings = settings or get_settings()
    if settings.codex_path:
        path = Path(settings.codex_path).expanduser()
        return str(path) if path.is_file() else None
    if sys.platform != "win32":
        return shutil.which("codex")
    # "codex.exe", not "codex": an npm .cmd shim would send the arguments through cmd.exe.
    found = shutil.which("codex.exe")
    if found:
        return found
    # npm: the native program below the shim. It is missing for a moment while Codex updates itself.
    npm = Path(os.environ.get("APPDATA", "")) / "npm" / "node_modules" / "@openai" / "codex"
    native = [p for p in npm.glob("node_modules/@openai/codex-win32-*/vendor/*/bin/codex.exe") if p.is_file()]
    if native:
        return str(native[0])
    # The Codex desktop app keeps the CLI in a folder with a new name after each update: take the newest.
    base = Path(os.environ.get("LOCALAPPDATA", "")) / "OpenAI" / "Codex" / "bin"
    copies = [p for p in base.glob("*/codex.exe") if p.is_file()] if base.is_dir() else []
    return str(max(copies, key=lambda p: p.stat().st_mtime)) if copies else None


def _models() -> list[str]:
    """The models that Codex lists for this account. Only the public model list is read."""
    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    try:
        data = json.loads((home / "models_cache.json").read_text(encoding="utf-8"))
        slugs = [m["slug"] for m in data["models"] if m.get("visibility") == "list"]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []
    return [s for s in slugs if isinstance(s, str) and _MODEL.match(s)]


def _run(args: list[str], timeout: float) -> subprocess.CompletedProcess[str]:
    return subprocess.run(  # noqa: S603 - argument array, no shell
        args,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        env=codex_env(),
        stdin=subprocess.DEVNULL,
        check=False,
    )


def detect_codex(settings: Settings | None = None) -> CodexInstallation:
    settings = settings or get_settings()
    exe = find_codex(settings)
    if exe is None:
        return CodexInstallation(
            found=False,
            problems=["Codex was not found. Install the Codex app, or set AGENT_FLEET_CODEX_PATH to codex.exe."],
        )
    info = CodexInstallation(found=True, executable=exe, models=_models())
    timeout = settings.claude_detect_timeout_seconds
    try:
        info.version = (_run([exe, "--version"], timeout).stdout.strip() or "unknown")[:60]
        login = _run([exe, "login", "status"], timeout)
        text = f"{login.stdout} {login.stderr}".lower()
        info.logged_in = login.returncode == 0 and "using chatgpt" in text
        if not info.logged_in:
            info.problems.append(
                "Codex uses an API key, not your ChatGPT plan. Sign in with ChatGPT in the Codex app."
                if "api key" in text
                else "Codex is not signed in. Open the Codex app and sign in with ChatGPT."
            )
        lines = _run([exe, "features", "list"], timeout).stdout.splitlines()
        known = {line.split()[0] for line in lines if line.strip()}
        info.disable = [name for name in DISABLED_FEATURES if name in known]
        if any(name not in known for name in REQUIRED_SWITCHES):
            info.problems.append("This Codex version cannot turn off its command tools, so it is not used.")
    except subprocess.TimeoutExpired:
        info.problems.append("Codex did not answer in time.")
    except OSError as exc:
        info.problems.append(f"Codex could not be started: {exc.strerror or exc}")
    return info


_lock = threading.Lock()
_cached: tuple[float, CodexInstallation] | None = None


def cached_codex(refresh: bool = False) -> CodexInstallation:
    global _cached
    with _lock:
        if refresh or _cached is None or time.monotonic() - _cached[0] > 60:
            _cached = (time.monotonic(), detect_codex())
        return _cached[1]


def default_model(models: list[str]) -> str:
    """The newest "sol" model (OpenAI's coding model), else the first of the list. The order of Codex's list
    is not a quality order: on 2026-12-24 a computer-use model was first."""

    def version(name: str) -> tuple[int, ...]:
        return tuple(int(n) for n in re.findall(r"\d+", name))

    coding = [m for m in models if m.endswith("-sol")]
    return max(coding, key=version) if coding else (models[0] if models else "")


def choose_model(model: str, info: CodexInstallation, settings: Settings) -> str:
    """The asked model, else the one from .env, else the default. Raises ValueError."""
    chosen = (model or settings.second_opinion_model or default_model(info.models)).strip().lower()
    if not chosen:
        raise ValueError("Codex lists no models. Open the Codex app once, or set AGENT_FLEET_SECOND_OPINION_MODEL.")
    if not _MODEL.match(chosen) or (info.models and chosen not in info.models):
        raise ValueError(f"Unknown model '{chosen[:64]}'. Models of this account: {', '.join(info.models) or 'none'}.")
    return chosen


def build_codex_args(info: CodexInstallation, model: str, effort: str) -> list[str]:
    assert info.executable
    switches = [part for name in info.disable for part in ("--disable", name)]
    return [
        info.executable,
        "exec",
        "--sandbox",
        "read-only",
        "--ephemeral",
        # Not the user's Codex settings: their MCP servers and plugins must not enter a review.
        "--ignore-user-config",
        "--ignore-rules",
        "--skip-git-repo-check",
        "--json",
        "--color",
        "never",
        *switches,
        "-c",
        f'model_reasoning_effort="{effort}"',
        "-c",
        'web_search="disabled"',
        "-m",
        model,
        "-",
    ]


def read_events(stdout: str) -> tuple[str, str | None, int, int]:
    """(last answer, error, input tokens, output tokens) from the JSON lines of `codex exec --json`."""
    answer, error, tokens_in, tokens_out = "", None, 0, 0
    for line in stdout.splitlines():
        try:
            event: Any = json.loads(line)
        except ValueError:
            continue
        if not isinstance(event, dict):
            continue
        kind = event.get("type")
        if kind == "item.completed":
            item = event.get("item") or {}
            if item.get("type") == "agent_message":
                answer = str(item.get("text") or "")
        elif kind == "turn.completed":
            usage = event.get("usage") or {}
            tokens_in += int(usage.get("input_tokens") or 0)
            tokens_out += int(usage.get("output_tokens") or 0)
            error = None  # an earlier "error" event was only a retry
        elif kind == "turn.failed":
            error = str((event.get("error") or {}).get("message") or "Codex reported a failed turn.")
        elif kind == "error":
            error = str(event.get("message") or "Codex reported an error.")
    return answer, error, tokens_in, tokens_out


def _explain(error: str) -> str:
    try:  # the service sends its errors as JSON text
        error = str(json.loads(error)["error"]["message"])
    except (ValueError, KeyError, TypeError):
        pass
    text = redact_text(" ".join(error.split()), 500)
    if "usage limit" in text.lower() or "rate limit" in text.lower():
        return f"Your ChatGPT plan reached its Codex limit. {text}"
    return text


async def ask_codex(
    prompt: str,
    *,
    model: str = "",
    effort: str = "",
    settings: Settings | None = None,
    installation: CodexInstallation | None = None,
    keep_going: KeepGoing | None = None,
) -> CodexAnswer:
    """One question, one answer. Never raises for a Codex problem: the answer carries the error."""
    settings = settings or get_settings()
    info: CodexInstallation = installation if installation else await asyncio.to_thread(cached_codex)
    if not info.ready:
        return CodexAnswer(False, model, error=" ".join(info.problems) or "Codex is not ready.")
    effort = effort or settings.second_opinion_effort
    if effort not in EFFORTS:
        return CodexAnswer(False, model, error=f"Unknown effort '{effort[:20]}'. Use one of: {', '.join(EFFORTS)}.")
    try:
        model = choose_model(model, info, settings)
    except ValueError as exc:
        return CodexAnswer(False, model, error=str(exc))

    folder = Path(tempfile.mkdtemp(prefix="agent-fleet-codex-"))
    try:
        proc = await process.start(build_codex_args(info, model, effort), cwd=folder, env=codex_env())
        talk = asyncio.create_task(proc.communicate(prompt.encode("utf-8")))
        started = time.monotonic()
        try:
            while not (await asyncio.wait({talk}, timeout=_POLL_SECONDS))[0]:
                if time.monotonic() - started > settings.second_opinion_timeout_seconds:
                    limit = settings.second_opinion_timeout_seconds
                    return CodexAnswer(False, model, error=f"Codex did not finish within {limit} seconds.")
                if keep_going is not None and not await keep_going():
                    return CodexAnswer(False, model, error="Stopped with the run.", cancelled=True)
            out, err = talk.result()
        finally:
            if not talk.done():
                await asyncio.shield(process.kill_tree(proc))
                talk.cancel()
    except OSError as exc:
        return CodexAnswer(False, model, error=f"Codex could not start: {exc.strerror or exc}")
    finally:
        shutil.rmtree(folder, ignore_errors=True)

    answer, error, tokens_in, tokens_out = read_events(out.decode("utf-8", "replace"))
    if error is None and (proc.returncode != 0 or not answer.strip()):
        tail = err.decode("utf-8", "replace").strip()[-400:]
        error = f"Codex ended with exit code {proc.returncode} and no answer. {tail}"
    return CodexAnswer(
        ok=error is None,
        model=model,
        text=redact_text(answer.strip(), _ANSWER_CHARS) if error is None else "",
        error=_explain(error) if error else None,
        input_tokens=tokens_in,
        output_tokens=tokens_out,
    )
