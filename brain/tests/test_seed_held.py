"""The client's `held` report (client.state) seeds a task's held state.

Regression: the Windows app reports a held mouse button as `mouse_left`; it
went into the keyboard list and `release all` failed with KeyError
'mouse_left', so the task died and the button could stay down."""

from gorilla.act.events import HeldState, release_all
from gorilla.server.dispatch import seed_held


def test_mouse_buttons_become_the_held_button_and_are_released():
    h = HeldState()
    seed_held(h, ["mouse_left"])
    assert h.keys == [] and h.button == "left"
    assert [(e.kind, e.button) for e in release_all(h)] == [("mouse_up", "left")]


def test_client_key_names_are_normalized_and_unknown_names_dropped():
    h = HeldState()
    seed_held(h, ["ctrl", "win", "Shift", "no-such-key", 7, "mouse_right"])
    assert h.keys == ["control", "cmd", "shift"] and h.button == "right"
    kinds = [e.kind for e in release_all(h)]
    assert kinds == ["mouse_up", "key_up", "key_up", "key_up"]


def test_a_bad_report_holds_nothing():
    h = HeldState()
    seed_held(h, "mouse_left")
    assert h.keys == [] and h.button is None
