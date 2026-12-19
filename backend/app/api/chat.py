"""聊天（SSE）与手动记忆管理。"""
from __future__ import annotations

import json
from contextvars import copy_context
from uuid import uuid4

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy import delete, exists, insert, literal, select, text

from app.api.deps import get_current_user
from app.api.model_availability import require_model_available
from app.core.database import SessionLocal, get_db
from app.core.errors import api_error
from app.models.models import Character, Memory, Message, MessageMark, ObjectStory, SceneAgentChat, SceneState, SceneProposal, User, _utcnow
from app.services.message_marks import (add_quote_context, find_favorite, history_message,
                                       inherit_source, remember_source, require_favorite)
from app.schemas.schemas import (
    ChatRequest,
    FavoriteChange,
    HistoryMessageOut,
    MemoryCreate,
    MemoryOut,
    MemoryUpdate,
    ObjectStoryOut,
    ObjectStoryWrite,
    MessageOut,
)
from app.services.chat import HISTORY_LIMIT, build_messages, detect_scene_action
from app.services.model_client import ModelClient
from app.services.input_limits import validate_text
from app.services import scene as scene_service
from app.services import story_context
from app.models.models import StoryUse
from app.services import scene_bridge as bridge
from app.api.living import living_store
from app.core.config import get_settings
from app.scene_agent import chat as agent_chat
from app.services.intent_routing import log_route_outcome, route_messages, route_request

router = APIRouter(prefix="/characters", tags=["chat"])
memories_router = APIRouter(prefix="/memories", tags=["memories"])


