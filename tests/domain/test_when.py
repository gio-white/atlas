from datetime import date, time

import pytest

from atlas.domain.when import block_end, read_when, strip_when

THURSDAY = date(2026, 12, 10)


@pytest.mark.parametrize(
    ("text", "day", "start", "end"),
    [
        ("call the bank today", THURSDAY, None, None),
        ("tomorrow", date(2026, 12, 11), None, None),
        ("domani", date(2026, 12, 11), None, None),
        ("the day after tomorrow", date(2026, 12, 12), None, None),
        ("dopodomani", date(2026, 12, 12), None, None),
        ("on friday at 3pm", date(2026, 12, 11), time(15), None),
        ("venerdì prossimo alle 15", date(2026, 12, 11), time(15), None),
        ("next thursday", date(2026, 12, 17), None, None),
        ("tomorrow from 9 to 11", date(2026, 12, 11), time(9), time(11)),
        ("dalle 2 alle 4", THURSDAY, time(14), time(16)),
        ("9-11am", THURSDAY, time(9), time(11)),
        ("in 2 weeks", date(2026, 12, 24), None, None),
        ("tra tre giorni", date(2026, 12, 13), None, None),
        ("by the end of the month", date(2026, 12, 31), None, None),
        ("entro fine mese", date(2026, 12, 31), None, None),
        ("next week", date(2026, 12, 14), None, None),
        ("la settimana prossima", date(2026, 12, 14), None, None),
        ("12 dicembre", date(2026, 12, 12), None, None),
        ("December 24th", date(2026, 12, 24), None, None),
        ("on the 3rd of january", date(2027, 1, 3), None, None),
        ("5 dicembre", date(2027, 12, 5), None, None),
        ("2027-02-01", date(2027, 2, 1), None, None),
        ("15/1", date(2027, 1, 15), None, None),
        ("alle 9:30 domani", date(2026, 12, 11), time(9, 30), None),
        ("at 3", THURSDAY, time(15), None),
        ("at noon", THURSDAY, time(12), None),
    ],
)
def test_read_when(text, day, start, end):
    when = read_when(text, THURSDAY)
    assert (when.day, when.start, when.end) == (day, start, end)


def test_nothing_to_read():
    when = read_when("buy milk", THURSDAY)
    assert when.empty
    assert when.words == ""


def test_invalid_dates_are_skipped():
    assert read_when("31/02", THURSDAY).day is None


def test_strip_when_leaves_a_clean_title():
    text = "Send the tax documents by friday"
    when = read_when(text, THURSDAY)
    assert when.words == "friday"
    assert strip_when(text, when) == "Send the tax documents"


def test_block_end_defaults_to_an_hour():
    assert block_end(time(9), None) == time(10)
    assert block_end(time(9), time(11)) == time(11)
    assert block_end(time(23, 30), None) == time(23, 59)
