"""Claude Code: chats, runs, limits and tokens. A second account is a second sign-in folder (CLAUDE_CONFIG_DIR)."""

import json
import re
import subprocess
from datetime import UTC, datetime, timedelta
from typing import Any

from ..core.config import get_settings
from ..providers.claude_cli import API_CREDENTIAL_ENV, find_executable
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

PLANS = {
    "pro": "Pro",
    "max": "Max",
    "max_5x": "Max 5x",
    "max_20x": "Max 20x",
    "team": "Team",
    "enterprise": "Enterprise",
}
MODELS = [
    {"id": "opus", "label": "Opus"},
    {"id": "sonnet", "label": "Sonnet"},
    {"id": "haiku", "label": "Haiku"},
    {"id": "fable", "label": "Fable"},
]
READ_TOOLS = ["Read", "Grep", "Glob"]
WEB_TOOLS = ["WebSearch", "WebFetch"]
EDIT_TOOLS = ["Edit", "Write", "Bash"]
# These leave the computer or cannot be undone, so the automatic mode does not get them either.
NEVER = [
    "Bash(git push:*)",
    "Bash(gh pr merge:*)",
    "Bash(gh release:*)",
    "Bash(npm publish:*)",
    "Bash(git reset --hard:*)",
    "Bash(git clean:*)",
]
_LINE = re.compile(
    r"^Current (session|week)(?: \(([^)]+)\))?: (\d+(?:\.\d+)?)% used(?:.*?resets ([^\n(]+))?", re.MULTILINE
)
_TIME_FORMS = ("%b %d, %Y, %I:%M%p", "%b %d, %Y, %I%p", "%b %d, %I:%M%p", "%b %d, %I%p", "%I:%M%p", "%I%p")
CHAT_WORDS = (
    "You answer in a chat of Agent Fleet. The user cannot answer a prompt in the middle of your work. "
    "If the folder has a CLAUDE.md or AGENTS.md file and the task concerns the project, read it first. "
    "When a command is refused, say which one and why you need it."
)


def parse_reset(text: str, now: datetime | None = None) -> str | None:
    """ "Jan 1, 2027, 1:40am" (the time of this computer) as an ISO time. None when the form is not known."""
    text = " ".join(text.replace(" at ", ", ").split()).strip(" ,·")
    now = now or datetime.now().astimezone()
    for form in _TIME_FORMS:
        try:
            # A year in the text prevents the wrong reading of "Feb 29".
            has_year, has_day = "%Y" in form, "%d" in form
            value = datetime.strptime(text if has_year else f"{now.year} {text}", form if has_year else f"%Y {form}")
        except ValueError:
            continue
        value = value.replace(tzinfo=now.tzinfo)
        if not has_day:
            value = value.replace(month=now.month, day=now.day)
            if value < now:
                value += timedelta(days=1)
        elif not has_year and value < now - timedelta(days=60):
            value = value.replace(year=now.year + 1)
        return value.astimezone(UTC).isoformat()
    return None


def parse_usage(text: str) -> list[LimitWindow]:
    windows = []
    for kind, of, used, resets in _LINE.findall(text):
        five = kind == "session"
        whole = five or not of or of.lower().startswith("all")
        windows.append(
            LimitWindow(
                key="five_hour" if five else "seven_day" if whole else f"seven_day_{of.lower().replace(' ', '_')}",
                label="5 hours" if five else "Week" if whole else f"Week, {of}",
                used_pct=float(used),
                minutes=300 if five else 10_080,
                resets_at=parse_reset(resets) if resets else None,
                main=whole,
            )
        )
    return windows