def _sse_event(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _get_character(character_id: int, db: Session, user_id: str) -> Character:
    ch = db.get(Character, character_id)
    if not ch or ch.owner_id != user_id:
        raise api_error(404, "not_found", "角色不存在")
    if ch.status != "ready":
        raise api_error(409, "character_not_ready", "角色尚未生成完成，无法聊天")
    return ch


# ---- 聊天 ----

@router.post("/{character_id}/chat", dependencies=[Depends(require_model_available)])
def chat(character_id: int, payload: ChatRequest, user: User = Depends(get_current_user),
         db: Session = Depends(get_db)):
    from app.services.daily_model_quota import guest_models
    from app.services.guest_access import accept_guest_message, is_guest
    guest = is_guest(user)
    quote = None
    receipt_id = None
    # Read the current version and bind the user's line in the same transaction.
    db.rollback()
    db.execute(text("BEGIN IMMEDIATE"))
    character = _get_character(character_id, db, user.id)
    message_text = validate_text(payload.message, "message")
    hint = payload.garden.hint() if payload.garden else None
    if payload.quote:
        if not payload.request_id:
            raise api_error(422, "missing_request", "续聊需要请求标识")
        quote = require_favorite(db, character, payload.quote)
    story_quote = bool(quote and db.get(StoryUse, quote.id))
    story = story_context.for_turn(db, character_id, message_text, story_quote)
    if payload.request_id:
        binding = {"quote": payload.quote.model_dump(mode="json")} if quote else {}
        if hint and not get_settings().scene_agent_enabled:
            # The first accepted view wins even if the user has moved on retry.
            binding["garden"] = True
        if story:
            binding["story_revision"] = story.revision
        previous = db.query(SceneAgentChat).filter_by(owner_id=user.id, request_id=payload.request_id).first()
        prior = json.loads(previous.context_json) if previous else {}
        if prior.get("garden"):
            binding["garden"] = True
        if previous and (binding or db.get(StoryUse, previous.source_message_id)):
            origin = db.get(Message, previous.source_message_id)
            if (previous.character_id != character_id or prior != binding
                    or not origin or origin.content != message_text):
                raise api_error(409, "conflict", "请求与原消息或故事版本不一致")
            if previous.status == "completed":
                return StreamingResponse(iter([_sse_event("done", json.loads(previous.result_json))]),
                                         media_type="text/event-stream")
            raise api_error(409, "in_progress" if previous.status == "running" else "chat_failed",
                            "这条续聊已有记录，请核对聊天结果。")
        if binding:
            receipt_id = str(uuid4())
    if guest:
        accept_guest_message(db, user)
    # Neither private stories nor saved lines are input for scene tools.
    if not quote and not story and get_settings().scene_agent_enabled:
        owner_id = user.id
        if guest:
            db.commit()
        else:
            db.rollback()
        return agent_chat.prepare(owner_id, character_id, message_text, payload.request_id, garden_hint=hint)

    # 先保存用户消息：即使客户端中途断开，已发送的消息也不丢失。
    user_msg = Message(character_id=character_id, role="user", content=message_text)
    db.add(user_msg)
    db.flush()
    remember_source(db, character, user_msg.id)
    if story:
        story.mark(db, user_msg.id)
    if receipt_id:
        db.add(SceneAgentChat(id=receipt_id, owner_id=user.id, request_id=payload.request_id,
                              character_id=character_id, source_message_id=user_msg.id,
                              context_json=json.dumps(binding), status="running"))
    db.execute(delete(SceneProposal).where(SceneProposal.character_id == character_id))
    if not quote and not story:
        db.commit()
        db.refresh(user_msg)
    user_message_id = user_msg.id
    user_message_created_at = user_msg.created_at

    memories = (
        db.query(Memory).filter(Memory.character_id == character_id).order_by(Memory.created_at.asc()).all()
    )
    history, first_turn = story_context.ordinary_history(db, character_id, HISTORY_LIMIT, user_message_id)
    visiting = bridge.visiting_group(db, character)
    row = bridge.current_space(db, living_store, character)
    if row:
        elements = bridge.elements_for(bridge.snapshot(living_store, row))
    else:
        scene = db.query(SceneState).filter(SceneState.character_id == character_id).first()
        elements, _ = scene_service.deserialize(scene.state_json if scene else None)
    if quote:
        history = [item for item in history if item.id != quote.id]
    messages = build_messages(character, memories, history, message_text, elements,
                              set(bridge.allowed_actions(row["scene_type"])) if row else None,
                              include_action_hint=not quote and not story and get_settings().decisions_routing_mode != "active",
                              include_opening=first_turn and not quote and not story)
    from app.services.voice import append_mood_context
    append_mood_context(db, user.id, character_id, messages)
    from app.services.life_context import append_life_context
    append_life_context(db, user.id, character_id, messages)
    if hint:
        messages[0]["content"] += "\n" + hint
    if quote and not story:
        add_quote_context(messages, quote)
    if row:
        from app.living.rules import CATALOG
        messages[0]["content"] += f"\n伙伴当前生活场景：{CATALOG[row['scene_type']]['name']}。可提议的操作：{', '.join(bridge.allowed_actions(row['scene_type']))}。不支持的操作请解释当前场景限制。"
    if story:
        story.prepare(messages)
    action = None if quote or story else detect_scene_action(message_text)
    if visiting:
        action = None
    if row and action not in bridge.allowed_actions(row["scene_type"]):
        action = None
    bound_space = row["id"] if row else None
    bound_revision = row["revision"] if row else None
    bound_epoch = character.location_epoch
    routing_actions = dict(bridge.allowed_actions(row["scene_type"])) if row and not visiting else {}
    residence = {"kind": "gathering" if visiting else row["scene_type"] if row else "none",
                 "elements": elements if row and not visiting else {},
                 "allowed_actions": routing_actions}
    routing_history = [{"role": item.role, "content": item.content} for item in history[-4:]]
    routing_key = payload.request_id or str(uuid4())
    routing_mode = "off" if quote or story else get_settings().decisions_routing_mode
    if routing_mode == "active" and action not in routing_actions:
        action = None
    routing_owner = user.id
    db.commit()

    def gen():
        session = SessionLocal()
        routing_outcome = None
        actual_flow = "ordinary:chat"
        try:
            selected_messages, selected_action = messages, action
            if routing_mode != "off":
                routing_outcome = route_request(owner_id=routing_owner, character_id=character_id,
                                      source_message_id=user_message_id, request_id=routing_key,
                                      message=message_text, history=routing_history, residence=residence,
                                      actions=routing_actions,
                                      binding={"space_id": bound_space, "revision": bound_revision, "epoch": bound_epoch})
                if routing_mode == "active":
                    route = routing_outcome.decision if routing_outcome else None
                    selected_messages, selected_action = route_messages(messages, route, action, residence)
                    if route:
                        actual_flow = "ordinary:" + route.intent
            if story:
                changed = _sse_event("error", {"error": {
                    "code": "story_changed", "message": "故事已变化，本次回复已取消，请重新提问。"}})
                if not story.current(session, character_id):
                    yield changed
                    return
                session.rollback()
                selection = "".join(ModelClient().chat_stream(selected_messages)) if story.excerpt else ""
                session.execute(text("BEGIN IMMEDIATE"))
                if not story.current(session, character_id):
                    session.rollback()
                    yield changed
                    return
                reply = story.reply(selection)
            else:
                parts: list[str] = []
                for chunk in ModelClient().chat_stream(selected_messages):
                    parts.append(chunk)
                    yield _sse_event("chunk", {"delta": chunk})
                reply = "".join(parts).strip()
            if not reply:
                raise RuntimeError("模型返回空回复")
            # 插入与原用户消息仍存在的检查在同一 SQL 中完成。
            # 清空历史后旧回复不可写回；时间戳同时防止 SQLite 重用消息 ID。
            origin_exists = exists().where(
                Message.id == user_message_id,
                Message.character_id == character_id,
                Message.created_at == user_message_created_at,
                Message.role == "user",
            )
            statement = insert(Message).from_select(
                ["character_id", "role", "content"],
                select(literal(character_id), literal("assistant"), literal(reply)).where(origin_exists),
            ).returning(Message)
            assistant_msg = session.scalars(statement).one_or_none()
            if assistant_msg is None:
                session.rollback()
                actual_flow = "ordinary:cancelled"
                yield _sse_event("error", {"error": {
                    "code": "chat_cancelled", "message": "历史已清空或角色已删除，本次回复已取消"
                }})
                return
            # 与助手回复同一事务保存；刷新可恢复，清空消息会级联删除提议。
            inherit_source(session, user_message_id, assistant_msg.id)
            if story:
                story.mark(session, assistant_msg.id)
            session.execute(delete(SceneProposal).where(SceneProposal.character_id == character_id))
            proposal = None
            current_character = session.get(Character, character_id)
            current_row = bridge.current_space(session, living_store, current_character)
            unchanged = (current_character.location_epoch == bound_epoch and
                         (current_row["id"] if current_row else None) == bound_space and
                         (current_row["revision"] if current_row else None) == bound_revision)
            if selected_action and not unchanged:
                actual_flow = "ordinary:scene_changed"
            if selected_action and unchanged:
                actual_flow = "ordinary:scene_proposal"
                proposal = {"id": str(uuid4()), "action": selected_action}
                session.add(SceneProposal(**proposal, character_id=character_id, message_id=assistant_msg.id,
                                          space_id=bound_space, space_revision=bound_revision,
                                          location_epoch=bound_epoch))
            data = MessageOut.model_validate(assistant_msg).model_dump(mode="json")
            result = {"message": data, "action": selected_action, "proposal": proposal,
                      "user_ref": {"id": user_message_id, "created_at": user_message_created_at.isoformat()}}
            if receipt_id:
                receipt = session.get(SceneAgentChat, receipt_id)
                if not receipt or receipt.status != "running":
                    raise RuntimeError("续聊已失效")
                receipt.status = "completed"
                receipt.result_json = json.dumps(result, ensure_ascii=False)
            session.commit()
            if story:
                yield _sse_event("chunk", {"delta": reply})
            yield _sse_event("done", result)
        except Exception:
            actual_flow = "ordinary:error"
            session.rollback()
            yield _sse_event(
                "error",
                {"error": {"code": "chat_failed", "message": "聊天失败，请重试"}},
            )
        finally:
            log_route_outcome(routing_outcome, actual_flow)
            session.close()
            if receipt_id:
                with SessionLocal() as cleanup:
                    cleanup.query(SceneAgentChat).filter_by(id=receipt_id, status="running").update(
                        {"status": "failed", "error_code": "interrupted"})
                    cleanup.commit()

    def guest_stream():
        # Starlette can advance a sync iterator in a fresh worker context per chunk.
        # Isolate guest accounting across all chunks, including cleanup on disconnect.
        context = copy_context()
        context.run(guest_models.set, True)
        events = gen()
        try:
            while (event := context.run(next, events, None)) is not None:
                yield event
        finally:
            context.run(events.close)

    return StreamingResponse(guest_stream() if guest else gen(), media_type="text/event-stream", headers={
        "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no",
    })


@router.get("/{character_id}/scene-favorite", response_model=HistoryMessageOut | None, response_model_exclude_none=True)
def scene_favorite(character_id: int, space_id: str, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    character = _get_character(character_id, db, user.id)
    return find_favorite(db, character, space_id=space_id)


@router.get("/{character_id}/messages", response_model=list[HistoryMessageOut], response_model_exclude_none=True)
def list_messages(character_id: int, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    _get_character(character_id, db, user.id)
    rows = db.execute(select(Message, MessageMark, story_context.outdated(character_id)).outerjoin(MessageMark).where(
        Message.character_id == character_id).order_by(Message.created_at, Message.id))
    return [history_message(message, mark, stale) for message, mark, stale in rows]


@router.put("/{character_id}/messages/{message_id}/favorite", response_model=HistoryMessageOut,
            response_model_exclude_none=True)
def set_favorite(character_id: int, message_id: int, payload: FavoriteChange,
                 user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    owner = user.id
    db.rollback()
    db.execute(text("BEGIN IMMEDIATE"))
    _get_character(character_id, db, owner)
    message = db.get(Message, message_id)
    # SQLite may reuse a deleted integer id. Reject stale tabs even on the same companion.
    if (not message or message.character_id != character_id or message.created_at != payload.created_at
            or message.role not in {"user", "assistant"} or not message.content.strip()):
        raise api_error(404, "message_not_found", "原消息已不存在，请刷新聊天记录")
    mark = db.get(MessageMark, message_id)
    if payload.starred:
        if not mark:
            mark = MessageMark(message_id=message_id)
            db.add(mark)
        if not mark.starred_at:
            mark.starred_at = _utcnow()
    elif mark:
        mark.starred_at = None
        if not mark.space_id:
            db.delete(mark)
    stale = db.scalar(select(story_context.outdated(character_id)).where(Message.id == message_id))
    result = history_message(message, mark, stale)
    db.commit()
    return result


@router.get("/{character_id}/chat/requests/{request_id}")
def get_chat_request(character_id: int, request_id: str, user: User = Depends(get_current_user)):
    return agent_chat.read_request(user.id, character_id, request_id)


@router.delete("/{character_id}/messages", status_code=204)
def clear_messages(character_id: int, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    _get_character(character_id, db, user.id)
    db.query(Message).filter(Message.character_id == character_id).delete()
    from app.services.voice import clear_audio
    clear_audio(db, character_id)
    db.commit()


# ---- 物品来历：仅在独立的私有入口读写，不混入普通记忆 ----

def _story_state(character: Character, story: ObjectStory | None) -> ObjectStoryOut:
    if story is None:
        return ObjectStoryOut(content=None, revision=f"empty-{character.id}-{character.created_at.isoformat()}")
    return ObjectStoryOut(content=story.content, revision=story.revision)


def _story_for_write(db: Session, owner: str, character_id: int, expected: str):
    db.execute(text("BEGIN IMMEDIATE"))
    character = _get_character(character_id, db, owner)
    story = db.get(ObjectStory, character_id)
    if _story_state(character, story).revision != expected:
        raise api_error(409, "story_changed", "故事已在其他页面更新，请先核对最新内容。")
    return character, story


@router.get("/{character_id}/object-story")
def get_story(character_id: int, user: User = Depends(get_current_user),
              db: Session = Depends(get_db)) -> ObjectStoryOut:
    character = _get_character(character_id, db, user.id)
    return _story_state(character, db.get(ObjectStory, character_id))


@router.put("/{character_id}/object-story")
def save_story(character_id: int, payload: ObjectStoryWrite, user: User = Depends(get_current_user),
               db: Session = Depends(get_db)) -> ObjectStoryOut:
    character, story = _story_for_write(db, user.id, character_id, payload.expected_revision)
    content = validate_text(payload.content, "memory")
    if story is None:
        story = ObjectStory(character_id=character_id)
        db.add(story)
    if story.content != content:
        story.content = content
        story.revision = str(uuid4())
    result = _story_state(character, story)
    db.commit()
    return result


@router.delete("/{character_id}/object-story")
def delete_story(character_id: int, expected_revision: str, user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)) -> ObjectStoryOut:
    character, story = _story_for_write(db, user.id, character_id, expected_revision)
    if story:
        db.delete(story)
    result = _story_state(character, None)
    db.commit()
    return result


# ---- 记忆 ----

@router.post("/{character_id}/memories", response_model=MemoryOut, status_code=201)
def create_memory(character_id: int, payload: MemoryCreate, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    _get_character(character_id, db, user.id)
    content = validate_text(payload.content, "memory")
    memory = Memory(character_id=character_id, content=content)
    db.add(memory)
    db.commit()
    db.refresh(memory)
    return memory


@router.get("/{character_id}/memories", response_model=list[MemoryOut])
def list_memories(character_id: int, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    _get_character(character_id, db, user.id)
    return (
        db.query(Memory)
        .filter(Memory.character_id == character_id)
        .order_by(Memory.created_at.asc())
        .all()
    )


@memories_router.put("/{memory_id}", response_model=MemoryOut)
def update_memory(memory_id: int, payload: MemoryUpdate, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    memory = db.get(Memory, memory_id)
    if not memory or memory.character is None or memory.character.owner_id != user.id:
        raise api_error(404, "not_found", "记忆不存在")
    content = validate_text(payload.content, "memory")
    memory.content = content
    db.commit()
    db.refresh(memory)
    return memory


@memories_router.delete("/{memory_id}", status_code=204)
def delete_memory(memory_id: int, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    memory = db.get(Memory, memory_id)
    if not memory or memory.character is None or memory.character.owner_id != user.id:
        raise api_error(404, "not_found", "记忆不存在")
    db.delete(memory)
    db.commit()
