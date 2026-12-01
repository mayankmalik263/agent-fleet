"""Scrapling integration: the public-URL guard, the guarded MCP server, the policy and the run MCP config."""

import asyncio
import json

import pytest
from scrapling.core.ai import ScraplingMCPServer

from agent_fleet.core.config import get_settings
from agent_fleet.core.enums import EventSource, PermissionPolicy
from agent_fleet.database import session_scope
from agent_fleet.runner.policy import SCRAPLING_TOOLS, policy_args
from agent_fleet.scraping import guard
from agent_fleet.scraping.guard import BlockedUrlError, check_public_url
from agent_fleet.scraping.server import GuardedScraplingServer
from agent_fleet.services.runs import NewRun, RunService
from tests.test_runner import make_runner


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1:8420/api/v1/runs",
        "http://localhost:3000",
        "http://api.localhost/",
        "http://[::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://10.0.0.5/",
        "http://192.168.1.1/",
        "http://169.254.169.254/latest/meta-data/",
        "http://0.0.0.0/",
        "file:///C:/Windows/win.ini",
        "ftp://example.com/x",
        "http:///no-host",
    ],
)
def test_guard_blocks_local_and_private_urls(url):
    with pytest.raises(BlockedUrlError):
        check_public_url(url)


def test_guard_allows_public_addresses_and_checks_dns(monkeypatch):
    assert check_public_url("https://8.8.8.8/") == "https://8.8.8.8/"
    monkeypatch.setattr(guard, "_resolve", lambda host: ["93.184.215.14"])
    assert check_public_url("https://huggingface.co/datasets") == "https://huggingface.co/datasets"
    # A public-looking name that resolves to a private address is blocked (for example a rebinding name).
    monkeypatch.setattr(guard, "_resolve", lambda host: ["10.1.2.3"])
    with pytest.raises(BlockedUrlError, match="private"):
        check_public_url("https://internal.example.com/")


def _tools(server_cls: type[ScraplingMCPServer]) -> dict[str, dict]:
    async def listing():
        return await server_cls()._build_server("127.0.0.1", 0).list_tools()

    return {t.name: t.input_schema for t in asyncio.run(listing())}


def test_guarded_server_keeps_every_scrapling_tool_and_schema():
    guarded, original = _tools(GuardedScraplingServer), _tools(ScraplingMCPServer)
    assert guarded.keys() == original.keys() == set(SCRAPLING_TOOLS)
    for name in original:
        assert json.dumps(guarded[name], sort_keys=True) == json.dumps(original[name], sort_keys=True), name


@pytest.mark.parametrize(
    "tool, args",
    [
        ("make_request", {"url": "http://127.0.0.1:8420/api/v1/runs"}),
        ("browser_fetch_once", {"url": "http://localhost:3000"}),
        ("browser_fetch", {"url": "http://192.168.0.1", "session_id": "x"}),
        ("session_make_request", {"url": "http://10.0.0.1", "session_id": "x"}),
        ("browser_open", {"cdp_url": "http://127.0.0.1:9222"}),
    ],
)
def test_guarded_tools_refuse_before_any_network_or_browser_work(tool, args):
    server = GuardedScraplingServer()._build_server("127.0.0.1", 0)
    with pytest.raises(Exception, match="blocked|local or private"):
        asyncio.run(server.call_tool(tool, args))


def test_policy_allows_scrapling_tools_only_with_web_access(db_url):
    settings = get_settings()
    for policy in PermissionPolicy:
        on = policy_args(policy, settings, web_access=True)
        off = policy_args(policy, settings, web_access=False)
        allowed_on = on[on.index("--allowedTools") + 1].split(",")
        allowed_off = off[off.index("--allowedTools") + 1].split(",")
        assert "mcp__scrapling__make_request" in allowed_on and "mcp__scrapling__browser_fetch_once" in allowed_on
        assert not any(rule.startswith("mcp__scrapling__") for rule in allowed_off)


@pytest.mark.parametrize("web", [True, False])
def test_run_mcp_config_has_scrapling_only_with_web_access(session_factory, workspace_id, web):
    with session_scope(session_factory) as s:
        run_id = (
            RunService(s, workspace_id, EventSource.API).create(NewRun(task_description="Find data", web_access=web)).id
        )
    runner = make_runner(session_factory)
    runner.register()
    runner._claim()
    request, _, _ = runner._prepare(run_id)
    servers = json.loads(request.mcp_config_path.read_text())["mcpServers"]
    assert ("scrapling" in servers) is web
    assert request.web_access is web