class ClaudeReader(EventReader):
    """Claude Code `--output-format stream-json --include-partial-messages`."""

    def __init__(self) -> None:
        self.usage: dict[str, tuple[int, int]] = {}
        self.limited = False

    def _tokens(self) -> SessionEvent:
        return SessionEvent(
            "usage",
            input_tokens=sum(i for i, _ in self.usage.values()),
            output_tokens=sum(o for _, o in self.usage.values()),
        )

    def feed(self, message: dict[str, Any]) -> list[SessionEvent]:
        kind = message.get("type")
        out: list[SessionEvent] = []
        if kind == "system" and message.get("subtype") == "init" and message.get("session_id"):
            return [SessionEvent("session", text=str(message["session_id"]))]
        if kind == "stream_event":
            event = message.get("event") or {}
            delta = event.get("delta") or {}
            if event.get("type") == "content_block_delta" and delta.get("type") == "text_delta":
                return [SessionEvent("delta", text=str(delta.get("text") or ""))]
            return []
        if kind == "rate_limit_event":
            info = message.get("rate_limit_info") or {}
            return [SessionEvent("limit", status=str(info.get("status") or ""), data=info)]
        if kind == "assistant":
            body = message.get("message") or {}
            if message.get("error") == "rate_limit":
                self.limited = True
            usage = body.get("usage") or {}
            read = sum(
                number(usage.get(k)) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
            )
            key = str(body.get("id") or len(self.usage))
            before = self.usage.get(key, (0, 0))
            self.usage[key] = (max(before[0], read), max(before[1], number(usage.get("output_tokens"))))
            for block in body.get("content") or []:
                if block.get("type") == "text" and str(block.get("text") or "").strip():
                    out.append(SessionEvent("text", text=short(block["text"], TEXT_CHARS)))
                elif block.get("type") == "tool_use":
                    given = block.get("input") or {}
                    path = str(given.get("file_path") or given.get("notebook_path") or "")
                    detail = path or given.get("command") or given.get("pattern") or given.get("query")
                    out.append(
                        SessionEvent(
                            "tool",
                            tool=str(block.get("name") or "tool"),
                            detail=short(detail or given.get("url") or given.get("description") or ""),
                            call_id=str(block.get("id") or ""),
                            status="running",
                            path=path if block.get("name") in ("Edit", "Write", "MultiEdit", "NotebookEdit") else "",
                        )
                    )
            return [*out, self._tokens()]
        if kind == "user":
            content = (message.get("message") or {}).get("content")
            for block in content if isinstance(content, list) else []:
                if isinstance(block, dict) and block.get("type") == "tool_result":
                    out.append(
                        SessionEvent(
                            "tool",
                            call_id=str(block.get("tool_use_id") or ""),
                            status="failed" if block.get("is_error") else "done",
                        )
                    )
            return out
        if kind == "result":
            for denied in message.get("permission_denials") or []:
                given = denied.get("tool_input") or {}
                command = str(given.get("command") or given.get("file_path") or given.get("url") or "")
                tool = str(denied.get("tool_name") or "tool")
                out.append(SessionEvent("denied", tool=tool, detail=short(command), call_id=allow_rule(tool, given)))
            usage = message.get("usage") or {}
            total = sum(
                number(usage.get(k)) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
            )
            if total:
                out.append(SessionEvent("usage", input_tokens=total, output_tokens=number(usage.get("output_tokens"))))
            text = message.get("result") if isinstance(message.get("result"), str) else ""
            if message.get("is_error") or message.get("subtype") != "success":
                status = "limit" if self.limited or looks_like_limit(text or "") else ""
                fallback = f"Claude Code ended with '{message.get('subtype')}'."
                out.append(SessionEvent("error", text=short(text or fallback), status=status))
            else:
                out.append(SessionEvent("final", text=short(text or "", TEXT_CHARS)))
        return out


def allow_rule(tool: str, given: dict[str, Any]) -> str:
    """The narrowest rule that allows exactly this refused call the next time."""
    if tool == "Bash" and given.get("command"):
        return f"Bash({given['command']})"
    return tool


