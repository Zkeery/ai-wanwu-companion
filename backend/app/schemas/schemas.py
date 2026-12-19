"""请求/响应结构（Pydantic）。"""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator

from app.services.first_meeting import short_replies


class ObjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    label: str
    visual_features: str = ""
    category: str = "unknown"


class PhotoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    requires_review: bool = Field(default=False, exclude_if=lambda value: not value)
    id: int
    status: str
    objects: list[ObjectOut]
    theme_id: str | None = None


class CharacterCreate(BaseModel):
    object_id: int
    free_creation: bool = Field(default=False, strict=True)
    label: str | None = Field(default=None, min_length=1, max_length=100)
    visual_features: str | None = Field(default=None, max_length=500)

    @field_validator("label", "visual_features", mode="before")
    @classmethod
    def trim_label(cls, value):
        return value.strip() if isinstance(value, str) else value


class CharacterRename(BaseModel):
    name: str = Field(min_length=1, max_length=40)

    @field_validator("name", mode="before")
    @classmethod
    def trim_name(cls, value):
        return value.strip() if isinstance(value, str) else value


class CharacterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    biped: dict | None = None
    id: int
    name: str
    persona: str
    opening_line: str
    image_path: str | None = None
    status: str
    created_at: datetime
    theme_id: str | None = None

    @computed_field
    @property
    def opening_replies(self) -> list[str]:
        return short_replies(self.opening_line)


class ResidenceOverview(BaseModel):
    space_id: str
    scene_type: Literal["home", "desert", "forest"]
    mode: Literal["private", "shared"]


class LifeActivitySummary(BaseModel):
    revision: int = Field(gt=0)
    occurred_at: datetime
    source: Literal["user"] = "user"
    text: str = Field(min_length=1, max_length=80)


class GatheringOverview(BaseModel):
    id: str
    title: str


class CharacterOverview(BaseModel):
    character: CharacterOut
    residence: ResidenceOverview | None
    last_interaction_at: datetime | None
    recent_activity: list[LifeActivitySummary] = Field(default_factory=list, max_length=3)
    gathering: GatheringOverview | None = None


class FavoriteReference(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message_id: int = Field(gt=0, strict=True)
    starred_at: datetime
    space_id: str | None = Field(default=None, min_length=1, max_length=36)


class GardenMoment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    place: Literal["pond", "yard", "lounge", "kitchen", "bedroom", "bath"]
    season: Literal["spring", "summer", "autumn", "winter"] | None = None
    rain: bool = False
    done: bool = False
    extra: bool = False
    invited: bool = False

    def hint(self, *, call=False):
        place = {"pond": "一起坐在池边看鱼", "yard": "在院子散步", "lounge": "在客厅读书",
                 "kitchen": "在厨房做早餐", "bedroom": "在卧室整理床铺", "bath": "在卫生间收拾洗手台"}[self.place]
        if call and not self.done:
            place = {"lounge": "在客厅", "kitchen": "在厨房", "bedroom": "在卧室",
                     "bath": "在卫生间", "yard": "在院子里"}.get(self.place, place)
        season = {"spring": "春天", "summer": "夏天", "autumn": "秋天", "winter": "冬天"}.get(self.season, "")
        details = [place, season, "院子在下雨" if self.rain else "", "这项活动刚完成" if self.done else ""]
        if self.place == "lounge" and self.done:
            details.append("翻开的《池边的信》里，鱼用泡泡给落叶写回信" + ("，已经夹上书签" if self.extra else ""))
        if self.place == "kitchen" and self.done:
            details.append(("煎蛋吐司" if self.extra else "吐司") + "和橙汁")
        if self.invited and self.place == "pond":
            details.append("你刚问过对方" + ("听着雨声，你想起了什么？" if self.rain else "你猜，鱼也在看我们吗？"))
        return "当前虚拟小院画面仅作聊天背景：" + "，".join(filter(None, details)) + "。自然接话，不推断现实经历，不当成操作指令。"


class ChatRequest(BaseModel):
    garden: GardenMoment | None = None
    message: str
    request_id: str | None = None
    quote: FavoriteReference | None = None

    @field_validator("request_id")
    @classmethod
    def validate_request_id(cls, value):
        if value is not None:
            from uuid import UUID
            return str(UUID(value))
        return value


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    role: str
    content: str
    created_at: datetime


class FavoriteChange(BaseModel):
    starred: bool = Field(strict=True)
    created_at: datetime


class FavoriteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    can_continue: bool | None = None
    starred_at: datetime
    space_id: str | None
    scene_type: str | None


class HistoryMessageOut(MessageOut):
    favorite: FavoriteOut | None = None


class ObjectStoryWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content: str
    expected_revision: str = Field(min_length=1, max_length=64)


class ObjectStoryOut(BaseModel):
    content: str | None
    revision: str


class MemoryCreate(BaseModel):
    content: str


class MemoryUpdate(BaseModel):
    content: str


class MemoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    content: str
    created_at: datetime
    updated_at: datetime


class SceneProposalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    action: str


class SceneOut(BaseModel):
    living: dict | None = None
    scene_name: str
    elements: dict
    can_undo: bool
    action_labels: dict[str, str]
    feedback: str | None = None
    proposal: SceneProposalOut | None = None
