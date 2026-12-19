"""Local photo-to-yard trial. Start from backend with python -m scripts.biped_trial [--live]."""
import argparse
from contextvars import ContextVar
import os
from pathlib import Path
import re

from scripts.real_web_budget import Budget, MODELS, install, install_async
from scripts.real_web_response import protect
from scripts.run_real_web import ENDPOINT, PROJECT

ROOT = PROJECT / ".runtime/biped-trial-20261217"
REFERENCE = "biped-20261217-5cny-12requests"
# Only the user-triggered HTTP request inherits this permission. The model
# client, SSE generator and thread-pool branches all propagate contextvars.
scope = ContextVar("biped_user_operation", default=None)
COSTS = {kind: amount for kind, amount in MODELS.values()}
OPERATIONS = {"photo": ("vision",), "create": ("text", "image"), "chat": ("text",)}


def operation(path):
    if path == "/api/v1/photos":
        return "photo"
    if path == "/api/v1/characters":
        return "create"
    if re.fullmatch(r"/api/v1/characters/\d+/chat", path):
        return "chat"
    return None


class TrialBudget(Budget):
    def claim(self, model, *, purpose=None):
        if MODELS[model][0] not in OPERATIONS.get(scope.get(), ()):
            raise ValueError("manual_operation_required")
        return super().claim(model, purpose=purpose)

    def response_receipt(self, call_id, data):
        # No second copy of personal prompts, generated text or image URLs.
        super().response_receipt(call_id, {k: data[k] for k in ("id", "model", "usage") if k in data})


def unavailable(status, kind):
    if not status["authorized"] or status["paused"]:
        return "上次调用结果或授权需要核对，已暂停付费操作。已有伙伴仍可查看。"
    required = sum(COSTS[k] for k in OPERATIONS[kind])
    if (status["requests"] + len(OPERATIONS[kind]) > status["requests_max"] or
            round(status["reserved_cny"] * 1_000_000) + required > round(status["budget_cny"] * 1_000_000)):
        return "本轮剩余预留金额或请求次数不足。已保存的伙伴仍可以进院散步。"
    return None


def configure(live):
    from dotenv import dotenv_values
    state = ROOT / ("manual" if live else "offline")
    state.mkdir(parents=True, exist_ok=True, mode=0o700)
    values = dotenv_values(PROJECT / "backend/.env") if live else {}
    key = (values.get("MODEL_API_KEY") or "").strip()
    if live and (not key or (values.get("MODEL_BASE_URL") or "").rstrip("/") != ENDPOINT or
                 (values.get("IMAGE_BASE_URL") or ENDPOINT).rstrip("/") != ENDPOINT):
        raise RuntimeError("请核对本项目已有的模型配置")
    # Isolate the store and turn off startup warmup, mesh tasks and live workers.
    os.environ.update(APP_ENV="test", DATABASE_URL=f"sqlite:///{state/'local.db'}",
        UPLOAD_DIR=str(state/"uploads"), WALK_WORKFLOW_ROOT=str(state/"ledger"),
        MODEL_API_KEY=key, MODEL_BASE_URL=ENDPOINT, IMAGE_BASE_URL=ENDPOINT, ARK_API_KEY="",
        VISION_MODEL="ling-3.0-flash-vl", CHAT_MODEL="qwen3.8-flash", IMAGE_MODEL="wan2.6-t2i",
        MODEL_MAX_RETRIES="0", MODEL_TIMEOUT_SECONDS="120", CHARACTER_BUNDLE_ENABLED="true",
        PHOTO_PERSONA_REVIEW_ENABLED="true",
        MODEL_ENABLE_THINKING="false", VISION_ENABLE_THINKING="false", CHAT_ENABLE_THINKING="false",
        MOTION_GENERATION_ENABLED="false", LEGACY_CLAIM_USER_ID="", DEV_AUTH_TOKEN="",
        GENERATION_QUOTA_ENABLED="false", GENERATION_TIMING_LOG="", AUTH_MODE="sms",
        SMS_PROVIDER="mock", SMS_LIVE_ENABLED="false", DEV_SMS_FIXED_CODE="",
        GATHERING_DIALOGUE_ENABLED="false", GATHERING_DIALOGUE_AUTOMATIC_ENABLED="false",
        SCENE_AGENT_ENABLED="false", DECISIONS_ROUTING_MODE="off", LIFE_SIMULATION_ENABLED="false",
        LIFE_RUNTIME_ENABLED="false", LIFE_RUNTIME_PREVIEW_ENABLED="false", VOICE_LIVE_REPLY_ENABLED="false",
        LIFE_LIVE_PLANNER_PREVIEW_ENABLED="false", COMPETITION_AI_ENABLED="false")
    from app.core.config import get_settings
    get_settings.cache_clear()
    cfg = get_settings()
    if cfg.use_mock == live or cfg.model_max_retries or cfg.app_env != "test":
        raise RuntimeError("体验配置未生效")
    budget = TrialBudget(state / "budget", ENDPOINT, reference=REFERENCE)
    if live and not budget.status()["authorized"]:
        raise RuntimeError("本轮没有有效的独立费用授权")
    # Offline has no grant, and the model client is in mock mode.
    # Only the scoped synchronous voice reply can select the independent
    # grant. The manual photo / text budget cannot fund a call.
    from scripts.yard_serena import active_budget

    class TransportBudget:
        def __getattr__(self, key):
            return getattr(active_budget.get() or budget, key)

    install(TransportBudget())
    install_async(budget)
    return budget


def build(live):
    budget = configure(live)
    from app.main import app
    from scripts.yard_call import attach_call
    from scripts.yard_serena import CAST_DIRECTORY
    # A single 'started' file and ledger cover both manual entry points.
    for group in (False, True):
        attach_call(app, ROOT / CAST_DIRECTORY, ENDPOINT,
                    PROJECT / '.runtime/models/faster-whisper-small', live, group=group, distinct=True)
    return attach_guard(app, live, budget)


def attach_guard(app, live, budget):
    from starlette.responses import JSONResponse
    origin = "http://yard37.localhost:3059" if live else "http://localhost:3059"

    @app.middleware("http")
    async def manual_only(request, call_next):
        path = request.url.path
        if request.method == "GET" and path == "/api/v1/yard-trial":
            return JSONResponse({"live": live, **budget.status()}, headers={"Cache-Control": "no-store"})
        kind = operation(path) if request.method == "POST" else None
        def reject(message):
            return JSONResponse({"error": {"code": "manual_trial", "message": message}}, status_code=403)
        if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("origin") != origin:
            return reject("请使用本次本机体验入口。")
        if not kind or not live:
            return await call_next(request)
        status = budget.status()
        problem = unavailable(status, kind)
        if problem:
            return reject(problem)
        token = scope.set(kind)
        try:
            response = await call_next(request)
            return protect(response, budget, status["requests"])
        finally:
            scope.reset(token)

    return app


if __name__ == "__main__":
    import uvicorn
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true")
    uvicorn.run(build(parser.parse_args().live), host="127.0.0.1", port=8052,
                access_log=False, log_level="warning")
