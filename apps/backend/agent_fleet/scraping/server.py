"""The Scrapling MCP server, with the public-URL guard on every tool that takes a URL."""

import functools
import json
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


LEAN_INSTRUCTIONS = (
    "Fetch public web pages. Use make_request first (fast HTTP). If a page is empty, blocked (403, 429) or needs "
    "JavaScript, use browser_fetch_once (stealth browser). Set css_selector to keep the output small."
)


# The options a run needs. The other options keep their defaults; the model does not see them.
LEAN_PARAMS = {
    "make_request": ("url", "extraction_type", "css_selector", "main_content_only", "timeout"),
    "browser_fetch_once": (
        "url",
        "extraction_type",
        "css_selector",
        "main_content_only",
        "wait_selector",
        "network_idle",
        "solve_cloudflare",
        "timeout",
    ),
}


def lean_tool(tool: Any) -> Any:
    """The listed form of a tool: only the LEAN_PARAMS options, no output schema."""
    names = LEAN_PARAMS.get(tool.name)
    schema = tool.input_schema
    if names and isinstance(schema, dict) and isinstance(schema.get("properties"), dict):
        props = {k: v for k, v in schema["properties"].items() if k in names}
        required = [k for k in schema.get("required", []) if k in props]
        schema = {**schema, "properties": props, "required": required}
        if "$defs" in schema and "$ref" not in json.dumps(props):
            schema.pop("$defs")
    return tool.model_copy(update={"input_schema": schema, "output_schema": None})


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
        keep = {name.strip() for name in os.environ.get("AGENT_FLEET_SCRAPLING_TOOLS", "").split(",") if name.strip()}
        if keep:
            # Agent Fleet runs use only the one-shot fetch tools: each tool schema costs input tokens on every
            # model call, and the session and browser tools are large.
            for info in list(server._tool_manager.list_tools()):
                if info.name not in keep:
                    server.remove_tool(info.name)
            server._lowlevel_server.instructions = LEAN_INSTRUCTIONS
            full_list = server.list_tools

            async def lean_list() -> list[Any]:
                return [lean_tool(tool) for tool in await full_list()]

            server.list_tools = lean_list  # type: ignore[method-assign]
        if download.enabled():
            download.register(server)  # only for runs that may write files
        return server


def main() -> None:
    logging.basicConfig(level=os.environ.get("AGENT_FLEET_LOG_LEVEL", "WARNING"), stream=sys.stderr)
    log.info("Scrapling MCP server starting (stdio)")
    GuardedScraplingServer().serve(http=False, host="127.0.0.1", port=0)
