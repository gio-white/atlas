"""Home's one answer: each field is what the route it is named after gives."""

from pydantic import BaseModel

from atlas.api.challenge_schemas import ChallengesOut
from atlas.api.quest_schemas import PinnedGoalsOut, TodayOut
from atlas.api.schemas import (
    HabitFreezeOut,
    HabitOut,
    HabitsDayOut,
    HabitsSpanOut,
    ScreenDashboardOut,
    ScreenDayBarOut,
    SleepViewOut,
    WeekSoFarOut,
)


class HomeOut(BaseModel):
    today: TodayOut
    sleep: SleepViewOut
    screen: ScreenDashboardOut
    screen_days: list[ScreenDayBarOut]
    habits_day: HabitsDayOut
    habits_week: HabitsSpanOut
    freezes: list[HabitFreezeOut]
    habits: list[HabitOut]
    week: WeekSoFarOut
    challenges: ChallengesOut
    quests: PinnedGoalsOut
