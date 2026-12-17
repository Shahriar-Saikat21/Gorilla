"""Time a task waits for the user's OK does not count against its time limit.

Regression: a task that asked twice (40 s of waiting) was cut off by the
2-minute limit while it was still drawing."""

import asyncio
from types import SimpleNamespace

from gorilla.config import Config
from gorilla.server.session import Session


def test_waiting_for_the_user_moves_the_deadline_and_the_brain_clock():
    async def go():
        brain = SimpleNamespace()
        fake = SimpleNamespace(planning=brain)
        async with asyncio.timeout(10) as deadline:
            fake._deadline = deadline
            before = deadline.when()
            Session.user_waited(fake, 40.0)
            assert deadline.when() == before + 40.0
        assert brain.user_wait_s == 40.0

    asyncio.run(go())


def test_after_the_task_ended_it_is_harmless():
    async def go():
        async with asyncio.timeout(10) as deadline:
            pass
        Session.user_waited(SimpleNamespace(_deadline=deadline, planning=None), 5.0)

    asyncio.run(go())


def test_tasks_get_five_minutes_of_their_own_time():
    assert Config().max_seconds == 300.0
