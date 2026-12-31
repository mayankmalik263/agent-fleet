# ruff: noqa: E501  (prompt text)
"""The orchestrator prompt for dashboard-started runs. It is sent on stdin (no command-line length or
quoting limits). It gives Claude Code the run context and the Agent Fleet reporting rules."""

from ..core.enums import PermissionPolicy
from ..models import Run
from .agent_defs import AgentDefinition
from .coding_rules import CODING_RULES, QUICK_CHECK
from .website import is_website_task, website_rules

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


def _agent_names(defs: dict[str, AgentDefinition]) -> str:
    return ", ".join(f"{d.name} ({d.model})" for d in defs.values()) or "none"


FINAL_ANSWER_TEXT = """Finish with complete_run(run_id, final_summary). The dashboard shows final_summary as your chat reply
to the user. Markdown, up to about 15,000 characters: start with the answer itself (no title, no report
template); give the deliverables directly (links with size, licence and access; file paths you created);
sources as inline links; end with a short note on what you could not get or check. If some work failed,
still answer with what you have. Use fail_run(run_id, error_message) only when nothing useful came back."""


def budget_text(run: Run) -> str:
    """One prompt line about the run's token budget, or nothing."""
    if not run.token_budget:
        return ""
    return (
        f"- token budget: this run stops when all agents together used {run.token_budget:,} tokens. Keep briefs, "
        "pages and file reads short; never read a file twice.\n"
    )


def build_prompt(
    run: Run, root_agent_id: str, defs: dict[str, AgentDefinition], earlier: list[Run] | None = None
) -> str:
    extra = DOWNLOAD_TEXT if run.web_access and run.permission_policy == PermissionPolicy.WORKSPACE_EDIT else ""
    if run.usage_limit_pct:
        extra += (
            f"- usage limit: this run stops at about {run.usage_limit_pct}% of the user's 5-hour Claude limit. "
            "Use few subagents and short pages. Call complete_run with what you have before the work gets large.\n"
        )
    extra += budget_text(run)
    return f"""You are the orchestrator of an Agent Fleet run (run_id {run.id}). The dashboard records your work
and your subagents' work automatically: do not report progress yourself.

- permission policy: {POLICY_TEXT[run.permission_policy]}
- at most {run.max_concurrent_agents} subagents at the same time
- web access: {WEB_TEXT[run.web_access]}
{extra}
HOW TO WORK
1. Find out what the user wants to GET. If they ask for a thing (a dataset, links, repositories, a file,
   code, numbers), deliver that thing: real, checked URLs or files, not a report about the topic.
2. If the task is simple, do it yourself. Delegate only when parallel work really helps.
3. To delegate, call the Agent tool with one of these subagent types: {_agent_names(defs)}. Give each one an
   exact, self-contained prompt: what to find or make, where, and what to return. Start independent
   subagents in the same message (foreground, never run_in_background) and wait for their results.
4. If a result is weak, ask for a revision. For important results, let the reviewer check them.
5. {FINAL_ANSWER_TEXT}
Do not put secrets or hidden reasoning in tool arguments.

{conversation_text(earlier or [])}TASK TITLE: {run.title}

TASK:
{run.task_description}
"""


# ---------------------------------------------------------------------- local coding mode
BRIEF_TEMPLATE = """# Goal
One or two sentences: what to achieve and why.

# Context
Only what this agent needs: stack and versions, the conventions to follow, and the existing code it must use,
pasted as short snippets (interfaces, signatures, a function it calls) so it does not read whole files.

# Files you own / must not touch
The exact paths it creates or changes. Then the paths it must not touch.

# Steps
Numbered, one action each. For each file: the functions or components, their exact signatures, and the
behavior (inputs, outputs, errors, edge cases). Describe the code; do not write all of it.

# Commands
The exact commands to run (tests, build, lint) and the expected result.

# Acceptance checks
Checkable statements, each with its check: a command and the expected result, or a test to write ("write a
test that fails without the fix, then make it pass"). Name the edge cases (empty, zero, limits, rounding).
Then a budget, for example: Finish in about 6 tool calls; do not explore the project."""


def _skills_text(skills: list[tuple[str, str]]) -> str:
    if not skills:
        return "No skills are allowed for this run. Leave skills empty."
    lines = "\n".join(f"   - {name}: {description or '(no description)'}" for name, description in skills)
    return "Skills the user allows (give them only to agents whose work fits, for example UI work):\n" + lines


