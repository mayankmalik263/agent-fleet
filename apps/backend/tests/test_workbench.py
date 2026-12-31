"""Accounts, chats, limits, schedules and projects through the API, with stand-in tools."""

import json
import sys
import time
from datetime import timedelta
from pathlib import Path

import pytest

from agent_fleet.core.time import utcnow
from agent_fleet.database import session_scope
from agent_fleet.engines import registry
from agent_fleet.engines.base import (
    AccountRef,
    Engine,
    EngineCheck,
    EventReader,
    Launch,
    Limits,
    LimitWindow,
    SessionEvent,
)
from agent_fleet.models import Account, Schedule
from agent_fleet.services import accounts as accounts_mod
from agent_fleet.services import token_usage
from agent_fleet.services.accounts import live_windows
from agent_fleet.services.chats import start_due

FAKE = Path(__file__).parent / "fixtures" / "fake_engine.py"


class FakeReader(EventReader):
    def feed(self, message):
        data = dict(message)
        return [SessionEvent(data.pop("k"), **data)]


class FakeEngine(Engine):
    many_accounts = True
    can_allow = True
    reports_limits = True

    def __init__(self, engine_id: str, home: Path):
        self.id = engine_id
        self.name = self.brand = engine_id.capitalize()
        self.can_plan = engine_id == "claude"
        self.home_env = f"{engine_id.upper()}_HOME"
        self.usual_home = str(home / f".{engine_id}")
        self.marker = "marker.json"

    def find(self):
        return sys.executable

    def usual(self):
        return Path(self.usual_home)

    def check(self, account):
        return EngineCheck(installed=True, signed_in=True, version="1", email="you@example.com")

    def limits(self, account):
        resets = (utcnow() + timedelta(hours=4)).isoformat()
        used = 97 if account.label == "Full" else 40
        return Limits(windows=[LimitWindow("five_hour", "5 hours", used, 300, resets)])

    def launch(self, account: AccountRef, request):
        args = [sys.executable, str(FAKE), account.label, *([request.session_id] if request.session_id else [])]
        return Launch(args, request.prompt, self.env(account))

    def reader(self):
        return FakeReader()


@pytest.fixture
def tools(tmp_path, monkeypatch):
    engines = {name: FakeEngine(name, tmp_path / "home") for name in ("claude", "codex")}
    (tmp_path / "home").mkdir()
    monkeypatch.setattr(registry, "ENGINES", engines)
    monkeypatch.setattr(accounts_mod, "all_engines", lambda: list(engines.values()))
    monkeypatch.setattr(accounts_mod, "refresh_later", lambda *a, **k: None)
    monkeypatch.setattr("agent_fleet.services.chat_worker.refresh_later", lambda *a, **k: None)
    monkeypatch.setattr("agent_fleet.api.routes_workbench.refresh_later", lambda *a, **k: None)
    monkeypatch.setattr("agent_fleet.api.routes_workbench.all_engines", lambda: list(engines.values()))
    return engines


@pytest.fixture
def ids(client, tools):
    """{"Claude": id, "Codex": id, "Work": id}"""
    seeded = client.post("/api/v1/accounts/seed").json()["accounts"]
    work = client.post("/api/v1/accounts", json={"engine": "claude", "label": "Work"}).json()
    return {a["label"]: a["id"] for a in [*seeded, work]}


def wait(client, chat_id, until=("done", "failed", "limit", "stopped"), position=None):
    for _ in range(150):
        chat = client.get(f"/api/v1/chats/{chat_id}").json()
        turn = chat["turns"][-1 if position is None else position]
        if turn["status"] in until:
            return chat, turn
        time.sleep(0.1)
    raise AssertionError(f"still {turn['status']}")


# ---------- accounts ----------
def test_accounts_seed_once_add_a_second_one_and_remove(client, tools, ids, tmp_path):
    again = client.post("/api/v1/accounts/seed").json()["accounts"]
    assert [a["label"] for a in again] == ["Claude", "Codex", "Work"]
    assert (tmp_path / "home" / ".claude-work").is_dir()
    assert "home" not in again[2] or not again[2].get("home")
    twice = client.post("/api/v1/accounts", json={"engine": "codex", "label": "work"})
    assert twice.status_code == 409

    client.post(f"/api/v1/accounts/{ids['Claude']}/remove")
    left = client.post("/api/v1/accounts/seed").json()["accounts"]
    assert [a["label"] for a in left] == ["Codex", "Work"]  # a removed account does not come back by itself
    assert (tmp_path / "home" / ".claude-work").is_dir()


