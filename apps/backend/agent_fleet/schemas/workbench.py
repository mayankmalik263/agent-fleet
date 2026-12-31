"""Requests and answers of the accounts, chats, schedules and projects API."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ModeName = Literal["read", "edit", "auto"]
MESSAGE_CHARS = 100_000


class AccountCreate(BaseModel):
    engine: str = Field(max_length=32)
    label: str = Field(min_length=1, max_length=80)
    home: str | None = Field(default=None, max_length=1_000, description="A sign-in folder that /accounts found")
    provider: str | None = Field(default=None, max_length=120, description="DeepSeek Harness: the free provider")


class AccountUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=80)
    enabled: bool | None = None


class AccountOrder(BaseModel):
    ids: list[str] = Field(max_length=100)


class RolePick(BaseModel):
    account_id: str | None = None
    model: str = Field(default="", max_length=120)


class RolesUpdate(BaseModel):
    roles: dict[str, RolePick | None]


class ChatCreate(BaseModel):
    message: str = Field(min_length=1, max_length=MESSAGE_CHARS)
    account_id: str
    folder: str | None = Field(default=None, max_length=1_000)
    model: str = Field(default="", max_length=120)
    mode: ModeName = "edit"


class ChatSend(BaseModel):
    message: str = Field(min_length=1, max_length=MESSAGE_CHARS)
    account_id: str | None = None
    model: str | None = Field(default=None, max_length=120)
    mode: ModeName | None = None


class ChatGoOn(BaseModel):
    account_id: str
    model: str = Field(default="", max_length=120)


class ChatAllow(BaseModel):
    rule: str = Field(min_length=1, max_length=8_000)


class ChatUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    archived: bool | None = None
    seen: bool = False


class ChatTurnRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    position: int
    status: str
    message: str
    account_id: str | None
    account_label: str
    engine: str
    model: str
    mode: str
    handed_over: bool
    items_json: list[dict[str, Any]]
    denied_json: list[dict[str, Any]]
    answer: str | None
    error: str | None
    input_tokens: int
    output_tokens: int
    created_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


class ChatRow(BaseModel):
    id: str
    title: str
    folder: str | None
    account_id: str | None
    model: str
    mode: str
    updated_at: datetime
    status: str
    engine: str
    account_label: str
    waiting: int
    for_you: bool


class ChatRead(ChatRow):
    archived: bool
    turns: list[ChatTurnRead]


class ScheduleCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    message: str = Field(min_length=1, max_length=MESSAGE_CHARS)
    account_id: str
    every_minutes: int = Field(ge=15, le=60 * 24 * 31)
    folder: str | None = Field(default=None, max_length=1_000)
    model: str = Field(default="", max_length=120)
    mode: ModeName = "read"


class ScheduleUpdate(BaseModel):
    enabled: bool


class ScheduleRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    folder: str | None
    message: str
    account_id: str
    model: str
    mode: str
    every_minutes: int
    enabled: bool
    next_at: datetime
    last_at: datetime | None
    last_chat_id: str | None


class ProjectFolder(BaseModel):
    folder: str = Field(min_length=1, max_length=1_000)


class ProjectSetup(ProjectFolder):
    write: bool = Field(default=False, description="false: only show the files; true: add the new files")


class WorkflowStart(BaseModel):
    folder: str | None = Field(default=None, max_length=1_000)
    factory: str = Field(max_length=40)
    workflow: str = Field(max_length=80)
    subject: str = Field(default="", max_length=20_000)
    account_id: str
    model: str = Field(default="", max_length=120)
    mode: ModeName = "edit"
