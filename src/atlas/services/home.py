"""Everything Home shows, in one answer.

Each part is the same view its own route gives; asked for together they share one read of the
quest items and one of the habits' data. Nothing here is stored.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlmodel import Session

from atlas.db.models import Habit, HabitFreeze
from atlas.domain import Period, SleepWeekMath
from atlas.services.challenges import ChallengesView, challenges_view, settle_challenges
from atlas.services.clock import resolve_today
from atlas.services.habit_views import (
    HabitsDay,
    HabitsSpan,
    habits_day,
    habits_week,
    load_habit_data,
)
from atlas.services.habits import list_freezes, list_habits
from atlas.services.quest_views import PinnedGoalsView, TodayView, pinned_goals_view, today_view
from atlas.services.quests import QuestIndex
from atlas.services.screen import ScreenDashboard, ScreenDayBar, screen_daily, screen_dashboard
from atlas.services.sleep import sleep_view
from atlas.services.week import WeekSoFar, week_so_far

WEEKS_SHOWN = 5
"""Weeks the Sleep and Screen time cards draw, ending with the As of day's (`homeWeeks.ts`)."""


@dataclass(frozen=True, slots=True)
class HomeView:
    today: TodayView
    sleep: SleepWeekMath
    screen: ScreenDashboard
    screen_days: list[ScreenDayBar]
    habits_day: HabitsDay
    habits_week: HabitsSpan
    freezes: list[HabitFreeze]
    habits: list[Habit]
    week: WeekSoFar
    challenges: ChallengesView
    quests: PinnedGoalsView


def home_view(
    session: Session, *, as_of: date | None = None, now: datetime | None = None
) -> HomeView:
    settle_challenges(session)
    day = resolve_today(as_of)
    now = now or datetime.now(UTC)
    monday = day - timedelta(days=day.weekday())
    first = monday - timedelta(weeks=WEEKS_SHOWN - 1)
    index = QuestIndex(session)
    data = load_habit_data(session, monday + timedelta(days=6))
    return HomeView(
        today=today_view(session, as_of=day, now=now, index=index),
        sleep=sleep_view(session, as_of=day, days=(day - first).days + 1),
        screen=screen_dashboard(session, as_of=day, period=Period.DAY),
        screen_days=screen_daily(session, start=first, end=day),
        habits_day=habits_day(session, as_of=day, now=now, data=data),
        habits_week=habits_week(session, as_of=day, now=now, data=data),
        freezes=list_freezes(session),
        habits=list_habits(session),
        week=week_so_far(session, as_of=day, now=now, habit_data=data),
        challenges=challenges_view(session, as_of=day),
        quests=pinned_goals_view(session, as_of=day, now=now, index=index),
    )
