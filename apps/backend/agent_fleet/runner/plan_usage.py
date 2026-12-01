"""How much of the Claude plan limit a run used, from Claude Code's `rate_limit_event` messages.

Claude Code reports the account's plan usage while it works, for example:
    {"type": "rate_limit_event", "rate_limit_info": {"status": "allowed", "unifiedWindows": {
        "five_hour": {"utilization": 0.02, "resetsAt": 1796157600, "status": "allowed"},
        "seven_day": {"utilization": 0.0, "resetsAt": 1796684400, "status": "allowed"}}}}
`utilization` is the used share of the limit (0.02 = 2 %). These are the same numbers as the usage
bars in Claude's settings. The runner keeps the first value of the run and the latest value; the run
used the difference. If a window resets during the run, the usage before the reset is carried over.

Limits of this measure: Claude Code rounds the values to whole percents, and any other Claude use on
the same account at the same time is counted too. The dashboard says so.
"""

from typing import Any


def _fraction(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    number = float(value)
    if number > 1.0 and number <= 100.0:  # a percent instead of a fraction
        number /= 100.0
    return min(max(number, 0.0), 1.0)


def _epoch(value: Any) -> int | None:
    return int(value) if isinstance(value, int | float) and not isinstance(value, bool) and value > 0 else None


def _windows(info: dict[str, Any]) -> dict[str, dict[str, Any]]:
    unified = info.get("unifiedWindows")
    if isinstance(unified, dict) and unified:
        return {str(k)[:40]: v for k, v in unified.items() if isinstance(v, dict)}
    # Older format: one window, named by rateLimitType.
    if "utilization" in info:
        return {str(info.get("rateLimitType") or "limit")[:40]: info}
    return {}


def update_plan_usage(previous: dict[str, Any] | None, info: Any, now_iso: str) -> dict[str, Any] | None:
    """Return the new plan_usage record, or None when the message has no usable numbers."""
    if not isinstance(info, dict):
        return None
    prev_windows: dict[str, Any] = (previous or {}).get("windows") or {}
    windows: dict[str, Any] = dict(prev_windows)
    changed = False
    for name, raw in _windows(info).items():
        util = _fraction(raw.get("utilization"))
        if util is None:
            continue
        resets_at = _epoch(raw.get("resetsAt"))
        old = prev_windows.get(name)
        entry: dict[str, Any]
        if not isinstance(old, dict):
            entry = {"start": util, "latest": util, "carried": 0.0, "resets_at": resets_at, "reset_during_run": False}
        else:
            entry = dict(old)
            old_reset = old.get("resets_at")
            if resets_at and old_reset and resets_at > old_reset:
                # The window started again: keep what the run used before, count the new window from zero.
                entry["carried"] = float(old.get("carried") or 0.0) + max(
                    0.0, float(old["latest"]) - float(old["start"])
                )
                entry["start"] = 0.0
                entry["reset_during_run"] = True
            entry["latest"] = util
            entry["resets_at"] = resets_at or old_reset
        entry["used"] = round(float(entry["carried"]) + max(0.0, float(entry["latest"]) - float(entry["start"])), 4)
        entry["status"] = str(raw.get("status"))[:40] if raw.get("status") else None
        windows[name] = entry
        changed = True
    if not changed:
        return None
    return {
        "windows": windows,
        "status": str(info.get("status"))[:40] if info.get("status") else None,
        "samples": int((previous or {}).get("samples") or 0) + 1,
        "updated_at": now_iso,
        "note": "Share of the Claude plan limit, from Claude Code. Rounded to whole percents. "
        "Includes other Claude use on the same account at the same time.",
    }
