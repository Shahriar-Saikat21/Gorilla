"""The app's custom instructions (memory.set) reach the Live model too."""

from gorilla.live.agent import LIVE_PROMPT, live_prompt


def test_no_instructions_keeps_the_prompt():
    assert live_prompt("") == LIVE_PROMPT
    assert live_prompt("   ") == LIVE_PROMPT


def test_instructions_are_added_and_capped():
    p = live_prompt("Stated preferences (always follow): use Outlook for email")
    assert p.startswith(LIVE_PROMPT) and "use Outlook for email" in p
    assert len(live_prompt("x" * 5000)) < len(LIVE_PROMPT) + 2100
