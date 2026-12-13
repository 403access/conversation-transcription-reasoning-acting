from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from ctra import __version__
from ctra.api import router, ws_router
from ctra.config import Settings, load_settings
from ctra.engines import detect_engines
from ctra.profiles import PROFILES, ProfileRegistry
from ctra.recordings import enforce_recording_retention
from ctra.runtime import RuntimeHub
from ctra.store import Store

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
)
log = logging.getLogger("ctra")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        store = Store(settings.db_path)
        engines = await detect_engines(settings)
        hub = RuntimeHub(store, settings, engines)
        hub.start()
        removed = enforce_recording_retention(
            settings.data_dir,
            max_age_days=settings.recording_max_age_days,
            max_total_bytes=settings.recording_max_total_bytes,
        )
        if removed:
            log.info("retention removed %d old recording(s)", len(removed))
        profiles = ProfileRegistry.load(PROFILES, settings.data_dir)
        app.state.settings = settings
        app.state.store = store
        app.state.engines = engines
        app.state.hub = hub
        app.state.profiles = profiles
        log.info(
            "CTRA %s ready · asr=%s/%s · llm=%s/%s · tts=%s/%s",
            __version__,
            engines.asr_engine,
            engines.asr_model,
            engines.llm_engine,
            engines.llm_model,
            engines.tts_engine,
            engines.tts_model,
        )
        for note in engines.notes:
            log.info("engine note: %s", note)
        if profiles.get(settings.default_profile) is None:
            log.warning(
                "Unknown CTRA_PROFILE '%s'; falling back to the balanced profile",
                settings.default_profile,
            )
        try:
            yield
        finally:
            await hub.close_all()
            store.close()

    app = FastAPI(
        title="CTRA Core",
        version=__version__,
        description="Local microphone -> transcript -> reasoning -> actions pipeline.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    app.include_router(ws_router)
    return app


app = create_app()
