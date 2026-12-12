from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import PlainTextResponse

from ctra import __version__
from ctra.engines import EngineStatus
from ctra.profiles import (
    DEFAULT_PROFILE_ID,
    PROFILES,
    get_profile,
    profile_payload,
)
from ctra.runtime import RuntimeHub, parse_control
from ctra.schemas import (
    HealthResponse,
    ReasonRequest,
    SessionCreate,
    SessionPatch,
    SessionSettings,
    SpeakRequest,
)
from ctra.store import Store

router = APIRouter(prefix="/api")
ws_router = APIRouter()


def _store(request: Request) -> Store:
    return request.app.state.store


def _hub(request: Request) -> RuntimeHub:
    return request.app.state.hub


def _engines(request: Request) -> EngineStatus:
    return request.app.state.engines


def _get_session_or_404(request: Request, session_id: str) -> dict[str, Any]:
    session = _store(request).get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return session


def _fallback_settings(core: Any) -> SessionSettings:
    """Session defaults when no profile is available."""
    return SessionSettings(
        asr_model=core.asr_model,
        asr_language=core.asr_language,
        llm_model=core.llm_model,
        auto_reason=core.auto_reason,
        reason_debounce_ms=core.reason_debounce_ms,
        context_utterances=core.context_utterances,
        speak_replies=core.tts_auto_speak,
        tts_voice=core.tts_voice,
    )


def _resolve_session_settings(request: Request, payload: SessionCreate) -> SessionSettings:
    core = request.app.state.settings
    requested = payload.profile or core.default_profile
    profile = get_profile(requested)

    if payload.profile is not None and profile is None:
        raise HTTPException(status_code=400, detail=f"Unknown profile: {payload.profile}")
    if profile is None and payload.profile is None:
        profile = get_profile(DEFAULT_PROFILE_ID)

    settings = (
        SessionSettings(**profile.session_fields())
        if profile is not None
        else _fallback_settings(core)
    )

    # Process-level voice defaults apply to profile sessions too. Explicit
    # settings from the request win, including speak_replies/tts_voice.
    updates: dict[str, Any] = {
        "speak_replies": core.tts_auto_speak,
        "tts_voice": core.tts_voice,
    }
    if payload.settings is not None:
        updates.update(payload.settings.model_dump(exclude_unset=True))
    return settings.model_copy(update=updates)


@router.get("/health", response_model=HealthResponse)
def health(request: Request) -> HealthResponse:
    engines = _engines(request)
    return HealthResponse(
        status="ok",
        version=__version__,
        engines=engines.to_dict(),
    )


@router.get("/models")
def models(request: Request) -> dict[str, Any]:
    engines = _engines(request)
    return {
        **engines.to_dict(),
        "asr_models": ["tiny", "base", "small", "medium", "large-v3", "tiny.en", "base.en"],
        "llm_suggestions": [
            "llama3.2:3b",
            "qwen2.5:7b",
            "gemma3:4b",
            "gemma3:12b",
            "phi4-mini",
        ],
        "asr_languages": [None, "en", "de", "fr", "es", "it", "nl", "pl"],
        "tts_engines": ["auto", "say", "espeak", "mock"],
        "default_profile": request.app.state.settings.default_profile,
    }


@router.get("/profiles")
def profiles(request: Request) -> dict[str, Any]:
    engines = _engines(request)
    default = request.app.state.settings.default_profile
    if get_profile(default) is None:
        default = DEFAULT_PROFILE_ID
    return {
        "default": default,
        "profiles": [profile_payload(profile, engines) for profile in PROFILES],
    }


@router.get("/sessions")
def list_sessions(request: Request) -> list[dict[str, Any]]:
    return _store(request).list_sessions()


@router.post("/sessions", status_code=201)
def create_session(request: Request, payload: SessionCreate) -> dict[str, Any]:
    store = _store(request)
    settings = _resolve_session_settings(request, payload)
    title = (payload.title or "").strip() or datetime.now().strftime("Session · %d %b %Y, %H:%M")
    return store.create_session(title, settings.model_dump())


@router.get("/sessions/{session_id}")
def get_session(request: Request, session_id: str) -> dict[str, Any]:
    _get_session_or_404(request, session_id)
    return _store(request).snapshot(session_id)


@router.patch("/sessions/{session_id}")
async def patch_session(request: Request, session_id: str, payload: SessionPatch) -> dict[str, Any]:
    _get_session_or_404(request, session_id)
    store = _store(request)
    session = store.update_session(
        session_id,
        title=payload.title.strip() if payload.title else None,
        settings=payload.settings.model_dump() if payload.settings else None,
    )
    if payload.settings is not None:
        runtime = await _hub(request).get(session_id)
        if runtime is not None and runtime.connections:
            await runtime.handle_control(
                {"type": "control.update_settings", "settings": payload.settings.model_dump()}
            )
    return session or {}


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_session(request: Request, session_id: str) -> None:
    _get_session_or_404(request, session_id)
    await _hub(request).close(session_id)
    _store(request).delete_session(session_id)


