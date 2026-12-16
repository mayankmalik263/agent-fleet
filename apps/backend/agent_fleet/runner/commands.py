"""Decide what happens to a tool call in a local coding run: allow it, ask the user, or deny it.

Claude Code sends every tool call that its own rules do not already allow to the Agent Fleet MCP tool
approve_tool_use (--permission-prompt-tool). That tool calls decide_tool_use() below:

- allow: the call runs at once.
- ask:   the call waits for the user's answer in the dashboard (Allow or Deny).
- deny:  the call is refused at once.

The rules come from the user's decisions (docs/plans/2026-12-16-local-coding-mode.md):
- Read-only Git runs. Git commands that change something ask. git push, git reset --hard and git clean
  are denied.
- Install, build, test and run commands of the common tools run. A package.json script that changed
  during the run asks first (an agent could put any command into a script).
- curl that only reads a public page runs, limited to 50 MB. curl that sends data, saves outside the
  project, or calls a local or private address asks.
- Delete commands ask. sudo, format, shutdown and similar commands are denied.
- Anything else asks.

This is a safety net, not a sandbox: a test or a script can still run any code that an agent wrote.
"""

import ipaddress
import json
import os
import re
import shlex
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlsplit

Action = Literal["allow", "ask", "deny"]
_RANK = {"allow": 0, "ask": 1, "deny": 2}

CURL_MAX_BYTES = 50 * 1024 * 1024
CURL_LIMIT_FLAG = f"--max-filesize {CURL_MAX_BYTES}"

DENY_PROGRAMS = {
    "sudo",
    "su",
    "doas",
    "format",
    "shutdown",
    "reboot",
    "halt",
    "poweroff",
    "chmod",
    "chown",
    "chgrp",
    "mkfs",
    "diskpart",
    "bcdedit",
    "reg",
    "regedit",
    "takeown",
    "icacls",
    "cacls",
}
DELETE_PROGRAMS = {"rm", "rmdir", "del", "erase", "rd", "unlink", "shred", "remove-item", "trash"}
# Programs that only read, print or inspect. Reading outside the project is allowed: sending data out
# needs a network command that asks.
READ_PROGRAMS = {
    "ls",
    "dir",
    "cat",
    "type",
    "head",
    "tail",
    "less",
    "more",
    "wc",
    "pwd",
    "echo",
    "printf",
    "which",
    "where",
    "whoami",
    "hostname",
    "date",
    "tree",
    "sort",
    "uniq",
    "diff",
    "cmp",
    "file",
    "stat",
    "du",
    "df",
    "grep",
    "egrep",
    "fgrep",
    "rg",
    "awk",
    "jq",
    "cut",
    "tr",
    "basename",
    "dirname",
    "realpath",
    "readlink",
    "true",
    "false",
    "test",
    "[",
    "sleep",
    "cd",
    "env",
    "printenv",
    "uname",
    "column",
    "nl",
    "od",
    "xxd",
    "sha256sum",
    "md5sum",
    "base64",
}
# Programs that write files: allowed when every path argument stays inside the project.
WRITE_PROGRAMS = {"mkdir", "touch", "cp", "mv", "tee", "sed"}
# Language tools, test runners and build tools (install, build, test and run).
DEV_PROGRAMS = {
    "python",
    "python3",
    "py",
    "pip",
    "pip3",
    "uv",
    "uvx",
    "pytest",
    "poetry",
    "pipenv",
    "ruff",
    "mypy",
    "black",
    "flake8",
    "isort",
    "pre-commit",
    "node",
    "npx",
    "bunx",
    "pnpx",
    "deno",
    "tsc",
    "tsx",
    "ts-node",
    "vite",
    "vitest",
    "jest",
    "eslint",
    "prettier",
    "next",
    "playwright",
    "cargo",
    "rustc",
    "go",
    "dotnet",
    "java",
    "javac",
    "mvn",
    "gradle",
    "make",
    "cmake",
}
PACKAGE_MANAGERS = {"npm", "pnpm", "yarn", "bun"}
PM_SAFE_SUBCOMMANDS = {
    "install",
    "i",
    "ci",
    "add",
    "remove",
    "rm",
    "uninstall",
    "un",
    "update",
    "up",
    "upgrade",
    "outdated",
    "list",
    "ls",
    "ll",
    "la",
    "why",
    "audit",
    "init",
    "create",
    "dlx",
    "exec",
    "x",
    "dedupe",
    "prune",
    "rebuild",
    "fetch",
    "import",
    "view",
    "info",
    "show",
    "pack",
    "store",
    "help",
    "version",
    "-v",
    "--version",
    "cache",
    "bin",
    "root",
    "prefix",
}
PM_SCRIPT_SUBCOMMANDS = {"run", "run-script", "test", "t", "start", "restart", "stop", "tst"}
PM_ASK_SUBCOMMANDS = {
    "publish",
    "unpublish",
    "login",
    "logout",
    "adduser",
    "token",
    "owner",
    "access",
    "deprecate",
    "dist-tag",
    "config",
    "set",
    "link",
}
PUBLISH_WORDS = {"publish", "push", "upload", "deploy", "login"}
WRAPPERS = {"timeout", "time", "nohup", "nice"}
NESTED_SHELLS = {"bash", "sh", "zsh", "cmd", "powershell", "pwsh", "eval", "exec", "source", ".", "xargs", "start"}

