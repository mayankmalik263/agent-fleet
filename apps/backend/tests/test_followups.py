"""Follow-up questions: a new run continues a finished run in the same folder, with the earlier turns."""

from agent_fleet.core.config import get_settings
from agent_fleet.core.enums import RunStatus
from agent_fleet.core.time import utcnow
from agent_fleet.database import session_scope
from agent_fleet.models import ApprovalRequest, Run
from agent_fleet.runner.agent_defs import load_definitions
from agent_fleet.runner.prompt import build_prompt, conversation_text


def finish(session_factory, run_id: str, answer: str) -> None:
    with session_scope(session_factory) as s:
        run = s.get(Run, run_id)
        run.status = RunStatus.COMPLETED
        run.final_summary = answer
        run.completed_at = utcnow()


def test_follow_up_continues_in_the_same_folder_and_links_back(client, session_factory):
    first = client.post("/api/v1/runs", json={"task_description": "Find brain MRI datasets"}).json()
    early = client.post(f"/api/v1/runs/{first['id']}/continue", json={"message": "Now the scripts"})
    assert early.status_code == 422 and "finished" in early.json()["error"]["message"]

    finish(session_factory, first["id"], "Here are BraTS and UCSF-PDGM.")
    second = client.post(f"/api/v1/runs/{first['id']}/continue", json={"message": "Write a download script"}).json()
    folder = get_settings().data_dir / "workspaces" / first["id"]
    assert second["continued_from_run_id"] == first["id"] and second["status"] == "queued"
    assert second["workspace_path"] == str(folder.resolve()) and folder.is_dir()
    assert second["permission_policy"] == first["permission_policy"] and second["web_access"] == first["web_access"]
    assert (
        second["title"] == "Follow-up: Write a download script"
        and second["task_description"] == "Write a download script"
    )
    with session_scope(session_factory) as s:
        approval = s.query(ApprovalRequest).filter_by(run_id=second["id"]).one()
        assert approval.status.value == "approved"  # the same folder: no new confirmation

    finish(session_factory, second["id"], "Saved get_data.py.")
    third = client.post(f"/api/v1/runs/{second['id']}/continue", json={"message": "Add a README"}).json()
    assert third["workspace_path"] == second["workspace_path"]  # the whole conversation shares one folder
    thread = client.get(f"/api/v1/runs/{third['id']}/thread").json()
    assert [r["id"] for r in thread] == [first["id"], second["id"], third["id"]]

    # A file from the first turn is visible in the later turn.
    (folder / "notes.md").write_text("x", encoding="utf-8")
    assert [f["path"] for f in client.get(f"/api/v1/runs/{third['id']}/files").json()] == ["notes.md"]

    with session_scope(session_factory) as s:
        earlier = [s.get(Run, first["id"]), s.get(Run, second["id"])]
        prompt = build_prompt(s.get(Run, third["id"]), "root", load_definitions(), earlier)
    assert "CONVERSATION SO FAR" in prompt
    assert (
        prompt.index("Find brain MRI datasets")
        < prompt.index("Saved get_data.py.")
        < prompt.index("TASK:\nAdd a README")
    )


def test_long_conversations_keep_the_newest_turns(session_factory, workspace_id):
    turns = [Run(task_description=f"question {i}", final_summary="a" * 6_000) for i in range(10)]
    text = conversation_text(turns)
    assert "[Older turns left out.]" in text and "question 9" in text and "question 0" not in text
    assert len(text) < 25_000
    assert conversation_text([]) == ""