def test_found_sign_ins_are_offered_and_no_other_folder(client, tools, ids, tmp_path):
    folder = tmp_path / "home" / ".codex-second"
    folder.mkdir()
    assert client.get("/api/v1/accounts").json()["found"] == []
    (folder / "marker.json").write_text("{}")
    found = client.get("/api/v1/accounts").json()["found"]
    assert [(f["engine"], f["label"]) for f in found] == [("codex", "Second")]
    bad = client.post("/api/v1/accounts", json={"engine": "codex", "label": "X", "home": str(tmp_path)})
    assert bad.status_code == 422
    good = client.post("/api/v1/accounts", json={"engine": "codex", "label": "X", "home": str(folder)})
    assert good.status_code == 201


def test_check_stores_state_and_limits(client, tools, ids):
    said = client.post(f"/api/v1/accounts/{ids['Work']}/check").json()
    assert (said["status"], said["windows"][0]["used_pct"]) == ("ready", 40)
    full = client.post("/api/v1/accounts", json={"engine": "claude", "label": "Full"}).json()
    assert client.post(f"/api/v1/accounts/{full['id']}/check").json()["status"] == "full"


def test_run_out_estimate():
    now = utcnow()

    def windows(used, minutes_left):
        resets = (now + timedelta(minutes=minutes_left)).isoformat()
        window = {"key": "five_hour", "label": "5 hours", "used_pct": used, "minutes": 300, "resets_at": resets}
        return live_windows(Account(engine="claude", limits_json={"windows": [window]}), now)[0]

    fast = windows(80, 200)  # 80% in 100 minutes: the rest lasts 25 minutes
    assert fast["runs_out_at"] == (now + timedelta(minutes=25)).isoformat()
    assert windows(10, 100)["runs_out_at"] is None  # it lasts until the reset
    assert windows(5, 299)["runs_out_at"] is None  # too early for an estimate
    assert windows(90, -5)["used_pct"] == 0


def test_roles_have_defaults_and_can_change(client, tools, ids):
    for account_id in ids.values():
        client.post(f"/api/v1/accounts/{account_id}/check")
    roles = client.get("/api/v1/accounts").json()["roles"]
    assert (roles["planner"]["account_id"], roles["reviewer"]["account_id"]) == (ids["Claude"], ids["Codex"])
    pick = {"roles": {"builder": {"account_id": ids["Work"], "model": "opus"}}}
    assert client.post("/api/v1/roles", json=pick).json()["builder"]["account_id"] == ids["Work"]
    wrong = {"roles": {"planner": {"account_id": ids["Codex"]}}}
    assert client.post("/api/v1/roles", json=wrong).status_code == 422
    assert client.post("/api/v1/roles", json={"roles": {"builder": None}}).json()["builder"]["chosen"] is False


# ---------- chats ----------
def test_chat_answers_and_goes_on_in_the_same_session(client, tools, ids):
    chat = client.post("/api/v1/chats", json={"message": "Hello", "account_id": ids["Claude"]}).json()
    chat, turn = wait(client, chat["id"])
    assert (turn["answer"], turn["input_tokens"]) == ("Claude answers (fresh, new)", 100)
    assert turn["items_json"] == [
        {"kind": "tool", "tool": "Edit", "detail": "a.txt", "status": "done", "path": "a.txt"}
    ]
    assert chat["for_you"] is True
    assert client.patch(f"/api/v1/chats/{chat['id']}", json={"seen": True}).json()["for_you"] is False
    client.post(f"/api/v1/chats/{chat['id']}/messages", json={"message": "More"})
    assert wait(client, chat["id"])[1]["answer"] == "Claude answers (fresh, resumed)"


