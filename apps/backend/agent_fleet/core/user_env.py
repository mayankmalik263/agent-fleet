"""The environment for programs that work on the user's project."""

import os
import sys
from pathlib import Path


def user_env() -> dict[str, str]:
    """The user's environment without Agent Fleet's own Python environment.

    `uv run` puts Agent Fleet's virtual environment first on PATH. An agent would then start that Python: it lacks the
    packages of the project, and a sandbox may not start it at all.
    """
    env = dict(os.environ)
    if sys.prefix == sys.base_prefix:
        return env
    own = Path(sys.prefix).resolve()
    keep = []
    for part in env.get("PATH", "").split(os.pathsep):
        try:
            inside = bool(part) and Path(part).resolve().is_relative_to(own)
        except OSError:
            inside = False
        if not inside:
            keep.append(part)
    env["PATH"] = os.pathsep.join(keep)
    active = env.get("VIRTUAL_ENV")
    if active and Path(active).resolve() == own:
        del env["VIRTUAL_ENV"]
    return env