class ClaudeEngine(Engine):
    id = "claude"
    name = "Claude Code"
    brand = "Claude"
    home_env = "CLAUDE_CONFIG_DIR"
    usual_home = ".claude"
    marker = ".claude.json"
    many_accounts = True
    can_allow = True
    can_plan = True
    reports_limits = True
    strip_env = (*API_CREDENTIAL_ENV, "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_DANGEROUSLY_SKIP_PERMISSIONS")
    install_hint = "Install Claude Code: https://code.claude.com/docs/en/setup"
    sign_in_hint = "claude auth login"

    def find(self) -> str | None:
        return find_executable()

    def env(self, account: AccountRef) -> dict[str, str]:
        env = super().env(account)
        # A session inside another Claude Code session would inherit that session's own variables.
        for name in ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID"):
            env.pop(name, None)
        return env

    def sign_in_args(self) -> list[str] | None:
        return ["auth", "login"]

    def check(self, account: AccountRef) -> EngineCheck:
        exe = self.find()
        if exe is None:
            return EngineCheck(installed=False, problem=self.install_hint)
        timeout = get_settings().claude_detect_timeout_seconds
        info = EngineCheck(installed=True, executable=exe, models=list(MODELS))
        try:
            version = run_tool([exe, "--version"], env=self.env(account), timeout=timeout).stdout
            info.version = version.split()[0][:40] if version.split() else None
            said = run_tool([exe, "auth", "status", "--json"], env=self.env(account), timeout=timeout).stdout
            data = json.loads(said or "{}")
        except subprocess.TimeoutExpired:
            info.problem = "Claude Code did not answer in time."
            return info
        except (OSError, ValueError) as exc:
            info.problem = f"Claude Code could not be checked: {short(str(exc), 200)}"
            return info
        info.signed_in = bool(data.get("loggedIn"))
        plan = str(data.get("planTier") or data.get("subscriptionType") or "").lower()
        info.plan = PLANS.get(plan, plan.title() or None)
        info.email = data.get("email") if isinstance(data.get("email"), str) else None
        return info

    def limits(self, account: AccountRef) -> Limits:
        exe = self.find()
        if exe is None:
            return Limits(problem=self.install_hint)
        # "/usage" is answered by Claude Code itself: no model call, no tokens. Without the user's settings,
        # because their plugins and hooks are not needed here.
        args = [exe, "-p", "/usage", "--output-format", "json", "--strict-mcp-config", "--no-session-persistence"]
        args += ["--setting-sources", "", "--model", "haiku"]
        try:
            done = run_tool(args, env=self.env(account), timeout=60)
            data = json.loads(done.stdout or "{}")
        except subprocess.TimeoutExpired:
            return Limits(problem="Claude Code did not say its limits in time.")
        except (OSError, ValueError):
            return Limits(problem="Claude Code did not say its limits.")
        windows = parse_usage(str(data.get("result") or ""))
        return Limits(windows=windows, problem=None if windows else "Claude Code did not say its limits.")

    def launch(self, account: AccountRef, request: SessionRequest) -> Launch:
        exe = self.find()
        if exe is None:
            raise OSError(self.install_hint)
        web = WEB_TOOLS if request.web else []
        args = [exe, "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages"]
        args += ["--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands"]
        args += ["--append-system-prompt", CHAT_WORDS]
        if request.model:
            args += ["--model", request.model]
        if request.effort:
            args += ["--effort", request.effort]
        if request.session_id:
            args += ["--resume", request.session_id]
        if request.mode == Mode.READ:
            tools = [*READ_TOOLS, *web]
            args += ["--tools", ",".join(tools), "--permission-mode", "dontAsk", "--allowedTools", ",".join(tools)]
        else:
            args += ["--tools", ",".join([*READ_TOOLS, *EDIT_TOOLS, *web])]
            args += ["--permission-mode", "auto" if request.mode == Mode.AUTO else "acceptEdits"]
            commands = [f"Bash({p})" for p in get_settings().edit_bash_patterns]
            args += ["--allowedTools", *READ_TOOLS, *web, *commands, *request.allow]
            args += ["--disallowedTools", *NEVER]
        return Launch(args, request.prompt, self.env(account))

    def reader(self) -> EventReader:
        return ClaudeReader()
