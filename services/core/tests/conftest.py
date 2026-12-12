from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from ctra.config import Settings
from ctra.main import create_app


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="mock",
        auto_reason=False,
        reason_debounce_ms=250,
    )


@pytest.fixture
def app(settings: Settings):
    return create_app(settings)


@pytest.fixture
def client(app):
    with TestClient(app) as test_client:
        yield test_client
