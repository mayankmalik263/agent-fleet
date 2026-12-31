"""A small stand-in for an AI tool. The prompt decides what it does (first matching word)."""

import json
import os
import sys
import time


def say(**message):
    print(json.dumps(message), flush=True)


def main() -> None:
    args = sys.argv[1:]
    label, session = args[0], args[1] if len(args) > 1 else ""
    prompt = sys.stdin.read()
    say(k="session", text=session or f"s-{label}")
    if "LIMIT" in prompt and label != "Work":
        say(k="error", text="You've hit your usage limit.", status="limit")
        return
    if "SLOW" in prompt.rsplit("new message:", 1)[-1]:
        say(k="delta", text="thinking")
        time.sleep(30)
    if "CRASH" in prompt:
        print("boom: something broke", file=sys.stderr)
        sys.exit(3)
    if os.environ.get("FAKE_REFUSES") or ("RISKY" in prompt and "allowed" not in label):
        say(k="denied", tool="Bash", detail="npm publish", call_id="Bash(npm publish)")
    say(k="tool", tool="Edit", detail="a.txt", path="a.txt", call_id="1", status="running")
    say(k="tool", call_id="1", status="done")
    say(k="usage", input_tokens=100, output_tokens=7)
    known = "knows the past" if "<conversation>" in prompt else "fresh"
    resumed = "resumed" if session else "new"
    say(k="final", text=f"{label} answers ({known}, {resumed})")


main()
