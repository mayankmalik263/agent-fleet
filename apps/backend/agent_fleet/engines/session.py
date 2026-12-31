"""Run one session of any engine: start it, read its events, watch the time, and stop its whole process tree."""

import asyncio
import contextlib
import logging
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from ..core.redaction import redact_text
from ..runner import process
from ..runner.stream_parser import NdjsonParser, ParseIssue
from .base import AccountRef, Engine, SessionEvent, SessionRequest, looks_like_limit

log = logging.getLogger(__name__)

WATCH_SECONDS = 1.0
OnEvent = Callable[[SessionEvent], Awaitable[None]]
KeepGoing = Callable[[], Awaitable[bool]]


@dataclass
class SessionResult:
    ok: bool = False
    text: str = ""
    error: str | None = None
    session_id: str | None = None
    limited: bool = False  # the account has no room left
    stopped: bool = False
    timed_out: bool = False
    exit_code: int | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    denied: list[SessionEvent] = field(default_factory=list)


async def run_session(
    engine: Engine,
    account: AccountRef,
    request: SessionRequest,
    on_event: OnEvent,
    keep_going: KeepGoing,
    paused: Callable[[], float] | None = None,
) -> SessionResult:
    """Never raises for a problem of the tool: the result carries the error."""
    result = SessionResult(session_id=request.session_id)
    try:
        launch = await asyncio.to_thread(engine.launch, account, request)
        proc = await process.start(launch.args, cwd=request.cwd, env=launch.env)
    except OSError as exc:
        result.error = f"{engine.name} could not start: {exc.strerror or exc}"
        return result
    log.info("%s started (pid %s)", engine.name, proc.pid)
    reader = engine.reader()
    errors: deque[str] = deque(maxlen=40)
    ended = False
    texts: list[str] = []

    async def take(event: SessionEvent) -> None:
        nonlocal ended
        if event.kind == "session":
            result.session_id = event.text or result.session_id
        elif event.kind == "usage":
            result.input_tokens, result.output_tokens = event.input_tokens, event.output_tokens
        elif event.kind == "text":
            texts.append(event.text)
        elif event.kind == "denied":
            result.denied.append(event)
        elif event.kind == "limit" and event.status == "rejected":
            result.limited = True
        elif event.kind == "final":
            ended, result.ok, result.text = True, True, event.text or (texts[-1] if texts else "")
        elif event.kind == "error":
            ended, result.ok, result.error = True, False, event.text
            result.limited = result.limited or event.status == "limit"
        await on_event(event)

    async def write() -> None:
        assert proc.stdin
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            proc.stdin.write(launch.stdin.encode("utf-8"))
            await proc.stdin.drain()
        with contextlib.suppress(OSError):
            proc.stdin.close()

    async def read_out() -> None:
        assert proc.stdout
        parser = NdjsonParser()
        while True:
            chunk = await proc.stdout.read(65_536)
            for item in parser.feed(chunk) if chunk else parser.flush():
                if isinstance(item, ParseIssue):
                    continue
                for event in reader.feed(item):
                    await take(event)
            if not chunk:
                return

    async def read_err() -> None:
        assert proc.stderr
        rest = b""
        while chunk := await proc.stderr.read(65_536):
            *lines, rest = (rest + chunk).split(b"\n")
            rest = rest[-8_192:]
            errors.extend(redact_text(line.decode("utf-8", "replace").strip(), 400) for line in lines if line.strip())
        if rest.strip():
            errors.append(redact_text(rest.decode("utf-8", "replace").strip(), 400))

    work = asyncio.gather(write(), read_out(), read_err())
    started = time.monotonic()
    try:
        while True:
            done, _ = await asyncio.wait({work}, timeout=WATCH_SECONDS)
            if done:
                break
            waited = paused() if paused else 0.0
            if time.monotonic() - started - waited > request.timeout_seconds:
                result.timed_out = True
            elif not await keep_going():
                result.stopped = True
            if result.timed_out or result.stopped:
                await process.kill_tree(proc)
                break
        with contextlib.suppress(Exception):
            await asyncio.wait_for(asyncio.shield(work), timeout=10)
        try:
            result.exit_code = await asyncio.wait_for(proc.wait(), timeout=10)
        except TimeoutError:
            await process.kill_tree(proc)  # the answer is complete, only the program did not end
    except BaseException:
        await asyncio.shield(process.kill_tree(proc))
        raise
    finally:
        work.cancel()
        with contextlib.suppress(BaseException):
            await work

    if result.stopped:
        result.ok, result.error = False, "You stopped it."
    elif result.timed_out:
        result.ok, result.error = False, f"It did not finish within {request.timeout_seconds} seconds."
    elif not ended:
        tail = " ".join(list(errors)[-5:])[-700:]
        result.error = f"{engine.name} ended without an answer (exit code {result.exit_code}). {tail}".strip()
        result.limited = result.limited or looks_like_limit(tail)
    elif result.ok and not result.text and result.denied:
        names = ", ".join(sorted({d.detail or d.tool for d in result.denied}))[:300]
        result.text = f"I could not finish. This was refused: {names}."
    return result