GIT_READ = {
    "status",
    "diff",
    "log",
    "show",
    "rev-parse",
    "ls-files",
    "ls-tree",
    "blame",
    "describe",
    "shortlog",
    "grep",
    "cat-file",
    "reflog",
    "version",
    "help",
    "--version",
}
GIT_DENY = {"push", "clean"}


@dataclass
class Decision:
    action: Action
    reason: str
    command: str | None = None  # the command to run (curl gets a size limit)
    reasons: list[str] = field(default_factory=list)


def _worse(a: Decision, b: Decision) -> Decision:
    return b if _RANK[b.action] > _RANK[a.action] else a


# ---------------------------------------------------------------------- paths
def _to_path(token: str, curdir: Path) -> Path:
    text = token.strip().strip('"').strip("'")
    # Git Bash style /c/Users/... -> C:/Users/...
    match = re.match(r"^/([a-zA-Z])(/|$)(.*)$", text)
    if os.name == "nt" and match:
        text = f"{match.group(1).upper()}:/{match.group(3)}"
    path = Path(os.path.expanduser(text))
    if not path.is_absolute():
        path = curdir / path
    try:
        return path.resolve(strict=False)
    except OSError:
        return path


def is_inside(token: str, curdir: Path, root: Path) -> bool:
    if token in ("/dev/null", "nul", "NUL", "-"):
        return True
    path = _to_path(token, curdir)
    root = root.resolve()
    return path == root or path.is_relative_to(root)


