import json
from datetime import date, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlmodel import select

from atlas.db.models import Entry, HabitMark, Note, Task, TimeBlock
from atlas.domain import Aggregation, Direction, HabitFrequency, ValueType
from atlas.domain.capture import CaptureStatus, ItemKind, ItemState, PlaceKind
from atlas.domain.quests import QuestKind
from atlas.services import ConflictError, RuleInput, ValidationError, create_habit, create_metric
from atlas.services.capture import (
    CaptureOptions,
    approve_all,
    approve_item,
    build_catalog,
    create_capture,
    discard_capture,
    discard_item,
    list_captures,
    parse_capture,
    retry_capture,
    run_capture,
    undo_item,
    update_item,
)
from atlas.services.capture_model import CaptureModelError
from atlas.services.notes import list_notes
from atlas.services.quests import create_container
from atlas.settings import LocalModel

TODAY = date(2026, 12, 10)
OPTIONS = CaptureOptions(today=TODAY, tz=ZoneInfo("Europe/Rome"))


@pytest.fixture
def world(session):
    tax = create_container(session, QuestKind.SIDE_QUEST, {"title": "Tax declaration"})
    move = create_container(session, QuestKind.GOAL, {"title": "Move to Copenhagen"})
    create_habit(
        session,
        "Pushups",
        RuleInput(frequency=HabitFrequency.EVERY_DAY),
        slug="pushups",
        first_day=date(2026, 12, 1),
    )
    create_metric(
        session,
        "reading",
        name="Reading pages",
        value_type=ValueType.COUNT,
        aggregation=Aggregation.SUM,
        direction=Direction.HIGHER_IS_BETTER,
    )
    return {"tax": tax, "move": move}


def capture(session, text):
    view = create_capture(session, text, occurred_on=TODAY)
    return parse_capture(session, view.id, OPTIONS)


def test_a_capture_is_split_and_notes_and_ticks_are_filed_at_once(session, world):
    view = capture(
        session,
        "um I need to send the tax documents by friday, and then I did my pushups. "
        "Idea: flats in Copenhagen near the harbour.",
    )
    assert view.status is CaptureStatus.READY
    assert view.parser == "rules"
    task, tick, note = view.items
    assert (task.kind, task.state) == (ItemKind.TASK, ItemState.PROPOSED)
    assert task.place is not None and task.place.label == "Tax declaration"
    assert task.due_on == date(2026, 12, 11)
    assert (tick.kind, tick.state) == (ItemKind.HABIT_TICK, ItemState.AUTO_FILED)
    assert (note.kind, note.state) == (ItemKind.NOTE, ItemState.AUTO_FILED)
    assert session.exec(select(HabitMark)).one().day == TODAY
    stored = session.exec(select(Note)).one()
    assert stored.goal_id == world["move"].id
    assert view.needs_review


def test_approving_a_task_files_it_under_its_place_with_a_time_block(session, world):
    view = capture(session, "Call the accountant about the tax declaration tomorrow at 10")
    item = view.items[0]
    after = approve_item(session, item.id, OPTIONS)
    approved = after.items[0]
    assert approved.state is ItemState.APPROVED
    task = session.get(Task, approved.result_id)
    assert task.side_quest_id == world["tax"].id
    assert task.due_on == date(2026, 12, 11)
    block = session.exec(select(TimeBlock)).one()
    assert block.task_id == task.id
    assert block.end_at - block.start_at == timedelta(hours=1)
    assert not after.needs_review
    assert list_captures(session) == []


def test_edits_are_remembered_as_corrections(session, world):
    item = capture(session, "Buy milk").items[0]
    view = update_item(
        session,
        item.id,
        {"title": "Buy oat milk", "place_kind": PlaceKind.GOAL, "place_key": str(world["move"].id)},
    )
    edited = view.items[0]
    assert edited.title == "Buy oat milk"
    assert edited.place is not None and edited.place.label == "Move to Copenhagen"
    assert edited.corrections == ["title", "place"]
    with pytest.raises(ValidationError):
        update_item(session, item.id, {"place_kind": PlaceKind.HABIT, "place_key": "pushups"})


def test_changing_kind_drops_a_place_the_new_kind_cannot_take(session, world):
    item = capture(session, "Send the tax documents").items[0]
    view = update_item(session, item.id, {"kind": ItemKind.SIDE_QUEST})
    assert view.items[0].place is None
    approve_item(session, item.id, OPTIONS)


def test_undo_unfiles_and_discard_can_be_undone(session, world):
    view = capture(session, "I did my pushups")
    tick = view.items[0]
    undo_item(session, tick.id)
    assert session.exec(select(HabitMark)).all() == []
    discard_item(session, tick.id)
    back = undo_item(session, tick.id)
    assert back.items[0].state is ItemState.PROPOSED
    approve_item(session, tick.id, OPTIONS)
    with pytest.raises(ConflictError):
        approve_item(session, tick.id, OPTIONS)


