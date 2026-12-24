"""Days and moments as a request may give them. A year typed halfway (0202 for 2026) or a mistake
such as 20026 is refused here: worked with, it would have every view count through centuries of
days."""

from datetime import date, datetime
from typing import Annotated

from pydantic import AfterValidator, Field

FIRST_DAY = date(1900, 1, 1)
LAST_DAY = date(2199, 12, 31)

Day = Annotated[date, Field(ge=FIRST_DAY, le=LAST_DAY)]


def _in_range(value: datetime) -> datetime:
    # By year, since the moment may or may not carry a zone.
    if not FIRST_DAY.year <= value.year <= LAST_DAY.year:
        raise ValueError(f"the year must be from {FIRST_DAY.year} to {LAST_DAY.year}")
    return value


Moment = Annotated[datetime, AfterValidator(_in_range)]