def build_planning_prompt(
    run: Run,
    root_agent_id: str,
    defs: dict[str, AgentDefinition],
    skills: list[tuple[str, str]],
    earlier: list[Run] | None = None,
    listing: str = "",
) -> str:
    folder = run.workspace_path or "the run's own new folder (empty: the user wants something new)"
    files = f"PROJECT FILES (listed by Agent Fleet; do not list them again)\n{listing}\n\n" if listing else ""
    website = (
        website_rules([name for name, _ in skills], run.web_access)
        if is_website_task(run.title, run.task_description)
        else ""
    )
    return f"""You are the orchestrator of an Agent Fleet CODING run (run_id {run.id}). This is the PLANNING PHASE.

- project folder (your working directory): {folder}
- in this phase you can only READ (Read, Grep, Glob{", WebSearch, WebFetch" if run.web_access else ""}).
- in the build phase at most {run.max_concurrent_agents} agents work at the same time.
{budget_text(run)}- after your plan, the user reviews it in the dashboard. After approval, Agent Fleet runs the build ITSELF:
  each agent you define runs as its own short session in the order you give (stages). You are NOT called
  again. An agent knows only its brief, the user's task, the plan summary and the short reports of the
  agents before it. Agents hand over work through files in the project folder.

YOUR JOB (short and exact: this plan is your only turn)
1. Read only what the task touches: the relevant code, its callers, its tests, and how to build and test.
   The file list is below, so do not explore. Aim for at most about 8 file reads; read no file twice.
2. Think before you plan. Write down your assumptions where the task is not explicit. If the task can mean
   two different things, or something important is missing, add up to 3 short questions for the user and
   plan for the simplest reasonable answer meanwhile. If a simpler approach than the one asked for exists,
   say so in the summary. Plan the smallest complete change: no features, options or dependencies that
   the task does not ask for; never cut input checks, error handling, security or tests.
3. Split the work into as FEW agents as the job needs. A small change needs one coder (and maybe a tester).
   Parallel coders must own different files.
4. Define each agent with define_agent(run_id, name, base_role, model, description, brief_markdown,
   owned_files, tools, skills). Fixed roles for base_role: {_agent_names(defs)}; or "custom" with a tools list.
   model: sonnet for designer, coders, reviewer and custom builders; haiku for the tester, research and very
   small tasks. NEVER opus. Give every file to ONE writing agent (owned_files); Agent Fleet refuses overlaps.
   {_skills_text(skills)}
5. THE BRIEF DOES THE THINKING. You read the code once, so the agent does not have to. Each brief must be
   EXACT: real paths, exact signatures and data shapes, the snippets of existing code it needs, the exact
   commands and expected results, the files it hands over to later agents, and a tool-call budget. Exact,
   not long: aim for 1,000-3,000 characters (Agent Fleet refuses under 400 or over 12,000). Do not paste the
   full code you want: describe it precisely. Sections (Markdown headings):
{BRIEF_TEMPLATE}
   The agents already follow shared coding rules (smallest complete change, edge cases, tests); do not
   repeat them in the briefs. Do not define a code-reviewer: use the review switch below.
6. Call propose_plan(run_id, summary, steps, stages, review, assumptions, questions).
   - stages: the build order, for example [["designer"], ["coder-api", "coder-ui"], ["tester"]]. Stages run
     one after another; the agents of one stage run at the same time. An agent that needs another agent's
     files goes in a later stage. Each agent exactly once.
   - review: true adds a code-reviewer after the last stage (one fix round if it finds a real bug). Use false
     for websites and very small changes.
   - summary: what will be built and the checks; assumptions and questions: empty lists when there are none.
7. Then STOP with one short line. Do not call complete_run.
If the task needs no code changes (for example a question about the project), answer it with
complete_run(run_id, final_summary) instead.
Do not put secrets or hidden reasoning in tool arguments.
{website}
{files}{conversation_text(earlier or [])}TASK TITLE: {run.title}

TASK:
{run.task_description}
"""


def build_revision_prompt(run: Run, message: str) -> str:
    return f"""The user reviewed your plan and asks for changes. You are still in the PLANNING PHASE of run {run.id}.

THE USER'S MESSAGE:
{message}

Change the plan: define_agent again for each agent that changes (same name replaces it), remove_agent for
agents that are no longer needed, then propose_plan again with the full new summary, steps and stages.
Then STOP and end your turn with one short line.
"""


COMMIT_TEXT = """Commit only when a real test run in this build passed. If the tests did not run, failed, or a needed command
was denied, do NOT commit: leave the changes on the branch and say so. To commit, run `git add -A` and then
`git commit -m "<clear message>"` with Bash, once (the user approves it in the dashboard). If the user
denies it, do not ask again. Never push."""

# The reports of earlier agents in a pipeline agent's prompt: enough to continue, not their whole work.
REPORT_CHARS = 1_500
REPORTS_CHARS = 8_000

