from fastapi import APIRouter

from atlas.api.challenge_schemas import ChallengesOut
from atlas.api.days import Day
from atlas.api.deps import ComputeTurn, SessionDep
from atlas.api.home_schemas import HomeOut
from atlas.api.quest_schemas import PinnedGoalsOut, TodayOut
from atlas.api.schemas import ScreenDashboardOut, ScreenDayBarOut, SleepViewOut, WeekSoFarOut
from atlas.api.serialize import habit_freeze_out, habits_day_out, habits_out, habits_span_out
from atlas.services.home import home_view

router = APIRouter(prefix="/views", tags=["views"], dependencies=[ComputeTurn])


@router.get("/home", response_model=HomeOut)
def get_home(session: SessionDep, as_of: Day | None = None) -> HomeOut:
    home = home_view(session, as_of=as_of)
    return HomeOut(
        today=TodayOut.model_validate(home.today),
        sleep=SleepViewOut.model_validate(home.sleep),
        screen=ScreenDashboardOut.model_validate(home.screen),
        screen_days=[ScreenDayBarOut.model_validate(bar) for bar in home.screen_days],
        habits_day=habits_day_out(home.habits_day),
        habits_week=habits_span_out(home.habits_week),
        freezes=[habit_freeze_out(session, row) for row in home.freezes],
        habits=habits_out(session, home.habits),
        week=WeekSoFarOut.model_validate(home.week),
        challenges=ChallengesOut.model_validate(home.challenges),
        quests=PinnedGoalsOut.model_validate(home.quests),
    )
