"""The Scrapling MCP server, with the public-URL guard on every tool that takes a URL."""

import functools
import logging
import os
import sys
from collections.abc import Awaitable, Callable
from typing import Any

from scrapling.core.ai import ScraplingMCPServer

from . import download
from .guard import BlockedUrlError, check_public_url

log = logging.getLogger("agent_fleet.scraping")

Tool = Callable[..., Awaitable[Any]]


def guard_url(tool: Tool) -> Tool:
    """Wrap a Scrapling tool. functools.wraps keeps its signature, so the MCP tool schema stays the same."""

    @functools.wraps(tool)
    async def wrapped(*args: Any, **kwargs: Any) -> Any:
        url = kwargs.get("url")
        if url is None:
            # Instance methods get (self, url, ...); the static make_request gets (url, ...).
            positional = [a for a in args if isinstance(a, str)]
            url = positional[0] if positional else None
        if isinstance(url, str):
            check_public_url(url)
        return await tool(*args, **kwargs)

    return wrapped


def no_remote_browser(tool: Tool) -> Tool:
    """Refuse `cdp_url`: it would attach to a browser on this computer, maybe one with the user's logins."""

    @functools.wraps(tool)
    async def wrapped(*args: Any, **kwargs: Any) -> Any:
        if kwargs.get("cdp_url"):
            raise BlockedUrlError("Connecting to an existing browser (cdp_url) is blocked for agents.")
        return await tool(*args, **kwargs)

    return wrapped


class GuardedScraplingServer(ScraplingMCPServer):
    """Scrapling's MCP server. Tools that take a URL refuse local and private network addresses."""

    # functools.wraps keeps each original signature at runtime (the MCP schemas stay identical, see
    # tests/test_scraping.py). mypy only sees the generic wrapper type, so the overrides are ignored for it.
    make_request = staticmethod(guard_url(ScraplingMCPServer.make_request))  # type: ignore[assignment]
    browser_fetch_once = guard_url(ScraplingMCPServer.browser_fetch_once)  # type: ignore[assignment]
    browser_fetch = guard_url(ScraplingMCPServer.browser_fetch)  # type: ignore[assignment]
    session_make_request = guard_url(ScraplingMCPServer.session_make_request)  # type: ignore[assignment]
    browser_open = no_remote_browser(ScraplingMCPServer.browser_open)  # type: ignore[assignment]

    def _build_server(self, host: str, port: int) -> Any:
        server = super()._build_server(host, port)
        if download.enabled():
            download.register(server)  # only for runs that may write files
        return server


def main() -> None:
    logging.basicConfig(level=os.environ.get("AGENT_FLEET_LOG_LEVEL", "WARNING"), stream=sys.stderr)
    log.info("Scrapling MCP server starting (stdio)")
    GuardedScraplingServer().serve(http=False, host="127.0.0.1", port=0)
