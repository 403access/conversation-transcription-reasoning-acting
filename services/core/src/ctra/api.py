from __future__ import annotations

import base64
import json
import time
from datetime import datetime
from typing import Any

import numpy as np
from fastapi import (
    APIRouter,
    HTTPException,
    Query,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse

from ctra import __version__
from ctra.asr.apple_speech import default_binary as apple_binary
from ctra.asr.catalog import (
    APPLE_SPEECH_ENGINE,
    APPLE_SPEECH_MODEL,
    ASR_ENGINES,
    ASR_MODEL_CHOICES,
    COHERE_ENGINE,
    COHERE_MODEL,
    SHERPA_ENGINE,
    SHERPA_MODEL,
    VOSK_ENGINE,
    VOSK_MODEL,
    WHISPER_ENGINE,
    engine_for_model,
    model_options,
)
from ctra.asr.ensemble_eval import available_models as ensemble_available_models
from ctra.asr.ensemble_eval import (
    ensemble_report,
    simulate_selection,
)
from ctra.asr.fusion import model_weight
from ctra.asr.mock import MockTranscriber
from ctra.asr_eval import (
    FixtureError,
    fixture_meta,
    iter_evaluate,
    load_manifest,
    load_result,
    read_wav_pcm,
    results_path,
    save_result,
)
from ctra.benchmark import run_benchmark
from ctra.engines import (
    EngineStatus,
    fallback_reasoner,
    make_reasoner,
    make_speech_synthesizer,
    make_transcriber,
)
from ctra.llm.ollama import list_models, loaded_models, pull_model, show_model
from ctra.profiles import (
    DEFAULT_PROFILE_ID,
    Profile,
    ProfileRegistry,
    profile_payload,
)
from ctra.reasoning_eval import (
    REASONING_FIXTURES,
    iter_evaluate_reasoning,
    load_reasoning_result,
    reasoning_fixture_meta,
    reasoning_results_path,
    save_reasoning_result,
)
from ctra.recordings import (
    CLIP_MAX_MS,
    HEADER_SIZE,
    MIME,
    PEAKS_DEFAULT,
    PEAKS_MAX,
    PEAKS_MIN,
    SAMPLE_RATE,
    duration_ms,
    incremental_peaks,
    iter_wav_bytes,
    parse_range,
    pcm_byte_offset,
    read_pcm_range,
    recording_info,
    recording_path,
    recording_size,
    recordings_usage,
    remove_recording,
    wav_header,
    waveform_peaks,
)
from ctra.resources import (
    asr_catalog_entry,
    asr_model_installed,
    catalog_payload,
    detect_system,
    estimate_stack,
    profile_estimate,
)
from ctra.runtime import RuntimeHub, SessionCapacityError, parse_control
from ctra.schemas import (
    BenchmarkRequest,
    EnsembleEvalRequest,
    EvalRequest,
    HealthResponse,
    ModelChatRequest,
    ModelPullRequest,
    ProfileCreate,
    ReasonRequest,
    ResourceRequest,
    SessionCreate,
    SessionPatch,
    SessionSettings,
    SpeakPreviewRequest,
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


def _registry(request: Request) -> ProfileRegistry:
    return request.app.state.profiles


def _system(request: Request):
    return detect_system(request.app.state.settings.data_dir)


def _num_ctx(request: Request) -> int:
    return request.app.state.settings.llm_num_ctx


def _resource_payload(request: Request, profile: Profile, system) -> dict[str, Any]:
    settings = request.app.state.settings
    if profile.asr_engine == COHERE_ENGINE or profile.asr_model == COHERE_MODEL:
        model_dir = settings.cohere_dir
    elif profile.asr_engine == VOSK_ENGINE or profile.asr_model == VOSK_MODEL:
        model_dir = settings.vosk_dir
    else:
        model_dir = settings.sherpa_dir
    return profile_estimate(
        profile,
        system,
        num_ctx=_num_ctx(request),
        installed_models=_engines(request).ollama_models,
        asr_model_dir=model_dir,
    )


def _get_session_or_404(request: Request, session_id: str) -> dict[str, Any]:
    session = _store(request).get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return session


def _audio_info(
    request: Request, session_id: str, *, size_bytes: int | None = None
) -> dict[str, Any]:
    return recording_info(
        request.app.state.settings.data_dir,
        session_id,
        size_bytes=size_bytes,
        limit_bytes=request.app.state.settings.recording_max_bytes,
    )


def _fallback_settings(core: Any) -> SessionSettings:
    """Session defaults when no profile is available."""
    return SessionSettings(
        asr_model=core.asr_model,
        asr_language=core.asr_language,
        llm_model=core.llm_model,
        llm_think=core.llm_think,
        auto_reason=core.auto_reason,
        reason_debounce_ms=core.reason_debounce_ms,
        context_utterances=core.context_utterances,
        speak_replies=core.tts_auto_speak,
        tts_voice=core.tts_voice,
    )


def _resolve_session_settings(request: Request, payload: SessionCreate) -> SessionSettings:
    core = request.app.state.settings
    registry = _registry(request)
    requested = payload.profile or core.default_profile
    profile = registry.get(requested)

    if payload.profile is not None and profile is None:
        raise HTTPException(status_code=400, detail=f"Unknown profile: {payload.profile}")
    if profile is None and payload.profile is None:
        profile = registry.get(DEFAULT_PROFILE_ID)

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
    settings = settings.model_copy(update=updates)
    if settings.asr_engine == SHERPA_ENGINE:
        settings = settings.model_copy(update={"asr_model": SHERPA_MODEL})
    elif settings.asr_engine == COHERE_ENGINE:
        settings = settings.model_copy(update={"asr_model": COHERE_MODEL})
    return settings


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
    asr_models = list(dict.fromkeys([*model_options()["auto"], *model_options()[SHERPA_ENGINE]]))
    eval_models = [*asr_models, APPLE_SPEECH_MODEL, VOSK_MODEL, COHERE_MODEL]
    installed: list[str] = []
    for model in eval_models:
        engine = engine_for_model(model)
        if engine == APPLE_SPEECH_ENGINE:
            available = APPLE_SPEECH_ENGINE in engines.asr_available
        elif engine == WHISPER_ENGINE:
            available = WHISPER_ENGINE in engines.asr_available and asr_model_installed(
                engine, model
            )
        elif engine == "vosk":
            available = "vosk" in engines.asr_available and asr_model_installed(
                engine, model, engines.asr_vosk_dir
            )
        elif engine == COHERE_ENGINE:
            available = COHERE_ENGINE in engines.asr_available and asr_model_installed(
                engine, model, engines.asr_cohere_dir
            )
        else:
            available = asr_model_installed(engine, model, engines.asr_model_dir)
        if available:
            installed.append(model)
    installed_set = set(installed)
    catalog = catalog_payload(engines.ollama_models)
    llm_catalog = catalog["llm_models"]
    llm_eval_models = list(engines.ollama_models)
    if engines.llm_engine == "mock":
        llm_eval_models = ["mock-reasoner-1"]
    return {
        **engines.to_dict(),
        "asr_models": asr_models,
        "asr_eval_models": eval_models,
        "asr_installed": installed,
        "asr_catalog": [
            asr_catalog_entry(model, installed=model in installed_set) for model in eval_models
        ],
        "asr_model_options": model_options(),
        "asr_engines": list(ASR_ENGINES),
        "llm_suggestions": [item["id"] for item in llm_catalog],
        "llm_catalog": llm_catalog,
        "llm_eval_models": llm_eval_models,
        "supporting_models": catalog["supporting_models"],
        "asr_languages": [None, "en", "de", "fr", "es", "it", "nl", "pl"],
        "tts_engines": ["auto", "say", "piper", "espeak", "mock"],
        "default_profile": request.app.state.settings.default_profile,
    }


def _refresh_llm_engine(request: Request, installed: list[str]) -> None:
    settings = request.app.state.settings
    engines = _engines(request)
    engines.ollama_models = installed
    chat_models = [
        model for model in installed if "embedding" not in model.lower() and model not in {"bge-m3"}
    ]
    if chat_models and settings.llm_engine in {"auto", "ollama"}:
        engines.llm_engine = "ollama"
        engines.llm_model = (
            settings.llm_model if settings.llm_model in chat_models else chat_models[0]
        )
        engines.notes = [note for note in engines.notes if "Ollama is" not in note]


@router.post("/models/pull")
async def pull_model_endpoint(request: Request, payload: ModelPullRequest) -> StreamingResponse:
    """Proxy an Ollama pull as NDJSON progress events for the dashboard."""
    settings = request.app.state.settings
    model = payload.model

    async def events():
        try:
            async for event in pull_model(settings.ollama_url, model):
                yield json.dumps({"type": "progress", "model": model, **event}) + "\n"
        except Exception as exc:  # noqa: BLE001 - surfaced to the dashboard
            detail = str(exc) or exc.__class__.__name__
            yield json.dumps({"type": "error", "detail": detail}) + "\n"
            return
        installed = await list_models(settings.ollama_url)
        _refresh_llm_engine(request, installed)
        yield json.dumps({"type": "done", "model": model, "models": installed}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")


@router.get("/models/capabilities")
async def model_capabilities(
    request: Request, model: str = Query(min_length=1, max_length=64)
) -> dict[str, Any]:
    info = await show_model(request.app.state.settings.ollama_url, model)
    capabilities = [str(item) for item in (info.get("capabilities") or [])]
    details = info.get("details") or {}
    families = {
        str(item).lower()
        for item in [
            details.get("family"),
            *(details.get("families") or []),
        ]
        if item
    }
    vision = "vision" in capabilities or bool(families & {"clip", "mllama", "vision", "llava"})
    audio = "audio" in capabilities or bool(families & {"audio", "whisper"})
    return {
        "model": model,
        "available": bool(info),
        "capabilities": capabilities,
        "vision": vision,
        "audio": audio,
    }


@router.post("/models/chat")
async def chat_preview(request: Request, payload: ModelChatRequest) -> StreamingResponse:
    """Stream a preview conversation against one Ollama model."""
    settings = request.app.state.settings
    engines = _engines(request)
    messages: list[dict[str, Any]] = []
    for message in payload.messages:
        item: dict[str, Any] = {"role": message.role, "content": message.content}
        if message.images:
            item["images"] = message.images
        messages.append(item)

    use_ollama = settings.llm_engine != "mock" and (
        engines.llm_engine == "ollama" or payload.model in engines.ollama_models
    )

    async def events():
        reasoner = (
            make_reasoner(
                payload.model,
                settings.ollama_url,
                payload.num_ctx,
                keep_alive=settings.llm_keep_alive,
                num_predict=settings.llm_num_predict,
                think=payload.think,
            )
            if use_ollama
            else fallback_reasoner()
        )
        started = time.perf_counter()
        first_token_ms: int | None = None
        try:
            yield (
                json.dumps({"type": "start", "engine": reasoner.engine, "model": reasoner.model})
                + "\n"
            )
            async for chunk in reasoner.stream_chat(messages):
                if first_token_ms is None:
                    first_token_ms = int((time.perf_counter() - started) * 1000)
                yield json.dumps({"type": "delta", "text": chunk}) + "\n"
            usage = getattr(reasoner, "last_usage", None)
            yield (
                json.dumps(
                    {
                        "type": "done",
                        "elapsed_ms": int((time.perf_counter() - started) * 1000),
                        "first_token_ms": first_token_ms,
                        "usage": usage.to_dict() if usage else None,
                    }
                )
                + "\n"
            )
        except Exception as exc:  # noqa: BLE001 - surfaced to the dashboard
            detail = str(exc) or exc.__class__.__name__
            yield json.dumps({"type": "error", "detail": detail}) + "\n"
        finally:
            await reasoner.close()

    return StreamingResponse(events(), media_type="application/x-ndjson")


def _preview_transcriber(request: Request, engine: str, model: str):
    cache = getattr(request.app.state, "preview_transcribers", None)
    if cache is None:
        cache = {}
        request.app.state.preview_transcribers = cache
    key = f"{engine}:{model}"
    transcriber = cache.get(key)
    if transcriber is None:
        settings = request.app.state.settings
        if engine == SHERPA_ENGINE:
            transcriber = make_transcriber(
                SHERPA_ENGINE,
                SHERPA_MODEL,
                model_dir=settings.sherpa_dir,
                num_threads=settings.asr_num_threads,
            )
        elif engine == WHISPER_ENGINE:
            transcriber = make_transcriber(WHISPER_ENGINE, model)
        elif engine == APPLE_SPEECH_ENGINE:
            binary = settings.apple_asr_bin or apple_binary()
            if binary is None:
                transcriber = MockTranscriber()
            else:
                transcriber = make_transcriber(
                    APPLE_SPEECH_ENGINE,
                    "en-US",
                    apple_bin=binary,
                )
        elif engine == VOSK_ENGINE:
            transcriber = make_transcriber(
                VOSK_ENGINE,
                VOSK_MODEL,
                vosk_dir=settings.vosk_dir,
            )
        elif engine == COHERE_ENGINE:
            transcriber = make_transcriber(
                COHERE_ENGINE,
                COHERE_MODEL,
                model_dir=settings.cohere_dir,
                num_threads=settings.asr_num_threads,
            )
        else:
            transcriber = MockTranscriber()
        cache[key] = transcriber
    return transcriber


@router.post("/models/transcribe")
async def transcribe_preview(
    request: Request,
    model: str = Query(min_length=1, max_length=64),
    language: str | None = Query(default=None, max_length=8),
    engine: str | None = Query(default=None, max_length=32),
) -> dict[str, Any]:
    """Transcribe raw 16 kHz mono int16 PCM captured by the preview recorder."""
    body = await request.body()
    if not body or len(body) % 2:
        raise HTTPException(status_code=400, detail="Expected raw int16 PCM audio")
    if len(body) > 16_000 * 2 * 120:
        raise HTTPException(status_code=413, detail="Preview audio is longer than 120 seconds")
    pcm = np.frombuffer(body, dtype=np.int16)

    engines = _engines(request)
    resolved = engine or (
        engines.asr_engine if engines.asr_engine != "auto" else engine_for_model(model)
    )
    if resolved == SHERPA_ENGINE and SHERPA_ENGINE not in engines.asr_available:
        raise HTTPException(
            status_code=400,
            detail="Parakeet is not installed; run `make models-sherpa` first",
        )
    if resolved == VOSK_ENGINE and VOSK_ENGINE not in engines.asr_available:
        raise HTTPException(
            status_code=400,
            detail="Vosk is not installed; run `uv sync --extra stt-vosk` and `make models-vosk`",
        )
    if resolved == COHERE_ENGINE and COHERE_ENGINE not in engines.asr_available:
        raise HTTPException(
            status_code=400,
            detail="Cohere Transcribe is not installed; run `make models-cohere`",
        )
    if resolved == WHISPER_ENGINE and WHISPER_ENGINE not in engines.asr_available:
        transcriber = MockTranscriber()
    else:
        transcriber = _preview_transcriber(request, resolved, model)
    started = time.perf_counter()
    try:
        transcript = await transcriber.transcribe(pcm, 16_000, language or None)
    except Exception as exc:  # noqa: BLE001 - surfaced to the dashboard
        raise HTTPException(status_code=500, detail=str(exc) or exc.__class__.__name__) from exc
    finally:
        if isinstance(transcriber, MockTranscriber):
            await transcriber.close()

    latency_ms = int((time.perf_counter() - started) * 1000)
    audio_ms = int(len(pcm) * 1000 / 16_000)
    return {
        "text": transcript.text,
        "language": transcript.language,
        "engine": transcriber.engine,
        "model": transcriber.model,
        "latency_ms": latency_ms,
        "audio_ms": audio_ms,
        "realtime_factor": round(audio_ms / latency_ms, 2) if latency_ms else None,
        "chars": len(transcript.text),
        "words": len(transcript.text.split()),
    }


@router.post("/models/speak")
async def speak_preview(request: Request, payload: SpeakPreviewRequest) -> dict[str, Any]:
    """Synthesize a short sample with the configured local TTS engine."""
    engines = _engines(request)
    settings = request.app.state.settings
    synthesizer = make_speech_synthesizer(
        engines.tts_engine,
        engines.tts_voices,
        model_dir=settings.piper_dir,
        piper_bin=settings.tts_piper_bin,
    )
    started = time.perf_counter()
    try:
        speech = await synthesizer.synthesize(
            payload.text, language=payload.language, voice=payload.voice
        )
    except Exception as exc:  # noqa: BLE001 - surfaced to the dashboard
        raise HTTPException(status_code=500, detail=str(exc) or exc.__class__.__name__) from exc
    finally:
        await synthesizer.close()

    latency_ms = int((time.perf_counter() - started) * 1000)
    return {
        "engine": speech.engine,
        "model": speech.model,
        "voice": speech.voice,
        "mime": speech.mime,
        "duration_ms": speech.duration_ms,
        "latency_ms": latency_ms,
        "realtime_factor": (
            round(speech.duration_ms / latency_ms, 2) if latency_ms and speech.duration_ms else None
        ),
        "chars": len(payload.text),
        "words": len(payload.text.split()),
        "audio": base64.b64encode(speech.audio).decode("ascii"),
    }


@router.get("/diagnostics")
async def diagnostics(request: Request) -> dict[str, Any]:
    """Live runtime, model-pool and disk state for operators."""
    settings = request.app.state.settings
    system = _system(request)
    hub = _hub(request)
    return {
        "version": __version__,
        "system": system.to_dict(),
        "hub": hub.diagnostics(),
        "recordings": recordings_usage(settings.data_dir),
        "ollama": {"loaded": await loaded_models(settings.ollama_url)},
    }


@router.get("/system")
async def system_resources(request: Request) -> dict[str, Any]:
    settings = request.app.state.settings
    engines = _engines(request)
    system = _system(request)
    return {
        "system": system.to_dict(),
        "catalog": catalog_payload(engines.ollama_models),
        "ollama": {"loaded": await loaded_models(settings.ollama_url)},
        "defaults": {
            "asr_engine": settings.asr_engine,
            "asr_model": settings.asr_model,
            "llm_engine": settings.llm_engine,
            "llm_model": settings.llm_model,
            "num_ctx": settings.llm_num_ctx,
            "tts_engine": settings.tts_engine,
        },
        "effective": {
            "asr_engine": engines.asr_engine,
            "asr_available": list(engines.asr_available),
            "llm_engine": engines.llm_engine,
            "ollama_models": engines.ollama_models,
        },
    }


@router.post("/resources/estimate")
def estimate_resources(request: Request, payload: ResourceRequest) -> dict[str, Any]:
    engines = _engines(request)
    system = _system(request)
    estimate = estimate_stack(
        asr_engine=payload.asr_engine,
        asr_model=payload.asr_model,
        llm_engine=payload.llm_engine,
        llm_model=payload.llm_model,
        reasoning_enabled=payload.reasoning_enabled,
        num_ctx=payload.num_ctx,
        tts_engine=payload.tts_engine,
        system=system,
        installed_models=engines.ollama_models,
        asr_model_dir=(
            request.app.state.settings.cohere_dir
            if payload.asr_engine == COHERE_ENGINE or payload.asr_model == COHERE_MODEL
            else request.app.state.settings.vosk_dir
            if payload.asr_engine == VOSK_ENGINE or payload.asr_model == VOSK_MODEL
            else request.app.state.settings.sherpa_dir
        ),
        sessions=payload.sessions,
        recording_hours=payload.recording_hours,
    )
    return {"system": system.to_dict(), "estimate": estimate}


@router.get("/profiles")
def profiles(request: Request) -> dict[str, Any]:
    engines = _engines(request)
    registry = _registry(request)
    system = _system(request)
    default = request.app.state.settings.default_profile
    if registry.get(default) is None:
        default = DEFAULT_PROFILE_ID
    return {
        "default": default,
        "profiles": [
            profile_payload(profile, engines, _resource_payload(request, profile, system))
            for profile in registry.profiles
        ],
    }


def _build_custom_profile(payload: ProfileCreate) -> Profile:
    pipeline = payload.pipeline
    reasoning_enabled = payload.reasoning_enabled and pipeline != "capture"
    auto_reason = payload.auto_reason and reasoning_enabled and pipeline != "assist"
    asr_model = {
        "mock": "mock-asr-1",
        SHERPA_ENGINE: SHERPA_MODEL,
        VOSK_ENGINE: VOSK_MODEL,
        COHERE_ENGINE: COHERE_MODEL,
    }.get(payload.asr_engine, payload.asr_model)
    llm_model = payload.llm_model
    requirements: list[str] = []
    if payload.asr_engine == SHERPA_ENGINE:
        requirements.append(f"sherpa-onnx:{SHERPA_MODEL}")
    elif payload.asr_engine == VOSK_ENGINE:
        requirements.append(f"vosk:{VOSK_MODEL}")
    elif payload.asr_engine == COHERE_ENGINE:
        requirements.append(f"cohere:{COHERE_MODEL}")
    elif payload.asr_engine != "mock":
        requirements.append("faster-whisper")
    if reasoning_enabled and payload.llm_engine != "mock":
        requirements.append(f"ollama:{llm_model}")
    tagline = payload.tagline or f"A local profile built on {asr_model} and {llm_model}."
    description = payload.description or (
        f"Custom {pipeline} profile created in the dashboard: {asr_model} for "
        f"transcription and {llm_model} for reasoning."
    )
    name = payload.name.strip()
    return Profile(
        id=payload.id,
        name=name,
        name_de=name,
        tagline=tagline,
        tagline_de=tagline,
        description=description,
        description_de=description,
        pipeline=pipeline,
        asr_engine=payload.asr_engine,
        asr_model=asr_model,
        asr_language=payload.asr_language,
        llm_engine=payload.llm_engine,
        llm_model=llm_model,
        reasoning_enabled=reasoning_enabled,
        auto_reason=auto_reason,
        reason_every=payload.reason_every if auto_reason else 1,
        reason_debounce_ms=payload.reason_debounce_ms,
        context_utterances=payload.context_utterances,
        llm_think=payload.llm_think,
        tags=("local", "custom", pipeline),
        requirements=tuple(requirements),
        custom=True,
    )


@router.post("/profiles", status_code=201)
def create_profile(request: Request, payload: ProfileCreate) -> dict[str, Any]:
    registry = _registry(request)
    if registry.is_builtin(payload.id):
        raise HTTPException(status_code=409, detail=f"Profile id '{payload.id}' is reserved")
    if registry.get(payload.id) is not None:
        raise HTTPException(status_code=409, detail=f"Profile id '{payload.id}' already exists")
    profile = registry.add(_build_custom_profile(payload))
    system = _system(request)
    return profile_payload(
        profile,
        _engines(request),
        _resource_payload(request, profile, system),
    )


@router.delete("/profiles/{profile_id}", status_code=204)
def delete_profile(request: Request, profile_id: str) -> None:
    registry = _registry(request)
    if registry.is_builtin(profile_id):
        raise HTTPException(status_code=409, detail="Built-in profiles cannot be deleted")
    if not registry.remove(profile_id):
        raise HTTPException(status_code=404, detail="Profile not found")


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
    return {
        **_store(request).snapshot(session_id),
        "audio": _audio_info(request, session_id),
    }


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
    remove_recording(request.app.state.settings.data_dir, session_id)


@router.get("/sessions/{session_id}/audio/info")
def session_audio_info(request: Request, session_id: str) -> dict[str, Any]:
    _get_session_or_404(request, session_id)
    return _audio_info(request, session_id)


@router.get("/sessions/{session_id}/audio/clip")
def session_audio_clip(
    request: Request,
    session_id: str,
    start_ms: int = Query(ge=0),
    end_ms: int = Query(gt=0),
) -> Response:
    """Serve one short recording slice, used for word-by-word playback.

    The full recording is still being appended while a session is live, so a
    clip is cut from the current file instead of relying on browser seeking.
    """
    _get_session_or_404(request, session_id)
    if end_ms <= start_ms:
        raise HTTPException(status_code=400, detail="end_ms must be greater than start_ms")
    if end_ms - start_ms > CLIP_MAX_MS:
        raise HTTPException(
            status_code=400,
            detail=f"clip is longer than {CLIP_MAX_MS // 1000} seconds",
        )

    path = recording_path(request.app.state.settings.data_dir, session_id)
    pcm_size = recording_size(path)
    if pcm_size <= 0:
        raise HTTPException(status_code=404, detail="No audio recorded for this session")

    start_byte = pcm_byte_offset(start_ms)
    if start_byte >= pcm_size:
        raise HTTPException(status_code=400, detail="start_ms is outside the recording")
    pcm = read_pcm_range(path, start_byte, pcm_byte_offset(end_ms))
    if not pcm:
        raise HTTPException(status_code=400, detail="No audio in the requested range")

    return Response(
        content=wav_header(len(pcm)) + pcm,
        media_type=MIME,
        headers={"Cache-Control": "no-store"},
    )


@router.get("/sessions/{session_id}/audio/peaks")
def session_audio_peaks(
    request: Request,
    session_id: str,
    buckets: int = Query(default=PEAKS_DEFAULT, ge=PEAKS_MIN, le=PEAKS_MAX),
    start_ms: int | None = Query(default=None, ge=0),
    end_ms: int | None = Query(default=None, gt=0),
) -> JSONResponse:
    """Return a compact waveform overview for the recorded PCM.

    Optional ``start_ms``/``end_ms`` restrict the peaks to one timeline window
    while ``duration_ms`` still reports the full recording length.
    """
    _get_session_or_404(request, session_id)
    path = recording_path(request.app.state.settings.data_dir, session_id)
    pcm_size = recording_size(path)
    if pcm_size <= 0:
        raise HTTPException(status_code=404, detail="No audio recorded for this session")
    full_duration = duration_ms(pcm_size)
    if start_ms is None and end_ms is None:
        range_start, range_end = 0, full_duration
        peaks = incremental_peaks(path, buckets)
    else:
        range_start = max(0, start_ms or 0)
        range_end = full_duration if end_ms is None else end_ms
        if range_end <= range_start:
            raise HTTPException(status_code=400, detail="end_ms must be greater than start_ms")
        peaks = waveform_peaks(path, buckets, start_ms=range_start, end_ms=range_end)
    return JSONResponse(
        {
            "available": bool(peaks),
            "buckets": len(peaks),
            "duration_ms": full_duration,
            "start_ms": range_start,
            "end_ms": range_end,
            "sample_rate": SAMPLE_RATE,
            "peaks": peaks,
        },
        headers={"Cache-Control": "no-store"},
    )


@router.get("/sessions/{session_id}/audio")
def session_audio(
    request: Request,
    session_id: str,
    download: bool = Query(default=False),
) -> Response:
    """Serve the session recording as a seekable 16 kHz mono WAV."""
    _get_session_or_404(request, session_id)
    path = recording_path(request.app.state.settings.data_dir, session_id)
    pcm_size = recording_size(path)
    if pcm_size <= 0:
        raise HTTPException(status_code=404, detail="No audio recorded for this session")

    total = HEADER_SIZE + pcm_size
    start, end = 0, total - 1
    status_code = 200
    headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
    }
    range_header = request.headers.get("range")
    if range_header:
        try:
            start, end = parse_range(range_header, total)
        except ValueError:
            return Response(
                status_code=416,
                headers={"Content-Range": f"bytes */{total}"},
                media_type="text/plain",
                content="Requested range not satisfiable",
            )
        status_code = 206
        headers["Content-Range"] = f"bytes {start}-{end}/{total}"
    headers["Content-Length"] = str(end - start + 1)
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{session_id}.wav"'

    return StreamingResponse(
        iter_wav_bytes(path, pcm_size, start, end),
        status_code=status_code,
        headers=headers,
        media_type=MIME,
    )


def _ensure_eval_models(engines: EngineStatus, models: list[str]) -> None:
    """Refuse models the benchmark would silently replace with the mock engine."""
    missing = []
    for model in models:
        if model not in ASR_MODEL_CHOICES:
            raise HTTPException(status_code=400, detail=f"unknown ASR model '{model}'")
        if model == SHERPA_MODEL:
            available = SHERPA_ENGINE in engines.asr_available and engines.asr_model_dir
        elif model == APPLE_SPEECH_MODEL:
            available = (
                APPLE_SPEECH_ENGINE in engines.asr_available and engines.asr_apple_bin is not None
            )
        elif model == VOSK_MODEL:
            available = "vosk" in engines.asr_available and engines.asr_vosk_dir is not None
        elif model == COHERE_MODEL:
            available = (
                COHERE_ENGINE in engines.asr_available and engines.asr_cohere_dir is not None
            )
        else:
            available = WHISPER_ENGINE in engines.asr_available
        if not available:
            missing.append(model)
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"ASR models not installed: {', '.join(missing)}",
        )


@router.get("/eval/asr/status")
def asr_eval_status(request: Request) -> dict[str, Any]:
    """Progress of an externally started benchmark, if one writes a status file."""
    path = request.app.state.settings.data_dir / "evals" / "asr-status.json"
    if not path.is_file():
        return {"running": False}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"running": False}
    return payload if isinstance(payload, dict) else {"running": False}


