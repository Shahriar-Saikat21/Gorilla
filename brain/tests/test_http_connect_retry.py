"""A model call whose connection never opened is tried again (it sent nothing).

Regression: one ConnectTimeout to api.deepinfra.com failed the whole task."""

import asyncio

import httpx
import pytest

from gorilla.providers import _http


def _client(fail_first: int):
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        if calls["n"] <= fail_first:
            raise httpx.ConnectTimeout("timed out", request=request)
        return httpx.Response(200, text='data: {"ok": 1}\n\ndata: [DONE]\n\n', headers={"content-type": "text/event-stream"})

    return httpx.AsyncClient(transport=httpx.MockTransport(handler)), calls


def _run(fail_first, monkeypatch):
    c, calls = _client(fail_first)
    monkeypatch.setattr(_http, "client", lambda base_url="": c)
    monkeypatch.setattr(_http, "CONNECT_RETRY_S", 0.0)

    async def go():
        return [e async for e in _http.sse_json("https://example.test/v1/chat", headers={}, payload={})]

    return asyncio.run(go()), calls["n"]


def test_two_failed_connects_then_success(monkeypatch):
    events, n = _run(2, monkeypatch)
    assert events == [{"ok": 1}] and n == 3


def test_gives_up_after_three_tries(monkeypatch):
    with pytest.raises(httpx.ConnectTimeout):
        _run(3, monkeypatch)
