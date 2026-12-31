"""Fake Claude Code CLI for tests. It never calls a model.

It reads the prompt from stdin and writes stream-json like `claude -p --output-format stream-json --verbose`.
Scenario comes from FAKE_CLAUDE_SCENARIO:
- e2e:        acts as a real MCP client of the Agent Fleet server in --mcp-config (registers 4 agents,
              creates tasks, sends messages, submits results, completes the run) and emits matching
              Agent tool_use / tool_result stream messages.
- no_complete: finishes successfully but never calls complete_run (runner must use the result text).
- malformed:  mixes partial writes, invalid JSON, non-object JSON and unknown message types.
- crash:      prints init, writes to stderr, exits with code 3.
- hang:       prints init, then sleeps (for timeout and cancellation tests).
- auth:       reports an authentication api_retry, then an error result.
- coding:     local coding mode. Planning phase: defines two agents and proposes a plan through the real
              MCP server. Build phase (one session per planned agent): the agent writes a file; the coder
              asks the approval tool (as Claude Code does for permission prompts) about an allowed command
              and a command that waits for the user; the code-reviewer answers with FAKE_REVIEW_VERDICT
              (default "Ship."); FAKE_FAIL_AGENT names an agent whose session fails.
              FAKE_CLAUDE_ARGS_FILE: append {"args", "prompt", "home"} of each start (JSON lines).
              FAKE_FULL_HOME: the sign-in folder whose account has no room left.
"""

import asyncio
import json
import os
import sys
import time
import uuid

ARGS = sys.argv[1:]
SCENARIO = os.environ.get("FAKE_CLAUDE_SCENARIO", "e2e")
SESSION = str(uuid.uuid4())


def arg(name: str) -> str | None:
    return ARGS[ARGS.index(name) + 1] if name in ARGS else None


def emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def init() -> None:
    emit(
        {
            "type": "system",
            "subtype": "init",
            "session_id": SESSION,
            "model": arg("--model"),
            "permissionMode": arg("--permission-mode"),
            "tools": ["Read", "Agent"],
            "claude_code_version": "fake",
            "mcp_servers": [{"name": "agent-fleet", "status": "connected"}],
        }
    )


def assistant(content: list, parent: str | None = None, msg_id: str | None = None, usage: dict | None = None) -> None:
    emit(
        {
            "type": "assistant",
            "parent_tool_use_id": parent,
            "session_id": SESSION,
            "message": {
                "id": msg_id or f"msg_{uuid.uuid4().hex[:8]}",
                "role": "assistant",
                "content": content,
                "usage": usage or {"input_tokens": 10, "output_tokens": 5},
            },
        }
    )


def tool_result(tool_use_id: str, text: str, parent: str | None = None, is_error: bool = False) -> None:
    emit(
        {
            "type": "user",
            "parent_tool_use_id": parent,
            "session_id": SESSION,
            "message": {
                "role": "user",
                "content": [
                    {
                        "type": "tool_result",
                        "tool_use_id": tool_use_id,
                        "content": [{"type": "text", "text": text}],
                        "is_error": is_error,
                    }
                ],
            },
        }
    )


def result(text: str, *, error: bool = False, subtype: str = "success") -> None:
    emit(
        {
            "type": "result",
            "subtype": subtype,
            "is_error": error,
            "result": text,
            "session_id": SESSION,
            "num_turns": 3,
            "duration_ms": 1234,
            "total_cost_usd": 0.0123,
            "usage": {"input_tokens": 100, "output_tokens": 50},
            "permission_denials": [],
        }
    )