# ---------------------------------------------------------------------- parsing
def split_segments(command: str) -> list[list[str]] | None:
    """Split a shell command into simple commands (token lists). None when it cannot be parsed safely."""
    # A new line separates commands like ";" does. Backslashes become slashes: Windows paths, and no escapes.
    text = command.replace("\r\n", "\n").replace("\n", " ; ").replace("\\", "/")
    lexer = shlex.shlex(text, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    lexer.commenters = ""
    try:
        tokens = list(lexer)
    except ValueError:
        return None
    segments: list[list[str]] = [[]]
    for token in tokens:
        if token in ("&&", "||", ";", "|", "&", ";;", "|&", "\n", "(", ")"):
            segments.append([])
        else:
            segments[-1].append(token)
    return [s for s in segments if s]


def _program(tokens: list[str]) -> tuple[str, list[str]]:
    """Skip leading VAR=value assignments. Returns (program name, arguments)."""
    index = 0
    while index < len(tokens) and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", tokens[index]):
        index += 1
    if index >= len(tokens):
        return "", []
    name = tokens[index].replace("\\", "/").rsplit("/", 1)[-1].lower()
    for suffix in (".exe", ".cmd", ".bat", ".ps1"):
        if name.endswith(suffix):
            name = name[: -len(suffix)]
    return name, tokens[index + 1 :]


def _redirections(args: list[str]) -> tuple[list[str], list[str]]:
    """Split arguments into (plain arguments, output redirection targets)."""
    plain: list[str] = []
    targets: list[str] = []
    skip_next = False
    for i, token in enumerate(args):
        if skip_next:
            skip_next = False
            continue
        if token in (">", ">>", ">|", "&>", "&>>"):
            if i + 1 < len(args):
                targets.append(args[i + 1])
            skip_next = True
            continue
        if token in (">&", "<", "<&"):
            skip_next = True  # a file descriptor or an input file
            continue
        if token.isdigit() and i + 1 < len(args) and args[i + 1] in (">", ">>", ">&"):
            continue  # "2>" style descriptor number
        plain.append(token)
    return plain, targets


# ---------------------------------------------------------------------- curl
_PRIVATE_SUFFIXES = (".localhost", ".local", ".internal", ".lan", ".home", ".corp")


def private_host(host: str) -> bool:
    host = host.strip("[]").lower()
    if not host or host == "localhost" or host.endswith(_PRIVATE_SUFFIXES):
        return True
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    return not address.is_global


def _curl(args: list[str], curdir: Path, root: Path) -> Decision:
    data_flags = {
        "-d",
        "--data",
        "--data-raw",
        "--data-binary",
        "--data-urlencode",
        "--data-ascii",
        "-F",
        "--form",
        "--form-string",
        "-T",
        "--upload-file",
        "--json",
    }
    value_flags = {
        "-o",
        "--output",
        "-X",
        "--request",
        "-H",
        "--header",
        "-A",
        "--user-agent",
        "-e",
        "--referer",
        "-u",
        "--user",
        "-b",
        "--cookie",
        "-c",
        "--cookie-jar",
        "--output-dir",
        "-m",
        "--max-time",
        "--connect-timeout",
        "-w",
        "--write-out",
        "--retry",
        "-r",
        "--range",
        "--max-filesize",
        "-x",
        "--proxy",
        "--url",
        "-K",
        "--config",
        "-D",
        "--dump-header",
        "--resolve",
        "--connect-to",
    }
    outputs: list[str] = []
    urls: list[str] = []
    remote_name = False
    i = 0
    while i < len(args):
        token = args[i]
        value = args[i + 1] if i + 1 < len(args) else ""
        if token in data_flags or token.startswith(("--data", "--form", "--json", "--upload-file")):
            return Decision("ask", "curl sends data to a server")
        if token in ("-K", "--config"):
            return Decision("ask", "curl reads its options from a file")
        if token in ("--resolve", "--connect-to", "-x", "--proxy"):
            return Decision("ask", "curl changes where the request goes")
        if token in ("-X", "--request"):
            if value.upper() not in ("GET", "HEAD"):
                return Decision("ask", f"curl sends a {value.upper() or 'non-GET'} request")
            i += 2
            continue
        if token in ("-o", "--output", "--output-dir", "-c", "--cookie-jar", "-D", "--dump-header"):
            outputs.append(value)
            i += 2
            continue
        if token == "--url":  # noqa: S105 (a curl option, not a password)
            urls.append(value)
            i += 2
            continue
        if token in ("-O", "--remote-name", "--remote-name-all", "-J", "--remote-header-name"):
            remote_name = True
            i += 1
            continue
        if token in value_flags or (token.startswith("--") and "=" not in token and token in value_flags):
            i += 2
            continue
        if token.startswith("-") and not token.startswith("--") and len(token) > 2:
            # A cluster of short flags, for example -sSLo file.
            letters = token[1:]
            if any(ch in letters for ch in "dFT"):
                return Decision("ask", "curl sends data to a server")
            if "O" in letters:
                remote_name = True
            last = letters[-1]
            if last in "oX":
                if last == "o":
                    outputs.append(value)
                elif value.upper() not in ("GET", "HEAD"):
                    return Decision("ask", f"curl sends a {value.upper()} request")
                i += 2
                continue
            i += 1
            continue
        if token.startswith("-"):
            i += 1
            continue
        urls.append(token)
        i += 1
    if not urls:
        return Decision("ask", "curl without a clear address")
    for url in urls:
        parts = urlsplit(url if "://" in url else f"http://{url}")
        if parts.scheme.lower() not in ("http", "https"):
            return Decision("ask", f"curl uses the {parts.scheme} scheme")
        if private_host(parts.hostname or ""):
            return Decision("ask", "curl calls a local or private network address")
    for target in outputs:
        if target and not is_inside(target, curdir, root):
            return Decision("ask", "curl saves a file outside the project folder")
    if remote_name and not is_inside(".", curdir, root):
        return Decision("ask", "curl saves a file outside the project folder")
    return Decision("allow", "curl reads a public address (limited to 50 MB)")


# ---------------------------------------------------------------------- package scripts
def _nearest_package_json(curdir: Path, root: Path) -> Path | None:
    folder = curdir.resolve()
    root = root.resolve()
    while True:
        candidate = folder / "package.json"
        if candidate.is_file():
            return candidate
        if folder == root or folder.parent == folder or not folder.is_relative_to(root):
            return None
        folder = folder.parent


def read_scripts(package_json: Path) -> dict[str, str]:
    try:
        data = json.loads(package_json.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    scripts = data.get("scripts") if isinstance(data, dict) else None
    return {str(k): str(v) for k, v in scripts.items()} if isinstance(scripts, dict) else {}


def scripts_snapshot(root: Path, max_files: int = 50) -> dict[str, dict[str, str]]:
    """package.json scripts in the project when the build starts: {relative folder: {name: command}}."""
    root = root.resolve()
    found: dict[str, dict[str, str]] = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in ("node_modules", ".git", ".venv", "dist", "build", ".next")]
        if Path(dirpath).relative_to(root).parts.__len__() > 4:
            dirnames[:] = []
        if "package.json" in filenames:
            rel = Path(dirpath).relative_to(root).as_posix()
            found[rel] = read_scripts(Path(dirpath) / "package.json")
            if len(found) >= max_files:
                break
    return found


def _script_check(name: str, curdir: Path, root: Path, snapshot: dict[str, dict[str, str]] | None) -> Decision:
    if snapshot is None:
        return Decision("allow", "runs a project script")
    package_json = _nearest_package_json(curdir, root)
    if package_json is None:
        return Decision("allow", "runs a project script")
    current = read_scripts(package_json)
    if name not in current:
        return Decision("allow", "runs a tool of the project")
    rel = package_json.parent.resolve().relative_to(root.resolve()).as_posix()
    before = snapshot.get(rel, {})
    if before.get(name) != current[name]:
        return Decision("ask", f"the script '{name}' in package.json was changed during this run")
    return Decision("allow", f"runs the project script '{name}'")


def _package_manager(
    program: str, args: list[str], curdir: Path, root: Path, snapshot: dict[str, dict[str, str]] | None
) -> Decision:
    positional = [a for a in args if not a.startswith("-")]
    if not positional:
        if program in ("yarn", "bun") and not args:
            return Decision("allow", "installs dependencies")
        return Decision("allow", f"{program} {' '.join(args)}".strip())
    sub = positional[0].lower()
    if sub in PM_ASK_SUBCOMMANDS:
        return Decision("ask", f"{program} {sub} changes your account, settings or publishes a package")
    if sub in PM_SCRIPT_SUBCOMMANDS:
        if sub in ("run", "run-script"):
            if len(positional) < 2:
                return Decision("allow", "lists the project scripts")
            name = positional[1]
        else:
            name = {"t": "test", "tst": "test"}.get(sub, sub)
        return _script_check(name, curdir, root, snapshot)
    if sub in PM_SAFE_SUBCOMMANDS:
        return Decision("allow", f"{program} {sub}")
    # pnpm build, yarn dev, bun lint: a script name (or a tool from node_modules/.bin).
    return _script_check(sub, curdir, root, snapshot)


# ---------------------------------------------------------------------- git
def _git(args: list[str], curdir: Path, root: Path) -> Decision:
    rest = list(args)
    while rest and rest[0].startswith("-"):
        flag = rest.pop(0)
        if flag in ("-C", "-c", "--git-dir", "--work-tree") and rest:
            value = rest.pop(0)
            if flag in ("-C", "--git-dir", "--work-tree") and not is_inside(value, curdir, root):
                return Decision("ask", "Git command for a folder outside the project")
    if not rest:
        return Decision("allow", "git")
    sub, sub_args = rest[0].lower(), rest[1:]
    if sub in GIT_DENY:
        return Decision("deny", f"git {sub} is blocked in Agent Fleet runs")
    if sub == "reset" and "--hard" in sub_args:
        return Decision("deny", "git reset --hard is blocked in Agent Fleet runs")
    if sub in ("diff", "log", "show") and any(a.startswith("--output") for a in sub_args):
        return Decision("ask", f"git {sub} writes its output to a file")
    if sub in GIT_READ:
        return Decision("allow", f"git {sub} only reads")
    if sub == "branch" and all(a in ("--show-current", "--list", "-a", "-v", "-vv", "-r", "--all") for a in sub_args):
        return Decision("allow", "git branch only lists branches")
    if sub == "stash" and sub_args[:1] in (["list"], ["show"]):
        return Decision("allow", "git stash only lists")
    if sub == "remote" and all(a in ("-v", "--verbose", "show", "get-url") or not a.startswith("-") for a in sub_args):
        if not sub_args or sub_args[0] in ("-v", "--verbose", "show", "get-url"):
            return Decision("allow", "git remote only reads")
    if sub == "config" and sub_args[:1] in (["--get"], ["--list"], ["-l"], ["--get-all"]):
        return Decision("allow", "git config only reads")
    return Decision("ask", f"git {sub} changes the repository")


# ---------------------------------------------------------------------- one simple command
# Shell structure words. The command after one of them is decided like any other command; "case" is not
# here (its patterns end with ")"), so it asks as an unknown command.
SHELL_KEYWORDS = {"do", "done", "then", "else", "elif", "fi", "if", "while", "until", "!", "{", "}"}
LOOP_HEADS = {"for", "select"}
FLOW_WORDS = {"break", "continue", ":", "exit", "return"}


def _segment(
    tokens: list[str], curdir: Path, root: Path, snapshot: dict[str, dict[str, str]] | None
) -> tuple[Decision, Path]:
    """Decide one simple command. Returns the decision and the folder for the next command (cd)."""
    program, raw_args = _program(tokens)
    args, outputs = _redirections(raw_args)
    for target in outputs:
        if not is_inside(target, curdir, root):
            return Decision("ask", "writes a file outside the project folder"), curdir
    if not program:
        return Decision("allow", "sets a variable"), curdir
    if program in FLOW_WORDS:
        return Decision("allow", f"shell word {program}"), curdir
    if program in LOOP_HEADS:
        # "for x in a b c": the loop only names its values (command substitution asks before this point).
        return Decision("allow", "starts a loop"), curdir
    if program in SHELL_KEYWORDS:
        # "do cmd", "then cmd", "while cmd", "if cmd", "! cmd": decide the command after the keyword.
        rest = tokens[len(tokens) - len(raw_args) :]
        return _segment(rest, curdir, root, snapshot) if rest else (Decision("allow", f"shell word {program}"), curdir)
    if program in WRAPPERS:
        rest = [a for a in args if not re.match(r"^(-\S+|\d+[smhd]?)$", a)]
        return _segment(rest, curdir, root, snapshot) if rest else (Decision("allow", program), curdir)
    if program == "cd":
        target = args[0] if args else str(Path.home())
        return Decision("allow", "changes the folder"), _to_path(target, curdir)
    if program in DENY_PROGRAMS:
        return Decision("deny", f"{program} is blocked in Agent Fleet runs"), curdir
    if program in DELETE_PROGRAMS:
        return Decision("ask", "deletes files or folders"), curdir
    if program in NESTED_SHELLS:
        return Decision("ask", f"{program} runs other commands that Agent Fleet cannot check"), curdir
    if program == "find":
        if any(a in ("-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fls") for a in args):
            return Decision("ask", "find deletes files or runs other commands"), curdir
        return Decision("allow", "find only lists files"), curdir
    if program == "git":
        return _git(args, curdir, root), curdir
    if program == "curl":
        return _curl(args, curdir, root), curdir
    if program in ("wget", "invoke-webrequest", "iwr", "invoke-restmethod", "irm", "scp", "rsync", "ftp", "sftp"):
        return Decision("ask", f"{program} transfers files over the network"), curdir
    if program in ("ssh", "nc", "ncat", "telnet"):
        return Decision("ask", f"{program} opens a network connection"), curdir
    if program in ("kill", "pkill", "killall", "taskkill"):
        return Decision("ask", "stops other programs"), curdir
    if program in ("ln", "mklink"):
        return Decision("ask", "creates a link"), curdir
    if program in READ_PROGRAMS:
        return Decision("allow", f"{program} only reads"), curdir
    if program in WRITE_PROGRAMS:
        if program == "sed" and not any(a == "-i" or a.startswith(("-i", "--in-place")) for a in args):
            return Decision("allow", "sed only prints"), curdir
        paths = [a for a in args if not a.startswith("-")]
        if program == "sed":
            paths = paths[1:]  # the first one is the script
        for path in paths:
            if not is_inside(path, curdir, root):
                return Decision("ask", f"{program} writes outside the project folder"), curdir
        return Decision("allow", f"{program} inside the project folder"), curdir
    if program in PACKAGE_MANAGERS or program in DEV_PROGRAMS:
        resolved_root = root.resolve()
        if not (curdir == resolved_root or curdir.is_relative_to(resolved_root)):
            # Build, test and run tools run code: only the project's own code runs without asking.
            return Decision("ask", f"{program} runs in a folder outside the project"), curdir
    if program in PACKAGE_MANAGERS:
        return _package_manager(program, args, curdir, root, snapshot), curdir
    if program in DEV_PROGRAMS:
        words = {a.lower() for a in args if not a.startswith("-")}
        if words & PUBLISH_WORDS:
            return Decision("ask", f"{program} may publish, upload or log in"), curdir
        return Decision("allow", f"{program} (install, build, test or run)"), curdir
    return Decision("ask", f"{program} is not on the list of known commands"), curdir


def decide_command(
    command: str, root: Path, snapshot: dict[str, dict[str, str]] | None = None, curdir: Path | None = None
) -> Decision:
    """Decide a whole shell command (all its parts). The strictest part wins."""
    text = command.strip()
    if not text:
        return Decision("allow", "empty command", command)
    if "<<" in text:
        return Decision("ask", "the command contains a here-document (text that Agent Fleet cannot check)")
    if "$(" in text or "`" in text or "<(" in text or ">(" in text:
        return Decision("ask", "the command runs other commands inside it, which Agent Fleet cannot check")
    segments = split_segments(text)
    if segments is None:
        return Decision("ask", "the command could not be read safely")
    folder = (curdir or root).resolve()
    result = Decision("allow", "")
    reasons: list[str] = []
    for tokens in segments:
        decision, folder = _segment(tokens, folder, root, snapshot)
        reasons.append(decision.reason)
        if _RANK[decision.action] > _RANK[result.action] or not result.reason:
            result = Decision(decision.action, decision.reason)
    result.reasons = reasons
    if result.action == "allow" and re.search(r"(^|[\s;&|(])curl(\s|$)", text) and "--max-filesize" not in text:
        result.command = re.sub(r"(^|[\s;&|(])curl(?=\s|$)", rf"\1curl {CURL_LIMIT_FLAG}", text)
    else:
        result.command = text
    return result


# ---------------------------------------------------------------------- any tool
EDIT_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit"}
READ_TOOLS = {"Read", "Grep", "Glob", "LS"}


def decide_tool_use(
    tool_name: str,
    tool_input: dict[str, Any],
    root: Path,
    snapshot: dict[str, dict[str, str]] | None = None,
    extra_read_dirs: list[Path] | None = None,
) -> Decision:
    """Decide one tool call that Claude Code's own rules did not allow."""
    if tool_name.startswith("mcp__agent-fleet__approve"):
        return Decision("deny", "this is an internal Agent Fleet tool")
    if tool_name == "Bash":
        command = str(tool_input.get("command") or "")
        decision = decide_command(command, root, snapshot)
        return decision
    path_value = tool_input.get("file_path") or tool_input.get("notebook_path") or tool_input.get("path")
    if tool_name in EDIT_TOOLS:
        if isinstance(path_value, str) and is_inside(path_value, root, root):
            # Inside the project, but Claude Code still asked (for example .git or .claude files).
            return Decision("ask", f"{tool_name} changes a protected file in the project")
        return Decision("ask", f"{tool_name} changes a file outside the project folder")
    if tool_name in READ_TOOLS:
        if not isinstance(path_value, str):
            return Decision("allow", f"{tool_name} inside the project")
        for folder in [root, *(extra_read_dirs or [])]:
            if is_inside(path_value, folder, folder):
                return Decision("allow", f"{tool_name} inside an allowed folder")
        return Decision("ask", f"{tool_name} reads a file outside the project folder")
    return Decision("ask", f"{tool_name} is not on the list of allowed tools")


def summarize_tool_use(tool_name: str, tool_input: dict[str, Any]) -> str:
    """One line for the dashboard: what the agent wants to do."""
    if tool_name == "Bash":
        return str(tool_input.get("command") or "")[:2_000]
    path_value = tool_input.get("file_path") or tool_input.get("notebook_path") or tool_input.get("path")
    if isinstance(path_value, str):
        return f"{tool_name}: {path_value}"[:2_000]
    return f"{tool_name}: {json.dumps(tool_input, ensure_ascii=False)[:500]}"
