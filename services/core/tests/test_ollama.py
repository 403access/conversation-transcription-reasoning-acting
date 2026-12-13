from __future__ import annotations

import asyncio
import json

import httpx

from ctra.llm.ollama import OllamaReasoner, loaded_models


def test_payload_bounds_generation_and_keeps_the_model_warm() -> None:
    reasoner = OllamaReasoner(
        "llama3.2:3b",
        num_ctx=2048,
        keep_alive="10m",
        num_predict=123,
    )
    payload = reasoner._payload([{"role": "user", "content": "hello"}])

    assert payload["model"] == "llama3.2:3b"
    assert payload["stream"] is True
    assert payload["keep_alive"] == "10m"
    assert payload["options"]["num_ctx"] == 2048
    assert payload["options"]["num_predict"] == 123

    asyncio.run(reasoner.close())


def test_loaded_models_summarises_the_ps_response() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/ps"
        return httpx.Response(
            200,
            json={
                "models": [
                    {
                        "name": "llama3.2:3b",
                        "size": 2_600_000_000,
                        "size_vram": 2_500_000_000,
                        "expires_at": "2026-12-13T18:00:00Z",
                        "details": {
                            "context_length": 4096,
                            "parameter_size": "3.2B",
                            "quantization_level": "Q4_K_M",
                        },
                    }
                ]
            },
        )

    loaded = asyncio.run(
        loaded_models("http://127.0.0.1:11434", transport=httpx.MockTransport(handler))
    )

    assert loaded == [
        {
            "name": "llama3.2:3b",
            "size": 2_600_000_000,
            "size_vram": 2_500_000_000,
            "expires_at": "2026-12-13T18:00:00Z",
            "context_length": 4096,
            "parameter_size": "3.2B",
            "quantization_level": "Q4_K_M",
        }
    ]


def test_loaded_models_is_empty_when_ollama_is_unreachable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("not running", request=request)

    assert (
        asyncio.run(
            loaded_models("http://127.0.0.1:11434", transport=httpx.MockTransport(handler))
        )
        == []
    )


def test_loaded_models_accepts_an_empty_response() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=json.dumps({"models": []}).encode())

    assert (
        asyncio.run(
            loaded_models("http://127.0.0.1:11434", transport=httpx.MockTransport(handler))
        )
        == []
    )