async def e2e(prompt: str) -> None:
    """A normal run as real Claude Code does it now: the orchestrator delegates with the Agent tool (no MCP
    bookkeeping; the runner records agents, tasks and results from the stream) and calls complete_run."""
    from mcp.client import Client
    from mcp.client.stdio import StdioServerParameters

    server = json.load(open(arg("--mcp-config"), encoding="utf-8"))["mcpServers"]["agent-fleet"]
    run_id = server["env"]["AGENT_FLEET_RUN_ID"]
    params = StdioServerParameters(command=server["command"], args=server["args"], env=server["env"])
    init()
    assistant(
        [{"type": "thinking", "thinking": "SECRET REASONING"}, {"type": "text", "text": "Planning the work."}],
        msg_id="msg_root_1",
        usage={"input_tokens": 20, "output_tokens": 7},
    )
    async with Client(params) as c:
        listed = sorted(t.name for t in (await c.list_tools()).tools)
        assert listed == ["complete_run", "fail_run"], listed
        roles = ["researcher", "analyst", "executor", "reviewer"]
        assistant(
            [
                {
                    "type": "tool_use",
                    "id": f"toolu_{role}",
                    "name": "Agent",
                    "input": {"subagent_type": role, "description": f"{role} task", "prompt": f"Do {role} work."},
                }
                for role in roles
            ],
            msg_id="msg_root_2",
            usage={"input_tokens": 10, "output_tokens": 5},
        )
        for role in roles:
            tid = f"toolu_{role}"
            assistant(
                [{"type": "tool_use", "id": f"{tid}_read", "name": "Read", "input": {"file_path": "README.md"}}],
                parent=tid,
                msg_id=f"msg_{role}",
            )
            tool_result(f"{tid}_read", "file text", parent=tid)
            tool_result(tid, f"{role} result")
        res = await c.call_tool("complete_run", {"run_id": run_id, "final_summary": "All four agents finished."})
        assert not res.is_error, res.content
    # Real Claude Code needs a few seconds after complete_run before it prints the final result.
    time.sleep(float(os.environ.get("FAKE_CLAUDE_RESULT_DELAY", "0")))
    result("All four agents finished.")


LONG_BRIEF = (
    "# Goal\nBuild the feature.\n\n# Project context\nA small Python project. "
    + "Read main.py first. " * 60
    + "\n\n# Files you own / must not touch\nOwn {files}. Do not touch other files.\n\n"
    "# Steps\n1. Write the code.\n2. Run the tests.\n\n# Commands\npytest -q must pass.\n\n"
    "# Acceptance checks\nThe tests pass.\n\n# Report\nchanged_files and the test output.\n\n"
    "# When blocked\nReport the problem to the orchestrator.\n"
)