def test_approve_all_files_what_it_can(session, world):
    view = capture(session, "Read 12 pages. New goal: run a marathon. Buy stamps")
    kinds = [item.kind for item in view.items]
    assert kinds == [ItemKind.METRIC_VALUE, ItemKind.GOAL, ItemKind.TASK]
    done = approve_all(session, view.id, OPTIONS)
    assert all(item.state is ItemState.APPROVED for item in done.items)
    assert session.exec(select(Entry)).one().value_num == 12


def test_discard_capture_and_retry_with_corrected_text(session, world):
    view = capture(session, "Buy milk")
    discard_capture(session, view.id)
    retried = retry_capture(session, view.id, "Buy bread")
    assert retried.status is CaptureStatus.PARSING
    again = parse_capture(session, view.id, OPTIONS)
    assert [item.title for item in again.items] == ["Buy milk", "Buy bread"]
    assert [item.state for item in again.items] == [ItemState.DISCARDED, ItemState.PROPOSED]


def test_empty_capture_is_refused(session):
    with pytest.raises(ValidationError):
        create_capture(session, "   ")


def model_answer(items):
    def transport(url, payload, timeout):
        transport.calls.append((url, payload))
        return {"choices": [{"message": {"content": json.dumps({"items": items})}}]}

    transport.calls = []
    return transport


def test_the_local_model_splits_and_refers_by_reference(session, world):
    transport = model_answer(
        [
            {
                "kind": "task",
                "title": "Mandare i documenti",
                "text": "mandare i documenti al commercialista venerdì",
                "when": "venerdì",
                "priority": "high",
                "ref": f"s{world['tax'].id}",
                "value": None,
            },
            {
                "kind": "habit_tick",
                "title": "Pushups",
                "text": "ho fatto le flessioni",
                "when": "",
                "priority": "",
                "ref": "h:pushups",
                "value": None,
            },
            {
                "kind": "habit_tick",
                "title": "Yoga",
                "text": "ho fatto yoga",
                "when": "",
                "priority": "",
                "ref": "h:yoga",
                "value": None,
            },
        ]
    )
    options = CaptureOptions(
        model=LocalModel(url="http://127.0.0.1:8080", name="qwen"),
        transport=transport,
        today=TODAY,
        tz=ZoneInfo("Europe/Rome"),
    )
    created = create_capture(session, "devo mandare i documenti ...", occurred_on=TODAY)
    view = parse_capture(session, created.id, options)
    url, payload = transport.calls[0]
    assert url == "http://127.0.0.1:8080/v1/chat/completions"
    assert payload["response_format"]["type"] == "json_schema"
    assert f"s{world['tax'].id} Side quest: Tax declaration" in payload["messages"][1]["content"]
    assert view.parser is not None and view.parser.startswith("qwen (")
    task, tick, unknown = view.items
    assert task.place is not None and task.place.kind is PlaceKind.SIDE_QUEST
    assert task.due_on == date(2026, 12, 11)
    assert task.priority is not None and task.priority.value == "high"
    assert (tick.target, tick.state) == ("pushups", ItemState.AUTO_FILED)
    assert unknown.kind is ItemKind.NOTE


def test_a_failing_model_falls_back_to_the_rules(session, world):
    def broken(url, payload, timeout):
        raise CaptureModelError("could not reach the model server: refused")

    options = CaptureOptions(
        model=LocalModel(url="http://127.0.0.1:8080", name="qwen"), transport=broken, today=TODAY
    )
    created = create_capture(session, "Buy milk", occurred_on=TODAY)
    view = parse_capture(session, created.id, options)
    assert view.parser == "rules (could not reach the model server: refused)"
    assert view.items[0].title == "Buy milk"


def test_run_capture_marks_unexpected_failures(session, world):
    def exploding(url, payload, timeout):
        raise RuntimeError("boom")

    created = create_capture(session, "Buy milk", occurred_on=TODAY)
    options = CaptureOptions(model=LocalModel(url="http://x", name="m"), transport=exploding)
    run_capture(lambda: session, created.id, options)
    view = list_captures(session)[0]
    assert view.status is CaptureStatus.FAILED
    assert view.error is not None and "boom" in view.error


def test_catalog_lists_only_habits_you_tick_and_your_own_metrics(session, world):
    catalog = build_catalog(session, TODAY)
    assert [entry.key for entry in catalog.habits] == ["pushups"]
    assert [entry.key for entry in catalog.metrics] == ["reading"]
    assert {entry.label for entry in catalog.places} == {"Tax declaration", "Move to Copenhagen"}


def test_notes_list_linked_and_unlinked(session, world):
    capture(session, "Note: the light is nice in the morning")
    capture(session, "Idea: flats in Copenhagen")
    unlinked = list_notes(session, linked=False)
    linked = list_notes(session, linked=True)
    assert [note.text for note in unlinked] == ["The light is nice in the morning."]
    assert linked[0].link is not None and linked[0].link.kind is PlaceKind.GOAL
