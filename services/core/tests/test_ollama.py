from __future__ import annotations

import asyncio
import json

import httpx

from ctra.llm.ollama import OllamaReasoner, ThinkStripper, loaded_models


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
    assert payload["think"] is False

    asyncio.run(reasoner.close())


def test_payload_sends_thinking_level() -> None:
    reasoner = OllamaReasoner("qwen3.5:4b", think="low")
    payload = reasoner._payload([{"role": "user", "content": "hello"}])
    assert payload["think"] == "low"
    asyncio.run(reasoner.close())


def test_think_stripper_handles_split_inline_and_channel_tags() -> None:
    stripper = ThinkStripper()
    chunks = [
        "Hello ",
        "<think>",
        "hidden ",
        "reasoning",
        "</think>",
        "\n\nAnswer in German.",
    ]
    output = "".join(stripper.feed(chunk) for chunk in chunks) + stripper.flush()
    assert output == "Hello \n\nAnswer in German."

    channel = ThinkStripper()
    pieces = ["<|channel>thought\n", "plan", "<channel|>", "Final."]
    result = "".join(channel.feed(piece) for piece in pieces) + channel.flush()
    assert result == "Final."

    unclosed = ThinkStripper()
    result = unclosed.feed("Visible <thinking>never closes") + unclosed.flush()
    assert result == "Visible "


def test_stream_chat_ignores_separate_thinking_and_strips_inline_blocks() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/chat"
        body = json.loads(request.content)
        assert body["think"] is False
        lines = [
            {
                "message": {"content": "", "thinking": "secret reasoning"},
                "done": False,
            },
            {
                "message": {"content": "Before \n<think>\nmid"},
                "done": False,
            },
            {
                "message": {"content": "</think>\nAfter"},
                "done": True,
                "prompt_eval_count": 10,
                "eval_count": 5,
            },
        ]
        return httpx.Response(
            200,
            text="".join(json.dumps(line) + "\n" for line in lines),
        )

    async def collect() -> tuple[str, object]:
        reasoner = OllamaReasoner("qwen3.5:4b")
        await reasoner._client.aclose()
        reasoner._client = httpx.AsyncClient(
            base_url="http://ollama.test",
            transport=httpx.MockTransport(handler),
        )
        parts = [part async for part in reasoner.stream_chat([{"role": "user", "content": "hi"}])]
        await reasoner.close()
        return "".join(parts), reasoner.last_usage

    text, usage = asyncio.run(collect())
    assert text == "Before \n\nAfter"
    assert usage.prompt_tokens == 10
    assert usage.completion_tokens == 5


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