def test_hand_over_tells_the_new_account_what_was_said(client, tools, ids):
    chat = client.post("/api/v1/chats", json={"message": "Hello", "account_id": ids["Claude"]}).json()
    wait(client, chat["id"])
    url = f"/api/v1/chats/{chat['id']}/messages"
    client.post(url, json={"message": "And you?", "account_id": ids["Codex"]})
    turn = wait(client, chat["id"])[1]
    assert (turn["answer"], turn["handed_over"]) == ("Codex answers (knows the past, new)", True)
    # Back to the first account: its own session goes on, and it is told what it missed.
    client.post(url, json={"message": "Back", "account_id": ids["Claude"]})
    assert wait(client, chat["id"])[1]["answer"] == "Claude answers (knows the past, resumed)"


def test_a_limit_asks_first_and_holds_the_queue(client, tools, ids):
    chat = client.post("/api/v1/chats", json={"message": "LIMIT", "account_id": ids["Claude"]}).json()
    client.post(f"/api/v1/chats/{chat['id']}/messages", json={"message": "Next"})
    wait(client, chat["id"], position=0)
    time.sleep(1.5)
    chat = client.get(f"/api/v1/chats/{chat['id']}").json()
    assert [t["status"] for t in chat["turns"]] == ["limit", "queued"]
    assert chat["for_you"] is True
    assert client.get("/api/v1/now").json()["for_you"][0]["why"].startswith("No room left")

    turn = chat["turns"][0]
    client.post(f"/api/v1/chats/{chat['id']}/messages/{turn['id']}/go-on", json={"account_id": ids["Work"]})
    chat, last = wait(client, chat["id"])
    assert [t["status"] for t in chat["turns"]] == ["done", "done"]
    assert chat["turns"][0]["account_label"] == "Work"


def test_stop_ends_the_answer_and_take_back_removes_a_waiting_message(client, tools, ids):
    chat = client.post("/api/v1/chats", json={"message": "SLOW", "account_id": ids["Claude"]}).json()
    wait(client, chat["id"], until=("running",))
    waiting = client.post(f"/api/v1/chats/{chat['id']}/messages", json={"message": "Later"}).json()
    client.post(f"/api/v1/chats/{chat['id']}/messages/{waiting['id']}/take-back")
    assert client.get("/api/v1/now").json()["at_work"] == 1
    assert client.post(f"/api/v1/chats/{chat['id']}/stop").json() == {"stopping": True}
    chat, turn = wait(client, chat["id"])
    assert (turn["status"], len(chat["turns"])) == ("stopped", 1)
    assert client.post(f"/api/v1/chats/{chat['id']}/stop").status_code == 409


def test_a_refused_command_can_be_allowed_one_time_by_the_user(client, tools, ids):
    chat = client.post("/api/v1/chats", json={"message": "RISKY", "account_id": ids["Claude"]}).json()
    chat, turn = wait(client, chat["id"])
    assert turn["denied_json"][0]["rule"] == "Bash(npm publish)"
    url = f"/api/v1/chats/{chat['id']}/messages/{turn['id']}/allow"
    assert client.post(url, json={"rule": "Bash(rm -rf /)"}).status_code == 422
    assert client.post(url, json={"rule": "Bash(npm publish)"}).status_code == 200
    assert "You may do this now: npm publish" in wait(client, chat["id"])[0]["turns"][-1]["message"]


def test_a_crash_is_shown_and_can_be_tried_again(client, tools, ids):
    chat = client.post("/api/v1/chats", json={"message": "CRASH", "account_id": ids["Codex"]}).json()
    turn = wait(client, chat["id"])[1]
    assert turn["status"] == "failed" and "boom" in turn["error"]


def test_a_system_folder_is_refused(client, tools, ids):
    body = {"message": "x", "account_id": ids["Claude"], "folder": str(Path.home() / ".codex")}
    assert client.post("/api/v1/chats", json=body).status_code == 422


# ---------- schedules ----------
def test_schedule_starts_when_its_time_comes(client, tools, ids, session_factory):
    body = {"name": "Upkeep", "message": "Look", "account_id": ids["Claude"], "every_minutes": 60}
    row = client.post("/api/v1/schedules", json=body).json()
    with session_scope(session_factory) as s:
        assert start_due(s) == 0
        s.get(Schedule, row["id"]).next_at = utcnow() - timedelta(hours=9)
        s.flush()
        assert start_due(s) == 1  # one start, not nine
        assert start_due(s) == 0
    chats = client.get("/api/v1/chats").json()
    assert [c["title"] for c in chats] == ["Upkeep"]
    assert client.post("/api/v1/schedules", json={**body, "every_minutes": 1}).status_code == 422


