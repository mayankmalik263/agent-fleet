"""The download_file tool and the run file routes."""

import asyncio
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from agent_fleet.core.config import get_settings
from agent_fleet.core.enums import EventSource, PermissionPolicy
from agent_fleet.database import session_scope
from agent_fleet.runner.policy import policy_args
from agent_fleet.scraping import download, guard
from agent_fleet.scraping.guard import BlockedUrlError
from agent_fleet.scraping.server import GuardedScraplingServer
from agent_fleet.services.runs import NewRun, RunService

BODY = b"id,label\n1,tumor\n2,healthy\n"


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        if self.path == "/data.csv":
            self.send_response(200)
            self.send_header("Content-Type", "text/csv")
            self.send_header("Content-Length", str(len(BODY)))
            self.end_headers()
            self.wfile.write(BODY)
        elif self.path == "/big.bin":
            self.send_response(200)
            self.end_headers()  # no Content-Length: the limit must stop the stream itself
            self.wfile.write(b"x" * 3_000_000)
        elif self.path == "/to-private":
            self.send_response(302)
            self.send_header("Location", "http://10.0.0.7/secret")
            self.end_headers()
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, *args):
        pass


@pytest.fixture
def web(monkeypatch):
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    real = guard.check_public_url

    def allow_test_server(url: str) -> str:  # the guard stays active for every other address
        return url if url.startswith(base) else real(url)

    monkeypatch.setattr(download, "check_public_url", allow_test_server)
    yield base
    server.shutdown()


def fetch(url, tmp_path, **kw):
    return download._fetch(url, tmp_path / "downloads", kw.get("filename"), kw.get("max_bytes", 10_000_000))


def test_download_saves_into_downloads_folder(web, tmp_path):
    result = fetch(f"{web}/data.csv", tmp_path)
    assert result.path == "downloads/data.csv" and result.bytes == len(BODY)
    assert (tmp_path / "downloads" / "data.csv").read_bytes() == BODY
    again = fetch(f"{web}/data.csv", tmp_path, filename="../../evil.csv")
    assert again.path == "downloads/evil.csv"  # no path parts: the file stays in downloads/


def test_download_limit_deletes_the_partial_file(web, tmp_path):
    with pytest.raises(ValueError, match="larger than the limit"):
        fetch(f"{web}/big.bin", tmp_path, max_bytes=1_000_000)
    assert list((tmp_path / "downloads").iterdir()) == []


def test_download_checks_redirects_and_the_first_url(web, tmp_path):
    with pytest.raises(BlockedUrlError):
        fetch(f"{web}/to-private", tmp_path)
    with pytest.raises(BlockedUrlError):
        download._fetch("http://127.0.0.1:8420/api/v1/runs", tmp_path, None, 1000)


def test_limit_and_names(monkeypatch):
    monkeypatch.setenv("AGENT_FLEET_DOWNLOAD_MAX_MB", "100")
    assert download.limit_bytes(None) == 100 * 1048576
    assert download.limit_bytes(5000) == 100 * 1048576  # an agent cannot raise the limit
    assert download.safe_name("https://x.org/a/BraTS%202021.zip?dl=1", None) == "BraTS 2021.zip"
    assert download.safe_name("https://x.org/", None) == "download"


@pytest.mark.parametrize("enabled", [True, False])
def test_download_tool_exists_only_when_enabled(monkeypatch, enabled):
    monkeypatch.setenv("AGENT_FLEET_DOWNLOADS", "1" if enabled else "0")

    async def names():
        return {t.name for t in await GuardedScraplingServer()._build_server("127.0.0.1", 0).list_tools()}

    assert ("download_file" in asyncio.run(names())) is enabled


def test_policy_allows_download_only_for_edit_runs_with_web(db_url):
    settings = get_settings()

    def allowed(policy, web):
        args = policy_args(policy, settings, web_access=web)
        return args[args.index("--allowedTools") + 1].split(",")

    rule = "mcp__scrapling__download_file"
    assert rule in allowed(PermissionPolicy.WORKSPACE_EDIT, True)
    assert rule not in allowed(PermissionPolicy.WORKSPACE_EDIT, False)
    assert rule not in allowed(PermissionPolicy.READ_ONLY, True)


def test_run_files_are_listed_and_downloaded_from_the_run_folder_only(client, session_factory, workspace_id):
    run = client.post("/api/v1/runs", json={"task_description": "Make a file"}).json()
    folder = get_settings().data_dir / "workspaces" / run["id"]
    (folder / "downloads").mkdir(parents=True)
    (folder / "downloads" / "data.csv").write_bytes(BODY)
    (folder / "report.md").write_text("# Hi", encoding="utf-8")
    (folder / ".hidden").write_text("x", encoding="utf-8")
    (folder / "node_modules").mkdir()
    (folder / "node_modules" / "x.js").write_text("x", encoding="utf-8")
    (get_settings().data_dir / "secret.txt").write_text("no", encoding="utf-8")

    files = client.get(f"/api/v1/runs/{run['id']}/files").json()
    # Root files first, then sub-folders; hidden files and node_modules are left out.
    assert [f["path"] for f in files] == ["report.md", "downloads/data.csv"]
    r = client.get(f"/api/v1/runs/{run['id']}/files/content", params={"path": "downloads/data.csv"})
    assert r.status_code == 200 and r.content == BODY and "attachment" in r.headers["content-disposition"]
    for bad in ("../../secret.txt", "../", "missing.txt"):
        assert client.get(f"/api/v1/runs/{run['id']}/files/content", params={"path": bad}).status_code == 404


def test_a_user_folder_lists_only_files_changed_during_the_run(session_factory, workspace_id, tmp_path):
    import os
    import time

    from agent_fleet.core.time import utcnow
    from agent_fleet.models import Run
    from agent_fleet.services import run_files

    repo = tmp_path / "workspaces" / "repo"
    repo.mkdir()
    old = repo / "old.py"
    old.write_text("x", encoding="utf-8")
    os.utime(old, (time.time() - 3600, time.time() - 3600))
    with session_scope(session_factory) as s:
        run = RunService(s, workspace_id, EventSource.API).create(
            NewRun(task_description="Edit", workspace_path=str(repo), confirm_workspace_edit=True)
        )
        run.started_at = utcnow()
        (repo / "new.py").write_text("y", encoding="utf-8")
        assert [f.path for f in run_files.list_files(s.get(Run, run.id))] == ["new.py"]
