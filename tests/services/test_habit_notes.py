from datetime import date

import pytest
from sqlmodel import select

from atlas.db.models import HabitNote
from atlas.services import (
    ValidationError,
    delete_habit,
    habit_detail,
    habit_notes,
    set_habit_note,
)
from atlas.services.port import export_all, import_all
from tests.services.helpers import seed_daily_pushups

TODAY = date(2026, 8, 20)


def test_a_note_is_written_replaced_and_removed_by_blank_text(session):
    habit = seed_daily_pushups(session)

    first = set_habit_note(session, "pushups-daily", date(2026, 8, 19), "  felt slow ", today=TODAY)
    assert first is not None and first.text == "felt slow"
    set_habit_note(session, "pushups-daily", date(2026, 8, 19), "better after coffee", today=TODAY)
    assert [(note.day, note.text) for note in habit_notes(session, habit)] == [
        (date(2026, 8, 19), "better after coffee")
    ]

    assert set_habit_note(session, "pushups-daily", date(2026, 8, 19), "   ", today=TODAY) is None
    assert habit_notes(session, habit) == []


@pytest.mark.parametrize(
    ("day", "text", "message"),
    [
        (date(2026, 8, 21), "later", "hasn't come yet"),
        (date(2026, 7, 31), "before", "starts on"),
        (date(2026, 8, 19), "x" * 501, "at most 500"),
    ],
)
def test_a_note_needs_a_day_from_the_first_day_to_today_and_short_text(session, day, text, message):
    seed_daily_pushups(session)
    with pytest.raises(ValidationError, match=message):
        set_habit_note(session, "pushups-daily", day, text, today=TODAY)


def test_the_habit_page_returns_the_days_asked_for_with_their_notes(session):
    seed_daily_pushups(session, first_day=date(2026, 6, 1))
    set_habit_note(session, "pushups-daily", date(2026, 8, 1), "old", today=TODAY)
    set_habit_note(session, "pushups-daily", date(2026, 7, 1), "too old", today=TODAY)

    detail = habit_detail(session, "pushups-daily", as_of=TODAY, days=30)

    assert len(detail.recent) == 30
    assert detail.recent[0].day == TODAY
    assert [note.text for note in detail.notes] == ["old"]
    assert len(habit_detail(session, "pushups-daily", as_of=TODAY).recent) == 14
    with pytest.raises(ValidationError, match="between 1 and 91"):
        habit_detail(session, "pushups-daily", as_of=TODAY, days=92)


def test_notes_travel_with_export_and_go_with_a_deleted_habit(session):
    habit = seed_daily_pushups(session)
    set_habit_note(session, "pushups-daily", date(2026, 8, 2), "first", today=TODAY)

    exported = export_all(session)
    (raw,) = exported["habits"]
    assert raw["notes"] == [{"day": "2026-08-02", "text": "first"}]

    import_all(session, exported)
    assert [note.text for note in habit_notes(session, habit)] == ["first"]

    delete_habit(session, "pushups-daily")
    assert session.exec(select(HabitNote)).all() == []
