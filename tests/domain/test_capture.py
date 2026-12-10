from datetime import date

import pytest

from atlas.domain.capture import (
    CaptureRuleError,
    CaptureStatus,
    Catalog,
    CatalogEntry,
    ItemKind,
    ItemState,
    PlaceKind,
    check_place,
    check_transition,
    clean_transcript,
    needs_review,
    rank_places,
    rule_proposals,
    split_clauses,
)
from atlas.domain.enums import TaskPriority

TODAY = date(2026, 12, 10)
CATALOG = Catalog(
    places=(
        CatalogEntry(PlaceKind.SIDE_QUEST, "1", "Tax declaration"),
        CatalogEntry(PlaceKind.GOAL, "2", "Move to Copenhagen"),
        CatalogEntry(PlaceKind.AMBITION, "3", "Become a better engineer"),
    ),
    habits=(CatalogEntry(PlaceKind.HABIT, "pushups", "Pushups"),),
    metrics=(CatalogEntry("metric", "reading", "Reading pages"),),
    tasks=(CatalogEntry(PlaceKind.TASK, "9", "Renew passport"),),
)


def test_clean_transcript_removes_fillers_and_tidies():
    assert clean_transcript("um so  uh I need to call mum ,ehm tomorrow") == (
        "So I need to call mum, tomorrow."
    )
    assert clean_transcript("   ") == ""


def test_split_clauses_on_sentences_and_joiners():
    text = "Buy milk. Call the bank, and then fix the bike; poi chiama Marco"
    assert split_clauses(text) == ["Buy milk.", "Call the bank", "fix the bike", "poi chiama Marco"]


def test_rules_split_a_mixed_capture():
    text = clean_transcript(
        "So I need to send the tax documents by friday, and then I did my pushups. "
        "Also read 20 pages today. Idea: flats in Copenhagen near the harbour. "
        "Urgent call the bank tomorrow at 10"
    )
    items = rule_proposals(text, CATALOG, TODAY)
    assert [item.kind for item in items] == [
        ItemKind.TASK,
        ItemKind.HABIT_TICK,
        ItemKind.METRIC_VALUE,
        ItemKind.NOTE,
        ItemKind.TASK,
    ]
    tax, pushups, reading, idea, bank = items
    assert tax.title == "Send the tax documents"
    assert tax.when.day == date(2026, 12, 11)
    assert tax.places[0].label == "Tax declaration"
    assert (pushups.target, pushups.when.day) == ("pushups", TODAY)
    assert (reading.target, reading.value) == ("reading", 20.0)
    assert idea.places[0].label == "Move to Copenhagen"
    assert bank.title == "Call the bank"
    assert bank.priority is TaskPriority.HIGH
    assert bank.when.start is not None and bank.when.start.hour == 10


def test_rules_in_italian():
    items = rule_proposals("Devo rinnovare il passaporto entro fine mese.", CATALOG, TODAY)
    assert items[0].kind is ItemKind.TASK
    assert items[0].title == "Rinnovare il passaporto"
    assert items[0].when.day == date(2026, 12, 31)


def test_rules_complete_an_open_task():
    items = rule_proposals("Finished renew passport.", CATALOG, TODAY)
    assert items[0].kind is ItemKind.COMPLETE_TASK
    assert items[0].target == "9"


def test_rules_new_containers():
    kinds = [
        rule_proposals(text, CATALOG, TODAY)[0].kind
        for text in (
            "New goal: run a marathon.",
            "Side quest: fix the attic.",
            "Ambition: be calm.",
        )
    ]
    assert kinds == [ItemKind.GOAL, ItemKind.SIDE_QUEST, ItemKind.AMBITION]


def test_rank_places_respects_what_a_kind_can_go_under():
    places = CATALOG.places + CATALOG.habits
    goal_places = rank_places("engineer things", places, ItemKind.GOAL)
    assert [guess.kind for guess in goal_places] == [PlaceKind.AMBITION]
    assert rank_places("pushups", places, ItemKind.TASK) == ()
    assert rank_places("pushups form", places, ItemKind.NOTE)[0].kind is PlaceKind.HABIT


def test_state_rules():
    check_transition(ItemState.PROPOSED, ItemState.APPROVED)
    check_transition(ItemState.AUTO_FILED, ItemState.PROPOSED)
    with pytest.raises(CaptureRuleError):
        check_transition(ItemState.APPROVED, ItemState.PROPOSED)
    with pytest.raises(CaptureRuleError):
        check_place(ItemKind.HABIT_TICK, PlaceKind.GOAL)
    check_place(ItemKind.NOTE, PlaceKind.HABIT)


def test_needs_review():
    assert needs_review([], CaptureStatus.PARSING)
    assert needs_review([], CaptureStatus.FAILED)
    assert needs_review([ItemState.PROPOSED, ItemState.APPROVED], CaptureStatus.READY)
    assert not needs_review([ItemState.AUTO_FILED, ItemState.DISCARDED], CaptureStatus.READY)
