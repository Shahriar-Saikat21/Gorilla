"""Live mode finds named targets with a vision model the user has a key for."""

from gorilla.config import Config
from gorilla.live.resolve import pick_grounder


def _cfg(monkeypatch, keys, provider="deepinfra:deepseek-ai/DeepSeek-V4.1-Flash"):
    for env in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "CLAUDE_API_KEY",
                "OPENROUTER_API_KEY", "DEEPINFRA_API_KEY", "DEEPINFRA_TOKEN"):
        monkeypatch.delenv(env, raising=False)
    for k in keys:
        monkeypatch.setenv(k, "test-key")
    cfg = Config()
    cfg.provider = provider
    return cfg


def test_the_configured_gemini_grounder_needs_a_gemini_key(monkeypatch):
    cfg = _cfg(monkeypatch, ["GEMINI_API_KEY"])
    assert pick_grounder(cfg) == cfg.grounder


def test_an_openai_key_is_used_when_there_is_no_gemini_key(monkeypatch):
    assert pick_grounder(_cfg(monkeypatch, ["OPENAI_API_KEY"])) == "openai:gpt-6-luna"


def test_the_main_model_is_the_last_resort(monkeypatch):
    assert pick_grounder(_cfg(monkeypatch, ["DEEPINFRA_API_KEY"])) == "deepinfra:deepseek-ai/DeepSeek-V4.1-Flash"


def test_nothing_without_any_key(monkeypatch):
    assert pick_grounder(_cfg(monkeypatch, [], provider="fake:demo")) == ""
    assert pick_grounder(_cfg(monkeypatch, [], provider="ollama:qwen2.5vl:7b")) == "ollama:qwen2.5vl:7b"


def test_the_live_engines_own_company_comes_first(monkeypatch):
    # A Gemini key in the environment must not take over an OpenAI Live session.
    cfg = _cfg(monkeypatch, ["GEMINI_API_KEY", "OPENAI_API_KEY"])
    assert pick_grounder(cfg, "openai-realtime:gpt-realtime-2.1-mini") == "openai:gpt-6-luna"
    assert pick_grounder(cfg, "gemini-live") == "gemini-computer-use:gemini-3.5-flash-lite"
    # Without its own key, the usual order.
    assert pick_grounder(_cfg(monkeypatch, ["GEMINI_API_KEY"]), "openai-realtime") == cfg.grounder