@router.get("/eval/asr/fixtures")
def asr_eval_fixtures() -> list[dict[str, Any]]:
    """Fixture metadata for the accuracy page, available before any run."""
    try:
        return [fixture_meta(fixture) for fixture in load_manifest()]
    except FixtureError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


def _fixture_or_404(fixture_id: str):
    try:
        fixtures = {fixture.id: fixture for fixture in load_manifest()}
    except FixtureError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    fixture = fixtures.get(fixture_id)
    if fixture is None:
        raise HTTPException(status_code=404, detail=f"unknown fixture '{fixture_id}'")
    return fixture


@router.get("/eval/asr/fixtures/{fixture_id}/audio")
def asr_eval_fixture_audio(fixture_id: str) -> Response:
    fixture = _fixture_or_404(fixture_id)
    try:
        pcm = read_wav_pcm(fixture.audio)
    except FixtureError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(content=wav_header(len(pcm)) + pcm, media_type="audio/wav")


@router.get("/eval/asr/fixtures/{fixture_id}/thumbnail")
def asr_eval_fixture_thumbnail(fixture_id: str) -> Response:
    fixture = _fixture_or_404(fixture_id)
    if fixture.thumbnail is None or not fixture.thumbnail.is_file():
        raise HTTPException(status_code=404, detail="no thumbnail for this fixture")
    return Response(
        content=fixture.thumbnail.read_bytes(),
        media_type="image/jpeg",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.get("/eval/asr")
def latest_asr_eval(request: Request) -> dict[str, Any]:
    """The last stored evaluation, written by the API or `make eval-asr`."""
    result = load_result(results_path(request.app.state.settings.data_dir))
    if result is None:
        raise HTTPException(status_code=404, detail="no ASR evaluation has been run yet")
    return result


@router.get("/eval/asr/ensemble")
def asr_eval_ensemble(request: Request) -> dict[str, Any]:
    """Offline ROVER comparison over the stored ASR transcripts."""
    result = load_result(results_path(request.app.state.settings.data_dir))
    if result is None:
        raise HTTPException(status_code=404, detail="no ASR evaluation has been run yet")
    return ensemble_report(result)


@router.post("/eval/asr/ensemble")
def asr_eval_ensemble_selection(request: Request, payload: EnsembleEvalRequest) -> dict[str, Any]:
    result = load_result(results_path(request.app.state.settings.data_dir))
    if result is None:
        raise HTTPException(status_code=404, detail="no ASR evaluation has been run yet")
    try:
        selection = simulate_selection(result, payload.models, primary=payload.primary)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    available = ensemble_available_models(result)
    return {
        "generated_at": result.get("generated_at"),
        "available_models": available,
        "weights": {model: model_weight(model) for model in available},
        "selection": selection,
    }


@router.get("/eval/reasoning/fixtures")
def reasoning_eval_fixtures() -> list[dict[str, Any]]:
    """Scripted reasoning/action scenarios for the accuracy page."""
    return [reasoning_fixture_meta(fixture) for fixture in REASONING_FIXTURES]


@router.get("/eval/reasoning")
def latest_reasoning_eval(request: Request) -> dict[str, Any]:
    """The last stored reasoning evaluation, if any."""
    result = load_reasoning_result(reasoning_results_path(request.app.state.settings.data_dir))
    if result is None:
        raise HTTPException(status_code=404, detail="no reasoning evaluation has been run yet")
    return result


@router.post("/eval/reasoning")
async def run_reasoning_eval(request: Request, payload: EvalRequest) -> StreamingResponse:
    """Score the scripted reasoning scenarios model by model."""
    settings = request.app.state.settings
    engines = _engines(request)
    allowed = set(engines.ollama_models)
    if engines.llm_engine == "mock":
        allowed.add("mock-reasoner-1")
    missing = [model for model in payload.models if model not in allowed]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"reasoning models not installed: {', '.join(missing)}",
        )

    async def events():
        try:
            async for event in iter_evaluate_reasoning(
                REASONING_FIXTURES,
                models=payload.models,
                ollama_url=settings.ollama_url,
                num_ctx=settings.llm_num_ctx,
                num_predict=settings.llm_num_predict,
                think=settings.llm_think,
            ):
                if event["type"] == "done":
                    save_reasoning_result(
                        reasoning_results_path(settings.data_dir), event["result"]
                    )
                yield json.dumps(event) + "\n"
        except Exception as exc:  # noqa: BLE001 - surfaced to the dashboard
            detail = str(exc) or exc.__class__.__name__
            yield json.dumps({"type": "error", "detail": detail}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")


@router.post("/eval/asr")
async def run_asr_eval(request: Request, payload: EvalRequest) -> StreamingResponse:
    """Score the committed fixtures model by model, streaming per-fixture events."""
    settings = request.app.state.settings
    engines = _engines(request)
    _ensure_eval_models(engines, payload.models)
    try:
        fixtures = load_manifest()
    except FixtureError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    async def events():
        try:
            async for event in iter_evaluate(
                fixtures,
                models=payload.models,
                engines=engines,
                vad_threshold=payload.vad_threshold or settings.vad_threshold,
                silence_ms=payload.silence_ms or settings.silence_ms,
                max_utterance_ms=payload.max_utterance_ms or settings.max_utterance_ms,
            ):
                if event["type"] == "done":
                    save_result(results_path(settings.data_dir), event["result"])
                yield json.dumps(event) + "\n"
        except Exception as exc:  # noqa: BLE001 - surfaced to the dashboard
            detail = str(exc) or exc.__class__.__name__
            yield json.dumps({"type": "error", "detail": detail}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")


@router.get("/sessions/{session_id}/benchmarks")
def list_benchmarks(request: Request, session_id: str) -> list[dict[str, Any]]:
    _get_session_or_404(request, session_id)
    return _store(request).list_benchmarks(session_id)


@router.post("/sessions/{session_id}/benchmark")
async def run_session_benchmark(
    request: Request,
    session_id: str,
    payload: BenchmarkRequest,
) -> StreamingResponse:
    """Replay the recording through the requested ASR models as NDJSON events."""
    session = _get_session_or_404(request, session_id)
    settings = request.app.state.settings
    store = _store(request)
    info = _audio_info(request, session_id)
    if not info["available"]:
        raise HTTPException(status_code=400, detail="No recorded audio for this session")

    language = (
        payload.language
        if "language" in payload.model_fields_set
        else session["settings"].get("asr_language")
    )
    path = recording_path(settings.data_dir, session_id)
    limit_bytes = int(info["size_bytes"])
    models = payload.models
    engines = _engines(request)

    async def events():
        try:
            async for event in run_benchmark(
                path,
                models=models,
                engines=engines,
                language=language,
                reference=payload.reference,
                limit_bytes=limit_bytes,
                vad_threshold=settings.vad_threshold,
                silence_ms=settings.silence_ms,
                max_utterance_ms=settings.max_utterance_ms,
            ):
                if event["type"] == "done":
                    benchmark = event["benchmark"]
                    event = {
                        **event,
                        "benchmark": store.add_benchmark(
                            session_id,
                            models=benchmark["models"],
                            language=benchmark["language"],
                            reference=benchmark["reference"],
                            recording_ms=benchmark["recording_ms"],
                            segments=benchmark["segments"],
                            results=benchmark["results"],
                        ),
                    }
                yield json.dumps(event) + "\n"
        except Exception as exc:  # noqa: BLE001 - surfaced to the dashboard
            detail = str(exc) or exc.__class__.__name__
            yield json.dumps({"type": "error", "detail": detail}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")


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
            latency = utterance.get("latency_ms")
            timing = f" _(asr {latency} ms)_" if latency is not None else ""
            lines.append(
                f"- **{utterance['start_ms'] / 1000:6.1f}s**{prefix} {utterance['text']}{timing}"
            )
    else:
        lines.append("_No utterances._")
    lines += ["", "## Reasoning", ""]
    reasoning = snapshot["reasoning"]
    if reasoning:
        for item in reasoning:
            metrics = [f"{item['latency_ms']} ms"]
            if item.get("total_tokens") is not None:
                metrics.append(
                    f"{item['total_tokens']} tokens "
                    f"({item.get('prompt_tokens') or 0} in / "
                    f"{item.get('completion_tokens') or 0} out)"
                )
            lines.append(
                f"### {item['created_at']} · {item['engine']}/{item['model']} · "
                + " · ".join(metrics)
            )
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
    try:
        runtime = await hub.get(session_id)
    except SessionCapacityError as exc:
        await websocket.accept()
        await websocket.close(code=4429, reason=str(exc)[:120])
        return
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
