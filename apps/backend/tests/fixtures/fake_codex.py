"""Fake Codex CLI (`codex exec --json`) for tests. FAKE_CODEX_MODE: ok, limit, hang. FAKE_CODEX_FILE: saves
the arguments, the prompt, the folder and whether an API key was visible."""

import json
import os
import sys
import time

prompt = sys.stdin.buffer.read().decode("utf-8")
seen = {
    "args": sys.argv[1:],
    "prompt": prompt,
    "files": os.listdir("."),
    "api_key": "OPENAI_API_KEY" in os.environ,
}
if path := os.environ.get("FAKE_CODEX_FILE"):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(seen, f)
mode = os.environ.get("FAKE_CODEX_MODE", "ok")
if mode == "hang":
    time.sleep(60)
print(json.dumps({"type": "turn.started"}))
if mode == "limit":
    print(json.dumps({"type": "turn.failed", "error": {"message": "You've hit your usage limit."}}))
    sys.exit(1)
print("not json")
text = "It adds a file.\nVerdict: " + os.environ.get("FAKE_CODEX_VERDICT", "Ship.")
print(json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": "I start."}}))
print(json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": text}}))
print(json.dumps({"type": "turn.completed", "usage": {"input_tokens": 9000, "output_tokens": 70}}))
