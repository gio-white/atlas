from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from atlas.domain import SleepStage
from atlas.domain.phone import (
    AppMinutes,
    HealthKind,
    SleepPiece,
    SleepPieceKind,
    build_nights,
    health_value,
    is_website,
    merge_nights,
    parse_day,
    parse_duration,
    parse_instant,
    parse_piece_kind,
    parse_screen_line,
    total_by_app,
)

ROME = ZoneInfo("Europe/Rome")
MIDNIGHT = datetime(2026, 12, 23, tzinfo=UTC)


def piece(kind: str, start: float, end: float, device: str = "Watch") -> SleepPiece:
    """`start` and `end` in hours after midnight."""
    return SleepPiece(
        SleepPieceKind(kind),
        MIDNIGHT + timedelta(hours=start),
        MIDNIGHT + timedelta(hours=end),
        device,
    )


def spans(night) -> list[tuple[str, float, float]]:
    return [
        (
            str(span.stage),
            (span.started_at - MIDNIGHT) / timedelta(hours=1),
            (span.ended_at - MIDNIGHT) / timedelta(hours=1),
        )
        for span in night.stages
    ]


@pytest.mark.parametrize(
    ("text", "kind"),
    [
        ("Core", "core"),
        ("REM", "rem"),
        ("In Bed", "in_bed"),
        ("Asleep Unspecified", "asleep"),
        ("Asleep Deep", "deep"),
    ],
)
def test_piece_kind_reads_apples_names(text, kind):
    assert parse_piece_kind(text) == kind


def test_piece_kind_refuses_an_unknown_word():
    with pytest.raises(ValueError, match="Principale"):
        parse_piece_kind("Principale")


def test_instants_and_days():
    assert parse_instant("2026-12-23T07:00:00+01:00", ROME) == datetime(2026, 12, 23, 6, tzinfo=UTC)
    assert parse_instant("2026-12-23 07:00:00 +0100", ROME) == datetime(2026, 12, 23, 6, tzinfo=UTC)
    assert parse_instant("2026-12-23T07:00:00", ROME) == datetime(2026, 12, 23, 6, tzinfo=UTC)
    assert parse_day("2026-12-23", ROME) == date(2026, 12, 23)
    assert parse_day("2026-12-22T23:30:00Z", ROME) == date(2026, 12, 23)
    with pytest.raises(ValueError):
        parse_instant("yesterday", ROME)


def test_health_values_are_kept_in_one_unit():
    assert health_value(HealthKind.WEIGHT, 100, "lb") == pytest.approx(45.359, abs=0.001)
    assert health_value(HealthKind.STEPS, 0, None) == 0
    for kind, value, unit in (
        (HealthKind.WEIGHT, 0, "kg"),
        (HealthKind.WEIGHT, 70, "bananas"),
        (HealthKind.STEPS, float("nan"), None),
    ):
        with pytest.raises(ValueError):
            health_value(kind, value, unit)


def test_a_night_and_a_nap_stay_apart():
    night, nap = build_nights(
        [piece("core", 0, 6), piece("rem", 6, 7), piece("core", 14, 15), piece("awake", 7, 7.2)]
    )
    assert spans(night) == [("light", 0, 6), ("rem", 6, 7), ("awake", 7, pytest.approx(7.2))]
    assert spans(nap) == [("light", 14, 15)]


def test_the_watch_wins_over_the_phone():
    (night,) = build_nights(
        [piece("in_bed", -1, 8, "iPhone"), piece("core", 0, 4), piece("deep", 4, 7)]
    )
    assert night.device == "Watch"
    assert spans(night) == [("light", 0, 4), ("deep", 4, 7)]


def test_time_in_bed_alone_is_a_night_without_stages():
    (night,) = build_nights([piece("in_bed", 0, 3, "iPhone"), piece("in_bed", 3.5, 7, "iPhone")])
    assert night.stages == ()
    assert night.ended_at - night.started_at == timedelta(hours=7)


def test_overlapping_stages_are_trimmed():
    (night,) = build_nights([piece("core", 0, 4), piece("deep", 3, 5), piece("rem", 4, 4.5)])
    assert spans(night) == [("light", 0, 4), ("deep", 4, 5)]


def test_part_of_a_night_never_shortens_the_stored_one():
    (stored,) = build_nights([piece("core", -1, 3), piece("deep", 3, 6)])
    (arrived,) = build_nights([piece("core", 2, 3), piece("rem", 3, 7)])
    merged = merge_nights(stored, arrived)
    assert spans(merged) == [("light", -1, 2), ("light", 2, 3), ("rem", 3, 7)]
    assert SleepStage.DEEP not in {span.stage for span in merged.stages}


def test_a_night_with_stages_is_not_replaced_by_one_without():
    (stored,) = build_nights([piece("core", 0, 6)])
    (arrived,) = build_nights([piece("in_bed", -1, 8, "iPhone")])
    assert merge_nights(stored, arrived) == stored


@pytest.mark.parametrize(
    ("text", "minutes"),
    [("54m", 54), ("1h 5m", 65), ("2h", 120), ("30s", 0.5), ("1 h 5 min", 65), ("1 hr 2 min", 62)],
)
def test_durations(text, minutes):
    assert parse_duration(text) == minutes


@pytest.mark.parametrize("text", ["", "soon", "5", "5m 1h"])
def test_durations_that_are_not(text):
    with pytest.raises(ValueError):
        parse_duration(text)


def test_screen_lines():
    assert parse_screen_line("YouTube (54m)") == AppMinutes("YouTube", 54)
    assert parse_screen_line("Notes (beta) (1h)") == AppMinutes("Notes (beta)", 60)
    with pytest.raises(ValueError):
        parse_screen_line("YouTube 54m")


def test_websites_are_left_out_and_an_app_counts_once():
    assert is_website("example.com")
    assert not is_website("Booking.com")
    assert total_by_app(
        [
            AppMinutes("Safari", 20),
            AppMinutes("example.com", 15),
            AppMinutes("YouTube", 30),
            AppMinutes("safari", 5),
            AppMinutes("Clock", 0),
        ]
    ) == [AppMinutes("YouTube", 30), AppMinutes("Safari", 25)]
    with pytest.raises(ValueError):
        total_by_app([AppMinutes("YouTube", 2000)])