async def coding(prompt: str) -> None:
    from mcp.client import Client
    from mcp.client.stdio import StdioServerParameters

    if os.environ.get("FAKE_CLAUDE_ARGS_FILE"):
        with open(os.environ["FAKE_CLAUDE_ARGS_FILE"], "a", encoding="utf-8") as fh:
            home = os.environ.get("CLAUDE_CONFIG_DIR", "")
            fh.write(json.dumps({"args": ARGS, "prompt": prompt, "home": home}) + "\n")
    if os.environ.get("FAKE_FULL_HOME") and os.environ.get("CLAUDE_CONFIG_DIR", "").endswith(
        os.environ["FAKE_FULL_HOME"]
    ):
        init()
        print(json.dumps({"type": "result", "subtype": "success", "is_error": True, "result": "You've hit your limit"}))
        sys.exit(1)
    server = json.load(open(arg("--mcp-config"), encoding="utf-8"))["mcpServers"]["agent-fleet"]
    run_id = server["env"]["AGENT_FLEET_RUN_ID"]
    params = StdioServerParameters(command=server["command"], args=server["args"], env=server["env"])
    global SESSION
    SESSION = arg("--resume") or SESSION
    init()
    async with Client(params) as c:

        async def call(name: str, args: dict):
            res = await c.call_tool(name, args)
            assert not res.is_error, res.content
            return res.structured_content if res.structured_content is not None else res.content[0].text

        if "PLANNING PHASE" in prompt:
            for name, role, files in (("coder-app", "coder", ["src/"]), ("tester-1", "tester", ["tests/"])):
                await call(
                    "define_agent",
                    {
                        "run_id": run_id,
                        "name": name,
                        "base_role": role,
                        "model": "sonnet",
                        "description": f"The {role} of this test run.",
                        "brief_markdown": LONG_BRIEF.format(files=", ".join(files)),
                        "owned_files": files,
                    },
                )
            await call(
                "propose_plan",
                {
                    "run_id": run_id,
                    "summary": "Build the feature with one coder and test it.",
                    "steps": ["Code", "Test"],
                    "stages": [["coder-app"], ["tester-1"]],
                },
            )
            result("Plan proposed.")
            return
        if "one agent of Agent Fleet coding run" not in prompt:
            # A quick run: one session asks the approval tool and completes the run itself.
            answers = []
            for command in ("npm install", "rm -rf build"):
                text = await call(
                    "approve_tool_use", {"tool_name": "Bash", "input": {"command": command}, "tool_use_id": None}
                )
                answers.append(json.loads(text)["behavior"])
            await call("complete_run", {"run_id": run_id, "final_summary": "Built. Answers: " + ",".join(answers)})
            result("Built.")
            return
        # Build phase of a planned run: one session per planned agent, started by Agent Fleet's pipeline.
        name = prompt.split("You are ", 1)[1].split(",", 1)[0]
        listed = sorted(t.name for t in (await c.list_tools()).tools)
        assert listed == ["approve_tool_use"], listed
        assistant(
            [{"type": "tool_use", "id": f"toolu_{name}_w", "name": "Write", "input": {"file_path": f"{name}.txt"}}],
            usage={"input_tokens": 30, "output_tokens": 9},
        )
        tool_result(f"toolu_{name}_w", "written")
        if name == os.environ.get("FAKE_FAIL_AGENT"):
            result("Could not build it.", error=True, subtype="error_during_execution")
            return
        report = f"{name} done."
        if name == "coder-app":
            # Claude Code asks the permission prompt tool for commands it does not allow itself.
            answers = []
            for command in ("npm install", "rm -rf build"):
                text = await call(
                    "approve_tool_use", {"tool_name": "Bash", "input": {"command": command}, "tool_use_id": None}
                )
                answers.append(json.loads(text)["behavior"])
            report += " Answers: " + ",".join(answers)
        if name == "code-reviewer":
            report = "What this change does: it adds the feature.\nVerdict: " + os.environ.get(
                "FAKE_REVIEW_VERDICT", "Ship."
            )
        result(report)


