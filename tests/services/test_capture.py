from concurrent.futures import ThreadPoolExecutor
from datetime import date, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlmodel import select

from atlas.db import init_db, make_session_factory
from atlas.db.models import Entry, HabitMark, Note, Task, TimeBlock
from atlas.domain import Aggregation, Direction, HabitFrequency, HabitMarkResult, ValueType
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
    get_capture,
    list_captures,
    parse_capture,
    resume_interrupted,
    retry_capture,
    run_capture,
    undo_item,
    update_item,
    warm_models,
)
from atlas.services.capture_model import CaptureModelError, prompt_listing
from atlas.services.habits import set_habit_day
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


def model_answer(text, finish_reason="stop"):
    def transport(url, payload, timeout):
        transport.calls.append((url, payload))
        return {"choices": [{"message": {"content": text}, "finish_reason": finish_reason}]}

    transport.calls = []
    return transport


def model_options(transport):
    return CaptureOptions(
        model=LocalModel(url="http://127.0.0.1:8080", name="gemma"),
        transport=transport,
        today=TODAY,
        tz=ZoneInfo("Europe/Rome"),
    )


def split_by_model(session, text, answer):
    created = create_capture(session, text, occurred_on=TODAY)
    return parse_capture(session, created.id, model_options(model_answer(answer)))


def test_the_local_model_labels_and_atlas_reads_the_fields(session, world):
    transport = model_answer(
        f"task s{world['tax'].id} | Urgente, devo mandare i documenti venerdì\n"
        "habit h:pushups | ho fatto i pushups\n"
        "habit h:yoga | ho fatto yoga\n"
        "end"
    )
    created = create_capture(
        session,
        "Urgente, devo mandare i documenti venerdì, ho fatto i pushups e ho fatto yoga",
        occurred_on=TODAY,
    )
    view = parse_capture(session, created.id, model_options(transport))
    url, payload = transport.calls[0]
    assert url == "http://127.0.0.1:8080/v1/chat/completions"
    listed = f"s{world['tax'].id} Side quest: Tax declaration"
    assert listed in payload["messages"][0]["content"]
    assert '"habit " ("h:pushups")' in payload["grammar"]
    assert payload["max_tokens"] < 400
    assert view.parser is not None and view.parser.startswith("gemma (")
    task, tick, unknown = view.items
    assert task.title == "Mandare i documenti"
    assert task.place is not None and task.place.label == "Tax declaration"
    assert task.due_on == date(2026, 12, 11)
    assert task.priority is not None and task.priority.value == "high"
    assert (tick.target, tick.state) == ("pushups", ItemState.AUTO_FILED)
    assert unknown.kind is ItemKind.NOTE


def test_the_list_is_the_same_whatever_you_say(session, world):
    """The model server can reuse what it read last time only if nothing before the text moves."""
    catalog = build_catalog(session, TODAY)
    assert prompt_listing("Copenhagen", catalog) == prompt_listing("tax declaration", catalog)


def test_words_you_never_said_and_repeats_are_dropped(session, world):
    view = split_by_model(
        session,
        "Idea. Look for flats. Buy milk",
        "note - | Idea. Look for flats\ntask - | Look for flats\n"
        "task - | Buy milk\ntask - | Buy milk\ntask - | Call the plumber\nend",
    )
    assert [(item.kind, item.title) for item in view.items] == [
        (ItemKind.NOTE, "Look for flats"),
        (ItemKind.TASK, "Buy milk"),
    ]


def test_what_the_model_skips_is_added_back_and_waits(session, world):
    view = split_by_model(
        session,
        "Buy milk. I had an idea. The light was nice today. Remind me to call Marco tomorrow",
        "task - | Buy milk\nend",
    )
    assert [(item.kind, item.state) for item in view.items] == [
        (ItemKind.TASK, ItemState.PROPOSED),
        (ItemKind.NOTE, ItemState.PROPOSED),
        (ItemKind.TASK, ItemState.PROPOSED),
    ]
    assert view.items[2].title == "Call Marco"


def test_a_date_the_model_leaves_out_is_read_from_the_clause(session, world):
    view = split_by_model(
        session, "Domani dalle 9 alle 11 lavoro sulla tesi", "task - | lavoro sulla tesi\nend"
    )
    (item,) = view.items
    assert (item.title, item.due_on) == ("Lavoro sulla tesi", date(2026, 12, 11))
    assert item.start_time is not None and item.start_time.hour == 9


def test_a_tick_the_words_do_not_name_waits_for_you(session, world):
    view = split_by_model(
        session, "Ho fatto le flessioni", "habit h:pushups | Ho fatto le flessioni\nend"
    )
    assert (view.items[0].kind, view.items[0].state) == (ItemKind.HABIT_TICK, ItemState.PROPOSED)
    todo = split_by_model(
        session, "Remember to water plants", "habit h:pushups | Remember to water plants\nend"
    )
    assert todo.items[0].kind is ItemKind.TASK


