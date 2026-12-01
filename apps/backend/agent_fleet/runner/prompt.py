# ruff: noqa: E501  (prompt text)
"""The orchestrator prompt for dashboard-started runs. It is sent on stdin (no command-line length or
quoting limits). It gives Claude Code the run context and the Agent Fleet reporting rules."""

from ..core.enums import PermissionPolicy
from ..models import Run
from .agent_defs import AgentDefinition

POLICY_TEXT = {
    PermissionPolicy.READ_ONLY: "read-only: you and your subagents may read and search files in the working "
    "directory. Editing files and running shell commands is not allowed and will be denied.",
    PermissionPolicy.WORKSPACE_EDIT: "workspace edit: you and the executor may create and edit files inside the "
    "working directory (for example a downloaded dataset sample, a script or a document). Only allowlisted shell "
    "commands run; destructive commands are denied. The user sees every file in the working directory under "
    "your answer, with a download link, so mention the files you made.",
}
DOWNLOAD_TEXT = (
    "- downloads: mcp__scrapling__download_file saves a public file (dataset, archive, CSV, PDF) into downloads/ "
    "in the working directory, with a size limit. Use it when the user wants the files themselves. Files that "
    "need a login or a data use agreement cannot be downloaded: give the link and the steps.\n"
)


WEB_TEXT = {
    True: "full internet access for you and the subagents.\n"
    "  - WebSearch finds pages. WebFetch reads a page.\n"
    "  - The scrapling MCP tools read pages that WebFetch cannot: JavaScript sites, social media, pages with "
    "bot protection. Use mcp__scrapling__make_request (fast HTTP, browser impersonation) first. When a page "
    "comes back empty, blocked (403, 429) or asks for JavaScript, retry it with "
    "mcp__scrapling__browser_fetch_once (stealth browser) before you call it unreadable. Set css_selector to "
    "keep the output small. Never fetch large files with these tools. Close sessions you open. Local and "
    "private network addresses are blocked.\n"
    "  - For datasets, models and code, search the real sources directly: huggingface.co/datasets, kaggle.com, "
    "github.com, paperswithcode.com, zenodo.org, physionet.org, data.gov, the UCI repository. Open each "
    "link to check that it exists and fits before you give it.",
    False: "not available. Use only the files in the working directory and say so in your answer.",
}


# Earlier turns of a conversation: enough to continue it, without filling the context.
TURN_ANSWER_CHARS = 6_000
HISTORY_CHARS = 18_000


def conversation_text(earlier: list[Run]) -> str:
    """The earlier turns of a follow-up conversation, oldest first, newest kept when space runs out."""
    if not earlier:
        return ""
    blocks: list[str] = []
    used = 0
    for number, turn in reversed(list(enumerate(earlier, start=1))):
        answer = (turn.final_summary or turn.error_message or "(no answer)").strip()
        if len(answer) > TURN_ANSWER_CHARS:
            answer = answer[:TURN_ANSWER_CHARS] + "\n[... shortened]"
        block = f"--- Turn {number}\nUSER:\n{turn.task_description.strip()}\n\nYOUR ANSWER:\n{answer}\n"
        if used + len(block) > HISTORY_CHARS and blocks:
            blocks.insert(0, "[Older turns left out.]\n")
            break
        blocks.insert(0, block)
        used += len(block)
    return (
        "CONVERSATION SO FAR\n"
        "This run continues a conversation with the user. The TASK below is the user's new message. Answer it in "
        "the context of the earlier turns. The working directory is the same, so files from earlier turns are "
        "still there. Do not repeat earlier work unless the user asks.\n\n" + "\n".join(blocks) + "\n"
    )


def build_prompt(
    run: Run, root_agent_id: str, defs: dict[str, AgentDefinition], earlier: list[Run] | None = None
) -> str:
    agents = "\n".join(f"   - {d.name} (model {d.model}): {d.description}" for d in defs.values())
    extra = DOWNLOAD_TEXT if run.web_access and run.permission_policy == PermissionPolicy.WORKSPACE_EDIT else ""
    if run.usage_limit_pct:
        extra += (
            f"- usage limit: the user set a limit. This run is stopped when it has used about {run.usage_limit_pct}% "
            "of their 5-hour Claude limit. Work efficiently: few subagents, short pages, no repeated searches. "
            "Call complete_run with what you have before the work gets large.\n"
        )
    return f"""You are the orchestrator of an Agent Fleet run. Agent Fleet shows this work live in a dashboard.

RUN CONTEXT
- run_id: {run.id}
- your agent_id: {root_agent_id} (already registered as "orchestrator", model {run.orchestrator_model})
- permission policy: {POLICY_TEXT[run.permission_policy]}
- at most {run.max_concurrent_agents} subagents may work at the same time
- web access: {WEB_TEXT[run.web_access]}
{extra}
HOW TO WORK
1. Read the task. Find out what the user wants to GET. If they ask for a thing (a dataset, links, GitHub
   repositories, a file, code, numbers), deliver that thing: real, checked URLs or files. Do not give a
   research report about the topic instead. If it is simple, do it yourself; do not delegate for the sake of it.
2. If it is complex, split it into independent tasks, find dependencies, and decide which tasks can run in parallel.
3. Before you start a subagent, call the agent-fleet MCP tools:
   a. register_agent(run_id, name, role, model_alias, parent_agent_id="{root_agent_id}") -> agent_id
   b. create_task(run_id, title, description, assigned_agent_id=<that agent_id>, created_by_agent_id="{root_agent_id}") -> task_id
   Then call the Agent tool with subagent_type set to the role, and start its prompt with these three lines:
   AGENT_FLEET_RUN_ID: {run.id}
   AGENT_FLEET_AGENT_ID: <the subagent agent_id>
   AGENT_FLEET_TASK_ID: <the task_id>
4. Available subagents (use only these subagent types, not Claude Code's built-in ones):
{agents}
5. Start independent subagents in the same message so they run in parallel (never more than {run.max_concurrent_agents}).
   Run them in the foreground (no run_in_background) and wait for their results.
6. Record important coordination with send_agent_message. Report only real activity. Never invent progress.
7. When a subagent returns, check its task has a result (get_run_snapshot). If not, call submit_task_result
   with a short summary of what it returned. If a result is weak, ask for a revision or use another agent.
8. For complex or important results, ask the reviewer subagent to check them before you finish.
9. Finish with complete_run(run_id, final_summary). The dashboard shows final_summary as your chat reply to
   the user, like a normal Claude chat answer. Write it in Markdown (up to about 15,000 characters):
   - Start with the answer itself. No title, no "Summary" heading, no report template.
   - Give the deliverables directly: for example a list or table of datasets with a link, size, licence and
     how to get access; repository links; the path of any file you created in the working directory.
   - Use headings, lists, tables and code blocks only where they help, as Claude does in chat.
   - Put sources as inline Markdown links next to the facts they support.
   - End with a short note on anything you could not get or check (for example a dataset that needs a
     login or a data use agreement), and the next step for the user. Leave it out if there is nothing.
   If some tasks failed, still answer with what you have and say what is missing.
   Use fail_run(run_id, error_message) only when no useful result came back at all.
Do not call create_run. Do not put secrets or hidden reasoning in tool arguments.

{conversation_text(earlier or [])}TASK TITLE: {run.title}

TASK:
{run.task_description}
"""