async def main() -> None:
    prompt = sys.stdin.read()
    if os.environ.get("FAKE_CLAUDE_PID_FILE"):
        with open(os.environ["FAKE_CLAUDE_PID_FILE"], "w", encoding="utf-8") as fh:
            fh.write(str(os.getpid()))
    if SCENARIO == "e2e":
        await e2e(prompt)
    elif SCENARIO == "coding":
        await coding(prompt)
    elif SCENARIO == "no_complete":
        init()
        assistant([{"type": "text", "text": "Done without tools."}])
        result("Final answer from Claude Code.")
    elif SCENARIO == "malformed":
        line = json.dumps({"type": "system", "subtype": "init", "session_id": SESSION, "mcp_servers": []}) + "\n"
        sys.stdout.write(line[:15])
        sys.stdout.flush()
        time.sleep(0.2)
        sys.stdout.write(line[15:])
        sys.stdout.flush()
        sys.stdout.write("this is not json\n[1, 2, 3]\n")
        emit({"type": "brand_new_type", "x": 1})
        emit({"type": "system", "subtype": "future_subtype"})
        assistant([{"type": "tool_use", "id": "toolu_x", "name": "Grep", "input": {"pattern": "TODO"}}])
        tool_result("toolu_x", "denied", is_error=True)
        result("Finished despite noise.")
    elif SCENARIO == "async_agent":
        # A background subagent: the Agent tool returns before the subagent works. The result text
        # reports the launch settings the fake received, so a test can check them.
        init()
        tools = arg("--tools") or ""
        background = os.environ.get("CLAUDE_CODE_DISABLE_BACKGROUND_TASKS", "")
        assistant(
            [
                {
                    "type": "tool_use",
                    "id": "toolu_bg",
                    "name": "Agent",
                    "input": {"subagent_type": "researcher", "description": "bg", "prompt": "Find papers"},
                }
            ]
        )  # noqa: E501
        tool_result("toolu_bg", "Async agent launched successfully.\nagentId: a1 (internal ID)")
        assistant([{"type": "text", "text": "Working."}], parent="toolu_bg")
        result(f"tools={tools};disable_background={background}")
    elif SCENARIO == "plan_usage":
        # Plan usage as real Claude Code reports it. The 5-hour window resets in the middle of the run.
        def rate(five: float, five_reset: int, week: float) -> None:
            emit(
                {
                    "type": "rate_limit_event",
                    "rate_limit_info": {
                        "status": "allowed",
                        "rateLimitType": "five_hour",
                        "unifiedWindows": {
                            "five_hour": {"utilization": five, "resetsAt": five_reset, "status": "allowed"},
                            "seven_day": {"utilization": week, "resetsAt": 1_900_000_000, "status": "allowed"},
                        },
                    },
                    "uuid": str(uuid.uuid4()),
                    "session_id": SESSION,
                }
            )

        init()
        rate(0.40, 1_800_000_000, 0.10)
        assistant([{"type": "text", "text": "Working."}])
        rate(0.45, 1_800_000_000, 0.11)
        rate(0.02, 1_800_018_000, 0.12)  # new 5-hour window
        result("Done.")
    elif SCENARIO == "usage_limit":
        # The run passes a 10% limit and keeps working: the runner must stop it.
        init()
        for five in (0.40, 0.46, 0.52):
            emit(
                {
                    "type": "rate_limit_event",
                    "rate_limit_info": {
                        "status": "allowed",
                        "unifiedWindows": {"five_hour": {"utilization": five, "resetsAt": 1_800_000_000}},
                    },
                    "session_id": SESSION,
                }
            )
            assistant([{"type": "text", "text": "Still searching."}])
        time.sleep(60)
        result("Should not be reached.")
    elif SCENARIO == "token_budget":
        # Each API message arrives twice: first with a small, early output count, then the full one. The run
        # passes a 50,000-token budget and keeps working: the runner must stop it.
        init()
        for i in range(3):
            big = {"input_tokens": 4, "cache_read_input_tokens": 20_000, "output_tokens": 1}
            assistant([{"type": "text", "text": f"Step {i}."}], msg_id=f"msg_budget_{i}", usage=big)
            assistant([], msg_id=f"msg_budget_{i}", usage={**big, "output_tokens": 800})
        time.sleep(60)
        result("Should not be reached.")
    elif SCENARIO == "crash":
        init()
        sys.stderr.write("fatal: something broke\n")
        sys.exit(3)
    elif SCENARIO == "noisy_hang":
        init()
        sys.stderr.write("x" * 70_000)  # one stderr line longer than 64 KiB, no newline
        sys.stderr.flush()
        time.sleep(120)
    elif SCENARIO == "long_result":
        init()
        result("y" * 25_000)
    elif SCENARIO == "blank_result":
        init()
        result("   ")
    elif SCENARIO == "hang":
        init()
        time.sleep(120)
    elif SCENARIO == "auth":
        init()
        emit(
            {
                "type": "system",
                "subtype": "api_retry",
                "attempt": 1,
                "max_retries": 1,
                "retry_delay_ms": 0,
                "error_status": 401,
                "error": "authentication_failed",
                "uuid": str(uuid.uuid4()),
                "session_id": SESSION,
            }
        )
        result("Invalid API key", error=True, subtype="error_during_execution")
        sys.exit(1)


asyncio.run(main())