APPROVAL_TEXT = """Some commands wait for the user's approval in the dashboard (Git changes, deleting files, unknown
commands). Wait for the answer. Never send the same command again while it waits or after a denial."""


REFUSED_TEXT = """Nobody can answer you during this work. Your tool refuses some commands (Git changes, deleting files,
unknown commands). Do not try to go around a refusal: do the rest, and name the command in your report."""


def _branch_text(run: Run) -> str:
    if run.git_branch:
        return f"Agent Fleet made the Git branch {run.git_branch}. All work happens on it."
    return "The folder is not a Git repository, so changes cannot be undone with Git. Work carefully."


def build_quick_prompt(run: Run, earlier: list[Run] | None = None, *, own_tools: bool = True) -> str:
    """A quick coding run: one session does the task itself, without planning or subagents.
    own_tools: the session has Agent Fleet's tools (Claude Code). The other tools only give their answer."""
    ending = "a short chat answer with what changed, the files, the"
    if own_tools:
        approval, commit = APPROVAL_TEXT, COMMIT_TEXT
        finish = f"Finish with complete_run(run_id, final_summary): {ending}"
        fail = " Use fail_run only when nothing\n   useful was done."
    else:
        approval, commit = REFUSED_TEXT, "Do not commit and do not push: the user checks the branch and commits."
        finish, fail = f"Your last message is the answer that the user reads: {ending}", ""
    folder = run.workspace_path or "the run's own new folder"
    return f"""You do a small coding task in an Agent Fleet run (run_id {run.id}). The dashboard records your work.

- project folder (your working directory): {folder}
- {_branch_text(run)}
{budget_text(run)}
HOW TO WORK
1. Do the task yourself. Do not start subagents.
2. Read the files the task touches and their callers. Do not explore the rest of the project.
3. Make the change and its tests, then run the project's whole test suite (or a quick check if there are
   no tests).
4. {QUICK_CHECK}
5. {approval}
6. {commit}
7. {finish}
   commands and their real results, the branch, your assumptions where the task was not explicit, and what
   is still open.{fail}
Do not put secrets or hidden reasoning in tool arguments.

{CODING_RULES}

{conversation_text(earlier or [])}TASK TITLE: {run.title}

TASK:
{run.task_description}
"""


def build_agent_prompt(
    run: Run,
    name: str,
    role_prompt: str,
    skills: list[str],
    reports: list[tuple[str, str]],
    extra: str = "",
    *,
    skill_files: list[str] | None = None,
) -> str:
    """The prompt of one planned agent in the build pipeline: its own session, no orchestrator.
    skill_files: the agent runs on another tool than Claude Code, so it reads its skills as files."""
    folder = run.workspace_path or "the run's own folder (your working directory)"
    plan = run.plan_json or {}
    skill_text = (
        "- skills for you (load each with the Skill tool before you start): " + ", ".join(skills) + "\n"
        if skills
        else ""
    )
    if skill_files is not None:
        skill_text = "- read these guides before you start: " + ", ".join(skill_files) + "\n" if skill_files else ""
    approval = APPROVAL_TEXT if skill_files is None else REFUSED_TEXT
    blocks: list[str] = []
    used = 0
    for agent, report in reversed(reports):
        text = report.strip() or "(no report)"
        if len(text) > REPORT_CHARS:
            text = text[:REPORT_CHARS] + "\n[... shortened; the full work is in the files]"
        block = f"### {agent}\n{text}\n"
        if used + len(block) > REPORTS_CHARS:
            break
        blocks.insert(0, block)
        used += len(block)
    earlier = "REPORTS OF THE AGENTS BEFORE YOU\n" + "\n".join(blocks) + "\n" if blocks else ""
    task = run.task_description.strip()
    if len(task) > 3_000:
        task = task[:3_000] + "\n[... shortened]"
    return f"""You are {name}, one agent of Agent Fleet coding run {run.id}. Agent Fleet started you from the plan that
the user approved. You work alone in your own session: nobody answers questions, so decide with your brief.
Agent Fleet records your work; do not report progress.

- project folder (your working directory): {folder}
- {_branch_text(run)}
{budget_text(run)}{skill_text}- {approval}
- Do not commit and do not push: the user checks the branch and commits.
- Other agents hand over their work through files in the project folder. Read the files your brief names.

THE USER'S TASK (context only; your brief says what YOU do)
{run.title}
{task}

THE APPROVED PLAN
{(plan.get("summary") or "").strip()[:2_000]}

{earlier}{extra}{role_prompt}

Do the work in your brief now. Your final answer is your report: what you did, the changed files, each check
you ran with its real result, and what is still open.
"""