def test_a_tick_is_never_dated_later_than_today(session, world):
    view = split_by_model(
        session, "Did my pushups friday", "habit h:pushups | Did my pushups friday\nend"
    )
    assert view.items[0].due_on == TODAY


def test_one_sentence_can_be_a_value_and_a_tick(session, world):
    view = split_by_model(
        session,
        "Read 20 pages after my pushups",
        "habit h:pushups | Read 20 pages after my pushups\n"
        "metric m:reading | Read 20 pages after my pushups\nend",
    )
    assert [item.kind for item in view.items] == [ItemKind.HABIT_TICK, ItemKind.METRIC_VALUE]
    assert view.items[1].value == 20


def test_an_answer_cut_short_falls_back_to_the_rules(session, world):
    transport = model_answer("task - | Buy milk\ntask - | Buy", finish_reason="length")
    created = create_capture(session, "Buy milk. Buy bread", occurred_on=TODAY)
    view = parse_capture(session, created.id, model_options(transport))
    assert view.parser == "rules (the model's answer ran too long)"
    assert [item.title for item in view.items] == ["Buy milk", "Buy bread"]


def test_warming_reads_the_same_instructions_and_list(session, world):
    transport = model_answer("")
    warm_models(lambda: session, model_options(transport))
    created = create_capture(session, "Buy milk", occurred_on=TODAY)
    parse_capture(session, created.id, model_options(transport))
    warm, real = (payload for _, payload in transport.calls)
    assert warm["messages"][0] == real["messages"][0]
    assert warm["max_tokens"] == 1


def test_discarding_while_the_model_works_drops_its_answer(session, world):
    created = create_capture(session, "Buy milk", occurred_on=TODAY)

    def discarded_meanwhile(url, payload, timeout):
        discard_capture(session, created.id)
        return {"choices": [{"message": {"content": "task - | Buy milk\nend"}}]}

    view = parse_capture(session, created.id, model_options(discarded_meanwhile))
    assert (view.status, view.items, view.needs_review) == (CaptureStatus.READY, [], False)


def test_captures_interrupted_by_a_restart_are_picked_up(session, world):
    created = create_capture(session, "Buy milk", occurred_on=TODAY)
    done = capture(session, "Buy bread")
    worker = resume_interrupted(lambda: session, OPTIONS)
    assert worker is not None
    worker.join(timeout=10)
    assert get_capture(session, created.id).items[0].title == "Buy milk"
    assert len(get_capture(session, done.id).items) == 1
    assert resume_interrupted(lambda: session, OPTIONS) is None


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


def test_a_session_at_the_end_of_the_day_never_makes_the_task_twice(session, world):
    view = capture(session, "call the bank")
    item = view.items[0]
    update_item(session, item.id, {"due_on": TODAY, "start_time": time(23, 59)})

    approve_item(session, item.id, OPTIONS)

    assert len(session.exec(select(Task)).all()) == 1
    assert len(session.exec(select(TimeBlock)).all()) == 1


def test_a_session_in_the_hour_the_clocks_skip_is_planned(session, world):
    view = capture(session, "check the backups")
    item = view.items[0]
    # In Rome 02:30 does not exist that night, and 03:00 comes before it in UTC.
    update_item(
        session,
        item.id,
        {"due_on": date(2027, 3, 28), "start_time": time(2, 30), "end_time": time(3, 0)},
    )

    approve_item(session, item.id, OPTIONS)

    block = session.exec(select(TimeBlock)).one()
    assert block.end_at - block.start_at == timedelta(hours=1)


def test_undo_leaves_a_tick_that_was_there_before(session, world):
    set_habit_day(session, "pushups", TODAY, HabitMarkResult.DONE, today=TODAY)
    view = capture(session, "did my pushups")
    tick = next(item for item in view.items if item.kind is ItemKind.HABIT_TICK)
    assert tick.state is ItemState.AUTO_FILED

    undo_item(session, tick.id)

    assert len(session.exec(select(HabitMark)).all()) == 1


def test_approving_twice_at_once_files_once(tmp_path):
    factory = make_session_factory(init_db(tmp_path / "atlas.db"))
    with factory() as session:
        item_id = capture(session, "buy milk").items[0].id

    def approve(_: int) -> str:
        with factory() as session:
            try:
                approve_item(session, item_id, OPTIONS)
            except ConflictError:
                return "refused"
            return "filed"

    with ThreadPoolExecutor(6) as pool:
        answers = sorted(pool.map(approve, range(6)))

    assert answers == ["filed"] + ["refused"] * 5
    with factory() as session:
        assert len(session.exec(select(Task)).all()) == 1


def test_an_item_cannot_lose_its_kind(session, world):
    item = capture(session, "buy milk").items[0]

    with pytest.raises(ValidationError):
        update_item(session, item.id, {"kind": None})
