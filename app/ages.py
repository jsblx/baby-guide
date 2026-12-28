"""Work out a baby's age, or the time left until the due date."""

import calendar
from dataclasses import dataclass
from datetime import date
from typing import Optional


@dataclass(frozen=True)
class Age:
    text: str
    born: bool
    # Completed calendar months and days since birth; None before birth.
    months: Optional[int] = None
    days: Optional[int] = None


def add_months(day, months):
    """``day`` moved by whole months; 31 January + 1 is the end of February."""
    year, month = divmod(day.year * 12 + day.month - 1 + months, 12)
    month += 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def _count(number, unit):
    return f"{number} {unit}" if number == 1 else f"{number} {unit}s"


def _join(first, unit, second, small_unit):
    text = _count(first, unit)
    return f"{text}, {_count(second, small_unit)}" if second else text


def current_age(birth_date, due_date, today):
    """Return an :class:`Age`, or None if there is no date to work from.

    A birth date wins over a due date.
    """
    if birth_date is not None and birth_date <= today:
        return _born_age(birth_date, today)
    if birth_date is None and due_date is not None:
        return _due_age(due_date, today)
    return None


def _born_age(birth, today):
    months = (today.year - birth.year) * 12 + today.month - birth.month
    if add_months(birth, months) > today:
        months -= 1
    days = (today - birth).days
    if days == 0:
        text = "Born today"
    elif months == 0:
        weeks, rest = divmod(days, 7)
        text = (_join(weeks, "week", rest, "day") if weeks else _count(rest, "day")) + " old"
    elif months < 24:
        rest = (today - add_months(birth, months)).days
        text = _join(months, "month", rest, "day") + " old"
    else:
        years, rest = divmod(months, 12)
        text = _join(years, "year", rest, "month") + " old"
    return Age(text=text, born=True, months=months, days=days)


def _due_age(due, today):
    left = (due - today).days
    if left > 0:
        weeks, rest = divmod(left, 7)
        span = _join(weeks, "week", rest, "day") if weeks else _count(rest, "day")
        text = f"Due in {span}"
    elif left == 0:
        text = "Due today"
    else:
        text = f"{_count(-left, 'day')} past the due date"
    return Age(text=text, born=False)
