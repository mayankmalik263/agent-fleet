"""The website design pack (skills/website-craft) and the planner's website rules."""

from pathlib import Path

from agent_fleet.core.config import BUILTIN_SKILLS_DIR, get_settings
from agent_fleet.database import session_scope
from agent_fleet.models import Run
from agent_fleet.runner.agent_defs import load_definitions
from agent_fleet.runner.prompt import build_planning_prompt
from agent_fleet.runner.website import PACK, effects_list, is_website_task, website_rules
from agent_fleet.services import skills

from .test_local_coding import coding_on, coding_run  # noqa: F401  (coding_on is a fixture)

PACK_DIR = BUILTIN_SKILLS_DIR / PACK


def test_pack_files_and_licences():
    for rel in (
        "SKILL.md",
        "references/motion.md",
        "references/three.md",
        "references/gsap/gsap-scrolltrigger.md",
        "references/gsap/LICENSE",
        "effects/INDEX.md",
        "effects/LICENSE",
        "effects/ATTRIBUTION.md",
        "effects/NOTICE.md",
        "effects/_fx/shaderbg.js",
    ):
        assert (PACK_DIR / rel).is_file(), rel
    # Nested SKILL.md files would load as 84 extra skills: they are renamed to HOW.md.
    assert [p for p in PACK_DIR.rglob("SKILL.md")] == [PACK_DIR / "SKILL.md"]
    assert len(list((PACK_DIR / "effects").glob("*/HOW.md"))) == 84
    size_mb = sum(p.stat().st_size for p in PACK_DIR.rglob("*") if p.is_file()) / (1024 * 1024)
    assert size_mb < 5  # copied into every website run


def test_pack_is_always_allowed_and_copied(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENT_FLEET_ALLOWED_SKILLS", "")
    get_settings.cache_clear()
    try:
        assert get_settings().allowed_skill_names == [PACK]
        info = skills.find_skill(PACK)
        assert info is not None and info.path == PACK_DIR and "website" in info.description.lower()
        plugin, problems = skills.build_plugin(tmp_path / "run", [PACK])
        assert problems == []
        assert plugin is not None and (plugin / "skills" / PACK / "effects" / "aurora" / "aurora.js").is_file()
    finally:
        get_settings.cache_clear()


def test_website_task_detection():
    assert is_website_task("Build a landing page for a cafe")
    assert is_website_task(None, "Make a website for my bakery in Berlin")
    assert is_website_task("A one-pager for our launch")
    assert not is_website_task("Fix the CSV parser", "Rows with quotes break")
    assert not is_website_task("Portfolio rebalancing tool")


def test_effects_list_is_short_and_named():
    text = effects_list()
    assert "aurora (js): shader background" in text
    assert "magnetic-button" in text
    assert len(text) < 8_000


def test_planning_prompt_gets_website_rules(coding_on, session_factory, workspace_id):  # noqa: F811
    run_id = coding_run(session_factory, workspace_id)
    defs = load_definitions(coding=True)
    with session_scope(session_factory) as s:
        run = s.get(Run, run_id)
        run.title = "Website for a coffee roaster"
        with_pack = build_planning_prompt(run, "root", defs, [(PACK, "the pack")])
        without_pack = build_planning_prompt(run, "root", defs, [])
        run.title, run.task_description = "Fix the parser", "Quoted commas split the row."
        not_a_site = build_planning_prompt(run, "root", defs, [(PACK, "the pack")])
    assert "WEBSITE RULES" in with_pack and "Motion table" in with_pack and "aurora (js)" in with_pack
    assert "WEBSITE RULES" not in without_pack
    assert "WEBSITE RULES" not in not_a_site


def test_website_rules_without_web_access():
    assert "no web access" in website_rules([PACK], web_access=False)
    assert "Unsplash" in website_rules([PACK], web_access=True)
    assert website_rules([], web_access=True) == ""


def test_pack_skill_text_has_no_paths_outside_the_pack():
    body = (PACK_DIR / "SKILL.md").read_text(encoding="utf-8")
    for ref in ("references/motion.md", "references/three.md", "effects/INDEX.md"):
        assert ref in body and (PACK_DIR / Path(ref)).is_file()
