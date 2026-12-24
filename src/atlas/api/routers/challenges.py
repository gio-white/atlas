from fastapi import APIRouter

from atlas.api.challenge_schemas import (
    CatalogEntryOut,
    CatalogHabitOut,
    CatalogTotalOut,
    ChallengeCreate,
    ChallengeJoin,
    ChallengeOut,
    ChallengesOut,
    ChallengeUpdate,
    TierOut,
)
from atlas.api.days import Day
from atlas.api.deps import ComputeTurn, SessionDep
from atlas.api.routers.habits import rule_from_body
from atlas.domain.challenges import TIERS
from atlas.services.challenges import (
    CatalogEntryView,
    NewHabit,
    TotalInput,
    abandon_challenge,
    challenge_catalog,
    challenges_view,
    create_challenge,
    delete_challenge,
    get_challenge,
    join_challenge,
    settle_challenges,
    update_challenge,
)

router = APIRouter(tags=["challenges"])


def _catalog_out(item: CatalogEntryView) -> CatalogEntryOut:
    entry = item.entry
    return CatalogEntryOut(
        key=entry.key,
        title=entry.title,
        description=entry.description,
        author=entry.author,
        badge=entry.badge,
        difficulty=entry.difficulty,
        days=entry.days,
        tiers=[
            TierOut(tier=TIERS[index], threshold=value) for index, value in enumerate(entry.tiers)
        ],
        habits=[
            CatalogHabitOut(
                key=habit.key,
                name=habit.name,
                frequency=habit.frequency,
                check=habit.check,
                times=habit.times,
                weekdays=list(habit.weekdays) if habit.weekdays is not None else None,
                source=habit.source,
                threshold=habit.threshold,
                value=habit.value,
                time_of_day=habit.time_of_day,
            )
            for habit in entry.habits
        ],
        totals=[
            CatalogTotalOut(
                key=total.key,
                kind=total.kind,
                label=total.label,
                target=total.target,
                metric=total.metric.slug if total.metric is not None else None,
                unit=total.metric.unit if total.metric is not None else "min",
            )
            for total in entry.totals
        ],
        joined=item.joined,
    )


@router.get("/challenge-catalog", response_model=list[CatalogEntryOut])
def get_catalog(session: SessionDep, as_of: Day | None = None) -> list[CatalogEntryOut]:
    return [_catalog_out(item) for item in challenge_catalog(session, as_of=as_of)]


@router.post("/challenge-catalog/{key}/join", response_model=ChallengeOut, status_code=201)
def post_join(session: SessionDep, key: str, body: ChallengeJoin) -> ChallengeOut:
    row = join_challenge(
        session,
        key,
        starts_on=body.starts_on,
        reward=body.reward,
        use_habits=body.use_habits,
        session_items={name: (item.kind, item.id) for name, item in body.session_items.items()},
    )
    return ChallengeOut.model_validate(get_challenge(session, row.id or 0))


@router.get("/views/challenges", response_model=ChallengesOut, dependencies=[ComputeTurn])
def get_challenges_view(session: SessionDep, as_of: Day | None = None) -> ChallengesOut:
    settle_challenges(session)
    return ChallengesOut.model_validate(challenges_view(session, as_of=as_of))


@router.post("/challenges", response_model=ChallengeOut, status_code=201)
def post_challenge(session: SessionDep, body: ChallengeCreate) -> ChallengeOut:
    row = create_challenge(
        session,
        title=body.title,
        description=body.description,
        reward=body.reward,
        badge=body.badge,
        difficulty=body.difficulty,
        tiers=body.tiers,
        starts_on=body.starts_on,
        ends_on=body.ends_on,
        habits=body.habits,
        new_habits=[
            NewHabit(
                name=habit.name,
                rule=rule_from_body(habit.rule),
                time_of_day=habit.time_of_day,
            )
            for habit in body.new_habits
        ],
        totals=[
            TotalInput(
                kind=total.kind,
                label=total.label,
                target=total.target,
                metric=total.metric,
                item=(total.item.kind, total.item.id) if total.item is not None else None,
            )
            for total in body.totals
        ],
    )
    return ChallengeOut.model_validate(get_challenge(session, row.id or 0))


@router.get("/challenges/{challenge_id}", response_model=ChallengeOut)
def get_challenge_by_id(
    session: SessionDep, challenge_id: int, as_of: Day | None = None
) -> ChallengeOut:
    return ChallengeOut.model_validate(get_challenge(session, challenge_id, as_of=as_of))


@router.patch("/challenges/{challenge_id}", response_model=ChallengeOut)
def patch_challenge(session: SessionDep, challenge_id: int, body: ChallengeUpdate) -> ChallengeOut:
    fields = body.model_dump(exclude_unset=True)
    update_challenge(session, challenge_id, fields=fields)
    return ChallengeOut.model_validate(get_challenge(session, challenge_id))


@router.post("/challenges/{challenge_id}/abandon", response_model=ChallengeOut)
def post_abandon(session: SessionDep, challenge_id: int) -> ChallengeOut:
    abandon_challenge(session, challenge_id)
    return ChallengeOut.model_validate(get_challenge(session, challenge_id))


@router.delete("/challenges/{challenge_id}", status_code=204)
def delete_challenge_by_id(session: SessionDep, challenge_id: int) -> None:
    delete_challenge(session, challenge_id)
