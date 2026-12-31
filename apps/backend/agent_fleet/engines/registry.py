"""All engines, by id."""

from ..core.errors import ValidationFailedError
from .antigravity import AntigravityEngine
from .base import Engine
from .claude import ClaudeEngine
from .codex import CodexEngine
from .deepseek import DeepSeekEngine

ENGINES: dict[str, Engine] = {
    engine.id: engine for engine in (ClaudeEngine(), CodexEngine(), AntigravityEngine(), DeepSeekEngine())
}


def all_engines() -> list[Engine]:
    return list(ENGINES.values())


def get_engine(engine_id: str) -> Engine:
    engine = ENGINES.get(engine_id)
    if engine is None:
        raise ValidationFailedError(f"Unknown tool '{engine_id[:40]}'. Use one of: {', '.join(ENGINES)}")
    return engine