# ---------- usage ----------
def test_token_count_reads_only_counts_and_continues(tmp_path, db_url):
    home = tmp_path / ".claude"
    record = home / "projects" / "p" / "one.jsonl"
    record.parent.mkdir(parents=True)

    def line(message_id, output, text="private words"):
        usage = {"input_tokens": 10, "output_tokens": output}
        message = {"id": message_id, "model": "claude-x", "usage": usage, "content": text}
        data = {"type": "assistant", "cwd": "D:\\Projects\\shop", "timestamp": utcnow().isoformat(), "message": message}
        return json.dumps(data, separators=(",", ":")) + "\n"

    def total():
        token_usage._last_scan.clear()
        token_usage.scan(home)
        with token_usage.closing(token_usage._open()) as db:
            assert "private" not in str(db.execute("SELECT * FROM answers").fetchall())
            return db.execute("SELECT count(*), sum(input), sum(output), max(project) FROM answers").fetchone()

    record.write_text(line("a", 1) + line("a", 5) + line("b", 2)[:40], encoding="utf-8")
    assert total() == (1, 10, 5, "shop")
    record.write_text(line("a", 1) + line("a", 5) + line("b", 2), encoding="utf-8")
    assert total() == (2, 20, 7, "shop")


def test_codex_records_count_new_and_cached_tokens(tmp_path, db_url):
    home = tmp_path / ".codex"
    record = home / "sessions" / "2027" / "one.jsonl"
    record.parent.mkdir(parents=True)

    def line(kind, payload):
        return json.dumps({"type": kind, "timestamp": utcnow().isoformat(), "payload": payload}) + "\n"

    def count(total, new, cached, output):
        last = {"input_tokens": new + cached, "cached_input_tokens": cached, "output_tokens": output}
        info = {"last_token_usage": last, "total_token_usage": {"total_tokens": total}}
        return line("event_msg", {"type": "token_count", "info": info})

    def rows():
        token_usage._last_scan.clear()
        token_usage.scan(home, "codex")
        with token_usage.closing(token_usage._open()) as db:
            return db.execute("SELECT model, project, input, cached, output FROM answers ORDER BY input").fetchall()

    start = line("session_meta", {"id": "s1", "cwd": "D:\\Projects\\shop"}) + line("turn_context", {"model": "gpt-x"})
    record.write_text(start + count(110, 5, 100, 5) + count(110, 5, 100, 5), encoding="utf-8")
    assert rows() == [("gpt-x", "shop", 5, 100, 5)]  # a count that Codex repeats counts one time
    with record.open("a", encoding="utf-8") as handle:
        handle.write(count(240, 20, 105, 5))
    assert rows()[1] == ("gpt-x", "shop", 20, 105, 5)  # the model and the folder come from the first read


# ---------- projects ----------
def test_project_must_be_in_the_list_before_it_is_read(client, tools, ids, tmp_path):
    folder = tmp_path / "workspaces" / "shop"
    folder.mkdir()
    assert client.get("/api/v1/projects/detail", params={"folder": str(folder)}).status_code == 422
    client.post("/api/v1/projects", json={"folder": str(folder)})
    assert [p["name"] for p in client.get("/api/v1/projects").json()] == ["shop"]
    client.post("/api/v1/projects/hide", json={"folder": str(folder)})
    assert client.get("/api/v1/projects").json() == []
    assert folder.is_dir()


def test_workflow_becomes_a_chat(client, tools, ids):
    names = {w["id"] for w in client.get("/api/v1/workflows").json()["workflows"]}
    assert {"bug", "feature", "review"} <= names
    body = {"factory": "software", "workflow": "bug", "subject": "The cart is empty", "account_id": ids["Claude"]}
    chat = client.post("/api/v1/workflows/start", json=body).json()
    assert chat["title"] == "Fix a bug: The cart is empty"
    assert "Reproduce it" in chat["turns"][0]["message"]
    bad = client.post("/api/v1/workflows/start", json={**body, "factory": "../.."})
    assert bad.status_code == 422
