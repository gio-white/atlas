from datetime import date

from fastapi import APIRouter

from atlas.api.deps import ComputeTurn, SessionDep
from atlas.api.schemas import (
    DayDetailOut,
    DayFiguresOut,
    HabitDetailOut,
    HabitsDayOut,
    HabitsSpanOut,
    ThisWeekOut,
    WeekSoFarOut,
)
from atlas.api.serialize import habit_detail_out, habits_day_out, habits_span_out
from atlas.services import (
    day_detail,
    day_figures,
    habit_detail,
    habits_day,
    habits_month,
    habits_week,
    this_week,
    week_so_far,
)
from atlas.services.challenges import settle_challenges

router = APIRouter(prefix="/views", tags=["views"], dependencies=[ComputeTurn])


@router.get("/week-so-far", response_model=WeekSoFarOut)
def get_week_so_far(session: SessionDep, as_of: date | None = None) -> WeekSoFarOut:
    return WeekSoFarOut.model_validate(week_so_far(session, as_of=as_of))


@router.get("/this-week", response_model=ThisWeekOut)
def get_this_week(session: SessionDep, as_of: date | None = None) -> ThisWeekOut:
    return ThisWeekOut.model_validate(this_week(session, as_of=as_of))


@router.get("/habits/day", response_model=HabitsDayOut)
def get_habits_day(session: SessionDep, as_of: date | None = None) -> HabitsDayOut:
    settle_challenges(session)
    return habits_day_out(habits_day(session, as_of=as_of))


@router.get("/habits/week", response_model=HabitsSpanOut)
def get_habits_week(session: SessionDep, as_of: date | None = None) -> HabitsSpanOut:
    settle_challenges(session)
    return habits_span_out(habits_week(session, as_of=as_of))


@router.get("/habits/month", response_model=HabitsSpanOut)
def get_habits_month(session: SessionDep, as_of: date | None = None) -> HabitsSpanOut:
    settle_challenges(session)
    return habits_span_out(habits_month(session, as_of=as_of))


@router.get("/days", response_model=list[DayFiguresOut])
def get_days(session: SessionDep, start: date, end: date) -> list[DayFiguresOut]:
    return [DayFiguresOut.model_validate(row) for row in day_figures(session, start=start, end=end)]


@router.get("/days/{day}", response_model=DayDetailOut)
def get_day(day: date, session: SessionDep) -> DayDetailOut:
    return DayDetailOut.model_validate(day_detail(session, day=day))


# Singular, like the SPA's /habit/:slug: a habit called "day" or "week" stays reachable.
@router.get("/habit/{slug}", response_model=HabitDetailOut)
def get_habit_detail(
    slug: str, session: SessionDep, as_of: date | None = None, days: int = 14
) -> HabitDetailOut:
    return habit_detail_out(session, habit_detail(session, slug, as_of=as_of, days=days))