@router.post("/sessions/{session_id}/reason")
async def trigger_reasoning(
    request: Request, session_id: str, payload: ReasonRequest | None = None
) -> dict[str, str]:
    _get_session_or_404(request, session_id)
    runtime = await _hub(request).get(session_id)
    if runtime is None:
        raise HTTPException(status_code=404, detail="Session not found")
    await runtime.reason_now(prompt=payload.prompt if payload else None)
    return {"status": "ok"}


@router.post("/sessions/{session_id}/speak")
async def speak_session(
    request: Request, session_id: str, payload: SpeakRequest | None = None
) -> dict[str, str]:
    _get_session_or_404(request, session_id)
    runtime = await _hub(request).get(session_id)
    if runtime is None:
        raise HTTPException(status_code=404, detail="Session not found")

    payload = payload or SpeakRequest()
    text = (payload.text or "").strip()
    if not text and payload.reasoning_id:
        record = next(
            (
                item
                for item in _store(request).list_reasoning(session_id, limit=50)
                if item["id"] == payload.reasoning_id
            ),
            None,
        )
        if record is not None:
            text = str(record["text"]).strip()
    if not text:
        latest = _store(request).list_reasoning(session_id, limit=1)
        if latest:
            text = str(latest[-1]["text"]).strip()
    if not text:
        raise HTTPException(
            status_code=400,
            detail="Nothing to speak yet; provide text or reason first",
        )

    await runtime.speak_now(
        text,
        language=payload.language,
        voice=payload.voice,
        trigger=payload.reasoning_id,
        source="api",
    )
    return {"status": "ok"}


@router.get("/sessions/{session_id}/export", response_class=PlainTextResponse)
def export_session(request: Request, session_id: str) -> PlainTextResponse:
    session = _get_session_or_404(request, session_id)
    snapshot = _store(request).snapshot(session_id)
    lines = [
        f"# {session['title']}",
        "",
        f"- Session: `{session_id}`",
        f"- Created: {session['created_at']}",
        f"- Export: {datetime.now().isoformat(timespec='seconds')}",
        "",
        "## Transcript",
        "",
    ]
    utterances = snapshot["utterances"]
    if utterances:
        for utterance in utterances:
            speaker = utterance.get("speaker")
            prefix = f" **{speaker}**" if speaker else ""
            lines.append(
                f"- **{utterance['start_ms'] / 1000:6.1f}s**{prefix} {utterance['text']}"
            )
    else:
        lines.append("_No utterances._")
    lines += ["", "## Reasoning", ""]
    reasoning = snapshot["reasoning"]
    if reasoning:
        for item in reasoning:
            lines.append(f"### {item['created_at']} · {item['engine']}/{item['model']}")
            lines.append("")
            lines.append(item["text"])
            lines.append("")
    else:
        lines.append("_No reasoning yet._")
    lines += ["", "## Actions", ""]
    actions = snapshot["actions"]
    if actions:
        for action in actions:
            payload = json.dumps(action["payload"], ensure_ascii=False)
            lines.append(f"- `{action['type']}` — {action['status']} — {payload}")
    else:
        lines.append("_No actions._")
    lines += ["", "## Artifacts", ""]
    artifacts = snapshot["artifacts"]
    if artifacts:
        for artifact in artifacts:
            lines.append(
                f"- **{artifact['kind']}** — {json.dumps(artifact['payload'], ensure_ascii=False)}"
            )
    else:
        lines.append("_No artifacts._")
    return PlainTextResponse("\n".join(lines) + "\n")


@ws_router.websocket("/ws/{session_id}")
async def session_socket(websocket: WebSocket, session_id: str) -> None:
    store: Store = websocket.app.state.store
    hub: RuntimeHub = websocket.app.state.hub
    if store.get_session(session_id) is None:
        await websocket.close(code=4404, reason="Session not found")
        return
    runtime = await hub.get(session_id)
    if runtime is None:
        await websocket.close(code=4404, reason="Session not found")
        return
    connection = await runtime.connect(websocket)
    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
            data = message.get("bytes")
            if data:
                await runtime.handle_audio(data)
                continue
            raw = message.get("text")
            if raw:
                control = parse_control(raw)
                if control is not None:
                    await runtime.handle_control(control)
    except WebSocketDisconnect:
        pass
    finally:
        await runtime.disconnect(connection)
